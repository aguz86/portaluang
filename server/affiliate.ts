import crypto from 'crypto';
import type express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { countRegisteredUsers } from './userCount';
import { loadSessionSettings } from './sessionSettings';
import { checkLoginAttempt, recordLoginFailure, recordLoginSuccess, sleep as firewallSleep } from './loginFirewall';
import { checkUserAccess, getUserAuth, verifyPassword } from './userAuth';

// Program afiliasi Portal Uang.
// Komisi 30% RECURRING, HANYA LEVEL 1 (langsung): berlaku di pembayaran pertama
// DAN setiap perpanjangan pengguna yang langsung diajak afiliator itu, selama ia
// masih berlangganan, ke afiliator first-touch yang sama. Tidak ada level 2 dst:
// pengguna yang diajak oleh downline TIDAK memberi komisi ke afiliator di atasnya.
// Kode referral afiliator = user ID JargonPayment miliknya (awalan J diikuti angka),
// autolock: sekali terikat tidak bisa diubah user maupun admin.
// Komisi HANYA dari pembayaran langganan yang terverifikasi callback
// Duitku (signature + nominal + order dikenal), bukan trial/kompensasi.
// Saldo komisi afiliator disimpan terpisah total dari saldo/dompet member
// (tidak pernah membaca atau menulis data dompet member).
export const AFFILIATE_COMMISSION_RATE = 0.3;
export const AFFILIATE_HOLD_DAYS = 14;
export const AFFILIATE_MIN_PAYOUT = 20000;
const STORE_KEY = 'affiliate_system';
const PAID_PLANS = new Set(['monthly', 'semi_annual', 'annual']);

type Store = {
  affiliates: Record<string, any>; // email -> affiliate
  attributions: Record<string, any>; // buyerEmail -> attribution (first-touch, immutable)
  commissions: any[];
  commissionOutbox?: any[]; // antrean komisi callback yang belum berhasil diproses (retry)
  cancelledCommissionOrders?: any[]; // tombstone {merchantOrderId, reason, at}; format lama string = payment_failed
  payouts: any[];
  audit: any[];
  version?: number; // naik tiap mutasi tersimpan, untuk polling realtime klien
  updatedAt?: string;
};

const emptyStore = (): Store => ({ affiliates: {}, attributions: {}, commissions: [], commissionOutbox: [], cancelledCommissionOrders: [], payouts: [], audit: [], version: 0 });

function parseStore(data: any): Store {
  let d = data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (!d || typeof d !== 'object') return emptyStore();
  // Deep clone wajib: mutasi store tidak boleh ikut mengubah salinan data
  // lama yang dipakai sebagai pembanding compare-and-swap.
  return { ...emptyStore(), ...JSON.parse(JSON.stringify(d)) };
}
async function loadStore(pool: any): Promise<Store> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  return parseStore(r.rows[0]?.data);
}

// Error HTTP yang dilempar dari dalam mutasi atomik; mutasi dibatalkan
// (tidak ada yang disimpan) dan respons memakai status/body ini.
export class AffiliateHttpError extends Error {
  status: number; body: any;
  constructor(status: number, body: any) { super(body?.error || 'affiliate error'); this.status = status; this.body = body; }
}
const httpError = (status: number, body: any) => new AffiliateHttpError(status, body);

// Mutasi ATOMIK store afiliasi di Supabase (app_state, satu baris JSONB).
// Semua tulis (gabung/kunci kode, atribusi first-touch, komisi callback,
// pencairan, keputusan admin, status transfer) lewat sini dengan
// compare-and-swap: UPDATE hanya berhasil bila data masih persis seperti
// yang dibaca; bila worker/request lain menulis duluan, baca ulang dan
// ulangi mutasi dari data terbaru. Ini menutup race dobel pencairan
// (saldo dicek ulang di dalam CAS), atribusi dibajak request bersamaan,
// kode JargonPayment terikat dua afiliator, dan komisi dobel dari
// callback yang datang bersamaan. Pool aplikasi hanya mengekspos query()
// (tanpa client transaksi), jadi CAS adalah jalur atomik yang aman di sini.
async function mutateStore<T>(
  pool: any,
  fn: (store: Store) => { save: boolean; value: T },
): Promise<T> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
    const exists = r.rows.length > 0;
    const raw = exists ? r.rows[0].data : null;
    // Snapshot data lama SEBELUM mutasi, untuk pembanding CAS di bawah.
    const oldJson = exists ? (typeof raw === 'string' ? raw : JSON.stringify(raw)) : null;
    const store = parseStore(oldJson ? JSON.parse(oldJson) : null);
    const { save, value } = fn(store); // boleh melempar AffiliateHttpError -> batal, tanpa simpan
    if (!save) return value;
    store.audit = store.audit.slice(-500);
    store.version = (Number(store.version) || 0) + 1;
    store.updatedAt = new Date().toISOString();
    const next = JSON.stringify(store);
    let written: any;
    if (!exists) {
      written = await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        [STORE_KEY, next],
      );
    } else {
      written = await pool.query(
        `UPDATE app_state SET data = $2::jsonb, updated_at = NOW()
         WHERE id = $1 AND data IS NOT DISTINCT FROM $3::jsonb RETURNING id`,
        [STORE_KEY, next, oldJson],
      );
    }
    if (written.rows.length > 0) return value;
    // Kalah race: request lain menulis lebih dulu. Jeda kecil lalu ulangi
    // dari data terbaru; fn wajib idempoten terhadap store segar.
    await new Promise((resolve) => setTimeout(resolve, 30 + attempt * 40));
  }
  throw httpError(409, { success: false, error: 'Data afiliasi sedang berubah bersamaan. Coba lagi sebentar lagi.' });
}
const audit = (store: Store, action: string, actor: string, detail: string) =>
  store.audit.push({ at: new Date().toISOString(), action, actor: maskEmail(actor), detail });

// Tombstone pembatalan WAJIB membawa alasan. Format lama hanya string ID
// (satu-satunya pemanggil saat itu payment_failed), jadi string lama dibaca
// sebagai payment_failed agar SUCCESS telat yang sah tetap bisa revival.
// Alasan lain (refund/chargeback/admin_cancelled/dll) TIDAK PERNAH revival:
// dulu tombstone refund tanpa baris komisi ikut terhapus oleh SUCCESS telat
// lalu komisi tercipta lagi, padahal uangnya sudah dikembalikan.
// Objek tombstone tanpa alasan BUKAN format lama: fail-closed sebagai
// unknown_cancelled, jangan ditebak payment_failed. Duplikat tombstone
// untuk order yang sama (data lama/merge) wajib dibaca semuanya: satu
// refund di antara payment_failed tetap mengunci, urutan array tidak
// boleh menentukan komisi hidup lagi.
const normalizeCancelReason = (reason: any): string => {
  const r = String(reason || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['payment_failed', 'failed', 'failure', 'fail', 'payment_fail', 'declined', 'denied', 'expired', 'payment_expired', '02'].includes(r)) return 'payment_failed';
  if (['charge_back', 'chargeback'].includes(r)) return 'chargeback';
  if (['refund', 'refunded'].includes(r)) return 'refund';
  if (['admin', 'admin_cancel', 'admin_canceled', 'admin_cancelled'].includes(r)) return 'admin_cancelled';
  return r || 'unknown_cancelled';
};
const commissionStatus = (c: any) => String(c?.status || '').trim().toLowerCase();
const cancelReasonStrength = (reason: string) =>
  reason === 'payment_failed' ? 0 : reason === 'unknown_cancelled' ? 1 : 2;
// Normalisasi teks snapshot/callback: fullwidth (Ｊ００００２, ＳＵＣＣＥＳＳ,
// ｕｓｅｒ@) dan sisipan zero-width dulu membuat order/kode/status/email
// yang sama terbaca beda — tombstone ASCII tidak mengenai antrean
// fullwidth, kode sah mengantre selamanya, dan komisi ke diri sendiri
// lewat ejaan fullwidth lolos cek self. Satu definisi untuk semua jalur.
const normalizeText = (v: any) => String(v || '').normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
const normalizeOrderId = (v: any) => normalizeText(v);
const normalizeAffiliateCode = (v: any) => normalizeText(v).toUpperCase();
const normalizePlanId = (v: any) => normalizeText(v).toLowerCase();
const normalizeTxStatus = (v: any) => normalizeText(v).toUpperCase();
const normalizeEmailBasic = (v: any) => normalizeText(v).toLowerCase().replace(/\.$/, '');
const isEmailShape = (v: any) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmailBasic(v));
// PIN tempelan fullwidth/digit non-Latin wajib sama dengan PIN ASCII
// yang dibuat di form; tanpa ini API langsung menolak PIN benar.
const normalizePinDigits = (v: any) => String(v || '').normalize('NFKC')
  .replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59]/g,
    (c) => { const n = c.charCodeAt(0);
      const base = n >= 0x0e50 ? 0x0e50 : n >= 0x09e6 ? 0x09e6 : n >= 0x0966 ? 0x0966 : n >= 0x06f0 ? 0x06f0 : 0x0660;
      return String(n - base); });
// Nominal uang: Number("49.000") = 49 (format Indonesia dibaca desimal),
// Number("1e6")/Number("0x10")/Number(true) juga lolos sebagai nominal
// sah. Snapshot outbox/baris legacy/pencairan berformat "49.000" dulu
// menghasilkan komisi Rp14 dari pembayaran Rp49.000, dan pencairan
// "20.000" hanya mengurangi saldo Rp20 (sisa bisa dicairkan lagi).
// Baca grup ribuan id-ID dengan benar; boolean/objek/array/notasi
// ilmiah/hex/sufiks sampah = NaN fail-closed.
// Digit Arab-Indic (٤٩٠٠٠) dan Arab-Indic Timur (۴۹۰۰۰) tidak diubah
// NFKC: nominal/rate yang diketik begitu dulu NaN (pencairan ditolak,
// komisi sah hilang invalid). Pemisah desimal/ribuan Arab (٫/٬) dan
// tanda persen Arab (٪) ikut dinormalkan ke bentuk ASCII.
// Pecahan vulgar (½jt, 1½jt) wajib diekspansi SEBELUM NFKC: NFKC
// mengubah "1½" menjadi "11⁄2" sehingga batas bilangan campuran
// hilang dan terbaca 11/2. Bentuk "(1/2)" menjaga batas itu:
// "1½jt" = 1,5jt, "½jt" = 500rb, dulu keduanya NaN.
const VULGAR_FRACTIONS: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4',
  '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6',
  '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
  '⅐': '1/7', '⅑': '1/9', '⅒': '1/10',
};
const expandVulgarFractions = (s: string) =>
  s.replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞⅐⅑⅒]/g, (c) => `(${VULGAR_FRACTIONS[c]})`).replace(/⁄/g, '/');
