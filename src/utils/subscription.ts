import { useEffect, useState } from 'react';
import { safeParseJson } from './safeFetch';
import { canonicalEmailKey, getCurrentAuthIdentity, stripInvisibleChars, userAuthHeaders } from './auth';
export { canonicalEmailKey } from './auth';

export type SubscriptionPlanId = string;

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  badge?: string;
  durationLabel: string;
  durationShort: string;
  durationDays: number;
  durationHours?: number; // 24 for trial
  price: number;
  originalPrice?: number;
  discountText?: string;
  popular?: boolean;
  tagline: string;
  features: string[];
  isActive?: boolean;
  quota?: number | null;
  soldCount?: number;
  reservedCount?: number;
  remainingQuota?: number | null;
  available?: boolean;
  sortOrder?: number;
  updatedAt?: string;
}

export interface UserSubscription {
  planId: SubscriptionPlanId;
  planName: string;
  price: number;
  durationDays: number;
  durationHours?: number;
  startDate: string; // ISO string
  expiresAt: string; // ISO string
  status: 'active' | 'expired';
  paymentMethod?: string;
  invoiceId?: string;
  // Pemilik subscription lokal (email terdaftar). Baris global tanpa
  // pemilik di browser bersama tidak boleh jadi basis stacking/
  // tampilan akun lain. Absen = baris legacy sebelum field ini ada.
  ownerEmail?: string;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  date: string;
  planId: SubscriptionPlanId;
  planName: string;
  amount: number;
  originalAmount: number;
  discount: number;
  method: string;
  status: 'paid' | 'pending' | 'free_trial' | 'compensation';
  isCompensation?: boolean;
  bonusDays?: number;
  reason?: string;
  userEmail: string;
  userName: string;
}

export interface UserProfile {
  name: string;
  email: string;
  job?: string;
  city?: string;
  lastLoginAt?: string;
  subscription: UserSubscription;
  createdAt: string;
}