// Digit desimal Unicode selain Arab (Devanagari ४९०००, Thai ๔๙๐๐๐,
// Bengali, Tamil, Khmer, Myanmar, Jawa, Sunda, Bali, dll) juga tidak
// diubah NFKC: nominal/rate begitu dulu NaN sama seperti Arab-Indic
// sebelum lapis 21. Semua blok digit desimal BMP dinormalkan ke ASCII;
// pemisah desimal/ribuan Arab (٫/٬) dan persen Arab (٪) ikut.
const DIGIT_BLOCKS = [
  0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66,
  0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20,
  0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90,
  0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0,
  0xa9f0, 0xaa50, 0xabf0,
];
const normalizeDigits = (s: string) => [...s].map((c) => {
  const cp = c.codePointAt(0) || 0;
  const block = DIGIT_BLOCKS.find((b) => cp >= b && cp <= b + 9);
  return block ? String(cp - block) : c;
}).join('').replace(/\u066b/g, '.').replace(/\u066c/g, ',').replace(/\u066a/g, '%');
// Kata bilangan Indonesia yang lazim diketik user di simulasi/
// pencairan: "dua puluh ribu" (minimum pencairan), "sejuta",
// "setengah juta", "satu koma lima juta", "seratus lima puluh ribu"
// dulu NaN semua (ditolak/nol). Parser kata terbatas dan fail-closed:
// semua token wajib terkonsumsi, skala wajib menurun
// (triliun > miliar > juta > ribu), grup sebelum skala < 1000.
const WORD_ONES: Record<string, number> = {
  nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5,
  enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
};
const WORD_SCALES: Record<string, number> = {
  triliun: 1e12, trilyun: 1e12, miliar: 1e9, milyar: 1e9,
  juta: 1e6, jt: 1e6, ribu: 1e3, rb: 1e3, k: 1e3,
  // Lapis 27: satuan hitung Indonesia yang lazim diketik user
  // ("dua lusin" = 24, "satu gros" = 144, "dua kodi" = 40,
  // "setengah lusin" = 6) dulu NaN semua. Lapis 28: ejaan
  // Inggris yang lazim diketik user Indonesia ("dua dozen",
  // "satu gross", "setengah dozen") dan satuan hitung lain
  // ("dua pasang" = 4, "satu rim" = 500) dulu NaN semua.
  // Lapis 29: token internal hasil terjemahan satuan Inggris
  // sesudah kata bilangan Indonesia ("satu baker's dozen" = 13,
  // "satu great gross" = 1.728, "dua small gross" = 240).
  gros: 144, kodi: 20, lusin: 12, rim: 500, pasang: 2,
  bakersdozen: 13, greatgross: 1728, smallgross: 120,
};
// Satuan hitung (bukan skala uang): sesudahnya skala besar adalah
// pengali utuh ("dua lusin ribu" = 24.000) dan sisa di bawah
// satuan ikut terkalikan ("dua lusin lima ribu" = 29.000).
// "dozen"/"gross" sengaja tidak di sini: diterjemahkan di
// expandWordTokens hanya sesudah kata bilangan Indonesia agar
// sampah Inggris "2 dozen 500" tetap NaN.
const WORD_COUNT_UNITS: Record<string, number> = {
  gros: 144, kodi: 20, lusin: 12, rim: 500, pasang: 2,
  bakersdozen: 13, greatgross: 1728, smallgross: 120,
};
const WORD_SE_SCALES: Record<string, number> = {
  setriliun: 1e12, semiliar: 1e9, sejuta: 1e6, seribu: 1e3,
  segros: 144, sekodi: 20, selusin: 12, sepasang: 2, serim: 500,
};
const WORD_SE_COUNT_UNITS: Record<string, number> = {
  segros: 144, sekodi: 20, selusin: 12, sepasang: 2, serim: 500,
};
const WORD_FRACTIONS: Record<string, number> = {
  setengah: 1 / 2, seperdua: 1 / 2, sepertiga: 1 / 3, seperempat: 1 / 4,
  seperlima: 1 / 5, seperenam: 1 / 6, sepertujuh: 1 / 7,
  seperdelapan: 1 / 8, sepersembilan: 1 / 9, sepersepuluh: 1 / 10,
};
const WORD_DENOMINATORS: Record<string, number> = {
  perdua: 2, pertiga: 3, perempat: 4, perlima: 5, perenam: 6,
  pertujuh: 7, perdelapan: 8, persembilan: 9, persepuluh: 10,
};
// Grup kata < 1000: [seratus|X ratus] [sepuluh|sebelas|X belas|
// X puluh [Y]|Y]. Token sisa = NaN, tidak ditebak.
const parseWordGroup = (tokens: string[]): number => {
  // Campuran digit + satuan kata: "2 lusin", "2 lusin 5".
  if (tokens.length === 1 && /^\d+$/.test(tokens[0])) return Number(tokens[0]);
  // Lapis 28: pengali desimal/campuran digit di depan satuan
  // hitung + skala besar ("2,5 lusin ribu" = 30.000,
  // "2 1/2 lusin ribu" = 30.000, "dua 1/2 lusin" = 30) dulu
  // NaN padahal bentuk katanya terbaca. Desimal tepat 3 digit
  // tetap ambigu ribuan, tidak ditebak.
  if (tokens.length === 1 && /^\d+[.,]\d{1,2}$/.test(tokens[0]))
    return Number(tokens[0].replace(',', '.'));
  const digitFrac = tokens.length === 1 && tokens[0].match(/^\(?(\d+)\/(\d+)\)?$/);
  if (digitFrac && Number(digitFrac[2]) > 0) return Number(digitFrac[1]) / Number(digitFrac[2]);
  if (tokens.length === 2) {
    const mixed = tokens[1].match(/^\(?(\d+)\/(\d+)\)?$/);
    const whole = /^\d+$/.test(tokens[0]) ? Number(tokens[0])
      : tokens[0] in WORD_ONES ? WORD_ONES[tokens[0]] : NaN;
    if (mixed && Number(mixed[2]) > 0 && Number(mixed[1]) < Number(mixed[2])
      && Number.isFinite(whole)) return whole + Number(mixed[1]) / Number(mixed[2]);
  }
  let i = 0;
  let value = 0;
  let seen = false;
  if (tokens[i] === 'seratus') { value += 100; i++; seen = true; }
  else if (WORD_ONES[tokens[i]] >= 1 && tokens[i + 1] === 'ratus') {
    value += WORD_ONES[tokens[i]] * 100; i += 2; seen = true;
  }
  if (i < tokens.length) {
    if (tokens[i] === 'sepuluh') { value += 10; i++; }
    else if (tokens[i] === 'sebelas') { value += 11; i++; }
    else if (WORD_ONES[tokens[i]] >= 1 && tokens[i + 1] === 'belas') {
      value += 10 + WORD_ONES[tokens[i]]; i += 2;
    } else if (WORD_ONES[tokens[i]] >= 1 && tokens[i + 1] === 'puluh') {
      value += WORD_ONES[tokens[i]] * 10; i += 2;
      if (WORD_ONES[tokens[i]] >= 1) { value += WORD_ONES[tokens[i]]; i++; }
    } else if (tokens[i] in WORD_ONES) { value += WORD_ONES[tokens[i]]; i++; }
    else return NaN;
    seen = true;
  }
  return seen && i === tokens.length ? value : NaN;
};
// Ejaan gabung/spasi yang lazim diketik: "duapuluh ribu",
// "limaratus ribu", "sembilanbelas ribu", "sebelasribu",
// "duapuluhribu", dan pecahan spasi "dua per tiga juta" dulu NaN.
// Token dipecah/digabung dulu; token sampah tetap NaN di parser.
const expandWordTokens = (tokens: string[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    // Lapis 28: "dua dozen"/"satu gross"/"setengah dozen"
    // diterjemahkan ke satuan Indonesia hanya sesudah kata
    // bilangan/pecahan Indonesia; "2 dozen 500" tetap sampah.
    // Lapis 29: satuan Inggris lain yang sama lazimnya diketik
    // sesudah kata bilangan Indonesia dulu NaN semua: "satu
    // score"/"dua scores"/"setengah score" (= kodi), "dua
    // pair"/"setengah pair" (= pasang), "satu baker's dozen",
    // "satu great gross", "dua small gross", "setengah great
    // gross". Satuan sendirian tetap NaN di parser.
    // Lapis 30: rantai satuan Inggris sesudah satuan pertama
    // yang sudah diterjemahkan ("dua pair score" = 80, "dua
    // dozen score" = 480) dulu NaN karena token sebelumnya
    // bukan kata bilangan Indonesia lagi.
    const prevIdWord = i > 0 && (tokens[i - 1] in WORD_ONES
      || tokens[i - 1] in WORD_FRACTIONS || tokens[i - 1] in WORD_DENOMINATORS
      || out[out.length - 1] in WORD_COUNT_UNITS);
    // Lapis 30: jamak satuan majemuk sesudah kata bilangan
    // Indonesia ("dua bakers dozens", "dua great grosses",
    // "setengah small grosses") dulu NaN padahal bentuk
    // tunggalnya terbaca.
    if (prevIdWord && (w === "baker's" || w === 'bakers' || w === 'baker')
      && (tokens[i + 1] === 'dozen' || tokens[i + 1] === 'dozens')) {
      out.push('bakersdozen');
      i++;
      continue;
    }
    if (prevIdWord && (w === 'great' || w === 'small')
      && (tokens[i + 1] === 'gross' || tokens[i + 1] === 'grosses')) {
      out.push(w === 'great' ? 'greatgross' : 'smallgross');
      i++;
      continue;
    }
    if (prevIdWord && (w === 'dozen' || w === 'gross' || w === 'score'
      || w === 'scores' || w === 'pair' || w === 'pairs'
      // Lapis 31: "dua couple"/"setengah couple"/"satu couple
      // ribu" (= pasang) dulu NaN semua padahal "dua pair"
      // terbaca.
      || w === 'couple' || w === 'couples')) {
      out.push(w === 'dozen' ? 'lusin' : w === 'gross' ? 'gros'
        : w === 'score' || w === 'scores' ? 'kodi' : 'pasang');
      continue;
    }
    if (w === 'se' && tokens[i + 1] && `se${tokens[i + 1]}` in WORD_SE_SCALES) {
      out.push(`se${tokens[i + 1]}`);
      i++;
      continue;
    }
    if (w === 'per' && tokens[i + 1] && `per${tokens[i + 1]}` in WORD_DENOMINATORS) {
      out.push(`per${tokens[i + 1]}`);
      i++;
      continue;
    }
    const joined = w.match(/^(dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)(puluh|belas|ratus)$/);
    if (joined) { out.push(joined[1], joined[2]); continue; }
    // Lapis 28: ejaan gabung satuan hitung ("dualusin",
    // "satugros", "duakodi", "setengahlusin", "duapasang")
    // dulu NaN padahal bentuk spasinya terbaca.
    const joinedUnit = w.match(/^(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|setengah|seperdua|sepertiga|seperempat|seperlima|seperenam|sepertujuh|seperdelapan|sepersembilan|sepersepuluh)(lusin|gros|gross|kodi|dozen|pasang|rim|score|scores|pair|pairs|couple|couples)$/);
    if (joinedUnit) {
      out.push(joinedUnit[1],
        joinedUnit[2] === 'dozen' ? 'lusin' : joinedUnit[2] === 'gross' ? 'gros'
        : joinedUnit[2] === 'score' || joinedUnit[2] === 'scores' ? 'kodi'
        : joinedUnit[2] === 'pair' || joinedUnit[2] === 'pairs'
          || joinedUnit[2] === 'couple' || joinedUnit[2] === 'couples' ? 'pasang'
        : joinedUnit[2]);
      continue;
    }
    const scaleSuffix = w.match(/^(.+?)(triliun|trilyun|miliar|milyar|juta|ribu)$/);
    if (scaleSuffix && !(w in WORD_SCALES) && !(w in WORD_SE_SCALES)) {
      out.push(...expandWordTokens([scaleSuffix[1]]), scaleSuffix[2]);
      continue;
    }
    out.push(w);
  }
  return out;
};
const parseWordAmount = (t: string): number => {
  const sign = t.startsWith('-') ? -1 : 1;
  const body = t.replace(/^[+-]\s*/, '');
  const tokens = expandWordTokens(body.toLowerCase().split(/[\s-]+/).filter(Boolean));
  if (!tokens.length) return NaN;
  // Desimal lisan: "satu koma lima juta" = 1,5jt,
  // "empat puluh sembilan koma lima ribu" = 49,5rb.
  const komaAt = tokens.indexOf('koma');
  if (komaAt >= 0) {
    if (tokens.indexOf('koma', komaAt + 1) >= 0) return NaN;
    // "koma lima juta" = 0,5jt (kiri kosong = nol); campuran angka
    // "1 koma lima juta"/"satu koma 5 juta" ikut terbaca.
    const leftTokens = tokens.slice(0, komaAt);
    const left = !leftTokens.length ? 0
      : leftTokens.length === 1 && /^\d+$/.test(leftTokens[0])
        ? Number(leftTokens[0]) : parseWordGroup(leftTokens);
    let right = tokens.slice(komaAt + 1);
    let scale = 1;
    // Lapis 34: desimal lisan + couple/ratus/puluh dulu NaN
    // semua ("satu koma lima couple ratus" = 300, "satu koma
    // lima ratus ribu" = 150.000, "satu koma lima couple
    // dozen" = 36, "dua koma lima couple ratus" = 500) padahal
    // bentuk pecahan katanya dan desimal Inggrisnya ("one
    // point five couple hundred") terbaca. Ratus/puluh adalah
    // satuan grup 100/10 di ekor desimal, pasang di depannya
    // berantai pengali seperti couple+satuan lain.
    const komaGroupUnit = (w: string) => w === 'ratus' ? 100 : w === 'puluh' ? 10 : 0;
    if (right.length >= 2 && right[right.length - 1] in WORD_SCALES
      && WORD_SCALES[right[right.length - 1]] >= 1000
      && komaGroupUnit(right[right.length - 2])) {
      scale = komaGroupUnit(right[right.length - 2])
        * WORD_SCALES[right[right.length - 1]];
      right = right.slice(0, -2);
      if (right[right.length - 1] === 'pasang') { scale *= 2; right = right.slice(0, -1); }
    } else if (right.length >= 2 && komaGroupUnit(right[right.length - 1])) {
      scale = komaGroupUnit(right[right.length - 1]);
      right = right.slice(0, -1);
      if (right[right.length - 1] === 'pasang') { scale *= 2; right = right.slice(0, -1); }
    } else if (right.length >= 3 && right[right.length - 2] === 'pasang'
      && right[right.length - 1] in WORD_COUNT_UNITS
      && right[right.length - 1] !== 'pasang') {
      scale = 2 * WORD_COUNT_UNITS[right[right.length - 1]];
      right = right.slice(0, -2);
    } else if (right.length >= 2 && right[right.length - 2] in WORD_COUNT_UNITS
      && right[right.length - 1] in WORD_SCALES
      && WORD_SCALES[right[right.length - 1]] >= 1000) {
      scale = WORD_COUNT_UNITS[right[right.length - 2]]
        * WORD_SCALES[right[right.length - 1]];
      right = right.slice(0, -2);
    } else if (right.length && right[right.length - 1] in WORD_SCALES) {
      scale = WORD_SCALES[right[right.length - 1]];
      right = right.slice(0, -1);
    }
    // Lapis 36: desimal lisan + rantai satuan + sisa dulu NaN
    // semua ("satu koma lima couple ratus lima puluh" = 350,
    // "satu koma lima ratus lima puluh" = 200, "dua koma lima
    // couple ratus lima puluh ribu" = 550.000) padahal tanpa
    // sisa terbaca. Sisa wajib di bawah satuan terakhir rantai.
    if (right.some((w) => !(w in WORD_ONES || /^\d+$/.test(w)))) {
      const orig = tokens.slice(komaAt + 1);
      let d = 0;
      while (d < orig.length && (orig[d] in WORD_ONES || /^\d+$/.test(orig[d]))) d++;
      const tail = orig.slice(d);
      const unitOf = (w: string) => WORD_COUNT_UNITS[w] ?? komaGroupUnit(w) ?? 0;
      let c = 0; let chain = 1; let bound = 0; const seenU = new Set<string>();
      while (c < tail.length && unitOf(tail[c]) && !seenU.has(tail[c])
        && (c === 0 || tail[c] === 'pasang' || tail[c - 1] === 'pasang'
          || unitOf(tail[c]) > unitOf(tail[c - 1]))) {
        seenU.add(tail[c]); chain *= unitOf(tail[c]); bound = unitOf(tail[c]); c++;
      }
      if (!Number.isFinite(left) || !d || c < 1) return NaN;
      const digits = orig.slice(0, d)
        .map((w) => (w in WORD_ONES ? WORD_ONES[w] : w)).join('');
      const decimal = left + Number(digits) / 10 ** digits.length;
      // Lapis 38: desimal + rantai menurun ("satu koma lima
      // gros ratus dan lima puluh ribu" = 366.000) dulu NaN;
      // satuan kedua tambahan utuh, sama seperti pecahan kata.
      let value = decimal * chain;
      if (c === 1 && tail[0] !== 'pasang' && unitOf(tail[1])
        && unitOf(tail[1]) < unitOf(tail[0])) {
        // Lapis 39: desimal + rantai menurun 3+ tanpa dan
        // ("satu koma lima rim gros lusin lima ribu" = 911.000).
        value = decimal * unitOf(tail[0]);
        let prev = unitOf(tail[0]); c = 1;
        const seenD = new Set([tail[0]]);
        while (c < tail.length && unitOf(tail[c]) && tail[c] !== 'pasang'
          && !seenD.has(tail[c]) && unitOf(tail[c]) < prev) {
          seenD.add(tail[c]); value += unitOf(tail[c]);
          prev = unitOf(tail[c]); bound = prev; c++;
        }
      } else if (c >= 2 && tail[0] !== 'pasang'
        && unitOf(tail[1]) < unitOf(tail[0])) return NaN;
      let rest = tail.slice(c);
      // Lapis 37: sisa berskala berawalan dan ("satu koma lima
      // couple ratus dan lima puluh ribu" = 350.000) dulu NaN
      // padahal tanpa dan terbaca.
      if (rest[0] === 'dan') rest = rest.slice(1);
      if (!rest.length) return sign * value;
      if (rest[0] in WORD_SCALES && WORD_SCALES[rest[0]] >= 1000) {
        const sc = WORD_SCALES[rest[0]];
        const rem = rest.length === 1 ? 0 : parseWordAmount(rest.slice(1).join(' '));
        return Number.isFinite(rem) && rem >= 0 && rem < sc
          ? sign * (value * sc + rem) : NaN;
      }
      if (rest.length >= 2 && rest[rest.length - 1] in WORD_SCALES
        && WORD_SCALES[rest[rest.length - 1]] >= 1000) {
        const rem = parseWordGroup(rest.slice(0, -1));
        return Number.isFinite(rem) && rem >= 0 && rem < bound
          ? sign * (value + rem) * WORD_SCALES[rest[rest.length - 1]] : NaN;
      }
      // Lapis 37: sisa berskala + ekor ("satu koma lima couple
      // ratus lima puluh ribu lima" = 350.005) dulu NaN.
      const scAt = rest.findIndex((w) => w in WORD_SCALES && WORD_SCALES[w] >= 1000);
      if (scAt >= 1 && scAt < rest.length - 1) {
        const rem = parseWordGroup(rest.slice(0, scAt));
        const tailTokens = rest[scAt + 1] === 'dan' ? rest.slice(scAt + 2) : rest.slice(scAt + 1);
        const tailVal = parseWordAmount(tailTokens.join(' '));
        const sc = WORD_SCALES[rest[scAt]];
        return Number.isFinite(rem) && rem >= 0 && rem < bound
          && Number.isFinite(tailVal) && tailVal >= 0 && tailVal < sc
          ? sign * ((value + rem) * sc + tailVal) : NaN;
      }
      const rem = parseWordGroup(rest);
      return Number.isFinite(rem) && rem >= 0 && rem < bound
        ? sign * (value + rem) : NaN;
    }
    if (!Number.isFinite(left) || !right.length
      || !right.every((w) => w in WORD_ONES || /^\d+$/.test(w))) return NaN;
    const digits = right.map((w) => (w in WORD_ONES ? WORD_ONES[w] : w)).join('');
    return sign * (left + Number(digits) / 10 ** digits.length) * scale;
  }
  // Lapis 29: pecahan digit sesudah & + sisa dulu NaN padahal
  // bentuk katanya terbaca: "dua lusin & 1/2 lima" = 35,
  // "dua lusin & 1/2 lima ribu" = 35.000, "dua lusin & 1/2
  // ribu lima" = 30.005, "dua gros & 1/2 lusin lima" = 299.
  // Pecahan adalah pecahan dari satuan/skala kepala (atau
  // satuan ekor bila disebut), sisa wajib di bawahnya.
  const ampAt = tokens.indexOf('&');
  if (ampAt >= 0 && /^\d+\/\d+$/.test(tokens[ampAt + 1] || '')) {
    const [num, den] = tokens[ampAt + 1].split('/').map(Number);
    if (!(den > 0) || num >= den) return NaN;
    const left = tokens.slice(0, ampAt);
    let right = tokens.slice(ampAt + 2);
    const leftUnit = WORD_COUNT_UNITS[left[left.length - 1]]
      ?? WORD_SE_COUNT_UNITS[left[left.length - 1]]
      ?? WORD_SCALES[left[left.length - 1]]
      ?? WORD_SE_SCALES[left[left.length - 1]];
    if (!leftUnit) {
      const whole = parseWordGroup(left);
      return Number.isFinite(whole) && !right.length
        ? sign * (whole + num / den) : NaN;
    }
    const base = parseWordAmount(left.join(' '));
    if (!Number.isFinite(base)) return NaN;
    let bound = leftUnit;
    let fracValue = (num / den) * leftUnit;
    if (right.length && right[0] in WORD_COUNT_UNITS) {
      if (WORD_COUNT_UNITS[right[0]] === leftUnit) return NaN;
      bound = WORD_COUNT_UNITS[right[0]];
      fracValue = (num / den) * bound;
      right = right.slice(1);
    }
    if (!right.length) return sign * (base + fracValue);
    if (right[0] in WORD_SCALES && WORD_SCALES[right[0]] >= 1000) {
      const scale = WORD_SCALES[right[0]];
      const rest = right.slice(1);
      const remainder = !rest.length ? 0 : parseWordAmount(rest.join(' '));
      if (!Number.isFinite(remainder) || remainder < 0 || remainder >= scale) return NaN;
      return sign * ((base + fracValue) * scale + remainder);
    }
    if (right[right.length - 1] in WORD_SCALES
      && WORD_SCALES[right[right.length - 1]] >= 1000) {
      const remainder = parseWordGroup(right.slice(0, -1));
      if (!Number.isFinite(remainder) || remainder < 0 || remainder >= bound) return NaN;
      return sign * (base + fracValue + remainder)
        * WORD_SCALES[right[right.length - 1]];
    }
    const remainder = parseWordGroup(right);
    if (!Number.isFinite(remainder) || remainder < 0 || remainder >= bound) return NaN;
    return sign * (base + fracValue + remainder);
  }
  // Pecahan kata: "setengah juta", "tiga perempat juta",
  // "satu setengah juta", "dua setengah" (= 2,5).
  const fracAt = tokens.findIndex((w) => w in WORD_FRACTIONS || w in WORD_DENOMINATORS);
  if (fracAt >= 0) {
    let frac: number;
    let head: string[];
    let tail: string[];
    if (tokens[fracAt] in WORD_DENOMINATORS) {
      // Bentuk dua token "tiga perempat": pembilang tepat sebelum.
      if (fracAt === 0 || !(tokens[fracAt - 1] in WORD_ONES)
        || WORD_ONES[tokens[fracAt - 1]] < 1) return NaN;
      frac = WORD_ONES[tokens[fracAt - 1]] / WORD_DENOMINATORS[tokens[fracAt]];
      head = tokens.slice(0, fracAt - 1);
      tail = tokens.slice(fracAt + 1);
    } else {
      frac = WORD_FRACTIONS[tokens[fracAt]];
      head = tokens.slice(0, fracAt);
      tail = tokens.slice(fracAt + 1);
    }
    if (tail.length === 1 && tail[0] in WORD_SCALES) {
      // Lapis 28: pecahan dari satuan hitung di kepala lalu
      // skala besar ("dua lusin setengah ribu" = 30.000,
      // "selusin setengah ribu" = 18.000, "sekodi setengah
      // ribu" = 30.000) dulu NaN karena kepala bukan grup kata.
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]];
      if (headUnit && WORD_SCALES[tail[0]] >= 1000) {
        const base = parseWordAmount(head.join(' '));
        return Number.isFinite(base)
          ? sign * (base + frac * headUnit) * WORD_SCALES[tail[0]] : NaN;
      }
      // Lapis 29: pecahan satuan lain sesudah kepala satuan
      // dulu NaN padahal Inggrisnya terbaca: "dua gros
      // setengah lusin" = 294, "dua lusin setengah gros" = 96,
      // "selusin setengah gros" = 84. Satuan sama tetap NaN.
      if (headUnit && tail[0] in WORD_COUNT_UNITS) {
        if (WORD_COUNT_UNITS[tail[0]] === headUnit) return NaN;
        const base = parseWordAmount(head.join(' '));
        return Number.isFinite(base)
          ? sign * (base + frac * WORD_COUNT_UNITS[tail[0]]) : NaN;
      }
      const whole = head.length ? parseWordGroup(head) : 0;
      return Number.isFinite(whole) ? sign * (whole + frac) * WORD_SCALES[tail[0]] : NaN;
    }
    // Lapis 28: pecahan satuan hitung + skala besar, dengan
    // sisa di bawah satuan ikut terkalikan ("setengah lusin
    // ribu" = 6.000, "satu setengah lusin ribu" = 18.000,
    // "setengah lusin lima ribu" = 11.000, "tiga perempat
    // lusin ribu" = 9.000) dulu NaN semua padahal bentuk
    // Inggrisnya ("half a dozen thousand") terbaca.
    // Lapis 34: rantai pasang+ratus/puluh+skala ("satu
    // setengah couple ratus ribu" = 300.000) jangan ditelan
    // blok ini (sisa ratus/puluh bukan grup kata); dinilai
    // blok pecahan ratus/puluh di bawah.
    if (tail.length >= 2 && tail[0] in WORD_COUNT_UNITS
      && !(tail[0] === 'pasang' && (tail[1] === 'ratus' || tail[1] === 'puluh'))
      // Lapis 38: rantai satuan/sisa berawalan dan jangan
      // ditelan blok satuan tunggal ini — dulu utuh hilang
      // lewat fallback campuran ("satu setengah lusin ratus
      // dan lima puluh ribu" terbaca 650.000, harusnya
      // 1.850.000) atau NaN ("setengah couple kodi lusin dan
      // lima ribu" = 245.000).
      && !(tail[1] in WORD_COUNT_UNITS || tail[1] === 'ratus'
        || tail[1] === 'puluh' || tail[1] === 'dan')
      && tail[tail.length - 1] in WORD_SCALES
      && WORD_SCALES[tail[tail.length - 1]] >= 1000) {
      const unit = WORD_COUNT_UNITS[tail[0]];
      const rest = tail.slice(1, -1);
      const remainder = !rest.length ? 0 : parseWordGroup(rest);
      if (!Number.isFinite(remainder) || remainder < 0 || remainder >= unit) return NaN;
      // Lapis 29: kepala berakhir satuan lain ("dua gros
      // setengah lusin ribu" = 150.000) dulu NaN karena kepala
      // bukan grup kata; satuan sama tetap NaN fail-closed.
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]];
      if (headUnit) {
        if (headUnit === unit) return NaN;
        const base = parseWordAmount(head.join(' '));
        return Number.isFinite(base)
          ? sign * (base + frac * unit + remainder)
            * WORD_SCALES[tail[tail.length - 1]] : NaN;
      }
      const whole = head.length ? parseWordGroup(head) : 0;
      if (!Number.isFinite(whole)) return NaN;
      return sign * ((whole + frac) * unit + remainder)
        * WORD_SCALES[tail[tail.length - 1]];
    }
    // Sisa + skala besar sesudah pecahan satuan di kepala:
    // "dua lusin setengah lima ribu" = 35.000.
    if (tail.length >= 2 && tail[tail.length - 1] in WORD_SCALES
      && WORD_SCALES[tail[tail.length - 1]] >= 1000) {
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]];
      if (headUnit) {
        const remainder = parseWordGroup(tail.slice(0, -1));
        const base = parseWordAmount(head.join(' '));
        if (!Number.isFinite(base) || !Number.isFinite(remainder)
          || remainder < 0 || remainder >= headUnit) return NaN;
        return sign * (base + frac * headUnit + remainder)
          * WORD_SCALES[tail[tail.length - 1]];
      }
    }
    // Lapis 34 kritis nilai salah: pecahan + (couple) ratus/
    // puluh dulu membuang utuhnya di jalur campuran ("satu
    // setengah couple ratus" terbaca 100, harusnya 300; "dua
    // setengah couple ratus" 200, harusnya 500; "satu setengah
    // ratus" 50, harusnya 150; "satu setengah couple puluh"
    // 10, harusnya 30) atau NaN ("tiga perempat ratus" = 75,
    // "satu setengah ratus ribu" = 150.000). Ratus/puluh kini
    // satuan grup 100/10 di ekor pecahan; pasang di depannya
    // berantai pengali, sisa wajib di bawah satuan grup.
    const fracGroupUnit = (w: string) => w === 'ratus' ? 100 : w === 'puluh' ? 10 : 0;
    // Lapis 39: kepala ratus/puluh + satuan menurun tanpa dan
    // ("setengah ratus kodi lusin lima ribu" = 87.000) dinilai
    // blok rantai menurun di bawah, bukan blok grup ini.
    if (tail.length && ((fracGroupUnit(tail[0])
      && !(tail[1] in WORD_COUNT_UNITS
        && WORD_COUNT_UNITS[tail[1]] < fracGroupUnit(tail[0])))
      || (tail[0] === 'pasang' && fracGroupUnit(tail[1])))) {
      const chained = tail[0] === 'pasang';
      const unit = fracGroupUnit(tail[chained ? 1 : 0]);
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]];
      let value: number;
      if (headUnit && !chained) {
        const base = parseWordAmount(head.join(' '));
        if (!Number.isFinite(base)) return NaN;
        value = base + frac * unit;
      } else {
        if (headUnit) return NaN;
        const whole = head.length ? parseWordGroup(head) : 0;
        if (!Number.isFinite(whole)) return NaN;
        value = (whole + frac) * (chained ? 2 : 1) * unit;
      }
      let rest = tail.slice(chained ? 2 : 1);
      // Lapis 37: "satu setengah couple ratus dan lima puluh
      // ribu" dulu terbaca 150.000 (utuh hilang di jalur
      // campuran) harusnya 350.000; dan sebelum sisa berskala
      // adalah penanda sisa, sama seperti and Inggris.
      if (rest[0] === 'dan') rest = rest.slice(1);
      if (!rest.length) return sign * value;
      if (rest[0] in WORD_SCALES && WORD_SCALES[rest[0]] >= 1000) {
        const scale = WORD_SCALES[rest[0]];
        const remTokens = rest.slice(1);
        const remainder = !remTokens.length ? 0 : parseWordAmount(remTokens.join(' '));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < scale
          ? sign * (value * scale + remainder) : NaN;
      }
      if (rest.length >= 2 && rest[rest.length - 1] in WORD_SCALES
        && WORD_SCALES[rest[rest.length - 1]] >= 1000) {
        const remainder = parseWordGroup(rest.slice(0, -1));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
          ? sign * (value + remainder) * WORD_SCALES[rest[rest.length - 1]] : NaN;
      }
      const remainder = parseWordGroup(rest);
      return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
        ? sign * (value + remainder) : NaN;
    }
    // Lapis 32: rantai pecahan couple/pasang + satuan dalam
    // kata Indonesia ("setengah couple dozen" = 12, "satu
    // setengah couple dozen" = 36, "dua setengah couple dozen"
    // = 60, "setengah couple dozen lima" = 17, "setengah
    // couple dozen ribu" = 12.000) dulu NaN padahal bentuk
    // Inggrisnya ("half a couple dozen") terbaca. Hanya
    // pasang di depan yang berantai pengali; "setengah lusin
    // pasang" tetap 8 (tambahan), satuan sama tetap NaN.
    // Lapis 35: rantai menaik bukan hanya pasang ("setengah
    // lusin ratus" = 600, "setengah kodi ratus" = 1.000) dulu
    // NaN; menurun tetap tambahan ("setengah lusin pasang"
    // = 8, "setengah gros ratus" = 172).
    // Lapis 36: rantai tiga satuan ("setengah couple kodi
    // ratus" = 2.000, "setengah lusin couple ratus" = 1.200,
    // "setengah lusin kodi ratus" = 12.000) dulu NaN, dan
    // se-satuan di ekor membuang utuhnya ("satu setengah
    // selusin ratus" terbaca 600, harusnya 1.800; "dua
    // setengah selusin ratus" 1.200, harusnya 3.000). Rantai
    // wajib menaik atau berpenanda pasang/couple; menurun
    // polos tetap tambahan/NaN seperti sebelumnya.
    const chainUnitOf = (w: string) => WORD_COUNT_UNITS[w]
      ?? WORD_SE_COUNT_UNITS[w] ?? fracGroupUnit(w) ?? 0;
    let chainLen = 0; let chainProd = 1; const chainSeen = new Set<string>();
    while (chainLen < tail.length && chainUnitOf(tail[chainLen])
      && !chainSeen.has(tail[chainLen])
      && (chainLen === 0 || tail[0] === 'pasang' || tail[chainLen] === 'pasang'
        || tail[chainLen - 1] === 'pasang'
        // Lapis 38: satuan kedua menurun adalah tambahan
        // ("setengah gros ratus lima puluh ribu" = 222.000,
        // "setengah rim ratus ribu" = 350.000) dulu NaN
        // tanpa dan, padahal dengan dan terbaca.
        || chainLen === 1
        // Lapis 39: rantai menurun 3+ satuan tanpa dan
        // ("setengah rim gros lusin lima ribu" = 411.000,
        // "dua setengah rim gros lusin lima ribu" = 1.411.000)
        // dulu NaN; tiap satuan berikutnya tambahan utuh.
        || (chainUnitOf(tail[chainLen]) < chainUnitOf(tail[chainLen - 1])
          && chainUnitOf(tail[chainLen - 1]) < chainUnitOf(tail[chainLen - 2]))
        || chainUnitOf(tail[chainLen]) > chainUnitOf(tail[chainLen - 1]))) {
      chainSeen.add(tail[chainLen]);
      chainProd *= chainUnitOf(tail[chainLen]);
      chainLen++;
    }
    if (chainLen >= 2
      && !(chainLen === 2 && tail[1] === 'pasang' && chainUnitOf(tail[0]) > 2)
      && (tail[0] === 'pasang' || chainUnitOf(tail[1]) > chainUnitOf(tail[0])
        || tail[1] === 'pasang'
        || (chainUnitOf(tail[1]) < chainUnitOf(tail[0])
          && tail.slice(0, chainLen).every((w, idx) => idx === 0
            || chainUnitOf(w) < chainUnitOf(tail[idx - 1]))))
      && !(head[head.length - 1] in WORD_COUNT_UNITS)
      && !(head[head.length - 1] in WORD_SE_COUNT_UNITS)) {
      const whole = head.length ? parseWordGroup(head) : 0;
      if (!Number.isFinite(whole)) return NaN;
      const unit = chainUnitOf(tail[chainLen - 1]);
      const decreasing = chainLen >= 2 && tail[0] !== 'pasang'
        && !tail.slice(0, chainLen).includes('pasang')
        && tail.slice(0, chainLen).every((w, idx) => idx === 0
          || chainUnitOf(w) < chainUnitOf(tail[idx - 1]));
      const value = decreasing
        ? (whole + frac) * chainUnitOf(tail[0])
          + tail.slice(1, chainLen).reduce((a, w) => a + chainUnitOf(w), 0)
        : (whole + frac) * chainProd;
      let rest = tail.slice(chainLen);
      // Lapis 37: "setengah lusin ratus dan lima puluh ribu"
      // dulu terbaca 50.600 harusnya 650.000.
      if (rest[0] === 'dan') rest = rest.slice(1);
      if (!rest.length) return sign * value;
      if (rest[0] in WORD_SCALES && WORD_SCALES[rest[0]] >= 1000) {
        const scale = WORD_SCALES[rest[0]];
        const remTokens = rest.slice(1);
        const remainder = !remTokens.length ? 0 : parseWordAmount(remTokens.join(' '));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < scale
          ? sign * (value * scale + remainder) : NaN;
      }
      if (rest.length >= 2 && rest[rest.length - 1] in WORD_SCALES
        && WORD_SCALES[rest[rest.length - 1]] >= 1000) {
        const remainder = parseWordGroup(rest.slice(0, -1));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
          ? sign * (value + remainder) * WORD_SCALES[rest[rest.length - 1]] : NaN;
      }
      // Lapis 38: sisa berskala + ekor tanpa dan ("setengah
      // lusin ratus lima puluh ribu lima" = 650.005) dulu NaN
      // padahal dengan dan terbaca.
      const scAt = rest.findIndex((w) => w in WORD_SCALES
        && WORD_SCALES[w] >= 1000);
      if (scAt >= 1 && scAt < rest.length - 1) {
        const rem = parseWordGroup(rest.slice(0, scAt));
        const tailTokens = rest[scAt + 1] === 'dan'
          ? rest.slice(scAt + 2) : rest.slice(scAt + 1);
        const tailVal = parseWordAmount(tailTokens.join(' '));
        const sc = WORD_SCALES[rest[scAt]];
        return Number.isFinite(rem) && rem >= 0 && rem < unit
          && Number.isFinite(tailVal) && tailVal >= 0 && tailVal < sc
          ? sign * ((value + rem) * sc + tailVal) : NaN;
      }
      const remainder = parseWordGroup(rest);
      return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
        ? sign * (value + remainder) : NaN;
    }
    // Lapis 29: pecahan satuan + sisa kata tanpa skala besar
    // dulu NaN semua padahal bentuk digitnya ("1/2 lusin lima"
    // = 11) terbaca: "setengah lusin lima" = 11, "satu setengah
    // lusin lima" = 23, "tiga perempat lusin lima" = 14,
    // "setengah kodi lima" = 15, "setengah lusin 5" = 11.
    // Sisa wajib di bawah satuan ("setengah lusin lima belas"
    // tetap NaN fail-closed). Ekor skala lalu sisa adalah sisa
    // sesudah skala: "setengah lusin ribu lima" = 6.005,
    // "setengah lusin ribu lima ratus" = 6.500.
    if (tail.length >= 2 && tail[0] in WORD_COUNT_UNITS) {
      const unit = WORD_COUNT_UNITS[tail[0]];
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]];
      if (headUnit && headUnit === unit) return NaN;
      const base = headUnit ? parseWordAmount(head.join(' '))
        : (head.length ? parseWordGroup(head) : 0);
      if (!Number.isFinite(base)) return NaN;
      const unitValue = headUnit ? base + frac * unit : (base + frac) * unit;
      if (tail[1] in WORD_SCALES && WORD_SCALES[tail[1]] >= 1000) {
        const scale = WORD_SCALES[tail[1]];
        const rest = tail.slice(2);
        const remainder = !rest.length ? 0 : parseWordAmount(rest.join(' '));
        if (!Number.isFinite(remainder) || remainder < 0 || remainder >= scale) return NaN;
        return sign * (unitValue * scale + remainder);
      }
      const restTokens = tail.slice(1);
      const remainder = restTokens.length === 1
        && (restTokens[0] in WORD_COUNT_UNITS || restTokens[0] in WORD_SE_COUNT_UNITS)
        ? (WORD_COUNT_UNITS[restTokens[0]] ?? WORD_SE_COUNT_UNITS[restTokens[0]])
        : parseWordGroup(restTokens);
      if (!Number.isFinite(remainder) || remainder < 0 || remainder >= unit) return NaN;
      return sign * (unitValue + remainder);
    }
    // Lapis 29: sisa sesudah pecahan satuan/skala di kepala
    // dulu NaN: "dua lusin setengah lima" = 35, "selusin
    // setengah lima" = 23, "sekodi setengah lima" = 35,
    // "satu juta setengah lima" = 1.500.005. Ekor skala lalu
    // sisa: "dua lusin setengah ribu lima" = 30.005. Sisa
    // wajib di bawah satuan/skala kepala.
    if (tail.length) {
      const headUnit = WORD_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SE_COUNT_UNITS[head[head.length - 1]]
        ?? WORD_SCALES[head[head.length - 1]]
        ?? WORD_SE_SCALES[head[head.length - 1]];
      if (!headUnit) return NaN;
      const base = parseWordAmount(head.join(' '));
      if (!Number.isFinite(base)) return NaN;
      if (tail[0] in WORD_SCALES && WORD_SCALES[tail[0]] >= 1000) {
        const scale = WORD_SCALES[tail[0]];
        const rest = tail.slice(1);
        const remainder = !rest.length ? 0 : parseWordAmount(rest.join(' '));
        if (!Number.isFinite(remainder) || remainder < 0 || remainder >= scale) return NaN;
        return sign * ((base + frac * headUnit) * scale + remainder);
      }
      // "dua gros setengah selusin" = 294 (pecahan dari
      // selusin), bukan 372; satuan sama tetap NaN.
      if (tail.length === 1 && tail[0] in WORD_SE_COUNT_UNITS) {
        const seUnit = WORD_SE_COUNT_UNITS[tail[0]];
        return seUnit === headUnit ? NaN : sign * (base + frac * seUnit);
      }
      const remainder = parseWordGroup(tail);
      if (!Number.isFinite(remainder) || remainder < 0 || remainder >= headUnit) return NaN;
      return sign * (base + frac * headUnit + remainder);
    }
    if (!head.length) return sign * frac;
    // "satu juta setengah" = 1,5jt: pecahan dari skala terakhir kepala.
    const headScale = WORD_SCALES[head[head.length - 1]]
      ?? WORD_SE_SCALES[head[head.length - 1]];
    if (headScale) {
      const base = parseWordAmount(head.join(' '));
      return Number.isFinite(base) ? sign * (base + frac * headScale) : NaN;
    }
    const whole = parseWordGroup(head);
    return Number.isFinite(whole) ? sign * (whole + frac) : NaN;
  }
  let total = 0;
  let lastScale = Infinity;
  let i = 0;
  let seen = false;
  while (i < tokens.length) {
    if (tokens[i] in WORD_SCALES && WORD_SCALES[tokens[i]] >= 1000
      && Object.values(WORD_COUNT_UNITS).includes(lastScale) && total > 0) {
      // Satuan hitung lalu skala besar adalah pengali utuh:
      // "dua lusin ribu" = 24.000, "selusin ribu" = 12.000,
      // "satu gros ribu" = 144.000 dulu NaN (skala naik).
      // Lapis 30: great gross (1.728) lebih besar dari ribu,
      // jadi "dua great gross ribu" = 3.456.000 dulu NaN
      // padahal Inggrisnya ("two great gross thousand")
      // terbaca; skala besar sesudah satuan hitung tetap
      // pengali utuh walau nilainya di bawah satuan.
      total *= WORD_SCALES[tokens[i]];
      lastScale = WORD_SCALES[tokens[i]];
      i++;
      seen = true;
      continue;
    }
    if (tokens[i] in WORD_SE_SCALES) {
      const scale = WORD_SE_SCALES[tokens[i]];
      // Lapis 30: ekor se-satuan adalah tambahan satu satuan
      // walau lebih besar dari kepala ("dua pasang sekodi" =
      // 24, "sepasang sekodi lima" = 27, "selusin segros" =
      // 156) dulu NaN; bentuk sebaliknya sudah terbaca.
      // Satuan sama tetap NaN fail-closed.
      const seAddition = total > 0 && tokens[i] in WORD_SE_COUNT_UNITS
        && Object.values(WORD_COUNT_UNITS).includes(lastScale)
        && scale !== lastScale;
      if (scale >= lastScale && !seAddition) return NaN;
      total += scale;
      lastScale = scale;
      i++;
      seen = true;
      continue;
    }
    // Lapis 30: rantai satuan hitung langsung adalah pengali
    // urutan apa pun seperti Inggrisnya ("dua kodi pasang" =
    // 80, "dua gros lusin" = 3.456, "selusin pasang" = 24,
    // "dua pair score" = 80) dulu NaN bila satuan kedua lebih
    // kecil. Satuan sama tetap NaN; tambahan eksplisit
    // bergrup ("satu gros dua lusin") tidak berubah.
    if (tokens[i] in WORD_COUNT_UNITS && total > 0
      && Object.values(WORD_COUNT_UNITS).includes(lastScale)) {
      const unit = WORD_COUNT_UNITS[tokens[i]];
      if (unit === lastScale) return NaN;
      total *= unit;
      lastScale = unit;
      i++;
      seen = true;
      continue;
    }
    let j = i;
    while (j < tokens.length && !(tokens[j] in WORD_SCALES)) j++;
    const group = parseWordGroup(tokens.slice(i, j));
    if (!Number.isFinite(group)) return NaN;
    if (j < tokens.length) {
      const scale = WORD_SCALES[tokens[j]];
      // Lapis 28: sisa di bawah satuan hitung lalu skala besar
      // ikut terkalikan utuh ("dua lusin lima ribu" = 29.000,
      // "satu gros seratus ribu" = 244.000, "satu gros dua
      // lusin lima ribu" = 173.000, "2 lusin 5 ribu" = 29.000)
      // dulu NaN padahal bentuk Inggrisnya ("two dozen five
      // thousand") terbaca. Sisa >= satuan ambigu ("dua lusin
      // lima puluh ribu") tetap NaN fail-closed.
      if (scale >= 1000 && scale > lastScale
        && Object.values(WORD_COUNT_UNITS).includes(lastScale)
        && group > 0 && group < lastScale) {
        total = (total + group) * scale;
        lastScale = scale;
        i = j + 1;
        seen = true;
        continue;
      }
      if (scale >= lastScale || group <= 0) return NaN;
      total += group * scale;
      lastScale = scale;
      i = j + 1;
    } else {
      total += group;
      i = j;
    }
    seen = true;
  }
  return seen ? sign * total : NaN;
};
// Mode EN wajib menerjemahkan selengkap mungkin, tetapi nominal yang
// diketik Inggris di simulasi/pencairan ("twenty thousand" = minimum
// pencairan, "forty-nine thousand", "half a million", rate "thirty
// percent") dulu NaN semua. Parser kata Inggris terbatas fail-closed
// sama seperti Indonesia: semua token terkonsumsi, skala menurun
// (trillion > billion > million > thousand), grup sebelum skala
// < 1000, "a/an" = satu hanya di depan hundred/skala/pecahan.
const EN_ONES: Record<string, number> = {
  zero: 0, oh: 0, nought: 0, naught: 0, one: 1, two: 2, three: 3,
  four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
// Penyebut pecahan kata Inggris: "one third million" / "two thirds
// of a million" / rate "one third" dulu NaN semua (hanya half/
// quarter yang dikenal). Bentuk tunggal hanya berpasangan pembilang
// a/one, bentuk jamak pembilang 2+ ("two halves", "three quarters").
const EN_DENOMINATORS: Record<string, number> = {
  half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4,
  fourth: 4, fourths: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6,
  seventh: 7, sevenths: 7, eighth: 8, eighths: 8, ninth: 9,
  ninths: 9, tenth: 10, tenths: 10, hundredth: 100, hundredths: 100,
  // Lapis 25: penyebut di atas tenth dulu NaN ("one twentieth
  // million", "five sixteenths million", rate "one thousandth").
  eleventh: 11, elevenths: 11, twelfth: 12, twelfths: 12,
  thirteenth: 13, thirteenths: 13, fourteenth: 14, fourteenths: 14,
  fifteenth: 15, fifteenths: 15, sixteenth: 16, sixteenths: 16,
  seventeenth: 17, seventeenths: 17, eighteenth: 18, eighteenths: 18,
  nineteenth: 19, nineteenths: 19, twentieth: 20, twentieths: 20,
  thirtieth: 30, thirtieths: 30, fortieth: 40, fortieths: 40,
  fiftieth: 50, fiftieths: 50, sixtieth: 60, sixtieths: 60,
  seventieth: 70, seventieths: 70, eightieth: 80, eightieths: 80,
  ninetieth: 90, ninetieths: 90, thousandth: 1000, thousandths: 1000,
};
const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};
const EN_SCALES: Record<string, number> = {
  trillion: 1e12, billion: 1e9, million: 1e6, thousand: 1e3,
  // Lapis 32: skala Indonesia sesudah kepala Inggris/campuran
  // ("a couple ribu" = 2.000, "a couple juta" = 2jt, "a dozen
  // ribu" = 12.000, "half a couple ribu" = 1.000) dulu NaN
  // padahal kepala Indonesianya ("dua couple ribu") terbaca.
  triliun: 1e12, miliar: 1e9, juta: 1e6, jt: 1e6, ribu: 1e3, rb: 1e3,
};
// Satuan hitung Inggris + Indonesia campuran. Pecahan sesudah
// utuh berakhir satuan adalah pecahan dari satuan itu:
// "a score and a half" = 30, bukan 20,5.
const EN_COUNT_UNITS: Record<string, number> = {
  dozen: 12, gross: 144, score: 20, bakersdozen: 13,
  greatgross: 1728, smallgross: 120, hundred: 100,
  lusin: 12, gros: 144, kodi: 20, pasang: 2, rim: 500,
  // Lapis 33: skala grup Indonesia sesudah kepala campuran
  // ("a couple ratus ribu" = 200.000, "a couple puluh ribu" =
  // 20.000, "a pair ratus" = 200) dulu NaN padahal kepala
  // Indonesianya ("dua ratus ribu") terbaca.
  ratus: 100, puluh: 10,
  // Lapis 29: "a pair"/"two pairs"/"half a pair" (= pasang)
  // dulu NaN semua padahal satuan Indonesianya terbaca.
  pair: 2,
  // Lapis 31: couple adalah satuan hitung penuh (= pair):
  // "two couple"/"half a couple"/"1/2 couple dozen" dulu NaN,
  // dan "a couple and a half" terbaca 2,5 padahal pecahan
  // sesudah satuan adalah pecahan dari satuan itu (= 3,
  // sama seperti "a pair and a half").
  couple: 2,
  // Lapis 30: se-satuan Indonesia di frasa Inggris/campuran
  // ("a couple selusin" = 24, "a couple sekodi" = 40,
  // "half a sepasang" = 1) dulu NaN semua.
  selusin: 12, segros: 144, sekodi: 20, sepasang: 2, serim: 500,
  // Lapis 40: "ten" satuan rantai menurun Inggris meniru
  // puluh ("half a rim dozen ten five" = 277, "one point
  // five rim dozen ten five" = 777) dulu NaN padahal bentuk
  // Indonesianya ("setengah rim lusin puluh lima") terbaca.
  // Hanya di peta rantai ini, bukan grup Inggris, agar "ten"
  // polos tetap bilangan 10.
  ten: 10,
};
const parseEnglishUnder100 = (tokens: string[]): number => {
  const t = tokens.filter((w) => w !== '&');
  if (!t.length) return NaN;
  if (t.length === 1 && (t[0] === 'a' || t[0] === 'an')) return 1;
  // Lapis 26: pengali digit polos ("2 dozen" = 24, "12 dozen" =
  // 144, "2 dozen five" = 29) dulu NaN karena hanya kata bilangan
  // yang dikenal sebagai pengali dozen/hundred.
  if (t.length === 1 && /^\d+$/.test(t[0])) return Number(t[0]);
  // "a couple dozen" = 24, "couple thousand" = 2.000 dulu NaN.
  if (t[t.length - 1] === 'couple' && (t.length === 1 || (t.length === 2 && (t[0] === 'a' || t[0] === 'an')))) return 2;
  // Lapis 29: bentuk baku "a couple of dozen"/"a couple of
  // scores"/"a couple of thousand"/"a couple of hundred"
  // dulu NaN padahal tanpa "of" terbaca.
  if ((t.length === 3 && (t[0] === 'a' || t[0] === 'an') && t[1] === 'couple' && t[2] === 'of')
    || (t.length === 2 && t[0] === 'couple' && t[1] === 'of')) return 2;
  // Pengali pecahan digit: "1/2 dozen thousand" = 6.000,
  // "2 1/2 dozen thousand" = 30.000 dulu NaN.
  const digitFrac = t.length === 1 && t[0].match(/^(\d+)\/(\d+)$/);
  if (digitFrac && Number(digitFrac[2]) > 0) return Number(digitFrac[1]) / Number(digitFrac[2]);
  const digitMixed = t.length === 2 && /^\d+$/.test(t[0]) && t[1].match(/^(\d+)\/(\d+)$/);
  if (digitMixed && Number(digitMixed[2]) > 0)
    return Number(t[0]) + Number(digitMixed[1]) / Number(digitMixed[2]);

  if (t[0] in EN_TENS) {
    if (t.length === 1) return EN_TENS[t[0]];
    if (t.length === 2 && EN_ONES[t[1]] >= 1 && EN_ONES[t[1]] <= 9)
      return EN_TENS[t[0]] + EN_ONES[t[1]];
    return NaN;
  }
  if (t.length === 1 && t[0] in EN_ONES) return EN_ONES[t[0]];
  return NaN;
};
const parseEnglishGroup = (tokens: string[]): number => {
  // Lapis 27 kritis nilai salah: "and" antar-unit adalah tambah,
  // bukan pengali. "a gross and a dozen" dulu 1.740 (harusnya
  // 156), "a dozen and a gross" 1.872 (156), "a hundred and a
  // dozen" 1.212 (112), "a dozen and a hundred five" 1.305
  // (117); "five and a dozen"/"a dozen and twenty"/"a dozen and
  // a dozen" dulu NaN. Pengecualian pengali gabungan berakhir
  // hundred: "a hundred and five dozen" tetap 105 dozen.
  if (tokens.includes('&')) {
    const segments: string[][] = [[]];
    for (const w of tokens) {
      if (w === '&') segments.push([]);
      else segments[segments.length - 1].push(w);
    }
    const unitWords = ['hundred', 'dozen', 'gross', 'score', 'bakersdozen', 'greatgross', 'smallgross', 'lusin', 'gros', 'kodi', 'pasang', 'rim', 'pair', 'couple', 'selusin', 'segros', 'sekodi', 'sepasang', 'serim', 'ratus', 'puluh'];
    const values = segments.map((seg) => parseEnglishGroup(seg));
    const laterStartsUnit = segments.slice(1).some((seg) =>
      (seg[0] === 'a' || seg[0] === 'an') && unitWords.includes(seg[1] || ''));
    const firstEndsUnit = unitWords.includes(segments[0][segments[0].length - 1] || '');
    const laterEndsUnitPlain = segments.slice(1).some((seg) =>
      unitWords.includes(seg[seg.length - 1] || '') && seg[0] !== 'a' && seg[0] !== 'an');
    const firstEndsHundred = segments[0][segments[0].length - 1] === 'hundred';
    if (segments.every((seg) => seg.length) && values.every(Number.isFinite)
      && (laterStartsUnit || firstEndsUnit)
      && !(firstEndsHundred && laterEndsUnitPlain && !laterStartsUnit))
      return values.reduce((a, b) => a + b, 0);
  }
  // Pengali grup boleh desimal digit ("1.5 dozen" = 18, "1.5
  // hundred" = 150) atau grup kata lain ("one hundred dozen" =
  // 1.200, "fifteen hundred dozen" = 18.000, "a dozen gross" =
  // 1.728) — dulu semuanya NaN karena pengali hanya <100 kata.
  const groupMult = (head: string[]): number => {
    if (head.length === 1 && /^\d{1,3}(,\d{3})+$/.test(head[0]))
      return Number(head[0].replace(/,/g, ''));
    if (head.length === 1 && /^\d+(?:[.,]\d{1,2})?$/.test(head[0]))
      return Number(head[0].replace(',', '.'));
    return parseEnglishGroup(head);
  };
  // "fifteen hundred" = 1.500, "twenty-five hundred" = 2.500,
  // "eleven hundred thousand" = 1,1jt dulu NaN: pengali hundred
  // Inggris boleh belasan/puluhan, bukan hanya 1-9/a. "a dozen"
  // = 12, "two dozen five" = 29. Lapis 26: gross = 12 dozen =
  // 144 ("a gross", "two gross" = 288); "dozen"/"gross"
  // sendirian tetap NaN (gross ambigu arti kotor). Unit utama =
  // token unit terakhir: "one hundred dozen" pengalinya hundred,
  // "a dozen hundred"/"a dozen gross" unitnya yang terakhir.
  // Sisa sesudah unit wajib di bawah unitnya.
  // Lapis 27: "baker's dozen" = 13, "great gross" = 1.728,
  // "small gross" = 120, "a score"/"two score" = 20/40 dulu NaN.
  const UNITS: Record<string, number> = {
    hundred: 100, dozen: 12, gross: 144, score: 20,
    bakersdozen: 13, greatgross: 1728, smallgross: 120,
    // Lapis 28: satuan Indonesia di frasa Inggris/campuran
    // ("two lusin" = 24, "half a lusin" = 6, "two gros" =
    // 288, "a kodi" = 20, "two pasang" = 4, "a rim" = 500)
    // dulu NaN semua.
    lusin: 12, gros: 144, kodi: 20, pasang: 2, rim: 500, pair: 2, couple: 2,
    ratus: 100, puluh: 10,
    selusin: 12, segros: 144, sekodi: 20, sepasang: 2, serim: 500,
  };
  // Lapis 31: "couple" polos = 2 (satuan lain sendirian tetap
  // NaN); tanpa ini jalur unit menelan bentuk polosnya.
  if (tokens.length === 1 && tokens[0] === 'couple') return 2;
  let at = -1;
  for (let i = 0; i < tokens.length; i++) if (tokens[i] in UNITS) at = i;
  if (at >= 0) {
    const unitWord = tokens[at];
    const unit = UNITS[unitWord];
    if (tokens.indexOf(unitWord) !== at) return NaN; // unit sama dobel
    const head = tokens.slice(0, at);
    // Lapis 32: se-satuan Indonesia berarti satu satuan itu
    // sendiri, jadi boleh jadi kepala rantai tanpa pengali:
    // "sepasang couple" = 4, "selusin couple" = 24, "sekodi
    // couple" = 40, "sepasang dozen" = 24 dulu NaN padahal
    // bentuk sebaliknya ("a couple sepasang") terbaca.
    const seUnits = ['selusin', 'segros', 'sekodi', 'sepasang', 'serim'];
    if (!head.length && unitWord !== 'hundred' && unitWord !== 'bakersdozen'
      && !seUnits.includes(unitWord)) return NaN;
    const mult = !head.length ? 1 : groupMult(head);
    if (!Number.isFinite(mult) || mult <= 0) return NaN;
    if ((unitWord === 'hundred' || unitWord === 'ratus') && mult >= 100) return NaN;
    const rest = tokens.slice(at + 1);
    if (!rest.length) return mult * unit;
    let tail = parseEnglishGroup(rest);
    // Lapis 32: sisa kata bilangan Indonesia sesudah satuan
    // campuran ("a couple lusin lima" = 29, "a couple selusin
    // lima" = 29, "a couple pasang satu" = 5, "selusin couple
    // lima" = 29) dulu NaN padahal sisa Inggrisnya terbaca.
    // Sisa tetap wajib di bawah satuan.
    if (!Number.isFinite(tail)) tail = parseWordAmount(rest.join(' '));
    // Lapis 32: rantai satuan besar lalu couple/pair + sisa
    // ("selusin couple lima" = 29, "a dozen couple five" = 29,
    // "sekodi couple lima" = 45) dulu NaN karena sisa dinilai
    // terhadap satuan terakhir (2). Sisa wajib di bawah satuan
    // hitung terbesar di rantai (hundred bukan satuan hitung
    // di sini: "a hundred dozen fifty" tetap NaN).
    const bound = Math.max(unit,
      ...head.filter((w) => w !== 'hundred' && w !== 'ratus' && w in UNITS).map((w) => UNITS[w]));
    return Number.isFinite(tail) && tail >= 0 && tail < bound ? mult * unit + tail : NaN;
  }
  return parseEnglishUnder100(tokens);
};
const parseEnglishWordAmount = (t: string): number => {
  const sign = t.startsWith('-') ? -1 : 1;
  const body = t.replace(/^[+-]\s*/, '');
  // "and" dipertahankan sebagai penanda '&': "one and a half
  // million" = 1,5jt, tetapi "one-half million" = 500rb. Dulu
  // "and" dibuang sehingga keduanya sama dan "one-half million"
  // terbaca 1,5jt (3x lipat), rate "one-half" jadi 1,5% bukan
  // 50%, "thirty and one-half percent" jadi 31,5% bukan 30,5%.
  // Koma antar kata ("one million, two hundred thousand") dan
  // em/en dash ("twenty\u2014thousand") dulu NaN.
  const rawTokens = body.toLowerCase()
    .replace(/([a-z]),\s*/g, '$1 ')
    .split(/[\s\-\u2013\u2014]+/)
    .map((w) => (w === 'and' ? '&' : w))
    .filter(Boolean);
  // Lapis 26: penyebut majemuk "twenty-first"/"thirty-seconds"
  // dulu NaN (catatan pending v25). Gabung puluhan + ordinal
  // satuan jadi token penyebut sintetis denom:<n>[s].
  const EN_ORDINAL_UNITS: Record<string, number> = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
    sixth: 6, seventh: 7, eighth: 8, ninth: 9,
    firsts: 1, seconds: 2, thirds: 3, fourths: 4, fifths: 5,
    sixths: 6, sevenths: 7, eighths: 8, ninths: 9,
  };
  const tokens: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const w = rawTokens[i];
    const next = rawTokens[i + 1];
    // Lapis 33: kepala/sisa kata bilangan Indonesia di frasa
    // couple+skala campuran dulu NaN semua: "dua puluh couple
    // ribu" = 40.000, "sebelas couple ribu" = 22.000, "dua
    // belas couple" = 24, "a couple ribu dan lima" = 2.005,
    // "setengah ratus" = 50. Frasa Indonesia murni sudah
    // terbaca parser kata sebelum jalur ini, jadi terjemahan
    // hanya menolong bentuk campuran; sampah tetap NaN.
    const ID_ONES_EN: Record<string, string> = {
      satu: 'one', dua: 'two', tiga: 'three', empat: 'four',
      lima: 'five', enam: 'six', tujuh: 'seven', delapan: 'eight',
      sembilan: 'nine', sepuluh: 'ten', sebelas: 'eleven',
    };
    const ID_TENS_EN: Record<string, string> = {
      dua: 'twenty', tiga: 'thirty', empat: 'forty', lima: 'fifty',
      enam: 'sixty', tujuh: 'seventy', delapan: 'eighty',
      sembilan: 'ninety',
    };
    const ID_TEEN_EN: Record<string, string> = {
      dua: 'twelve', tiga: 'thirteen', empat: 'fourteen',
      lima: 'fifteen', enam: 'sixteen', tujuh: 'seventeen',
      delapan: 'eighteen', sembilan: 'nineteen',
    };
    // Lapis 34: "a couple" + grup kata Indonesia >= 10 dulu
    // NaN semua ("a couple dua puluh lima ribu" = 50.000,
    // "a couple lima belas ribu" = 30.000, "a couple sepuluh
    // ribu" = 20.000, "a couple dua ratus ribu" = 400.000,
    // "a couple lima ratus" = 1.000) padahal kepala
    // Indonesianya ("dua puluh lima couple ribu") dan bentuk
    // ratus-nya ("a couple ratus lima puluh ribu") terbaca.
    // Grup < 10 tetap NaN fail-closed ("a couple lima", sama
    // seperti "a couple five"). Hasil couple x grup ditulis
    // sebagai digit agar skala sesudahnya tetap pengali utuh.
    if ((w === 'couple' || w === 'couples') && next
      && (next in ID_ONES_EN || next === 'seratus')) {
      let group = NaN;
      let span = 0;
      for (let len = Math.min(5, rawTokens.length - i - 1); len >= 1; len--) {
        const v = parseWordGroup(rawTokens.slice(i + 1, i + 1 + len));
        if (Number.isFinite(v) && v >= 10) { group = v; span = len; break; }
      }
      // Dobel grup sesudahnya tetap sampah ("a couple dua
      // puluh puluh", "a couple dua puluh lima puluh ribu").
      if (span && ['ratus', 'puluh', 'belas'].includes(rawTokens[i + 1 + span])) span = 0;
      if (span) {
        let mult = 1;
        const prev = tokens[tokens.length - 1];
        if (prev === 'a' || prev === 'an') tokens.pop();
        else if (prev && (prev in EN_ONES || /^\d+$/.test(prev))) {
          mult = prev in EN_ONES ? EN_ONES[prev] : Number(prev);
          tokens.pop();
        }
        tokens.push(String(mult * 2 * group));
        i += span;
        continue;
      }
    }
    // Lapis 34: "seratus couple ribu" = 200.000 dan "seratus
    // lima puluh couple" = 300 dulu NaN padahal "dua ratus
    // couple ribu" dan "a hundred fifty couple" terbaca.
    // Lapis 36: "1/2 a couple hundred" / "1/2 a dozen" /
    // "2 1/2 a couple hundred" dulu NaN padahal tanpa "a"
    // terbaca; "a" sesudah pecahan digit sebelum satuan/skala
    // adalah artikel, bukan pengali.
    if (/^\d+\/\d+$/.test(w) && (next === 'a' || next === 'an')
      && (rawTokens[i + 2] in EN_COUNT_UNITS || rawTokens[i + 2] in EN_SCALES
        || ['pairs', 'scores', 'dozens', 'grosses', 'couples'].includes(rawTokens[i + 2]))) {
      tokens.push(w); i++; continue;
    }
    if (w === 'seratus') { tokens.push('hundred'); continue; }
    if (w === 'dan') {
      if (!tokens.length || !next || next === 'dan' || next === '&') return NaN;
      tokens.push('&'); continue;
    }
    if (ID_TENS_EN[w] && next === 'puluh') { tokens.push(ID_TENS_EN[w]); i++; continue; }
    if (ID_TEEN_EN[w] && next === 'belas') { tokens.push(ID_TEEN_EN[w]); i++; continue; }
    if (w === 'setengah') { tokens.push('half'); continue; }
    if (ID_ONES_EN[w]) { tokens.push(ID_ONES_EN[w]); continue; }
    // Lapis 30: jamak satuan majemuk ("two bakers dozens",
    // "two great grosses", "2 small grosses") dulu NaN.
    if ((w === "baker's" || w === 'bakers' || w === 'baker')
      && (next === 'dozen' || next === 'dozens')) {
      tokens.push('bakersdozen'); i++; continue;
    }
    if (w === 'great' && (next === 'gross' || next === 'grosses')) { tokens.push('greatgross'); i++; continue; }
    if (w === 'small' && (next === 'gross' || next === 'grosses')) { tokens.push('smallgross'); i++; continue; }
    if (w === 'dozens') { tokens.push('dozen'); continue; }
    if (w === 'grosses') { tokens.push('gross'); continue; }
    if (w === 'scores') { tokens.push('score'); continue; }
    if (w === 'pairs') { tokens.push('pair'); continue; }
    if (w === 'couples') { tokens.push('couple'); continue; }
    // Lapis 31: "of" sesudah satuan hitung dulu NaN semua
    // ("a pair of dozen", "a score of dozen", "a couple of
    // a dozen", "two couple of dozen") padahal tanpa "of"
    // terbaca; "a pair of five" tetap NaN (sisa >= satuan).
    // Lapis 32: "of" sebelum satuan majemuk ("a couple of
    // bakers dozen" = 26, "a couple of great gross" = 3.456,
    // "a pair of small gross" = 240, "a couple of a bakers
    // dozen" = 26) dulu NaN karena token majemuknya belum
    // digabung saat "of" dinilai; tanpa "of" terbaca.
    const compoundAt = (k: number) =>
      ((rawTokens[k] === "baker's" || rawTokens[k] === 'bakers' || rawTokens[k] === 'baker')
        && (rawTokens[k + 1] === 'dozen' || rawTokens[k + 1] === 'dozens'))
      || ((rawTokens[k] === 'great' || rawTokens[k] === 'small')
        && (rawTokens[k + 1] === 'gross' || rawTokens[k + 1] === 'grosses'));
    if (w === 'of' && tokens.length
      && (tokens[tokens.length - 1] in EN_COUNT_UNITS)
      && next && (next in EN_COUNT_UNITS || next in EN_SCALES
        || ['pairs', 'scores', 'dozens', 'grosses', 'couples'].includes(next)
        || compoundAt(i + 1)
        || ((next === 'a' || next === 'an')
          && (rawTokens[i + 2] in EN_COUNT_UNITS || rawTokens[i + 2] in EN_SCALES
            || compoundAt(i + 2))))) {
      if (next === 'a' || next === 'an') i++;
      continue;
    }
    if (w === 'of' && tokens[tokens.length - 1] === 'couple' && !next) continue;
    if (w in EN_TENS && next && next in EN_ORDINAL_UNITS) {
      tokens.push(`denom:${EN_TENS[w] + EN_ORDINAL_UNITS[next]}${next.endsWith('s') ? 's' : ''}`);
      i++;
    } else tokens.push(w);
  }
  if (!tokens.length || (tokens.length === 1 && (tokens[0] === 'a' || tokens[0] === 'an'))) return NaN;
  const pointAt = tokens.indexOf('point');
  if (pointAt >= 0) {
    if (tokens.indexOf('point', pointAt + 1) >= 0) return NaN;
    const leftTokens = tokens.slice(0, pointAt);
    const left = !leftTokens.length ? 0
      : leftTokens.length === 1 && /^\d+$/.test(leftTokens[0])
        ? Number(leftTokens[0]) : parseEnglishGroup(leftTokens);
    let right = tokens.slice(pointAt + 1);
    let scale = 1;
    // Lapis 26: ekor dozen/gross sesudah desimal kata ("one point
    // five dozen" = 18, "point five dozen" = 6, "two point five
    // dozen thousand" = 30.000) dulu NaN.
    // Lapis 31: rantai couple+satuan sesudah desimal kata
    // ("one point five couple dozen" = 36) dulu NaN.
    if (right.length >= 2 && right[right.length - 2] === 'couple'
      && right[right.length - 1] in EN_COUNT_UNITS) {
      scale = 2 * EN_COUNT_UNITS[right[right.length - 1]];
      right = right.slice(0, -2);
    } else if (right.length >= 2 && right[right.length - 2] in EN_COUNT_UNITS
      && right[right.length - 1] in EN_SCALES) {
      scale = EN_COUNT_UNITS[right[right.length - 2]]
        * EN_SCALES[right[right.length - 1]];
      right = right.slice(0, -2);
    } else if (right.length && right[right.length - 1] in EN_COUNT_UNITS) {
      scale = EN_COUNT_UNITS[right[right.length - 1]];
      right = right.slice(0, -1);
    } else if (right.length && right[right.length - 1] in EN_SCALES) {
      scale = EN_SCALES[right[right.length - 1]];
      right = right.slice(0, -1);
    }
    // Lapis 36: desimal kata + rantai satuan + sisa dulu NaN
    // ("one point five couple hundred and fifty" = 350,
    // "one point five hundred and fifty" = 200, "one point
    // five dozen five" = 23) padahal tanpa sisa terbaca.
    if (right.some((w) => !((w in EN_ONES && EN_ONES[w] <= 9) || /^\d+$/.test(w)))) {
      const orig = tokens.slice(pointAt + 1);
      let d = 0;
      while (d < orig.length && ((orig[d] in EN_ONES && EN_ONES[orig[d]] <= 9)
        || /^\d+$/.test(orig[d]))) d++;
      const tail = orig.slice(d);
      let c = 0; let chain = 1; let bound = 0; const seenU = new Set<string>();
      while (c < tail.length && tail[c] in EN_COUNT_UNITS && !seenU.has(tail[c])
        && (c === 0 || tail[c] === 'couple' || tail[c - 1] === 'couple'
          || EN_COUNT_UNITS[tail[c]] > EN_COUNT_UNITS[tail[c - 1]])) {
        seenU.add(tail[c]); chain *= EN_COUNT_UNITS[tail[c]];
        bound = EN_COUNT_UNITS[tail[c]]; c++;
      }
      if (!Number.isFinite(left) || !d || c < 1) return NaN;
      const digits = orig.slice(0, d)
        .map((w) => (w in EN_ONES ? EN_ONES[w] : w)).join('');
      const decimal = left + Number(digits) / 10 ** digits.length;
      // Lapis 38: desimal + rantai menurun ("one point five
      // gross hundred and fifty thousand" = 366.000) dulu NaN.
      let value = decimal * chain;
      if (c === 1 && tail[0] !== 'couple' && tail[1] in EN_COUNT_UNITS
        && EN_COUNT_UNITS[tail[1]] < EN_COUNT_UNITS[tail[0]]) {
        // Lapis 39: desimal EN + rantai menurun 3+ tanpa and
        // ("one point five rim gross dozen five thousand"
        // = 911.000) dulu NaN.
        value = decimal * EN_COUNT_UNITS[tail[0]];
        let prev = EN_COUNT_UNITS[tail[0]]; c = 1;
        const seenD = new Set([tail[0]]);
        while (c < tail.length && tail[c] in EN_COUNT_UNITS
          && tail[c] !== 'couple' && tail[c] !== 'pair'
          && !seenD.has(tail[c]) && EN_COUNT_UNITS[tail[c]] < prev) {
          seenD.add(tail[c]); value += EN_COUNT_UNITS[tail[c]];
          prev = EN_COUNT_UNITS[tail[c]]; bound = prev; c++;
        }
      } else if (c >= 2 && tail[0] !== 'couple'
        && EN_COUNT_UNITS[tail[1]] < EN_COUNT_UNITS[tail[0]]) return NaN;
      let rest = tail.slice(c);
      if (rest[0] === '&') rest = rest.slice(1);
      if (!rest.length) return sign * value;
      if (rest[0] in EN_SCALES) {
        const sc = EN_SCALES[rest[0]];
        const rem = rest.length === 1 ? 0 : parseEnglishWordAmount(rest.slice(1).join(' '));
        return Number.isFinite(rem) && rem >= 0 && rem < sc
          ? sign * (value * sc + rem) : NaN;
      }
      if (rest.length >= 2 && rest[rest.length - 1] in EN_SCALES) {
        const rem = parseEnglishGroup(rest.slice(0, -1));
        return Number.isFinite(rem) && rem >= 0 && rem < bound
          ? sign * (value + rem) * EN_SCALES[rest[rest.length - 1]] : NaN;
      }
      // Lapis 37: sisa berskala + ekor ("one point five couple
      // hundred and fifty thousand and five" = 350.005) dulu NaN.
      const scAt = rest.findIndex((w) => w in EN_SCALES);
      if (scAt >= 1 && scAt < rest.length - 1) {
        const rem = parseEnglishGroup(rest.slice(0, scAt));
        const tailTokens = rest[scAt + 1] === '&' ? rest.slice(scAt + 2) : rest.slice(scAt + 1);
        let tailVal = parseEnglishGroup(tailTokens);
        if (!Number.isFinite(tailVal)) tailVal = parseEnglishWordAmount(tailTokens.join(' '));
        const sc = EN_SCALES[rest[scAt]];
        return Number.isFinite(rem) && rem >= 0 && rem < bound
          && Number.isFinite(tailVal) && tailVal >= 0 && tailVal < sc
          ? sign * ((value + rem) * sc + tailVal) : NaN;
      }
      const rem = parseEnglishGroup(rest);
      return Number.isFinite(rem) && rem >= 0 && rem < bound
        ? sign * (value + rem) : NaN;
    }
    if (!Number.isFinite(left) || !right.length
      || !right.every((w) => (w in EN_ONES && EN_ONES[w] <= 9) || /^\d+$/.test(w))) return NaN;
    const digits = right.map((w) => (w in EN_ONES ? EN_ONES[w] : w)).join('');
    return sign * (left + Number(digits) / 10 ** digits.length) * scale;
  }
  // Lapis 29: pecahan satuan + sisa kata dulu NaN semua padahal
  // bentuk digitnya ("1/2 dozen five" = 11) terbaca: "half a
  // dozen five" = 11, "one and a half dozen five" = 23, "a
  // dozen and a half five" = 23, "a score and a half five" =
  // 35, "half a dozen five thousand" = 11.000, "half a dozen
  // thousand five" = 6.005, "a gross and a half dozen five" =
  // 155. Sisa wajib di bawah satuan ("half a dozen fifteen"
  // tetap NaN), satuan ekor sama dengan satuan kepala tetap
  // NaN. base = utuh (pengali bila bound 0, nilai satuan/skala
  // bila bound > 0), tail sudah dibersihkan of/a/an/&.
  const finishFracTail = (base: number, frac: number, bound: number, tailIn: string[]): number => {
    if (!Number.isFinite(base)) return NaN;
    let tail = tailIn;
    if (tail.length >= 2 && tail[0] === 'one'
      && (tail[1] in EN_COUNT_UNITS || tail[1] in EN_SCALES)) tail = tail.slice(1);
    // Lapis 30: pecahan dari couple ("half a couple dozen
    // five" = 17, "half a couple thousand five" = 1.005)
    // dulu NaN padahal "a couple dozen five" terbaca.
    // Lapis 35: rantai satuan menaik sesudah pecahan bukan hanya
    // couple ("half a pair hundred" = 100, "half a dozen
    // hundred" = 600, "half a score hundred" = 1.000, "half a
    // pair dozen" = 12) dulu NaN; satuan menurun tetap
    // tambahan ("half a gross hundred" = 172). Sisa berawalan
    // and ("half a couple hundred and fifty" = 150, "half a
    // couple dozen and five" = 17) dulu NaN padahal tanpa and
    // terbaca.
    // Lapis 36: rantai tiga satuan ("half a couple dozen
    // hundred" = 1.200, "half a couple score dozen" = 240,
    // "half a dozen score hundred" = 12.000) dulu NaN; rantai
    // ekor aditif sesudah utuh bersatuan ("a couple and a
    // half dozen hundred" = 602, "a score and a half dozen
    // hundred" = 620) dulu NaN padahal ekor satu satuan
    // aditif terbaca (74/62). Menurun polos tetap tambahan.
    const chainOf = (arr: string[]) => {
      let len = 0; let prod = 1; const seenU = new Set<string>();
      while (len < arr.length && arr[len] in EN_COUNT_UNITS && !seenU.has(arr[len])
        && (len === 0 || arr[0] === 'couple' || arr[0] === 'pair' || arr[len] === 'couple'
          || arr[len - 1] === 'couple'
          // Lapis 38: satuan kedua menurun tambahan ("half a
          // gross hundred fifty thousand" = 222.000, "half a
          // score dozen five thousand" = 27.000) dulu NaN
          // tanpa and, padahal dengan and terbaca.
          || len === 1
          // Lapis 39: rantai menurun 3+ satuan tanpa and
          // ("half a gross score dozen five thousand"
          // = 109.000, "half a great gross gross dozen five
          // thousand" = 1.025.000, "half a small gross score
          // dozen five" = 97, "half a hundred score dozen
          // five thousand" = 87.000) dulu NaN.
          || (EN_COUNT_UNITS[arr[len]] < EN_COUNT_UNITS[arr[len - 1]]
            && EN_COUNT_UNITS[arr[len - 1]] < EN_COUNT_UNITS[arr[len - 2]])
          || EN_COUNT_UNITS[arr[len]] > EN_COUNT_UNITS[arr[len - 1]])) {
        seenU.add(arr[len]); prod *= EN_COUNT_UNITS[arr[len]]; len++;
      }
      return { len, prod };
    };
    const tailChain = chainOf(tail);
    if (tailChain.len >= 2
      && !(tailChain.len === 2 && tail[1] === 'couple' && EN_COUNT_UNITS[tail[0]] > 2)
      && (tail[0] === 'couple' || tail[0] === 'pair'
        || EN_COUNT_UNITS[tail[1]] > EN_COUNT_UNITS[tail[0]]
        || tail[1] === 'couple'
        || (EN_COUNT_UNITS[tail[1]] < EN_COUNT_UNITS[tail[0]]
          && tail.slice(0, tailChain.len).every((w, idx) => idx === 0
            || EN_COUNT_UNITS[w] < EN_COUNT_UNITS[tail[idx - 1]])))) {
      const unit = EN_COUNT_UNITS[tail[tailChain.len - 1]];
      const decreasing = tailChain.len >= 2 && tail[0] !== 'couple'
        && tail[0] !== 'pair'
        && !tail.slice(0, tailChain.len).includes('couple')
        && !tail.slice(0, tailChain.len).includes('pair')
        && tail.slice(0, tailChain.len).every((w, idx) => idx === 0
          || EN_COUNT_UNITS[w] < EN_COUNT_UNITS[tail[idx - 1]]);
      const value = decreasing
        ? (bound ? base : (base + frac) * EN_COUNT_UNITS[tail[0]])
          + tail.slice(1, tailChain.len)
            .reduce((a, w) => a + EN_COUNT_UNITS[w], 0)
        : bound ? base + frac * tailChain.prod
        : (base + frac) * tailChain.prod;
      const rest = tail[tailChain.len] === '&'
        ? tail.slice(tailChain.len + 1) : tail.slice(tailChain.len);
      if (!rest.length) return value;
      // Lapis 31: "half a couple dozen thousand" = 12.000
      // dulu NaN (ekor skala sesudah satuan couple).
      if (rest[0] in EN_SCALES) {
        const scale = EN_SCALES[rest[0]];
        const remTokens = rest.slice(1);
        if (!remTokens.length) return value * scale;
        let remainder = parseEnglishGroup(remTokens);
        if (!Number.isFinite(remainder)) remainder = parseEnglishWordAmount(remTokens.join(' '));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < scale
          ? value * scale + remainder : NaN;
      }
      if (rest.length >= 2 && rest[rest.length - 1] in EN_SCALES) {
        const remainder = parseEnglishGroup(rest.slice(0, -1));
        return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
          ? (value + remainder) * EN_SCALES[rest[rest.length - 1]] : NaN;
      }
      // Lapis 38: sisa berskala + ekor tanpa and ("half a
      // dozen hundred fifty thousand five" = 650.005) dulu
      // NaN padahal dengan and terbaca.
      const scAt = rest.findIndex((w) => w in EN_SCALES);
      if (scAt >= 1 && scAt < rest.length - 1) {
        const rem = parseEnglishGroup(rest.slice(0, scAt));
        const tailTokens = rest[scAt + 1] === '&'
          ? rest.slice(scAt + 2) : rest.slice(scAt + 1);
        let tailVal = parseEnglishGroup(tailTokens);
        if (!Number.isFinite(tailVal))
          tailVal = parseEnglishWordAmount(tailTokens.join(' '));
        const sc = EN_SCALES[rest[scAt]];
        return Number.isFinite(rem) && rem >= 0 && rem < unit
          && Number.isFinite(tailVal) && tailVal >= 0 && tailVal < sc
          ? (value + rem) * sc + tailVal : NaN;
      }
      const remainder = parseEnglishGroup(rest);
      return Number.isFinite(remainder) && remainder >= 0 && remainder < unit
        ? value + remainder : NaN;
    }
    let value: number;
    let remBound: number;
    let rest: string[];
    if (tail.length && tail[0] in EN_COUNT_UNITS) {
      const unit = EN_COUNT_UNITS[tail[0]];
      if (bound && unit === bound) return NaN;
      value = bound ? base + frac * unit : (base + frac) * unit;
      remBound = unit;
      rest = tail.slice(1);
    } else if (bound) {
      value = base + frac * bound;
      remBound = bound;
      rest = tail;
    } else return NaN;
    if (rest[0] === '&') rest = rest.slice(1);
    if (!rest.length) return value;
    if (rest[0] in EN_SCALES) {
      const scale = EN_SCALES[rest[0]];
      const remTokens = rest.slice(1);
      if (!remTokens.length) return value * scale;
      let remainder = parseEnglishGroup(remTokens);
      if (!Number.isFinite(remainder)) remainder = parseEnglishWordAmount(remTokens.join(' '));
      return Number.isFinite(remainder) && remainder >= 0 && remainder < scale
        ? value * scale + remainder : NaN;
    }
    if (rest.length >= 2 && rest[rest.length - 1] in EN_SCALES) {
      const remainder = parseEnglishGroup(rest.slice(0, -1));
      // Lapis 37: "a couple and a half hundred and fifty
      // thousand" dulu terbaca 102.000 harusnya 300.000, sama
      // seperti tanpa sisa berskala ("...hundred thousand" =
      // 300.000 lapis 35): hundred sesudah utuh bersatuan
      // adalah pengali rantai bila sisa ikut terkalikan skala.
      const chainValue = bound && remBound === 100 && remBound > bound
        ? (base + frac) * remBound : value;
      return Number.isFinite(remainder) && remainder >= 0 && remainder < remBound
        ? (chainValue + remainder) * EN_SCALES[rest[rest.length - 1]] : NaN;
    }
    const remainder = rest.length === 1 && rest[0] in EN_COUNT_UNITS
      ? EN_COUNT_UNITS[rest[0]] : parseEnglishGroup(rest);
    return Number.isFinite(remainder) && remainder >= 0 && remainder < remBound
      ? value + remainder : NaN;
  };
  // Lapis 25: campuran digit + pecahan angka sesudah and/&:
  // "1 & 1/2 million", "one & 1/2 million", rate "30 & 1/2
  // percent" dulu NaN (hanya kata penyebut yang dikenal).
  const numFracAt = tokens.findIndex((w, idx) => /^\d+\/\d+$/.test(w) && tokens[idx - 1] === '&');
  if (numFracAt >= 0) {
    const [num, den] = tokens[numFracAt].split('/').map(Number);
    const wholeTokens = tokens.slice(0, numFracAt - 1);
    const tail = tokens.slice(numFracAt + 1).filter((w) => w !== 'of' && w !== 'a' && w !== 'an' && w !== '&');
    if (!(den > 0) || num >= den || !wholeTokens.length) return NaN;
    let whole = wholeTokens.length === 1 && /^\d+$/.test(wholeTokens[0])
      ? Number(wholeTokens[0]) : parseEnglishGroup(wholeTokens);
    if (!Number.isFinite(whole)) whole = parseEnglishWordAmount(wholeTokens.join(' '));
    if (!Number.isFinite(whole)) return NaN;
    const mult = !tail.length ? 1
      : tail.length === 1 && tail[0] in EN_SCALES ? EN_SCALES[tail[0]]
      : tail.length === 1 && tail[0] in EN_COUNT_UNITS ? EN_COUNT_UNITS[tail[0]]
      : tail.length === 2 && tail[0] in EN_COUNT_UNITS && tail[1] in EN_SCALES
        ? EN_COUNT_UNITS[tail[0]] * EN_SCALES[tail[1]]
      : NaN;
    if (!Number.isFinite(mult)) {
      // Lapis 29: "a dozen & 1/2 five" = 23, "a dozen & 1/2
      // five thousand" = 23.000, "a dozen & 1/2 thousand
      // five" = 18.005 dulu NaN.
      const wholeUnitEarly = EN_COUNT_UNITS[wholeTokens[wholeTokens.length - 1]]
        || EN_SCALES[wholeTokens[wholeTokens.length - 1]] || 0;
      const finished = finishFracTail(whole, num / den, wholeUnitEarly, tail);
      return Number.isFinite(finished) ? sign * finished : NaN;
    }
    // Lapis 26 kritis: bentuk angka wajib sama dengan bentuk
    // kata. "a dozen & 1/2" dulu 12,5 (kata: 18), "two dozen &
    // 1/2 thousand" 24.500 (kata: 30.000), "one million & 1/2"
    // 1.000.000,5 (kata: 1,5jt), "two thousand & 1/4" 2.000,25
    // (kata: 2.250): pecahan sesudah utuh berakhir dozen/gross/
    // skala adalah pecahan dari unit itu, bukan satuan.
    // Lapis 28 kritis sama untuk satuan lain: "a score & 1/2"
    // dulu 20,5 (harusnya 30), "a hundred & 1/2" 100,5 (150),
    // "a baker's dozen & 1/2" 13,5 (19,5).
    const wholeUnit = EN_COUNT_UNITS[wholeTokens[wholeTokens.length - 1]]
      || EN_SCALES[wholeTokens[wholeTokens.length - 1]] || 0;
    if (wholeUnit) {
      // "a gross & 1/2 dozen" = 150, bukan (144+72)*12: ekor
      // unit sesudah pecahan adalah tambahan unit itu.
      const tailUnit = tail.length === 1 ? EN_COUNT_UNITS[tail[0]] : undefined;
      if (tailUnit) return tailUnit === wholeUnit ? NaN
        : sign * (whole + (num / den) * tailUnit);
      if (tail.length && wholeUnit >= 1000) return NaN;
      // Ekor skala besar sah ("a score & 1/2 thousand" =
      // 30.000); ekor satuan dobel tetap NaN.
      if (tail.length && tail[0] in EN_COUNT_UNITS
        && !(tail[0] === 'hundred' && tail[1] in EN_SCALES)
        && mult % wholeUnit === 0 && mult !== 1) return NaN;
      return sign * (whole + (num / den) * wholeUnit) * mult;
    }
    return sign * (whole + num / den) * mult;
  }
  const fracAt = tokens.findIndex((w) => w in EN_DENOMINATORS || w.startsWith('denom:'));
  if (fracAt >= 0) {
    const denWord = tokens[fracAt];
    const compoundDen = denWord.startsWith('denom:');
    const den = compoundDen
      ? Number(denWord.slice(6).replace(/s$/, '')) : EN_DENOMINATORS[denWord];
    const plural = denWord.endsWith('s');
    let head = tokens.slice(0, fracAt);
    let wholeTokens: string[] = [];
    let num = 1;
    const andAt = head.lastIndexOf('&');
    if (compoundDen && andAt < 0 && head.length === 2 && head[0] in EN_TENS
      && EN_ONES[head[1]] >= 1 && EN_ONES[head[1]] <= 9) {
      // Pembilang majemuk: "twenty-one twenty-firsts" = 21/21,
      // bukan utuh 20 + 1/21. Bentuk tunggalnya tidak sah.
      if (!plural) return NaN;
      num = EN_TENS[head[0]] + EN_ONES[head[1]];
      wholeTokens = [];
    } else if (andAt >= 0) {
      // "<utuh> and <pembilang> <penyebut>": "one and one-half",
      // "thirty and one-half", "three and a quarter".
      wholeTokens = head.slice(0, andAt);
      const numTokens = head.slice(andAt + 1);
      if (numTokens.length === 1 && (numTokens[0] === 'a' || numTokens[0] === 'an')) num = 1;
      else if (numTokens.length === 1 && EN_ONES[numTokens[0]] >= 1 && EN_ONES[numTokens[0]] <= 19)
        num = EN_ONES[numTokens[0]];
      else if (numTokens.length) return NaN;
    } else if (head.length && (head[head.length - 1] === 'a' || head[head.length - 1] === 'an')) {
      head = head.slice(0, -1);
      wholeTokens = head;
    } else if (head.length && EN_ONES[head[head.length - 1]] >= 1
      && EN_ONES[head[head.length - 1]] <= 19
      && (plural || EN_ONES[head[head.length - 1]] === 1 || head.length === 1)) {
      // "three-quarter million" = 750rb: penyebut tunggal tetap
      // pembilang majemuk bila tidak ada utuh di depannya.
      // Pembilang tanpa "and": "three quarters", "one half",
      // "two thirds". Sisa di depannya adalah utuh ("twenty
      // three quarters" tidak sah Inggris, tetapi "one million
      // three quarters" utuhnya berskala di bawah).
      num = EN_ONES[head[head.length - 1]];
      wholeTokens = head.slice(0, -1);
    } else if (!plural && head.length > 1 && EN_ONES[head[head.length - 1]] > 1
      && !(head[head.length - 2] in EN_SCALES)) {
      return NaN; // "twenty three quarter million" ambigu, fail-closed
    } else {
      wholeTokens = head;
    }
    if (wholeTokens.length === 1 && (wholeTokens[0] === 'a' || wholeTokens[0] === 'an')) return NaN;
    const frac = num / den;
    const tail = tokens.slice(fracAt + 1).filter((w) => w !== 'of' && w !== 'a' && w !== 'an' && w !== '&');
    // Lapis 25: utuh digit ("1 and a half million", rate "30 and
    // a half percent"), ekor "of one <skala>" ("half of one
    // million", "half of one percent"), dan ekor dozen+skala
    // ("half a dozen thousand" = 6.000) dulu NaN semua. Utuh
    // berakhir dozen: pecahannya dari selusin, bukan satuan —
    // "a dozen and a half" dulu terbaca 12,5 (harusnya 18),
    // "a dozen and a half thousand" 12.500 (harusnya 18.000).
    const parseWhole = () => !wholeTokens.length ? 0
      : wholeTokens.length === 1 && /^\d+$/.test(wholeTokens[0])
        ? Number(wholeTokens[0]) : parseEnglishGroup(wholeTokens);
    // Lapis 28 kritis nilai salah: pecahan sesudah utuh berakhir
    // satuan hitung mana pun adalah pecahan dari satuan itu.
    // Dulu hanya dozen/gross: "a score and a half" terbaca
    // 20,5 (harusnya 30), "two score and a half" 40,5 (50),
    // "a hundred and a half" 100,5 (150), "a baker's dozen
    // and a half" 13,5 (19,5), "a great gross and a half"
    // 1.728,5 (2.592), "a score and a half thousand" 20.500
    // (30.000).
    const wholeUnit = EN_COUNT_UNITS[wholeTokens[wholeTokens.length - 1]] || 0;
    // Lapis 27: pecahan unit sesudah utuh unit lain adalah tambah:
    // "a gross and a half dozen" dulu 2.592 (harusnya 150),
    // "a dozen and half a gross" NaN (84). Ekor unit sama tetap
    // NaN ("a dozen and a half dozen"). "half a baker's dozen"
    // = 6,5 dan "half a great gross" = 864 dulu NaN.
    const UNIT_TAIL = EN_COUNT_UNITS;
    const tailRaw = tokens.slice(fracAt + 1);
    if (!wholeTokens.length && tailRaw.includes('&')) {
      const amp = tailRaw.indexOf('&');
      const leftTail = tailRaw.slice(0, amp).filter((w) => w !== 'of' && w !== 'a' && w !== 'an');
      const rightTokens = tailRaw.slice(amp + 1);
      // Lapis 35: rantai satuan di kiri and ("half a couple
      // hundred and fifty" = 150) dulu NaN karena kiri bukan
      // satu satuan; rantai menaik/couple adalah pengali.
      // Lapis 36: rantai kiri tiga token ("half a couple
      // hundred thousand and fifty" = 100.050) dulu NaN, dan
      // sisa berskala salah nilai ("half a couple hundred and
      // fifty thousand" terbaca 50.100, harusnya 150.000;
      // "half a dozen and five thousand" 5.006, harusnya
      // 11.000) — grup sisa di bawah satuan terakhir ikut
      // terkalikan skala ekor, sama seperti bentuk Indonesia.
      let leftUnit: number | undefined;
      let leftBound = 0;
      let leftValue = NaN;
      let leftHasScale = false;
      if (leftTail.length === 1) {
        leftUnit = UNIT_TAIL[leftTail[0]] ?? EN_SCALES[leftTail[0]];
        leftBound = leftUnit ?? 0;
        leftHasScale = leftTail[0] in EN_SCALES;
        if (leftUnit) leftValue = frac * leftUnit;
      } else if (leftTail.length >= 2 && leftTail[0] in UNIT_TAIL) {
        let prod = 1; let ok = true; const seenU = new Set<string>();
        for (let k = 0; k < leftTail.length; k++) {
          const w = leftTail[k];
          const v = UNIT_TAIL[w] ?? (k === leftTail.length - 1 ? EN_SCALES[w] : undefined);
          if (!v || seenU.has(w)) { ok = false; break; }
          if (k > 0 && w !== 'couple' && leftTail[k - 1] !== 'couple'
            && leftTail[0] !== 'couple' && leftTail[0] !== 'pair'
            && v <= (UNIT_TAIL[leftTail[k - 1]] ?? 0)) { ok = false; break; }
          seenU.add(w); prod *= v;
          if (w in UNIT_TAIL) leftBound = UNIT_TAIL[w];
          else leftHasScale = true;
        }
        // Lapis 38: rantai couple-pertama urutan apa pun +
        // sisa berawalan and ("half a couple score dozen and
        // five thousand" = 245.000) dulu NaN padahal tanpa
        // and terbaca.
        if (ok && (leftTail[0] === 'couple' || leftTail[0] === 'pair'
          || leftTail[1] === 'couple'
          || (UNIT_TAIL[leftTail[1]] ?? EN_SCALES[leftTail[1]] ?? 0)
            > UNIT_TAIL[leftTail[0]])) { leftUnit = prod; leftValue = frac * prod; }
        // Lapis 37: rantai menurun tambahan + sisa berskala
        // ("half a gross hundred and fifty" = 222, "...and
        // fifty thousand" = 222.000) dulu NaN padahal tanpa
        // sisa terbaca 172.
        else if (leftTail.length === 2 && leftTail[1] in UNIT_TAIL
          && UNIT_TAIL[leftTail[1]] < UNIT_TAIL[leftTail[0]]) {
          leftUnit = UNIT_TAIL[leftTail[0]] + UNIT_TAIL[leftTail[1]];
          leftBound = UNIT_TAIL[leftTail[1]];
          leftValue = frac * UNIT_TAIL[leftTail[0]] + UNIT_TAIL[leftTail[1]];
        }
      }
      // Lapis 37 kritis nilai salah: sisa berskala sesudah
      // rantai satuan besar dulu aditif ("half a dozen hundred
      // and fifty thousand" terbaca 50.600 harusnya 650.000;
      // score/couple-dozen/three-quarters sama) karena penjaga
      // skala > hasil rantai; yang benar skala > satuan
      // terakhir dan rantai tanpa skala ("half a million and
      // fifty thousand" tetap 550.000 aditif, "half a couple
      // hundred thousand and fifty thousand" tetap 150.000).
      // Sisa berskala + ekor ("...fifty thousand and five" =
      // 150.005) dulu terbaca 50.105.
      if (leftUnit && !leftHasScale && rightTokens.length >= 2) {
        const scAt = rightTokens.findIndex((w) => w in EN_SCALES);
        if (scAt >= 1 && EN_SCALES[rightTokens[scAt]] > leftBound) {
          const group = parseEnglishGroup(rightTokens.slice(0, scAt));
          const scale = EN_SCALES[rightTokens[scAt]];
          if (Number.isFinite(group) && group >= 0 && group < leftBound) {
            if (scAt === rightTokens.length - 1)
              return sign * (leftValue + group) * scale;
            const tailTokens = rightTokens[scAt + 1] === '&'
              ? rightTokens.slice(scAt + 2) : rightTokens.slice(scAt + 1);
            let tailVal = parseEnglishGroup(tailTokens);
            if (!Number.isFinite(tailVal))
              tailVal = parseEnglishWordAmount(tailTokens.join(' '));
            if (Number.isFinite(tailVal) && tailVal >= 0 && tailVal < scale)
              return sign * ((leftValue + group) * scale + tailVal);
            return NaN;
          }
        }
      }
      let right = parseEnglishGroup(rightTokens);
      if (!Number.isFinite(right)) right = parseEnglishWordAmount(rightTokens.join(' '));
      if (leftUnit && Number.isFinite(right))
        return sign * (leftValue + right);
      // Lapis 38: and hanya sebelum ekor sesudah sisa
      // berskala ("half a dozen hundred fifty thousand and
      // five" = 650.005) dulu NaN; bentuk tanpa and terbaca,
      // jadi and ekor itu penanda sisa, bukan tambah unit.
      const noAmp = tokens.filter((_, idx) => idx !== fracAt + 1 + amp);
      const retried = parseEnglishWordAmount(noAmp.join(' '));
      return Number.isFinite(retried) ? retried : NaN;
    }
    if (wholeTokens.length && tail.length === 1 && tail[0] in UNIT_TAIL) {
      const wholeUnitWord = wholeTokens[wholeTokens.length - 1];
      if (wholeUnitWord in UNIT_TAIL || wholeUnitWord in EN_SCALES) {
        if (tail[0] === wholeUnitWord) return NaN;
        const whole = parseWhole();
        return Number.isFinite(whole) ? sign * (whole + frac * UNIT_TAIL[tail[0]]) : NaN;
      }
    }
    const mult = !tail.length ? 1
      // Lapis 30: "half a couple dozen" = 12, "half a couple
      // score" = 20, "half a couple thousand" = 1.000,
      // "two and a half couple dozen" = 60 dulu NaN.
      : tail.length === 2 && tail[0] === 'couple'
        && (tail[1] in UNIT_TAIL || tail[1] in EN_SCALES)
        ? 2 * (UNIT_TAIL[tail[1]] ?? EN_SCALES[tail[1]])
      : tail.length === 1 && tail[0] in UNIT_TAIL ? UNIT_TAIL[tail[0]]
      : tail.length === 2 && tail[0] in UNIT_TAIL && tail[1] in EN_SCALES
        ? UNIT_TAIL[tail[0]] * EN_SCALES[tail[1]]
      : tail.length === 1 && tail[0] === 'one' ? 1
      : tail.length === 1 && tail[0] in EN_SCALES ? EN_SCALES[tail[0]]
      : tail.length === 2 && tail[0] === 'one' && tail[1] in EN_SCALES ? EN_SCALES[tail[1]]
      : tail.length === 2 && tail[0] === 'one' && tail[1] in UNIT_TAIL ? UNIT_TAIL[tail[1]]
      : NaN;
    if (!Number.isFinite(mult)) {
      // Lapis 29: sisa sesudah pecahan satuan (lihat
      // finishFracTail). Utuh berskala ("one million and a
      // half five" = 1.500.005) basisnya nilai skala utuh.
      const headScaleEarly = EN_SCALES[wholeTokens[wholeTokens.length - 1]] || 0;
      let base = parseWhole();
      if (!Number.isFinite(base) && headScaleEarly)
        base = parseEnglishWordAmount(wholeTokens.join(' '));
      const finished = finishFracTail(base, frac, wholeUnit || headScaleEarly, tail);
      return Number.isFinite(finished) ? sign * finished : NaN;
    }
    if (tail.length || wholeUnit) {
      // Ekor skala besar sah ("a score and a half thousand" =
      // 30.000, "a hundred and a half thousand" = 150.000);
      // ekor satuan dobel tetap NaN ("a dozen and a half
      // dozen thousand").
      // Lapis 35: ekor "hundred thousand" frasa skala, bukan
      // satuan dobel: "a couple and a half hundred thousand"
      // = 300.000 dulu NaN (pair/score sama) padahal bentuk
      // dozen terbaca 1.800.000.
      if (wholeUnit && tail.length && tail[0] in UNIT_TAIL
        && !(tail[0] === 'hundred' && tail[1] in EN_SCALES)
        && mult % wholeUnit === 0 && mult !== 1) return NaN;
      const whole = parseWhole();
      if (!Number.isFinite(whole)) return NaN;
      return sign * (wholeUnit ? whole + frac * wholeUnit : whole + frac) * mult;
    }
    if (!wholeTokens.length) return sign * frac;
    const headScale = EN_SCALES[wholeTokens[wholeTokens.length - 1]];
    if (headScale) {
      let base = parseEnglishWordAmount(wholeTokens.join(' '));
      if (!Number.isFinite(base) && wholeTokens.length === 2 && /^\d+$/.test(wholeTokens[0]))
        base = Number(wholeTokens[0]) * headScale;
      return Number.isFinite(base) ? sign * (base + frac * headScale) : NaN;
    }
    const whole = parseWhole();
    return Number.isFinite(whole) ? sign * (whole + frac) : NaN;
  }
  let total = 0;
  let lastScale = Infinity;
  let i = 0;
  let seen = false;
  while (i < tokens.length) {
    // Lapis 32 kritis nilai salah: couple/bakersdozen polos
    // sesudah skala besar bukan sisa tambahan. "a thousand
    // couple" dulu 1.002, "a million couple" 1.000.002, "a
    // thousand couple dozen" 1.024, "a thousand bakers dozen"
    // 1.013, padahal "a thousand pair/dozen" NaN fail-closed
    // dan rantai pengalinya "a hundred couple" = 200. Bentuk
    // tambah eksplisit "a thousand and a couple" tetap 1.002.
    if (seen && (tokens[i] === 'couple' || tokens[i] === 'bakersdozen')) return NaN;
    // Lapis 33 kritis nilai salah: hundred/ratus polos sesudah
    // skala besar bukan sisa tambahan. "a couple thousand
    // hundred" dulu 2.100, "a thousand hundred" 1.100, "a
    // couple million hundred" 2.000.100, padahal rantai
    // pengalinya "a couple hundred thousand" = 200.000 dan
    // "a thousand dozen" NaN fail-closed. Sisa sah wajib
    // pengali eksplisit ("a couple thousand five hundred").
    if (seen && (tokens[i] === 'hundred' || tokens[i] === 'ratus')) return NaN;
    // Lapis 33: "dan/and" sebelum sisa berskala ("a couple
    // ribu dan lima ratus" = 2.500, "a couple juta dan lima"
    // = 2.000.005) dulu NaN karena grup sisa diawali '&'.
    if (seen && tokens[i] === '&') { i++; if (i >= tokens.length) return NaN; }
    let j = i;
    while (j < tokens.length && !(tokens[j] in EN_SCALES)) j++;
    let group = parseEnglishGroup(tokens.slice(i, j));
    // Lapis 32: grup kata Indonesia di frasa campuran berskala
    // ("a couple ribu lima" = 2.005, "a couple juta lima ratus
    // ribu" = 2.500.000) dulu NaN karena sisa/grup sesudah
    // skala hanya dibaca Inggris.
    if (!Number.isFinite(group)) group = parseWordAmount(tokens.slice(i, j).join(' '));
    if (!Number.isFinite(group)) return NaN;
    if (j < tokens.length) {
      const scale = EN_SCALES[tokens[j]];
      if (scale >= lastScale || group <= 0) return NaN;
      total += group * scale;
      lastScale = scale;
      i = j + 1;
    } else {
      total += group;
      i = j;
    }
    seen = true;
  }
  return seen ? sign * total : NaN;
};
// Denominasi slang uang yang lazim: gocap 50, cepek 100, gopek 500,
// seceng 1.000, goceng 5.000, ceban 10.000, goban 50.000,
// cetiau 1.000.000. Dulu NaN; pengali angka di depan ikut terbaca
// ("2 goceng" = 10.000). Sufiks skala sesudah slang tidak ditebak.
const SLANG_DENOMINATIONS: Record<string, number> = {
  gocap: 50, cepek: 100, gopek: 500, seceng: 1000, goceng: 5000,
  ceban: 10000, goban: 50000, cetiau: 1000000, cetiao: 1000000,
  grand: 1000,
};
// Singkatan majemuk generik menurun: triliun > miliar > jt/juta >
// rb/ribu/k. Menutup celah lapis 21: majemuk tanpa unit kedua
// ("1jt500" = 1,5jt, "5juta500" = 5,5jt, "1miliar500" = 1,5 miliar —
// sisa tepat 3 digit adalah grup skala di bawahnya), unit
// miliar/triliun ("1miliar500jt"), dan pecahan ("1/2jt", "3/4 juta",
// "1 1/2jt", "1(1/2)jt" dari ½). Sisa polos sesudah rb tetap satuan
// ("49rb500" = 49.500, "49rb5" = 49.005); sisa 1-2 digit sesudah jt
// ambigu lisan ("1jt5") tetap NaN. Pecahan desimal tepat 3 digit +
// pengali ambigu ("49.000rb") tetap NaN fail-closed.
const SHORTHAND_UNITS: Record<string, number> = {
  triliun: 1e12, trilyun: 1e12, trillion: 1e12, miliar: 1e9,
  milyar: 1e9, billion: 1e9, jt: 1e6, juta: 1e6, million: 1e6,
  rb: 1e3, ribu: 1e3, thousand: 1e3, k: 1e3,
  // Lapis 26: dozen/gross angka ("2 1/2 dozen" = 30, "1/2 gross"
  // = 72) dulu NaN padahal bentuk katanya terbaca.
  gross: 144, dozen: 12,
  // Lapis 27: "2 lusin"/"1/2 gros"/"2 kodi"/"2 score" angka.
  // Lapis 28: "2 pasang"/"2 rim" angka.
  gros: 144, kodi: 20, lusin: 12, score: 20, rim: 500, pasang: 2,
  // Lapis 29: "2 pair"/"1/2 pair" angka dulu NaN.
  pair: 2, pairs: 2, couple: 2, couples: 2,
};
const parseShorthandNumber = (s: string): number => {
  const mixed = s.match(/^(\d+)\s*\(\s*(\d+)\/(\d+)\)$/)
    || s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return den > 0 ? Number(mixed[1]) + Number(mixed[2]) / den : NaN;
  }
  const frac = s.match(/^\(?\s*(\d+)\/(\d+)\)?$/);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 ? Number(frac[1]) / den : NaN;
  }
  // Lapis 42: desimal tepat 3 digit berbulat nol tak ambigu
  // ("0.125 juta"/"0,125jt"/".125 ribu" dulu NaN padahal bentuk
  // 4 digitnya "0.1250jt" terbaca dan rantai menurun lapis 41
  // sudah membacanya). Bulat bukan nol tetap ambigu desimal
  // Indonesia vs grup ribuan Inggris ("1.125jt"/"1,125jt")
  // fail-closed NaN, sama pola rantai lapis 41.
  const dec = s.match(/^[.,](\d+)$/) || s.match(/^(\d+)[.,](\d+)$/);
  if (dec && dec[dec.length - 1].length === 3
    && !(dec.length === 2 || Number(dec[1]) === 0)) return NaN;
  return Number(s.replace(',', '.'));
};
// Lapis 40: koefisien digit non-bulat + rantai menurun 3 satuan
// dulu terbaca pengali berantai (nilai salah jauh): "0.5 gross
// score dozen five thousand" terbaca 17.285.000, "1,5 rim gros
// lusin lima ribu" 1.296.005.000, "1/2 gross score dozen five
// thousand" 17.285.000, "1 1/2 gross score dozen five thousand"
// 51.845.000, padahal bentuk katanya aditif menurun ("half a
// gross score dozen five thousand" = 109.000, "satu koma lima
// rim gros lusin lima ribu" = 911.000, lapis 39). Koefisien
// desimal/pecahan digit kini sama: koefisien x satuan pertama +
// tiap satuan berikutnya tambahan utuh, sisa wajib di bawah
// satuan terakhir. Rantai menaik tetap pengali ("1.5 dozen
// gross" = 2.592), koefisien bulat tetap pengali ("2 gross
// score dozen" = 34.560), couple/pair/pasang di rantai tetap
// pengali lama. null = bukan pola ini (jalur lama), NaN = pola
// cocok tapi sisa/sampah tidak sah (fail-closed, jangan jatuh
// ke pengali berantai).
// Lapis 41: koefisien desimal 3+ digit dulu NaN atau salah jauh
// ("0,125 gross score dozen" terbaca 4.320.000 pengali ribuan,
// "0.125 gross score dozen five thousand" NaN, "0.500 ..."
// NaN) dan koefisien rapat tanpa spasi ke satuan pertama
// ("0.5gross score dozen five", "1/2gross ...", "1½gross ...")
// NaN padahal satuan tunggal rapat terbaca ("0.5gross" = 72).
// Desimal tak ambigu kini dibaca: bagian bulat nol (0.125 /
// 0,125 / .125 / 0.500) atau digit desimal >= 4 (1.1250 /
// 1,1250 bukan grup ribuan). Tepat 3 digit desimal berbulat
// bukan nol ("1,125 rim gros lusin lima ribu" dulu
// 972.000.005.000) ambigu desimal-vs-ribuan: NaN fail-closed
// khusus pola rantai menurun; satuan tunggal tetap jalur lama
// ("1,125 rim" = 562.500 grup ribuan Inggris). Plural satuan
// rims/hundreds ikut dikenali seperti dozens/scores/grosses.
const parseDigitCoeffDescendingChain = (t: string): number | null => {
  const body = t.toLowerCase().replace(/([a-z]),\s*/g, '$1 ');
  let coeff = NaN;
  let sign = 1;
  let restStr = '';
  let ambiguousCoeff = false;
  let m = body.match(/^([+-]?)(?:(\d+)\s*)?\(\s*(\d+)\/(\d+)\)\s*(.+)$/);
  if (m) {
    if (!(Number(m[4]) > 0) || Number(m[3]) >= Number(m[4])) return null;
    sign = m[1] === '-' ? -1 : 1;
    coeff = Number(m[2] || 0) + Number(m[3]) / Number(m[4]);
    restStr = m[5];
  } else if ((m = body.match(/^([+-]?)(\d+)\s+(\d+)\/(\d+)\s*(.+)$/))) {
    if (!(Number(m[4]) > 0) || Number(m[3]) >= Number(m[4])) return null;
    sign = m[1] === '-' ? -1 : 1;
    coeff = Number(m[2]) + Number(m[3]) / Number(m[4]);
    restStr = m[5];
  } else if ((m = body.match(/^([+-]?)(\d+)\/(\d+)\s*(.+)$/))) {
    if (!(Number(m[3]) > 0)) return null;
    sign = m[1] === '-' ? -1 : 1;
    coeff = Number(m[2]) / Number(m[3]);
    restStr = m[4];
  } else if ((m = body.match(/^([+-]?)(?:(\d+)[.,](\d{1,15})|[.,](\d{1,15}))\s*(.+)$/))) {
    sign = m[1] === '-' ? -1 : 1;
    const intPart = m[2] || '0';
    const decPart = m[3] || m[4];
    // Tepat 3 digit desimal + bulat bukan nol ambigu dengan
    // grup ribuan; ditandai, diputuskan sesudah rantai terbukti.
    ambiguousCoeff = decPart.length === 3 && Number(intPart) > 0;
    coeff = Number(`${intPart}.${decPart}`);
    restStr = m[5];
  } else return null;
  if (!Number.isFinite(coeff) || coeff <= 0 || Number.isInteger(coeff)) return null;
  const raw = restStr.split(/[\s-]+/).filter(Boolean);
  const tokens: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i];
    if ((w === 'great' || w === 'small')
      && (raw[i + 1] === 'gross' || raw[i + 1] === 'grosses')) {
      tokens.push(w === 'great' ? 'greatgross' : 'smallgross'); i++; continue;
    }
    if ((w === "baker's" || w === 'bakers' || w === 'baker')
      && (raw[i + 1] === 'dozen' || raw[i + 1] === 'dozens')) {
      tokens.push('bakersdozen'); i++; continue;
    }
    tokens.push(w === 'and' || w === 'dan' ? '&'
      : w === 'dozens' ? 'dozen' : w === 'grosses' ? 'gross'
      : w === 'scores' ? 'score' : w === 'rims' ? 'rim'
      : w === 'hundreds' ? 'hundred' : w);
  }
  const UNITS: Record<string, number> = {
    greatgross: 1728, rim: 500, serim: 500, gross: 144, gros: 144,
    segros: 144, smallgross: 120, hundred: 100, ratus: 100,
    score: 20, kodi: 20, sekodi: 20, bakersdozen: 13,
    dozen: 12, lusin: 12, selusin: 12, ten: 10, puluh: 10,
  };
  if (!(tokens[0] in UNITS)) return null;
  if ((tokens[0] === 'hundred' || tokens[0] === 'ratus') && coeff >= 100) return null;
  const chain: number[] = [UNITS[tokens[0]]];
  let i = 1;
  while (i < tokens.length) {
    const at = tokens[i] === '&' ? i + 1 : i;
    if (!(tokens[at] in UNITS)) break;
    if (UNITS[tokens[at]] >= chain[chain.length - 1]) break;
    chain.push(UNITS[tokens[at]]);
    i = at + 1;
  }
  if (chain.length < 2) return null;
  if (ambiguousCoeff) return NaN;
  let rest = tokens.slice(i);
  if (rest.some((w) => ['couple', 'couples', 'pair', 'pairs', 'pasang', 'sepasang'].includes(w)))
    return null;
  const value = coeff * chain[0] + chain.slice(1).reduce((a, b) => a + b, 0);
  const bound = chain[chain.length - 1];
  if (rest[0] === '&') rest = rest.slice(1);
  if (!rest.length) return sign * value;
  const SCALES: Record<string, number> = {
    thousand: 1e3, ribu: 1e3, rb: 1e3, k: 1e3,
    million: 1e6, juta: 1e6, jt: 1e6,
    billion: 1e9, miliar: 1e9, milyar: 1e9,
    trillion: 1e12, triliun: 1e12, trilyun: 1e12,
  };
  const groupOf = (arr: string[]): number => {
    if (arr.length === 1 && /^\d+$/.test(arr[0])) return Number(arr[0]);
    const id = parseWordGroup(arr);
    return Number.isFinite(id) ? id : parseEnglishGroup(arr);
  };
  const amountOf = (arr: string[]): number => {
    if (arr.length === 1 && /^\d+$/.test(arr[0])) return Number(arr[0]);
    const joined = arr.map((w) => (w === '&' ? 'and' : w)).join(' ');
    const id = parseWordAmount(joined);
    return Number.isFinite(id) ? id : parseEnglishWordAmount(joined);
  };
  const scAt = rest.findIndex((w) => w in SCALES);
  if (scAt === 0) {
    const scale = SCALES[rest[0]];
    const tail = rest.length === 1 ? 0 : amountOf(rest.slice(1));
    return Number.isFinite(tail) && tail >= 0 && tail < scale
      ? sign * (value * scale + tail) : NaN;
  }
  if (scAt > 0) {
    const scale = SCALES[rest[scAt]];
    const rem = groupOf(rest.slice(0, scAt));
    let tailTokens = rest.slice(scAt + 1);
    if (tailTokens[0] === '&') tailTokens = tailTokens.slice(1);
    const tail = !tailTokens.length ? 0 : amountOf(tailTokens);
    return Number.isFinite(rem) && rem >= 0 && rem < bound
      && Number.isFinite(tail) && tail >= 0 && tail < scale
      ? sign * ((value + rem) * scale + tail) : NaN;
  }
  const rem = groupOf(rest);
  return Number.isFinite(rem) && rem >= 0 && rem < bound
    ? sign * (value + rem) : NaN;
};
const parseShorthandAmount = (t: string): number => {
  const sign = t.startsWith('-') ? -1 : 1;
  let rest = t.replace(/^[+-]\s*/, '').trim();
  if (!rest) return NaN;
  let total = 0;
  let lastUnit = Infinity;
  let groups = 0;
  const groupRe = /^(\d+\s*\(\d+\/\d+\)|\(\d+\/\d+\)|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?|[.,]\d+)\s*(triliun|trilyun|trillion|miliar|milyar|billion|jt|juta|million|rb|ribu|thousand|gross|dozen|gros|kodi|lusin|score|pairs|pair|couples|couple|pasang|rim|k)(?![a-z])/i;
  while (rest) {
    // Singkatan kapital Inggris "1.5M"/"2B"/"5T"/"49K" dulu NaN
    // (hanya k kecil yang dikenal). Huruf kecil m/b/t tetap NaN
    // fail-closed karena ambigu satuan lain. Lapis 25: pecahan/
    // campuran angka + kapital ("1/2 M", "1½M", "½M", "2 1/2 M",
    // "1/2 B") dulu NaN padahal "1/2K" terbaca lewat jalur k kecil.
    const upper = rest.match(/^(\d+\s*\(\d+\/\d+\)|\(\d+\/\d+\)|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?|[.,]\d+)\s*([KMBT])(?![a-zA-Z])/);
    if (upper) {
      const unit = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[upper[2]] as number;
      if (unit >= lastUnit) return NaN;
      const num = parseShorthandNumber(upper[1]);
      if (!Number.isFinite(num)) return NaN;
      total += num * unit;
      lastUnit = unit;
      groups++;
      rest = rest.slice(upper[0].length).trim();
      continue;
    }
    const m = rest.match(groupRe);
    if (!m) {
      const bare = rest.match(/^\d{1,3}$/);
      // Sisa polos hanya grup skala ribuan: sesudah dozen/gross
      // ("2 dozen 500") bukan grup di bawahnya, jangan dihitung
      // 500 * 12/1000. Jalur kata Inggris yang menilai sisanya.
      if (bare && groups > 0 && lastUnit >= 1000
        && (lastUnit === 1000 || bare[0].length === 3)) {
        total += Number(bare[0]) * (lastUnit / 1000);
        rest = '';
        break;
      }
      return NaN;
    }
    const unit = SHORTHAND_UNITS[m[2].toLowerCase()];
    if (unit >= lastUnit) return NaN;
    const num = parseShorthandNumber(m[1]);
    if (!Number.isFinite(num)) return NaN;
    total += num * unit;
    lastUnit = unit;
    groups++;
    rest = rest.slice(m[0].length).trim();
  }
  return groups ? sign * total : NaN;
};
export const parseMoneyAmount = (v: any): number => {
  // Nominal di luar bilangan bulat aman JS (9.007.199.254.740.993
  // terbaca membulat, 1e21 lolos finite) adalah data korup: NaN
  // fail-closed. Dulu baris pencairan legacy sebesar itu mengunci
  // saldo jadi defisit raksasa selamanya.
  const finish = (n: number) =>
    Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : NaN;
  if (typeof v === 'number') return finish(v);
  if (typeof v !== 'string') return NaN;
  // Format tulis Indonesia lengkap: "Rp. 49.000,-", "IDR 49.000",
  // "49.000 IDR", spasi/NBSP ribuan "49 000" dulu NaN — snapshot
  // amount begitu membuat komisi hilang invalid, baris komisi
  // "14.700,-" saldo nol, pencairan "20.000,-" ditolak mentah.
  // Lapis 20: spasi tipis/sempit (U+2009/U+202F) pemisah ribuan,
  // kata "rupiah", tanda + eksplisit, dan "49.000 ,-"/"49.000, -"
  // juga dulu NaN. Lapis 21: tab/baris-baru hasil tempel spreadsheet
  // dan spasi ganda pemisah ribuan diringkas jadi satu spasi.
  // Lapis 22: urutan sufiks mata uang dan ",-" dua arah
  // ("49.000 IDR,-" dulu NaN), kutip CSV di sekeliling nominal,
  // titik akhir kalimat sesudah unit ("49rb."), dan apostrof
  // tipografi pemisah ribuan.
  let t = normalizeDigits(expandVulgarFractions(v).normalize('NFKC'))
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/[’′]/g, "'");
  if (t.length >= 2 && ((t.startsWith("'") && t.endsWith("'"))
    || (t.startsWith('"') && t.endsWith('"')))) t = t.slice(1, -1).trim();
  // Tulisan cek/terbilang Inggris-Indonesia: "only twenty
  // thousand", "twenty thousand only", "twenty thousand rupiah
  // only", "dua puluh ribu saja" dulu NaN semua. Lapis 25: urutan
  // prefix terbalik "only IDR twenty thousand"/"only Rp twenty
  // thousand" juga NaN karena mata uang hanya dibuang sebelum
  // "only"; sekarang keduanya dibuang bergantian terbatas.
  for (let i = 0; i < 3; i++) {
    const stripped = t.replace(/^(?:rp\.?|idr|rupiah)\s*/i, '')
      .replace(/^(?:only|saja)\s+/i, '');
    if (stripped === t) break;
    t = stripped;
  }
  for (let i = 0; i < 3; i++) {
    t = t.replace(/\s*(?:rp\.?|idr|rupiah|perak|only|saja)$/i, '').replace(/\s*,\s*-$/, '');
  }
  t = t.replace(/([a-z])\.$/i, '$1');
  // Format ekspor akuntansi: "(49.000)"/"(49rb)" dan minus di
  // belakang "49.000-"/"49rb-" adalah negatif, dulu NaN. Pecahan
  // vulgar "(1/2)" bukan kurung akuntansi dan tetap positif.
  if (/^\(.*\)$/.test(t) && !/^\(\d+\/\d+\)$/.test(t)) {
    const inner = t.slice(1, -1).trim();
    if (/^[+-]/.test(inner)) return NaN;
    const parsed = parseMoneyAmount(inner);
    return Number.isFinite(parsed) ? finish(-parsed) : NaN;
  }
  if (/\d\s*-$/.test(t) || /[a-z]\s*-$/i.test(t)) {
    const core = t.replace(/\s*-$/, '');
    if (/^[+-]/.test(core)) return NaN;
    const parsed = parseMoneyAmount(core);
    return Number.isFinite(parsed) ? finish(-parsed) : NaN;
  }
  // Negatif kata: "minus dua puluh ribu", "negatif 20rb",
  // "negative twenty thousand" dulu NaN. Dobel negatif tetap NaN.
  const minusWord = t.match(/^(?:minus|negatif|negative)\s+(.+)$/i);
  if (minusWord) {
    if (/^(?:minus|negatif|negative)\b/i.test(minusWord[1]) || /^[+-]/.test(minusWord[1])) return NaN;
    const parsed = parseMoneyAmount(minusWord[1]);
    return Number.isFinite(parsed) ? finish(-parsed) : NaN;
  }
  const slang = t.match(/^([+-]?(?:\d+(?:[.,]\d+)?)?)\s*(gocap|cepek|gopek|seceng|goceng|ceban|goban|cetiau|cetiao|grand)$/i);
  if (slang) {
    const mult = slang[1] && slang[1] !== '+' && slang[1] !== '-'
      ? Number(slang[1].replace(',', '.')) : (slang[1] === '-' ? -1 : 1);
    return finish(mult * SLANG_DENOMINATIONS[slang[2].toLowerCase()]);
  }
  // Pengali kata slang + sisa kata di bawah denominasi:
  // "lima goceng" = 25.000, "setengah goceng" = 2.500,
  // "fifty grand" = 50.000, "goceng lima ratus" = 5.500 dulu NaN.
  const slangWord = t.match(/^(.+?)\s+(gocap|cepek|gopek|seceng|goceng|ceban|goban|cetiau|cetiao|grand)$/i);
  if (slangWord) {
    const mult = parseWordAmount(slangWord[1]);
    const multEn = Number.isFinite(mult) ? mult : parseEnglishWordAmount(slangWord[1]);
    if (Number.isFinite(multEn) && multEn > 0) {
      return finish(multEn * SLANG_DENOMINATIONS[slangWord[2].toLowerCase()]);
    }
  }
  const slangTail = t.match(/^(gocap|cepek|gopek|seceng|goceng|ceban|goban|cetiau|cetiao|grand)\s+(.+)$/i);
  if (slangTail) {
    const base = SLANG_DENOMINATIONS[slangTail[1].toLowerCase()];
    const tail = parseWordAmount(slangTail[2]);
    const tailEn = Number.isFinite(tail) ? tail : parseEnglishWordAmount(slangTail[2]);
    if (Number.isFinite(tailEn) && tailEn > 0 && tailEn < base) return finish(base + tailEn);
    return NaN;
  }
  // "a grand" = 1.000 dan majemuk "twenty grand five hundred" =
  // 20.500 / "a grand five hundred" = 1.500 dulu NaN (pengali
  // a/an ditolak parser kata, sisa sesudah grand tidak dikenal).
  const slangCompound = t.match(/^(.+?)\s+(gocap|cepek|gopek|seceng|goceng|ceban|goban|cetiau|cetiao|grand)\s+(.+)$/i);
  if (slangCompound) {
    const base = SLANG_DENOMINATIONS[slangCompound[2].toLowerCase()];
    const multRaw = slangCompound[1].trim().toLowerCase();
    let mult = multRaw === 'a' || multRaw === 'an' ? 1 : parseWordAmount(slangCompound[1]);
    if (!Number.isFinite(mult)) mult = parseEnglishWordAmount(slangCompound[1]);
    let tail = parseWordAmount(slangCompound[3]);
    if (!Number.isFinite(tail)) tail = parseEnglishWordAmount(slangCompound[3]);
    if (Number.isFinite(mult) && mult > 0 && Number.isFinite(tail) && tail > 0 && tail < base)
      return finish(mult * base + tail);
    return NaN;
  }
  if (/^(?:a|an)\s+(?:gocap|cepek|gopek|seceng|goceng|ceban|goban|cetiau|cetiao|grand)$/i.test(t))
    return finish(SLANG_DENOMINATIONS[t.split(/\s+/)[1].toLowerCase()]);
  // Kata + singkatan kapital: "twenty K" = 20.000, "forty-nine K",
  // "one point five M", "half M" dulu NaN. Pengali wajib < 1000
  // agar "twenty thousand K" tidak terlipat diam-diam.
  const wordUnit = t.match(/^(.+?)\s*([KMBT])$/);
  if (wordUnit && /[a-z]/i.test(wordUnit[1])) {
    let mult = parseWordAmount(wordUnit[1]);
    if (!Number.isFinite(mult)) mult = parseEnglishWordAmount(wordUnit[1]);
    if (Number.isFinite(mult) && mult > 0 && mult < 1000)
      return finish(mult * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[wordUnit[2]] as number));
    return NaN;
  }
  const digitChain = parseDigitCoeffDescendingChain(t);
  if (digitChain !== null) return finish(digitChain);
  const shorthand = parseShorthandAmount(t);
  if (Number.isFinite(shorthand)) return finish(shorthand);
  const word = parseWordAmount(t);
  if (Number.isFinite(word)) return finish(word);
  const englishWord = parseEnglishWordAmount(t);
  if (Number.isFinite(englishWord)) return finish(englishWord);
  // Pecahan polos "1/2", campuran "1 1/2", vulgar "(1/2)"/"1(1/2)".
  const plainFrac = t.match(/^([+-]?)(\d+)\s*\(\s*(\d+)\/(\d+)\)$/)
    || t.match(/^([+-]?)(\d+)\s+(\d+)\/(\d+)$/);
  if (plainFrac) {
    const den = Number(plainFrac[4]);
    if (!(den > 0)) return NaN;
    return finish((plainFrac[1] === '-' ? -1 : 1)
      * (Number(plainFrac[2]) + Number(plainFrac[3]) / den));
  }
  const frac = t.match(/^([+-]?)\(?\s*(\d+)\/(\d+)\)?$/);
  if (frac) {
    const den = Number(frac[3]);
    if (!(den > 0)) return NaN;
    return finish((frac[1] === '-' ? -1 : 1) * Number(frac[2]) / den);
  }
  // Grup ribuan koma gaya Inggris/ekspor gateway "49,000" dulu
  // terbaca desimal koma = 49 (menyusut 1000x, sama persis celah
  // v18), "1,000,000"/"49,000.00" NaN. Koma berkelompok tepat
  // 3 digit adalah ribuan; desimal koma Indonesia ("1,5") tetap
  // desimal di bawah.
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t))
    return finish(Number(t.replace(/,/g, '')));
  // Grup ribuan spasi/underscore/apostrof ekspor spreadsheet
  // ("49_000", "49'000", "49 000.00") dulu NaN; pemisah wajib
  // seragam, campuran tetap sampah.
  if (/^[+-]?\d{1,3}([ _']\d{3})+([.,](\d{1,2}|\d{4,}))?$/.test(t)) {
    const seps = new Set(t.replace(/^[+-]?\d{1,3}/, '').match(/[ _']/g) || []);
    if (seps.size > 1) return NaN;
    return finish(Number(t.replace(/[ _']/g, '').replace(',', '.')));
  }
  if (/^[+-]?\d{1,3}([.]\d{3})+(,\d+)?$/.test(t)) {
    t = t.replace(/[.]/g, '');
    return finish(Number(t.replace(',', '.')));
  }
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) return finish(Number(t));
  if (/^[+-]?\d+,\d+$/.test(t)) return finish(Number(t.replace(',', '.')));
  return NaN;
};
// Rate komisi legacy bisa persen utuh/string: 30, "30%", "0,3".
// Dulu Number("30%")/Number("0,1") = NaN lalu guard jatuh ke rate
// bawaan 30% — baris ber-rate sah 10% boleh mengklaim komisi 30%
// (menggelembung lolos), sedangkan rate angka 30 ditolak invalid
// sehingga komisi sah 30% hilang dari saldo/release. Rate hadir
// tapi sampah = NaN (invalid), hanya rate absen yang boleh bawaan.
export const parseCommissionRate = (v: any): number => {
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    // Kata persen Indonesia/Inggris ("30 persen"/"30 percent"/
    // "30 pct"), persen Arab (٣٠٪), dan desimal tanpa nol di depan
    // (".3"/",3") dulu NaN: komisi sah ber-rate begitu hilang dari
    // saldo/release sebagai invalid. Lapis 22: titik akhir singkatan
    // ("30 pct."), pecahan ("3/10", "30/100", "½"), dan kata
    // bilangan ("tiga puluh persen") ikut terbaca.
    // Lapis 47 (gabungan v46 paralel + parts-in): superscript
    // pangkat dinormalkan sebelum NFKC agar "10³" tidak menjadi
    // "103"; bentuk every/tiap/setiap, garis miring
    // "parts/thousand", satuan sesudah penyebut "per 1000 parts",
    // "part(s)", dan penyebut pangkat "per 10^3" dulu NaN.
    let t = normalizeDigits(expandVulgarFractions(
      v.replace(/10([²³⁴])/g, (_, e) => '10^' + '234'['²³⁴'.indexOf(e)]),
    ).normalize('NFKC')).trim();
    t = t
      .replace(/\bparts?\(s\)/gi, 'parts')
      // Lapis 75 (awal): sisa varian determiner
      // septendecuple given v74 dulu NaN — octodecuple
      // "each and every and any and all" x4 "and each and
      // every given thousand", tanpa konjungsi, tanpa
      // preposisi/parts, given di depan, given sesudah
      // penyebut, preposisi "to", numerik "given 1000",
      // setara basis/persen "given ten thousand"/"given
      // hundred", whereinsoever tunggal/sesudah determiner
      // "any whereinsoever given", Indonesia octodecuple
      // 18 determiner tiap/setiap/masing-masing/tiap-tiap/
      // setiap-tiap "satu-satunya seribu tertentu" bentuk
      // koma/tanpa dalam, dan "selangit|selangitnya dan
      // tiap satu-satunya seribu tertentu" (= 30%):
      // dinormalkan ke bentuk in/dalam. Penyebut dibatasi
      // pangkat sepuluh baku rate agar million/999/sejuta/
      // kata ekstra tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:respective|separate|distinct|(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:respective|separate|distinct|(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:respective|separate|distinct|(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one[\s-]+sole|sole[\s-]+one|sole|single|one|only|lone|solitary|individual))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s-]+((?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000))[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, 'in $1')
      .replace(/\b(parts?|bagian)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s-]+((?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000))[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, '$1 in $2')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:both[\s-]+)?(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)(?:(?:\s*(?:,|;|&|\/)\s*|[\s-]+(?:and|or|plus)[\s-]+|[\s-]+as[\s-]+well[\s-]+as[\s-]+|[\s-]+)(?:each|every|any|all|whichever|whatever|whatsoever|whomsoever|whosoever|whoever|whomever|whencesoever|wheresoever|howsoever|whensoever|whithersoever|wherever|whenever|however|whosesoever|whoseso|whereinsoever|whoso|whomso|whatso|howso|whenso|whereso|whitherso|whenceso)){0,17}[\s-]+((?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000))[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, '$1 in $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)(?:(?:\s*(?:,|;|&)\s*|\s+(?:dan|atau|serta|maupun)\s+)(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)){1,17}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)(?:(?:\s*(?:,|;|&)\s*|\s+(?:dan|atau|serta|maupun)\s+)(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)){1,17}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)(?:(?:\s*(?:,|;|&)\s*|\s+(?:dan|atau|serta|maupun)\s+)(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)){1,17}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      .replace(/\b(\d+(?:[.,]\d+)?)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)(?:(?:\s*(?:,|;|&)\s*|\s+(?:dan|atau|serta|maupun)\s+)(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing|kesemuanya|semuanya|keseluruhannya|seluruhnya|segalanya|segenapnya|semua|seluruh|segenap|segala|sekalian|seanteronya|seantero|sejagatnya|sejagat|sedunianya|sedunia|sealamnya|sealam|sebuminya|sebumi|sebuananya|sebuana|seangkasanya|seangkasa|semestanya|semesta|seantariksanya|seantariksa|selangitnya|selangit)){1,17}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      // Lapis 60 (awal): sisa varian each and every given polos
      // v59 dulu NaN — determiner triple/koma/&/slash "each and
      // every and any|each, every and any|each, every|each and
      // every,|each&every|each/every given thousand", ekor
      // "given only|lone one thousand", given di depan "given
      // each and every (one single) thousand", preposisi
      // "to|against each and every given", sinonim given
      // "stated|designated|specified|certain thousand",
      // "respective|separate|distinct given", given sesudah
      // penyebut "each and every thousand given", dan Indonesia
      // "tiap-tiap dan setiap-tiap satu-satunya", triple "tiap
      // dan setiap dan masing-masing", tanpa satu "tiap dan
      // setiap seribu tertentu|yang diberikan", numerik "300
      // tiap dan setiap seribu tertentu" (= 30%): dinormalkan
      // ke bentuk in/dalam yang dikenal. Penyebut dibatasi
      // pangkat sepuluh baku rate agar million/999/sejuta/kata
      // ekstra tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single|only|lone|solitary|individual|sole)(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single|only|lone|solitary|individual|sole)(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s,-]+(?:(?:respective|separate|distinct)[\s-]+)?(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single|only|lone|solitary|individual|sole)(?:[\s-]+one)?)?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}(?:[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}(?:[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}(?:[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over|to|against)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s-]+(ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, 'in $1')
      .replace(/\b(parts?|bagian)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s-]+(ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, '$1 in $2')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:each|every|any|all)(?:\s*(?:,|&|\/|[\s-]+and[\s-]+)\s*(?:each|every|any|all)){1,2}[\s-]+(ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)[\s-]+(?:given|particular|specific|chosen|selected|stated|designated|specified|certain)\s*$/gi, '$1 in $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)(?:\s+(?:dan|&)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)){1,2}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)(?:\s+(?:dan|&)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)){1,2}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)(?:\s+(?:dan|&)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)){1,2}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      .replace(/\b(\d+(?:[.,]\d+)?)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)(?:\s+(?:dan|&)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)){1,2}\s+(?:(?:satu[\s-]+satunya|satu)\s+)?(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      // Lapis 59 (awal): sisa varian each and every given v58
      // dulu NaN — given polos sesudah determiner majemuk
      // "300 parts in each and every given|particular|specific|
      // chosen|selected thousand", tanpa preposisi/parts
      // "300 parts each and every given thousand"/"300 each and
      // every given thousand", numerik/setara basis-persen
      // "given 1000"/"given ten thousand"/"given hundred",
      // bertanda hubung penuh, determiner all "all and each|
      // each and all|any and all|all and every one single
      // given", sinonim sole "lone|only|solitary|individual
      // given", dan Indonesia "300 bagian dalam tiap dan
      // setiap satu-satunya seribu tertentu"/"setiap dan tiap
      // satu"/"masing-masing dan tiap" (= 30%): dinormalkan ke
      // bentuk in/dalam yang dikenal. Penyebut dibatasi pangkat
      // sepuluh baku rate agar million/999/sejuta/kata ekstra
      // tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|one[\s-]+(?:lone|only|solitary|individual)|(?:lone|only|solitary|individual)[\s-]+one|sole|single|one|lone|only|solitary|individual)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|one[\s-]+(?:lone|only|solitary|individual)|(?:lone|only|solitary|individual)[\s-]+one|sole|single|one|lone|only|solitary|individual)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:(?:each|every|any|all)(?:[\s-]+(?:and|&)[\s-]+(?:each|every|any|all))?|every[\s-]+each|each[\s-]+every)[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|one[\s-]+(?:lone|only|solitary|individual)|(?:lone|only|solitary|individual)[\s-]+one|sole|single|one|lone|only|solitary|individual)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(dalam|per|dari)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:dan|&)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:dan|&)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:dan|&)\s+(?:tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      // Lapis 58 (awal): sisa varian each one single given v57
      // dulu NaN — determiner majemuk "300 parts in each and
      // every|each & every|every each|any and every one single
      // given thousand"/"each and every single given", sole
      // majemuk "every sole one|any sole single|one sole one|
      // single sole|sole single given", given di depan "each
      // given|particular one single thousand", ekor majemuk
      // "each one single given one single one|single one single
      // thousand", dan Indonesia "300 bagian dalam tiap|setiap|
      // masing-masing satu-satunya seribu tertentu"/"dalam
      // tiap-tiap|setiap-tiap satu seribu tertentu"/"bagian tiap
      // satu-satunya seribu tertentu"/"dalam satu-satunya saja
      // seribu tertentu"/"dalam tiap satu yang diberikan seribu"
      // (= 30%): dinormalkan ke bentuk in/dalam yang dikenal.
      // Penyebut dibatasi pangkat sepuluh baku rate agar million/
      // 999/sejuta/kata ekstra tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:(?:each|every|any)(?:[\s-]+(?:and|&)[\s-]+(?:each|every))?|every[\s-]+each|each[\s-]+every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:(?:each|every|any)(?:[\s-]+(?:and|&)[\s-]+(?:each|every))?|every[\s-]+each|each[\s-]+every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:(?:(?:each|every|any)(?:[\s-]+(?:and|&)[\s-]+(?:each|every))?|every[\s-]+each|each[\s-]+every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single[\s-]+one|single[\s-]+one[\s-]+single|one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:(?:each|every|any)(?:[\s-]+(?:and|&)[\s-]+(?:each|every))?|every[\s-]+each|each[\s-]+every|a|the)[\s-]+)?(?:given|particular|specific|chosen|selected)[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|sole|single|one)[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:(?:each|every|any)(?:[\s-]+(?:and|&)[\s-]+(?:each|every))?|every[\s-]+each|each[\s-]+every|a|the)[\s-]+)?(?:given|particular|specific|chosen|selected)[\s-]+(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole(?:[\s-]+one)?|sole[\s-]+one|sole[\s-]+single|single[\s-]+sole|sole|single|one)[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap|setiap|masing[\s-]*masing)\s+(?:satu[\s-]+satunya|satu)\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      .replace(/\b(dalam|per|dari)\s+satu[\s-]+satunya\s+saja\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(bagian)\s+satu[\s-]+satunya\s+saja\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      // Lapis 57 (awal): sisa varian one single given v56 dulu
      // NaN — determiner majemuk "300 parts in each|any|every
      // one single given thousand"/"any|a|the single one given"/
      // "one single one given"/"one sole|a sole given", ekor
      // majemuk "one given single one"/"one single given one
      // single thousand", numerik tanpa preposisi "300 parts one
      // single given 1000"/"300 one single given 1000", dan
      // Indonesia "300 bagian dalam satu-satunya seribu
      // tertentu"/"dalam seribu yang satu-satunya"/"dalam
      // satu-satunya yang diberikan seribu"/"dalam tiap|setiap|
      // masing-masing satu seribu tertentu" (= 30%):
      // dinormalkan ke bentuk in/dalam yang dikenal. Penyebut
      // dibatasi pangkat sepuluh baku rate agar million/999/
      // sejuta/kata ekstra tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:any|each|every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:any|each|every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:(?:any|each|every|a|the)[\s-]+)?(?:one[\s-]+single(?:[\s-]+one)?|single[\s-]+one|one[\s-]+sole|sole|single|one)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one[\s-]+single|single[\s-]+one|one|single))?[\s-]+(?=(?:ten[\s-]+thousand|thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 in ')
      .replace(/\b(dalam|per|dari)\s+(?:tiap|setiap|masing[\s-]*masing)\s+satu\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+satu[\s-]+satunya\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 $2')
      .replace(/\b(dalam|per|dari)\s+satu[\s-]+satunya\s+yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:(?:tiap|setiap|masing[\s-]*masing)\s+satu|satu[\s-]+satunya)\s+(seribu|seratus|sepuluh\s+ribu)(?:\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun))?\b/gi, '$1 dalam $2')
      .replace(/\b(seribu|seratus|sepuluh\s+ribu)\s+(?:yang\s+)?satu[\s-]+satunya\b/gi, '$1')
      // Lapis 56 (awal): sisa varian one given v55 dulu NaN —
      // "300 parts in one single|a one|the one given thousand",
      // bertanda hubung "one-given"/"300-parts-in-one-given-
      // thousand", ekor "one given one|single thousand", dan
      // Indonesia "300 bagian dalam satu seribu yang diberikan|
      // tertentu|pilihan|terpilih"/"dalam satu yang diberikan
      // seribu"/"dalam seribu terpilih" (= 30%): dinormalkan ke
      // bentuk in/dalam yang dikenal. Penyebut dibatasi pangkat
      // sepuluh baku rate agar million/999/sejuta/kata ekstra
      // tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)[\s-]+(?:(?:a|the)[\s-]+)?(?:one[\s-]+single|one|single)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one|single))?[\s-]+(?=(?:thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)[\s-]+(?:(?:a|the)[\s-]+)?(?:one[\s-]+single|one|single)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one|single))?[\s-]+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(?:(?:a|the)[\s-]+)?(?:one[\s-]+single|one|single)[\s-]+(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one|single))?[\s-]+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(dalam|per|dari)\s+satu\s+(seribu|seratus|sepuluh\s+ribu)\s+(?:yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)|tertentu|pilihan|terpilih|sembarang|sebarang|mana\s*pun|apa\s*pun)\b/gi, '$1 $2')
      .replace(/\b(seribu|seratus|sepuluh\s+ribu)\s+(?:yang\s+terpilih|terpilih)\b/gi, '$1')
      .replace(/\b(dalam|per|dari)\s+satu\s+yang\s+(?:diberikan|tertentu|dipilih|dimaksud|terpilih)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      // Lapis 55 (awal): sisa varian given v54 dulu NaN —
      // bertanda hubung "300-parts-in-given-thousand"/"300 parts
      // in any-particular thousand"/"given-one thousand",
      // determiner terbalik "300 parts in one|a single|any single
      // given thousand", dan Indonesia "300 bagian dalam seribu
      // sembarang|sebarang"/"dalam sembarang seribu"/"seribu mana
      // pun juga" (= 30%): dinormalkan ke bentuk in/dalam yang
      // dikenal. Penyebut dibatasi pangkat sepuluh baku rate agar
      // million/999/sejuta/kata ekstra tetap fail-closed NaN.
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(parts?|bagian)[\s-]+(?:in|per|dalam)[\s-]+(?:(?:any|a|each|every)[\s-]+)?(?:given|particular|specific|chosen|selected)(?:[\s-]+(?:one|single))?[\s-]+(?=(?:thousand|hundred|ten|seribu|seratus)\b)/gi, '$1 $2 in ')
      .replace(/\b(parts?|bagian)-(?=(?:in|per|dalam)-)/gi, '$1 ')
      .replace(/\b(in|per|dalam)-(?=(?:given|particular|specific|chosen|selected|any|a|each|every)\b)/gi, '$1 ')
      .replace(/\b(any|a|each|every|given|particular|specific|chosen|selected)-(?=(?:given|particular|specific|chosen|selected|one|single)\b)/gi, '$1 ')
      .replace(/\b(given|particular|specific|chosen|selected)-(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)\s+(?:one|a\s+single|any\s+single|each\s+single|every\s+single|single)\s+(?:given|particular|specific|chosen|selected)\s+(?=(?:thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)\s+(?:one|a\s+single|any\s+single|each\s+single|every\s+single|single)\s+(?:given|particular|specific|chosen|selected)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)\s+(?:one|a\s+single|any\s+single|each\s+single|every\s+single|single)\s+(?:given|particular|specific|chosen|selected)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(seribu|seratus|sepuluh\s+ribu)\s+(?:sembarang|sebarang|mana\s*pun\s+juga|apa\s*pun\s+juga)\b/gi, '$1')
      .replace(/\b(dalam|per|dari)\s+(?:sembarang|sebarang)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(?:sembarang|sebarang)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 dalam ')
      // Lapis 54 (awal): sisa varian any given v53 dulu NaN —
      // given polos "300 parts in|per|within given thousand"/
      // "300 parts given thousand"/"300 any given thousand"/
      // "300 given thousand", sinonim "any|a particular|specific|
      // chosen|selected thousand", dan Indonesia "300 bagian
      // dalam seribu apapun|apa pun|manapun|mana-mana|tertentu|
      // yang tertentu|pilihan|yang dipilih"/"dalam apapun|mana
      // saja seribu" (= 30%): dinormalkan ke bentuk in/dalam yang
      // dikenal. Penyebut dibatasi pangkat sepuluh baku rate agar
      // million/999/kata ekstra tetap fail-closed NaN.
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)\s+(?:(?:any|a|each|every|the)\s+)?(?:given|particular|specific|chosen|selected)(?:\s+(?:one|single))?\s+(?=(?:thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)\s+(?:(?:any|a|each|every)\s+)?(?:given|particular|specific|chosen|selected)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(\d+(?:[.,]\d+)?)\s+(?:(?:any|a|each|every)\s+)?(?:given|particular|specific|chosen|selected)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(seribu|seratus|sepuluh\s+ribu)\s+(?:mana\s+pun\s+yang\s+diberikan|yang\s+(?:tertentu|dipilih|mana\s+pun|diberikan|dimaksud)|apa\s*pun|mana\s*pun|mana\s*saja|mana[\s-]+mana|tertentu|pilihan)\b/gi, '$1')
      .replace(/\b(dalam|per|dari)\s+(?:apa\s*pun|mana\s*pun|mana\s*saja|mana[\s-]+mana)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      // Lapis 53 (awal): sisa varian any given v52 dulu NaN —
      // bertanda hubung "300 parts in any-given thousand"/
      // "300-parts-in-any-given-thousand", preposisi lain
      // "300 parts from|for|between|across|over any given
      // thousand", tanpa preposisi "300 parts any given
      // thousand", determiner diperluas "any given one|single",
      // "a given single", "any one given", "the given",
      // numerik "300 parts per|in any given 1000", dan Indonesia
      // "300 bagian dalam seribu mana pun|mana saja|yang
      // diberikan" (= 30%): dinormalkan ke bentuk in/dalam yang
      // dikenal. Penyebut dibatasi pangkat sepuluh baku rate
      // agar million/999 tetap fail-closed NaN.
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(parts?|bagian)[\s-]+(?:in|per|dalam)[\s-]+(?:any|a|each|every)[\s-]+given[\s-]+(?=(?:thousand|hundred|ten|seribu|seratus)\b)/gi, '$1 $2 in ')
      .replace(/\b(any|a|each|every)[\s-]+given\b/gi, '$1 given')
      .replace(/\b(?:in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of|from|for|between|across|over)\s+(?:any\s+given\s+(?:one|single)|a\s+given\s+(?:one|single)|each\s+given\s+(?:one|single)|every\s+given\s+(?:one|single)|any\s+one\s+given|the\s+given|given\s+single|any\s+given|a\s+given|each\s+given|every\s+given)\s+(?=(?:thousand|hundred|ten|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(parts?|bagian)\s+(?:any\s+given|a\s+given|each\s+given|every\s+given)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 in ')
      .replace(/\b(seribu|seratus|sepuluh\s+ribu)\s+(?:mana\s+pun|mana\s+saja|yang\s+(?:mana\s+pun|diberikan|dimaksud))\b/gi, '$1')
      .replace(/\b(dalam|per|dari)\s+(?:mana\s+pun|apa\s+pun)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 ')
      // Lapis 52 (awal): determiner gabungan sisa v51 dulu NaN —
      // "300 parts in each and every single|every single one|any
      // given|a given|each given|one single|a single one|any one
      // single thousand", "300 parts out of each and every single
      // thousand", "300 parts per any single thousand", Indonesia
      // "300 bagian dalam tiap-tiap|setiap-tiap seribu"/"per
      // masing-masing tiap seribu" (= 30%): determiner gabungan
      // dibuang, preposisi dipertahankan. Penyebut dibatasi
      // pangkat sepuluh baku rate agar million tetap fail-closed.
      .replace(/\b(in|per|within|among|amongst|inside(?:\s+of)?|out\s+of|of)\s+(?:each\s+and\s+every\s+single|each\s+and\s+every\s+one|every\s+single\s+one|any\s+one\s+single|a\s+single\s+one|one\s+single|any\s+single|any\s+given|a\s+given|each\s+given|every\s+given)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\b(bagian)\s+(dalam|per|dari)\s+(?:tiap[\s-]+tiap|setiap[\s-]+tiap|tiap[\s-]+setiap|masing[\s-]*masing\s+(?:tiap|setiap)|(?:tiap|setiap)\s+masing[\s-]*masing)\s+(?=(?:seribu|seratus|sepuluh\s+ribu|satu\s+ribu|satu\s+ratus)\b)/gi, '$1 $2 ')
      // Lapis 51 (awal, sebelum lapis 50 menelan sebagian bentuk):
      // compound determiner + preposisi bertumpuk + Indonesia.
      .replace(/\b(?:within|among|amongst|inside)(?:\s+of)?\s+(?:each\s+and\s+every|every\s+single|any\s+single|any\s+one|one\s+single|a\s+single\s+one|each\s+single|every\s+each|single)\s+(?=(?:thousand|hundred|ten)\b)/gi, 'in ')
      .replace(/\b(?:out\s+from|from\s+(?:inside|within|among|amongst)(?:\s+of)?|in\s+(?:inside|within)(?:\s+of)?|per\s+(?:inside|within)(?:\s+of)?|(?:inside|within)(?:\s+of)?\s+per)\s+(?=(?:a\s+single\s+|any\s+|one\s+|a\s+|the\s+|each\s+|every\s+)?(?:thousand|hundred|ten\s+thousand|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(bagian|parts?)\s+(?:di\s+antara|antara|di\s+dalam\s+dari|dalam\s+dari|dari\s+dalam|ke\s+dalam)\s+(?=(?:seribu|seratus|sepuluh\s+ribu|satu\s+ribu|satu\s+ratus)\b)/gi, '$1 dalam ')
      .replace(/\b(?:parts?|bagian)\s*\/\s*(thousand|hundred|seribu|seratus|100|1000|10000|1[.,]000|10[.,]000)\b/gi,
        (_, u) => 'per ' + u)
      .replace(/\b(per|in|dalam)\s+(100|1000|10000|1[.,]000|10[.,]000)\s+(?:parts?|bagian)\b/gi, '$1 $2')
      .replace(/\b(per|in|dalam|dari|out\s+of|of|\/)\s*10\^([234])\b/gi,
        (_, p, e) => p + ' ' + String(10 ** Number(e)))
      .replace(/\bdi\s+dalam\s+/gi, 'dalam ')
      .replace(/\bdalam\s+(?:tiap|setiap)\s+/gi, 'dalam ')
      .replace(/\bdari\s+(?:tiap|setiap)\s+/gi, 'dari ')
      .replace(/\b(?:in|per|within|among|amongst|inside)\s+every\s+/gi, 'per ')
      .replace(/\bout\s+of\s+every\s+/gi, 'out of ')
      .replace(/\b(bagian|parts?)\s+(?:tiap|setiap|every)\s+/gi, '$1 per ')
      .replace(/\b(?:tiap|setiap|every)\s+(?=(?:seribu|seratus|sepuluh|thousand|hundred|ten)\b)/gi, 'per ')
      // Lapis 48: varian parts-in yang sama dulu NaN semua —
      // "300 parts within/among thousand", "300 parts in each
      // thousand"/"300 per each thousand", "300 bagian di dalam
      // seribu"/"300 bagian dari setiap seribu", "300 parts in
      // the thousand", numerik "300 parts within 1000" (= 30%):
      // dinormalkan ke bentuk in/per/dari yang sudah dikenal.
      .replace(/\b(?:within|among|amongst|inside)\s+(?=(?:a\s+single\s+|any\s+|one\s+|a\s+|the\s+|each\s+|every\s+)?(?:thousand|hundred|ten|seribu|seratus|sepuluh|\d))/gi, 'in ')
      .replace(/\b(?:in|per)\s+each\s+/gi, 'per ')
      .replace(/\b(bagian|parts?)\s+each\s+/gi, '$1 per ')
      .replace(/\b(in|per|dalam)\s+the\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      // Lapis 49: sisa varian within yang sama dulu NaN semua —
      // "300 parts within every thousand" (every hanya ditangani
      // sesudah in/per), "300 parts amongst/inside (a) thousand",
      // "300 parts within one thousand"/"within a 1000"/"in a
      // 1000", "300 parts within/in a single|any thousand", dan
      // ekor satuan sesudah penyebut kata "300 parts within/in/
      // per thousand parts"/"300 bagian dalam seribu bagian"
      // (= 30%): dinormalkan ke bentuk in/per/dalam yang dikenal.
      .replace(/\b(in|per|dalam)\s+(?:a\s+single|any)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\b(in|per|dalam)\s+a\s+(?=\d)/gi, '$1 ')
      .replace(/\b(per|in|dalam)\s+(ten\s+thousand|sepuluh\s+ribu|thousand|hundred|seribu|seratus|100|1000|10000|1[.,]000|10[.,]000)\s+(?:parts?|bagian)\b/gi, '$1 $2')
      // Lapis 50: sisa varian inside yang sama dulu NaN semua —
      // "300 parts inside of (each|every|a) thousand", "300 parts
      // out of each|any|a single|the thousand", "300 parts from
      // (each) a thousand", ekor berartikel "300 parts inside a
      // thousand parts", numerik berartikel "300 parts inside a
      // single|any|the 1000", "300 parts in every single|each and
      // every thousand", Indonesia "300 bagian di|per tiap
      // seribu"/"300 bagian (per|dalam|dari) masing-masing
      // seribu"/"tiap-tiap", dan bertanda hubung "300-parts-
      // inside-thousand" (= 30%): dinormalkan ke bentuk yang
      // dikenal. Penyebut dibatasi pangkat sepuluh baku rate
      // agar million/999 tetap fail-closed NaN.
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(parts?|bagian)[\s-]+(?=(?:per|in|dalam|inside|within|among|amongst)\b)/gi, '$1 $2 ')
      .replace(/\bparts?\s*-\s*(?:inside|within|among|amongst)\s*-\s*(?=(?:thousand|hundred|ten)\b)/gi, 'parts in ')
      .replace(/\b(?:within|among|amongst|inside)[\s-]+(?=(?:thousand|hundred|ten|seribu|seratus|sepuluh)\b)/gi, 'in ')
      .replace(/\b(?:within|among|amongst|inside)\s+each\s+and\s+(?:every|per)\s+(?=(?:thousand|hundred|ten)\b)/gi, 'in ')
      .replace(/\b(?:within|among|amongst|inside)\s+of\s+per\s+(?=(?:thousand|hundred|ten)\b)/gi, 'in ')
      .replace(/\b(?:within|among|amongst|inside)(?:\s+of)?\s+(?=(?:a\s+single\s+|any\s+|one\s+|a\s+|the\s+|each\s+|every\s+)?(?:thousand|hundred|ten|seribu|seratus|sepuluh|satu\s+ribu|satu\s+ratus|\d))/gi, 'in ')
      .replace(/\b(per|in)\s+and\s+every\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\bfrom\s+(?=(?:a\s+single\s+|any\s+|one\s+|a\s+|the\s+|each\s+|every\s+)?(?:thousand|hundred|ten\s+thousand|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'out of ')
      .replace(/\b(out\s+of|of)\s+(?:each|any|the|a\s+single)\s+(?=(?:thousand|hundred|ten\s+thousand|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 ')
      .replace(/\bout\s+of\s+a\s+(?=(?:100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'out of ')
      .replace(/\b(?:in|per)\s+(?:every|each)\s+/gi, 'per ')
      .replace(/\b(per|in)\s+and\s+(?:every|per)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\b(in|per|dalam)\s+(?:a\s+single|single|any|the|every\s+single|each\s+and\s+every|every\s+each)\s+(?=(?:thousand|hundred|ten)\b)/gi, '$1 ')
      .replace(/\b(in|per|dalam)\s+(?:a\s+single|any|the)\s+(?=(?:100|1000|10000|1[.,]000|10[.,]000)\b)/gi, '$1 ')
      .replace(/\b(in|per|dalam)\s+a\s+(?=\d)/gi, '$1 ')
      .replace(/\b(per|in|dalam|out\s+of|of|dari)\s+(?:a\s+|one\s+|the\s+)?(ten\s+thousand|sepuluh\s+ribu|thousand|hundred|seribu|seratus|satu\s+ribu|satu\s+ratus|100|1000|10000|1[.,]000|10[.,]000)\s+(?:parts?|bagian)\b/gi, '$1 $2')
      .replace(/\b(bagian|parts?)\s+(?:per\s+|dalam\s+|dari\s+)?masing[\s-]*masing\s+(?=(?:seribu|seratus|sepuluh\s+ribu|satu\s+ribu|satu\s+ratus)\b)/gi, '$1 per ')
      .replace(/\b(bagian|parts?)\s+(?:per\s+){2,}(?=(?:seribu|seratus|sepuluh\s+ribu|thousand|hundred|ten)\b)/gi, '$1 per ')
      .replace(/\b(bagian|parts?)\s+di\s+per\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 per ')
      .replace(/\b(bagian|parts?)\s+tiap[\s-]*(?:tiap|per)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 per ')
      .replace(/\b(bagian|parts?)\s+per\s+(?:tiap|setiap)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 per ')
      .replace(/\b(bagian|parts?)\s+di\s+(?:tiap|setiap)\s+(?=(?:seribu|seratus|sepuluh\s+ribu)\b)/gi, '$1 dalam ')
      .replace(/\b(bagian|parts?)\s+di\s+(?=(?:seribu|seratus|sepuluh\s+ribu|satu\s+ribu|satu\s+ratus)\b)/gi, '$1 dalam ')
      // Lapis 51: sisa varian inside-of yang sama dulu NaN semua —
      // compound determiner "300 parts inside of each and every|
      // every single|any single|any one thousand", bertanda hubung
      // "300-parts-inside-of-a-thousand", preposisi bertumpuk
      // "300 parts out from|from inside|in inside|per inside of|
      // inside per thousand", dan Indonesia "300 bagian di antara|
      // antara|di dalam dari|dari dalam seribu" (= 30%):
      // dinormalkan ke bentuk in/dalam yang dikenal. Penyebut
      // tetap dibatasi pangkat sepuluh baku rate agar million/999
      // fail-closed NaN.
      .replace(/\b(\d+(?:[.,]\d+)?)[\s-]+(parts?|bagian)[\s-]+inside[\s-]+of[\s-]+(?=(?:a[\s-]+|the[\s-]+|each[\s-]+|every[\s-]+)?(?:thousand|hundred|ten)\b)/gi, '$1 $2 in ')
      .replace(/\bparts?[\s-]+inside[\s-]+of[\s-]+(?=(?:a[\s-]+|the[\s-]+|each[\s-]+|every[\s-]+)?(?:thousand|hundred|ten)\b)/gi, 'parts in ')
      .replace(/\b(?:within|among|amongst|inside)(?:\s+of)?\s+(?:each\s+and\s+every|every\s+single|any\s+single|any\s+one|one\s+single|a\s+single\s+one|each\s+single|every\s+each|single)\s+(?=(?:thousand|hundred|ten)\b)/gi, 'in ')
      .replace(/\b(?:out\s+from|from\s+(?:inside|within|among|amongst)(?:\s+of)?|in\s+(?:inside|within)(?:\s+of)?|per\s+(?:inside|within)(?:\s+of)?|(?:inside|within)(?:\s+of)?\s+per)\s+(?=(?:a\s+single\s+|any\s+|one\s+|a\s+|the\s+|each\s+|every\s+)?(?:thousand|hundred|ten\s+thousand|100|1000|10000|1[.,]000|10[.,]000)\b)/gi, 'in ')
      .replace(/\b(bagian|parts?)\s+(?:di\s+antara|antara|di\s+dalam\s+dari|dalam\s+dari|dari\s+dalam|ke\s+dalam)\s+(?=(?:seribu|seratus|sepuluh\s+ribu|satu\s+ribu|satu\s+ratus)\b)/gi, '$1 dalam ');
    // Ejaan Inggris "per cent"/"per-cent" ("thirty per cent",
    // "30 per cent") dulu NaN: komisi sah ber-rate begitu hilang.
    // Lapis 43: satuan rate legacy lain dulu NaN semua — permil
    // ("300‰"/"300 per mil"/"300 promil" = 30%), basis points
    // ("3000 bp"/"3000bps"/"3000 basis points"/"3000 poin basis"
    // = 30%), notasi ilmiah string ekspor ("3e-1" = 0,3,
    // "3e1%" = 30%), dan rasio kata ("30 dari 100"/"30 out of
    // 100" = 30%): komisi sah ber-rate begitu hilang dari
    // saldo/release sebagai invalid.
    // Lapis 44: varian satuan yang sama dulu NaN — permil
    // Indonesia "300 per seribu"/legacy "300 o/oo", basis points
    // simbol per-myriad "3000‱"/"3000 per sepuluh ribu"/
    // "3000 per ten thousand"/"3000 o/ooo"/bertitik "3000 b.p.s.",
    // dan poin persentase "30 pp"/"30 percentage points"/
    // "30 poin persentase"/"30 per seratus"/legacy "30 o/o"
    // (= 30%): komisi sah ber-rate begitu hilang sebagai invalid.
    // Lapis 45: bentuk legacy Inggris/Indonesia yang setara dulu
    // NaN atau salah skala — "300 per thousand"/"300 parts per
    // thousand"/"300 bagian per seribu"/"300 pro mille",
    // "3000 parts per ten thousand"/"3000 bagian per sepuluh
    // ribu", "30 parts per hundred"/"30 bagian per seratus",
    // pecahan satuan "30 hundredths"/"300 thousandths"/"3000
    // ten-thousandths" (dulu terbaca ±0,3001/3,00001/30,0001),
    // dan notasi lama berjarak/angka nol "300 o / oo"/"300 0/00"
    // (= 30%): komisi sah hilang atau menggelembung. Basis dicek
    // sebelum permil agar "ten-thousandths" tidak tertangkap
    // sebagai thousandths biasa.
    // Lapis 46: bentuk "parts in ..." legacy dulu NaN semua —
    // "300 parts in thousand"/"300 parts in a thousand"/"300 in
    // thousand"/"300 bagian dalam seribu" (= 30%), setara basis
    // "3000 parts in ten thousand" dan persen "30 parts in a
    // hundred", numerik "300 parts in 1000"/"300 in 1000", dan
    // rasio "300 out of thousand"/"300 of a thousand": komisi
    // sah ber-rate begitu hilang sebagai invalid.
    const basisPointsRe = /(?:‱|bps?|b\.p\.s?|basis[\s-]*points?|poin[\s-]*basis|(?:parts?|bagian)[\s-]+(?:per|in|dalam)[\s-]*(?:sepuluh[\s-]*ribu|(?:a[\s-]*)?ten[\s-]*thousand|10[\s-]*(?:ribu|thousand))|(?:per|in|dalam)[\s-]*(?:sepuluh[\s-]*ribu|(?:a[\s-]*)?ten[\s-]*thousand|10[\s-]*(?:ribu|thousand)|myriad)|permyriad|ten[\s-]*thousandths?|(?:o\s*[/∕⁄]\s*ooo|(?:^|\s)0\s*[/∕⁄]\s*000))\s*\.?$/i;
    const permilRe = /(?:‰|per[\s-]*mil(?:le)?|permil(?:le)?|pro[\s-]*mil(?:le)?|promil(?:le)?|(?:parts?|bagian)[\s-]+(?:per|in|dalam)[\s-]*(?:seribu|satu[\s-]*ribu|1[\s-]*ribu|thousand|one[\s-]*thousand|a[\s-]*thousand|1[\s-]*thousand)|(?:per|in|dalam)[\s-]*(?:seribu|satu[\s-]*ribu|1[\s-]*ribu|thousand|one[\s-]*thousand|a[\s-]*thousand|1[\s-]*thousand)|perthousand|thousandths?|(?:o\s*[/∕⁄]\s*oo|(?:^|\s)0\s*[/∕⁄]\s*00))\s*\.?$/i;
    const percentRe = /%\s*\.?$|\s*(?:persen|percent|per[\s-]*cent|pct|pc|pp|percentage[\s-]*points?|poin[\s-]*persentase|persen[\s-]*poin|(?:parts?|bagian)[\s-]+(?:per|in|dalam)[\s-]*(?:seratus|satu[\s-]*ratus|1[\s-]*ratus|hundred|one[\s-]*hundred|a[\s-]*hundred)|(?:per|in|dalam)[\s-]*(?:seratus|satu[\s-]*ratus|1[\s-]*ratus|hundred|one[\s-]*hundred|a[\s-]*hundred)|hundredths?|(?:o\s*[/∕⁄]\s*o|(?:^|\s)0\s*[/∕⁄]\s*0))\.?$/i;
    const basisPoints = basisPointsRe.test(t);
    const permil = !basisPoints && permilRe.test(t);
    if (basisPoints) t = t.replace(basisPointsRe, '').trim();
    else if (permil) t = t.replace(permilRe, '').trim();
    const percent = !permil && !basisPoints && percentRe.test(t);
    if (percent) t = t.replace(percentRe, '').trim();
    if (/^[+-]?[.,]\d/.test(t)) t = t.replace(/^([+-]?)[.,]/, '$10.');
    // Bagian rasio: desimal 3 digit ikut aturan rate, kecuali
    // grup ribuan legacy berakhiran 000 pada skala ribuan
    // ("1.000"/"10,000" = seribu/sepuluh ribu, bukan 1/10).
    const parseRatePart = (s: string, groupedThousands = false) => {
      const u = s.trim().replace(/^([+-]?)[.,](?=\d)/, '$10.');
      if (groupedThousands && /^[+-]?\d{1,3}[.,]000$/.test(u)) return Number(u.replace(/[.,]/, ''));
      return /^[+-]?\d+[.,]\d{3}$/.test(u) ? Number(u.replace(',', '.')) : parseMoneyAmount(u);
    };
    // Lapis 44: penyebut numerik eksplisit ("30 per 100"/
    // "300 per 1000"/"3000 per 10000" = 30%) dulu NaN. Hanya
    // penyebut pangkat sepuluh baku rate; selain itu fail-closed
    // lewat jalur biasa (sampah tetap NaN).
    // Lapis 45: penyebut bergrup ribuan/titik akhir ("300 per
    // 1.000"/"300 per 1,000"/"3000 per 10.000"/"30 per 100.")
    // dulu NaN.
    const perNumeric = !percent && !permil && !basisPoints
      ? t.match(/^(.+?)(?:\s+(?:parts?|bagian))?\s+(?:per|in|dalam)\s+(100|1000|1[.,\s]000|10000|10[.,\s]000)\.?$/i) : null;
    if (perNumeric) {
      const den = Number(perNumeric[2].replace(/[.,\s]/g, ''));
      const num = parseRatePart(perNumeric[1], den >= 1000);
      const r = Number.isFinite(num) ? num / den : NaN;
      return Number.isFinite(r) && r > 0 ? r : NaN;
    }
    // Rasio kata/simbol: pembilang/penyebut sama-sama angka,
    // penyebut wajib positif. Lapis 45: "300 bagian dari
    // seribu"/"300 parts out of 1,000" dan rasio berjarak/
    // unicode/titik dua ("300 / 1000"/"300∕1000"/"300:1000")
    // dulu NaN; penyebut grup ribuan "300 dari 1.000" dulu
    // terbaca 300/1 = 300 (menggelembung 1000x), sekarang 0,3.
    const ratio = !percent && !permil && !basisPoints
      ? t.match(/^(.+?)(?:\s+(?:bagian|parts?))?\s+(?:dari|out\s+of|of)\s+(.+?)\.?$/i)
        || t.match(/^(.+?)\s*(\/|∕|⁄|÷|:)\s*(.+?)\.?$/)
      : null;
    if (ratio) {
      const denWord = (ratio[3] ?? ratio[2]).trim().toLowerCase().replace(/[\s-]+/g, ' ');
      const denUnit = { hundred: 100, seratus: 100, thousand: 1000, seribu: 1000,
        'ten thousand': 10000, 'sepuluh ribu': 10000 }[denWord];
      const den = denUnit ?? parseRatePart(ratio[3] ?? ratio[2], true);
      // Pecahan campuran "30 1/2" bukan rasio 301/2: nilai utuh
      // + pecahan, lalu skala persen bare seperti jalur biasa.
      const mixed = ratio[3] && ratio[2] !== ':' && ratio[2] !== '÷'
        ? ratio[1].trim().match(/^([+-]?\d+)\s+(\d+)$/) : null;
      if (mixed && Number.isFinite(den) && den > 0 && Number(mixed[2]) < den) {
        const whole = Number(mixed[1]);
        const value = whole + Math.sign(whole || 1) * Number(mixed[2]) / den;
        const r = value > 1 ? value / 100 : value;
        return Number.isFinite(r) && r > 0 ? r : NaN;
      }
      const num = parseRatePart(ratio[1], den >= 1000);
      const r = Number.isFinite(num) && Number.isFinite(den) && den > 0 ? num / den : NaN;
      return Number.isFinite(r) && r > 0 ? r : NaN;
    }
    // Notasi ilmiah: eksponen dibatasi agar sampah raksasa
    // fail-closed, bukan Infinity yang lolos jadi rate.
    // Lapis 44: notasi ilmiah bentuk kali-sepuluh ekspor
    // ("3×10^-1"/"3×10⁻¹" = 0,3) dulu NaN; superscript
    // dinormalkan dulu, eksponen tetap dibatasi sama.
    const sciT = t.replace(/−/g, '-').replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => '-0123456789'['⁻⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)]);
    const sci = sciT.match(/^([+-]?\d+(?:[.,]\d+)?)[eE]([+-]?\d+)$/)
      || sciT.match(/^([+-]?\d+(?:[.,]\d+)?)\s*[×x*]\s*10\^([+-]?\d+)$/i)
      || sciT.match(/^([+-]?\d+(?:[.,]\d+)?)\s*×\s*10([+-]\d+)$/);
    if (sci) {
      const exp = Number(sci[2]);
      n = Math.abs(exp) <= 6 ? Number(sci[1].replace(',', '.')) * 10 ** exp : NaN;
      if (Number.isFinite(n)) n = permil ? n / 1000 : basisPoints ? n / 10000 : (percent || n > 1) ? n / 100 : n;
      return Number.isFinite(n) && n > 0 ? n : NaN;
    }
    // Lapis 42: desimal tepat 3 digit di konteks rate dulu jatuh
    // ke grup ribuan uang ("0.125%" terbaca 1,25 = 125%, "30.500%"
    // terbaca 305, "0.005%" terbaca 0,05 — semua 1000x lipat).
    // Di konteks rate/persen angka itu desimal ("0.125%" =
    // 0,00125, "30.500%" = 0,305, bare "0.125" = 0,125 sama
    // "0.1250" yang sudah terbaca). Nominal uang polos di luar
    // rate tidak berubah ("0.125" uang tetap grup ribuan 125).
    n = /^[+-]?\d+[.,]\d{3}$/.test(t)
      ? Number(t.replace(',', '.'))
      : parseMoneyAmount(t);
    if (Number.isFinite(n)) n = permil ? n / 1000 : basisPoints ? n / 10000 : (percent || n > 1) ? n / 100 : n;
    return Number.isFinite(n) && n > 0 ? n : NaN;
  } else return NaN;
  if (!Number.isFinite(n) || n <= 0) return NaN;
  return n > 1 ? n / 100 : n;
};
const effectiveCommissionRate = (c: any): number =>
  c?.rate == null || (typeof c.rate === 'string' && !c.rate.trim())
    ? AFFILIATE_COMMISSION_RATE
    : parseCommissionRate(c.rate);
// Buyer dari snapshot bisa email junk sementara userId-nya email sah
// (atau sebaliknya): ambil kandidat pertama yang berbentuk email.
const resolveBuyerEmail = (tx: any) => {
  for (const candidate of [tx?.email, tx?.userId]) {
    const email = normalizeEmailBasic(candidate);
    if (isEmailShape(email)) return email;
  }
  return normalizeEmailBasic(tx?.email || tx?.userId || '');
};
// Kanonis inbox untuk deteksi komisi ke diri sendiri + atribusi:
// alias Gmail/googlemail (titik +tag), +tag domain lain, fullwidth/
// zero-width, dan domain IDNA (unicode vs punycode) adalah inbox sama.
const canonicalMoneyEmail = (v: any) => {
  const email = normalizeEmailBasic(v);
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  let local = email.slice(0, at).split('+')[0];
  let domain = email.slice(at + 1);
  try { domain = new URL(`http://${domain}`).hostname || domain; } catch { /* domain junk: biarkan apa adanya */ }
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
};
const sameOrderId = (a: any, b: any) => normalizeOrderId(a) === normalizeOrderId(b) && Boolean(normalizeOrderId(a));
const tombstoneOrderId = (entry: any) =>
  normalizeOrderId(typeof entry === 'string' ? entry : entry?.merchantOrderId);
const tombstoneReason = (entry: any) =>
  typeof entry === 'string' ? 'payment_failed' : normalizeCancelReason(entry?.reason);
const findTombstone = (store: Store, merchantOrderId: string) =>
  (store.cancelledCommissionOrders || []).find((e: any) => sameOrderId(tombstoneOrderId(e), merchantOrderId));
const hasTombstone = (store: Store, merchantOrderId: string) => Boolean(findTombstone(store, merchantOrderId));
// Satukan duplikat per order dengan alasan terkuat: non-revivable menang
// atas payment_failed, alasan non-revivable tidak pernah diturunkan.
const dedupeTombstones = (store: Store): boolean => {
  const byId = new Map<string, any>();
  let changed = false;
  for (const entry of store.cancelledCommissionOrders || []) {
    const id = tombstoneOrderId(entry);
    if (!id) { changed = true; continue; }
    const normalized = { merchantOrderId: id, reason: tombstoneReason(entry), at: entry?.at || new Date().toISOString() };
    const existing = byId.get(id);
    if (!existing) { byId.set(id, normalized); if (entry !== normalized && (typeof entry === 'string' || entry.merchantOrderId !== id || entry.reason !== normalized.reason)) changed = true; continue; }
    changed = true;
    if (cancelReasonStrength(normalized.reason) > cancelReasonStrength(existing.reason)) byId.set(id, normalized);
  }
  const deduped = [...byId.values()];
  if (deduped.length !== (store.cancelledCommissionOrders || []).length) changed = true;
  store.cancelledCommissionOrders = deduped;
  return changed;
};
const pruneTombstones = (store: Store) => {
  dedupeTombstones(store);
  // Cap 1000 hanya membuang tombstone payment_failed tertua. Tombstone
  // refund/chargeback/admin tidak boleh kedaluwarsa oleh cap: order-nya
  // masih SUCCESS di transaksi, polling berikutnya memanggil record lagi
  // dan komisi tanpa baris akan tercipta ulang bila tombstone hilang.
  while (store.cancelledCommissionOrders.length > 1000) {
    const idx = store.cancelledCommissionOrders.findIndex((e: any) => tombstoneReason(e) === 'payment_failed');
    if (idx < 0) break;
    store.cancelledCommissionOrders.splice(idx, 1);
  }
};
const upsertTombstone = (store: Store, merchantOrderId: string, reason: string): boolean => {
  const id = normalizeOrderId(merchantOrderId);
  if (!id) return false;
  const normalizedReason = normalizeCancelReason(reason);
  store.cancelledCommissionOrders = store.cancelledCommissionOrders || [];
  let changed = dedupeTombstones(store);
  const idx = store.cancelledCommissionOrders.findIndex((e: any) => sameOrderId(tombstoneOrderId(e), id));
  if (idx < 0) {
    store.cancelledCommissionOrders.push({ merchantOrderId: id, reason: normalizedReason, at: new Date().toISOString() });
    pruneTombstones(store);
    return true;
  }
  const existingReason = tombstoneReason(store.cancelledCommissionOrders[idx]);
  // Upgrade alasan (termasuk unknown_cancelled -> alasan spesifik agar
  // audit jujur): FAILED dulu lalu refund/chargeback/admin sebelum
  // SUCCESS telat tiba harus mengunci revival. Sebaliknya alasan
  // non-revivable tidak pernah diturunkan jadi payment_failed.
  if (cancelReasonStrength(normalizedReason) > cancelReasonStrength(existingReason)) {
    store.cancelledCommissionOrders[idx] = { merchantOrderId: id, reason: normalizedReason, at: new Date().toISOString() };
    return true;
  }
  return changed;
};
// Tanggal legacy bisa epoch ms/detik (angka atau string numerik):
// new Date("1735689600000") invalid dan new Date(1735689600) = 1970,
// keduanya membuat masa tahan fail-closed selamanya / basis epoch.
const parseDateMs = (v: any): number => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return n < 1e11 ? n * 1000 : n; // detik -> ms
  }
  return new Date(v).getTime();
};
const validPaidMs = (tx: any): number => {
  const nowMs = Date.now();
  const paidMs = parseDateMs(tx?.paidAt);
  const invoiceMs = parseDateMs(tx?.createdAt);
  // Pembayaran tidak bisa mendahului invoice dibuat: paidAt yang jauh
  // lebih tua dari createdAt invoice adalah backdating/rusak, masa
  // tahan dihitung dari yang lebih baru. paidAt epoch/sebelum 2020
  // atau masa depan jauh tidak dipercaya.
  let base = Number.isFinite(paidMs) && paidMs >= Date.UTC(2020,0,1) && paidMs <= nowMs + 5*60000 ? paidMs : NaN;
  if (Number.isFinite(invoiceMs) && invoiceMs >= Date.UTC(2020,0,1) && invoiceMs <= nowMs + 5*60000)
    base = Number.isFinite(base) ? Math.max(base, invoiceMs) : invoiceMs;
  return Number.isFinite(base) ? base : nowMs;
};

// Revival SUCCESS telat: hanya bila SEMUA tombstone order ini
// payment_failed dan tidak ada baris cancelled beralasan lain/tanpa
// alasan (batal admin format lama). Mengembalikan true bila tombstone
// dicabut (pemanggil wajib save:true agar tidak dibuang mutateStore).
// Lantai masa tahan dari queuedAt outbox (kapan komisi pertama diketahui
// sistem): paidAt+createdAt snapshot yang sama-sama backdated konsisten
// dulu lolos validPaidMs dan revival/komisi baru langsung available,
// padahal antrean baru masuk hari ini. queuedAt sah (>=2020, tidak masa
// depan jauh) jadi lantai; queuedAt hilang/rusak dari entri outbox
// fail-closed ke sekarang (masa tahan mulai ulang, bukan dilewati).
export const outboxHoldFloorMs = (queuedAt: any): number => {
  const ms = parseDateMs(queuedAt);
  const nowMs = Date.now();
  return Number.isFinite(ms) && ms >= Date.UTC(2020,0,1) && ms <= nowMs + 5*60000 ? ms : nowMs;
};
export const reviveLateSuccessCommission = (store: Store, tx: any, holdFloorMs?: number): boolean => {
  // PAID diterima processCommissionTx sebagai status lunas sah, tetapi
  // revival dulu hanya mengakui SUCCESS: snapshot legacy berstatus PAID
  // sesudah callback FAILED tidak pernah revival dan tombstone
  // payment_failed membunuh komisinya permanen. Samakan definisinya.
  if (!['SUCCESS', 'PAID'].includes(normalizeTxStatus(tx?.status))) return false;
  const id = normalizeOrderId(tx?.merchantOrderId);
  if (!id) return false;
  const tombstones = (store.cancelledCommissionOrders || [])
    .filter((e: any) => sameOrderId(tombstoneOrderId(e), id));
  if (!tombstones.length || tombstones.some((e: any) => tombstoneReason(e) !== 'payment_failed')) return false;
  if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, id)
      && commissionStatus(c) === 'cancelled' && normalizeCancelReason(c.cancelReason) !== 'payment_failed')) return false;
  store.cancelledCommissionOrders = (store.cancelledCommissionOrders || [])
    .filter((e: any) => !sameOrderId(tombstoneOrderId(e), id));
  // Masa tahan revival dihitung dari pembayaran terverifikasi yang
  // menghidupkan komisi ini, bukan createdAt baris lama: baris legacy
  // createdAt/availableAt lampau (atau backdated) dulu langsung
  // available begitu revival, melewati 14 hari sejak uang benar-benar
  // lunas. Basis tidak pernah mundur dari createdAt sah yang ada.
  const paidBaseMs = Math.max(validPaidMs(tx), Number.isFinite(holdFloorMs) ? Number(holdFloorMs) : 0);
  for (const c of store.commissions) {
    if (sameOrderId(c.merchantOrderId, id) && commissionStatus(c) === 'cancelled' && normalizeCancelReason(c.cancelReason) === 'payment_failed') {
      c.status = String(c.cancelledFrom || '').trim().toLowerCase() === 'flagged' ? 'flagged' : 'pending';
      c.merchantOrderId = id;
      const createdMs = parseDateMs(c.createdAt);
      // createdAt masa depan jauh (korup/backdated ke depan) tidak
      // dipercaya: dulu baseMs ikut ke tahun 9999, komisi revival
      // pending selamanya karena commissionCreatedMs menolaknya.
      const baseMs = Number.isFinite(createdMs) && createdMs >= Date.UTC(2020,0,1)
          && createdMs <= Date.now() + 5 * 60000
        ? Math.max(createdMs, paidBaseMs) : paidBaseMs;
      c.createdAt = new Date(baseMs).toISOString();
      const availableMs = parseDateMs(c.availableAt);
      const minAvailableMs = baseMs + AFFILIATE_HOLD_DAYS * 86400000;
      c.availableAt = new Date(Number.isFinite(availableMs)
        ? Math.min(Math.max(availableMs, minAvailableMs), baseMs + 365 * 86400000)
        : minAvailableMs).toISOString();
      delete c.cancelReason; delete c.cancelledFrom;
    }
  }
  audit(store, 'commission_revived_late_success', 'system', id);
  return true;
};

// Guard release admin lapis 10. Tombstone saja tidak cukup untuk data
// lama: baris saudara cancelled refund/admin/payment_failed bisa ada
// tanpa tombstone (tombstone ter-prune/format lama), dan melepas baris
// pending/flagged duplikatnya membuat komisi pembayaran yang sudah
// dibatalkan bisa dicairkan. Pengecualian hanya duplicate_commission:
// baris itu memang dibatalkan karena baris lain order yang sama dipilih.
// Release juga tidak boleh menghidupkan baris tanpa order, afiliator
// hilang/ditangguhkan, komisi ke diri sendiri, atau nominal rusak/
// melebihi 30% pembayaran (baris legacy/korup bisa menggelembungkan
// saldo atau membuat available NaN).
// canonicalMoneyEmail terdefinisi di atas (alias Gmail/+tag/fullwidth/IDNA).

export function adminCommissionReleaseBlock(store: Store, c: any): string | null {
  const orderId = normalizeOrderId(c?.merchantOrderId);
  if (!orderId) return 'missing_order';
  if (hasTombstone(store, orderId)) return 'tombstoned';
  const affiliateEmail = normalizeEmailBasic(c?.affiliateEmail);
  const affiliateMatches = Object.values(store.affiliates || {})
    .filter((a: any) => normalizeEmailBasic(a?.email) === affiliateEmail);
  if (!affiliateEmail || !affiliateMatches.length) return 'affiliate_missing';
  // Duplikat record afiliator email sama (status/kode beda) ambigu:
  // find() pertama bisa memilih record aktif padahal record sahnya
  // ditangguhkan, atau saldo masuk ke kode JargonPayment yang salah.
  if (affiliateMatches.length > 1) return 'affiliate_ambiguous';
  const affiliate: any = affiliateMatches[0];
  if (String(affiliate.status || '').trim().toLowerCase() !== 'active') return 'affiliate_not_active';
  const buyerEmail = normalizeEmailBasic(c?.buyerEmail);
  if (!isEmailShape(buyerEmail)
      || canonicalMoneyEmail(buyerEmail) === canonicalMoneyEmail(affiliateEmail)) return 'self_or_missing_buyer';
  // Komisi HANYA level 1 dan hanya paket berbayar: baris legacy level 2
  // atau trial yang ter-flagged tidak boleh dihidupkan admin.
  const level = c?.level == null ? 1 : parseMoneyAmount(c.level);
  const planId = String(c?.planId || '').trim().toLowerCase();
  if (level !== 1 || !planId || ['free_trial', 'trial', 'free'].includes(planId)) return 'invalid_plan_or_level';
  // Atribusi first-touch adalah sumber kebenaran penerima komisi. Bila
  // atribusi pembeli ada tetapi menunjuk afiliator lain, baris ini
  // (legacy/korup) tidak boleh dilepas ke afiliator yang salah.
  const attribution = Object.entries(store.attributions || {})
    .find(([buyer]) => canonicalMoneyEmail(buyer) === canonicalMoneyEmail(buyerEmail))?.[1] as any;
  if (attribution && canonicalMoneyEmail(attribution.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail))
    return 'attribution_mismatch';
  const amount = parseMoneyAmount(c?.amount);
  const commission = parseMoneyAmount(c?.commission);
  const effectiveRate = effectiveCommissionRate(c);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000
      || !Number.isFinite(commission) || commission <= 0
      || !Number.isFinite(effectiveRate) || effectiveRate > AFFILIATE_COMMISSION_RATE
      || commission > Math.floor(amount * effectiveRate)) return 'invalid_amount';
  const blockedSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && commissionStatus(row) === 'cancelled'
    && normalizeCancelReason(row?.cancelReason) !== 'duplicate_commission');
  if (blockedSibling) return 'cancelled_sibling';
  // Saudara yang sudah paid/approved/available/transferred (status
  // legacy di luar pending/flagged/cancelled) berarti order ini sudah
  // menghasilkan komisi hidup; melepas baris kedua = dobel bayar.
  const paidSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && !['pending', 'flagged', 'cancelled'].includes(commissionStatus(row)));
  if (paidSibling) return 'paid_sibling';
  return null;
}

export const maskEmail = (email: string) => {
  const [u, d] = String(email || '').split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
};
const hashSignal = (v: string) =>
  v ? crypto.createHash('sha256').update(`aff:${v}`).digest('hex').slice(0, 24) : '';
const pinHash = (pin: string, salt: string) =>
  crypto.scryptSync(pin, salt, 32).toString('hex');
// Perbandingan PIN selalu timing-safe (login, pencairan, ganti PIN).
const pinMatches = (pin: string, affiliate: any) => {
  // Salt/hash korup non-string dulu melempar di scrypt/Buffer -> 500,
  // bukan PIN salah. Fail-closed tanpa crash.
  if (typeof affiliate?.pinSalt !== 'string' || !affiliate.pinSalt
      || typeof affiliate?.pinHash !== 'string' || !affiliate.pinHash
      || !/^\d{6}$/.test(pin)) return false;
  const expected = pinHash(pin, affiliate.pinSalt);
  return expected.length === affiliate.pinHash.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(affiliate.pinHash));
};
const sessionSecret = () => {
  const secret = process.env.ADMIN_SESSION_SECRET || process.env.ENCRYPTION_KEY;
  if (secret) return secret;
  // Fail-closed: di production token sesi TIDAK boleh ditandatangani secret
  // bawaan yang diketahui publik (token bisa dipalsukan siapa pun).
  if (process.env.NODE_ENV === 'production')
    throw new Error('ADMIN_SESSION_SECRET/ENCRYPTION_KEY belum terpasang untuk sesi afiliator.');
  return 'portaluang-affiliate-dev-secret';
};
function signSession(email: string, hours = 12) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + hours * 3600 * 1000, scope: 'affiliate' })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifySession(token: string): string | null {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  let expected: string;
  try { expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url'); }
  catch { return null; } // secret belum terpasang di production: semua sesi ditolak
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (d.scope !== 'affiliate' || typeof d.exp !== 'number'
        || !Number.isFinite(d.exp) || d.exp < Date.now()) return null;
    const email = normalizeEmailBasic(d.email);
    return isEmailShape(email) ? email : null;
  } catch { return null; }
}
// Keputusan Sam 2026-12-22: ID afiliator Portal Uang = PU + 4 digit dibuat
// sistem (kode referral). Nomor JargonPayment J + digit bebas (1-20 digit) HANYA tujuan WD,
// terkunci sesudah admin approve bukti. Validasi pending tetap.
export const normalizeJargonPaymentId = (v: any) => normalizeText(v).toUpperCase();
export const isValidJargonPaymentId = (v: string) =>
  /^J\d{1,20}$/.test(v);
// Kanonis: PU0001..PU9999 (4 digit), sesudah itu PU10000, PU10001, ...
// (5-10 digit tanpa nol depan). Bentuk PU00001 ditolak agar tidak jadi
// ID kedua untuk afiliator pertama. Selaras form Register PU+4-10 digit.
export const isValidPuCode = (v: string) =>
  /^PU(?:\d{4}|[1-9]\d{4,9})$/.test(v) && Number(v.slice(2)) >= 1;
// Kode tersimpan korup berkapital kecil/spasi/zero-width/hyphen
// ("pu-0001") tetap kode yang sama: tanpa normalisasi, PU0001 bisa
// diterbitkan dua kali dan lookup referral/admin tidak menemukannya.
export const canonicalPuCode = (v: any) => normalizeAffiliateCode(v).replace(/[\s-]+/g, '');
const affiliateStatusNorm = (a: any) => String(a?.status || '').trim().toLowerCase();
const verificationStatusNorm = (a: any) =>
  String(a?.verificationStatus || '').trim().toLowerCase()
  || (affiliateStatusNorm(a) === 'active' ? 'approved' : affiliateStatusNorm(a));
// Boolean tersimpan korup: "false"/0 tidak boleh truthy. Terkunci hanya
// true persis (boolean/string "true"/angka 1) + approval manual + bukti.
const strictTrue = (v: any) => v === true || v === 1
  || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
const payoutLockedStrict = (a: any) => strictTrue(a?.payoutLocked)
  && verificationStatusNorm(a) === 'approved' && Boolean(a?.proofHash);
// Kunci/field email korup berkapital/spasi: afiliator yang sama tidak
// boleh dianggap belum gabung (duplikat PU baru) atau tidak ditemukan di
// /me/WD/admin. Duplikat email kanonis fail-closed (null + count > 1).
const findAffiliateByEmail = (store: Store, email: string) => {
  const wanted = normalizeEmailBasic(email);
  const matches = Object.entries(store.affiliates || {})
    .filter(([key, a]: any) => normalizeEmailBasic(key) === wanted
      || normalizeEmailBasic(a?.email) === wanted);
  return { affiliate: matches.length === 1 ? matches[0][1] as any : null, count: matches.length };
};
const codeTaken = (store: Store, code: string, exceptEmail = '') =>
  Object.values(store.affiliates).some((a: any) =>
    normalizeEmailBasic(a.email) !== normalizeEmailBasic(exceptEmail) && canonicalPuCode(a.code) === canonicalPuCode(code)); // kode PU tidak pernah dipakai ulang, PU0001 afiliator pertama
const payoutTaken = (store: Store, id: string, exceptEmail = '') =>
  Object.values(store.affiliates).some((a: any) =>
    normalizeEmailBasic(a.email) !== normalizeEmailBasic(exceptEmail) && affiliateStatusNorm(a) !== 'rejected'
    && normalizeJargonPaymentId(a.jargonPaymentId || '') === normalizeJargonPaymentId(id));
const nextPuCode = (store: Store) => {
  const taken = new Set(Object.values(store.affiliates).map((a: any) => canonicalPuCode(a.code)));
  for (let n = 1; n <= 9999999999; n++) {
    const code = 'PU' + String(n).padStart(4, '0');
    if (!taken.has(code)) return code;
  }
  throw httpError(503, { success: false, error: 'Kuota ID afiliator PU penuh. Hubungi admin.' });
};
// Validasi tanpa akses DB JargonPayment (Rp0): bukti screenshot profil
// JargonPayment (nomor J + email sama terlihat), dicek admin manual.
// Gambar dibatasi, hash anti-bukti-sama dipakai dua akun.
export const parseProofImage = (v: any): { image: string; hash: string } | null => {
  const image = String(v || '');
  // Base64 sah saja belum cukup: teks acak berlabel data:image/png lolos
  // regex lama dan masuk antrean approval manual sebagai "bukti" rusak.
  // Wajib awalan magic gambar asli sesuai mime (PNG iVBORw0KGgo, JPEG
  // /9j/, WebP UklGR), padding hanya di akhir, panjang %4 != 1. Upload
  // FileReader/canvas asli selalu memenuhi ini.
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!m || m[2].length % 4 === 1) return null;
  const magicOk = m[1] === 'png' ? m[2].startsWith('iVBORw0KGgo')
    : m[1] === 'jpeg' ? m[2].startsWith('/9j/') : m[2].startsWith('UklGR');
  if (!magicOk) return null;
  if (image.length > 900000) return null; // ~675KB biner, hemat Supabase
  return { image, hash: crypto.createHash('sha256').update(image).digest('hex') };
};
const proofTaken = (store: Store, hash: string, exceptEmail = '') =>
  Object.values(store.affiliates).some((a: any) =>
    normalizeEmailBasic(a.email) !== normalizeEmailBasic(exceptEmail) && affiliateStatusNorm(a) !== 'rejected' && a.proofHash === hash);
// Masa tahan 14 hari wajib dijaga di SEMUA jalur baca saldo, bukan hanya
// release admin (lapis 11): baris pending legacy dengan availableAt epoch/
// dimundurkan, atau status tersimpan 'available', dulu langsung terhitung
// tersedia dan bisa dicairkan sebelum masa tahan. Tanggal tersedia efektif
// = maksimum(availableAt, createdAt+14 hari). createdAt rusak/epoch/masa
// depan jauh tidak dipercaya: baris tetap pending (fail-closed) sampai
// admin me-release-nya, yang menormalkan createdAt/availableAt. availableAt
// korup jauh di masa depan dibatasi createdAt+365 hari agar komisi sah
// tidak terkunci selamanya.
const COMMISSION_EPOCH_FLOOR_MS = Date.UTC(2020, 0, 1);
export const commissionCreatedMs = (c: any): number | null => {
  const ms = parseDateMs(c?.createdAt);
  return Number.isFinite(ms) && ms >= COMMISSION_EPOCH_FLOOR_MS && ms <= Date.now() + 5 * 60000 ? ms : null;
};
export const commissionEffectiveAvailableMs = (c: any): number | null => {
  const createdMs = commissionCreatedMs(c);
  if (createdMs == null) return null;
  const minMs = createdMs + AFFILIATE_HOLD_DAYS * 86400000;
  const availableMs = parseDateMs(c?.availableAt);
  const effective = Number.isFinite(availableMs) ? Math.max(minMs, availableMs) : minMs;
  return Math.min(effective, createdMs + 365 * 86400000);
};
export const commissionState = (c: any) => {
  const status = commissionStatus(c);
  if (status !== 'pending' && status !== 'available') return status;
  const effectiveMs = commissionEffectiveAvailableMs(c);
  return effectiveMs != null && effectiveMs <= Date.now() ? 'available' : 'pending';
};

// Status transfer pencairan: pending (menunggu keputusan admin) ->
// approved + awaiting_transfer (disetujui, admin belum mentransfer saldo
// JargonPayment) -> transferred (sudah ditransfer manual) / transfer_failed
// (gagal, admin bisa tandai ulang setelah mencoba lagi). Data lama yang
// approved tanpa transferStatus dianggap sudah ditransfer (perilaku lama).
export const payoutStatus = (p: any) => String(p?.status || '').trim().toLowerCase();
export const payoutTransferStatus = (p: any) =>
  payoutStatus(p) === 'approved'
    ? (String(p?.transferStatus || '').trim().toLowerCase() || 'transferred')
    : payoutStatus(p);

// Privasi admin: respons admin hanya field yang perlu untuk approval/transfer.
// idempotencyKey dan field internal lain tidak pernah ikut terkirim.
const publicPayout = (p: any) => ({
  id: p.id, payoutId: p.payoutId, affiliateEmail: maskEmail(p.affiliateEmail),
  amount: p.amount, status: p.status, transferStatus: payoutTransferStatus(p),
  createdAt: p.createdAt, decidedAt: p.decidedAt, note: p.note || '',
  transferReference: p.transferReference || '', transferNote: p.transferNote || '',
  transferUpdatedAt: p.transferUpdatedAt, transferredAt: p.transferredAt,
});
const publicCommission = (c: any) => {
  const effectiveMs = commissionEffectiveAvailableMs(c);
  return {
    id: c.id, merchantOrderId: c.merchantOrderId,
    affiliateEmail: maskEmail(c.affiliateEmail), buyerEmail: maskEmail(c.buyerEmail),
    planId: c.planId, amount: c.amount, rate: c.rate, commission: c.commission,
    status: commissionState(c), level: 1,
    // Boolean("false")=true: baris korup tampil perpanjangan palsu.
    // Perpanjangan hanya boolean true persis / recurringCount > 1.
    recurringCount: Number.isFinite(parseMoneyAmount(c.recurringCount)) && parseMoneyAmount(c.recurringCount) >= 1
      ? Math.min(100000, Math.floor(parseMoneyAmount(c.recurringCount))) : 1,
    isRenewal: c.isRenewal === true
      || (Number.isFinite(parseMoneyAmount(c.recurringCount)) && parseMoneyAmount(c.recurringCount) > 1),
    createdAt: c.createdAt,
    // Tanggal tampil = tanggal efektif masa tahan, bukan availableAt
    // legacy epoch/dimundurkan yang menyesatkan admin/afiliator.
    availableAt: effectiveMs != null ? new Date(effectiveMs).toISOString() : c.availableAt,
  };
};

// Baris komisi yang boleh masuk saldo: sama ketatnya dengan guard release
// admin. Baris pending legacy tidak pernah melewati release, jadi tanpa
// cek ini komisi level 2/trial/self/nominal menggelembung/NaN/atribusi
// beda/tombstone tetap terhitung tersedia dan bisa dicairkan. Nominal
// NaN dulu juga meracuni available jadi NaN sehingga cek
// `amount > available` selalu false (pencairan lolos tanpa saldo).
const balanceCommissionValue = (store: Store, c: any, email: string): number | null => {
  const orderId = normalizeOrderId(c?.merchantOrderId);
  if (!orderId || hasTombstone(store, orderId)) return null;
  const affiliateEmail = normalizeEmailBasic(c?.affiliateEmail);
  if (!affiliateEmail || affiliateEmail !== normalizeEmailBasic(email)) return null;
  const buyerEmail = normalizeEmailBasic(c?.buyerEmail);
  if (!isEmailShape(buyerEmail)
      || canonicalMoneyEmail(buyerEmail) === canonicalMoneyEmail(affiliateEmail)) return null;
  const level = c?.level == null ? 1 : parseMoneyAmount(c.level);
  const planId = normalizePlanId(c?.planId);
  if (level !== 1 || !planId || ['free_trial', 'trial', 'free'].includes(planId)) return null;
  const attribution = Object.entries(store.attributions || {})
    .find(([buyer]) => canonicalMoneyEmail(buyer) === canonicalMoneyEmail(buyerEmail))?.[1] as any;
  if (attribution && canonicalMoneyEmail(attribution.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail)) return null;
  const amount = parseMoneyAmount(c?.amount);
  const commission = parseMoneyAmount(c?.commission);
  const effectiveRate = effectiveCommissionRate(c);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000
      || !Number.isFinite(commission) || commission <= 0
      || !Number.isFinite(effectiveRate) || effectiveRate > AFFILIATE_COMMISSION_RATE
      || commission > Math.floor(amount * effectiveRate)) return null;
  const blockedSibling = (store.commissions || []).some((row: any) =>
    row !== c && sameOrderId(row?.merchantOrderId, orderId)
    && ((commissionStatus(row) === 'cancelled'
      && normalizeCancelReason(row?.cancelReason) !== 'duplicate_commission')
      || commissionStatus(row) === 'flagged'
      // Duplikat pending/available order sama milik afiliator LAIN
      // (mis. dua baris cancelled revival ke afiliator berbeda):
      // keduanya dulu terhitung tersedia = dobel bayar satu order.
      // Fail-closed dua-duanya sampai admin membatalkan yang salah.
      || (['pending', 'available'].includes(commissionStatus(row))
        && canonicalMoneyEmail(row?.affiliateEmail) !== canonicalMoneyEmail(affiliateEmail))
      || !['pending', 'flagged', 'cancelled', 'available'].includes(commissionStatus(row))));
  if (blockedSibling) return null;
  return Math.floor(commission);
};

export function affiliateBalances(store: Store, email: string) {
  let pending = 0, available = 0, paid = 0, awaitingTransfer = 0;
  // Satu order hanya boleh menyumbang satu komisi ke saldo: duplikat
  // pending legacy order yang sama dulu terhitung semua (dobel bayar
  // tanpa release admin). Ambil nominal terkecil dan status paling
  // konservatif (tersedia hanya bila semua duplikat sudah lewat tahan).
  const byOrder = new Map<string, { value: number | null; available: boolean }>();
  for (const c of store.commissions || []) {
    const s = commissionState(c);
    if (s !== 'pending' && s !== 'available') continue;
    if (normalizeEmailBasic(c?.affiliateEmail) !== normalizeEmailBasic(email)) continue;
    const orderId = normalizeOrderId(c.merchantOrderId);
    if (!orderId) continue;
    // Masa tahan order ditentukan SEMUA baris pending/available order
    // itu, termasuk duplikat yang nominalnya tidak sah: dulu duplikat
    // invalid dilewati, jadi baris sah langsung available walau
    // duplikatnya masih dalam masa tahan pembayaran yang sama.
    const existing = byOrder.get(orderId) || { value: null, available: true };
    existing.available = existing.available && s === 'available';
    const value = balanceCommissionValue(store, c, email);
    if (value != null) existing.value = existing.value == null ? value : Math.min(existing.value, value);
    byOrder.set(orderId, existing);
  }
  for (const entry of byOrder.values()) {
    if (entry.value == null) continue;
    if (entry.available) available += entry.value;
    else pending += entry.value;
  }
  const ownerEmail = normalizeEmailBasic(email);
  // Pencairan duplikat legacy (id sama atau idempotencyKey sama) hanya
  // mengurangi saldo sekali, nominal terbesar yang konservatif: dulu
  // retry yang tersimpan dobel mengunci saldo dua kali / defisit palsu.
  const payoutByKey = new Map<string, { value: number; status: string; transfer: string }>();
  let payoutSeq = 0;
  for (const p of store.payouts || []) {
    if (normalizeEmailBasic(p?.affiliateEmail) !== ownerEmail) continue;
    const amount = parseMoneyAmount(p?.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const value = Math.floor(amount);
    const status = payoutStatus(p);
    const transfer = payoutTransferStatus(p);
    const idem = String(p?.idempotencyKey || '').trim();
    const pid = String(p?.id || '').trim();
    const key = idem ? `idem:${idem}` : pid ? `id:${pid}` : `row:${payoutSeq++}`;
    const existing = payoutByKey.get(key);
    if (!existing) payoutByKey.set(key, { value, status, transfer });
    else {
      existing.value = Math.max(existing.value, value);
      // Status paling mengikat menang: approved > pending > lainnya.
      const rank = (x: string) => x === 'approved' ? 2 : x === 'pending' ? 1 : 0;
      if (rank(status) > rank(existing.status)) { existing.status = status; existing.transfer = transfer; }
      else if (status === 'approved' && transfer === 'transferred') existing.transfer = transfer;
    }
  }
  for (const entry of payoutByKey.values()) {
    if (entry.status === 'pending' || entry.status === 'approved') available -= entry.value;
    if (entry.status === 'approved' && entry.transfer === 'transferred') paid += entry.value;
    if (entry.status === 'approved' && entry.transfer !== 'transferred') awaitingTransfer += entry.value;
  }
  // Defisit = komisi dibatalkan (refund) setelah dipakai pencairan: tercatat
  // sebagai utang saldo, pencairan baru ditahan sampai tertutup komisi baru.
  return { pending, available: Math.max(0, available), deficit: Math.max(0, -available), paid, awaitingTransfer };
}

// Simulasi AMAN afiliasi level 1 + pencairan ID terkunci.
// Murni hitungan: tidak menulis DB, tidak membuat payout, tidak butuh PIN,
// tidak ada uang bergerak. Komisi hanya dari downline LANGSUNG (level 1);
// downline dari downline (level 2 dst) selalu 0 untuk afiliator ini.
export const AFFILIATE_PLAN_PRICES: Record<string, number> = {
  monthly: 49000, semi_annual: 199000, annual: 349000,
};
export function simulateAffiliateLevel1(input: {
  downlineLevel1?: any; planId?: any; periods?: any;
  payoutAmount?: any; availableBalance?: any; deficit?: any; affiliateStatus?: any; planPrice?: any; payoutLocked?: any;
}) {
  const clampInt = (v: any, min: number, max: number, dflt: number) => {
    // Input simulasi format Indonesia: Number("1.000") = 1 downline.
    const n = Math.floor(parseMoneyAmount(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
  };
  const downlineLevel1 = clampInt(input.downlineLevel1, 0, 100000, 0);
  const periods = clampInt(input.periods, 1, 120, 1);
  const planId = PAID_PLANS.has(String(input.planId)) ? String(input.planId) : '';
  const planValid = Boolean(planId);
  const suppliedPrice = Math.floor(parseMoneyAmount(input.planPrice));
  const planPrice = !planValid ? 0 : (Number.isFinite(suppliedPrice) && suppliedPrice > 0 ? Math.min(suppliedPrice, 1000000000) : AFFILIATE_PLAN_PRICES[planId]);
  const commissionPerPayment = Math.floor(planPrice * AFFILIATE_COMMISSION_RATE);
  const commissionPerPeriod = commissionPerPayment * downlineLevel1;
  const totalCommission = commissionPerPeriod * periods;
  const availableBalance = Math.max(0, Math.floor(parseMoneyAmount(input.availableBalance) || 0));
  const deficit = Math.max(0, Math.floor(parseMoneyAmount(input.deficit) || 0));
  const simulatedAvailable = Math.max(0, availableBalance + totalCommission - deficit);
  const rawPayout = parseMoneyAmount(input.payoutAmount);
  const payoutAmount = Number.isFinite(rawPayout) ? Math.min(1000000000000, Math.max(0, Math.floor(rawPayout))) : 0;
  const payoutChecks = {
    meetsMinimum: payoutAmount >= AFFILIATE_MIN_PAYOUT,
    withinSimulatedAvailable: payoutAmount <= simulatedAvailable,
    deficitCovered: totalCommission + availableBalance >= deficit,
    affiliateActive: !input.affiliateStatus || input.affiliateStatus === 'active',
    payoutLocked: input.payoutLocked === undefined ? true : Boolean(input.payoutLocked),
  };
  return {
    simulation: true, level: 1, rate: AFFILIATE_COMMISSION_RATE,
    downlineLevel1, downlineLevel2Commission: 0,
    planId, planValid, planPrice, periods,
    commissionPerPayment, commissionPerPeriod, totalCommission,
    holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
    availableBalance, deficit, simulatedAvailable, payoutAmount,
    payoutEligible: planValid && payoutChecks.meetsMinimum && payoutChecks.withinSimulatedAvailable && payoutChecks.deficitCovered && payoutChecks.affiliateActive && payoutChecks.payoutLocked,
    payoutChecks,
    remainingAfterPayout: Math.max(0, simulatedAvailable - payoutAmount),
  };
}

// Dipanggil HANYA dari callback pembayaran sukses terverifikasi.
// Outbox: transaksi masuk antrean commissionOutbox dulu (idempoten per
// merchantOrderId), lalu diproses atomik (CAS). Bila pemrosesan gagal,
// antrean tetap tersimpan dan dicoba lagi berkala oleh
// processAffiliateCommissionOutbox, jadi komisi tidak hilang diam-diam
// hanya karena error sesaat. Komisi dobel tetap mustahil: cek
// merchantOrderId di dalam mutasi yang sama dengan pembuatan komisi.
// Snapshot outbox WAJIB membawa createdAt invoice, bukan hanya paidAt:
// validPaidMs memakai createdAt sebagai lantai anti-backdating paidAt.
// Snapshot lama membuangnya, jadi retry outbox (afiliator sempat
// suspended) menerima paidAt yang mendahului invoice dibuat dan komisi
// langsung available melewati masa tahan 14 hari.
// Bersihkan antrean outbox sebelum scan retry: entri korup tanpa orderId/
// tx dulu tidak pernah terhapus (sameOrderId kosong selalu false) dan
// menempati jatah slice(0,50) selamanya; duplikat order sama diproses
// berulang. Simpan satu entri terbaik per order (attempts terkecil,
// queuedAt sah tertua), normalkan merchantOrderId. Mengembalikan true
// bila ada perubahan yang wajib disimpan.
// Entri legacy bisa hanya membawa orderId di dalam tx (merchantOrderId
// entri kosong/beda): pencarian/filter yang hanya membaca ID entri dulu
// tidak pernah membersihkannya — cancel refund tidak membuang antreannya,
// retry memproses order tx yang beda dari ID antrean (tombstone order
// antrean terlewati) lalu entri racun itu berputar selamanya menempati
// jatah scan. Semua jalur outbox wajib cocok lewat helper ini.
export const outboxEntryMatches = (entry: any, orderId: string): boolean =>
  sameOrderId(entry?.merchantOrderId, orderId) || sameOrderId(entry?.tx?.merchantOrderId, orderId);
const outboxAttempts = (e: any): number => {
  const n = Math.floor(Number(e?.attempts));
  // Cap: attempts korup raksasa (1e9) dulu mengunci entri di urutan
  // scan paling belakang selamanya; 1000 cukup untuk rotasi anti-starvasi.
  return Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : 0;
};
// queuedAt sah = kapan komisi pertama diketahui sistem: >=2020 dan
// tidak masa depan jauh. Epoch/korup/masa depan tidak boleh meracuni
// lantai masa tahan duplikat yang queuedAt-nya sah.
const validQueuedMs = (q: any): number | null => {
  const ms = parseDateMs(q);
  return Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.now() + 5 * 60000 ? ms : null;
};
const oldestValidQueuedAt = (entries: any[]): any => {
  const valid = entries
    .map((e) => ({ q: e?.queuedAt, ms: validQueuedMs(e?.queuedAt) }))
    .filter((x) => x.ms != null)
    .sort((x, y) => Number(x.ms) - Number(y.ms));
  return valid[0]?.q;
};
// Gabung duplikat outbox per order secara field-wise. Lapis 16 memilih
// field sah pertama dari urutan array: snapshot Basi yang sah-bentuk
// (nominal/buyer/kode lama) mengalahkan snapshot koreksi yang lebih
// baru, status SUCCESS lama menghidupkan lagi pembayaran yang snapshot
// terbarunya FAILED, nominal 0/plan trial terbaru kalah dari snapshot
// berbayar lama, dan flag kompensasi hilang karena tx hasil merge
// dibangun ulang tanpa env/isCompensation. Sekarang entri dengan
// queuedAt sah TERBARU jadi sumber utama field yang terbaca (termasuk
// FAILED/trial/nominal 0 yang fail-closed di process), field rusak/
// kosong jatuh ke duplikat lain, tanggal pembayaran memakai yang
// terbaru SAH (masa depan korup tidak membuang tanggal sah), queuedAt
// tertua sah (lantai masa tahan), attempts terbesar ternormalisasi
// (duplikat segar tidak mereset rotasi anti-starvasi), dan flag
// kompensasi dari duplikat mana pun dipertahankan.
const mergeOutboxEntries = (a: any, b: any, orderId: string): any => {
  const entries = [a, b].sort((x, y) =>
    (validQueuedMs(y?.queuedAt) ?? -Infinity) - (validQueuedMs(x?.queuedAt) ?? -Infinity));
  const txs = entries.map((e) => e?.tx || {});
  const pick = (ok: (v: any) => boolean, get: (tx: any) => any) => {
    for (const tx of txs) { const v = get(tx); if (ok(v)) return v; }
    return get(txs[0]);
  };
  const latestValidDate = (get: (tx: any) => any) => {
    let best: any; let bestMs = -Infinity;
    for (const tx of txs) {
      const ms = parseDateMs(get(tx));
      if (Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.now() + 5 * 60000 && ms > bestMs) {
        bestMs = ms; best = get(tx);
      }
    }
    return best;
  };
  const compensation = txs.some((tx) => tx?.env === 'compensation' || tx?.isCompensation);
  return {
    merchantOrderId: orderId,
    tx: {
      merchantOrderId: orderId,
      email: pick(isEmailShape, (tx) => resolveBuyerEmail(tx)),
      planId: pick((v) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(normalizePlanId(v)), (tx) => normalizePlanId(tx.planId)),
      paidAt: latestValidDate((tx) => tx.paidAt),
      createdAt: latestValidDate((tx) => tx.createdAt),
      amount: pick((v) => Number.isFinite(parseMoneyAmount(v)), (tx) => parseMoneyAmount(tx.amount)),
      affiliateCode: pick((v) => Boolean(normalizeAffiliateCode(v)), (tx) => normalizeAffiliateCode(tx.affiliateCode)),
      status: pick((v) => Boolean(normalizeTxStatus(v)), (tx) => normalizeTxStatus(tx.status)),
      ...(compensation ? { env: 'compensation', isCompensation: true } : {}),
    },
    attempts: Math.max(outboxAttempts(a), outboxAttempts(b)),
    queuedAt: oldestValidQueuedAt([a, b]),
  };
};
export const dedupeCommissionOutbox = (store: Store): boolean => {
  const before = store.commissionOutbox || [];
  const byOrder = new Map<string, any>();
  let changed = false;
  for (const entry of before) {
    const orderId = normalizeOrderId(entry?.merchantOrderId || entry?.tx?.merchantOrderId);
    if (!orderId || !entry?.tx || typeof entry.tx !== 'object' || Array.isArray(entry.tx)) { changed = true; continue; }
    // ID antrean otoritatif: tx.merchantOrderId yang beda dulu membuat
    // komisi tercipta untuk order lain (melewati tombstone order antrean)
    // dan entri tidak pernah terfilter bersih. Samakan ke orderId.
    const normalized = (entry.merchantOrderId === orderId
        && entry.tx.merchantOrderId === orderId
        && entry.attempts === outboxAttempts(entry))
      ? entry
      : { ...entry, merchantOrderId: orderId, attempts: outboxAttempts(entry), tx: { ...entry.tx, merchantOrderId: orderId } };
    if (normalized !== entry) changed = true;
    const existing = byOrder.get(orderId);
    if (!existing) { byOrder.set(orderId, normalized); continue; }
    changed = true;
    byOrder.set(orderId, mergeOutboxEntries(existing, normalized, orderId));
  }
  const deduped = [...byOrder.values()];
  if (deduped.length !== before.length) changed = true;
  store.commissionOutbox = deduped;
  return changed;
};
const commissionTxSnapshot = (tx: any, buyer: string, code?: string) => ({
  merchantOrderId: normalizeOrderId(tx.merchantOrderId), email: normalizeEmailBasic(buyer),
  planId: normalizePlanId(tx.planId),
  paidAt: tx.paidAt || undefined, createdAt: tx.createdAt || undefined,
  amount: Math.round(parseMoneyAmount(tx.amount)),
  affiliateCode: normalizeAffiliateCode(code || tx.affiliateCode) || undefined,
  status: normalizeTxStatus(tx.status) || undefined,
  // Flag kompensasi wajib ikut snapshot: tanpa ini retry outbox
  // memperlakukan transaksi kompensasi sebagai pembayaran sah.
  ...(tx.env === 'compensation' || tx.isCompensation ? { env: 'compensation', isCompensation: true } : {}),
});
async function processCommissionTx(pool: any, tx: any, queuedAt?: any): Promise<boolean> {
  const buyer = resolveBuyerEmail(tx);
  await mutateStore(pool, (store) => {
    const orderId = normalizeOrderId(tx.merchantOrderId);
    // Semua duplikat antrean order ini dihitung, bukan hanya yang
    // pertama: attempts terbesar + queuedAt sah tertua. Jalur record
    // langsung tidak melewati dedupe berkala, jadi agregat di sini
    // yang menjaga lantai masa tahan + rotasi anti-starvasi.
    const prevEntries = (store.commissionOutbox || []).filter((o: any) => outboxEntryMatches(o, orderId));
    const prevAttempts = prevEntries.reduce((m: number, o: any) => Math.max(m, outboxAttempts(o)), 0);
    const prevQueuedAt = oldestValidQueuedAt(prevEntries);
    // Lantai masa tahan berlaku juga di jalur record langsung: record
    // memasukkan entri outbox (queuedAt=sekarang) lalu memproses tx
    // tanpa argumen queuedAt, dulu lantai v15 terlewati dan callback/
    // polling yang baru menemukan pembayaran lama (paidAt+createdAt
    // backdated konsisten) langsung available. Entri antrean yang
    // sudah ada memberi queuedAt pertamanya; tanpa entri, lantai dari
    // argumen pemanggil (retry outbox).
    const effectiveQueuedAt = queuedAt !== undefined ? queuedAt : prevQueuedAt;
    // Entri antrean lama tanpa queuedAt / queuedAt korup (epoch/masa
    // depan/hilang): prevQueuedAt undefined dan pemanggil retry
    // meneruskan queuedAt undefined, dulu lantai masa tahan hilang
    // total dan snapshot backdated langsung available. Keberadaan
    // entri antrean tanpa queuedAt sah = baru diketahui sekarang.
    const holdFloorMs = effectiveQueuedAt === undefined
      ? (prevEntries.length ? Date.now() : undefined)
      : outboxHoldFloorMs(effectiveQueuedAt);
    store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => !outboxEntryMatches(o, orderId));
    // SUCCESS telat yang masuk lewat retry outbox (bukan record baru):
    // hidupkan komisi cancelled payment_failed + cabut tombstone di
    // mutasi yang sama. Tombstone refund/chargeback/admin tetap mengunci
    // (helper memeriksa alasan, bukan sekadar keberadaan tombstone).
    reviveLateSuccessCommission(store, tx, holdFloorMs);
    if (hasTombstone(store, orderId))
      return { save: true, value: null }; // pembayaran dibatalkan/gagal: komisi tidak boleh hidup lagi dari retry
    if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, orderId)))
      return { save: true, value: null }; // idempotent, antrean dibersihkan (revival di atas ikut tersimpan: save:true)
    // Entri outbox korup/legacy tidak boleh menciptakan komisi: status
    // tersimpan bukan SUCCESS (FAILED/EXPIRED/PENDING), paket trial/slug
    // tidak sah, atau nominal NaN/negatif/raksasa dulu tetap dibuatkan
    // baris komisi (saldo memang menolaknya, tetapi baris junk itu bisa
    // di-release admin / mengotori audit). Status kosong legacy tetap
    // diterima: antrean historis hanya dibuat dari callback sukses.
    const txStatus = normalizeTxStatus(tx.status);
    const txPlanId = normalizePlanId(tx.planId);
    const txAmount = parseMoneyAmount(tx.amount);
    if (tx.env === 'compensation' || tx.isCompensation
        || (txStatus && !['SUCCESS', 'PAID'].includes(txStatus))
        || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(txPlanId)
        || ['free_trial', 'trial', 'free'].includes(txPlanId)
        || !isEmailShape(buyer)
        || !Number.isFinite(txAmount) || txAmount <= 0 || txAmount > 1000000000
        || Math.floor(txAmount * AFFILIATE_COMMISSION_RATE) <= 0) {
      audit(store, 'commission_rejected_invalid_outbox_tx', buyer, orderId);
      return { save: true, value: null };
    }
    // Atribusi first-touch tersimpan atas ejaan persis saat klik; buyer
    // yang membayar dengan alias Gmail/+tag inbox sama dulu tidak
    // menemukan atribusinya (kode hilang / flag IP-device terlewat).
    const attr = store.attributions[buyer]
      || Object.entries(store.attributions || {})
        .find(([email]) => canonicalMoneyEmail(email) === canonicalMoneyEmail(buyer))?.[1];
    const code = normalizeAffiliateCode(attr?.code || tx.affiliateCode); // first-touch menang, perpanjangan tidak bisa dibajak kode lain
    // Kode/status legacy kapital-spasi ('j00002' / 'Active') dulu tidak
    // pernah cocok dan komisi mengantre selamanya. Duplikat record kode
    // sama ambigu: jangan tebak penerima uang, antrekan (fail-closed).
    const affiliateMatches = Object.values(store.affiliates)
      .filter((a: any) => normalizeAffiliateCode(a?.code) === code && code);
    const affiliate: any = affiliateMatches.length === 1 ? affiliateMatches[0] : undefined;
    if (!code) return { save: true, value: null }; // tanpa kode ajakan: permanen, antrean dibersihkan
    // Atribusi first-touch yang baru dicatat SESUDAH pembayaran lunas
    // tidak berhak komisi pembayaran itu (retry outbox afiliator
    // suspended bisa berhari-hari: jendela backdating). Kode yang
    // memang tersimpan di transaksi saat checkout tetap sah.
    const paidAtCheck = validPaidMs(tx);
    const attrFirstAt = parseDateMs(attr?.firstAt);
    // firstAt hilang/epoch/rusak pada atribusi yang kodenya TIDAK ada di
    // transaksi dulu lolos cek atribusi telat (fail-open): atribusi
    // racun tanpa tanggal bisa mengklaim pembayaran lama. Atribusi sah
    // selalu ditulis server dengan firstAt; tanpa tanggal sah dan
    // tanpa kode di transaksi checkout, tolak. Kode yang memang
    // tersimpan di transaksi tetap sah walau firstAt rusak.
    if (attr && normalizeAffiliateCode(attr.code) === code && normalizeAffiliateCode(tx.affiliateCode) !== code
        && (!Number.isFinite(attrFirstAt) || attrFirstAt < Date.UTC(2020, 0, 1)
          || attrFirstAt > Date.now() + 5 * 60000
          || attrFirstAt > paidAtCheck + 5 * 60000)) {
      audit(store, 'commission_rejected_late_attribution', buyer, tx.merchantOrderId);
      return { save: true, value: null };
    }
    if (!affiliate || String(affiliate.status || '').trim().toLowerCase() !== 'active'
        || !isEmailShape(affiliate.email)) {
      // Record afiliator tanpa email sah juga antre (bukan komisi ke
      // affiliateEmail kosong yang saldonya tidak pernah bisa dicairkan);
      // admin memperbaiki record-nya, retry berikutnya berhasil.
      // Afiliator ditangguhkan/belum terdaftar saat callback: jangan buang
      // komisi permanen, kembalikan ke outbox untuk retry berkala.
      store.commissionOutbox = store.commissionOutbox || [];
      if (!store.commissionOutbox.some((o: any) => outboxEntryMatches(o, orderId)))
        store.commissionOutbox.push({ merchantOrderId: orderId, tx: commissionTxSnapshot(tx, buyer, code), attempts: prevAttempts + 1, queuedAt: prevQueuedAt || new Date().toISOString() });
      return { save: true, value: null };
    }
    if (canonicalMoneyEmail(affiliate.email) === canonicalMoneyEmail(buyer)) {
      audit(store, 'commission_rejected_self', buyer, tx.merchantOrderId);
      return { save: true, value: null };
    }
    const flagged = Boolean(
      (attr?.ipHash && affiliate.ipHash && attr.ipHash === affiliate.ipHash) ||
      (attr?.deviceHash && affiliate.deviceHash && attr.deviceHash === affiliate.deviceHash),
    );
    const now = new Date();
    // Masa tahan dihitung dari tanggal pembayaran terverifikasi, bukan dari
    // waktu outbox berhasil diproses (retry tidak memperpanjang masa tahan).
    // paidAt epoch/sebelum 2020, masa depan jauh, atau jauh mendahului
    // invoice dibuat tidak dipercaya: dulu paidAt 2021 membuat komisi
    // baru langsung available melewati masa tahan 14 hari.
    const paidAt = new Date(Math.max(validPaidMs(tx), holdFloorMs ?? 0));
    const priorCount = store.commissions.filter((c) =>
      canonicalMoneyEmail(c.buyerEmail) === canonicalMoneyEmail(buyer)
      && canonicalMoneyEmail(c.affiliateEmail) === canonicalMoneyEmail(affiliate.email)
      && commissionStatus(c) !== 'cancelled').length;
    // Level 1 saja: komisi hanya ke afiliator yang langsung mengajak pembeli.
    store.commissions.push({
      level: 1,
      recurringCount: priorCount + 1,
      isRenewal: priorCount > 0,
      // 8 byte: ID 4 byte bertabrakan di puluhan ribu komisi dan
      // keputusan admin atas ID duplikat terpaksa ditahan 409.
      id: 'COM-' + crypto.randomBytes(8).toString('hex').toUpperCase(),
      merchantOrderId: orderId,
      affiliateEmail: normalizeEmailBasic(affiliate.email),
      buyerEmail: buyer,
      planId: txPlanId,
      amount: Math.round(txAmount),
      rate: AFFILIATE_COMMISSION_RATE,
      commission: Math.floor(txAmount * AFFILIATE_COMMISSION_RATE),
      status: flagged ? 'flagged' : 'pending',
      createdAt: paidAt.toISOString(),
      availableAt: new Date(paidAt.getTime() + AFFILIATE_HOLD_DAYS * 86400000).toISOString(),
    });
    audit(store, flagged ? 'commission_flagged' : 'commission_pending', affiliate.email, `${tx.merchantOrderId}:recurring-${priorCount + 1}`);
    return { save: true, value: null };
  });
  return true;
}

export async function processAffiliateCommissionOutbox(pool: any): Promise<number> {
  let done = 0;
  try {
    // Buang entri korup/duplikat dulu (hanya simpan bila berubah), lalu
    // urutkan attempts terkecil + queuedAt tertua: slice(0,50) urutan
    // array lama membuat 50 afiliator suspended di depan mengunci
    // antrean di belakangnya selamanya (starvasi), walau afiliatornya
    // aktif. Attempts naik tiap requeue, jadi giliran berputar.
    await mutateStore(pool, (st) => ({ save: dedupeCommissionOutbox(st), value: null })).catch(() => {});
    const store = await loadStore(pool);
    const queuedMs = (e: any) => { const q = parseDateMs(e?.queuedAt); return Number.isFinite(q) ? q : Number.MAX_SAFE_INTEGER; };
    const entries = [...(store.commissionOutbox || [])]
      .sort((a: any, b: any) => (outboxAttempts(a) - outboxAttempts(b)) || (queuedMs(a) - queuedMs(b)))
      .slice(0, 50);
    for (const entry of entries) {
      // queuedAt SELALU jadi lantai masa tahan, bukan hanya fallback
      // createdAt hilang: snapshot paidAt+createdAt yang sama-sama
      // backdated konsisten dulu lolos dan langsung available.
      // Komisi sah lama tidak dirugikan: queuedAt-nya memang setua
      // pembayarannya, masa tahan tetap dari pembayaran/queuedAt.
      try { await processCommissionTx(pool, { ...entry.tx, createdAt: entry.tx?.createdAt || entry.queuedAt }, entry.queuedAt); done++; }
      catch (e) {
        console.error('[affiliate] outbox retry failed', entry.merchantOrderId, e);
        await mutateStore(pool, (st) => {
          const o = (st.commissionOutbox || []).find((x: any) => outboxEntryMatches(x, normalizeOrderId(entry.merchantOrderId)));
          if (o) { o.attempts = outboxAttempts(o) + 1; o.lastErrorAt = new Date().toISOString(); }
          return { save: Boolean(o), value: null };
        }).catch(() => {});
      }
    }
  } catch (e) { console.error('[affiliate] outbox scan failed', e); }
  return done;
}

export async function recordAffiliateCommission(pool: any, tx: any) {
  try {
    if (!tx || tx.env === 'compensation' || tx.isCompensation) return;
    // Paket custom buatan admin yang dibayar terverifikasi juga berhak
    // komisi 30% level 1, sama seperti aktivasi langganannya; yang
    // ditolak hanya trial/slug tidak sah/nominal nol.
    const commissionPlanId = normalizePlanId(tx.planId);
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(commissionPlanId)
        || ['free_trial', 'trial', 'free'].includes(commissionPlanId) || !(parseMoneyAmount(tx.amount) > 0)) return;
    const buyer = resolveBuyerEmail(tx);
    if (!isEmailShape(buyer) || !normalizeOrderId(tx.merchantOrderId)) return;
    // 1) Masuk outbox dulu (idempoten): jejak persisten sebelum diproses.
    await mutateStore(pool, (store) => {
      // SUCCESS telat sesudah callback FAILED/EXPIRED: tombstone lama
      // tidak boleh membunuh komisi pembayaran yang terbukti lunas.
      // KRITIS: revival wajib save:true — versi sebelumnya return
      // save:false di cabang komisi-sudah-ada, sehingga pencabutan
      // tombstone + penghidupan komisi dibuang mutateStore dan
      // komisi tetap cancelled selamanya (kasus utama revival).
      // Helper hanya mencabut tombstone payment_failed; tombstone
      // refund/chargeback/admin tetap ada dan cabang di bawah menolak.
      // Lantai revival = queuedAt antrean yang sudah ada, atau sekarang
      // bila SUCCESS ini baru pertama diketahui sistem: revival di
      // mutasi record ini dulu tanpa lantai, jadi baris cancelled lama
      // langsung available walau pembayaran baru terbukti hari ini.
      const existingQueuedAt = oldestValidQueuedAt(
        (store.commissionOutbox || []).filter((o: any) => outboxEntryMatches(o, normalizeOrderId(tx.merchantOrderId))));
      const revived = reviveLateSuccessCommission(store, tx,
        existingQueuedAt !== undefined ? outboxHoldFloorMs(existingQueuedAt) : Date.now());
      if (hasTombstone(store, tx.merchantOrderId)) return { save: revived, value: null };
      store.commissionOutbox = store.commissionOutbox || [];
      if (store.commissions.some((c) => sameOrderId(c.merchantOrderId, tx.merchantOrderId))) return { save: revived, value: null };
      if (store.commissionOutbox.some((o: any) => outboxEntryMatches(o, normalizeOrderId(tx.merchantOrderId)))) return { save: revived, value: null };
      store.commissionOutbox.push({ merchantOrderId: normalizeOrderId(tx.merchantOrderId),
        tx: commissionTxSnapshot(tx, buyer), attempts: 0, queuedAt: new Date().toISOString() });
      return { save: true, value: null };
    });
    // 2) Proses sekarang; gagal = tetap di outbox untuk retry berkala.
    await processCommissionTx(pool, tx);
  } catch (e) { console.error('[affiliate] record commission failed, stays in outbox', e); }
}

// Refund/chargeback/gagal setelah sukses: komisi belum cair dibatalkan.
// Atomik agar tidak menimpa mutasi bersamaan (pencairan/keputusan admin).
export async function cancelAffiliateCommission(pool: any, merchantOrderId: string, reason: string) {
  try {
    const id = normalizeOrderId(merchantOrderId);
    if (!id) return;
    // Alasan kosong/asing fail-closed non-revivable, bukan ditebak
    // payment_failed; alias refund/chargeback dinormalkan.
    const cancelReason = normalizeCancelReason(reason);
    await mutateStore(pool, (store) => {
      let changed = false;
      for (const c of store.commissions) {
        if (!sameOrderId(c.merchantOrderId, id)) continue;
        if (['pending', 'flagged'].includes(commissionStatus(c))) {
          c.cancelledFrom = commissionStatus(c); // revival SUCCESS telat mengembalikan flagged, bukan lolos jadi pending
          c.status = 'cancelled'; c.cancelReason = cancelReason; changed = true;
        } else if (commissionStatus(c) === 'cancelled'
            && cancelReasonStrength(cancelReason) > cancelReasonStrength(normalizeCancelReason(c.cancelReason))) {
          // FAILED dulu, refund/chargeback menyusul sebelum SUCCESS telat:
          // upgrade alasan agar revival tidak menghidupkan komisi refund.
          // Alasan spesifik lama tidak pernah diturunkan; baris tanpa
          // alasan (unknown) di-upgrade ke alasan spesifik refund/
          // chargeback/admin agar audit jujur, tetap non-revivable.
          c.cancelReason = cancelReason; changed = true;
        }
      }
      // Komisi yang masih di outbox (belum sempat diproses) dulu tidak
      // ikut batal: retry berkala membuatnya sesudah pembayaran gagal.
      // Buang antreannya + pasang tombstone agar record/retry berikutnya
      // tidak menghidupkannya lagi.
      const beforeOutbox = (store.commissionOutbox || []).length;
      store.commissionOutbox = (store.commissionOutbox || []).filter((o: any) => !outboxEntryMatches(o, id));
      if (store.commissionOutbox.length !== beforeOutbox) changed = true;
      if (upsertTombstone(store, id, cancelReason)) changed = true;
      if (changed) audit(store, 'commission_cancelled', 'system', `${id}:${cancelReason}`);
      return { save: changed, value: null };
    });
  } catch (e) { console.error('[affiliate] cancel commission failed', e); }
}

export function registerAffiliateRoutes(app: express.Express, pool: any) {
  // Retry outbox komisi berkala (60 detik): komisi callback yang gagal
  // diproses tidak hilang, dicoba lagi sampai berhasil.
  const outboxTimer = setInterval(() => { processAffiliateCommissionOutbox(pool).catch(() => {}); }, 60000);
  if (typeof (outboxTimer as any).unref === 'function') (outboxTimer as any).unref();
  setTimeout(() => { processAffiliateCommissionOutbox(pool).catch(() => {}); }, 15000).unref?.();
  const strict = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak percobaan. Coba lagi nanti.' } });
  const payoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak permintaan pencairan.' } });

  const auth = (req: any, res: any, next: any) => {
    const email = verifySession(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (!email) return res.status(401).json({ success: false, error: 'Sesi afiliator tidak valid atau kedaluwarsa. Login lagi.' });
    req.affiliateEmail = email; next();
  };
  const memberExists = async (email: string) => {
    const r = await pool.query('SELECT id FROM app_state WHERE id = $1 OR id = $2', ['user_profile_' + email, email]);
    return r.rows.length > 0;
  };

  // Validasi kode referral untuk kolom opsional di form pendaftaran.
  app.get('/api/affiliate/validate', strict, async (req, res) => {
    try {
      const code = canonicalPuCode(req.query?.code || '');
      const email = normalizeEmailBasic(req.query?.email || '');
      if (!isValidPuCode(code))
        return res.json({ success: true, valid: false, error: 'Kode referral adalah ID afiliator Portal Uang, format PU diikuti angka, contoh PU0001.' });
      const store = await loadStore(pool);
      const matches = Object.values(store.affiliates).filter((a: any) => canonicalPuCode(a.code) === code && affiliateStatusNorm(a) === 'active');
      // Kode duplikat korup: fail-closed, jangan atribusikan ke yang pertama.
      if (matches.length !== 1) return res.json({ success: true, valid: false, error: 'Kode referral tidak ditemukan.' });
      const affiliate: any = matches[0];
      if (email && normalizeEmailBasic(affiliate.email) === email)
        return res.json({ success: true, valid: false, error: 'Tidak bisa memakai kode referral sendiri.' });
      res.json({ success: true, valid: true, code });
    } catch { res.status(500).json({ success: false, error: 'Gagal memeriksa kode referral.' }); }
  });

  // Atribusi referral first-touch: satu akun pembeli hanya satu afiliator,
  // tidak bisa diganti. Atomik (CAS): dua request bersamaan dengan kode
  // berbeda, yang pertama tersimpan menang dan yang lain menerima kode
  // pemenang sebagai alreadyAttributed, bukan menimpa atribusi.
  app.post('/api/affiliate/attribute', strict, async (req, res) => {
    try {
      const code = canonicalPuCode(req.body?.code || '');
      const buyer = normalizeEmailBasic(req.body?.email || '');
      if (!code || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(buyer))
        return res.status(400).json({ success: false, error: 'Kode referral atau email tidak valid.' });
      // Atribusi first-touch tidak bisa diracuni orang lain: hanya pembeli
      // sendiri (token member sah untuk email itu) yang boleh mengunci
      // atribusi emailnya. Tahu email orang saja tidak cukup.
      const buyerAccess = await checkUserAccess(pool, req, buyer);
      if (!buyerAccess.ok)
        return res.status(buyerAccess.status).json({ success: false, code: buyerAccess.code,
          error: 'Atribusi referral hanya bisa dicatat setelah kamu login sebagai member Portal Uang dengan email yang sama.' });
      const result = await mutateStore(pool, (store) => {
        // Kunci atribusi legacy ber-ejaan varian (kapital/fullwidth/titik
        // akar) tetap atribusi yang sama: jangan kunci afiliator kedua.
        const existingAttrKey = Object.keys(store.attributions)
          .find((k) => normalizeEmailBasic(k) === buyer);
        if (existingAttrKey)
          return { save: false, value: { alreadyAttributed: true, code: store.attributions[existingAttrKey].code } };
        const matches = Object.values(store.affiliates).filter((a: any) => canonicalPuCode(a.code) === code && affiliateStatusNorm(a) === 'active');
        if (matches.length > 1) throw httpError(409, { success: false, error: 'Kode referral duplikat ditemukan. Atribusi ditahan, hubungi admin.' });
        const affiliate: any = matches[0];
        if (!affiliate) throw httpError(404, { success: false, error: 'Kode referral tidak ditemukan.' });
        if (normalizeEmailBasic(affiliate.email) === normalizeEmailBasic(buyer)) throw httpError(400, { success: false, error: 'Tidak bisa memakai kode referral sendiri.' });
        store.attributions[buyer] = {
          code, affiliateEmail: affiliate.email, firstAt: new Date().toISOString(),
          ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
        };
        audit(store, 'attribution', buyer, code);
        return { save: true, value: { alreadyAttributed: false, code } };
      });
      res.json({ success: true, ...result });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mencatat referral.' });
    }
  });

  // Gerbang validasi email sebelum gabung afiliasi: hanya email yang terdaftar
  // di database Portal Uang yang boleh lanjut. Rate limit ketat anti enumerasi,
  // jawaban hanya ya/tidak untuk email yang ditanyakan, tanpa daftar email.
  const validateEmailLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => ipKeyGenerator(req.ip || ''), message: { success: false, error: 'Terlalu banyak percobaan validasi. Coba lagi nanti.' } });
  app.post('/api/affiliate/validate-email', validateEmailLimiter, async (req, res) => {
    try {
      const email = normalizeEmailBasic(req.body?.email || '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        return res.status(400).json({ success: false, registered: false, error: 'Format email tidak valid.' });
      const registered = await memberExists(email);
      res.json({ success: true, registered,
        message: registered
          ? 'Email terdaftar di Portal Uang. Gabung/masuk afiliasi wajib password akun member yang sama DAN PIN afiliator 6 digit.'
          : 'Email belum terdaftar di Portal Uang. Daftar Portal Uang dulu, baru bisa gabung afiliasi.' });
    } catch { res.status(500).json({ success: false, registered: false, error: 'Gagal memeriksa email. Coba lagi.' }); }
  });

  // Gabung/login afiliasi (ruling Sam 16:39 WIB): email+password akun
  // member Portal Uang yang SAMA DAN PIN afiliator 6 digit, KEDUANYA
  // wajib. Token member yang masih login BUKAN pengganti password, dan
  // PIN saja tanpa password member tidak cukup. Afiliator baru membuat
  // PIN saat gabung; afiliator lama aktif tanpa PIN diminta membuat PIN
  // sesudah password terbukti (PIN di request ini disimpan), lalu PIN
  // itu wajib pada masuk berikutnya. Server tetap memeriksa email
  // terdaftar di sini, gerbang validasi di UI bukan satu-satunya penjaga.
  // Gabung baru & pengikatan kode lama atomik (CAS): kode JargonPayment
  // tidak bisa terikat ke dua afiliator oleh request bersamaan, dan
  // submit dobel gabung dari member yang sama tetap login (idempoten).
  app.post('/api/affiliate/session', strict, async (req, res) => {
    try {
      const email = normalizeEmailBasic(req.body?.email || '');
      const password = String(req.body?.password || '');
      const pin = normalizePinDigits(req.body?.pin || '');
      const confirmPin = normalizePinDigits(req.body?.confirmPin || '');
      const jargonPaymentId = normalizeJargonPaymentId(req.body?.jargonPaymentId || req.body?.payoutId);
      const proof = parseProofImage(req.body?.proofImage);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        return res.status(400).json({ success: false, error: 'Email member Portal Uang wajib diisi dengan format yang benar.' });
      const fw = await checkLoginAttempt('affiliate_pin', req, email);
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      if (!(await memberExists(email)))
        return res.status(403).json({ success: false, error: 'Email belum terdaftar sebagai member Portal Uang. Daftar/login member dulu.' });
      const badPassword = async () => {
        const f = await recordLoginFailure('affiliate_pin', req, email, 'bad_member_password');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'Email atau password akun member Portal Uang salah. Pakai password yang sama dengan login member.' });
      };
      const badPin = async () => {
        const f = await recordLoginFailure('affiliate_pin', req, email, 'bad_pin');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'PIN afiliator salah.' });
      };
      // KEDUANYA wajib: password member terbukti dulu, lalu PIN.
      // Password kosong ditolak walau token member masih login.
      if (!password)
        return res.status(401).json({ success: false, code: 'user_auth_required', needMemberPassword: true, needPin: true,
          error: 'Isi password akun member Portal Uang yang sama dengan login member DAN PIN afiliator 6 digit. Keduanya wajib.' });
      if (!/^\d{6}$/.test(pin))
        return res.status(400).json({ success: false, code: 'pin_required', needPin: true,
          error: 'PIN afiliator 6 digit wajib diisi. Gabung/masuk afiliasi wajib password akun member DAN PIN afiliator.' });
      if (confirmPin && confirmPin !== pin)
        return res.status(400).json({ success: false, code: 'pin_confirm_mismatch', error: 'Konfirmasi PIN afiliator tidak sama dengan PIN. Ulangi PIN yang sama persis.' });
      const rec = await getUserAuth(pool, email);
      if (!rec) {
        // Email terdaftar (profil lama) tetapi belum punya password
        // member: jangan buat akun/password baru dari jalur afiliasi.
        return res.status(403).json({ success: false, code: 'member_password_not_set', needMemberLogin: true,
          error: 'Akun member dengan email ini belum punya password login. Atur password akun member Portal Uang dulu, lalu kembali ke halaman afiliasi.' });
      }
      if (!verifyPassword(password, rec.passwordHash)) return badPassword();
      const joinedVia = 'member_password_pin';
      const existingLookup = findAffiliateByEmail(await loadStore(pool), email);
      if (existingLookup.count > 1)
        return res.status(409).json({ success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin agar tidak mengenai akun yang salah.' });
      const existing = existingLookup.affiliate;
      // PIN afiliator yang sudah punya PIN wajib cocok; yang belum punya
      // PIN (baru/legacy) membuat PIN dari request ini sesudah password
      // terbukti di atas, disimpan sebelum token diterbitkan di bawah.
      // Password member terbukti menggantikan syarat token member v43
      // untuk klaim pertama/kirim ulang bukti (ruling Sam 16:39).
      if (existing?.pinHash && !pinMatches(pin, existing)) return badPin();
      let affiliate: any;
      if (!existing) {
        if (!isValidJargonPaymentId(jargonPaymentId))
          return res.status(400).json({ success: false, needJargonPaymentId: true,
            error: 'Isi nomor JargonPayment tujuan WD milikmu (awalan J diikuti angka, contoh J123). ID afiliatormu dibuat sistem format PUxxxx; nomor J hanya tujuan pencairan dan terkunci sesudah admin menyetujui bukti.' });
        if (!proof)
          return res.status(400).json({ success: false, needProof: true,
            error: 'Unggah bukti screenshot profil JargonPayment yang menampilkan nomor J dan email yang sama dengan email member Portal Uang (PNG/JPG/WebP maks ~675KB). Admin memeriksa manual karena Portal Uang tidak mengakses database JargonPayment.' });
        affiliate = await mutateStore(pool, (store) => {
          const racedLookup = findAffiliateByEmail(store, email);
          if (racedLookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
          const raced = racedLookup.affiliate;
          if (raced) {
            // Request gabung bersamaan sudah membuat afiliator ini dan
            // member yang sama sudah terverifikasi di atas: idempoten.
            return { save: false, value: raced };
          }
          if (payoutTaken(store, jargonPaymentId))
            throw httpError(409, { success: false, error: 'Nomor JargonPayment tujuan WD ini sudah terikat ke afiliator lain.' });
          if (proofTaken(store, proof.hash))
            throw httpError(409, { success: false, error: 'Bukti screenshot ini sudah dipakai afiliator lain.' });
          const created = {
            email, code: nextPuCode(store), jargonPaymentId, codeLocked: true, payoutLocked: false,
            codeLockedAt: new Date().toISOString(),
            status: 'pending', verificationStatus: 'pending', createdAt: new Date().toISOString(),
            proofImage: proof.image, proofHash: proof.hash, proofAt: new Date().toISOString(),
            pinSalt: crypto.randomBytes(8).toString('hex'), pinHash: '',
            authMode: 'member_password_pin', joinedVia,
            ipHash: hashSignal(String(req.ip || '')), deviceHash: hashSignal(String(req.body?.deviceId || '')),
          };
          created.pinHash = pinHash(pin, created.pinSalt);
          store.affiliates[email] = created;
          audit(store, 'affiliate_joined_pending_verification', email, created.code);
          return { save: true, value: created };
        });
      } else {
        if (!['active', 'pending', 'rejected'].includes(affiliateStatusNorm(existing)))
          return res.status(403).json({ success: false, error: 'Akun afiliator sedang ditangguhkan. Hubungi admin.' });
        if (isValidPuCode(canonicalPuCode(existing.code))) {
          const recordedJ = normalizeJargonPaymentId(existing.jargonPaymentId || '');
          const locked = payoutLockedStrict(existing);
          if (locked && jargonPaymentId && recordedJ && jargonPaymentId !== recordedJ)
            return res.status(409).json({ success: false, payoutLocked: true, code: canonicalPuCode(existing.code),
              error: `Nomor JargonPayment tujuan WD sudah terverifikasi ${recordedJ} dan terkunci, tidak bisa diganti. WD hanya ke nomor itu.` });
          // Pending tanpa bukti / bukti ditolak dulu macet selamanya:
          // login mengabaikan unggahan baru, admin tidak bisa approve
          // tanpa bukti, dan status rejected menolak semua login.
          // Sekarang bukti baru (PIN + login member email sama) masuk
          // antrean approval manual lagi; koreksi nomor J hanya boleh
          // sebelum terverifikasi/terkunci dan wajib bukti baru yang
          // menampilkan nomor itu. Sesudah approve, J terkunci final.
          const needsProof = !locked && (affiliateStatusNorm(existing) !== 'active'
            || verificationStatusNorm(existing) !== 'approved' || !existing.proofHash
            || !isValidJargonPaymentId(recordedJ));
          if (proof && needsProof) {
            const payoutId = jargonPaymentId || recordedJ;
            if (!isValidJargonPaymentId(payoutId))
              return res.status(400).json({ success: false, needJargonPaymentId: true,
                error: 'Isi nomor JargonPayment tujuan WD (awalan J diikuti angka, contoh J123) yang terlihat di bukti screenshot.' });
            affiliate = await mutateStore(pool, (store) => {
              const lookup = findAffiliateByEmail(store, email);
              if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
              const a = lookup.affiliate;
              if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
              if (!pinMatches(pin, a)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
              if (!['active', 'pending', 'rejected'].includes(affiliateStatusNorm(a)))
                throw httpError(403, { success: false, error: 'Akun afiliator sedang ditangguhkan. Hubungi admin.' });
              if (payoutLockedStrict(a)) return { save: false, value: a };
              if (payoutTaken(store, payoutId, email))
                throw httpError(409, { success: false, error: 'Nomor JargonPayment tujuan WD ini sudah terikat ke afiliator lain.' });
              if (proofTaken(store, proof.hash, email))
                throw httpError(409, { success: false, error: 'Bukti screenshot ini sudah dipakai afiliator lain.' });
              a.jargonPaymentId = payoutId;
              a.proofImage = proof.image; a.proofHash = proof.hash; a.proofAt = new Date().toISOString();
              a.status = 'pending'; a.verificationStatus = 'pending'; a.payoutLocked = false;
              delete a.verifiedAt; delete a.payoutLockedAt;
              audit(store, 'affiliate_proof_resubmitted', email, `${canonicalPuCode(a.code)};wd:${payoutId}`);
              return { save: true, value: a };
            }).catch((e: any) => { if (e?.body?.badPin) return null; throw e; });
            if (!affiliate) return badPin();
          } else if (affiliateStatusNorm(existing) === 'rejected') {
            return res.status(403).json({ success: false, needProof: true,
              error: 'Pengajuan afiliator ditolak admin. Unggah bukti screenshot baru yang jelas (nomor J + email sama) di formulir ini untuk diperiksa manual lagi.' });
          } else if (needsProof && !existing.proofHash) {
            return res.status(400).json({ success: false, needProof: true,
              error: 'Bukti screenshot profil JargonPayment belum ada, jadi admin belum bisa menyetujui. Unggah bukti (nomor J + email sama) di formulir ini.' });
          } else if (!locked && verificationStatusNorm(existing) === 'approved' && existing.proofHash
              && isValidJargonPaymentId(recordedJ)) {
            // Legacy: sudah approve manual + bukti ada, tetapi flag kunci
            // korup ("false"/0) membuat WD terkunci palsu selamanya.
            // Approval itu sendiri yang mengunci tujuan; perbaiki flag.
            affiliate = await mutateStore(pool, (store) => {
              const lookup = findAffiliateByEmail(store, email);
              if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
              const a = lookup.affiliate;
              if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
              if (!pinMatches(pin, a)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
              if (verificationStatusNorm(a) === 'approved' && a.proofHash
                  && isValidJargonPaymentId(normalizeJargonPaymentId(a.jargonPaymentId || ''))) {
                a.jargonPaymentId = normalizeJargonPaymentId(a.jargonPaymentId || '');
                a.payoutLocked = true; a.payoutLockedAt = a.payoutLockedAt || new Date().toISOString();
                audit(store, 'affiliate_payout_lock_repaired', email, canonicalPuCode(a.code));
                return { save: true, value: a };
              }
              return { save: false, value: a };
            }).catch((e: any) => { if (e?.body?.badPin) return null; throw e; });
            if (!affiliate) return badPin();
          } else {
            if (jargonPaymentId && recordedJ && jargonPaymentId !== recordedJ)
              return res.status(400).json({ success: false, needProof: true, payoutLocked: locked, code: canonicalPuCode(existing.code),
                error: `Nomor J tercatat ${recordedJ}. Koreksi nomor sebelum terverifikasi wajib unggah bukti screenshot baru yang menampilkan nomor J pengganti.` });
            affiliate = existing;
          }
        } else {
          // Migrasi afiliator lama (kode J/acak): sistem beri PUxxxx baru,
          // nomor J lama/baru jadi tujuan WD pending bukti admin.
          const legacyJ = normalizeJargonPaymentId(existing.code || '');
          const payoutId = jargonPaymentId || (isValidJargonPaymentId(legacyJ) ? legacyJ : '');
          if (!isValidJargonPaymentId(payoutId))
            return res.status(400).json({ success: false, needJargonPaymentId: true,
              error: 'Isi nomor JargonPayment tujuan WD (awalan J diikuti angka, contoh J123). ID afiliator PUxxxx dibuat sistem.' });
          if (!proof && verificationStatusNorm(existing) !== 'approved')
            return res.status(400).json({ success: false, needProof: true,
              error: 'Unggah bukti screenshot profil JargonPayment (nomor J + email sama) untuk diperiksa admin.' });
          affiliate = await mutateStore(pool, (store) => {
            const lookup = findAffiliateByEmail(store, email);
            if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
            const a = lookup.affiliate;
            if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
            if (a.pinHash && !pinMatches(pin, a)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
            if (isValidPuCode(canonicalPuCode(a.code))) return { save: false, value: a };
            if (payoutTaken(store, payoutId, email))
              throw httpError(409, { success: false, error: 'Nomor JargonPayment tujuan WD ini sudah terikat ke afiliator lain.' });
            if (proof && proofTaken(store, proof.hash, email))
              throw httpError(409, { success: false, error: 'Bukti screenshot ini sudah dipakai afiliator lain.' });
            const legacyCode = a.code;
            a.legacyCode = legacyCode;
            a.code = nextPuCode(store);
            a.jargonPaymentId = payoutId;
            a.codeLocked = true; a.codeLockedAt = new Date().toISOString();
            a.payoutLocked = verificationStatusNorm(a) === 'approved' && Boolean(a.proofHash); if (!a.payoutLocked) { a.status = 'pending'; a.verificationStatus = 'pending'; }
            if (affiliateStatusNorm(a) !== 'active') { a.status = 'pending'; a.verificationStatus = 'pending'; }
            if (proof) { a.proofImage = proof.image; a.proofHash = proof.hash; a.proofAt = new Date().toISOString(); }
            for (const attr of Object.values(store.attributions) as any[])
              // Email atribusi legacy berkapital/zero-width/fullwidth:
              // perbandingan mentah membuat kode ajakan lama tidak ikut
              // termigrasi ke PUxxxx baru, referral berikutnya putus.
              if (normalizeEmailBasic(attr?.affiliateEmail) === normalizeEmailBasic(email)) attr.code = a.code;
            audit(store, 'affiliate_pu_code_assigned', email, `${legacyCode}->${a.code};wd:${payoutId}`);
            return { save: true, value: a };
          });
        }
      }
      if (affiliateStatusNorm(affiliate) === 'rejected')
        return res.status(403).json({ success: false, error: 'Pengajuan afiliator ditolak admin. Periksa bukti nomor JargonPayment lalu hubungi admin.' });
      if (!['active', 'pending'].includes(affiliateStatusNorm(affiliate)))
        return res.status(403).json({ success: false, error: 'Akun afiliator sedang ditangguhkan. Hubungi admin.' });
      // Afiliator lama tanpa PIN: PIN request ini (password sudah
      // terbukti) disimpan sekarang; sesudah ini PIN wajib tiap masuk.
      // Yang sudah punya PIN diverifikasi ulang atomik di mutasi ini.
      affiliate = await mutateStore(pool, (store) => {
        const lookup = findAffiliateByEmail(store, email);
        if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
        const a = lookup.affiliate;
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        if (a.pinHash) {
          if (!pinMatches(pin, a)) throw httpError(401, { success: false, error: 'PIN afiliator salah.', badPin: true });
          return { save: false, value: a };
        }
        a.pinSalt = crypto.randomBytes(8).toString('hex');
        a.pinHash = pinHash(pin, a.pinSalt);
        a.pinCreatedAt = new Date().toISOString();
        a.authMode = 'member_password_pin';
        audit(store, 'affiliate_pin_created', email, a.code);
        return { save: true, value: a };
      });
      await recordLoginSuccess('affiliate_pin', req, email);
      const sessCfg = await loadSessionSettings(pool);
      res.json({ success: true, token: signSession(email, sessCfg.affiliateHours),
        code: canonicalPuCode(affiliate.code) || affiliate.code,
        jargonPaymentId: normalizeJargonPaymentId(affiliate.jargonPaymentId || ''), codeLocked: true,
        payoutLocked: payoutLockedStrict(affiliate),
        status: affiliateStatusNorm(affiliate), authMode: 'member_password_pin', hasPin: true,
        verificationStatus: verificationStatusNorm(affiliate) });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal masuk dashboard afiliator.' });
    }
  });

  // Ganti PIN afiliator: wajib PIN saat ini, atomik. PIN ini wajib
  // bersama password member saat gabung/masuk dan untuk konfirmasi WD.
  app.post('/api/affiliate/pin', strict, auth, async (req: any, res) => {
    try {
      const currentPin = normalizePinDigits(req.body?.currentPin || '');
      const newPin = normalizePinDigits(req.body?.newPin || '');
      if (!/^\d{6}$/.test(currentPin) || !/^\d{6}$/.test(newPin))
        return res.status(400).json({ success: false, error: 'PIN saat ini dan PIN baru harus 6 digit angka.' });
      if (currentPin === newPin)
        return res.status(400).json({ success: false, error: 'PIN baru harus berbeda dari PIN saat ini.' });
      const fw = await checkLoginAttempt('affiliate_pin', req, req.affiliateEmail);
      if (fw.blocked) {
        if (fw.retryAfterSec) res.setHeader('Retry-After', String(fw.retryAfterSec));
        return res.status(fw.status).json({ success: false, error: fw.error, retryAfterSec: fw.retryAfterSec });
      }
      const changed = await mutateStore(pool, (store) => {
        const lookup = findAffiliateByEmail(store, req.affiliateEmail);
        if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
        const a = lookup.affiliate;
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        if (!a.pinHash) throw httpError(400, { success: false, error: 'Akun afiliator ini belum punya PIN. Masuk lagi dengan password akun member + PIN 6 digit baru untuk membuat PIN.' });
        if (!pinMatches(currentPin, a)) return { save: false, value: false };
        const salt = crypto.randomBytes(8).toString('hex');
        a.pinSalt = salt;
        a.pinHash = pinHash(newPin, salt);
        a.pinChangedAt = new Date().toISOString();
        audit(store, 'affiliate_pin_changed', req.affiliateEmail, a.code);
        return { save: true, value: true };
      });
      if (!changed) {
        const f = await recordLoginFailure('affiliate_pin', req, req.affiliateEmail, 'bad_pin_change');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'PIN saat ini salah.' });
      }
      await recordLoginSuccess('affiliate_pin', req, req.affiliateEmail);
      res.json({ success: true, message: 'PIN afiliator berhasil diganti.' });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengganti PIN afiliator.' });
    }
  });

  app.get('/api/affiliate/me', auth, async (req: any, res) => {
    const store = await loadStore(pool);
    const lookup = findAffiliateByEmail(store, req.affiliateEmail);
    if (lookup.count > 1) return res.status(409).json({ success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
    const a = lookup.affiliate;
    if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
    const ownerEmail = normalizeEmailBasic(req.affiliateEmail);
    // Daftar komisi wajib email ternormalisasi sama seperti saldo:
    // baris legacy berkapital/zero-width/fullwidth/titik akar dulu
    // terhitung di saldo tetapi hilang dari daftar + total /me.
    const ownCommissions = store.commissions
      .filter((c) => normalizeEmailBasic(c?.affiliateEmail) === ownerEmail);
    const ownPayouts = store.payouts
      .filter((p) => normalizeEmailBasic(p?.affiliateEmail) === ownerEmail);
    const referrals = Object.entries(store.attributions)
      .filter(([, v]: any) => normalizeEmailBasic(v?.affiliateEmail) === ownerEmail)
      .map(([buyer, v]: any) => ({ buyer: maskEmail(buyer), firstAt: v.firstAt }));
    res.json({
      success: true, version: Number(store.version) || 0, serverTime: new Date().toISOString(),
      code: canonicalPuCode(a.code) || a.code,
      jargonPaymentId: normalizeJargonPaymentId(a.jargonPaymentId || ''),
      codeLocked: strictTrue(a.codeLocked), payoutLocked: payoutLockedStrict(a),
      verificationStatus: verificationStatusNorm(a),
      level: 1, status: affiliateStatusNorm(a), rate: AFFILIATE_COMMISSION_RATE,
      authMode: 'member_password_pin', hasPin: Boolean(a.pinHash),
      holdDays: AFFILIATE_HOLD_DAYS, minPayout: AFFILIATE_MIN_PAYOUT,
      // Saldo KOMISI afiliator saja, terpisah dari saldo/dompet member.
      balance: affiliateBalances(store, req.affiliateEmail),
      referrals: referrals.slice(-20), referralsTotal: referrals.length,
      // Payload publik saja: spread baris mentah membocorkan field
      // internal (cancelReason/idempotencyKey dsb) ke polling klien.
      commissions: ownCommissions.map(publicCommission).reverse().slice(0, 50),
      commissionsTotal: ownCommissions.length,
      payouts: ownPayouts.map(publicPayout).reverse().slice(0, 50),
      payoutsTotal: ownPayouts.length,
    });
  });

  // Simulasi level 1 + pencairan ID terkunci. AMAN: hanya membaca saldo
  // komisi sendiri, tidak menulis DB, tidak membuat payout, tanpa PIN.
  // Tujuan WD simulasi selalu nomor J terverifikasi terkunci (bukan PUxxxx); nomor lain yang
  // dikirim klien ditolak sama seperti pencairan asli.
  app.post('/api/affiliate/simulate', strict, auth, async (req: any, res) => {
    try {
      const store = await loadStore(pool);
      const lookup = findAffiliateByEmail(store, req.affiliateEmail);
      if (lookup.count > 1) return res.status(409).json({ success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
      const a = lookup.affiliate;
      if (!a) return res.status(404).json({ success: false, error: 'Afiliator tidak ditemukan.' });
      const payoutId = normalizeJargonPaymentId(a.jargonPaymentId || '');
      if (!isValidJargonPaymentId(payoutId))
        return res.status(400).json({ success: false, needJargonPaymentId: true,
          error: 'Nomor JargonPayment tujuan WD belum terkunci. Tunggu admin menyetujui bukti, lalu WD bisa diajukan.' });
      const requestedId = normalizeJargonPaymentId(req.body?.payoutId || req.body?.jargonPaymentId);
      if (requestedId && requestedId !== payoutId)
        return res.status(409).json({ success: false, codeLocked: true, code: payoutId,
          error: `Tujuan WD terkunci ke nomor JargonPayment ${payoutId} dan tidak bisa diganti.` });
      const { available, deficit } = affiliateBalances(store, req.affiliateEmail);
      const en = req.body?.lang === 'en';
      // Plan simulasi wajib plan berbayar yang valid; plan tidak dikenal /
      // uji coba gratis tidak diam-diam diganti paket tahunan.
      if (!PAID_PLANS.has(String(req.body?.planId)))
        return res.status(400).json({ success: false, error: en
          ? 'Choose a valid paid plan for the simulation (Monthly, 6 Months, or 1 Year). Free trial earns no commission.'
          : 'Pilih paket berbayar yang valid untuk simulasi (Bulanan, 6 Bulan, atau 1 Tahun). Uji coba gratis tidak menghasilkan komisi.' });
      let realtimePlanPrice: number | undefined;
      try {
        const pr = await pool.query("SELECT data FROM app_state WHERE id = 'subscriptions'");
        const rawPlans = typeof pr.rows[0]?.data === 'string' ? JSON.parse(pr.rows[0].data) : pr.rows[0]?.data;
        if (Array.isArray(rawPlans) && rawPlans.length) {
          const plan = rawPlans.find((x: any) => x?.id === req.body?.planId);
          // Plan ada di database tetapi nonaktif / harga tidak valid: tolak,
          // jangan pakai harga hardcoded lama.
          // Harga admin/Supabase bisa string "49.000": Number() = 49,
          // simulasi komisi jadi Rp14 padahal paket Rp49.000.
          if (!plan || plan.isActive === false || !(parseMoneyAmount(plan.price) > 0))
            return res.status(400).json({ success: false, error: en
              ? 'That plan is not currently available. Choose another active plan.'
              : 'Paket itu sedang tidak tersedia. Pilih paket aktif lain.' });
          realtimePlanPrice = parseMoneyAmount(plan.price);
        }
      } catch { /* database plan tidak terbaca: fallback harga bawaan plan valid */ }
      const result = simulateAffiliateLevel1({
        downlineLevel1: req.body?.downlineLevel1, planId: req.body?.planId,
        periods: req.body?.periods, payoutAmount: req.body?.payoutAmount,
        availableBalance: available, deficit, affiliateStatus: affiliateStatusNorm(a), planPrice: realtimePlanPrice, payoutLocked: payoutLockedStrict(a),
      });
      res.json({ success: true, ...result, payoutId, code: canonicalPuCode(a.code) || a.code, codeLocked: true, payoutLocked: payoutLockedStrict(a),
        note: en ? 'Simulation only: no payout is requested, no balance changes, and no money moves. Commission is level 1 only (direct referrals); there is no level 2 or beyond. Real commission is held for ' + AFFILIATE_HOLD_DAYS + ' days before it can be paid out.' : 'Simulasi saja: tidak ada pencairan diajukan, tidak ada saldo berubah, dan tidak ada uang bergerak. Komisi hanya level 1 (langsung), tidak ada level 2 dan seterusnya. Komisi asli ditahan ' + AFFILIATE_HOLD_DAYS + ' hari sebelum bisa dicairkan.' });
    } catch { res.status(500).json({ success: false, error: 'Gagal menjalankan simulasi afiliasi.' }); }
  });

  // Pencairan: ID selalu sama dengan kode referral/user ID JargonPayment yang
  // terkunci (awalan J diikuti angka), tidak diisi bebas dan tidak bisa diganti.
  // Konfirmasi ulang PIN afiliator 6 digit + persetujuan (password
  // member saja tidak cukup, sama seperti gabung/masuk). Atomik (CAS): saldo tersedia dicek
  // ulang dan payout dibuat dalam mutasi yang sama, jadi dua pengajuan
  // bersamaan tidak bisa menghabiskan saldo yang sama dua kali.
  // Idempotency-Key (header atau body) membuat klik/retry dobel mengembalikan
  // pencairan yang sama, bukan membuat pencairan kedua.
  app.post('/api/affiliate/payout', payoutLimiter, auth, async (req: any, res) => {
    try {
      const requestedId = normalizeJargonPaymentId(req.body?.payoutId || req.body?.jargonPaymentId);
      // Nominal WD wajib bilangan bulat persis seperti dicentang pengguna:
      // pecahan 19999,6 dulu dibulatkan server jadi 20000 dan lolos minimum,
      // kata/slang nominal juga tidak diterima di jalur uang keluar ini.
      const rawAmount = req.body?.amount;
      const parsedAmount = typeof rawAmount === 'number' || (typeof rawAmount === 'string' && /^\d+$/.test(rawAmount.trim()))
        ? Number(rawAmount) : NaN;
      const amount = Number.isSafeInteger(parsedAmount) ? parsedAmount : NaN;
      const pin = normalizePinDigits(req.body?.pin || '');
      const idempotencyKey = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim();
      if (idempotencyKey.length > 80)
        return res.status(400).json({ success: false, error: 'Kunci idempotensi pencairan tidak valid.' });
      if (req.body?.confirm !== true)
        return res.status(400).json({ success: false, error: 'Konfirmasi pencairan wajib dicentang.' });
      if (!/^\d{6}$/.test(pin))
        return res.status(400).json({ success: false, error: 'Konfirmasi pencairan wajib PIN afiliator 6 digit.' });
      const fwPay = await checkLoginAttempt('affiliate_pin', req, req.affiliateEmail);
      if (fwPay.blocked) {
        if (fwPay.retryAfterSec) res.setHeader('Retry-After', String(fwPay.retryAfterSec));
        return res.status(fwPay.status).json({ success: false, error: fwPay.error, retryAfterSec: fwPay.retryAfterSec });
      }
      const beforeLookup = findAffiliateByEmail(await loadStore(pool), req.affiliateEmail);
      const before = beforeLookup.count === 1 ? beforeLookup.affiliate : null;
      const confirmOk = Boolean(before && pinMatches(pin, before));
      if (!before || !confirmOk) {
        const f = await recordLoginFailure('affiliate_pin', req, req.affiliateEmail, 'bad_payout_confirm');
        await firewallSleep(f.delayMs);
        return res.status(401).json({ success: false, error: 'Konfirmasi PIN afiliator salah.' });
      }
      await recordLoginSuccess('affiliate_pin', req, req.affiliateEmail);
      const payout = await mutateStore(pool, (store) => {
        if (idempotencyKey) {
          const dup = store.payouts.find((p) => normalizeEmailBasic(p?.affiliateEmail) === normalizeEmailBasic(req.affiliateEmail) && String(p?.idempotencyKey || '').trim() === idempotencyKey);
          if (dup) {
            // Kunci sama hanya idempoten untuk pengajuan yang sama persis.
            // Nominal/tujuan beda atau pencairan lama sudah ditolak dulu
            // dikembalikan success, klien mengira pengajuan baru masuk antrean.
            if (parseMoneyAmount(dup.amount) !== amount || (requestedId && requestedId !== normalizeJargonPaymentId(dup.payoutId || '')))
              throw httpError(409, { success: false, error: 'Kunci idempotensi sudah dipakai pengajuan pencairan lain. Muat ulang halaman lalu ajukan lagi.' });
            if (payoutStatus(dup) === 'rejected')
              throw httpError(409, { success: false, error: 'Pengajuan pencairan sebelumnya sudah ditolak admin. Muat ulang halaman lalu ajukan pencairan baru.' });
            return { save: false, value: { ...publicPayout(dup), duplicate: true } };
          }
        }
        const lookup = findAffiliateByEmail(store, req.affiliateEmail);
        if (lookup.count > 1) throw httpError(409, { success: false, error: 'Data afiliator duplikat ditemukan. Hubungi admin.' });
        const a = lookup.affiliate;
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        // Cek ulang tujuan WD di pengajuan: hanya nomor J terverifikasi
        // terkunci sejak awal daftar (payoutLocked + verificationStatus
        // approved + proofHash + status active) yang boleh menerima WD.
        // Tujuan lain (termasuk PUxxxx) atau belum terverifikasi = 409.
        const payoutId = normalizeJargonPaymentId(a.jargonPaymentId || '');
        if (affiliateStatusNorm(a) !== 'active' || !payoutLockedStrict(a) || !isValidJargonPaymentId(payoutId)
          || (requestedId && requestedId !== payoutId))
          throw httpError(409, { success: false, needJargonPaymentId: true, codeLocked: true, code: payoutId,
            error: requestedId && requestedId !== payoutId && isValidJargonPaymentId(payoutId)
              ? `Tujuan WD terkunci ke nomor JargonPayment ${payoutId} dan tidak bisa diganti.`
              : affiliateStatusNorm(a) !== 'active' && payoutLockedStrict(a)
                ? 'Akun afiliator sedang ditangguhkan. Pencairan tidak bisa diajukan.'
                : 'Nomor JargonPayment tujuan WD belum terverifikasi/terkunci. Tunggu admin menyetujui bukti sejak awal daftar, lalu WD bisa diajukan.' });
        if (!Number.isSafeInteger(amount) || amount < AFFILIATE_MIN_PAYOUT)
          throw httpError(400, { success: false, error: `Nominal pencairan harus angka bulat rupiah, minimal Rp${AFFILIATE_MIN_PAYOUT.toLocaleString('id-ID')}.` });
        const { available, deficit } = affiliateBalances(store, req.affiliateEmail);
        if (deficit > 0)
          throw httpError(400, { success: false, error: 'Ada komisi yang dibatalkan setelah pencairan sebelumnya. Pencairan baru ditahan sampai saldo komisi baru menutup selisihnya.' });
        if (amount > available)
          throw httpError(400, { success: false, error: 'Saldo komisi tersedia tidak cukup (komisi masa tahan belum bisa dicairkan).' });
        const created = { id: 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
          payoutId, affiliateEmail: req.affiliateEmail, amount, status: 'pending',
          transferStatus: 'pending', idempotencyKey: idempotencyKey || undefined,
          createdAt: new Date().toISOString() };
        store.payouts.push(created);
        audit(store, 'payout_requested', req.affiliateEmail, `${payoutId}:${amount}`);
        return { save: true, value: created };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengajukan pencairan.' });
    }
  });

  // ---- Admin (di belakang adminAuthMiddleware global /api/admin) ----
  // Privasi: hanya statistik agregat + saldo komisi afiliator untuk pencairan.
  // Tidak pernah membaca/menampilkan saldo dompet member per user.
  app.get('/api/admin/affiliate', async (_req, res) => {
    const store = await loadStore(pool);
    const totalUsers = await countRegisteredUsers(pool);
    // Hitung referral sekali per polling, bukan scan attributions
    // ulang untuk tiap afiliator (polling admin tiap 15 detik).
    const referralCounts: Record<string, number> = {};
    for (const v of Object.values(store.attributions) as any[]) {
      const k = normalizeEmailBasic(v?.affiliateEmail); if (k) referralCounts[k] = (referralCounts[k] || 0) + 1;
    }
    const affiliates = Object.values(store.affiliates).map((a: any) => ({
      email: maskEmail(normalizeEmailBasic(a.email)), code: canonicalPuCode(a.code) || a.code,
      jargonPaymentId: normalizeJargonPaymentId(a.jargonPaymentId || ''),
      codeLocked: strictTrue(a.codeLocked), payoutLocked: payoutLockedStrict(a),
      status: affiliateStatusNorm(a), createdAt: a.createdAt,
      verificationStatus: verificationStatusNorm(a),
      // Bukti wajib terlihat selama verifikasi belum approved, bukan
      // hanya status pending: legacy active/suspended + verifikasi
      // pending dulu tidak menampilkan bukti, admin approve buta /
      // afiliator macet. Sesudah approved gambar tidak dikirim lagi.
      proofImage: verificationStatusNorm(a) === 'pending' && typeof a.proofImage === 'string' ? a.proofImage : '',
      proofAt: a.proofAt || '', verifiedAt: a.verifiedAt || '',
      referrals: referralCounts[normalizeEmailBasic(a.email)] || 0,
      balance: affiliateBalances(store, normalizeEmailBasic(a.email)),
    }));
    const awaiting = store.payouts.filter((p) => payoutStatus(p) === 'approved' && payoutTransferStatus(p) !== 'transferred');
    res.json({
      success: true, version: Number(store.version) || 0, serverTime: new Date().toISOString(),
      stats: {
        totalUsers, totalAffiliates: affiliates.length,
        totalReferrals: Object.keys(store.attributions).length,
        totalCommission: store.commissions
          .filter((c) => !['cancelled', 'flagged'].includes(commissionStatus(c)))
          .reduce((s, c) => s + (Number.isFinite(parseMoneyAmount(c.commission)) && parseMoneyAmount(c.commission) > 0 ? Math.floor(parseMoneyAmount(c.commission)) : 0), 0),
        flaggedCommission: store.commissions
          .filter((c) => commissionStatus(c) === 'flagged')
          .reduce((s, c) => s + (Number.isFinite(parseMoneyAmount(c.commission)) && parseMoneyAmount(c.commission) > 0 ? Math.floor(parseMoneyAmount(c.commission)) : 0), 0),
        pendingPayouts: store.payouts.filter((p) => payoutStatus(p) === 'pending').length,
        pendingPayoutAmount: store.payouts.filter((p) => payoutStatus(p) === 'pending')
          .reduce((s, p) => s + (Number.isFinite(parseMoneyAmount(p.amount)) && parseMoneyAmount(p.amount) > 0 ? Math.floor(parseMoneyAmount(p.amount)) : 0), 0),
        awaitingTransferPayouts: awaiting.length,
        awaitingTransferAmount: awaiting
          .reduce((s, p) => s + (Number.isFinite(parseMoneyAmount(p.amount)) && parseMoneyAmount(p.amount) > 0 ? Math.floor(parseMoneyAmount(p.amount)) : 0), 0),
        commissionOutboxPending: (store.commissionOutbox || []).length,
      },
      // Monitoring polling 15 detik: kirim antrean tindakan admin di
      // depan + batas jumlah (bukti pending adalah data URL besar).
      // Statistik di atas tetap dihitung dari data penuh; total daftar
      // dikirim agar UI jujur soal yang tidak ditampilkan.
      affiliates: [...affiliates].sort((a: any, b: any) => {
        const rank = (x: any) => String(x.verificationStatus || '').trim().toLowerCase() === 'pending' ? 0
          : (({ pending: 0, suspended: 1, active: 2 } as any)[String(x.status || '').trim().toLowerCase()] ?? 3);
        return rank(a) - rank(b);
      }).slice(0, 50),
      affiliatesTotal: affiliates.length,
      commissions: store.commissions.map(publicCommission).reverse()
        .sort((a: any, b: any) => (({ flagged: 0, pending: 1 } as any)[String(a.status || '').trim().toLowerCase()] ?? 2)
          - (({ flagged: 0, pending: 1 } as any)[String(b.status || '').trim().toLowerCase()] ?? 2)).slice(0, 50),
      commissionsTotal: store.commissions.length,
      // Antrean tindakan di depan: pending, lalu approved yang belum
      // ditransfer (awaiting/failed). Approved+transferred yang lebih
      // baru tidak boleh mendorong awaiting keluar dari payload 50,
      // kalau tidak admin tidak bisa mentransfer/menandai baris itu.
      payouts: store.payouts.map(publicPayout).reverse()
        .sort((a: any, b: any) => {
          const rank = (p: any) => { const s = String(p.status || '').trim().toLowerCase();
            const tr = String(p.transferStatus || '').trim().toLowerCase();
            return s === 'pending' ? 0 : s === 'approved' && tr !== 'transferred' ? 1 : s === 'approved' ? 3 : 2; };
          return rank(a) - rank(b);
        }).slice(0, 50),
      payoutsTotal: store.payouts.length,
      audit: store.audit.slice(-50).reverse(),
    });
  });

  // Keputusan admin atomik: pencairan yang sudah diputuskan admin lain /
  // request bersamaan tidak bisa diputuskan dua kali.
  app.post('/api/admin/affiliate/payout/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['approved', 'rejected'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    try {
      const payout = await mutateStore(pool, (store) => {
        const wantedId = String(req.params.id || '').trim();
        const matches = store.payouts.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID pencairan duplikat ditemukan. Keputusan ditahan agar tidak mengenai pencairan yang salah.' });
        const p = matches[0];
        // Status legacy kapital/spasi tetap mengurangi saldo (balances
        // menormalkan), jadi admin harus bisa memutuskannya; dulu 404
        // dan saldo terkunci selamanya.
        if (!p || payoutStatus(p) !== 'pending')
          throw httpError(404, { success: false, error: 'Pencairan pending tidak ditemukan.' });
        if (decision === 'approved') {
          const amount = Math.floor(parseMoneyAmount(p.amount));
          if (!Number.isFinite(amount) || amount < AFFILIATE_MIN_PAYOUT)
            throw httpError(409, { success: false, error: 'Nominal pencairan tidak sah/di bawah minimum. Tolak pencairan ini.' });
          p.amount = amount;
          p.affiliateEmail = normalizeEmailBasic(p.affiliateEmail);
          // Cek ulang saldo saat approval: komisi bisa dibatalkan (refund/admin)
          // setelah pencairan diajukan. Pending sudah mengurangi available,
          // jadi saldo sebelum pencairan ini = available + nominalnya.
          const ownerLookup = findAffiliateByEmail(store, p.affiliateEmail);
          const owner: any = ownerLookup.count === 1 ? ownerLookup.affiliate : null;
          // Cek ulang tujuan WD saat approve: payout legacy/korup yang
          // tujuannya bukan J terverifikasi terkunci pemilik
          // (payoutLocked + approved + proofHash + active) ditolak 409.
          if (!owner || affiliateStatusNorm(owner) !== 'active' || !payoutLockedStrict(owner) || normalizeJargonPaymentId(owner.jargonPaymentId || '') !== normalizeJargonPaymentId(p.payoutId || '') || !isValidJargonPaymentId(normalizeJargonPaymentId(p.payoutId || '')))
            throw httpError(409, { success: false, error: 'Tujuan WD tidak sama dengan nomor J terverifikasi sejak awal daftar. Pencairan tidak bisa disetujui.' });
          const bal = affiliateBalances(store, p.affiliateEmail);
          // Pending ini sudah mengurangi available; defisit berarti
          // komisi tersedia tidak lagi menutup pencairan yang diajukan.
          if (bal.deficit > 0)
            throw httpError(409, { success: false, error: 'Saldo komisi tidak lagi cukup (ada komisi dibatalkan/defisit). Pencairan tidak bisa disetujui, tolak pencairan ini.' });
        }
        p.status = decision;
        // Disetujui != sudah ditransfer: transfer saldo JargonPayment manual
        // ditandai terpisah lewat endpoint transfer di bawah.
        p.transferStatus = decision === 'approved' ? 'awaiting_transfer' : 'rejected';
        p.decidedAt = new Date().toISOString();
        p.note = String(req.body?.note || '').slice(0, 200);
        audit(store, 'payout_' + decision, 'admin', `${p.payoutId}:${p.amount}`);
        return { save: true, value: publicPayout(p) };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan keputusan pencairan.' });
    }
  });

  // Status transfer manual saldo JargonPayment. Hanya pencairan approved yang
  // belum transferred yang bisa ditandai; transferred bersifat final dan
  // idempoten (tandai ulang mengembalikan status yang sama). Gagal transfer
  // tidak mengembalikan saldo tersedia selama status masih approved, admin
  // mencoba lagi lalu menandai transferred.
  app.post('/api/admin/affiliate/payout/:id/transfer', async (req, res) => {
    const decision = String(req.body?.decision || '');
    if (!['transferred', 'transfer_failed'].includes(decision))
      return res.status(400).json({ success: false, error: 'Status transfer tidak valid.' });
    const transferReference = String(req.body?.reference || req.body?.note || '').trim().slice(0, 200);
    if (decision === 'transferred' && transferReference.length < 3)
      return res.status(400).json({ success: false, error: 'Isi referensi/bukti transfer saldo JargonPayment dulu sebelum menandai sudah ditransfer.' });
    try {
      const payout = await mutateStore(pool, (store) => {
        const wantedId = String(req.params.id || '').trim();
        const matches = store.payouts.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID pencairan duplikat ditemukan. Transfer ditahan agar tidak mengenai pencairan yang salah.' });
        const p = matches[0];
        if (!p || payoutStatus(p) !== 'approved')
          throw httpError(404, { success: false, error: 'Pencairan yang disetujui tidak ditemukan.' });
        if (!Number.isFinite(parseMoneyAmount(p.amount)) || Math.floor(parseMoneyAmount(p.amount)) < AFFILIATE_MIN_PAYOUT)
          throw httpError(409, { success: false, error: 'Nominal pencairan tidak sah/di bawah minimum. Transfer ditahan.' });
        // Cek ulang tujuan WD saat transfer: hanya J terverifikasi
        // terkunci pemilik (payoutLocked + approved + proofHash +
        // active) yang boleh ditandai transfer; tujuan lain = 409.
        const ownerLookup = findAffiliateByEmail(store, p.affiliateEmail);
        const owner: any = ownerLookup.count === 1 ? ownerLookup.affiliate : null;
        if (!owner || affiliateStatusNorm(owner) !== 'active' || !payoutLockedStrict(owner) || normalizeJargonPaymentId(owner.jargonPaymentId || '') !== normalizeJargonPaymentId(p.payoutId || '') || !isValidJargonPaymentId(normalizeJargonPaymentId(p.payoutId || '')))
          throw httpError(409, { success: false, error: 'Tujuan WD tidak sama dengan nomor J terverifikasi sejak awal daftar. Transfer ditahan.' });
        p.amount = Math.floor(parseMoneyAmount(p.amount));
        p.status = 'approved';
        if (payoutTransferStatus(p) === 'transferred')
          return { save: false, value: { ...publicPayout(p), duplicate: true } };
        p.transferStatus = decision;
        p.transferUpdatedAt = new Date().toISOString();
        if (decision === 'transferred') p.transferredAt = p.transferUpdatedAt;
        p.transferNote = transferReference;
        if (decision === 'transferred') p.transferReference = transferReference;
        audit(store, 'payout_' + decision, 'admin', `${p.payoutId}:${p.amount}`);
        return { save: true, value: publicPayout(p) };
      });
      res.json({ success: true, payout });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan status transfer.' });
    }
  });

  app.post('/api/admin/affiliate/commission/:id/decision', async (req, res) => {
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    if (!['release', 'cancel'].includes(decision))
      return res.status(400).json({ success: false, error: 'Keputusan tidak valid.' });
    try {
      await mutateStore(pool, (store) => {
        const wantedId = String(req.params.id || '').trim();
        const matches = store.commissions.filter((x) => String(x?.id || '').trim() === wantedId && wantedId);
        // ID duplikat (data lama/korup) membuat keputusan admin ambigu:
        // find() pertama bisa melepas/membatalkan order yang salah.
        if (matches.length > 1)
          throw httpError(409, { success: false, error: 'ID komisi duplikat ditemukan. Keputusan ditahan agar tidak mengenai order yang salah.' });
        const c = matches[0];
        if (!c || !['flagged', 'pending'].includes(commissionStatus(c)))
          throw httpError(404, { success: false, error: 'Komisi tidak ditemukan.' });
        if (decision === 'release') {
          // Baris pending/flagged di order bertombstone APA PUN tidak
          // boleh dilepas: refund/chargeback/admin = final, sedangkan
          // payment_failed = pembayaran belum terbukti lunas (SUCCESS
          // telat yang sah mencabut tombstone itu lebih dulu lewat
          // revival). Melepasnya membuat komisi pembayaran gagal bisa
          // dicairkan. Guard lapis 10 juga menolak baris saudara
          // cancelled tanpa tombstone, order kosong, afiliator
          // hilang/ditangguhkan, komisi diri sendiri, dan nominal rusak.
          const block = adminCommissionReleaseBlock(store, c);
          if (block)
            throw httpError(409, { success: false, code: block, error: 'Komisi ini tidak bisa dilepas: order/afiliator/nominal tidak sah atau pembayaran order ini sudah dibatalkan.' });
          const affiliate: any = Object.values(store.affiliates)
            .find((a: any) => normalizeEmailBasic(a?.email) === normalizeEmailBasic(c.affiliateEmail));
          c.merchantOrderId = normalizeOrderId(c.merchantOrderId);
          c.affiliateEmail = normalizeEmailBasic(affiliate.email); // kanonis: saldo filter email persis
          c.buyerEmail = normalizeEmailBasic(c.buyerEmail);
          c.amount = Math.round(parseMoneyAmount(c.amount));
          c.commission = Math.floor(parseMoneyAmount(c.commission));
          // Masa tahan 14 hari tidak boleh dilewati availableAt rusak/
          // dimundurkan (epoch, sebelum createdAt+14 hari) pada baris
          // flagged legacy: release dulu langsung available dan bisa
          // dicairkan sebelum masa tahan. availableAt yang lebih lama
          // dari minimum (perpanjangan admin) tetap dihormati.
          // createdAt masa depan jauh juga tidak dipercaya sebagai basis.
          {
            // createdAt epoch/sebelum 2020 juga tidak dipercaya (lapis
            // 12): basis epoch membuat minimum masa tahan ikut lampau
            // dan release langsung available. availableAt korup jauh
            // di masa depan dibatasi agar release tidak terkunci abadi.
            const createdMs = commissionCreatedMs(c);
            const nowMs = Date.now();
            const baseMs = createdMs ?? nowMs;
            const minAvailableMs = baseMs + AFFILIATE_HOLD_DAYS * 86400000;
            const availableMs = parseDateMs(c.availableAt);
            if (!Number.isFinite(availableMs) || availableMs < minAvailableMs
                || availableMs > baseMs + 365 * 86400000)
              c.availableAt = new Date(minAvailableMs).toISOString();
            if (createdMs == null)
              c.createdAt = new Date(nowMs).toISOString();
          }
          // Rate legacy persen utuh/string ("30%"/30/"0,3") dinormalkan
          // ke pecahan agar tampilan dan saldo memakai rate yang sama
          // dengan guard release; rate absen = bawaan 30%.
          c.rate = effectiveCommissionRate(c);
          c.level = 1;
          c.planId = normalizePlanId(c.planId);
          c.status = 'pending';
          // Outbox order yang sama wajib dibuang saat release: retry
          // berkala outbox sesudahnya bisa menciptakan baris komisi
          // kedua untuk order yang barusan dilepas (dobel bayar).
          store.commissionOutbox = (store.commissionOutbox || [])
            .filter((o: any) => !outboxEntryMatches(o, normalizeOrderId(c.merchantOrderId)));
          delete c.cancelReason; delete c.cancelledFrom;
          // Duplikat aktif order yang sama tidak boleh ikut dicairkan:
          // hanya baris yang dipilih admin yang hidup.
          for (const row of store.commissions) {
            if (row === c || !sameOrderId(row.merchantOrderId, c.merchantOrderId)) continue;
            if (['pending', 'flagged'].includes(commissionStatus(row))) {
              row.merchantOrderId = normalizeOrderId(row.merchantOrderId);
              row.cancelledFrom = commissionStatus(row);
              row.status = 'cancelled'; row.cancelReason = 'duplicate_commission';
            }
          }
        } else {
          // Batal admin bersifat final: catat alasan + tombstone + buang
          // outbox, sama seperti refund. Dulu hanya status cancelled tanpa
          // alasan/tombstone, jadi jalur SUCCESS telat berikutnya bisa
          // mencabut tombstone payment_failed dan mengaburkan keputusan
          // admin di audit (barisnya sendiri memang tidak revival).
          // Semua duplikat baris order yang sama ikut dibatalkan/di-upgrade:
          // membatalkan satu baris saja menyisakan duplikat pending yang
          // tetap bisa dicairkan untuk order yang sama.
          // Order kosong/spasi: sameOrderId selalu false, jadi loop di
          // bawah dulu tidak membatalkan apa pun tetapi endpoint tetap
          // sukses palsu dan baris flagged tetap hidup. Batalkan baris
          // pilihan admin langsung; tombstone/outbox memang tidak ada
          // order untuk dikunci.
          if (!normalizeOrderId(c.merchantOrderId)) {
            c.cancelledFrom = commissionStatus(c);
            c.status = 'cancelled'; c.cancelReason = 'admin_cancelled';
          }
          for (const row of store.commissions) {
            if (!sameOrderId(row.merchantOrderId, c.merchantOrderId)) continue;
            row.merchantOrderId = normalizeOrderId(row.merchantOrderId);
            if (['pending', 'flagged'].includes(commissionStatus(row))) {
              row.cancelledFrom = commissionStatus(row);
              row.status = 'cancelled'; row.cancelReason = 'admin_cancelled';
            } else if (commissionStatus(row) === 'cancelled' && cancelReasonStrength('admin_cancelled') > cancelReasonStrength(normalizeCancelReason(row.cancelReason))) {
              row.cancelReason = 'admin_cancelled';
            }
          }
          store.commissionOutbox = (store.commissionOutbox || [])
            .filter((o: any) => !outboxEntryMatches(o, normalizeOrderId(c.merchantOrderId)));
          upsertTombstone(store, c.merchantOrderId, 'admin_cancelled');
        }
        audit(store, 'commission_' + decision, 'admin', c.id);
        return { save: true, value: null };
      });
      res.json({ success: true });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal menyimpan keputusan komisi.' });
    }
  });

  app.post('/api/admin/affiliate/:code/status', async (req, res) => {
    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!['active', 'suspended', 'rejected'].includes(status))
      return res.status(400).json({ success: false, error: 'Status tidak valid.' });
    try {
      await mutateStore(pool, (store) => {
        const wanted = canonicalPuCode(req.params.code || '');
        const matches = Object.values(store.affiliates).filter((x: any) => canonicalPuCode(x.code) === wanted && wanted);
        if (matches.length > 1) throw httpError(409, { success: false, error: 'ID afiliator duplikat ditemukan. Keputusan ditahan agar tidak mengenai afiliator yang salah.' });
        const a: any = matches[0];
        if (!a) throw httpError(404, { success: false, error: 'Afiliator tidak ditemukan.' });
        // Nomor J korup berkapital kecil/spasi dinormalkan sebelum cek
        // approve, lalu tersimpan kanonis sebagai tujuan WD terkunci.
        a.jargonPaymentId = normalizeJargonPaymentId(a.jargonPaymentId || '');
        a.status = status;
        if (status === 'active') {
          // Approval manual wajib gambar bukti yang benar-benar bisa
          // diperiksa admin dan cocok hash-nya. proofHash saja (gambar
          // hilang/korup/diganti) tidak boleh jadi approve buta.
          // Reaktivasi yang sudah approved tidak butuh gambar lagi
          // (gambar memang dihapus sesudah approval pertama).
          const proof = parseProofImage(a.proofImage);
          const proofChecked = verificationStatusNorm(a) === 'approved'
            ? Boolean(a.proofHash)
            : Boolean(proof && a.proofHash && proof.hash === a.proofHash);
          if (!proofChecked || !isValidJargonPaymentId(a.jargonPaymentId || '')) throw httpError(400, { success: false, error: 'Bukti screenshot profil JargonPayment wajib diperiksa manual sebelum approve. Afiliator belum mengunggah bukti nomor J + email sama, atau gambar bukti rusak — minta unggah ulang.' });
          a.verificationStatus = 'approved'; a.verifiedAt = a.verifiedAt || new Date().toISOString(); a.payoutLocked = true; a.payoutLockedAt = a.payoutLockedAt || new Date().toISOString(); delete a.proofImage;
        }
        if (status === 'rejected') { a.verificationStatus = 'rejected'; a.verifiedAt = new Date().toISOString(); a.payoutLocked = false; delete a.proofImage; }
        audit(store, 'affiliate_' + status, 'admin', a.code);
        return { save: true, value: null };
      });
      res.json({ success: true });
    } catch (e: any) {
      if (e instanceof AffiliateHttpError) return res.status(e.status).json(e.body);
      res.status(500).json({ success: false, error: 'Gagal mengubah status afiliator.' });
    }
  });
}