export let pricingSummary: any = null;
export let pricingUpdatedAt = '';
let pricingPollingStarted = false;
// Single source of truth for plan prices: the admin/Supabase rows served by
// /api/pricing. Pricing, checkout, affiliate article and Pro landing
// all read SUBSCRIPTION_PLANS; the hardcoded values below are only a
// first-paint fallback until this sync resolves. Every price-bearing field
// is synced (not just `price`) so strikethrough/discount copy can never
// contradict the live price, and derived fields are recomputed from the
// synced monthly price when the admin row does not carry them.
let pricingSyncInFlight = false;
export const syncSubscriptionPlans = async () => {
  // Polling 10 detik + focus + visibilitychange bisa memicu sync bersamaan;
  // tanpa guard, respons lama yang datang belakangan menimpa harga baru
  // admin (pricing/checkout/artikel sesaat beda). Satu sync saja berjalan.
  if (pricingSyncInFlight) return;
  pricingSyncInFlight = true;
  // Fetch tanpa timeout yang macet (jaringan menggantung) mengunci
  // pricingSyncInFlight selamanya: polling 10 detik berikutnya selalu
  // pulang dini dan harga realtime berhenti total sampai reload.
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    const res = await fetch('/api/pricing', { cache: 'no-store', signal: controller?.signal });
    const data = await safeParseJson(res);
    // Tolak payload rusak/parsial: baris tanpa id/harga/durasi sah tidak
    // boleh mengganti fallback jadi NaN di pricing/checkout. Angka string
    // dari JSON admin ("49000") dinormalisasi jadi number: tanpa ini
    // price === 0 gagal untuk trial "0" dan toLocaleString tidak
    // mengelompokkan ribuan. Boolean/null/"" bukan angka sah
    // (Number(true)=1, Number(null)=0 akan lolos diam-diam).
    const num = (v: any, grouped = false): number | null => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : null;
      if (typeof v === 'string' && stripInvisibleChars(v).trim() !== '') {
        // Harga/hitungan kuota string format Indonesia dari JSON admin
        // ("49.000", "Rp 349.000,00", kuota "1.000") sebelumnya dibaca
        // Number() sebagai 49/NaN/1: kartu menampilkan harga jauh lebih
        // murah dari yang ditetapkan admin. Titik ribuan hanya untuk
        // field grouped; durasi tetap desimal titik biasa.
        // Zero-width/fullwidth salin-tempel admin ("49.000\u200b",
        // "４９０００") sebelumnya NaN: baris paket dibuang atau kuota
        // terbaca tanpa batas, padahal id/teks sudah dibersihkan.
        let s = stripInvisibleChars(v).trim();
        if (grouped) {
          // "Rp. 49.000"/"IDR 49.000"/"49.000 rupiah" dari JSON admin
          // sebelumnya NaN dan baris paket dibuang diam-diam.
          s = s.replace(/^(?:rp|idr)\.?\s*/i, '').replace(/\s*(?:idr|rupiah)\.?$/i, '').replace(/,-$/, '').replace(/^([+-])\s+/, '$1').replace(/(\d)_(?=\d)/g, '$1');
          // Format Inggris "49,000"/"349,000.00", Indonesia titik/spasi
          // ribuan "49.000"/"49 000", dan akhiran ",-" ("Rp49.000,-")
          // sebelumnya terbaca 49 atau NaN (baris dibuang): harga tampil
          // jauh lebih murah dari ketetapan admin atau paket hilang.
          // Koma desimal bukan kelipatan 3 digit ("49,5") tetap desimal.
          if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
          else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(s)) s = s.replace(/[.\s]/g, '').replace(',', '.');
          else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
        } else if (/^[+-]?\d+,\d+$/.test(s)) {
          // Durasi/sortOrder desimal koma Indonesia ("1,5" hari,
          // "0,5" jam) sebelumnya NaN: baris paket dibuang diam-diam.
          s = s.replace(',', '.');
        }
        // Hanya desimal polos: hex "0x10"/notasi ilmiah "1e5" dari
        // data rusak sebelumnya jadi harga/durasi nyata (Number()
        // menerimanya), padahal bukan angka yang ditetapkan admin.
        if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
      }
      return null;
    };
    const bool = (v: any): boolean | undefined => {
      if (typeof v === 'boolean') return v;
      // Boolean numerik JSON admin (isActive: 0, available: 1)
      // sebelumnya dibuang: paket nonaktif tetap bisa dipilih dan
      // popular: 0 tetap truthy di permukaan yang membaca mentah.
      if (v === 1) return true;
      if (v === 0) return false;
      // String kapital/ber-spasi dari JSON admin ("False", " TRUE ",
      // "0") sebelumnya tidak dikenal lalu field dibuang: paket yang
      // dinonaktifkan admin tetap bisa dipilih di pricing/checkout.
      if (typeof v === 'string') {
        // "false\u200b"/fullwidth/"tidak-aktif"/"non_aktif" sebelumnya
        // tidak dikenal lalu field dibuang: paket nonaktif tetap bisa
        // dipilih. Pisah -/_ disamakan spasi seperti normalizedStatus.
        const s = stripInvisibleChars(v).trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
        // Ejaan JSON admin lain ("yes"/"on"/"aktif", "no"/"off"/
        // "nonaktif") sebelumnya tidak dikenal lalu field dibuang:
        // paket nonaktif tetap bisa dipilih.
        if (/^0*1$/.test(s)) return true;
        if (/^0+$/.test(s)) return false;
        if (['true','1','01','yes','ya','on','aktif','active','enabled','published','live','terbit','tayang','tersedia','available','unggulan','featured','recommended'].includes(s)) return true;
        if (['false','0','00','no','tidak','off','nonaktif','non aktif','tidak aktif','inactive','disabled','suspended','ditangguhkan','draft','archived','arsip','pending','menunggu','hidden','tersembunyi','habis','penuh','sold out','tidak tersedia','unavailable'].includes(s)) return false;
      }
      return undefined;
    };
    const seenIds = new Set<string>();
    // Admin yang eksplisit mengisi originalPrice <= harga berarti
    // mencabut harga coret; turunan monthly tidak boleh mengarangnya lagi.
    const explicitNoStrikethrough = new Set<string>();
    // success string "false" itu truthy: payload gagal parsial
    // sebelumnya tetap mengganti harga tampil, dan daftar kosongnya
    // bahkan mengosongkan semua paket. Hanya boolean true persis.
    const pricingOk = res.ok && data?.success === true;
    const rows = pricingOk && Array.isArray(data.data)
      ? data.data
          .map((p: any, index: number) => ({ p, index }))
          .filter(({ p }: any) => {
            if (!p || typeof p.id !== 'string' || !p.id.trim()) return false;
            // Id ber-spasi (" monthly ") lolos cek trim tetapi lookup
            // 'monthly'/checkout gagal dan dedupe bocor: normalisasi dulu.
            // Id bawaan berkapital ("Free_Trial"/"Monthly" dari JSON
            // admin) juga tidak dikenali trial/pembanding monthly dan
            // bisa dobel dengan id huruf kecilnya: kanonikkan id bawaan.
            // Karakter tak terlihat (zero-width dari salin-tempel admin)
            // pada id ("monthly\u200b") juga membuat lookup/dedupe bocor.
            p.id = stripInvisibleChars(p.id).trim();
            const lowerId = p.id.toLowerCase();
            if (['free_trial', 'monthly', 'semi_annual', 'annual'].includes(lowerId)) p.id = lowerId;
            if (seenIds.has(p.id)) return false;
            const price = num(p.price, true);
            const days = num(p.durationDays);
            if (price === null || price < 0 || days === null || days <= 0) return false;
            seenIds.add(p.id);
            return true;
          })
          .map(({ p, index }: any) => {
            // IDR tanpa sen: harga pecahan admin tampil terbulatkan
            // toLocaleString tetapi ditagih pecahan di checkout.
            // Samakan tampil=tagih dengan bilangan bulat terdekat.
            const rawPrice = num(p.price, true) as number;
            // Harga positif di bawah Rp0,5 sebelumnya membulat jadi
            // Rp0: paket berbayar tampil dan tertagih gratis. Satuan
            // terkecil yang ditampilkan/ditagih adalah Rp1.
            p.price = rawPrice > 0 ? Math.min(999999999999, Math.max(1, Math.round(rawPrice))) : 0;
            // Cap 3650 hari selaras batas aktivasi: durasi admin rusak
            // raksasa sebelumnya membuat label/expiry overflow.
            // Durasi pecahan admin (0,5/1,5 hari paket custom) sebelumnya
            // dibulatkan jadi 1/2 hari: kartu + masa aktif menjanjikan
            // lebih lama dari ketetapan admin, padahal hitung kedaluwarsa
            // mendukung pecahan dan Pricing menampilkannya presisi.
            // Pertahankan pecahan, minimum 1 menit.
            p.durationDays = Math.min(3650, Math.max(1 / 1440, num(p.durationDays) as number));
            const hours = num(p.durationHours);
            // durationHours hanya sah untuk paket pendek (trial 24/48 jam,
            // paket 36 jam) atau yang persis setara durationDays. Field
            // basi pada paket multi-hari (monthly 30 hari + durationHours
            // 24 sisa trial) sebelumnya menang di hitung kedaluwarsa:
            // kartu menjanjikan 30 hari, masa aktif terpotong jadi 1 hari.
            // Sebaliknya monthly + 1440 jam diam-diam jadi 60 hari.
            // Jam pecahan (trial 1,5 jam) tidak dibulatkan jadi 2 jam;
            // kesetaraan multi-hari toleran float (2,1 hari).
            const roundedHours = hours !== null && hours > 0 ? Math.min(3650 * 24, Math.max(1 / 60, hours)) : null;
            if (roundedHours !== null && (p.id === 'free_trial' || (p.durationDays <= 2
              ? roundedHours <= Math.max(48, p.durationDays * 24)
              : Math.abs(roundedHours - p.durationDays * 24) < 1e-9))) p.durationHours = roundedHours;
            else delete p.durationHours;
            const originalRaw = num(p.originalPrice, true);
            const original = originalRaw !== null ? Math.min(999999999999, Math.round(originalRaw)) : null;
            if (original !== null && original > p.price) p.originalPrice = original;
            else { if (original !== null) explicitNoStrikethrough.add(p.id); delete p.originalPrice; }
            for (const key of ['quota', 'soldCount', 'reservedCount', 'remainingQuota', 'sortOrder']) {
              const n = num(p[key], key !== 'sortOrder');
              if (n !== null) p[key] = n; else if (key !== 'quota' && key !== 'remainingQuota') delete p[key];
              else p[key] = null;
            }
            // Hitungan kuota adalah slot utuh >= 0: sold/reserved negatif
            // atau remainingQuota melebihi quota (baris admin parsial)
            // sebelumnya membuat "Sisa kuota" tampil lebih besar dari
            // kuota aslinya di pricing. sortOrder boleh negatif (urutan).
            for (const key of ['quota', 'soldCount', 'reservedCount']) {
              if (typeof p[key] === 'number') p[key] = Math.min(1000000000, Math.max(0, Math.floor(p[key])));
            }
            if (typeof p.remainingQuota === 'number') {
              p.remainingQuota = Math.min(1000000000, Math.max(0, Math.floor(p.remainingQuota)));
              if (typeof p.quota === 'number') p.remainingQuota = Math.min(p.remainingQuota, p.quota);
            } else if (typeof p.quota === 'number') {
              // Baris parsial tanpa remainingQuota: isi turunan di
              // sumber sync, bukan hanya Pricing. Permukaan lain
              // (checkout/register) yang membaca remainingQuota null
              // sebelumnya mengira kuota tanpa batas padahal habis.
              p.remainingQuota = Math.max(0, p.quota
                - (typeof p.soldCount === 'number' ? p.soldCount : 0)
                - (typeof p.reservedCount === 'number' ? p.reservedCount : 0));
            }
            // sortOrder raksasa berlawanan tanda membuat sa-sb overflow
            // jadi NaN dan urutan kartu acak: jepit ke rentang urutan wajar.
            if (typeof p.sortOrder === 'number') p.sortOrder = Math.min(1000000, Math.max(-1000000, p.sortOrder));
            for (const key of ['popular', 'isActive', 'available']) {
              const b = bool(p[key]);
              if (b !== undefined) p[key] = b; else delete p[key];
            }
            // available=true yang bertentangan dengan isActive=false/
            // kuota habis tidak boleh menang di permukaan yang hanya
            // membaca available: samakan di sumber sync.
            if (p.isActive === false
              || (typeof p.quota === 'number' && p.quota < 1)
              || (typeof p.remainingQuota === 'number' && p.remainingQuota < 1)) {
              p.available = false;
            }
            // Teks/fitur non-string dari baris parsial tidak boleh crash
            // permukaan lain (checkout/artikel) yang tidak se-defensif Pricing.
            const textCaps: Record<string, number> = { name: 80, badge: 60, durationLabel: 80, durationShort: 40, discountText: 80, tagline: 300 };
            for (const key of Object.keys(textCaps)) {
              // Teks admin raksasa (salin-tempel) tidak boleh menggeser
              // kartu/checkout atau membekukan render permukaan lain.
              p[key] = typeof p[key] === 'string' ? [...stripInvisibleChars(p[key]).trim()].slice(0, textCaps[key]).join('') : '';
            }
            if (!p.name) p.name = p.id;
            // Label durasi teks bawaan ("30 Hari"/"Aktif 30 Hari"/"24 Jam")
            // bisa basi bila admin mengubah durationDays/durationHours
            // realtime tanpa mengedit teksnya: kartu menjanjikan durasi
            // lama padahal masa aktif mengikuti angka. Samakan angka pada
            // pola bawaan persis; teks custom admin lain tidak disentuh.
            const planHours = typeof p.durationHours === 'number' ? p.durationHours : p.durationDays * 24;
            const fmtDur = (n: number) => String(Math.round(n * 10000) / 10000).replace('.', ',');
            const daysText = fmtDur(p.durationDays);
            const hoursText = fmtDur(planHours);
            const planMonths = Math.max(1, Math.round(p.durationDays / 30));
            // Label Bulan/Tahun bawaan ("6 Bulan", "Aktif 1 Tahun")
            // sebelumnya tidak disamakan: admin mengubah durationDays
            // realtime (180 -> 90) membuat kartu tetap menjanjikan
            // durasi lama. Satuan dipertahankan hanya bila durasi
            // memang setara; selain itu jatuh ke Hari yang presisi.
            const planYears = Math.round(p.durationDays / 365);
            const cleanMonths = Math.abs(p.durationDays - planMonths * 30) <= 5;
            const cleanYears = planYears >= 1 && Math.abs(p.durationDays - planYears * 365) <= 5;
            let monthLabel = cleanMonths ? `${planMonths} Bulan`
              : cleanYears ? `${planYears} Tahun` : `${daysText} Hari`;
            let yearLabel = cleanYears ? `${planYears} Tahun` : monthLabel;
            // Label desimal bawaan ("1,5 Hari"/"2,5 Jam"/"1,5 Bulan")
            // sebelumnya tidak cocok pola bilangan bulat: admin mengubah
            // durasi realtime membuat label desimal lama tetap tampil.
            // Angka hari juga memakai daysText (koma desimal Indonesia),
            // bukan durationDays mentah bertitik ("1.5 Hari").
            // Label Menit bawaan ("90 Menit"/"Aktif 90 Menit") sebelumnya
            // tidak disamakan: admin mengubah durationHours realtime
            // membuat kartu tetap menjanjikan menit lama. Di atas
            // 2 jam label menit jadi ribuan ("2160 Menit"), jatuh ke Jam.
            const minutesTotal = Math.round(planHours * 60);
            // Jam bulat kelipatan hari di atas 48 jam sebelumnya jadi
            // "720 Jam"/"4320 Jam" di badge/fitur bila admin mengubah
            // durasi trial/paket custom realtime: sebut Hari presisi.
            const shortHoursLabel = planHours >= 48 && planHours % 24 === 0 ? `${fmtDur(planHours / 24)} Hari`
              : Number.isInteger(planHours) ? `${hoursText} Jam`
              : minutesTotal >= 120 ? `${hoursText} Jam`
              : minutesTotal === 60 ? '1 Jam' : `${minutesTotal} Menit`;
            // Durasi di bawah sehari jangan tampil "0,5 Hari" di
            // badge/nama/fitur: bahasa awamnya "12 Jam"/"90 Menit",
            // selaras label Jam/Menit yang sudah disamakan di atas.
            const dayLabel = p.durationDays < 1 ? shortHoursLabel : `${daysText} Hari`;
            if (p.durationDays < 1) { monthLabel = shortHoursLabel; yearLabel = shortHoursLabel; }
            const syncDurationText = (s: string) => s
              .replace(/^(\d+(?:[.,]\d+)?) Menit$/i, shortHoursLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) Menit$/i, `Aktif ${shortHoursLabel}`)
              .replace(/^Aktif selama (\d+(?:[.,]\d+)?) (?:Menit|Jam)$/i, `Aktif selama ${shortHoursLabel}`)
              .replace(/^Aktif selama (\d+(?:[.,]\d+)?) Hari$/i, `Aktif selama ${dayLabel}`)
              .replace(/^Aktif selama (\d+(?:[.,]\d+)?) Bulan$/i, `Aktif selama ${monthLabel}`)
              .replace(/^Aktif selama (\d+(?:[.,]\d+)?) Tahun$/i, `Aktif selama ${yearLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) Hari$/i, dayLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) Hari$/i, `Aktif ${dayLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) Jam$/i, shortHoursLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) Jam$/i, `Aktif ${shortHoursLabel}`)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) (?:menit|jam|hari) sejak (?:email terdaftar|pendaftaran|pembayaran)$/i, (_m: string) => `Aktif ${shortHoursLabel.toLowerCase()} sejak ${/pembayaran/i.test(_m) ? 'pembayaran' : /pendaftaran/i.test(_m) ? 'pendaftaran' : 'email terdaftar'}`)
              .replace(/^(\d+(?:[.,]\d+)?) Bulan$/i, monthLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) Bulan$/i, `Aktif ${monthLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) Tahun$/i, yearLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) Tahun$/i, `Aktif ${yearLabel}`)
              // Label kata/singkatan ("Sebulan"/"Setahun"/"Seminggu"/
              // "6 bln"/"1 thn") sebelumnya tidak disamakan: admin
              // mengubah durationDays realtime membuat kartu tetap
              // menjanjikan durasi lama.
              .replace(/^Sebulan$/i, monthLabel)
              .replace(/^Aktif sebulan$/i, `Aktif ${monthLabel}`)
              .replace(/^Aktif selama sebulan$/i, `Aktif selama ${monthLabel}`)
              .replace(/^Setahun$/i, yearLabel)
              .replace(/^Aktif setahun$/i, `Aktif ${yearLabel}`)
              .replace(/^Aktif selama setahun$/i, `Aktif selama ${yearLabel}`)
              .replace(/^Seminggu$/i, dayLabel)
              .replace(/^Aktif seminggu$/i, `Aktif ${dayLabel}`)
              .replace(/^Aktif selama seminggu$/i, `Aktif selama ${dayLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) bln$/i, monthLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) bln$/i, `Aktif ${monthLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) thn$/i, yearLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) thn$/i, `Aktif ${yearLabel}`)
              // Kata durasi lain ("Sehari"/"Sejam"/"Setengah Tahun"/
              // "Semester"/"Triwulan") dan singkatan hr/jm/mnt/bl/th
              // sebelumnya tetap menjanjikan durasi lama sesudah admin
              // mengubah durationDays/durationHours realtime.
              .replace(/^Sehari$/i, dayLabel)
              .replace(/^Aktif sehari$/i, `Aktif ${dayLabel}`)
              .replace(/^Aktif selama sehari$/i, `Aktif selama ${dayLabel}`)
              .replace(/^Sejam$/i, shortHoursLabel)
              .replace(/^Aktif sejam$/i, `Aktif ${shortHoursLabel}`)
              .replace(/^Aktif selama sejam$/i, `Aktif selama ${shortHoursLabel}`)
              .replace(/^(?:Setengah Tahun|Semester|Triwulan|Kuartal)$/i, monthLabel)
              .replace(/^Aktif (?:setengah tahun|semester|triwulan|kuartal)$/i, `Aktif ${monthLabel}`)
              .replace(/^Aktif selama (?:setengah tahun|semester|triwulan|kuartal)$/i, `Aktif selama ${monthLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) hr$/i, dayLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) hr$/i, `Aktif ${dayLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) jm$/i, shortHoursLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) jm$/i, `Aktif ${shortHoursLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) mnt$/i, shortHoursLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) mnt$/i, `Aktif ${shortHoursLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) bl$/i, monthLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) bl$/i, `Aktif ${monthLabel}`)
              .replace(/^(\d+(?:[.,]\d+)?) th$/i, yearLabel)
              .replace(/^Aktif (\d+(?:[.,]\d+)?) th$/i, `Aktif ${yearLabel}`);
            p.durationShort = syncDurationText(p.durationShort);
            p.durationLabel = syncDurationText(p.durationLabel);
            // Badge/tagline/fitur bawaan juga menjanjikan durasi dan
            // harga per bulan ("Uji Coba 24 Jam", "selama 180 hari",
            // "sekitar Rp29.083 per bulan"): admin mengubah
            // durationDays/durationHours/harga realtime tanpa mengedit
            // teksnya membuat kartu menjanjikan angka lama yang beda
            // dari masa aktif/tagihan sebenarnya. Samakan hanya pola
            // kalimat bawaan persis; teks custom admin tidak disentuh.
            // Durasi tak bersih (45 hari) sebelumnya dibulatkan jadi
            // "2 bulan" dan harga per bulan dibagi 2, padahal masa aktif
            // hanya 1,5 bulan: tagline menjanjikan lebih lama dan lebih
            // murah dari sebenarnya. Durasi bersih (180/365 hari) tetap
            // memakai hitungan bulan lama; selain itu sebut hari presisi
            // dan ekuivalen per 30 hari.
            const perMonth = `Rp${Math.round(cleanMonths ? p.price / planMonths : (p.price * 30) / p.durationDays).toLocaleString('id-ID')}`;
            const syncDefaultCopy = (s: string) => s
              .replace(/^Uji Coba (?:Gratis )?\d+(?:[.,]\d+)? (?:Jam|Menit|Hari|Bulan|Tahun)$/i, (_m: string) => `Uji Coba ${/gratis/i.test(_m) && p.price === 0 ? 'Gratis ' : ''}${shortHoursLabel}`)
              .replace(/^Uji Coba (?:Gratis )?(?:Sejam|Sehari|Seminggu|Sebulan|Setahun|Setengah Tahun|Semester|Triwulan|Kuartal)$/i, (_m: string) => `Uji Coba ${/gratis/i.test(_m) && p.price === 0 ? 'Gratis ' : ''}${shortHoursLabel}`)
              .replace(/^Akses penuh ke semua fitur selama (?:sejam|sehari|seminggu|sebulan|setahun|setengah tahun|semester|triwulan|kuartal)$/i, (_m: string) => `Akses penuh ke semua fitur selama ${(/sebulan|setengah tahun|semester|triwulan|kuartal/i.test(_m) ? monthLabel : /setahun/i.test(_m) ? yearLabel : /sejam/i.test(_m) ? shortHoursLabel : dayLabel).toLowerCase()}`)
              .replace(/^Aktif \d+(?:[.,]\d+)? (?:menit|jam|hari) sejak (?:email terdaftar|pendaftaran|pembayaran)$/i, (_m: string) => `Aktif ${shortHoursLabel.toLowerCase()} sejak ${/pembayaran/i.test(_m) ? 'pembayaran' : /pendaftaran/i.test(_m) ? 'pendaftaran' : 'email terdaftar'}`)
              .replace(/^Akses penuh ke semua fitur selama \d+(?:[.,]\d+)? hari$/i, `Akses penuh ke semua fitur selama ${dayLabel.toLowerCase()}`)
              .replace(/^Akses penuh ke semua fitur selama \d+(?:[.,]\d+)? bulan$/i, `Akses penuh ke semua fitur selama ${monthLabel.toLowerCase()}`)
              .replace(/^Akses penuh ke semua fitur selama \d+(?:[.,]\d+)? tahun$/i, `Akses penuh ke semua fitur selama ${yearLabel.toLowerCase()}`)
              .replace(/^Akses penuh ke semua fitur selama \d+(?:[.,]\d+)? (?:jam|menit)$/i, `Akses penuh ke semua fitur selama ${shortHoursLabel.toLowerCase()}`)
              .replace(/^Pilihan hemat selama \d+(?:[.,]\d+)? (?:bulan|hari) untuk membangun disiplin keuangan\.$/i, cleanMonths
                ? `Pilihan hemat selama ${planMonths} bulan untuk membangun disiplin keuangan.`
                : `Pilihan hemat selama ${dayLabel.toLowerCase()} untuk membangun disiplin keuangan.`)
              .replace(/^(Nilai terbaik, sekitar )Rp\s?[\d.,]*\d(?:,-)?( per bulan, untuk kendali keuangan penuh\.)$/i, `$1${perMonth}$2`)
              .replace(/^Setara sekitar Rp\s?[\d.,]*\d(?:,-)? per bulan$/i, `Setara sekitar ${perMonth} per bulan`);
            p.badge = syncDefaultCopy(p.badge);
            p.tagline = syncDefaultCopy(p.tagline);
            // Fitur dobel salin-tempel admin dibersihkan di sumber
            // sync, bukan hanya Pricing: checkout/artikel/landing
            // yang membaca SUBSCRIPTION_PLANS ikut bersih.
            p.features = Array.isArray(p.features)
              ? [...new Map(p.features
                  .filter((f: any) => typeof f === 'string' && stripInvisibleChars(f).trim())
                  .map((f: string) => syncDefaultCopy([...stripInvisibleChars(f).trim()].slice(0, 200).join('')))
                  .map((f: string) => [f.toLowerCase(), f] as const)).values()].slice(0, 20)
              : [];
            // Nama paket bawaan juga menjanjikan durasi ("Paket 6 Bulan",
            // "Paket 1 Tahun", "Paket Bulanan"): admin mengubah
            // durationDays realtime tanpa mengganti nama membuat judul
            // kartu, CTA, dan checkout tetap menyebut durasi lama.
            // Samakan hanya pola nama bawaan persis; nama custom utuh.
            if (/^Paket \d+(?:[.,]\d+)? Bulan$/i.test(p.name)) p.name = `Paket ${monthLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? Tahun$/i.test(p.name)) p.name = `Paket ${yearLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? Hari$/i.test(p.name)) p.name = `Paket ${dayLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? (?:Jam|Menit)$/i.test(p.name)) p.name = `Paket ${shortHoursLabel}`;
            else if (/^Paket Bulanan$/i.test(p.name) && Math.abs(p.durationDays - 30) > 5) p.name = `Paket ${monthLabel}`;
            else if (/^Paket Tahunan$/i.test(p.name) && Math.abs(p.durationDays - 365) > 5) p.name = `Paket ${yearLabel}`;
            else if (/^Paket Semesteran$/i.test(p.name) && Math.abs(p.durationDays - 180) > 5) p.name = `Paket ${monthLabel}`;
            else if (/^Paket Mingguan$/i.test(p.name) && Math.abs(p.durationDays - 7) > 1) p.name = `Paket ${dayLabel}`;
            else if (/^Paket Sebulan$/i.test(p.name) && Math.abs(p.durationDays - 30) > 5) p.name = `Paket ${monthLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? bln$/i.test(p.name)) p.name = `Paket ${monthLabel}`;
            else if (/^Paket Setahun$/i.test(p.name) && Math.abs(p.durationDays - 365) > 5) p.name = `Paket ${yearLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? thn$/i.test(p.name)) p.name = `Paket ${yearLabel}`;
            else if (/^Paket Seminggu$/i.test(p.name) && Math.abs(p.durationDays - 7) > 1) p.name = `Paket ${dayLabel}`;
            else if (/^Paket Sehari$/i.test(p.name) && Math.abs(planHours - 24) > 1) p.name = `Paket ${dayLabel}`;
            else if (/^Paket Sejam$/i.test(p.name) && Math.abs(planHours - 1) > 0.1) p.name = `Paket ${shortHoursLabel}`;
            else if (/^Paket (?:Setengah Tahun|Semester)$/i.test(p.name) && Math.abs(p.durationDays - 180) > 5) p.name = `Paket ${monthLabel}`;
            else if (/^Paket (?:Triwulan|Kuartal)$/i.test(p.name) && Math.abs(p.durationDays - 90) > 5) p.name = `Paket ${monthLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? hr$/i.test(p.name)) p.name = `Paket ${dayLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? (?:jm|mnt)$/i.test(p.name)) p.name = `Paket ${shortHoursLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? bl$/i.test(p.name)) p.name = `Paket ${monthLabel}`;
            else if (/^Paket \d+(?:[.,]\d+)? th$/i.test(p.name)) p.name = `Paket ${yearLabel}`;
            // Admin bisa memberi harga pada trial realtime: copy bawaan
            // "Gratis" di nama/tagline/fitur tidak boleh tetap menjanjikan
            // gratis di kartu/checkout padahal harga tampil > Rp0 (guard
            // trialFree di Pricing hanya menutup subtitle/CTA). Hanya
            // kalimat bawaan persis yang diganti; teks custom admin utuh.
            if (p.id === 'free_trial' && p.price > 0) {
              if (/^Uji Coba Gratis$/i.test(p.name)) p.name = 'Uji Coba';
              p.badge = p.badge.replace(/^Uji Coba Gratis /i, 'Uji Coba ');
              p.tagline = p.tagline.replace(
                /^Coba semua fitur gratis, tanpa komitmen dan tanpa kartu kredit\.$/i,
                'Coba semua fitur, tanpa komitmen dan tanpa kartu kredit.',
              );
              p.features = p.features.map((f: string) => f.replace(
                /^Gratis, tanpa biaya tersembunyi$/i,
                'Tanpa biaya tersembunyi',
              ));
            }
            return { p, index };
          })
          // Urutan tampil ikut sortOrder admin realtime; baris tanpa
          // sortOrder mempertahankan urutan server di belakang.
          .sort((a: any, b: any) => {
            const sa = typeof a.p.sortOrder === 'number' ? a.p.sortOrder : Number.POSITIVE_INFINITY;
            const sb = typeof b.p.sortOrder === 'number' ? b.p.sortOrder : Number.POSITIVE_INFINITY;
            return sa - sb || a.index - b.index;
          })
          .map(({ p }: any) => p)
      : [];
    // Respons basi (updatedAt lebih lama dari yang sudah tampil) diabaikan.
    // updatedAt hilang/rusak tidak boleh mereset penanda basi ke ''.
    // updatedAt ber-zero-width/fullwidth sebelumnya tidak terparse:
    // penanda basi dilewati, respons lama bisa menimpa harga baru.
    // updatedAt hanya per baris (tanpa penanda atas) sebelumnya
    // diabaikan: respons lama bisa menimpa harga baru tanpa terdeteksi
    // basi. Ambil yang terbaru dari penanda atas + semua baris.
    const rowUpdatedAts = Array.isArray(data?.data)
      ? data.data.map((r: any) => r?.updatedAt).filter((v: any) => v !== undefined && v !== null)
      : [];
    const incomingCandidates = [data?.updatedAt, ...rowUpdatedAts]
      .filter((v: any) => v !== undefined && v !== null)
      .map((v: any) => typeof v === 'string' ? stripInvisibleChars(v) : v);
    const candidateMs = (x: any): number => typeof x === 'number' && Number.isFinite(x) && x > 0
      ? (x < 1e11 ? x * 1000 : x)
      : typeof x === 'string' && /^\d+(?:\.\d+)?$/.test(x.trim())
        ? (Number(x) < 1e11 ? Number(x) * 1000 : Number(x))
        : typeof x === 'string' ? Date.parse(x) : NaN;
    // Satu baris ber-updatedAt jauh masa depan sebelumnya menang
    // sebagai kandidat terbaru lalu seluruh penanda dibuang, padahal
    // baris lain membawa updatedAt sah: saring masa depan dulu.
    const incomingMs = incomingCandidates
      .map(candidateMs)
      .filter((ms: number) => Number.isFinite(ms) && ms > 0 && ms <= Date.now() + 7 * 24 * 60 * 60 * 1000)
      .reduce((best: number, ms: number) => Math.max(best, ms), 0);
    // Timestamp raksasa (> batas Date) sebelumnya membuat
    // toISOString() melempar dan seluruh sync harga gagal; timestamp
    // jauh masa depan (jam server salah) meracuni penanda basi
    // sehingga update harga sah berikutnya selalu dianggap basi.
    // Barisnya tetap diterima, hanya penandanya yang diabaikan.
    // Penanda masa depan (jam server/baris admin maju beberapa hari)
    // tidak boleh disimpan apa adanya: sync sah berikutnya berstempel
    // sekarang akan selalu dianggap basi dan harga membeku sampai
    // tanggal masa depan itu lewat. Jepit penanda ke sekarang + 5
    // menit toleransi beda jam; barisnya tetap diterima.
    const incomingAt = Number.isFinite(incomingMs) && incomingMs > 0
      ? new Date(Math.min(incomingMs, Date.now() + 5 * 60 * 1000)).toISOString() : '';
    // Bandingkan epoch, bukan string: ISO ber-offset zona berbeda
    // ("+07:00" vs "Z") urutan leksikografisnya bisa terbalik.
    const stale = incomingAt && pricingUpdatedAt
      && Date.parse(incomingAt) < Date.parse(pricingUpdatedAt);
    // Server sukses dengan daftar kosong = admin menghapus semua paket:
    // kartu fallback lama tidak boleh tetap tampil/bisa dipilih. Baris
    // ada tetapi semua rusak tetap mempertahankan fallback (bukan kosong).
    const serverEmpty = pricingOk && Array.isArray(data.data) && data.data.length === 0;
    if ((rows.length > 0 || serverEmpty) && !stale) {
      data.data = rows;
      pricingSummary = data.summary && typeof data.summary === 'object' && !Array.isArray(data.summary) ? data.summary : null;
      if (incomingAt) pricingUpdatedAt = incomingAt;
      // Ganti isi array yang sama: harga/nama/fitur/kuota dari Supabase,
      // termasuk paket custom admin dan paket nonaktif/habis.
      SUBSCRIPTION_PLANS.length = 0;
      SUBSCRIPTION_PLANS.push(...data.data);
      // Recompute strikethrough + discount from the synced monthly price
      // when the admin row omits them, so e.g. an annual price change can
      // never keep showing the old "Hemat 30%" / old original price.
      // Label "Hemat N%" SELALU dihitung ulang dari price/originalPrice
      // terbaru (paket v1, sempat hilang di basis v9); teks promo custom
      // admin non-Hemat dipertahankan.
      const monthly = SUBSCRIPTION_PLANS.find((p) => p.id === 'monthly');
      // Harga coret turunan mengandaikan paket "monthly" benar-benar
      // sekitar 30 hari dan masih bisa dibeli. Admin mengubah durasi
      // monthly realtime (mis. 90 hari) atau menonaktifkannya membuat
      // turunan N x harga monthly mengarang diskon berkali lipat dari
      // pembanding yang tidak ada; dalam keadaan itu jangan karang.
      // Sisa kuota pembanding ikut dihitung turunan: baris parsial
      // tanpa remainingQuota (sync mengisinya null) tetapi quota sudah
      // habis oleh sold+reserved sebelumnya tetap jadi pembanding,
      // jadi harga coret turunan dikarang dari paket yang tidak bisa
      // dibeli lagi (kartu monthly sendiri sudah Tidak Tersedia).
      const monthlyRemaining = !monthly ? null
        : typeof monthly.remainingQuota === 'number' ? monthly.remainingQuota
        : typeof monthly.quota === 'number'
          ? monthly.quota
            - (typeof monthly.soldCount === 'number' && Number.isFinite(monthly.soldCount) ? monthly.soldCount : 0)
            - (typeof monthly.reservedCount === 'number' && Number.isFinite(monthly.reservedCount) ? monthly.reservedCount : 0)
          : null;
      const monthlyIsReference = !!monthly && monthly.price > 0
        && Math.abs(monthly.durationDays - 30) <= 5
        && monthly.isActive !== false && monthly.available !== false
        && !(typeof monthly.quota === 'number' && monthly.quota < 1)
        && !(monthlyRemaining !== null && monthlyRemaining < 1);
      // Hanya satu Paling Populer di sumber sync: baris admin bisa
      // menandai beberapa paket popular sekaligus, Pricing memilih
      // yang pertama tersedia tetapi permukaan lain membaca mentah
      // dan menampilkan semuanya. Yang pertama tersedia menang.
      let popularClaimed = false;
      SUBSCRIPTION_PLANS.forEach((p) => {
        if (p.popular === true) {
          if (popularClaimed || p.isActive === false || p.available === false) p.popular = false;
          else popularClaimed = true;
        }
        if (p.id !== 'free_trial' && p.id !== 'monthly' && monthly && monthlyIsReference && !p.originalPrice && !explicitNoStrikethrough.has(p.id)) {
          const months = Math.round(p.durationDays / 30);
          // Harga coret turunan hanya sah untuk paket multi-bulan yang
          // durasinya memang setara N x paket bulanan (180 hari = 6x30,
          // 365 hari ~ 12x30). Paket custom pendek (7/45 hari) sebelumnya
          // ikut dikarang originalPrice = harga bulanan/2x bulanan,
          // sehingga tampil diskon "Hemat" yang tidak pernah ditetapkan
          // admin dan tidak setara durasinya.
          if (months >= 2 && Math.abs(p.durationDays - months * 30) <= 5) {
            const full = Math.min(999999999999, monthly.price * months);
            if (full > p.price) p.originalPrice = full;
          }
        }
        if (p.originalPrice && p.originalPrice > p.price) {
          // Diskon sangat kecil membulat ke "Hemat 0%" dan diskon
          // 99,6% ke "Hemat 100%" padahal masih bayar: jepit 1-99
          // selama harga > 0 (100% hanya bila benar Rp0).
          const pct = Math.round((1 - p.price / p.originalPrice) * 100);
          const label = `Hemat ${p.price > 0 ? Math.min(99, Math.max(1, pct)) : 100}%`;
          // Label berimbuhan kata ("Hemat 32% minggu ini"), huruf kecil
          // ("hemat 32%"), atau persen desimal ("Hemat 32,5%") sebelumnya
          // lolos regex persis sehingga persen lama tetap tampil sesudah
          // admin mengubah harga realtime. Ganti persennya di tempat,
          // kata promo custom admin dipertahankan.
          const pctLabel = () => /(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|harga\s+turun|save|\bsale\b|\bclearance\b|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))/gi;
          // Bentuk per-bulan lain ("sebulan"/"tiap bulan"/
          // "per-bulan"/"monthly") dan singkatan "99k" sebelumnya
          // lolos guard selaras Pricing fallback.
          // Diskon nominal ("Hemat Rp99.000"/"Hemat 99 ribu") juga
          // dihitung ulang dari selisih harga coret terbaru, selaras
          // Pricing fallback. Nominal/persen per bulan tidak disentuh:
          // itu ekuivalen bulanan, bukan total selisih harga coret.
          const rpLabel = () => /(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|harga\s+turun|save|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))/gi;
          const rpText = `Hemat Rp${(p.originalPrice - p.price).toLocaleString('id-ID')}`;
          const syncDiscount = (s: string) => s.replace(pctLabel(), label).replace(rpLabel(), rpText);
          if (!p.discountText) p.discountText = label;
          else p.discountText = syncDiscount(p.discountText);
          p.badge = syncDiscount(p.badge || '');
          // Persen basi di nama paket ("Paket Hemat 32%") ikut dihitung
          // ulang: judul kartu/CTA/checkout tidak boleh beda dari chip.
          p.name = syncDiscount(p.name || '');
          // Persen basi yang sama di tagline/fitur ikut dihitung ulang.
          p.tagline = syncDiscount(p.tagline || '');
          if (Array.isArray(p.features)) p.features = p.features.map((f: string) => syncDiscount(f));
        } else {
          delete p.originalPrice;
          // Harga coret hilang: frasa Hemat basi ikut dibuang dari teks
          // berimbuhan kata, sisa promo custom tetap tampil.
          const hematPattern = () => /(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|harga\s+turun|save|\bsale\b|\bclearance\b|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|harga\s+turun|save|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))/gi;
          const stripHemat = (s: string) => hematPattern().test(s)
            ? s.replace(hematPattern(), '').replace(/\s{2,}/g, ' ').replace(/^[\s\-–—:(\[]+|[\s\-–—:)\]]+$/g, '').trim() : s;
          p.discountText = stripHemat(p.discountText || '');
          p.badge = stripHemat(p.badge || '');
          p.name = stripHemat(p.name || '') || p.id;
          p.tagline = stripHemat(p.tagline || '');
          if (Array.isArray(p.features)) p.features = p.features.map((f: string) => stripHemat(f)).filter(Boolean);
        }
      });
      RENEWAL_PLANS.length = 0;
      RENEWAL_PLANS.push(...SUBSCRIPTION_PLANS.filter(p => p.id !== 'free_trial'));
      window.dispatchEvent(new CustomEvent('plans-updated', { detail: data }));
    }
  } catch (err) {
    console.error('Failed to sync plans', err);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    pricingSyncInFlight = false;
  }
  // Realtime ringan: polling 10 detik saat tab terlihat + saat fokus.
  if (!pricingPollingStarted && typeof window !== 'undefined') {
    pricingPollingStarted = true;
    window.setInterval(() => { if (!document.hidden) void syncSubscriptionPlans(); }, 10000);
    window.addEventListener('focus', () => void syncSubscriptionPlans());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncSubscriptionPlans(); });
  }
};

// Re-render hook for any surface that displays plan prices. Without a
// listener, a page mounted before the boot sync resolves keeps showing the
// hardcoded fallback prices while checkout (which re-syncs) shows the live
// admin prices — the pricing/checkout divergence. Call in Pricing,
// Checkout, AffiliateArticle, ProLanding, renewal UI.
export const useSubscriptionPlansVersion = (): number => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1);
    window.addEventListener('plans-updated', onUpdate);
    void syncSubscriptionPlans();
    return () => window.removeEventListener('plans-updated', onUpdate);
  }, []);
  return version;
};

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free_trial',
    name: 'Uji Coba Gratis',
    badge: 'Uji Coba 24 Jam',
    durationLabel: 'Aktif 24 jam sejak email terdaftar',
    durationShort: '24 Jam',
    durationDays: 1,
    durationHours: 24,
    price: 0,
    tagline: 'Coba semua fitur gratis, tanpa komitmen dan tanpa kartu kredit.',
    features: [
      'Akses penuh ke semua fitur unggulan',
      'Aktif 24 jam sejak email terdaftar',
      'Anggaran terencana dan banyak dompet',
      'Asisten keuangan AI dan bot Telegram',
      'Gratis, tanpa biaya tersembunyi'
    ]
  },
  {
    id: 'monthly',
    name: 'Paket Bulanan',
    badge: 'Fleksibel',
    durationLabel: 'Aktif 30 Hari',
    durationShort: '30 Hari',
    durationDays: 30,
    price: 49000,
    tagline: 'Pilihan fleksibel per bulan untuk mengelola arus kas pribadi.',
    features: [
      'Akses penuh ke semua fitur selama 30 hari',
      'Konsultasi dengan penasihat keuangan AI',
      'Pencatatan cepat melalui bot Telegram',
      'Sinkronisasi di banyak perangkat',
      'Pembaruan otomatis dan bantuan prioritas'
    ]
  },
  {
    id: 'semi_annual',
    name: 'Paket 6 Bulan',
    badge: 'Hemat 32%',
    discountText: 'Hemat 32%',
    durationLabel: 'Aktif 180 Hari',
    durationShort: '180 Hari',
    durationDays: 180,
    price: 199000,
    originalPrice: 294000,
    tagline: 'Pilihan hemat selama 6 bulan untuk membangun disiplin keuangan.',
    features: [
      'Akses penuh ke semua fitur selama 180 hari',
      'Lebih hemat dibanding paket bulanan',
      'Pelacak investasi saham dan logam mulia',
      'Panduan melunasi utang dari saldo terkecil',
      'Unduh laporan keuangan dalam format Excel dan PDF'
    ]
  },
  {
    id: 'annual',
    name: 'Paket 1 Tahun',
    badge: 'Paling Populer',
    discountText: 'Hemat 41%',
    durationLabel: 'Aktif 365 Hari',
    durationShort: '365 Hari',
    durationDays: 365,
    price: 349000,
    originalPrice: 588000,
    popular: true,
    tagline: 'Nilai terbaik, sekitar Rp29.083 per bulan, untuk kendali keuangan penuh.',
    features: [
      'Akses penuh ke semua fitur selama 365 hari',
      'Setara sekitar Rp29.083 per bulan',
      'Akses prioritas ke fitur AI terbaru',
      'Penyimpanan cadangan cloud tanpa batas',
      'Konsultasi dan bantuan prioritas 24/7'
    ]
  }
];

export const SELECTED_PLAN_KEY = 'pu_selected_plan';

export const saveSelectedPlan = (planId: SubscriptionPlanId): void => {
  try {
    const clean = typeof planId === 'string' ? stripInvisibleChars(planId).trim() : '';
    if (!clean) { localStorage.removeItem(SELECTED_PLAN_KEY); return; }
    const lower = clean.toLowerCase();
    localStorage.setItem(SELECTED_PLAN_KEY,
      ['free_trial', 'monthly', 'semi_annual', 'annual'].includes(lower) ? lower : clean);
  } catch {}
};

export const getSavedSelectedPlan = (): SubscriptionPlanId | null => {
  try {
    const saved = localStorage.getItem(SELECTED_PLAN_KEY) as SubscriptionPlanId | null;
    // Nilai tersimpan berkapital/ber-spasi/zero-width (" Monthly ")
    // adalah paket yang sama, bukan pilihan hilang.
    return saved ? (findPlanById(saved)?.id ?? null) : null;
  } catch { return null; }
};

// Lookup paket kanonis: planId dari URL/storage/server berkapital,
// ber-spasi, atau zero-width ("Monthly", " monthly\u200b") sebelumnya
// tidak ketemu lalu jatuh ke fallback trial 24 jam — masa aktif paket
// berbayar terpotong. Id custom admin tetap peka huruf persis; hanya
// id bawaan yang dikanonikkan huruf kecil, selaras normalisasi sync.
export const findPlanById = (planId: unknown): SubscriptionPlan | undefined => {
  if (typeof planId !== 'string') return undefined;
  const clean = stripInvisibleChars(planId).trim();
  if (!clean) return undefined;
  const lower = clean.toLowerCase();
  const canonical = ['free_trial', 'monthly', 'semi_annual', 'annual'].includes(lower) ? lower : clean;
  // Baris fallback sebelum sync bisa membawa id kotornya sendiri
  // (" Monthly ", "Free_Trial\u200b"): kanonikkan kedua sisi, dan
  // kembalikan id kanonis agar subscription/href tidak menyimpan
  // ejaan kotor. Id custom tetap peka huruf.
  const canonicalOf = (value: unknown): string => {
    if (typeof value !== 'string') return '';
    const c = stripInvisibleChars(value).trim();
    const l = c.toLowerCase();
    return ['free_trial', 'monthly', 'semi_annual', 'annual'].includes(l) ? l : c;
  };
  const found = SUBSCRIPTION_PLANS.find((p) => canonicalOf(p.id) === canonical);
  return found && found.id !== canonical ? { ...found, id: canonical } : found;
};

export const calculateSubscriptionExpiration = (
  planId: SubscriptionPlanId, 
  fromDate: Date = new Date(),
  extendFromExisting?: string // ISO string if extending currently active subscription
): { expiresAt: Date; expiresAtISO: string } => {
  // Daftar paket bisa kosong eksplisit (admin menghapus semua paket
  // realtime) atau paket terurut admin bukan trial di indeks 0:
  // fallback lama crash di plan.id / diam-diam memakai durasi paket
  // pertama. Tanpa paket dikenal, jatuh ke 24 jam saja.
  const plan = findPlanById(planId)
    || findPlanById('free_trial')
    || { id: 'free_trial', durationDays: 1, durationHours: 24 } as SubscriptionPlan;

  // Tanggal mulai rusak (Invalid Date dari pemanggil) sebelumnya
  // membuat expiresAt invalid dan toISOString() melempar RangeError
  // di tengah aktivasi: jatuh ke sekarang.
  let baseTime = fromDate instanceof Date && Number.isFinite(fromDate.getTime())
    ? fromDate.getTime() : Date.now();
  // Basis tahun 9999 dari pemanggil rusak overflow saat ditambah
  // durasi dan toISOString() melempar di tengah aktivasi.
  baseTime = Math.min(baseTime, Date.now() + 8000 * 24 * 60 * 60 * 1000);
  if (extendFromExisting) {
    const rawExtend = stripInvisibleChars(String(extendFromExisting)).trim();
    const existingTime = /^\d+(?:\.\d+)?$/.test(rawExtend)
      ? (Number(rawExtend) < 1e11 ? Number(rawExtend) * 1000 : Number(rawExtend))
      : new Date(rawExtend).getTime();
    // Expiry lama tahun 9999/rusak tidak boleh overflow Date saat
    // ditambah durasi (toISOString melempar di tengah aktivasi).
    if (Number.isFinite(existingTime) && existingTime > baseTime) {
      baseTime = Math.min(existingTime, baseTime + 8000 * 24 * 60 * 60 * 1000);
    }
  }

  let endTime: number;
  // Pertahanan kedua sesudah normalisasi sync: durationHours basi yang
  // tidak setara durationDays pada paket multi-hari tidak boleh
  // memotong/memanjangkan masa aktif dari yang dijanjikan kartu.
  // Cap selaras normalisasi sync (3650 hari): durasi fallback/paket
  // lokal raksasa sebelumnya overflow Date dan toISOString() melempar.
  // Baris fallback sebelum sync bisa membawa durasi string desimal
  // koma/fullwidth ("30", "1,5", "４８"): typeof number saja membuat
  // paket 30 hari jatuh ke 1 hari. Baca desimal polos saja, hex/
  // notasi ilmiah tetap ditolak.
  const durNum = (v: unknown): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    const t = stripInvisibleChars(v).trim();
    return /^[+-]?\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null;
  };
  const rawPlanDays = durNum(plan.durationDays);
  const planDays = rawPlanDays !== null && rawPlanDays > 0
    ? Math.min(3650, Math.max(1 / 1440, rawPlanDays)) : 1;
  const rawPlanHours = durNum(plan.durationHours);
  const planHours = rawPlanHours !== null && rawPlanHours > 0
    ? Math.min(3650 * 24, Math.max(1 / 60, rawPlanHours)) : null;
  const hoursUsable = planHours !== null && (plan.id === 'free_trial'
    || (planDays <= 2 ? planHours <= Math.max(48, planDays * 24) : Math.abs(planHours - planDays * 24) < 1e-9));
  if (hoursUsable) {
    endTime = baseTime + (planHours as number) * 60 * 60 * 1000;
  } else {
    // Trial admin realtime bisa 12 jam/7 hari lewat durationDays saja
    // tanpa durationHours: sebelumnya dipaksa 24 jam, beda dari kartu.
    // planDays bawaan 1 hari tetap memberi trial 24 jam lama.
    endTime = baseTime + planDays * 24 * 60 * 60 * 1000;
  }

  const expiresAt = new Date(endTime);
  return {
    expiresAt,
    expiresAtISO: expiresAt.toISOString()
  };
};

// canonicalEmailKey/stripInvisibleChars: satu sumber di utils/auth
// (identitas sesi, profil, state dashboard, bahasa tidak boleh drift).
// Kunci perbandingan invoice: fullwidth/zero-width/kapital-kecil dari
// tautan kembali adalah invoice yang sama, bukan aktivasi baru.
export const invoiceIdKey = (id: unknown): string =>
  stripInvisibleChars(typeof id === 'string' || typeof id === 'number' ? String(id) : '').trim().toUpperCase();

// Baca registry invoice teraktivasi satu inbox, termasuk kunci ejaan
// alias lama se-inbox. Registry kanonis korup ditandai agar tidak
// ditimpa dari nol; registry alias korup dilewati (tidak terbaca,
// membekukan registry kanonis selamanya lebih buruk).
const readActivatedRegistry = (emailKey: string): { keys: Set<string>; canonicalCorrupt: boolean } => {
  const keys = new Set<string>();
  let canonicalCorrupt = false;
  if (!emailKey) return { keys, canonicalCorrupt };
  const registryKey = `auraledger_activated_invoices:${emailKey}`;
  const readOne = (key: string, freezeOnCorrupt: boolean) => {
    try {
      const rawReg = localStorage.getItem(key);
      if (!rawReg) return;
      const parsed = JSON.parse(rawReg);
      if (!Array.isArray(parsed)) { if (freezeOnCorrupt) canonicalCorrupt = true; return; }
      parsed.forEach((x: any) => {
        if (typeof x !== 'string' && typeof x !== 'number') return;
        const k = invoiceIdKey(x);
        if (k) keys.add(k);
      });
    } catch { if (freezeOnCorrupt) canonicalCorrupt = true; }
  };
  readOne(registryKey, true);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.startsWith('auraledger_activated_invoices:') && k !== registryKey &&
          canonicalEmailKey(k.slice('auraledger_activated_invoices:'.length)) === emailKey) {
        readOne(k, false);
      }
    }
  } catch { /* localStorage tidak bisa di-scan: kunci utama tetap dibaca */ }
  return { keys, canonicalCorrupt };
};

const writeActivatedRegistry = (emailKey: string, keys: Set<string>): void => {
  if (!emailKey) return;
  try {
    localStorage.setItem(
      `auraledger_activated_invoices:${emailKey}`,
      JSON.stringify([...keys].slice(0, 2000))
    );
  } catch { /* registry gagal tulis: riwayat tetap jadi bukti */ }
};

// Hanya record yang benar-benar mengaktifkan masa aktif yang memblokir
// aktivasi ulang. Record pending/expired/failed dari sync server untuk
// invoice yang sama tidak boleh membuat pembayaran sahnya tidak pernah
// aktif lokal. Status absen = record lama hasil aktivasi, tetap blokir.
const recordCountsAsActivated = (r: any): boolean => {
  const status = stripInvisibleChars(String(r?.status || '')).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!status) return true;
  return ['paid', 'success', 'successful', 'succeeded', 'free_trial', 'compensation', 'active'].includes(status);
};

// Status subscription/record yang membuktikan aktivasi pernah terjadi
// (termasuk sudah kedaluwarsa) vs terminal negatif/pending yang tidak
// boleh di-seed ke registry maupun ditulis sebagai masa aktif.
const normalizedStatus = (v: unknown): string =>
  stripInvisibleChars(String(v || '')).trim().toLowerCase().replace(/[\s-]+/g, '_');
const statusProvesActivation = (v: unknown): boolean => {
  const status = normalizedStatus(v);
  if (!status) return true; // record lama tanpa status
  return ['paid','success','successful','succeeded','free_trial','compensation','active','expired'].includes(status);
};
// Identitas akun yang sedang masuk TIDAK boleh diambil dari profil
// lokal semata: logout hanya membersihkan sesi/auth, lalu login akun B
// menulis user_id/sesi B tetapi profil lama A masih tertinggal. Profil
// A yang basi dulu membuat dashboard/checkout/sync tetap memakai nama,
// email, dan subscription A. Sesi auth yang belum kedaluwarsa adalah
// sumber identitas; tanpa sesi, user_id email adalah jalur legacy.
// Profil tanpa identitas auth dianggap sisa browser bersama, bukan
// akun yang sedang masuk.
const readRawProfile = (): any | null => {
  try {
    const raw = localStorage.getItem('auraledger_user_profile');
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
};
const currentIdentity = getCurrentAuthIdentity;
// Bukti subscription legacy tanpa ownerEmail memang milik inbox ini:
// profil se-inbox membawa salinan nested yang sama persis, atau
// riwayat pembayaran se-inbox memuat invoice yang sama. Tanpa bukti
// itu baris legacy di browser bersama bisa milik akun sebelumnya.
const legacySubscriptionProof = (sub: any, emailKey: string): boolean => {
  if (!emailKey || !sub || typeof sub !== 'object') return false;
  const sameInstant = (a: unknown, b: unknown): boolean => {
    const am = new Date(String(a || '')).getTime();
    const bm = new Date(String(b || '')).getTime();
    return Number.isFinite(am) && am === bm;
  };
  const profile = readRawProfile();
  const nested = profile?.subscription;
  if (profile && nested && typeof nested === 'object' &&
      canonicalEmailKey(profile.email) === emailKey &&
      nested.planId === sub.planId &&
      sameInstant(nested.expiresAt, sub.expiresAt)) {
    const nestedOwnerRaw = nested.ownerEmail;
    const nestedOwnerPresent = nestedOwnerRaw !== undefined && nestedOwnerRaw !== null &&
      !(typeof nestedOwnerRaw === 'string' && !stripInvisibleChars(nestedOwnerRaw).trim());
    if (!nestedOwnerPresent || canonicalEmailKey(nestedOwnerRaw) === emailKey) {
      const subInvoice = invoiceIdKey(sub.invoiceId);
      const nestedInvoice = invoiceIdKey(nested.invoiceId);
      if ((subInvoice || nestedInvoice)
        ? !!subInvoice && subInvoice === nestedInvoice
        : sameInstant(nested.startDate, sub.startDate)) return true;
    }
  }
  const subInvoice = invoiceIdKey(sub.invoiceId);
  if (!subInvoice) return false;
  try {
    const raw = localStorage.getItem('auraledger_payment_history');
    const history = raw ? JSON.parse(raw) : [];
    return Array.isArray(history) && history.some((r: any) =>
      invoiceIdKey(r?.invoiceId) === subInvoice &&
      canonicalEmailKey(r?.userEmail) === emailKey &&
      recordCountsAsActivated(r));
  } catch { return false; }
};

// Subscription global hanya milik akun ini bila ownerEmail kanonisnya
// sama, atau baris legacy tanpa owner terbukti milik inbox ini.
// ownerEmail yang hadir tetapi rusak BUKAN legacy: dulu canonical ''
// membuatnya dipercaya semua akun.
const subscriptionBelongsTo = (sub: any, emailKey: string, legacyProof = false): boolean => {
  if (!sub || typeof sub !== 'object' || Array.isArray(sub) || !emailKey) return false;
  const ownerRaw = sub.ownerEmail;
  const ownerPresent = ownerRaw !== undefined && ownerRaw !== null &&
    !(typeof ownerRaw === 'string' && !stripInvisibleChars(ownerRaw).trim());
  if (ownerPresent) return canonicalEmailKey(ownerRaw) === emailKey;
  return legacyProof;
};

export const hasUserUsedTrial = (email?: string): boolean => {
  const targetEmail = canonicalEmailKey(email || currentIdentity().email);
  if (!targetEmail) return false;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const usedEmails: string[] = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (Array.isArray(usedEmails) && usedEmails.some((e: any) => canonicalEmailKey(e) === targetEmail)) {
      return true;
    }
  } catch (e) {
    console.error('Error checking trial used emails', e);
  }

  // Also check if current subscription or profile was ever registered or initialized
  try {
    // Hanya planId free_trial yang membuktikan trial terpakai: paket
    // berbayar hasil kupon Rp0 juga ber-price 0 dan tidak boleh
    // memblokir trial. Baris subscription lokal tidak membawa email,
    // jadi hanya dipercaya bila profil lokal memang milik email ini
    // (browser bersama: trial akun A tidak memblokir akun B; keputusan
    // akhir tetap server saat claim).
    const rawProfile = localStorage.getItem('auraledger_user_profile');
    const prof: UserProfile | null = rawProfile ? JSON.parse(rawProfile) : null;
    const profileIsTarget = !!prof && canonicalEmailKey(prof.email) === targetEmail;
    if (profileIsTarget && stripInvisibleChars(String(prof!.subscription?.planId || '')).trim().toLowerCase() === 'free_trial') {
      return true;
    }
    if (profileIsTarget) {
      const rawSub = localStorage.getItem('auraledger_subscription');
      if (rawSub) {
        const sub: UserSubscription = JSON.parse(rawSub);
        if (stripInvisibleChars(String(sub.planId || '')).trim().toLowerCase() === 'free_trial' && subscriptionBelongsTo(sub, targetEmail, legacySubscriptionProof(sub, targetEmail))) return true;
      }
    }
  } catch (e) {
    console.error('Error checking trial in local storage', e);
  }

  return false;
};

export const markTrialAsUsed = (email: string): void => {
  const targetEmail = canonicalEmailKey(email);
  if (!targetEmail) return;

  try {
    const usedEmailsRaw = localStorage.getItem('auraledger_trial_used_emails');
    const parsedUsed = usedEmailsRaw ? JSON.parse(usedEmailsRaw) : [];
    if (!Array.isArray(parsedUsed)) return; // korup: jangan timpa dari nol
    const usedEmails = [...new Set(parsedUsed.map((e: any) => canonicalEmailKey(e)).filter(Boolean))];
    if (!usedEmails.includes(targetEmail)) usedEmails.push(targetEmail);
    localStorage.setItem('auraledger_trial_used_emails', JSON.stringify(usedEmails.slice(-2000)));
  } catch (e) {
    console.error('Error saving trial used email', e);
  }
};

// Available plans for renewal/upgrade (strictly paid plans, no trial)
export const RENEWAL_PLANS: SubscriptionPlan[] = SUBSCRIPTION_PLANS.filter(p => stripInvisibleChars(String(p.id || '')).trim().toLowerCase() !== 'free_trial');

// Terapkan langganan versi server ke salinan lokal. Server yang
// menentukan plan, harga, dan masa berlaku; client hanya menampilkan.
export const applyServerSubscription = (serverSub: any): UserSubscription | null => {
  const plan = findPlanById(serverSub?.planId);
  if (!serverSub || typeof serverSub !== 'object' || !plan) return null;
  // Expiry rusak/jauh masa depan bukan masa aktif yang bisa dipercaya
  // (selaras validasi syncUserSubscriptionFromServer): sebelumnya
  // baris korup tetap ditulis lokal dan tampil kedaluwarsa/aktif palsu.
  const parseInstant = (v: any): number => {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
    if (typeof v !== 'string' || !stripInvisibleChars(v).trim()) return NaN;
    const raw = stripInvisibleChars(v).trim();
    return /^\d+(?:\.\d+)?$/.test(raw)
      ? (Number(raw) < 1e11 ? Number(raw) * 1000 : Number(raw))
      : new Date(raw).getTime();
  };
  const expiryMs = parseInstant(serverSub.expiresAt);
  if (!Number.isFinite(expiryMs) || expiryMs <= 0
    || expiryMs > Date.now() + 8000 * 24 * 60 * 60 * 1000) return null;
  // Status terminal negatif (refund/batal/gagal/pending) dengan expiry
  // masa depan bukan masa aktif: syncUserSubscriptionFromServer sudah
  // menolaknya, jalur apply ini sebelumnya tetap menulis status active.
  const rawStatus = normalizedStatus(serverSub.status);
  if (['refund','refunded','cancel','cancelled','canceled','pending','failed','failure','void','voided','chargeback','suspended','rejected','denied'].includes(rawStatus)) return null;
  const startMs = parseInstant(serverSub.startDate);
  // Harga/durasi string format Indonesia ("49.000") sebelumnya
  // Number() jadi 49, boolean jadi 1, teks rusak jadi NaN tersimpan.
  const plainNum = (v: any): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    let s = stripInvisibleChars(v).trim().replace(/^(?:rp|idr)\.?\s*/i, '').replace(/\s*(?:idr|rupiah)\.?$/i, '').replace(/,-$/, '').replace(/^([+-])\s+/, '$1').replace(/(\d)_(?=\d)/g, '$1');
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(s)) s = s.replace(/[.\s]/g, '').replace(',', '.');
    else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    return /^[+-]?\d+(?:\.\d+)?$/.test(s) ? Number(s) : null;
  };
  const priceRaw = plainNum(serverSub.price);
  const daysRaw = plainNum(serverSub.durationDays);
  const hoursRaw = plainNum(serverSub.durationHours);
  const identity = currentIdentity();
  const subscription: UserSubscription = {
    planId: plan.id,
    planName: typeof serverSub.planName === 'string' && stripInvisibleChars(serverSub.planName).trim()
      ? [...stripInvisibleChars(serverSub.planName).trim()].slice(0, 80).join('') : plan.name,
    // Harga positif di bawah Rp0,5 tidak membulat jadi gratis.
    price: (() => {
      const raw = priceRaw !== null && priceRaw >= 0 ? priceRaw : plainNum(plan.price);
      return raw !== null && raw > 0 ? Math.min(999999999999, Math.max(1, Math.round(raw))) : 0;
    })(),
    durationDays: (() => {
      const raw = daysRaw !== null && daysRaw > 0 ? daysRaw : plainNum(plan.durationDays);
      return raw !== null && raw > 0 ? Math.min(3650, Math.max(1 / 1440, raw)) : 1;
    })(),
    // durationHours basi pada paket multi-hari (monthly + 24 jam)
    // tidak boleh ikut tersimpan lalu memotong masa aktif di
    // permukaan yang membacanya mentah; selaras normalisasi sync.
    durationHours: (() => {
      const rawDays = daysRaw !== null && daysRaw > 0 ? daysRaw : plainNum(plan.durationDays);
      const days = rawDays !== null && rawDays > 0 ? Math.min(3650, Math.max(1 / 1440, rawDays)) : 1;
      const rawHours = hoursRaw !== null && hoursRaw > 0 ? hoursRaw : plainNum(plan.durationHours);
      const hours = rawHours !== null && rawHours > 0
        ? Math.min(3650 * 24, Math.max(1 / 60, rawHours)) : undefined;
      if (typeof hours !== 'number') return undefined;
      return plan.id === 'free_trial' || (days <= 2 ? hours <= Math.max(48, days * 24) : Math.abs(hours - days * 24) < 1e-9)
        ? hours : undefined;
    })(),
    // startDate raksasa (> batas Date) sebelumnya membuat
    // toISOString() melempar RangeError; start sesudah expiry juga
    // baris korup. Keduanya jatuh ke sekarang.
    startDate: Number.isFinite(startMs) && startMs > 0 && startMs <= expiryMs
      && startMs <= Date.now() + 8000 * 24 * 60 * 60 * 1000
      ? new Date(startMs).toISOString() : new Date().toISOString(),
    expiresAt: new Date(expiryMs).toISOString(),
    status: expiryMs > Date.now() ? 'active' : 'expired',
    paymentMethod: typeof serverSub.paymentMethod === 'string' && stripInvisibleChars(serverSub.paymentMethod).trim()
      ? [...stripInvisibleChars(serverSub.paymentMethod).trim()].slice(0, 80).join('') : undefined,
    invoiceId: typeof serverSub.invoiceId === 'string' && stripInvisibleChars(serverSub.invoiceId).trim()
      ? [...stripInvisibleChars(serverSub.invoiceId).trim()].slice(0, 120).join('') : undefined,
    // Tanpa ownerEmail baris global ini bisa dianggap milik akun lain
    // (atau tidak milik siapa pun) di browser bersama.
    ownerEmail: identity.email || undefined,
  };
  try { localStorage.setItem('auraledger_subscription', JSON.stringify(subscription)); } catch { /* mode privat */ }
  try {
    const raw = localStorage.getItem('auraledger_user_profile');
    if (raw) {
      const profile = JSON.parse(raw);
      // Profil akun lain di browser bersama tidak ditimpa langganan ini.
      if (profile && typeof profile === 'object' && !Array.isArray(profile)
        && (!identity.key || canonicalEmailKey(profile.email) === identity.key)) {
        profile.subscription = subscription;
        localStorage.setItem('auraledger_user_profile', JSON.stringify(profile));
      }
    }
  } catch { /* profil lokal belum ada */ }
  if (subscription.planId === 'free_trial') {
    let email = identity.email;
    if (!email) { try { email = localStorage.getItem('auraledger_user_id') || ''; } catch { email = ''; } }
    if (email) markTrialAsUsed(email);
  }
  return subscription;
};

// Klaim trial 24 jam ke server: sekali per email, jam server.
export const claimTrialFromServer = async (
  email: string,
  name?: string,
  city?: string
): Promise<{ ok: boolean; subscription: UserSubscription | null; error?: string; code?: string }> => {
  const cleanEmail = typeof email === 'string' ? stripInvisibleChars(email).trim().toLowerCase().replace(/\.+$/, '') : '';
  if (!cleanEmail) return { ok: false, subscription: null, error: 'Email belum terisi untuk mengaktifkan uji coba gratis.' };
  // Fetch macet tanpa timeout membuat tombol klaim loading selamanya.
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    const res = await fetch('/api/user/trial/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
      body: JSON.stringify({
        email: cleanEmail,
        name: typeof name === 'string' ? [...stripInvisibleChars(name).trim()].slice(0, 100).join('') || undefined : undefined,
        city: typeof city === 'string' ? [...stripInvisibleChars(city).trim()].slice(0, 100).join('') || undefined : undefined,
      }),
      signal: controller?.signal,
    });
    const data = await safeParseJson(res);
    // Hanya respons sukses persis yang boleh menerapkan langganan:
    // sebelumnya payload gagal yang membawa subscription tetap ditulis
    // lokal, dan success string "false" (truthy) dianggap berhasil.
    const subscription = res.ok && data?.success === true
      ? applyServerSubscription(data?.subscription) : null;
    if (subscription) return { ok: true, subscription };
    return {
      ok: false,
      subscription: null,
      error: typeof data?.error === 'string' && stripInvisibleChars(data.error).trim()
        ? [...stripInvisibleChars(data.error).trim()].slice(0, 300).join('')
        : 'Uji coba gratis belum bisa diaktifkan.',
      code: typeof data?.code === 'string' && stripInvisibleChars(data.code).trim()
        ? [...stripInvisibleChars(data.code).trim()].slice(0, 80).join('') : undefined,
    };
  } catch {
    return { ok: false, subscription: null, error: 'Gagal terhubung ke server untuk mengaktifkan uji coba gratis.' };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

export const saveUserRegistration = (
  name: string,
  email: string,
  planId: SubscriptionPlanId,
  city?: string,
  serverSubscription?: UserSubscription | null
): UserProfile => {
  // Daftar paket bisa kosong eksplisit (admin menghapus semua paket
  // realtime): fallback [0] sebelumnya crash di plan.id.
  const plan = findPlanById(planId) || findPlanById('free_trial')
    || { id: 'free_trial', name: 'Uji Coba Gratis', durationLabel: '', durationShort: '',
      durationDays: 1, durationHours: 24, price: 0, tagline: '', features: [] } as SubscriptionPlan;
  const now = new Date();
  const cleanEmail = stripInvisibleChars(String(email || '')).trim().toLowerCase().replace(/\.+$/, '');

  // Pendaftaran tidak pernah mengaktifkan paket sendiri: trial aktif
  // hanya dari klaim server, paket berbayar hanya callback pembayaran
  // terverifikasi. Tanpa langganan server, statusnya kedaluwarsa
  // sampai checkout/klaim selesai.
  const subscription: UserSubscription = serverSubscription || {
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    durationDays: plan.durationDays,
    durationHours: plan.durationHours,
    startDate: now.toISOString(),
    expiresAt: now.toISOString(),
    status: 'expired',
    ownerEmail: cleanEmail
  };

  const userProfile: UserProfile = {
    name,
    email: cleanEmail,
    job: 'Pengguna Portal Uang',
    city,
    lastLoginAt: now.toISOString(),
    subscription,
    createdAt: now.toISOString()
  };

  localStorage.setItem('auraledger_user_id', cleanEmail);
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));
  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  
  // Track this user to backend so admin can see
  fetch('/api/admin/track-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
    body: JSON.stringify(userProfile)
  }).catch(e => console.error('Failed to sync user to backend', e));

  return userProfile;
};

export const activateUserPlan = (
  planId: SubscriptionPlanId,
  paymentMethod: string = 'QRIS',
  customAmount?: number,
  invoiceId?: string,
  options?: { expiresAt?: string; bonusDays?: number; planDurationDays?: number }
): { profile: UserProfile; subscription: UserSubscription; paymentRecord: PaymentRecord } => {
  // Daftar paket bisa kosong eksplisit (admin menghapus semua paket
  // realtime): fallback [0] sebelumnya crash di plan.id.
  const plan = findPlanById(planId) || findPlanById('free_trial')
    || { id: 'free_trial', name: 'Uji Coba Gratis', durationLabel: '', durationShort: '',
      durationDays: 1, durationHours: 24, price: 0, tagline: '', features: [] } as SubscriptionPlan;
  const now = new Date();
  const currentProfile = getUserProfile();
  const rawCurrentSub = getUserSubscription();
  // Subscription akun lain di browser bersama bukan basis stacking,
  // guard trial, maupun bukti alreadyActivated akun ini.
  const currentSub: UserSubscription = subscriptionBelongsTo(rawCurrentSub, canonicalEmailKey(currentProfile.email), true)
    ? rawCurrentSub
    : { planId: 'free_trial', planName: 'Uji Coba Gratis (24 Jam)', price: 0,
        durationDays: 1, durationHours: 24, startDate: now.toISOString(),
        expiresAt: now.toISOString(), status: 'expired' };
  const currentExpiryMs = new Date(currentSub.expiresAt).getTime();
  const isCurrentlyActive = Number.isFinite(currentExpiryMs) && currentExpiryMs > now.getTime();
  const emailKey = canonicalEmailKey(currentProfile.email);

  // Bonus/durasi snapshot wajib bilangan bulat persis dalam rentang:
  // floor/cap lama menyamarkan nilai korup (30,9 -> 30, 9999 -> 3650)
  // menjadi masa aktif yang tidak pernah dibayar/dijanjikan server.
  const strictDays = (v: unknown, min: number): number | null =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= 3650 ? v : null;
  const bonusDays = strictDays(options?.bonusDays, 0) ?? 0;
  const snapshotDurationDays = plan.id === 'free_trial'
    ? null
    : strictDays(options?.planDurationDays, 1);
  const serverExpiryMs = options?.expiresAt ? new Date(options.expiresAt).getTime() : NaN;

  // InvoiceId dinormalkan; tanpa invoiceId tetapi ada expiry server,
  // id deterministik dari paket+expiry agar retry aktivasi (respons
  // sukses hilang di jaringan) idempoten, bukan invoice acak baru yang
  // menumpuk masa aktif/riwayat lagi.
  const normalizedInvoiceId = stripInvisibleChars(String(invoiceId || '')).trim();
  const invId = normalizedInvoiceId ||
    (Number.isFinite(serverExpiryMs) && serverExpiryMs > 0
      ? `SRV-${plan.id}-${emailKey}-${serverExpiryMs}`
      : `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`);

  // Registry invoice yang sudah pernah diaktivasi lokal untuk email ini.
  // Guard lama hanya membandingkan subscription aktif saat ini: tautan
  // kembali invoice lama yang dibuka sesudah masa aktif habis, atau
  // sesudah user membeli paket lain (invoiceId subscription tertimpa),
  // mengaktifkan durasi+bonus penuh lagi dari satu pembayaran yang sama.
  // Riwayat pembayaran saja tidak cukup (terpotong 20-50 baris).
  const invKey = invoiceIdKey(invId);
  const { keys: registryKeys, canonicalCorrupt: registryCorrupt } = readActivatedRegistry(emailKey);
  let history: PaymentRecord[] = [];
  let historyCorrupt = false;
  try {
    const raw = localStorage.getItem('auraledger_payment_history');
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) history = parsed; else historyCorrupt = true;
  } catch { historyCorrupt = true; /* riwayat korup: jangan tulis ulang dari nol */ }
  const existingRecord = history.find(r =>
    invoiceIdKey(r?.invoiceId) === invKey &&
    recordCountsAsActivated(r) &&
    (!r?.userEmail || canonicalEmailKey(r.userEmail) === emailKey));
  const genericTrialId = invKey === 'UJI-COBA-GRATIS';
  const alreadyActivated =
    registryKeys.has(invKey) ||
    !!existingRecord ||
    (invoiceIdKey(currentSub.invoiceId) === invKey &&
      (isCurrentlyActive || (plan.id !== 'free_trial' && !genericTrialId)));

  const returnCurrent = (): { profile: UserProfile; subscription: UserSubscription; paymentRecord: PaymentRecord } => ({
    profile: currentProfile,
    subscription: currentSub,
    paymentRecord: existingRecord || {
      id: 'pay_existing', invoiceId: invId, date: now.toISOString(),
      planId: currentSub.planId, planName: currentSub.planName,
      amount: currentSub.price, originalAmount: currentSub.price,
      discount: 0, method: currentSub.paymentMethod || paymentMethod,
      status: currentSub.planId === 'free_trial' ? 'free_trial' : 'paid',
      userEmail: currentProfile.email, userName: currentProfile.name,
    },
  });

  // Tanpa email pemilik yang sah tidak ada aktivasi lokal sama sekali:
  // registry email kosong/identitas rusak membuka restack invoice lama
  // sesudah login. Checkout sudah menjaga jalur berbayar; trial/kupon
  // Rp0 yang memanggil langsung ikut tertutup di sini.
  if (!emailKey) return returnCurrent();

  if (alreadyActivated) {
    if (plan.id === 'free_trial') markTrialAsUsed(currentProfile.email);
    return returnCurrent();
  }

  // Trial tidak boleh menimpa paket berbayar yang masih aktif (downgrade
  // masa aktif tahunan jadi 24 jam). Subscription bawaan phantom tanpa
  // invoiceId bukan paket berbayar sungguhan.
  if (plan.id === 'free_trial' && isCurrentlyActive &&
      currentSub.planId !== 'free_trial' && currentSub.invoiceId) {
    markTrialAsUsed(currentProfile.email);
    return returnCurrent();
  }

  // Stacking hanya di atas subscription sungguhan (ber-invoiceId):
  // fallback bawaan getUserSubscription adalah trial phantom 24 jam,
  // menumpuk di atasnya memberi hari gratis yang tidak dibayar.
  const extendFrom = (isCurrentlyActive && plan.id !== 'free_trial' && currentSub.invoiceId)
    ? currentSub.expiresAt : undefined;
  const baseExpiry = snapshotDurationDays !== null
    ? new Date(Math.max(now.getTime(), extendFrom ? currentExpiryMs : 0) +
        snapshotDurationDays * 24 * 60 * 60 * 1000)
    : calculateSubscriptionExpiration(planId, now, extendFrom).expiresAt;
  // Expiry server menang, tetapi nilai korup jauh masa depan (tahun
  // 9999) tidak dipercaya: batas absolut ~21 tahun dari sekarang
  // (stacking sah maksimum durasi+bonus 3650+3650 hari + sisa lama).
  const serverExpirySane = Number.isFinite(serverExpiryMs) && serverExpiryMs > 0 &&
    serverExpiryMs <= now.getTime() + 8000 * 24 * 60 * 60 * 1000;
  const expiresAtISO = serverExpirySane
    ? new Date(serverExpiryMs).toISOString()
    : new Date(baseExpiry.getTime() + bonusDays * 24 * 60 * 60 * 1000).toISOString();
  // Nominal korup (NaN/negatif/string dari transaksi) tidak masuk
  // subscription/riwayat; jatuh ke harga paket tersync.
  // Harga paket fallback sebelum sync bisa string tergrup ("49.000"):
  // nominal riwayat/subscription wajib number bilangan bulat, bukan
  // string mentah yang membuat total UI NaN/100x lipat.
  const amountNum = (v: unknown): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    let t = stripInvisibleChars(v).trim().replace(/^(?:rp|idr)\.?\s*/i, '').replace(/\s*(?:idr|rupiah)\.?$/i, '').replace(/,-$/, '');
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(t)) t = t.replace(/[.\s]/g, '').replace(',', '.');
    else if (/^[+-]?\d+,\d+$/.test(t)) t = t.replace(',', '.');
    return /^[+-]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
  };
  const planPriceNum = amountNum(plan.price);
  const fallbackAmount = planPriceNum !== null && planPriceNum > 0
    ? Math.min(999999999999, Math.max(1, Math.round(planPriceNum))) : 0;
  const actualAmount = typeof customAmount === 'number' && Number.isFinite(customAmount) && customAmount >= 0
    ? (customAmount > 0 ? Math.min(999999999999, Math.max(1, Math.round(customAmount))) : 0)
    : fallbackAmount;

  if (plan.id === 'free_trial') {
    markTrialAsUsed(currentProfile.email);
  }

  const subscription: UserSubscription = {
    planId: plan.id,
    planName: plan.name,
    price: actualAmount,
    durationDays: (snapshotDurationDays ?? plan.durationDays ?? 0) + bonusDays,
    // Bonus/snapshot mengubah total durasi: durationHours lama paket
    // pendek (36 jam + bonus 7 hari) tidak boleh ikut tersimpan lalu
    // memotong masa aktif di permukaan yang membacanya mentah.
    durationHours: snapshotDurationDays === null && bonusDays === 0 ? plan.durationHours : undefined,
    startDate: now.toISOString(),
    expiresAt: expiresAtISO,
    status: 'active',
    paymentMethod,
    invoiceId: invId,
    ownerEmail: currentProfile.email
  };

  const userProfile: UserProfile = {
    ...currentProfile,
    subscription
  };

  localStorage.setItem('auraledger_subscription', JSON.stringify(subscription));
  localStorage.setItem('auraledger_user_profile', JSON.stringify(userProfile));
  try {
    // Registry korup tidak ditimpa dari nol (semua invoice lama akan
    // bisa mengaktifkan lagi); riwayat tetap jadi bukti aktivasi ini.
    if (!registryCorrupt) {
      writeActivatedRegistry(emailKey, new Set([invKey, ...registryKeys]));
    }
  } catch { /* registry gagal tulis: riwayat tetap jadi bukti */ }

  const originalNum = amountNum(plan.originalPrice);
  const originalAmount = Math.min(999999999999, Math.max(
    originalNum !== null && originalNum > 0 ? Math.round(originalNum) : fallbackAmount, actualAmount));
  const paymentRecord: PaymentRecord = {
    id: 'pay_' + invId,
    invoiceId: invId,
    date: new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(now),
    planId: plan.id,
    planName: plan.name,
    amount: actualAmount,
    originalAmount,
    discount: Math.max(0, originalAmount - actualAmount),
    method: paymentMethod,
    status: plan.id === 'free_trial' ? 'free_trial' : 'paid',
    userEmail: currentProfile.email,
    userName: currentProfile.name
  };

  try {
    if (historyCorrupt) throw new Error('payment history corrupt');
    const nextHistory = [paymentRecord, ...history.filter(r =>
      !(invoiceIdKey(r?.invoiceId) === invKey &&
        (!r?.userEmail || canonicalEmailKey(r.userEmail) === emailKey)))];
    localStorage.setItem('auraledger_payment_history', JSON.stringify(nextHistory.slice(0, 20)));
  } catch (e) {
    console.error('Failed to update payment history', e);
  }

  return { profile: userProfile, subscription, paymentRecord };
};

export const getPaymentHistory = (): PaymentRecord[] => {
  try {
    const existingRaw = localStorage.getItem('auraledger_payment_history');
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw);
      // Riwayat korup/bukan array tidak mengarang record paid phantom.
      if (!Array.isArray(parsed)) return [];
      // Browser bersama: riwayat akun lain tetap tersimpan (bukti
      // registry) tetapi tidak tampil sebagai riwayat akun ini.
      // Tanpa identitas auth tidak ada riwayat yang boleh tampil;
      // record tanpa email juga tidak diklaim akun yang sedang masuk.
      const profileKey = currentIdentity().key;
      if (!profileKey) return [];
      return parsed.filter((r: any) =>
        canonicalEmailKey(r?.userEmail) === profileKey);
    }
  } catch (e) {
    console.error('Failed to read payment history', e);
    return [];
  }

  // Fallback initial record hanya dari subscription yang terbukti
  // milik identitas saat ini. Subscription phantom/anonim tidak
  // mengarang riwayat trial/paid.
  const identity = currentIdentity();
  if (!identity.key) return [];
  const sub = getUserSubscription();
  const profile = getUserProfile();
  if (sub.status === 'expired' && !sub.invoiceId) return [];
  return [
    {
      id: 'pay_init',
      invoiceId: sub.invoiceId || `INV-${new Date().getFullYear()}01-0001`,
      // startDate korup dari baris lokal sebelumnya membuat
      // Intl.format melempar RangeError dan menjatuhkan riwayat.
      date: (() => { const d = new Date(sub.startDate); return Number.isFinite(d.getTime())
        ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '—'; })(),
      planId: sub.planId,
      planName: sub.planName,
      amount: sub.price,
      originalAmount: sub.price,
      discount: 0,
      method: sub.paymentMethod || (sub.price === 0 ? 'Uji Coba Gratis' : 'QRIS'),
      status: sub.price === 0 ? 'free_trial' : 'paid',
      userEmail: identity.email,
      userName: profile.name
    }
  ];
};

export const getUserSubscription = (): UserSubscription => {
  const phantomExpired = (): UserSubscription => ({ planId: 'free_trial', planName: 'Uji Coba Gratis (24 Jam)', price: 0,
    durationDays: 1, durationHours: 24, startDate: new Date().toISOString(),
    expiresAt: new Date().toISOString(), status: 'expired' });
  const identity = currentIdentity();
  if (!identity.key) return phantomExpired();
  try {
    const raw = localStorage.getItem('auraledger_subscription');
    if (raw) {
      const sub: UserSubscription = JSON.parse(raw);
      // Milik akun lain / legacy tanpa bukti / owner rusak di browser
      // bersama: jangan tampil/terpakai sebagai masa aktif akun ini.
      if (!subscriptionBelongsTo(sub, identity.key, legacySubscriptionProof(sub, identity.key))) {
        return phantomExpired();
      }
      const expiryMs = new Date(sub.expiresAt).getTime();
      const isExpired = !Number.isFinite(expiryMs) || expiryMs < Date.now();
      return {
        ...sub,
        status: isExpired ? 'expired' : 'active'
      };
    }
  } catch (e) {
    console.error('Failed to read subscription from localStorage', e);
  }

  // Tidak ada baris subscription: jangan karang trial aktif. Trial
  // hanya aktif sesudah claim server/registrasi menulis barisnya.
  return phantomExpired();
};

export const getUserProfile = (): UserProfile => {
  const identity = currentIdentity();
  const sub = getUserSubscription();
  const profile = readRawProfile();
  // Profil lokal hanya dipakai bila emailnya se-inbox dengan identitas
  // auth. Profil akun sebelumnya di browser bersama tidak boleh
  // menampilkan nama/email/subscription-nya untuk akun yang baru masuk.
  if (identity.key && profile && canonicalEmailKey(profile.email) === identity.key) {
    return {
      ...profile,
      name: typeof profile.name === 'string' && profile.name ? profile.name : identity.email.split('@')[0],
      email: profile.email,
      subscription: sub,
      createdAt: typeof profile.createdAt === 'string' && profile.createdAt
        ? profile.createdAt
        : new Date().toISOString(),
    } as UserProfile;
  }
  return {
    name: identity.email ? identity.email.split('@')[0] : 'Pengguna',
    email: identity.email,
    job: 'Pengguna Portal Uang',
    subscription: sub,
    createdAt: new Date().toISOString()
  };
};

export const getRemainingTimeDisplay = (expiresAtISO: string): { 
  text: string; 
  isExpired: boolean; 
  isUrgent: boolean;
  formattedExpiry: string;
} => {
  const now = Date.now();
  // Tanggal rusak/kosong/null dari baris lokal/server parsial
  // sebelumnya membuat Intl.format melempar RangeError dan crash
  // Navbar/Profil; null/false/0 terparse epoch 1970 yang menyesatkan.
  const rawExpiry = typeof expiresAtISO === 'string' ? stripInvisibleChars(expiresAtISO).trim() : '';
  const expireTime = /^\d+(?:\.\d+)?$/.test(rawExpiry)
    ? (Number(rawExpiry) < 1e11 ? Number(rawExpiry) * 1000 : Number(rawExpiry))
    : rawExpiry ? new Date(rawExpiry).getTime() : NaN;
  if (!Number.isFinite(expireTime) || expireTime <= 0 || expireTime > Date.now() + 8000 * 24 * 60 * 60 * 1000) {
    return {
      text: 'Masa aktif telah berakhir',
      isExpired: true,
      isUrgent: true,
      formattedExpiry: '—'
    };
  }
  const expireDate = new Date(expireTime);
  const diffMs = expireTime - now;

  const formattedExpiry = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    // Zona perangkat pengguna di luar WIB sebelumnya menggeser jam
    // kedaluwarsa tampil dari jam server/Asia/Jakarta.
    timeZone: 'Asia/Jakarta'
  }).format(expireDate);

  if (diffMs <= 0) {
    return {
      text: 'Masa aktif telah berakhir',
      isExpired: true,
      isUrgent: true,
      formattedExpiry
    };
  }

  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays >= 1) {
    // 1 hari 23 jam sebelumnya tampil "1 hari lagi" (kurang hampir
    // sehari): sebut jam sisanya untuk sisa di bawah sebulan
    // (7 hari 23 jam juga kurang hampir sehari dari klaimnya).
    const remHours = diffHours % 24;
    return {
      text: diffDays < 30 && remHours > 0 ? `${diffDays} hari ${remHours} jam lagi` : `${diffDays} hari lagi`,
      isExpired: false,
      isUrgent: diffDays <= 2,
      formattedExpiry
    };
  } else if (diffMs < 60 * 1000) {
    return {
      text: 'Kurang dari 1 menit lagi',
      isExpired: false,
      isUrgent: true,
      formattedExpiry
    };
  } else {
    return {
      // "0 jam 45 menit" / "1 jam 0 menit" janggal: sebut unit
      // yang benar-benar ada saja.
      text: diffHours === 0 ? `${diffMins} menit lagi`
        : diffMins === 0 ? `${diffHours} jam lagi`
        : `${diffHours} jam ${diffMins} menit lagi`,
      isExpired: false,
      isUrgent: true,
      formattedExpiry
    };
  }
};

export interface ServerSubscriptionSyncResult {
  subscription: UserSubscription | null;
  invoices: PaymentRecord[];
  compensationNotice: {
    id: string;
    bonusDays: number;
    reason: string;
    newExpiresAt: string;
    createdAt: string;
  } | null;
}

export const syncUserSubscriptionFromServer = async (email?: string): Promise<ServerSubscriptionSyncResult | null> => {
  try {
    const identity = currentIdentity();
    const profile = getUserProfile();
    const targetEmail = (email || identity.email || profile.email || '').trim().toLowerCase();
    const targetKey = canonicalEmailKey(targetEmail);
    // Sync hanya untuk identitas auth yang sedang masuk. Email eksplisit
    // akun lain / sync anonim tidak boleh menarik subscription+riwayat
    // akun itu ke browser bersama atau menimpa akun saat ini.
    if (!targetKey || !identity.key || identity.key !== targetKey) return null;

    // Fetch macet tanpa timeout membuat sync masa aktif menggantung
    // selamanya (pemanggil menunggu, status tampil basi).
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
    let res: Response;
    try {
      res = await fetch(`/api/user/subscription-status?email=${encodeURIComponent(targetEmail)}`, { headers: userAuthHeaders(), signal: controller?.signal });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    const data = await safeParseJson(res);
    // success string "false" truthy: payload gagal parsial tidak
    // boleh menulis subscription/riwayat lokal.
    if (!res.ok || data?.success !== true) return null;
    // Akun bisa berganti selama fetch berjalan: hasil sync akun lama
    // tidak boleh menimpa profil/subscription/riwayat akun baru.
    const profileAfter = getUserProfile();
    const identityAfter = currentIdentity();
    if (!identityAfter.key || identityAfter.key !== targetKey ||
        canonicalEmailKey(profileAfter.email) !== targetKey) return null;

    // Subscription server divalidasi sebelum ditulis/di-seed: planId
    // tak dikenal, expiry korup/9999, atau status terminal negatif
    // (refund/cancel/pending) bukan masa aktif dan bukan bukti
    // aktivasi. Expiry lampau yang sah tetap ditulis sebagai expired.
    const rawServerSub = data.subscription;
    const serverPlan = findPlanById(rawServerSub?.planId);
    // Expiry epoch angka/string angka dari server sebelumnya ditolak
    // di sini padahal applyServerSubscription menerimanya: masa aktif
    // sah tampil kedaluwarsa sampai sync berikutnya berbentuk ISO.
    const parseServerInstant = (v: any): number => {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v;
      if (typeof v !== 'string' || !stripInvisibleChars(v).trim()) return NaN;
      const raw = stripInvisibleChars(v).trim();
      return /^\d+(?:\.\d+)?$/.test(raw)
        ? (Number(raw) < 1e11 ? Number(raw) * 1000 : Number(raw))
        : new Date(raw).getTime();
    };
    const serverExpiryMs = rawServerSub ? parseServerInstant(rawServerSub.expiresAt) : NaN;
    const serverStartMs = rawServerSub ? parseServerInstant(rawServerSub.startDate) : NaN;
    const serverNum = (v: any): number | null => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : null;
      if (typeof v !== 'string' || !stripInvisibleChars(v).trim()) return null;
      let t = stripInvisibleChars(v).trim().replace(/^(?:rp|idr)\.?\s*/i, '').replace(/\s*(?:idr|rupiah)$/i, '').replace(/,-$/, '');
      if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
      else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(t)) t = t.replace(/[.\s]/g, '').replace(',', '.');
      else if (/^[+-]?\d+,\d+$/.test(t)) t = t.replace(',', '.');
      return /^[+-]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
    };
    const serverPriceRaw = rawServerSub ? serverNum(rawServerSub.price) : null;
    const serverDaysRaw = rawServerSub ? serverNum(rawServerSub.durationDays) : null;
    const serverHoursRaw = rawServerSub ? serverNum(rawServerSub.durationHours) : null;
    const serverDays = serverDaysRaw !== null && serverDaysRaw > 0
      ? Math.min(3650, Math.max(1 / 1440, serverDaysRaw)) : serverPlan?.durationDays;
    const serverText = (v: any, cap: number): string | undefined =>
      typeof v === 'string' && stripInvisibleChars(v).trim()
        ? [...stripInvisibleChars(v).trim()].slice(0, cap).join('') : undefined;
    const serverSubValid = !!rawServerSub && !!serverPlan &&
      Number.isFinite(serverExpiryMs) && serverExpiryMs > 0 &&
      serverExpiryMs <= Date.now() + 8000 * 24 * 60 * 60 * 1000 &&
      statusProvesActivation(rawServerSub.status);
    const validServerSub: UserSubscription | null = serverSubValid ? {
      // Tanpa spread mentah: field internal/tak dikenal dari payload
      // server tidak ikut tersimpan ke localStorage/profil lokal.
      // planId kanonis ("Monthly" dari server) agar lookup berikutnya ketemu.
      planId: serverPlan!.id,
      planName: serverText(rawServerSub.planName, 80) || serverPlan!.name,
      // Harga string tergrup/pecahan dari server sebelumnya jatuh ke
      // harga paket sekarang atau tersimpan berdesimal; samakan
      // tampil=tagih bilangan bulat, positif minimum Rp1.
      price: serverPriceRaw !== null && serverPriceRaw >= 0
        ? (serverPriceRaw > 0 ? Math.min(999999999999, Math.max(1, Math.round(serverPriceRaw))) : 0)
        : serverPlan!.price,
      durationDays: serverDays ?? serverPlan!.durationDays,
      // durationHours basi paket multi-hari tidak ikut tersimpan.
      durationHours: (() => {
        const hours = serverHoursRaw !== null && serverHoursRaw > 0
          ? Math.min(3650 * 24, Math.max(1 / 60, serverHoursRaw)) : serverPlan!.durationHours;
        if (typeof hours !== 'number' || typeof serverDays !== 'number') return undefined;
        return serverPlan!.id === 'free_trial'
          || (serverDays <= 2 ? hours <= Math.max(48, serverDays * 24) : Math.abs(hours - serverDays * 24) < 1e-9)
          ? hours : undefined;
      })(),
      // startDate raksasa di atas batas Date membuat toISOString()
      // melempar dan seluruh sync (termasuk invoice) gagal; start
      // sesudah expiry juga korup. Jatuh ke sekarang.
      startDate: Number.isFinite(serverStartMs) && serverStartMs > 0
        && serverStartMs <= serverExpiryMs
        && serverStartMs <= Date.now() + 8000 * 24 * 60 * 60 * 1000
        ? new Date(serverStartMs).toISOString() : new Date().toISOString(),
      expiresAt: new Date(serverExpiryMs).toISOString(),
      paymentMethod: serverText(rawServerSub.paymentMethod, 80),
      invoiceId: serverText(rawServerSub.invoiceId, 120),
      ownerEmail: profileAfter.email || targetEmail,
      status: serverExpiryMs < Date.now() ? 'expired' : 'active',
    } : null;

    if (validServerSub) {
      const serverSub: UserSubscription = validServerSub;
      localStorage.setItem('auraledger_subscription', JSON.stringify(serverSub));
      const updatedProfile: UserProfile = {
        ...profileAfter,
        // Ejaan profil yang terdaftar dipertahankan; alias target tidak
        // mengganti identitas tampilan akun.
        email: profileAfter.email || targetEmail,
        subscription: serverSub,
      };
      localStorage.setItem('auraledger_user_profile', JSON.stringify(updatedProfile));
    }

    // Invoice lunas dari server (mis. dibayar di perangkat lain) ikut
    // masuk registry lokal: riwayat terpotong 50 baris tidak boleh jadi
    // satu-satunya bukti sehingga tautan kembali invoice lama yang
    // sudah kedaluwarsa menumpuk masa aktif lagi. Record pending tidak
    // di-seed. Subscription server ber-invoiceId juga bukti aktivasi.
    const { keys: registryKeys, canonicalCorrupt } = readActivatedRegistry(targetKey);
    // Seed server di depan: writeActivatedRegistry memotong cap 2000
    // dari ekor, seed yang ditambah di akhir akan terbuang persis saat
    // registry penuh dan invoice lunas perangkat lain bisa restack.
    const seedKeys: string[] = [];
    const seedRegistry = (invoiceId: unknown) => {
      const k = invoiceIdKey(invoiceId);
      if (k && !seedKeys.includes(k)) seedKeys.push(k);
    };
    if (validServerSub?.invoiceId) seedRegistry(validServerSub.invoiceId);
    const serverInvoicesRaw: any[] = Array.isArray(data.invoices) ? data.invoices : [];
    serverInvoicesRaw.forEach((inv: any) => {
      if (recordCountsAsActivated(inv) &&
          (!inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey)) {
        seedRegistry(inv?.invoiceId || inv?.id);
      }
    });
    const registryChanged = seedKeys.some((k) => !registryKeys.has(k));
    if (registryChanged && !canonicalCorrupt) {
      writeActivatedRegistry(targetKey, new Set([...seedKeys, ...registryKeys]));
    }

    if (Array.isArray(data.invoices) && data.invoices.length > 0) {
      // Riwayat korup tidak ditimpa dari nol oleh hasil sync.
      let existingHistory: PaymentRecord[] = [];
      let historyCorrupt = false;
      try {
        const raw = localStorage.getItem('auraledger_payment_history');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) existingHistory = parsed; else historyCorrupt = true;
      } catch { historyCorrupt = true; }
      if (!historyCorrupt) {
        // Invoice server milik email lain tidak masuk riwayat akun ini.
        const serverInvoices: PaymentRecord[] = serverInvoicesRaw
          .filter((inv: any) => !inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey)
          .map((inv: any) => ({ ...inv, userEmail: inv?.userEmail || targetEmail }));
        const mergedMap = new Map<string, PaymentRecord>();
        // Dedupe per invoice kanonis + inbox pemilik: ejaan fullwidth/
        // kapital invoice yang sama tidak dobel, record akun lain di
        // browser bersama tidak tertimpa record server akun ini.
        // Record yang membuktikan aktivasi (paid) tidak diturunkan
        // jadi pending oleh salinan basi dari sumber lain.
        const mergeKey = (item: any) =>
          `${invoiceIdKey(item?.invoiceId || item?.id)}|${canonicalEmailKey(item?.userEmail) || 'legacy-tanpa-email'}`;
        const mergePut = (item: PaymentRecord) => {
          const key = mergeKey(item);
          const prev = mergedMap.get(key);
          if (!prev || (!recordCountsAsActivated(prev) && recordCountsAsActivated(item))) {
            mergedMap.set(key, item);
          }
        };
        serverInvoices.forEach(mergePut);
        existingHistory.forEach(mergePut);
        const mergedList = Array.from(mergedMap.values());
        localStorage.setItem('auraledger_payment_history', JSON.stringify(mergedList.slice(0, 50)));
      }
    }

    return {
      subscription: validServerSub,
      invoices: serverInvoicesRaw.filter((inv: any) =>
        !inv?.userEmail || canonicalEmailKey(inv.userEmail) === targetKey),
      // Notice kompensasi korup (bonus negatif/raksasa, id/alasan
      // raksasa berkarakter tak terlihat, tanggal rusak) tidak boleh
      // tampil sebagai bonus nyata ke pengguna.
      compensationNotice: (() => {
        const n = data.compensationNotice;
        if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
        const id = serverText(n.id, 120);
        const reason = serverText(n.reason, 300) || '';
        const bonus = serverNum(n.bonusDays);
        const newExpiryMs = parseServerInstant(n.newExpiresAt);
        const createdMs = parseServerInstant(n.createdAt);
        if (!id || bonus === null || bonus <= 0 || bonus > 3650
          || !Number.isFinite(newExpiryMs) || newExpiryMs <= 0
          || newExpiryMs > Date.now() + 8000 * 24 * 60 * 60 * 1000) return null;
        return {
          id,
          bonusDays: bonus,
          reason,
          newExpiresAt: new Date(newExpiryMs).toISOString(),
          createdAt: Number.isFinite(createdMs) && createdMs > 0
            && createdMs <= Date.now() + 8000 * 24 * 60 * 60 * 1000
            ? new Date(createdMs).toISOString() : new Date().toISOString(),
        };
      })(),
    };
  } catch (err) {
    console.error('Failed to sync subscription from server', err);
    return null;
  }
};
