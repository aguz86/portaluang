import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Eye,
  EyeOff,
  Check,
  X,
  Clock,
  Calendar,
  Crown,
  ShieldCheck,
  ArrowRight,
  Zap,
  CheckCircle2,
  ChevronDown,
  Mail,
  Loader2,
  KeyRound,
} from "lucide-react";
import { LandingLayout } from "../components/LandingLayout";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import {
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  saveUserRegistration,
  hasUserUsedTrial,
  getSavedSelectedPlan,
  saveSelectedPlan,
  useSubscriptionPlansVersion,
} from "../utils/subscription";
import { checkIsAuthenticated, setUserAuthSession } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(input, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
}

// Pesan server hanya dipakai bila string non-kosong: payload parsial/rusak
// (objek/angka) tidak boleh masuk state lalu dirender sebagai child React.
function serverText(value: unknown, fallback: string) {
  // Pesan server dipotong 300 karakter: payload rusak/raksasa tidak boleh
  // membuat banner error memenuhi layar HP dan menenggelamkan form.
  // Karakter kontrol/bidi dari payload rusak dibuang: pesan tidak boleh
  // membalik urutan teks banner atau menyembunyikan sebagian kalimat.
  const clean = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim() : "";
  return clean ? Array.from(clean).slice(0, 300).join("") : fallback;
}

// Email hasil salin-tempel dari WhatsApp/email lain bisa membawa karakter
// fullwidth (nama＠email.com) dan zero-width tak terlihat: normalisasi
// NFKC + buang zero-width dulu agar alamat yang sebenarnya sah tidak
// ditolak, dan bentuk yang dikirim ke server sama dengan yang divalidasi.
function cleanEmail(value: string) {
  // Salin-tempel dari header email bisa berbentuk "Nama <nama@email.com>"
  // dan domain bisa membawa titik akar FQDN (nama@email.com.): keduanya
  // alamat yang sama, sebelumnya ditolak padahal OTP/server mengenalnya.
  // Titik akar hanya satu yang dibuang; ".." di akhir tetap tidak valid.
  const normalized = value.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
  // Bentuk angle hanya diterima bila seluruh isian memang header email
  // ("Nama <email>" / "<email>"): teks bebas yang memuat <email> di tengah
  // kalimat tidak boleh diam-diam memilih alamat itu. Tautan mailto:
  // hasil salin dari halaman kontak adalah alamat yang sama.
  // Display name berkutip boleh memuat @ ("Budi @ kantor" <email>),
  // tetapi alamat telanjang di depan kurung tetap ditolak agar dua
  // alamat tidak diam-diam memilih yang di kurung. Bentuk
  // <mailto:email> dan mailto:<email> hasil salin tautan juga alamat sama.
  // Display name berkutip boleh memuat kutip ter-escape ("Budi \"Boss\" @
  // kantor") dan bentuk kutip tunggal dari klien email lain ('Budi @
  // kantor'): keduanya header sah yang sebelumnya ditolak. Alamat
  // telanjang ber-@ di depan kurung tetap ditolak (dua alamat).
  // Tautan markdown hasil salin dari chat/dokumen
  // ("[nama@email.com](mailto:nama@email.com)") adalah alamat sama.
  // Salin dari chat/dokumen bisa terbungkus kode/penekanan markdown
  // ("**nama@email.com**", "`nama@email.com`", "~~nama@email.com~~")
  // atau penanda daftar ("- nama@email.com", "1. nama@email.com"):
  // kupas pembungkusnya, alamatnya sama. Penanda daftar hanya dilepas
  // bila sisanya satu token ber-@ / tautan markdown / header angle,
  // teks bebas tidak berubah jadi alamat.
  let unwrapped = normalized;
  for (let i = 0; i < 4; i++) {
    const before = unwrapped;
    // Salin dari bio/halaman kontak anti-spam bisa berbentuk
    // "nama [at] email [dot] com" / "nama(at)email(dot)com": itu alamat
    // yang sama, sebelumnya ditolak padahal maksudnya jelas. Hanya
    // penanda kurung yang diganti; kata "at"/"dot" telanjang di kalimat
    // bebas tidak diubah jadi alamat.
    unwrapped = unwrapped.replace(/\s*(?:[\[({<]|&lt;)\s*at\s*(?:[\])}>]|&gt;)\s*/gi, "@").replace(/\s*(?:[\[({<]|&lt;)\s*dot\s*(?:[\])}>]|&gt;)\s*/gi, ".").replace(/&#0*64;|&#x0*40;|&commat;/gi, "@").replace(/&#0*46;|&#x0*2e;|&period;/gi, ".");
    unwrapped = unwrapped.replace(/([`*_~>)\]])[,;:!?]+$/, "$1").trim();
    const quote = unwrapped.match(/^(?:>\s*)+(.+)$/);
    if (quote && (/^\S+@\S+$/.test(quote[1]) || /^\[[^\]]*\]\(/.test(quote[1]) || /<[^<>]+>$/.test(quote[1]))) unwrapped = quote[1].trim();
    const list = unwrapped.match(/^(?:[-*+\u2022]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/);
    if (list && (/^\S+@\S+$/.test(list[1]) || /^(?:(?:(?:user|contact|work|personal|office)[_-])?e-?mail(?:[ _-]address)?|mail|surel|pos-?el|alamat (?:e-?mail|surel|pos-?el)|(?:work|personal|office) e-?mail|e-?mail (?:kantor|pribadi|kerja)|hubungi|kontak)(?: saya|ku)?\s*[:=\-,;\u2192]\s*\S+@\S+$/i.test(list[1]) || /^\[[^\]]*\]\(/.test(list[1]) || /<[^<>]+>$/.test(list[1]))) unwrapped = list[1].trim();
    // Label salin daftar bio/chat ("Email: nama@email.com",
    // "Kontak = nama@email.com"), awalan emoji bio, dan BBCode forum
    // ("[email]nama@email.com[/email]") adalah alamat sama; label
    // hanya dilepas bila sisanya berbentuk alamat/tautan/header,
    // teks bebas tidak berubah jadi alamat.
    const bbEmail = unwrapped.match(/^\[email\](.+)\[\/email\]$/i) || unwrapped.match(/^\[url=(.+)\][^\[]*\[\/url\]$/i);
    if (bbEmail) unwrapped = bbEmail[1].trim();
    // Tempelan terstruktur ekspor kontak/CMS (JSON {"email":"..."}
    // atau XML <email>...</email>) adalah alamat sama; hanya diambil
    // bila isinya satu token ber-@, teks bebas tidak jadi alamat.
    // Ekspor nyata biasanya multi-field ({"name":"Budi","email":"..."})
    // atau XML ber-atribut/pembungkus (<contact><email type="work">):
    // sebelumnya bentuk itu ditolak padahal field emailnya tunggal.
    // Bila ada dua field email, ambigu dan tidak diam-diam memilih satu.
    const jsonEmailValues = /^\[?\s*\{[\s\S]*\}\s*\]?$/.test(unwrapped)
      ? [...unwrapped.matchAll(/(?<![A-Za-z0-9_])["']?(?:e-?mail|mail|surel|pos-?el|alamat (?:e-?mail|surel|pos-?el)|email address|email_address|user_?email|contact_?email|work_?email|personal_?email|office_?email)["']?\s*:\s*["']([^"']+)["']/gi)].map((m) => m[1].trim())
      : [];
    const xmlEmailValues = /^<[\s\S]*>$/.test(unwrapped)
      ? [...unwrapped.matchAll(/<(e-?mail|mail|surel|pos-?el|emailAddress|userEmail|contactEmail|workEmail|personalEmail|officeEmail)(?:\s[^>]*)?>([^<>]+)<\/\1>/gi)].map((m) => m[2].trim())
      : [];
    const uniqueJsonEmails = [...new Set(jsonEmailValues)];
    const uniqueXmlEmails = [...new Set(xmlEmailValues)];
    const structuredEmail = uniqueJsonEmails.length === 1 ? uniqueJsonEmails[0] : uniqueXmlEmails.length === 1 ? uniqueXmlEmails[0] : "";
    if (structuredEmail && /^\S+@\S+$/.test(structuredEmail)) unwrapped = structuredEmail;
    // Baris CSV/TSV/titik-koma ekspor kontak/spreadsheet
    // ("Budi,nama@email.com,Jakarta", sel berkutip) adalah alamat sama;
    // sebelumnya ditolak, dan bentuk "USER_EMAIL=nama@email.com" malah
    // lolos validasi sebagai alamat lain (local memuat "="). Hanya
    // diambil bila tepat satu sel berbentuk email dan sel lain pendek
    // berbentuk nama/kota/nomor; dua alamat tetap tidak valid.
    if ((unwrapped.match(/@/g) || []).length === 1 && /[,;\t]/.test(unwrapped) && !/\n/.test(unwrapped)) {
      const cells = unwrapped.split(/[,;\t]/).map((c) => c.trim().replace(/^"([^"]*)"$/, "$1").replace(/^'([^']*)'$/, "$1").trim());
      const emailCells = cells.filter((c) => /^\S+@\S+$/.test(c));
      if (cells.length >= 2 && cells.length <= 6 && emailCells.length === 1 && cells.every((c) => c === emailCells[0] || (c.length <= 40 && /^[\p{L}\p{N} .'+()-]+$/u.test(c)))) unwrapped = emailCells[0];
    }
    // Konfigurasi multiline YAML/INI hasil salin ekspor
    // ("name: Budi\nemail: nama@email.com", "[contact]\nemail=...")
    // adalah alamat sama; hanya diambil bila tepat satu baris email
    // dan baris lain berbentuk seksi/kunci=nilai tanpa alamat lain.
    if (/\n/.test(unwrapped) && (unwrapped.match(/@/g) || []).length === 1) {
      const lines = unwrapped.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const emailLines = lines.map((l) => l.match(/^(?:[-*+]\s+)?(?:(?:(?:user|contact|work|personal|office)[_-])?e-?mail(?:[ _-]address)?|mail|surel|pos-?el|alamat (?:e-?mail|surel|pos-?el)|(?:work|personal|office) e-?mail|e-?mail (?:kantor|pribadi|kerja))\s*[:=]\s*(\S+@\S+)$/i)?.[1]).filter(Boolean);
      const configEmail = emailLines.length === 1 ? emailLines[0] : "";
      if (configEmail && lines.length >= 2 && lines.length <= 8 && lines.every((l) => /^\[[^\]]+\]$/.test(l) || /^(?:[-*+]\s+)?[A-Za-z0-9_.-]+(?: [A-Za-z0-9_.-]+)?\s*[:=]\s*\S.*$/.test(l))) unwrapped = configEmail;
    }
    // Tabel ekspor spreadsheet/markdown ber-baris header
    // ("name,email,city" + "Budi,nama@email.com,Jakarta", TSV, atau
    // "| Nama | Email |" + "| Budi | nama@email.com |") sebelumnya
    // ditolak padahal kolom emailnya jelas dari header. Hanya diambil
    // bila tepat satu kolom berlabel email, jumlah sel header=isi, dan
    // sel lain pendek berbentuk nama/kota/nomor; dua alamat tetap
    // tidak valid karena tepat satu @ di seluruh tempelan.
    if (/\n/.test(unwrapped) && (unwrapped.match(/@/g) || []).length === 1) {
      const rows = unwrapped.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => !/^\|?[\s:|-]+\|?$/.test(l));
      if (rows.length === 2) {
        const splitRow = (r: string) => r.replace(/^\||\|$/g, "").split(/[,;\t|]/).map((c) => c.trim().replace(/^"([^"]*)"$/, "$1").replace(/^'([^']*)'$/, "$1").trim());
        const head = splitRow(rows[0]); const body = splitRow(rows[1]);
        const idx = head.findIndex((h) => /^(?:(?:(?:user|contact|work|personal|office)[_-])?e-?mail(?:[ _-]address)?|mail|surel|pos-?el|alamat (?:e-?mail|surel|pos-?el)|(?:work|personal|office) e-?mail|e-?mail (?:kantor|pribadi|kerja))$/i.test(h));
        if (idx >= 0 && head.length === body.length && head.length >= 2 && head.length <= 6 && /^\S+@\S+$/.test(body[idx] || "") && body.every((c, i) => i === idx || (c.length <= 40 && /^[\p{L}\p{N} .'+()-]+$/u.test(c)))) unwrapped = body[idx];
      }
    }
    const vcardEmail = unwrapped.match(/^email(?:;[^:]*)?:\s*(.+)$/i);
    if (vcardEmail && (/^\S+@\S+$/.test(vcardEmail[1]) || /^\[[^\]]*\]\(/.test(vcardEmail[1]) || /<[^<>]+>$/.test(vcardEmail[1]))) unwrapped = vcardEmail[1].trim();
    const labelEmail = unwrapped.match(/^(?:(?:(?:user|contact|work|personal|office)[_-])?e-?mail(?:[ _-]address)?|mail|surel|pos-?el|primary (?:e-?mail|surel)|alamat (?:e-?mail|surel|pos-?el)|(?:work|personal|office) e-?mail|e-?mail (?:kantor|pribadi|kerja)|hubungi|kontak)(?: saya|ku| utama| primer| primary)?\s*[:=\-,;\u2192]\s*(.+)$/i);
    if (labelEmail && (/^\S+@\S+$/.test(labelEmail[1]) || /^\[[^\]]*\]\(/.test(labelEmail[1]) || /<[^<>]+>$/.test(labelEmail[1]))) unwrapped = labelEmail[1].trim();
    const trailEmail = unwrapped.match(/^(\S+@\S+)\s+[\(\[]\s*(?:e-?mail(?: kantor| pribadi)?|surel|pos-?el|kontak)\s*[\)\]]$/i);
    if (trailEmail) unwrapped = trailEmail[1].trim();
    const emojiEmail = unwrapped.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+(.+)$/u);
    if (emojiEmail && (/^\S+@\S+$/.test(emojiEmail[1]) || /^\[[^\]]*\]\(/.test(emojiEmail[1]) || /<[^<>]+>$/.test(emojiEmail[1]))) unwrapped = emojiEmail[1].trim();
    const emph = unwrapped.match(/^(?:``(.+)``|`([^`]+)`|\*\*(.+)\*\*|__(.+)__|~~(.+)~~|\*([^*]+)\*|_([^_]+)_)$/);
    if (emph) unwrapped = (emph[1] ?? emph[2] ?? emph[3] ?? emph[4] ?? emph[5] ?? emph[6] ?? emph[7]).trim();
    if (unwrapped === before) break;
  }
  const anchor = unwrapped.match(/^<a\s[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>.*<\/a>$/i);
  if (anchor) unwrapped = (anchor[1] ?? anchor[2] ?? anchor[3]).replace(/&amp;/gi, "&").trim();
  const md = unwrapped.match(/^\[[^\]]*\]\(\s*(?:mailto:)?([^()\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)$/i);
  const angle = md ? null : unwrapped.replace(/(>)[,;:!?]+$/, "$1").match(/^(?:"(?:\\.|[^"\\])*"|'[^']*'|[^<>@"])*<([^<>]+)>$/);
  let raw = md ? md[1].trim() : angle ? angle[1].trim() : unwrapped;
  // Tujuan markdown bisa berbentuk angle ("[nama](<mailto:nama@...>)"):
  // kupas kurung angle dulu agar mailto di dalamnya ikut terbaca.
  if (/^<[^<>]+>$/.test(raw)) raw = raw.slice(1, -1).trim();
  const isMailto = /^mailto:/i.test(raw);
  if (isMailto) raw = raw.replace(/^mailto:/i, "").split(/[?#]/)[0].trim();
  if (/^<[^<>]+>$/.test(raw)) raw = raw.slice(1, -1).trim();
  let decoded = raw;
  if (isMailto) { try { decoded = decodeURIComponent(raw); } catch { /* bentuk rusak tetap divalidasi apa adanya */ } }
  // Salin dari kalimat/chat bisa terbungkus kurung "(nama@email.com)"
  // atau membawa tanda baca akhir kalimat "nama@email.com," / ");":
  // domain sah tidak pernah berakhir tanda baca itu, jadi buang agar
  // alamat yang sama tidak ditolak. Titik akar FQDN tetap ditangani
  // sesudahnya dan ".." di akhir tetap tidak valid.
  decoded = decoded.trim();
  // Spasi hasil salin-tempel di sekitar @ dan titik domain
  // ("nama @ email . com") adalah alamat yang sama; spasi di tempat
  // lain (dua alamat telanjang) tetap membuat isian tidak valid.
  if (/^[^\s@]+\s*@\s*[A-Za-z0-9-]+(?:\s*\.\s*[A-Za-z0-9-]+)+$/.test(decoded)) decoded = decoded.replace(/\s+/g, "");
  // Kombinasi kurung + tanda baca akhir ("(nama@email.com),",
  // "[nama@email.com];") dan bungkus kutip chat ("'nama@email.com'")
  // sebelumnya menyisakan kurung/kutip pembuka sesudah tanda baca
  // akhir dibuang, alamat sama tetap ditolak. Kupas berulang sampai
  // stabil; "!" / "?" akhir kalimat ikut dibuang (domain sah tidak
  // pernah berakhir tanda itu, "!" di bagian lokal tidak tersentuh).
  for (let i = 0; i < 4; i++) {
    const before = decoded;
    // Ellipsis akhir kalimat ("nama@email.com..." / "\u2026") dan titik
    // kalimat CJK ikut dibuang; ".." akar ganda tetap tidak valid.
    decoded = decoded.replace(/(?:[,;:!?\u3002\u2026]|\.{3,})+$/, "").trim();
    if (/^\([^()\s]+\)$/.test(decoded) || /^\[[^\[\]\s]+\]$/.test(decoded)
      || /^'[^'\s]+'$/.test(decoded) || /^"[^"\s]+"$/.test(decoded)
      || /^\u201c[^\u201c\u201d\s]+\u201d$/.test(decoded) || /^\u2018[^\u2018\u2019\s]+\u2019$/.test(decoded)
      || /^\u00ab[^\u00ab\u00bb\s]+\u00bb$/.test(decoded) || /^\u2039[^\u2039\u203a\s]+\u203a$/.test(decoded)) decoded = decoded.slice(1, -1).trim();
    else if (/[)\]}]$/.test(decoded) && !/[(\[{]/.test(decoded)) decoded = decoded.replace(/[)\]}]+$/, "").trim();
    if (decoded === before) break;
  }
  return decoded.trim().toLowerCase().replace(/@([^@]+)(?<!\.)\.$/, "@$1");
}

// Email divalidasi setegas email akun: regex longgar lama menerima titik
// tepi/dobel di bagian lokal dan label domain berhubung di tepi
// (a..b@c.com, .a@c.com, a@-c.com) yang kemudian ditolak server/OTP
// membingungkan. Domain IDN wajib bentuk punycode (xn--...).
function isValidEmail(value: string) {
  const email = cleanEmail(value);
  if (!email || email.length > 254) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+$/.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  // TLD IDN bentuk punycode (xn--p1ai) sah; "xn--" kosong/berakhir hubung tidak.
  return /^[a-z]{2,}$/.test(tld) || /^xn--[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(tld);
}

// Tujuan sesudah auth hanya rute internal yang benar-benar di bawah prefix
// sah: segmen "." / ".." (termasuk %2e), segmen kosong "//", spasi, dan
// backslash ter-encode tidak boleh lolos lalu dinormalisasi browser/router
// menjadi halaman lain (mis. /app/../admin).
function safeNextPath(value: string, prefixes: string) {
  // Param next raksasa dari tautan luar tidak boleh jadi href/navigate
  // ribuan karakter: rute internal sah jauh di bawah batas ini.
  // Tautan hasil salin-tempel bisa fullwidth (／ａｐｐ) / ber-zero-width:
  // normalisasi dulu, lalu semua cek keamanan di bawah tetap berlaku
  // pada bentuk ternormalisasi (／app/%２ｅ%２ｅ/admin tetap ditolak).
  value = value.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
  if (value.length > 512) return "";
  // Salin-tempel bisa membawa spasi tepi dan awalan "./" relatif
  // ("./app/dashboard"): keduanya tujuan internal yang sama.
  // Salin dari chat/dokumen bisa terbungkus kurung/kutip/markdown
  // ("(/app/dashboard)", "[Afiliate](/affiliate)") atau ter-encode
  // utuh ("%2Faffiliate") dari tautan yang dibungkus ulang: kupas/
  // decode sekali, lalu semua cek keamanan di bawah tetap berlaku
  // pada hasil akhirnya (%2Fapp%2F..%2Fadmin tetap ditolak).
  // Bungkus kode/penekanan/daftar dari chat ("**/affiliate**",
  // "`/app/dashboard`", "- /checkout") dan tanda baca akhir kalimat
  // pada pathname ("/affiliate.", "(/checkout),") adalah tujuan sama;
  // isi query/fragment tidak dipotong. Penanda daftar hanya dilepas
  // bila sisanya berbentuk rute/tautan markdown.
  for (let i = 0; i < 4; i++) {
    const before = value;
    value = value.replace(/([`*_~>)\]])[,;:!?]+$/, "$1").trim();
    const quote = value.match(/^(?:>\s*)+(.+)$/);
    if (quote && (/^\S+$/.test(quote[1]) || /^\[[^\]]*\]\(/.test(quote[1]))) value = quote[1].trim();
    const list = value.match(/^(?:[-*+\u2022]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/);
    if (list && (/^\S+$/.test(list[1]) || /^(?:(?:next|redirect|return|destination)[_-]?(?:url|path|to)?|redirect to|return to|go to|lanjutkan ke|halaman tujuan|destination|buka|kunjungi|visit|open|lihat|next page|halaman berikutnya|tujuan|lanjut|halaman|url|path)\s*[:=\-,;\u2192]\s*\S+$/i.test(list[1]) || /^\[[^\]]*\]\(/.test(list[1]))) value = list[1].trim();
    // Label salin chat ("Next: /affiliate", "Tujuan = /checkout"),
    // awalan emoji, dan BBCode forum ("[url=/affiliate]Afiliasi[/url]")
    // adalah tujuan sama; label hanya dilepas bila sisanya satu
    // token rute/tautan markdown, cek keamanan tetap berlaku.
    const bbNext = value.match(/^\[url=(.+)\][^\[]*\[\/url\]$/i) || value.match(/^\[url\](.+)\[\/url\]$/i);
    if (bbNext) value = bbNext[1].trim();
    // Tempelan terstruktur (JSON {"next":"/affiliate"} atau XML
    // <url>/affiliate</url>) adalah tujuan sama; cek keamanan di
    // bawah tetap berlaku ({"next":"/admin"} tetap ditolak).
    // Ekspor CMS nyata bisa multi-field ({"label":"Afiliasi",
    // "next":"/affiliate"}), XML ber-atribut (<url href="/affiliate"/>),
    // atau ber-pembungkus: sebelumnya ditolak. Dua field tujuan
    // sekaligus ambigu, jadi tidak diam-diam memilih salah satu.
    const jsonNextValues = /^\[?\s*\{[\s\S]*\}\s*\]?$/.test(value)
      ? [...value.matchAll(/(?<![A-Za-z0-9_])["']?(?:next|tujuan|redirect|url|path|redirect_?url|next_?path|return_?to|return_?url|destination|target_?url|callback_?url|target)["']?\s*:\s*["']([^"']+)["']/gi)].map((m) => m[1].trim().replace(/\\\//g, "/"))
      : [];
    const xmlNextValues = /^<[\s\S]*>$/.test(value)
      ? [
          ...[...value.matchAll(/<(url|next|redirect|path|destination|target|callback)(?:\s[^>]*)?>([^<>]+)<\/\1>/gi)].map((m) => m[2].trim()),
          ...[...value.matchAll(/<(?:url|next|redirect|path|destination|target|callback)\s[^>]*(?:href|path|to|value)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)].map((m) => (m[1] ?? m[2]).trim()),
        ].map((v) => v.replace(/&amp;/gi, "&"))
      : [];
    const uniqueJsonNext = [...new Set(jsonNextValues)];
    const uniqueXmlNext = [...new Set(xmlNextValues)];
    const structuredNext = uniqueJsonNext.length === 1 ? uniqueJsonNext[0] : uniqueXmlNext.length === 1 ? uniqueXmlNext[0] : "";
    if (structuredNext && /^\S+$/.test(structuredNext)) value = structuredNext;
    // Konfigurasi multiline YAML/INI ("label: Afiliasi\nnext: /affiliate",
    // "[auth]\nredirect_url=/checkout") adalah tujuan sama; kunci env
    // NEXT_URL/REDIRECT_URL/return_url/url sebelumnya jatuh ke
    // dashboard. Hanya diambil bila tepat satu baris tujuan dan baris
    // lain berbentuk seksi/kunci=nilai; cek keamanan tetap berlaku
    // (next_url=/admin dan redirect_url=//evil.com tetap ditolak).
    if (/\n/.test(value)) {
      const lines = value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const nextLines = lines.map((l) => l.match(/^(?:[-*+]\s+)?(?:(?:next|redirect|return|destination)[_-]?(?:url|path|to)?|redirect to|return to|go to|lanjutkan ke|halaman tujuan|destination|buka|kunjungi|visit|open|lihat|next page|halaman berikutnya|tujuan|lanjut|halaman|url|path)\s*[:=]\s*(\S+)$/i)?.[1]).filter(Boolean);
      const configNext = nextLines.length === 1 ? nextLines[0] : "";
      if (configNext && lines.length >= 2 && lines.length <= 8 && lines.every((l) => /^\[[^\]]+\]$/.test(l) || /^(?:[-*+]\s+)?[A-Za-z0-9_.-]+(?: [A-Za-z0-9_.-]+)?\s*[:=]\s*\S.*$/.test(l))) value = configNext;
    }
    // Baris tabel markdown salin dokumen ("| Tujuan | /affiliate |")
    // adalah tujuan sama; cek keamanan di bawah tetap berlaku
    // ("| Tujuan | /admin |" tetap ditolak).
    const tableNext = value.match(/^\|\s*(?:(?:next|redirect|return|destination)[_-]?(?:url|path|to)?|redirect to|return to|go to|lanjutkan ke|halaman tujuan|destination|buka|kunjungi|visit|open|lihat|next page|halaman berikutnya|tujuan|lanjut|halaman|url|path)\s*\|\s*(\S+)\s*\|$/i);
    if (tableNext) value = tableNext[1].trim();
    const labelNext = value.match(/^(?:(?:next|redirect|return|destination)[_-]?(?:url|path|to)?|redirect to|return to|go to|lanjutkan ke|halaman tujuan|destination|buka|kunjungi|visit|open|lihat|next page|halaman berikutnya|tujuan|lanjut|halaman|url|path)\s*[:=\-,;\u2192]\s*(.+)$/i);
    if (labelNext && (/^\S+$/.test(labelNext[1]) || /^\[[^\]]*\]\(/.test(labelNext[1]))) value = labelNext[1].trim();
    const emojiNext = value.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+(.+)$/u);
    if (emojiNext && (/^\S+$/.test(emojiNext[1]) || /^\[[^\]]*\]\(/.test(emojiNext[1]))) value = emojiNext[1].trim();
    const emph = value.match(/^(?:``(.+)``|`([^`]+)`|\*\*(.+)\*\*|__(.+)__|~~(.+)~~|\*([^*]+)\*|_([^_]+)_)$/);
    if (emph) value = (emph[1] ?? emph[2] ?? emph[3] ?? emph[4] ?? emph[5] ?? emph[6] ?? emph[7]).trim();
    if (value === before) break;
  }
  const anchorNext = value.match(/^<a\s[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>.*<\/a>$/i);
  if (anchorNext) value = (anchorNext[1] ?? anchorNext[2] ?? anchorNext[3]).replace(/&amp;/gi, "&").trim();
  const mdNext = value.match(/^\[[^\]]*\]\(\s*<?([^()\s<>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)$/);
  if (mdNext) value = mdNext[1];
  for (let i = 0; i < 4; i++) {
    if (/^\([^()\s]+\)$/.test(value) || /^\[[^\[\]\s]+\]$/.test(value)
      || /^'[^'\s]+'$/.test(value) || /^"[^"\s]+"$/.test(value)
      || /^\u201c[^\u201c\u201d\s]+\u201d$/.test(value) || /^\u00ab[^\u00ab\u00bb\s]+\u00bb$/.test(value)
      || /^\u2039[^\u2039\u203a\s]+\u203a$/.test(value)) value = value.slice(1, -1);
    else break;
  }
  if (!/[?#]/.test(value)) value = value.replace(/[,;:!?]+$/, "").replace(/(?<![./])\.$/, "");
  // Tautan penuh host sendiri hasil salin dari browser/chat
  // ("https://portaluang.id/affiliate") adalah tujuan internal sama:
  // ambil path-nya saja, cek keamanan di bawah tetap berlaku. Host
  // penyamar (portaluang.id.evil.com, portaluang.id@evil.com) tidak
  // cocok pola ini dan tetap ditolak cek prefix.
  // Bentuk salin lain host sendiri yang sama: tanpa skema
  // ("portaluang.id/affiliate"), protocol-relative
  // ("//portaluang.id/affiliate"), dan titik akar FQDN
  // ("https://portaluang.id./affiliate") sebelumnya jatuh ke dashboard.
  // Host penyamar tetap tidak cocok: sesudah "portaluang.id" hanya
  // boleh titik akar tunggal lalu port baku/garis miring/akhir.
  // URL host sendiri ter-encode utuh hasil salin tautan dibungkus ulang
  // ("https%3A%2F%2Fportaluang.id%2Faffiliate", "%2F%2Fportaluang.id%2Faffiliate")
  // sebelumnya jatuh ke dashboard: decode sekali sebelum cek host,
  // semua cek keamanan di bawah tetap berlaku pada hasil decode.
  value = value.replace(/&#(\d+);|&#x([0-9a-f]+);/gi, (m, dec, hex) => { const ch = String.fromCharCode(parseInt(dec || hex, dec ? 10 : 16)); return /[\/:.?#=&%]/.test(ch) ? ch : m; });
  if (/^(?:https?%3a)?%2f%2f/i.test(value)) { try { value = decodeURIComponent(value); } catch { /* bentuk rusak ditolak cek prefix */ } }
  const fullUrl = value.match(/^(?:https?:)?\/\/(?:www\.)?portaluang\.id\.?(?::(?:443|80))?(\/[^\s]*)?$/i)
    || value.match(/^(?:www\.)?portaluang\.id\.?(?::(?:443|80))?(\/[^\s]*)?$/i);
  if (fullUrl) value = fullUrl[1] || "/";
  if (/^%2f/i.test(value)) { try { value = decodeURIComponent(value); } catch { /* bentuk rusak ditolak cek prefix */ } }
  // Huruf pathname ter-encode persen ("/%61ffiliate", "/app/dash%62oard")
  // dari tautan dibungkus ulang adalah rute sama: decode hanya karakter
  // tak-tercadang di pathname, %2f/%5c tetap ditolak cek di bawah dan
  // %2e yang membentuk ".." tetap ditolak cek segmen.
  {
    const cut = value.search(/[?#]/);
    const head = cut === -1 ? value : value.slice(0, cut);
    const tail = cut === -1 ? "" : value.slice(cut);
    value = head.replace(/%([0-9a-f]{2})/gi, (m, hex) => {
      const ch = String.fromCharCode(parseInt(hex, 16));
      return /[A-Za-z0-9\-._~]/.test(ch) ? ch : m;
    }) + tail;
  }
  while (value.startsWith("./")) value = value.slice(2);
  // Tautan salin-tempel bisa relatif tanpa garis miring awal
  // ("app/dashboard") atau berkapital di segmen pertama
  // ("/APP/dashboard", router tidak peka kapital): kanonikkan hanya
  // segmen prefix sah, sisa path/query/fragment tidak diubah.
  const rel = value.match(new RegExp(`^(${prefixes})(/|\\?|#|$)`, "i"));
  if (rel) value = "/" + value;
  const cap = value.match(new RegExp(`^/(${prefixes})(?=/|\\?|#|$)`, "i"));
  if (cap) value = "/" + cap[1].toLowerCase() + value.slice(1 + cap[1].length);
  if (!new RegExp(`^/(${prefixes})(/|\\?|#|$)`).test(value)) return "";
  // Karakter kontrol (mentah/ter-encode) ditolak di mana pun, tetapi
  // %2e/%2f/%5c dan backslash hanya berbahaya di pathname: di query/
  // fragment itu nilai data sah (mis. ?plan=a%2Fb) yang sebelumnya
  // membuang tujuan affiliate/checkout ke dashboard.
  if (/[\s\u0000-\u001f\u007f]/.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) return "";
  const pathname = value.split(/[?#]/)[0];
  if (/\\/.test(pathname) || /%(?:2e|2f|5c)/i.test(pathname)) return "";
  if (pathname.split("/").some((seg) => seg === "..")) return "";
  // Garis miring ganda / segmen "." di tengah rute internal sah
  // ("/app//dashboard", "/app/./dashboard") dikanonikkan, bukan
  // membuang tujuan ke dashboard; ".." tetap ditolak di atas dan
  // "//" di awal tidak pernah lolos cek prefix.
  let cleanPath = pathname; for (let i = 0; i < 8; i++) { const before = cleanPath; cleanPath = cleanPath.replace(/\/{2,}/g, "/").replace(/\/\.\//g, "/").replace(/\/\.$/, ""); if (cleanPath === before) break; }
  return cleanPath + value.slice(pathname.length);
}

// Boolean admin bentuk string/angka ("false"/0/"nonaktif") dari data
// fallback sebelum sync pricing selesai tidak boleh terbaca aktif.
function planBoolValue(v: unknown): boolean | null {
  if (v === false || v === 0) return false;
  if (v === true || v === 1) return true;
  if (typeof v === "string") {
    const t = v.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    if (["false", "0", "00", "000", "no", "off", "nonaktif", "non aktif", "tidak aktif", "inactive", "disabled", "tidak", "habis", "sold out", "soldout", "unavailable", "tidak tersedia", "penuh", "closed", "tutup", "stok habis", "out of stock", "kuota penuh", "quota full", "full", "sold", "stok kosong", "tidak ada stok", "kuota habis", "limit tercapai", "terjual habis", "habis terjual", "tidak dijual", "not for sale", "discontinued", "dihentikan", "berakhir", "expired", "kedaluwarsa", "coming soon", "segera hadir", "belum tersedia", "belum dibuka", "belum buka", "not yet available", "pre order", "preorder", "waitlist", "daftar tunggu", "maintenance", "pemeliharaan", "sedang maintenance", "under maintenance", "archived", "arsip", "diarsipkan", "draft", "draf", "hidden", "tersembunyi", "disembunyikan", "paused", "dijeda", "suspended", "ditangguhkan", "private", "privat", "internal", "not available", "non available", "temporarily unavailable", "currently unavailable", "not active", "deactivated", "belum aktif", "dinonaktifkan", "ditutup", "sudah tutup", "not ready", "belum siap", "wait list", "quota exceeded", "limit reached", "full quota", "slot penuh", "kursi penuh", "no longer available", "sudah tidak aktif", "tidak aktif lagi", "sedang tutup", "tutup sementara", "temporarily closed", "currently closed", "registration closed", "pendaftaran ditutup", "fully booked", "kuota sudah habis", "slot sudah penuh", "available soon", "segera tersedia", "temporarily out of stock", "sementara habis", "currently full", "sedang penuh", "temporarily full", "sementara penuh", "permanently closed", "tutup permanen", "tidak beroperasi", "nonaktif sementara", "sementara nonaktif", "temporarily disabled", "temporarily inactive", "currently inactive", "sedang nonaktif", "sold out permanently", "dibekukan", "beku", "frozen", "on hold", "ditahan", "sementara ditahan", "temporarily suspended", "suspended temporarily", "ditarik", "withdrawn", "retired", "pensiun", "end of life", "deprecated", "usang", "sunset", "dihapus", "deleted", "removed"].includes(t)) return false;
    if (["true", "1", "01", "001", "yes", "on", "aktif", "active", "enabled", "ya", "tersedia", "available", "open", "buka", "ready", "in stock", "stok tersedia", "ada stok", "masih tersedia", "masih ada", "stok ada", "dijual", "for sale", "on sale", "sudah tersedia", "tersedia sekarang", "sudah buka", "available now", "now available", "live", "online", "published", "terbit", "diterbitkan", "visible", "tampil", "ditampilkan", "public", "publik", "activated", "diaktifkan", "sudah aktif", "currently available", "still available", "masih buka", "sedang buka", "open now", "buka sekarang", "registration open", "pendaftaran dibuka", "now open", "currently open", "limited stock", "stok terbatas", "low stock", "stok menipis", "almost full", "hampir penuh", "hampir habis", "almost sold out", "nearly sold out", "few left", "sisa sedikit", "back in stock", "restocked", "stok kembali", "stok kembali tersedia", "now in stock", "kembali tersedia", "available again", "dibuka kembali", "reopened", "now reopened", "kembali dibuka", "baru", "new", "just launched", "baru rilis", "baru diluncurkan", "relaunched", "diluncurkan kembali", "now live", "sudah live", "go live"].includes(t)) return true;
  }
  return null;
}

// Harga paket fallback bisa string tergrup ("49.000"/"Rp 349.000,00") atau
// rusak (null/NaN/negatif): harga rusak tidak boleh tampil "Rp NaN" dan
// tetap bisa dipilih sampai ditolak checkout. Selaras lane pricing:
// bilangan bulat, positif minimum Rp1, hex/notasi ilmiah ditolak.
function planPrice(v: unknown): number | null {
  let n: number | null = null;
  if (typeof v === "number" && Number.isFinite(v)) n = v;
  else if (typeof v === "string") {
    const t = v.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim().replace(/^(rp\.?|idr)\s*/i, "").replace(/\s*(rupiah|,-)$/i, "").trim();
    if (/^\d{1,3}([.]\d{3})+(,\d{1,2})?$/.test(t)) n = Number(t.replace(/\./g, "").replace(",", "."));
    else if (/^\d{1,3}([,]\d{3})+(\.\d{1,2})?$/.test(t)) n = Number(t.replace(/,/g, ""));
    else if (/^\d+(\.\d+)?$/.test(t)) n = Number(t);
  }
  if (n === null || !Number.isFinite(n) || n < 0 || n > 100000000000) return null;
  return n === 0 ? 0 : Math.max(1, Math.round(n));
}

// Teks paket admin/fallback non-string (objek/angka) tidak boleh dirender
// sebagai child React / "[object Object]": hanya string, dipotong aman.
function planText(v: unknown, fallback: string, max = 120) {
  // Teks yang hanya berisi karakter format/bidi/kontrol dianggap kosong:
  // sebelumnya lolos trim lalu tampil pill/judul kosong atau membalik
  // urutan teks kartu paket.
  const clean = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim() : "";
  return clean ? Array.from(clean).slice(0, max).join("") : fallback;
}

// Paket nonaktif/tidak tersedia/kuota habis dari admin realtime tidak boleh
// bisa dipilih di Register (Pricing sudah menonaktifkannya): tanpa guard ini
// pengguna mendaftar untuk paket yang baru ditolak di checkout.
// Nama/kota hasil tempel dibersihkan dari karakter kontrol/bidi/format
// dan fullwidth dinormalisasi, agar yang divalidasi, dihitung batas
// 100 karakter, dan disimpan server adalah bentuk yang sama.
function cleanPersonText(value: string) {
  return value.normalize("NFKC").replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim();
}

function planSelectable(plan: any) {
  if (!plan) return false;
  // Boolean admin bentuk string/angka ("false"/0) dari data fallback
  // sebelum sync pricing selesai tidak boleh terbaca aktif: selaras
  // normalisasi boolean lane pricing.
  if (planBoolValue(plan.isActive) === false || planBoolValue(plan.available) === false) return false;
  if (planPrice(plan.price) === null) return false;
  // Selaras Pricing: remainingQuota rusak (NaN/Infinity) jangan langsung
  // mengunci/membuka paket — hitung dari kuota; kuota total <1 tetap habis
  // walau remainingQuota parsial bertentangan.
  // Kuota bentuk string desimal polos ("0"/"10") dari admin/fallback
  // ikut terbaca; hex/notasi ilmiah data rusak tetap ditolak.
  const finite = (v: unknown) => { if (typeof v === "number") return Number.isFinite(v) ? v : null; if (typeof v !== "string") return null; const t = v.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim(); if (/^-?\d{1,3}([.]\d{3})+$/.test(t)) return Number(t.replace(/\./g, "")); if (/^-?\d{1,3}([,]\d{3})+$/.test(t)) return Number(t.replace(/,/g, "")); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  const quota = finite(plan.quota);
  if (quota !== null && quota < 1) return false;
  const remaining = finite(plan.remainingQuota);
  if (remaining !== null) return remaining >= 1;
  if (quota !== null) return quota - (finite(plan.soldCount) ?? 0) - (finite(plan.reservedCount) ?? 0) >= 1;
  return true;
}

// localStorage bisa melempar di mode privat/storage diblokir: baca referral
// tidak boleh meng-crash halaman, dan simpan referral/device sesudah akun
// terbentuk tidak boleh menggagalkan navigate ke checkout/affiliate.
// Pengganti trial yang sudah diklaim: paket non-trial pertama yang benar-
// benar tersedia. Annual bisa dinonaktifkan/kuota habis/dihapus admin
// realtime — memaksa pindah ke annual membuat tidak ada kartu terpilih
// dan tombol Daftar terkunci tanpa penjelasan yang tepat.
function trialFallbackPlanId(): SubscriptionPlanId | "" {
  const alt = SUBSCRIPTION_PLANS.find((p) => p.id !== "free_trial" && planSelectable(p));
  return (alt?.id as SubscriptionPlanId) || "";
}

// Id paket dari URL/storage: paket custom admin (di luar 4 bawaan) sah dan
// Pricing menautkan /register?plan=<id custom> — daftar id tetap lama
// membuangnya lalu jatuh ke trial. Id bawaan dikanonikkan huruf kecil +
// zero-width dibuang (selaras findPlanById pricing), id custom tetap peka
// huruf persis. Belum ketemu bisa berarti sync pricing belum selesai.
function resolvePlanId(raw: string | null | undefined): SubscriptionPlanId | "" {
  if (!raw) return "";
  // ?plan=ｍｏｎｔｈｌｙ fullwidth hasil salin-tempel adalah paket yang
  // sama; id custom tetap dicocokkan persis sesudah normalisasi ini.
  const clean = raw.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  const canonical = ["free_trial", "monthly", "semi_annual", "annual"].includes(lower) ? lower : clean;
  return SUBSCRIPTION_PLANS.some((plan) => plan.id === canonical) ? canonical : "";
}

function storageGet(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* atribusi tetap dicoba via API */ }
}

// Digit non-Latin hasil tempel (Arab-Indic ١٢٣, Devanagari, Bengali, Thai)
// tidak diubah NFKC dan sebelumnya terstrip kosong dari OTP/referral.
function normalizeDigits(value: string) {
  return value.normalize("NFKC").replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const c = ch.codePointAt(0) || 48;
    const base = c >= 0x0E50 ? 0x0E50 : c >= 0x09E6 ? 0x09E6 : c >= 0x0966 ? 0x0966 : c >= 0x06F0 ? 0x06F0 : 0x0660;
    return String(c - base);
  });
}

// Tempel OTP dari SMS/email berformat ("Kode OTP Anda 123456, berlaku
// 5 menit") sebelumnya semua digit digabung lalu dipotong 6 pertama:
// digit tanggal/nomor di depan kode bisa menggeser kode yang terkirim.
// Ambil urutan 6 digit mandiri pertama; bentuk terpisah "123-456"
// tetap digabung seperti sebelumnya.
function cleanOtpInput(value: string) {
  const normalized = normalizeDigits(value);
  // Tempel SMS/email bisa memuat angka 6 digit lain sebelum kode
  // ("Transaksi Rp500000. Kode OTP Anda 123456"): kode yang mengikuti
  // kata kunci OTP/kode/verifikasi didahulukan, termasuk bentuk
  // terpisah "123 456"/"123-456" sesudah kata kunci. Tanpa kata kunci
  // (ketik manual / "123456 adalah kode OTP") perilaku lama tetap.
  // Kata kunci wajib berdiri sendiri: "barcode 123456" / "kodepos
  // 123456" sebelumnya ikut memicu dan memilih angka sesudahnya,
  // mengalahkan kode OTP asli di belakang. Bentuk "kodenya"/"OTP-nya"
  // dan "OTP123456" tetap dikenali.
  for (const kw of normalized.matchAll(/\b(?:otp|kode|verifikasi|verification|passcode|authcode|otpcode|sandi sekali pakai|kata sandi sekali pakai|password sekali pakai|kata laluan sekali pakai|(?:temporary|single[- ]use|disposable) password|(?:kata sandi|sandi|password) (?:sementara|satu kali(?: pakai)?)|secret (?:number|digits|code|pin)|(?:kode|angka|nomor) rahasia|(?:angka|nomor|digit) (?:verifikasi|konfirmasi|keamanan|akses|masuk)|one[- ]time(?: code| password| pin| passcode)?|security (?:code|pin|number|digits)|auth(?:entication)? (?:code|pin|number|digits)|(?:login|confirmation|access|verification) (?:code|pin|number|digits)|(?:2fa|mfa|authenticator)(?: code| pin)?|(?:angka|nomor|sandi) masuk|kata sandi masuk|(?:login|access|entry) digits|pass number|pass digits|authentication (?:digits|number)|(?:angka|nomor|digit) otentikasi|(?:login|entry|access) number|kunci (?:masuk|akses)|(?:access|entry|login) key|token|pin|code)(?:nya|-nya|s)?(?![a-z])/gi)) {
    // "123456 adalah kode OTP, berlaku sampai 202612": kata kunci
    // sesudah kode tidak boleh membuat tanggal di belakangnya
    // dipilih; lewati kata kunci bentuk "adalah/is your ...".
    // "your passcode is 123456" kode sesudah kata kunci, bukan
    // bentuk "123456 is your code": jangan skip bila sesudah kata
    // kunci ada "is"/":"/"=" yang menunjuk kode di belakangnya.
    const afterKw = normalized.slice(kw.index + kw[0].length, kw.index + kw[0].length + 16);
    if (!/^\s*(?:(?:number|code|pin)\s+)?(?:is\b|:|=)/i.test(afterKw) && (/(adalah|is your|is the)\b[^0-9]*$/i.test(normalized.slice(Math.max(0, kw.index - 24), kw.index)) || /your\s*$/i.test(normalized.slice(Math.max(0, kw.index - 16), kw.index)))) {
      // Kode di depan kata kunci ("Rp500000 dibayar. 123456 adalah
      // kode OTP Anda, berlaku sampai 202612") adalah kodenya, bukan
      // angka 6 digit pertama di teks dan bukan tanggal di belakang.
      const pre = normalized.slice(Math.max(0, kw.index - 48), kw.index).match(/(?:^|\D)(\d{6}|\d{3}[\s.\/:\-_\u2010-\u2015\u2212\u00b7\u2022|]\d{3})(?!\d)\D*$/);
      if (pre) return pre[1].replace(/\D/g, "");
      continue;
    }
    const window = normalized.slice(kw.index, kw.index + 80);
    // Bentuk terpisah sesudah kata kunci juga 123.456, 12 34 56, dan
    // 1 2 3 4 5 6 (format SMS umum): sebelumnya hanya 123456/123-456
    // yang dikenali sehingga tempelan berformat dengan angka lain di
    // depan memilih angka yang salah.
    // Yang dipilih kemunculan paling awal di jendela, bukan pola
    // pertama: "OTP 12 34 56 berlaku 202612" kodenya bentuk terpisah
    // di depan, bukan tanggal 6 digit di belakang.
    const near = [/(?:^|\D)(\d{6})(?!\d)/, /(?:^|\D)(\d{3}[\s.\/:\-_\u2010-\u2015\u2212\u00b7\u2022|]\d{3})(?!\d)/,
      /(?:^|\D)(\d{2}[\s\-_\u2010-\u2015\u2212\u00b7\u2022|]\d{2}[\s\-_\u2010-\u2015\u2212\u00b7\u2022|]\d{2})(?!\d)/, /(?:^|\D)(\d(?:[\s\-_\u2010-\u2015\u2212\u00b7\u2022|]\d){5})(?!\d)/]
      .map((re) => window.match(re))
      .filter(Boolean)
      .sort((a, b) => (a!.index! + a![0].length - a![1].length) - (b!.index! + b![0].length - b![1].length))[0];
    if (near) return near[1].replace(/\D/g, "");
  }
  const standalone = normalized.match(/(?:^|\D)(\d{6})(?!\d)/);
  return (standalone ? standalone[1] : normalized.replace(/\D/g, "")).slice(0, 6);
}

// Tempel kode referral bisa berupa tautan afiliator utuh
// (https://portaluang.id/register?ref=PU0001) atau kalimat
// ("Kode referral saya PU0001"): sebelumnya semua huruf/angka
// digabung lalu dipotong 12 sehingga kode sah hancur jadi
// "HTTPSPORTALU". Kode PU+4-10 digit yang berdiri sendiri
// diekstrak; ketik manual parsial tetap apa adanya, dan kode
// kelebihan digit tidak dipotong diam-diam jadi kode afiliator
// lain (validasi format saat blur/daftar yang menolaknya).
function cleanReferralInput(value: string) {
  let text = normalizeDigits(value);
  if (text.includes("%")) { try { text = decodeURIComponent(text); } catch { /* bentuk rusak divalidasi apa adanya */ } }
  const upper = text.toUpperCase();
  const found = upper.match(/(?:^|[^A-Z0-9])(PU\d{4,10})(?![A-Z0-9])/);
  if (found) return found[1];
  return upper.replace(/[^A-Z0-9]/g, "").slice(0, 20);
}

function retryAfterSeconds(data: any, res: Response) {
  // Server memakai field retryAfterSec; bentuk lain tetap diterima.
  // Kandidat dicoba berurutan: nilai body 0/rusak tidak boleh menutupi
  // header Retry-After yang sah.
  const candidates = [data?.retryAfterSeconds, data?.retryAfterSec, data?.retryAfter, res.headers.get("retry-after")];
  for (const raw of candidates) {
    let n = NaN;
    if (typeof raw === "number") n = raw;
    else if (typeof raw === "string") {
      const t = raw.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
      if (/^\d+(\.\d+)?$/.test(t)) n = Number(t);
      // Tanggal hanya bentuk HTTP-date/ISO datetime yang jelas: string
      // sampah seperti "2027-01-01" sebelumnya terparse Date.parse
      // jadi tanggal masa depan dan mengunci tombol kirim ulang 600 detik.
      else if (/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(t)
        || /^[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/.test(t)
        || /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/.test(t)
        || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(t)) {
        const dateMs = Date.parse(t);
        if (Number.isFinite(dateMs)) n = (dateMs - Date.now()) / 1000;
      }
    }
    if (Number.isFinite(n) && n > 0) return Math.min(600, Math.max(5, Math.ceil(n)));
  }
  return 0;
}

// Token sesi/claim dari payload rusak tidak boleh tersimpan apa adanya:
// spasi tepi membuat header Authorization beda dari token asli, spasi/
// kontrol di tengah dan token raksasa adalah payload korup, bukan sesi sah.
function cleanAuthToken(value: unknown) {
  if (typeof value !== "string") return "";
  const token = value.trim();
  return token && token.length <= 8192 && !/[\s\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/.test(token) ? token : "";
}

export default function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();
  // Harga/kuota/ketersediaan/durasi trial realtime admin: tanpa hook ini
  // kartu paket Register basi sampai pengguna mengetik (Pricing/Home sudah
  // rerender saat plans-updated, Register ketinggalan).
  const plansVersion = useSubscriptionPlansVersion();

  const formSectionRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const otpOverlayRef = useRef<HTMLDivElement>(null);
  const otpLoadingRef = useRef(false);
  // v7: penjaga sinkron anti dobel-submit. Tombol verifikasi
  // disabled saat loading tidak cukup: Enter di input tetap
  // men-submit form, dan klik ganda cepat lolos sebelum state
  // loading ter-render. Ref yang sama menjaga kirim-ulang agar
  // verifikasi dan kirim kode baru tidak balapan.
  const otpBusyRef = useRef(false);
  const otpFocusScrollTimer = useRef<number | undefined>(undefined);
  const otpRefocusTimer = useRef<number | undefined>(undefined);
  const referralSeqRef = useRef(0);
  const lastOtpEmailRef = useRef("");

  const nextParam = searchParams.get("next") || "";
  const safeNext = safeNextPath(nextParam, "affiliate|app");
  const initialPlanParam = searchParams.get("plan");
  const defaultPlan: SubscriptionPlanId = resolvePlanId(initialPlanParam) || getSavedSelectedPlan() || "free_trial";

  // Email valid dari Login (?email=) diisi awal agar tidak mengetik ulang;
  // param rusak diabaikan seperti di ForgotPassword.
  const [email, setEmail] = useState(() => { const v = cleanEmail(searchParams.get("email") || ""); return isValidEmail(v) ? v : ""; });
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [referralCode, setReferralCode] = useState(() =>
    // Digit non-Latin (Arab-Indic dll) dari tautan/storage dinormalisasi
    // seperti isian manual: ?ref=PU٠٠٠١ sebelumnya hilang diam-diam.
    // Param tidak valid jatuh ke kode sah tersimpan, tidak menimpanya.
    (() => { const norm = (raw: string | null) => { const v = cleanReferralInput(raw || ""); return /^PU\d{4,10}$/.test(v) ? v : ""; }; return norm(searchParams.get("ref")) || norm(storageGet("pu_affiliate_ref")); })());
  const [referralMsg, setReferralMsg] = useState("");
  // Status valid referral disimpan eksplisit, bukan ditebak dari isi pesan:
  // pesan server "Kode referral tidak valid, ..." mengandung "valid,"
  // sehingga tebakan substring lama menampilkannya hijau seolah sukses.
  const [referralValid, setReferralValid] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(defaultPlan);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  // Error yang sama persis berulang (klik lagi tanpa mengubah isian)
  // sebelumnya tidak memicu efek scroll dan role=alert tidak mengumumkan
  // ulang karena state/node tidak berubah: seq memaksa keduanya jalan lagi.
  const showError = (msg: string) => { setError(msg); setErrorSeq((s) => s + 1); };
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Guard ref sinkron anti dobel-submit Daftar: state submitting belum
  // tentu ter-render saat Enter/klik kedua datang di tick yang sama.
  // (Verifikasi/kirim ulang OTP sudah dijaga otpBusyRef di bawah.)
  const registerInFlightRef = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);

  // OTP Verification State
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [otpError, setOtpError] = useState("");
  // OTP sudah benar tetapi pembuatan akun sesudahnya gagal: claim token
  // disimpan agar pengguna bisa menyelesaikan pendaftaran tanpa kode OTP
  // baru (kode lama sudah hangus, cooldown kirim ulang masih berjalan).
  const [pendingClaimToken, setPendingClaimToken] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  // v8: nonce agar error/info yang sama persis (salah OTP dua kali)
  // tetap diumumkan ulang role=alert/status — tanpa remount,
  // teks identik tidak memicu pengumuman screen reader kedua.
  const [otpNoticeNonce, setOtpNoticeNonce] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  // Selama submit/OTP berjalan atau modal OTP terbuka, isian + pilihan paket
  // dikunci: OTP/claim token terikat email yang dikirim, mengubah email/paket
  // di tengah jalan membuat akun terbentuk untuk data yang tidak lagi tampil.
  const formBusy = submitting || otpLoading || otpModalOpen;
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const otpSubmitRef = useRef<HTMLButtonElement>(null);

  // Claim token tersimpan membuat kolom OTP disabled: autoFocus gagal dan
  // fokus yang tadinya di kolom OTP jatuh ke body, Tab lolos dari modal.
  // Arahkan fokus ke tombol Selesaikan Pendaftaran, termasuk saat modal
  // dibuka lagi selama cooldown dengan claim yang masih tersimpan.
  useEffect(() => {
    if (otpModalOpen && pendingClaimToken) otpSubmitRef.current?.focus({ preventScroll: true });
  }, [otpModalOpen, pendingClaimToken]);

  const authRedirectedRef = useRef(false);
  useEffect(() => {
    if (authRedirectedRef.current || !checkIsAuthenticated()) return;
    const resolved = resolvePlanId(initialPlanParam);
    const go = (planId: SubscriptionPlanId) => {
      if (authRedirectedRef.current) return;
      authRedirectedRef.current = true;
      saveSelectedPlan(planId);
      navigate(safeNext || `/checkout?plan=${encodeURIComponent(planId)}`, { replace: true });
    };
    // ?plan=<custom> yang belum ada di daftar bisa berarti sync pricing
    // belum selesai: jangan lempar pengguna login ke checkout trial.
    // Tunggu sync pertama; 4 detik tanpa hasil (sync gagal/param sampah)
    // tetap jalan dengan paket bawaan agar tidak macet di halaman ini.
    if (initialPlanParam && !resolved && plansVersion === 0) {
      const t = setTimeout(() => go(defaultPlan), 4000);
      return () => clearTimeout(t);
    }
    go(resolved || defaultPlan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plansVersion]);

  useEffect(() => { saveSelectedPlan(selectedPlanId); }, [selectedPlanId]);

  // Scroll-lock bocor dari sheet/modal halaman sebelumnya (body inline
  // overflow:hidden tertinggal) membuat halaman registrasi tidak bisa
  // di-scroll mouse/touch. Bersihkan saat masuk, kecuali memang ada
  // overlay yang sedang terbuka.
  useEffect(() => {
    if (!document.querySelector('div.fixed.inset-0')) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
  }, []);

  // Modal OTP: kunci scroll halaman belakang selama terbuka (wheel/
  // touch/keyboard tidak menggeser form di belakang), pulihkan persis
  // nilai sebelumnya saat tutup/unmount agar tidak bocor mengunci
  // halaman berikutnya. Escape menutup, fokus OTP tanpa lompat scroll.
  // v4: fokus terperangkap di dalam modal (Tab tidak lari ke form
  // belakang) dan dikembalikan ke elemen pemicu saat tutup; overlay
  // mengikuti visualViewport agar di iOS (100dvh tidak menyusut saat
  // keyboard terbuka) sheet + tombol sticky tidak tertutup keyboard.
  useEffect(() => {
    if (!otpModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const openPath = window.location.pathname;
    document.body.style.overflow = 'hidden';
    // v6: kunci html juga — di Safari rubber-band/geser halaman
    // belakang bisa lewat elemen html walau body sudah fixed/hidden.
    document.documentElement.style.overflow = 'hidden';
    // v5 iOS: overflow:hidden di body tidak mempan di Safari (halaman
    // belakang tetap bisa digeser/rubber-band dan visualViewport
    // offsetTop ikut meloncat saat keyboard membuka). Kunci body
    // position:fixed di posisi scroll sekarang, pulihkan persis saat
    // tutup. Desktop (pointer halus) cukup overflow agar tidak ada
    // lompatan lebar scrollbar.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const lockY = window.scrollY;
    const prevBody = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
    };
    if (coarse) {
      document.body.style.position = 'fixed';
      document.body.style.top = `-${lockY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
    }
    const prevFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !e.isComposing && e.keyCode !== 229) {
        // Sama seperti tap backdrop: jangan tutup di tengah
        // verifikasi/kirim ulang, error hasil request bisa hilang
        // di modal tertutup dan user terdampar.
        if (!otpLoadingRef.current) setOtpModalOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !otpOverlayRef.current) return;
      const focusables = Array.from(otpOverlayRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      )).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // v6: fokus bisa berada di luar modal (tap backdrop di iOS
      // memindahkan fokus ke body); Tab berikutnya jangan lari ke
      // form registrasi di belakang — tarik kembali ke modal.
      if (!focusables.includes(document.activeElement as HTMLElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const vv = window.visualViewport;
    let syncRaf = 0;
    // v10 histeresis ambang mode: URL bar Android landscape
    // muncul/hilang menggeser vv.height puluhan px melewati
    // ambang 360/520 berulang, layout modal meloncat-loncat di
    // bawah jari. Mode masuk di ambang, keluar 28px di atasnya.
    let compactOn = false;
    let shortOn = false;
    // v11: histeresis juga untuk tiny/micro/nano/short-tight.
    // Menggeser divider split-screen portrait melewati ambang
    // 430/250/195/170 berulang membuat label/info/header
    // muncul-hilang dan layout meloncat di bawah jari (v10
    // hanya compact/short yang ber-histeresis). Masuk di
    // ambang, keluar 16-28px di atasnya.
    let tinyOn = false;
    let microOn = false;
    let nanoOn = false;
    let shortTightOn = false;
    // v16: latch info+error sama-sama tinggi (email sangat
    // panjang / pesan server panjang, masing-masing mendekati
    // cap 7rem). Sekali terukur tinggi tetap dianggap tinggi
    // selama keduanya tampil — sesudah mode short menyala
    // tingginya terpotong 3.5rem/info tersembunyi, ukur ulang
    // akan mematikan short lalu menyalakannya lagi flip-flop.
    let tallNoticesOn = false;
    // v19: canvas dipakai ulang untuk mengukur wrap kata info
    // tersembunyi; cache per teks/font/lebar agar scroll vv
    // beruntun tidak mengukur ulang teks yang sama.
    const noticeMeasureCtx = document.createElement('canvas')
      .getContext('2d');
    let noticeMeasureCache = { key: '', lines: 1 };
    const applyViewport = () => {
      syncRaf = 0;
      const overlay = otpOverlayRef.current;
      if (!overlay || !vv) return;
      overlay.style.height = `${vv.height}px`;
      overlay.style.top = `${vv.offsetTop}px`;
      overlay.style.bottom = 'auto';
      // Pinch-zoom/landscape: lebar + offset kiri ikut visualViewport
      // agar sheet tidak melebar keluar area terlihat.
      overlay.style.width = `${vv.width}px`;
      overlay.style.left = `${vv.offsetLeft}px`;
      overlay.style.right = 'auto';
      // Keyboard terbuka: safe-area bawah sudah tertutup keyboard,
      // padding safe-area aksi sticky jadi celah dobel di atas
      // keyboard (env() tetap 34px di iPhone). Tandai untuk CSS.
      // v6: pinch-zoom juga menyusutkan vv.height — tanpa guard
      // scale, zoom dianggap keyboard (padding safe-area hilang)
      // dan mode ringkas menyala padahal user sedang memperbesar.
      const zoomed = (vv.scale ?? 1) > 1.01;
      const kbOpen = !zoomed && window.innerHeight - vv.height > 120;
      overlay.dataset.kb = kbOpen ? '1' : '0';
      // Landscape/area terlihat sangat pendek (<360px; portrait
      // keyboard ~420px tetap normal): mode ringkas (CSS) agar
      // header+input+aksi muat tanpa scroll mentok.
      compactOn = !zoomed && (compactOn ? vv.height < 388 : vv.height < 360);
      overlay.dataset.compact = compactOn ? '1' : '0';
      // v7: landscape+keyboard vv ~200px dengan error tampil
      // membuat form terdesak 0px di v6 (header+error+aksi saja
      // memenuhi sheet, input tertutup tombol ter-pin). Mode
      // tiny (<250px) dan micro (<195px) memadatkan header/
      // error/aksi di CSS agar input 44px + tombol tetap muat.
      tinyOn = !zoomed && (tinyOn ? vv.height < 266 : vv.height < 250);
      overlay.dataset.tiny = tinyOn ? '1' : '0';
      microOn = !zoomed && (microOn ? vv.height < 211 : vv.height < 195);
      overlay.dataset.micro = microOn ? '1' : '0';
      // v8 nano (<170px): header+error+input+aksi tidak muat
      // walau micro; CSS menyembunyikan judul visual (tombol
      // tutup tetap 44px melayang) agar input tidak terpotong.
      nanoOn = !zoomed && (nanoOn ? vv.height < 186 : vv.height < 170);
      overlay.dataset.nano = nanoOn ? '1' : '0';
      // v9 landscape lebar tapi pendek (tablet/fold + keyboard,
      // vv 360-519px): compact mati, tapi padding sm + header +
      // info + error memakan form sampai input/resend terdesak
      // scroll. Mode short khusus landscape (portrait keyboard
      // ~420px tetap normal) memadatkan di CSS.
      // v10: short juga untuk portrait pendek tanpa keyboard
      // (split-screen/fold vv 360-519px, kb=0 karena innerHeight
      // ikut menyusut) — di v9 info+error memakan form sampai
      // input terpotong.
      // v15: portrait + keyboard vv 360-469px ternyata sama
      // terdesaknya (terukur replika v14 info+error EN tampil:
      // 360x380 form 40px input 52px terpotong, 320x360 form
      // 4px, 430x440 kirim ulang terdorong keluar form) karena
      // compact mati di >=360px dan short mati khusus bentuk
      // ini. Short kini menyala juga portrait keyboard di
      // bawah 470px (di atasnya form cukup: 430x470 kirim
      // ulang ikut terlihat tanpa mode ringkas); histeresis
      // keluar 28px di atas ambang masuk masing-masing bentuk
      // agar animasi keyboard/URL bar tidak flip-flop.
      const kbPortrait = kbOpen && vv.width <= vv.height;
      // v16: ambang v15 (470/520px) diukur dengan teks EN
      // standar (info+error ±152px). Email sangat panjang /
      // pesan server panjang membuat keduanya mendekati cap
      // 7rem (terukur replika info+error 203-220px): portrait
      // + keyboard vv 470-539px form tinggal 61-91px, input
      // terpotong dan kirim ulang terdorong keluar walau
      // short mati. Bila keduanya terukur tinggi (>160px,
      // standar 152px tidak ikut), ambang masuk short naik
      // ke 570px; latch di atas menjaga tidak flip-flop dan
      // lepas begitu salah satu notice hilang. Ambang juga
      // diskalakan root font (teks besar 125% = konten rem
      // 1,25x lebih tinggi di vv px yang sama).
      const rootScaleRaw = Math.min(3, Math.max(1,
        (parseFloat(getComputedStyle(document.documentElement)
          .fontSize) || 16) / 16));
      const rootScale = Math.min(1.5, rootScaleRaw);
      const infoEl = overlay.querySelector<HTMLElement>('#otp-info');
      const errorEl = overlay.querySelector<HTMLElement>('#otp-error');
      // v17: ukur tinggi alami notice, bukan hanya offsetHeight.
      // Notice yang muncul saat short sudah menyala terpotong
      // 3.5rem (info portrait bahkan tersembunyi visual 1px),
      // jadi offsetHeight v16 tidak pernah melewati 160px dan
      // latch tidak terpasang: keyboard ditutup ke vv 470-569px
      // short mati satu frame, form terdesak, lalu resize
      // berikutnya menyalakannya lagi (flip yang dicatat v16).
      // scrollHeight memberi tinggi konten penuh walau terpotong
      // cap; info tersembunyi nowrap diestimasi dari scrollWidth
      // (lebar teks satu baris) dibagi lebar sheet.
      // v18: normalisasi ukuran ke mode normal. Di mode
      // short/compact padding notice dipadatkan (8px vs
      // 10/12px) dan di tiny font/line-height error dikecilkan,
      // jadi scrollHeight mentah mengecil 8-16px untuk dua
      // notice: notice borderline (alami normal 161-176px)
      // terukur <=160px saat short menyala, latch gagal, lalu
      // flip lagi saat keyboard ditutup. Estimasi info
      // tersembunyi v17 juga membagi scrollWidth dengan
      // vv.width-48, padahal sheet maks 448px (max-w-md) —
      // di tablet portrait 640-768px lebar teks sebenarnya
      // ~334px, bukan ~600-720px, jadi jumlah baris
      // terestimasi separuhnya dan latch gagal. Sekarang:
      // tinggi konten diskalakan ke line-height normal +
      // padding normal, dan lebar teks dari lebar notice
      // saudaranya yang terlihat (error) / konten sheet.
      // v19: normalisasi ke satuan dasar (root 16px) dari
      // jumlah baris, bukan tinggi px terukur. v18 mengalikan
      // line-height/padding dan ambang latch dengan rootScale
      // yang sama sehingga klasifikasinya sebenarnya berbasis
      // baris, tetapi lebar teks info tersembunyi dikurangi
      // ikon+gap tetap 24px dan padding ter-cap 1,5x: di root
      // font 200% ikon w-4 + gap-2 sebenarnya 48px dan padding
      // normal sm 48px, jadi textW v18 terlalu lebar 36px dan
      // baris terhitung kurang. Estimasi ceil(total/lebar) v18
      // juga mengabaikan sisa ruang wrap kata: tiga kata 150px
      // di teks 262px terhitung 2 baris padahal tampil 3 baris.
      // Sekarang baris terlihat dibaca dari span teks (bebas
      // ikon/padding/border/scrollHeight), baris tersembunyi
      // dihitung greedy per kata/segmen dengan canvas (kata
      // panjang dipecah per karakter seperti break-words), dan
      // lebar teks memakai padding/ikon/gap skala root asli.
      // v20: titik putus baris disamakan dengan browser
      // (terukur Chromium headless, monospace 10 char/baris).
      // v19 me-collapse semua \s jadi spasi, padahal NBSP
      // tidak bisa putus dan U+3000 lebar penuh: teks
      // "aaaaaaaaaa NBSP bbbbbbbbbb cccccccccc" tampil 4
      // baris, v19 menghitung 3, latch bisa gagal. Peluang
      // putus sesudah ? – … 。、！？；： dan sesudah ZWSP/
      // soft-hyphen juga belum dimodelkan v19 (token
      // "bbbbb?ccccc?ddddd" sesudah kata pendek tampil 4
      // baris, v19 char-fill menghitung 3; sebaliknya ZWSP
      // mengisi sisa baris, v19 menghitung kelebihan 1).
      // Em dash putus di depannya. Sekarang hanya whitespace
      // collapsible yang di-collapse, segmen dipotong di
      // titik putus tersebut, dan segmen panjang dipecah per
      // grapheme cluster (emoji ZWJ/tanda gabung tidak
      // dihitung per code point).
      // v22 (union dua varian v21, jangan gabung terpisah):
      // U+202F narrow NBSP itu glue seperti NBSP, bukan
      // titik putus (terukur "aa<U+202F>b10 cc" 2 baris,
      // model lama 3); dan chunk diawali NBSP yang lebih
      // lebar dari baris sesudah segmen break-after
      // (soft-hyphen/ZWSP/hyphen) pindah baris dulu sebelum
      // char-fill (terukur "b10<SHY><NBSP>c10" 4 baris,
      // model lama 3; sesudah ?/slash chunk tetap mengisi
      // sisa baris, terukur 2 baris).
      // v23: chunk em dash+glue (—NBSP/—U+202F...) yang
      // lebih lebar dari baris pindah baris dulu sebelum
      // char-fill (peluang putus di depan em dash diambil
      // browser; terukur "b5—NBSPc10" 3 baris, model v22 2,
      // latch bisa gagal; tanpa glue "b5—c10" tetap mengisi
      // sisa baris, terukur 2). Dan segmen shy solo penuh
      // yang diikuti chunk U+202F muat sebaris tidak dipecah
      // di dalam segmennya (browser putus di shy, chunk
      // glue pindah baris utuh; terukur "b10<SHY>U+202Fc10"
      // 2 baris, model v22 3; chunk 202F lebih lebar dari
      // baris tetap dipecah, terukur c11 3 baris).
      // v24: chunk diawali U+202F yang lebih lebar dari
      // baris sesudah segmen break-after (soft-hyphen/ZWSP/
      // en dash/hyphen) atau U+3000 juga pindah baris dulu
      // seperti NBSP v22 (terukur "b5<ZWSP>U+202Fc11",
      // "b5<U+3000>NBSPc11" nyata 3 baris, model v23 2,
      // latch bisa gagal; sesudah ?/slash/ellipsis/JP
      // chunk tetap mengisi sisa baris, terukur 2). Glue
      // word-joiner/ZWNBSP sesudah em dash ("b5—<WJ>c10"
      // nyata 3, v23 2) dan sesudah ZWSP ("b5<ZWSP><WJ>c11"
      // nyata 3) ikut pindah dulu; sesudah shy/hyphen/
      // en dash/U+3000 glue itu tetap mengisi (terukur 2).
      // v21: soft-hyphen yang mendarat persis di ujung baris
      // penuh (sisa jujur v20) kini dimodelkan: segmen shy
      // sendirian di baris tetapi hyphen tampilannya tidak
      // muat dipecah browser di dalam segmen, termasuk ekor
      // char-fill segmen shy yang lebih lebar dari baris.
      const smUp = window.matchMedia('(min-width: 640px)').matches;
      const basePad = smUp ? 24 : 20;
      const baseLineH = smUp ? 19.5 : 17.875;
      const actualPad = basePad * rootScaleRaw;
      const iconGap = 24 * rootScaleRaw;
      const wrapLines = (text: string, font: string,
        letterSpacing: string, textW: number) => {
        // v20: hanya whitespace collapsible yang di-collapse.
        // NBSP (U+00A0) tidak memberi peluang putus, U+202F/
        // U+3000 lebarnya bukan spasi biasa; ketiganya tetap
        // di dalam kata dan diukur apa adanya.
        const clean = text.replace(/[ \t\n\r\f\v]+/g, ' ')
          .replace(/^ +| +$/g, '');
        if (!clean || !noticeMeasureCtx) return 0;
        const key = `${font}|${letterSpacing}|${textW.toFixed(2)}|${clean}`;
        if (noticeMeasureCache.key === key) {
          return noticeMeasureCache.lines;
        }
        const ctx = noticeMeasureCtx;
        ctx.font = font;
        try {
          (ctx as CanvasRenderingContext2D & {
            letterSpacing?: string;
          }).letterSpacing = letterSpacing || '0px';
        } catch { /* browser lama: abaikan */ }
        const spaceW = ctx.measureText(' ').width;
        const hyphenW = ctx.measureText('-').width;
        let lines = 1;
        let lineW = 0;
        // fitExtra: lebar yang harus muat saat segmen ditaruh
        // tapi tidak menempati baris bila segmen berikutnya
        // ikut sebaris (hyphen soft-hyphen hanya tampil bila
        // baris benar-benar putus di situ; terukur Chromium
        // segmen shy pindah baris bila hyphen-nya tidak muat).
        const put = (w: number, spaceBefore: boolean,
          fitExtra = 0) => {
          const add = (lineW > 0 && spaceBefore ? spaceW : 0) + w;
          if (lineW > 0 && lineW + add + fitExtra > textW) {
            lines += 1;
            lineW = w;
          } else {
            lineW += add;
          }
        };
        // v20: segmen panjang dipecah per grapheme cluster
        // bila Intl.Segmenter tersedia (emoji ZWJ dan tanda
        // gabung lebarnya satu glyph, bukan jumlah code
        // point); fallback per code point.
        const graphemes = (s: string): string[] => {
          try {
            const Seg = (Intl as unknown as {
              Segmenter?: new (l: string, o: object) => {
                segment: (t: string) => Iterable<{
                  segment: string;
                }>;
              };
            }).Segmenter;
            if (Seg) {
              return [...new Seg('id', { granularity: 'grapheme' })
                .segment(s)].map((p) => p.segment);
            }
          } catch { /* fallback di bawah */ }
          return [...s];
        };
        for (const word of clean.split(' ')) {
          // Peluang putus sesudah - / ? – … 。、！？；：,
          // ZWSP, soft-hyphen, U+3000 (terukur
          // Chromium); em dash putus di depannya. Selain itu
          // kata utuh (titik/underscore/@/kolon email tidak
          // memberi peluang putus); segmen lebih lebar dari
          // baris dipecah per grapheme seperti break-word.
          const segments = word.match(
            /[^/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000-]+[-/?\u2013\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000]?|\u2014[^/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000-]*(?:[-/?\u2013\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000])?|[-/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000]/g,
          ) || [word];
          let firstSegment = true;
          let prevBreakAfter = false;
          let prevZwsp = false;
          for (let si = 0; si < segments.length; si++) {
            const segment = segments[si];
            const nextSegment = segments[si + 1] || '';
            const segW = ctx.measureText(segment).width;
            const shy = segment.endsWith('\u00ad');
            if (segW <= textW) {
              put(segW, firstSegment, shy ? hyphenW : 0);
              // v21: segmen soft-hyphen sendirian di baris
              // tetapi hyphen tampilannya tidak muat
              // (segW <= textW < segW + hyphenW) dipecah
              // browser di dalam segmennya sendiri: prefix
              // terbesar yang muat bersama hyphen tinggal,
              // sisanya baris berikutnya. Terukur Chromium
              // (monospace 10 char/baris): "b10<SHY>" solo
              // 2 baris dan "a10 b10<SHY> c10" 4 baris,
              // v20 menghitung 1/3 karena put() hanya wrap
              // bila lineW > 0 sehingga hyphen yang meluber
              // di baris segmen sendiri tidak terlihat.
              if (shy && segW + hyphenW > textW
                && lineW === segW
                && !(nextSegment.startsWith('\u202f')
                  && ctx.measureText(nextSegment).width
                    <= textW)) {
                let prefixW = 0;
                for (const ch of graphemes(segment)) {
                  const chW = ctx.measureText(ch).width;
                  if (prefixW + chW + hyphenW > textW) break;
                  prefixW += chW;
                }
                if (prefixW > 0 && prefixW < segW) {
                  lines += 1;
                  lineW = segW - prefixW;
                }
              }
            } else {
              // Kata lebih lebar dari satu baris pindah baris
              // dulu (break-word), tidak mengisi sisa baris ini.
              // v22: chunk diawali NBSP sesudah segmen
              // break-after juga pindah dulu (peluang putus
              // nyata sebelum chunk glue itu).
              if ((firstSegment
                || (prevBreakAfter
                  && (segment.startsWith('\u00a0')
                    || segment.startsWith('\u202f')))
                || (prevZwsp
                  && (segment.startsWith('\u2060')
                    || segment.startsWith('\ufeff')))
                || (segment.startsWith('\u2014')
                  && (segment[1] === '\u00a0'
                    || segment[1] === '\u202f'
                    || segment[1] === '\u2060'
                    || segment[1] === '\ufeff')))
                && lineW > 0) {
                lines += 1;
                lineW = 0;
              }
              let firstChar = true;
              const widths: number[] = [];
              for (const ch of graphemes(segment)) {
                const chW = ctx.measureText(ch).width;
                widths.push(chW);
                put(chW, firstSegment && firstChar);
                firstChar = false;
              }
              // v21: baris terakhir char-fill segmen
              // soft-hyphen penuh sampai hyphen tampilannya
              // tidak muat: ekor segmen pindah baris
              // (terukur "b20<SHY>" solo 3 baris, v20
              // menghitung 2).
              if (shy && lineW + hyphenW > textW) {
                let movedW = 0;
                for (let i = widths.length - 1; i >= 0; i--) {
                  if (lineW - movedW + hyphenW <= textW) break;
                  movedW += widths[i];
                }
                if (movedW > 0 && movedW < lineW) {
                  lines += 1;
                  lineW = movedW;
                }
              }
            }
            firstSegment = false;
            prevBreakAfter = /[\u00ad\u200b\u2013\u3000-]$/
              .test(segment);
            prevZwsp = segment.endsWith('\u200b');
          }
        }
        noticeMeasureCache = { key, lines };
        return lines;
      };
      const noticeNaturalH = (el: HTMLElement,
        sibling: HTMLElement | null) => {
        const cap = 112;
        const span = el.querySelector<HTMLElement>('span');
        if (el.offsetHeight > 4) {
          const cs = getComputedStyle(span || el);
          const lineH = parseFloat(cs.lineHeight)
            || (smUp ? 19.5 * rootScaleRaw : 17.875);
          const spanH = span
            ? span.getBoundingClientRect().height : 0;
          let lines: number;
          if (spanH > 0) {
            lines = Math.max(1, Math.round(spanH / lineH));
          } else {
            const elCs = getComputedStyle(el);
            const padY = (parseFloat(elCs.paddingTop) || 0)
              + (parseFloat(elCs.paddingBottom) || 0);
            const borderY = (parseFloat(elCs.borderTopWidth) || 0)
              + (parseFloat(elCs.borderBottomWidth) || 0);
            const contentH = Math.max(el.offsetHeight,
              el.scrollHeight) - padY - borderY;
            lines = Math.max(1, Math.round(contentH / lineH));
          }
          return Math.min(cap, lines * baseLineH + basePad + 2);
        }
        // Info tersembunyi visual (1px nowrap): lebar notice
        // sebenarnya = lebar error yang terlihat, atau lebar
        // konten sheet bila error ikut tersembunyi.
        const sheet = el.parentElement;
        const sheetCs = sheet ? getComputedStyle(sheet) : null;
        const sheetContentW = sheet && sheetCs
          ? sheet.clientWidth
            - (parseFloat(sheetCs.paddingLeft) || 0)
            - (parseFloat(sheetCs.paddingRight) || 0)
          : 0;
        const noticeW = (sibling && sibling.offsetWidth > 4
          ? sibling.offsetWidth : sheetContentW) || vv.width - 48;
        const textW = Math.max(80,
          noticeW - actualPad - 2 - iconGap);
        const spanCs = getComputedStyle(span || el);
        const font = spanCs.font || `${spanCs.fontStyle} `
          + `${spanCs.fontWeight} ${spanCs.fontSize} `
          + spanCs.fontFamily;
        const measured = wrapLines(span?.textContent || '',
          font, spanCs.letterSpacing, textW);
        const lines = measured || Math.max(1, Math.ceil(
          Math.max(0, el.scrollWidth - iconGap) / textW));
        return Math.min(cap, lines * baseLineH + basePad + 2);
      };
      if (!infoEl || !errorEl) {
        tallNoticesOn = false;
      } else if (!zoomed) {
        // v18: latch ber-histeresis dua arah. Masuk >160px,
        // lepas <=152px (standar 144-150px): rotasi/split
        // diperlebar membuat notice menyusut, latch lama v17
        // tidak pernah lepas selama kedua notice tampil,
        // sehingga ambang short tetap 570px dan info tetap
        // tersembunyi walau form sudah cukup. Pita 153-160px
        // mempertahankan keadaan sebelumnya anti flip-flop.
        // Saat pinch-zoom lebar vv terdistorsi, pengukuran
        // tidak sah: latch dipertahankan apa adanya.
        const naturalSum = noticeNaturalH(infoEl, errorEl)
          + noticeNaturalH(errorEl, infoEl);
        if (naturalSum > 160) tallNoticesOn = true;
        else if (naturalSum <= 152) {
          tallNoticesOn = false;
        }
      }
      const shortEnter = (tallNoticesOn ? 570
        : kbPortrait ? 470 : 520) * rootScale;
      shortOn = !zoomed
        && (shortOn ? vv.height < shortEnter + 28
          : vv.height < shortEnter);
      overlay.dataset.short = shortOn ? '1' : '0';
      // v10 short-tight (vv <430px): label + info/error
      // dipadatkan di CSS agar baris kirim ulang (teks EN
      // panjang) ikut terlihat, bukan terdorong scroll form.
      shortTightOn = shortOn
        && (shortTightOn ? vv.height < 458 * rootScale
          : vv.height < 430 * rootScale);
      overlay.dataset.shortTight = shortTightOn ? '1' : '0';
      // v11 portrait pendek split (lebar <= tinggi, mode short):
      // CSS memadatkan khusus portrait sempit — judul tidak
      // membungkus dua baris di 280px, info disembunyikan
      // visual bila error tampil, petunjuk spam disembunyikan
      // di lebar sangat sempit agar kirim ulang tidak terdorong.
      overlay.dataset.portraitShort = shortOn && vv.width <= vv.height
        ? '1' : '0';
      // v10: keyboard landscape masih beranimasi sesudah timer
      // fokus 320ms; vv resize berikutnya menyusutkan form dan
      // input terfokus bisa tertutup aksi ter-pin. Setiap
      // sinkronisasi vv, pastikan input terfokus tetap di dalam
      // area form (scroll minimal, hanya bila di luar batas).
      const input = otpInputRef.current;
      if (input && document.activeElement === input) {
        const scroller = input.closest<HTMLElement>('form');
        if (scroller) {
          const ir = input.getBoundingClientRect();
          const sr = scroller.getBoundingClientRect();
          if (ir.bottom > sr.bottom - 8) {
            scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
          } else if (ir.top < sr.top + 8) {
            scroller.scrollBy({ top: ir.top - (sr.top + 8) });
          }
        }
      }
    };
    const syncViewport = () => {
      if (!syncRaf) syncRaf = requestAnimationFrame(applyViewport);
    };
    applyViewport();
    // v16: notice info/error muncul/hilang tanpa vv berubah
    // (salah OTP saat keyboard diam) — tanpa pemicu ini mode
    // short untuk notice tinggi baru menyala saat resize
    // berikutnya. Amati mount/unmount di overlay; perubahan
    // dataset mode adalah atribut, tidak memicu observer ini.
    // v17: teks notice yang berubah di tempat (characterData,
    // tanpa remount) juga harus memicu sinkronisasi dan melepas
    // latch lama agar teks yang memendek tidak menahan mode
    // ringkas; mutasi lain di overlay (spinner tombol dll)
    // tidak melepas latch.
    const noticeObserver = otpOverlayRef.current
      ? new MutationObserver((records) => {
        const noticeTouched = records.some((rec) => {
          const t = rec.target as Node;
          const inNotice = t instanceof Element
            ? t.closest('#otp-info, #otp-error')
            : t.parentElement?.closest('#otp-info, #otp-error');
          if (inNotice) return true;
          return [...rec.addedNodes, ...rec.removedNodes].some(
            (n) => n instanceof Element
              && (n.id === 'otp-info' || n.id === 'otp-error'
                || n.querySelector?.('#otp-info, #otp-error')));
        });
        if (noticeTouched) tallNoticesOn = false;
        syncViewport();
      }) : null;
    if (noticeObserver && otpOverlayRef.current) {
      noticeObserver.observe(otpOverlayRef.current,
        { childList: true, subtree: true, characterData: true });
    }
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    // v19: font selesai dimuat mengubah lebar teks/wrap notice
    // tanpa resize/mutasi teks; ukur ulang latch sesudahnya.
    const onFontsLoaded = () => {
      noticeMeasureCache = { key: '', lines: 1 };
      syncViewport();
    };
    document.fonts?.addEventListener?.('loadingdone',
      onFontsLoaded);
    window.addEventListener('orientationchange', syncViewport);
    // Autofokus hanya pointer halus: di iOS fokus dari setTimeout
    // sesudah fetch (gestur user sudah lewat) tidak membuka keyboard,
    // dan input terfokus-tanpa-keyboard membingungkan. Di sentuh,
    // tap user sendiri yang membuka keyboard secara andal.
    const focusTimer = coarse ? undefined : setTimeout(() => {
      otpInputRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => {
      if (focusTimer) clearTimeout(focusTimer);
      if (syncRaf) cancelAnimationFrame(syncRaf);
      window.clearTimeout(otpFocusScrollTimer.current);
      window.clearTimeout(otpRefocusTimer.current);
      document.removeEventListener('keydown', onKey);
      noticeObserver?.disconnect();
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      document.fonts?.removeEventListener?.('loadingdone',
        onFontsLoaded);
      window.removeEventListener('orientationchange', syncViewport);
      // v6: hanya lepas kunci fixed bila masih kunci kita (overlay
      // lain yang terbuka sesudahnya jangan ikut terlepas), dan
      // hanya pulihkan posisi scroll/fokus bila masih di halaman
      // yang sama — unmount karena pindah halaman (tombol back /
      // navigasi sukses) tidak boleh menggeser halaman baru ke
      // posisi scroll registrasi lama.
      const samePage = window.location.pathname === openPath;
      if (coarse && document.body.style.position === 'fixed'
          && document.body.style.top === `-${lockY}px`) {
        document.body.style.position = prevBody.position;
        document.body.style.top = prevBody.top;
        document.body.style.left = prevBody.left;
        document.body.style.right = prevBody.right;
        document.body.style.width = prevBody.width;
        if (samePage) window.scrollTo(0, lockY);
      }
      // Hanya pulihkan bila kunci kita masih berlaku; jangan menimpa
      // kunci overlay lain yang terbuka sesudahnya.
      if (document.body.style.overflow === 'hidden') {
        document.body.style.overflow = prevOverflow === 'hidden' ? '' : prevOverflow;
      }
      if (document.documentElement.style.overflow === 'hidden') {
        document.documentElement.style.overflow =
          prevHtmlOverflow === 'hidden' ? '' : prevHtmlOverflow;
      }
      if (samePage && prevFocus && document.contains(prevFocus)) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [otpModalOpen]);

  useEffect(() => { otpLoadingRef.current = otpLoading; }, [otpLoading]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [error, errorSeq]);

  // Cooldown dihitung dari tenggat waktu nyata, bukan kurangi-1 tiap detik:
  // timer tab latar diperlambat browser (bisa 1x/menit) sehingga hitungan
  // lama membuat tombol kirim ulang terkunci jauh melewati 30 detik.
  const cooldownUntilRef = useRef(0);
  const startResendCooldown = (seconds: number) => { cooldownUntilRef.current = Date.now() + seconds * 1000; setResendCooldown(seconds); };
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const tick = () => setResendCooldown(Math.max(0, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000)));
    const timer = setInterval(tick, 500);
    tick();
    return () => clearInterval(timer);
  }, [resendCooldown > 0]);

  const isTrialUsedForEmail = cleanEmail(email).length > 5 && hasUserUsedTrial(cleanEmail(email));
  const trialPlan = SUBSCRIPTION_PLANS.find((p) => p.id === "free_trial");
  const trialDurationText = planText(trialPlan?.durationShort, planText(trialPlan?.durationLabel, "uji coba", 80), 80);

  const scrollToForm = () => {
    if (formSectionRef.current) {
      formSectionRef.current.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      setTimeout(() => {
        if (nameInputRef.current) {
          nameInputRef.current.focus();
        }
      }, 400);
    }
  };

  const userSelectedPlanRef = useRef(false);
  const handleSelectPlan = (planId: SubscriptionPlanId) => {
    if (formBusy) return;
    if (!planSelectable(SUBSCRIPTION_PLANS.find((p) => p.id === planId))) {
      showError("Paket ini sedang tidak tersedia atau kuotanya habis. Pilih paket lain yang masih tersedia.");
      return;
    }
    if (planId === "free_trial" && isTrialUsedForEmail) {
      showError(`Email ini sudah pernah menggunakan uji coba gratis (${trialDurationText}). Silakan pilih paket lain yang masih tersedia.`);
      return;
    }
    userSelectedPlanRef.current = true;
    setSelectedPlanId(planId);
    setError("");

    setTimeout(() => {
      scrollToForm();
    }, 120);
  };

  const planParamAppliedRef = useRef(false);
  useEffect(() => {
    // Param paket dari URL hanya diterapkan sekali: tanpa guard, mengetik
    // email (isTrialUsedForEmail berubah) menjalankan ulang efek ini,
    // menimpa pilihan paket manual pengguna dan scroll berulang. Paket
    // custom yang belum muncul (sync pricing belum selesai) ditunggu
    // lewat plansVersion, bukan dibuang; pilihan manual pengguna yang
    // sudah terlanjur dibuat tidak ditimpa kedatangan paket custom.
    if (planParamAppliedRef.current || userSelectedPlanRef.current) return;
    const planParam = resolvePlanId(searchParams.get("plan"));
    if (!planParam) return;
    planParamAppliedRef.current = true;
    if (planParam === "free_trial" && isTrialUsedForEmail) {
      const alt = trialFallbackPlanId();
      if (alt) setSelectedPlanId(alt);
    } else {
      setSelectedPlanId(planParam);
    }
    setTimeout(() => {
      scrollToForm();
    }, 300);
  }, [searchParams, isTrialUsedForEmail, plansVersion]);

  useEffect(() => {
    if (isTrialUsedForEmail && selectedPlanId === "free_trial") {
      const alt = trialFallbackPlanId();
      if (alt) setSelectedPlanId(alt);
    }
  }, [isTrialUsedForEmail, selectedPlanId]);

  // Paket terpilih dihapus admin realtime selagi halaman terbuka: pindah
  // ke paket tersedia pertama (non-trial bila trial email ini sudah
  // diklaim) agar ringkasan/tombol tidak menunjuk paket yang sudah tidak
  // ada. Selama submit/OTP/modal berjalan pilihan tidak digeser diam-diam.
  useEffect(() => {
    if (formBusy || SUBSCRIPTION_PLANS.length === 0) return;
    if (SUBSCRIPTION_PLANS.some((p) => p.id === selectedPlanId)) return;
    // Pilihan custom tersimpan/URL yang belum ada di daftar awal bisa
    // berarti sync pricing pertama belum selesai, bukan paket dihapus:
    // menunggu sync pertama (plansVersion > 0) mencegah pilihan custom
    // digeser ke trial sebelum daftar asli admin tiba. Selama menunggu
    // tombol Daftar tetap terkunci lewat missingFields.
    if (plansVersion === 0) return;
    const alt = SUBSCRIPTION_PLANS.find((p) => planSelectable(p) && !(p.id === "free_trial" && isTrialUsedForEmail));
    if (alt) setSelectedPlanId(alt.id as SubscriptionPlanId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plansVersion, selectedPlanId, formBusy, isTrialUsedForEmail]);

  const criteria = {
    // Panjang dihitung per code point, bukan unit UTF-16: emoji di kata
    // sandi sebelumnya terhitung 2 sehingga 6 karakter tampil memenuhi
    // "8 karakter" lalu ditolak server, dan 33 emoji ditolak UI padahal
    // masih di bawah batas 64 karakter.
    length: Array.from(password).length >= 8 && Array.from(password).length <= 64,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(password),
  };

  const isPasswordValid = Object.values(criteria).every(Boolean);
  const emailValid = isValidEmail(email);
  const plansAvailable = SUBSCRIPTION_PLANS.length > 0;
  const cleanedName = cleanPersonText(name);
  const cleanedCity = cleanPersonText(city);
  const missingFields = [
    !/[\p{L}]/u.test(cleanedName) ? "nama lengkap (huruf, bukan simbol saja)" : Array.from(cleanedName).length > 100 ? "nama lengkap maksimal 100 karakter (pendekkan nama yang ditempel)" : "",
    !emailValid ? "email yang valid" : "",
    !/[\p{L}]/u.test(cleanedCity) ? "kota domisili (huruf, bukan simbol saja)" : Array.from(cleanedCity).length > 100 ? "kota domisili maksimal 100 karakter (pendekkan isian yang ditempel)" : "",
    !isPasswordValid ? "kata sandi yang memenuhi semua kriteria keamanan" : "",
    !plansAvailable ? "paket berlangganan yang tersedia (semua paket sedang tidak tersedia, hubungi bantuan)" : "",
    plansAvailable && !planSelectable(SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId)) ? "paket lain yang masih tersedia (paket terpilih sedang tidak tersedia atau kuotanya habis)" : "",
    isTrialUsedForEmail && selectedPlanId === "free_trial" ? "paket berbayar yang masih tersedia (uji coba gratis email ini sudah pernah diklaim)" : "",
  ].filter(Boolean);
  // Admin bisa mengosongkan semua paket realtime (daftar kosong eksplisit):
  // jangan crash di selectedPlan.name, dan pendaftaran diblokir jujur.
  const selectedPlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId) || SUBSCRIPTION_PLANS[0] || {
    id: selectedPlanId, name: "Paket belum tersedia", durationLabel: "Paket sedang tidak tersedia",
    durationShort: "-", durationDays: 0, price: 0, tagline: "", features: [] as string[],
  };

  // Data fallback/admin sebelum sync pricing bisa memuat id paket dobel:
  // kartu dobel membuat key React bentrok dan dua kartu tampil terpilih/
  // Paling Populer sekaligus. Baris pertama menang, selaras lane pricing;
  // badge populer hanya paket tersedia pertama yang memintanya.
  const uniquePlans = SUBSCRIPTION_PLANS.filter((plan, i, arr) => arr.findIndex((x) => x.id === plan.id) === i);
  const firstPopularPlanId = uniquePlans.find((plan) => planSelectable(plan) && !(plan.id === "free_trial" && isTrialUsedForEmail) && planBoolValue(plan.popular) === true && planText(plan.badge, "", 60))?.id;
  const selectedPlanName = planText(selectedPlan.name, "Paket", 80);
  const selectedPlanDuration = planText(selectedPlan.durationLabel, planText(selectedPlan.durationShort, "-", 80), 80);
  const selectedPlanPrice = planPrice(selectedPlan.price);

  const completeRegistration = async (claimToken?: string): Promise<boolean> => {
    // Jangan beri nama cleanEmail: variabel itu menaungi fungsi cleanEmail()
    // dan initializer-nya melempar ReferenceError (TDZ) sebelum request jalan.
    const submittedEmail = cleanEmail(email);
    // Nama/kota hasil tempel bisa memuat baris baru/spasi beruntun di tengah:
    // rapikan jadi satu spasi agar tersimpan dan tampil normal.
    const cleanName = cleanPersonText(name);
    const cleanCity = cleanPersonText(city);
    let serverSubscription: any = null;
    // Kredensial server dibuat lebih dulu. Akun lama tanpa bukti OTP
    // (email belum aktif) tetap jalan alur lama agar tidak terputus;
    // akun yang sudah terdaftar server tidak boleh ditimpa.
    try {
      const res = await fetchWithTimeout("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: submittedEmail, password, name: cleanName, city: cleanCity, claimToken, planId: selectedPlanId, website: honeypot }),
      });
      const data = await safeParseJson(res);
      const authToken = cleanAuthToken(data?.token);
      if (res.ok && data?.success === true && authToken) {
        await setUserAuthSession(submittedEmail, true, authToken, data.expiresAt);
        if (data.subscription) serverSubscription = data.subscription;
        if (data.trialError) {
          showError(serverText(data.trialError, "Uji coba gratis sudah pernah dipakai untuk email ini.") + " Silakan pilih paket berbayar.");
          setSelectedPlanId("annual");
          saveUserRegistration(cleanName, submittedEmail, "annual", cleanCity, null);
          return false;
        }
      } else if (data?.code === "account_exists") {
        showError(serverText(data?.error, "Email ini sudah terdaftar. Masuk dengan kata sandi kamu."));
        return false;
      }
      else {
        // Jangan buat sesi lokal palsu tanpa token server: checkout/affiliate/WD
        // akan menolak 401 padahal header tampil login.
        showError(serverText(data?.error, "Sesi akun belum terbentuk di server. Coba lagi sebentar lagi."));
        return false;
      }
    } catch { showError("Gagal terhubung ke server. Periksa koneksi lalu coba lagi."); return false; }
    saveUserRegistration(cleanName, submittedEmail, selectedPlanId, cleanCity, serverSubscription);

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      storageSet("pu_affiliate_ref", cleanRef);
      let deviceId = storageGet("pu_device_id");
      // Math.random().toString(36).slice(2) bisa kosong/sangat pendek
      // (mis. hasil 0): deviceId kosong membuat atribusi referral
      // tidak bisa dibedakan antar perangkat.
      if (!deviceId || !/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) { deviceId = Array.from({ length: 16 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join(""); storageSet("pu_device_id", deviceId); }
      // keepalive: navigate ke checkout/affiliate tepat sesudah ini
      // tidak boleh membatalkan atribusi referral yang belum terkirim.
      fetch("/api/affiliate/attribute", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json", ...(localStorage.getItem("auraledger_auth_token") ? { Authorization: `Bearer ${localStorage.getItem("auraledger_auth_token")}` } : {}) },
        body: JSON.stringify({ code: cleanRef, email: submittedEmail, deviceId }),
      }).catch(() => {});
    }

    fetch("/api/notify/signup", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: submittedEmail,
        name: cleanName,
        planName: selectedPlanName,
      }),
    }).catch(() => {});

    saveSelectedPlan(selectedPlanId);
    navigate(safeNext || `/checkout?plan=${encodeURIComponent(selectedPlanId)}`);
    return true;
  };

  // v7: sesudah error tampil, form menyusut (error flex-none di
  // atas form) dan input bisa terdorong keluar area form yang
  // terlihat. Gulir input kembali ke dalam form dan fokuskan
  // lagi bila fokus masih di dalam modal, agar user langsung
  // bisa mengetik ulang tanpa mencari input.
  const showOtpError = (message: string) => {
    setOtpError(message);
    setOtpNoticeNonce((n) => n + 1);
  };
  const showOtpInfo = (message: string) => {
    setOtpInfo(message);
    setOtpNoticeNonce((n) => n + 1);
  };
  const refocusOtpInput = (selectAll = false) => {
    requestAnimationFrame(() => {
      const input = otpInputRef.current;
      const scroller = input?.closest<HTMLElement>('form');
      if (!input || !scroller) return;
      const ir = input.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      if (ir.bottom > sr.bottom - 8) {
        scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
      } else if (ir.top < sr.top + 8) {
        scroller.scrollBy({ top: ir.top - (sr.top + 8) });
      }
      if (otpOverlayRef.current?.contains(document.activeElement)) {
        input.focus({ preventScroll: true });
        // v8: kode salah terpilih semua agar ketikan berikutnya
        // langsung mengganti (maxLength 6 menolak ketikan baru
        // bila tidak dipilih); kode belum lengkap kursor di akhir.
        if (selectAll) input.select();
        else input.setSelectionRange(input.value.length, input.value.length);
      }
    });
  };

  const requestRegisterOtp = async () => {
    // Tutup modal lalu tekan Daftar lagi tidak boleh melewati cooldown
    // kirim ulang untuk email yang sama; email berbeda tetap boleh.
    if (resendCooldown > 0 && cleanEmail(email) === lastOtpEmailRef.current) {
      setOtpError("");
      setOtpInfo(pendingClaimToken ? "Kode OTP kamu sudah benar. Tekan Selesaikan Pendaftaran untuk menyelesaikan pembuatan akun, tidak perlu kode baru." : `Kode OTP sudah dikirim ke ${lastOtpEmailRef.current}. Masukkan kodenya, atau kirim ulang dalam ${resendCooldown} detik.`);
      setOtpModalOpen(true);
      return;
    }
    if (otpBusyRef.current) return;
    otpBusyRef.current = true;
    const wasOpen = otpModalOpen;
    setOtpLoading(true);
    setOtpError("");
    setOtpInfo("");
    // Claim token + kode OTP lama jangan dibuang sebelum OTP baru benar
    // terkirim: bila kirim ulang gagal, claim/kode lama masih sah dipakai
    // dan membuangnya membuat pengguna terjebak menunggu cooldown.
    try {
      const res = await fetchWithTimeout("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail(email),
          name: cleanPersonText(name),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || data?.success !== true) {
        if (data?.notConfigured === true) {
          await completeRegistration();
          return;
        }
        const wait = retryAfterSeconds(data, res);
        if (res.status === 429 || wait > 0) { lastOtpEmailRef.current = cleanEmail(email); startResendCooldown(wait || 30); }
        showOtpError(serverText(data?.error, "Gagal mengirim kode OTP ke email."));
        // v8: error kirim-ulang juga menyusutkan form di
        // landscape; gulir+fokus input seperti error verifikasi.
        if (wasOpen) refocusOtpInput();
        setOtpModalOpen(true);
      } else {
        // OTP baru benar terkirim: claim + kode kiriman sebelumnya hangus,
        // verifikasi harus memakai kode dari kiriman terbaru ini.
        setPendingClaimToken("");
        setOtpCode("");
        showOtpInfo(serverText(data?.message, `Kode OTP 6 digit telah dikirim ke ${cleanEmail(email)}`));
        lastOtpEmailRef.current = cleanEmail(email);
        startResendCooldown(Math.max(30, retryAfterSeconds(data, res)));
        setOtpModalOpen(true);
        // Kirim ulang dari dalam modal: tombolnya menjadi disabled selama
        // cooldown sehingga fokus jatuh ke body dan Tab lolos dari modal
        // (handler trap hanya menerima keydown di dalam modal). Arahkan
        // fokus ke kolom OTP; kiriman pertama tetap ditangani autoFocus.
        requestAnimationFrame(() => otpInputRef.current?.focus({ preventScroll: true }));
      }
    } catch {
      showOtpError("Gagal terhubung ke server untuk mengirim OTP.");
      if (wasOpen) refocusOtpInput();
      setOtpModalOpen(true);
    } finally {
      otpBusyRef.current = false;
      setOtpLoading(false);
      // Kirim ulang dari dalam modal: tap tombol mencabut fokus input
      // dan keyboard iOS menutup, sheet meloncat turun. Fokuskan lagi
      // (masih dalam rantai tap yang sama secara praktis sesudah
      // request singkat; bila iOS menolak, user tap input sekali).
      if (wasOpen) {
        window.clearTimeout(otpRefocusTimer.current);
        otpRefocusTimer.current = window.setTimeout(
          () => otpInputRef.current?.focus({ preventScroll: true }), 60);
      }
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    // v7: Enter/klik ganda saat request berjalan (atau kirim
    // ulang sedang jalan) diabaikan — satu request OTP saja.
    if (otpBusyRef.current) return;
    // OTP sebelumnya sudah benar dan claim token tersimpan: selesaikan
    // pendaftaran langsung, jangan verifikasi ulang kode yang sudah hangus.
    if (pendingClaimToken) {
      otpBusyRef.current = true;
      setOtpLoading(true);
      setOtpError("");
      try {
        if (await completeRegistration(pendingClaimToken)) {
          setPendingClaimToken("");
          setOtpModalOpen(false);
        } else {
          showOtpError("Akun belum selesai dibuat. Tekan Selesaikan Pendaftaran lagi sebentar lagi, tidak perlu kode OTP baru.");
        }
      } finally { otpBusyRef.current = false; setOtpLoading(false); }
      return;
    }
    if (otpCode.trim().length !== 6) {
      // Tombol verifikasi tidak lagi disabled (aria-disabled
      // saja) agar tap saat kode belum lengkap memberi petunjuk
      // ini, bukan diam tanpa respons.
      showOtpError("Masukkan 6 digit kode OTP.");
      refocusOtpInput();
      return;
    }
    otpBusyRef.current = true;
    setOtpLoading(true);
    setOtpError("");
    try {
      const res = await fetchWithTimeout("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail(email),
          otp: otpCode.trim(),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || data?.success !== true) {
        showOtpError(serverText(data?.error, "Kode OTP salah atau sudah kadaluarsa."));
        refocusOtpInput(true);
      } else {
        const claim = cleanAuthToken(data?.claimToken);
        if (await completeRegistration(claim || undefined)) {
          setOtpModalOpen(false);
        } else if (claim) {
          // Jangan tutup modal: kode OTP sudah hangus dan cooldown kirim
          // ulang masih berjalan, menutup modal membuat pengguna terjebak.
          setPendingClaimToken(claim);
          showOtpError("Kode OTP benar, tetapi akun belum selesai dibuat. Tekan Selesaikan Pendaftaran untuk mencoba lagi tanpa kode baru.");
        } else {
          showOtpError("Kode OTP benar, tetapi akun belum selesai dibuat. Tutup jendela ini lalu tekan Daftar lagi.");
        }
      }
    } catch {
      showOtpError("Gagal memverifikasi kode OTP.");
      refocusOtpInput(true);
    } finally {
      otpBusyRef.current = false;
      setOtpLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || otpLoading || registerInFlightRef.current) return;
    registerInFlightRef.current = true;
    setSubmitting(true);
    try { await handleRegisterInner(); } finally { registerInFlightRef.current = false; setSubmitting(false); }
  };
  const handleRegisterInner = async () => {

    if (!/[\p{L}]/u.test(cleanPersonText(name))) {
      showError("Mohon masukkan nama lengkap kamu (huruf, bukan simbol saja)");
      return;
    }

    if (!isPasswordValid) {
      showError("Kata sandi belum memenuhi semua kriteria keamanan");
      return;
    }

    if (!isValidEmail(email)) {
      showError("Masukkan alamat email yang valid, misalnya nama@email.com");
      return;
    }

    if (selectedPlanId === "free_trial" && hasUserUsedTrial(cleanEmail(email))) {
      showError(`Email ini sudah pernah menggunakan uji coba gratis (${trialDurationText}). Silakan pilih paket lain yang masih tersedia.`);
      const alt = trialFallbackPlanId();
      if (alt) setSelectedPlanId(alt);
      return;
    }

    if (!/[\p{L}]/u.test(cleanPersonText(city))) {
      showError("Mohon masukkan kota domisili kamu (huruf, bukan simbol saja)");
      return;
    }

    if (!selectedPlanId) {
      showError("Wajib memilih salah satu paket berlangganan untuk melanjutkan");
      return;
    }

    // Cek ulang saat submit, bukan hanya missingFields/tombol disabled:
    // paket bisa dinonaktifkan/kuota habis realtime sesudah render, dan
    // Enter di isian bisa men-submit walau tombol Daftar disabled.
    if (Array.from(cleanPersonText(name)).length > 100 || Array.from(cleanPersonText(city)).length > 100) {
      showError("Nama lengkap dan kota domisili maksimal 100 karakter. Pendekkan isian yang ditempel.");
      return;
    }
    if (!plansAvailable || !planSelectable(SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId))) {
      showError("Paket terpilih sedang tidak tersedia atau kuotanya habis. Pilih paket lain yang masih tersedia.");
      return;
    }

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      if (!/^PU\d{4,10}$/.test(cleanRef)) {
        showError("Kode referral harus format PUxxxx, misalnya PU0001. Kosongkan saja bila tidak punya kode, kolom ini tidak wajib.");
        return;
      }
      try {
        const vr = await fetchWithTimeout(`/api/affiliate/validate?code=${encodeURIComponent(cleanRef)}&email=${encodeURIComponent(cleanEmail(email))}`);
        const vd = await safeParseJson(vr);
        // Hanya penolakan eksplisit server (valid:false) yang memblokir.
        // Rate-limit/5xx/payload rusak tidak memuat valid dan bukan bukti
        // kode salah: pendaftaran tetap jalan, atribusi dicoba lagi
        // sesudah daftar, selaras jalur catch di bawah.
        if (vd?.valid === false) {
          showError(`${serverText(vd.error, "Kode referral tidak valid.")} Perbaiki kodenya atau kosongkan, kolom ini tidak wajib.`);
          return;
        }
      } catch { /* server tidak terjangkau: pendaftaran tetap jalan, atribusi dicoba lagi setelah daftar */ }
    }

    setError("");
    // Setting admin bentuk string "false" tidak boleh terbaca aktif:
    // OTP hanya jalan bila email benar terkonfigurasi dan tidak dimatikan.
    if (planBoolValue(settings?.emailConfigured) === true && planBoolValue(settings?.emailOtpEnabled) !== false) {
      await requestRegisterOtp();
      return;
    }

    await completeRegistration();
  };

  return (
    <LandingLayout>
      <div className="flex-1 pt-10 pb-24 sm:pt-14 sm:pb-24 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto w-full touch-pan-y">
        <div className="text-center mb-10">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2 break-words [overflow-wrap:anywhere]">
            Pendaftaran Akun {planText(settings?.appName, "Portal Uang", 80)}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            Buat Akun &amp; Mulai Kendalikan Keuangan
          </h1>
          <p className="text-slate-600 text-sm sm:text-base mt-2.5 max-w-xl mx-auto">
            Lengkapi data diri kamu dan pilih paket langganan yang sesuai untuk memulai.
          </p>
        </div>

        {error && (
          <div key={errorSeq} ref={errorRef} role="alert" className="max-w-3xl mx-auto mb-6 bg-rose-50 scroll-mt-24 border border-rose-200 text-rose-700 p-4 rounded-2xl text-sm font-medium flex items-center gap-3 break-words [overflow-wrap:anywhere]">
            <X aria-hidden="true" className="w-5 h-5 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form noValidate aria-busy={formBusy} onSubmit={handleRegister} className="space-y-8">
          {/* Nama honeypot jangan "website": autofill profil browser bisa mengisinya dan pendaftaran sah ditolak bot-check tanpa penjelasan. Field JSON server tetap website. */}
              <input type="text" name="pu_hp_x" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          {/* STEP 1: PILIH PAKET BERLANGGANAN */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 pb-4 border-b border-slate-100">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 1</span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Crown aria-hidden="true" className="w-5 h-5 text-[#2563EB]" />
                  Pilih Paket Berlangganan
                </h2>
              </div>
              <div className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 self-start sm:self-auto font-medium">
                Wajib memilih salah satu opsi
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {uniquePlans.map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                const isTrial = plan.id === "free_trial";
                const isTrialDisabled = isTrial && isTrialUsedForEmail;
                const isUnavailable = !planSelectable(plan);
                const isDisabled = isTrialDisabled || isUnavailable;

                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${plan.name}, ${plan.durationLabel}${isTrialDisabled ? ", uji coba sudah diklaim" : ""}`}
                    onClick={() => handleSelectPlan(plan.id)}
                    disabled={isDisabled || formBusy}
                    className={`relative p-5 rounded-2xl transition-all flex flex-col justify-between text-left border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                      isDisabled
                        ? "bg-slate-50 border-slate-200 opacity-55 cursor-not-allowed"
                        : isSelected
                        ? "bg-blue-50/40 border-[#2563EB] ring-2 ring-blue-500/20 shadow-sm cursor-pointer"
                        : "bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50/70 cursor-pointer"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center border-2 transition-all ${
                            isDisabled
                              ? "border-slate-300 bg-slate-100 text-slate-400"
                              : isSelected
                              ? "border-[#2563EB] bg-[#2563EB] text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check aria-hidden="true" className="w-3 h-3 stroke-[3]" />}
                          {isDisabled && <X aria-hidden="true" className="w-3 h-3" />}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                          {isTrial ? (
                            <Clock aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB]" />
                          ) : (
                            <Calendar aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB]" />
                          )}
                          <span>{planText(plan.durationShort, planText(plan.durationLabel, "-", 80), 80)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-extrabold text-slate-900 min-w-0 break-words [overflow-wrap:anywhere]">{planText(plan.name, "Paket", 80)}</h3>
                        {plan.id === firstPopularPlanId && planText(plan.badge, "", 60) && (
                          <span className="text-[10px] font-bold uppercase text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 min-w-0 break-words [overflow-wrap:anywhere]">
                            {planText(plan.badge, "", 60)}
                          </span>
                        )}
                      </div>

                      <div
                        className={`mt-2.5 p-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                          isDisabled
                            ? "bg-slate-100 text-slate-400"
                            : isTrial
                            ? "bg-blue-50 text-[#1D4ED8]"
                            : "bg-slate-50 text-slate-600"
                        }`}
                      >
                        <Clock aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span>{isUnavailable ? "Tidak Tersedia / Kuota Habis" : isTrialDisabled ? "Trial 1x Sudah Diklaim" : planText(plan.durationLabel, planText(plan.durationShort, "-", 80), 80)}</span>
                      </div>

                      <div className="mt-4 mb-2 tabular-nums">
                        {(() => { const price = planPrice(plan.price); const original = planPrice(plan.originalPrice); return (<>
                        {price !== null && original !== null && original > price && (
                          <div className="text-xs text-slate-400 line-through font-medium">
                            Rp {original.toLocaleString("id-ID")}
                          </div>
                        )}
                        <div className="text-2xl font-extrabold text-slate-900">
                          {price === null ? (
                            <span className="text-slate-400">—</span>
                          ) : price === 0 ? (
                            <span className={isDisabled ? "text-slate-400" : "text-[#2563EB]"}>
                              Gratis (Rp 0)
                            </span>
                          ) : (
                            <span>Rp {price.toLocaleString("id-ID")}</span>
                          )}
                        </div>
                        </>); })()}
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {isUnavailable
                            ? "Pilih paket lain yang masih tersedia"
                            : isTrialDisabled
                            ? "Hanya bisa 1x per email"
                            : isTrial && planPrice(plan.price) === 0
                            ? "Mulai uji coba instan"
                            : planText(plan.tagline, "", 200)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5">
                      {[...new Set(Array.isArray(plan.features) ? plan.features.map((f) => planText(f, "", 200)).filter(Boolean) : [])].slice(0, 3).map((feat, i) => (
                        <div key={i} className="text-[11px] text-slate-600 flex items-start gap-1.5">
                          <CheckCircle2 aria-hidden="true"
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isSelected ? "text-[#2563EB]" : "text-blue-400"
                            }`}
                          />
                          <span className="leading-tight min-w-0 break-words [overflow-wrap:anywhere]">{feat}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                  <ShieldCheck aria-hidden="true" className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-slate-500 font-medium">Paket yang kamu Pilih:</div>
                  <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums break-words [overflow-wrap:anywhere]">
                    <span className="text-[#2563EB]">{selectedPlanName}</span> &bull; {selectedPlanDuration}{" "}
                    {!plansAvailable || selectedPlanPrice === null ? "(belum tersedia)" : selectedPlanPrice > 0 ? `(Rp ${selectedPlanPrice.toLocaleString("id-ID")})` : selectedPlan.id === "free_trial" ? "(Rp 0 / Trial)" : "(Gratis, tanpa pembayaran)"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={formBusy}
                onClick={scrollToForm}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs transition-colors shadow-sm self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Isi Nama &amp; Email</span>
                <ChevronDown aria-hidden="true" className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* STEP 2: DATA AKUN PENGGUNA */}
          <div
            ref={formSectionRef}
            id="account-info-section"
            className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 scroll-mt-36 sm:scroll-mt-24"
          >
            <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-5">
              <div className="border-b border-slate-100 pb-4 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 2</span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                    Informasi Akun kamu
                  </h2>
                </div>
                <span className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 font-medium">
                  Lengkapi Data Diri
                </span>
              </div>

              <div>
                <label htmlFor="register-name" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="register-name"
                  name="name"
                  autoComplete="name" autoCapitalize="words" enterKeyHint="next"
                  type="text"
                  required
                  disabled={formBusy}
                  value={name}
                  onChange={(e) => { setName(e.target.value); setError(""); }}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="register-email" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Email Akun <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-email"
                  name="email"
                  autoComplete="email"
                  inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
                  type="email"
                  required
                  disabled={formBusy}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); referralSeqRef.current += 1; setReferralMsg(""); setReferralValid(false); }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                  placeholder="nama.kamu@email.com"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Gunakan email aktif yang bisa menerima kode verifikasi (OTP).
                </div>
              </div>

              <div>
                <label htmlFor="register-city" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kota Domisili <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-city"
                  name="city"
                  autoComplete="address-level2" autoCapitalize="words" enterKeyHint="next"
                  type="text"
                  required
                  disabled={formBusy}
                  value={city}
                  onChange={(e) => { setCity(e.target.value); setError(""); }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                  placeholder="Contoh: Jakarta"
                />
              </div>

              <div>
                <label htmlFor="register-referral" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kode Referral <span className="text-slate-400 font-medium">(tidak wajib)</span>
                </label>
                <input
                  id="register-referral"
                  name="referralCode"
                  type="text"
                  disabled={formBusy}
                  value={referralCode}
                  onChange={(e) => { setReferralCode(cleanReferralInput(e.target.value)); referralSeqRef.current += 1; setReferralMsg(""); setReferralValid(false); }}
                  onBlur={async () => {
                    const code = referralCode.trim().toUpperCase();
                    if (!code) return;
                    // Validasi referral butuh email untuk cek self-referral:
                    // blur sebelum email valid jangan menampilkan kode benar
                    // seolah tidak ditemukan; validasi jalan lagi saat daftar.
                    if (!isValidEmail(email)) { setReferralValid(false); setReferralMsg(""); return; }
                      if (!/^PU\d{4,10}$/.test(code)) { setReferralValid(false); setReferralMsg("Kode referral harus format PUxxxx, misalnya PU0001."); return; }
                    const seq = ++referralSeqRef.current;
                    try {
                      const r = await fetchWithTimeout(`/api/affiliate/validate?code=${encodeURIComponent(code)}&email=${encodeURIComponent(cleanEmail(email))}`);
                      const d = await safeParseJson(r);
                      if (seq !== referralSeqRef.current) return;
                      // Rate-limit/5xx/payload rusak tidak memuat valid dan
                      // bukan bukti kode salah: jangan tampilkan merah
                      // "tidak ditemukan", diamkan seperti gagal jaringan.
                      if (d?.valid === true) { setReferralValid(true); setReferralMsg("Kode referral valid, terima kasih sudah mendukung afiliator kamu."); }
                      else if (d?.valid === false) { setReferralValid(false); setReferralMsg(serverText(d?.error, "Kode referral tidak ditemukan.")); }
                      else { setReferralValid(false); setReferralMsg(""); }
                    } catch { if (seq === referralSeqRef.current) { setReferralMsg(""); setReferralValid(false); } }
                  }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all uppercase"
                  placeholder="Contoh: PU0001 (boleh dikosongkan)"
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="next"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Punya kode dari teman atau afiliator? Isi di sini. Tidak punya? Kosongkan saja, pendaftaran tetap jalan.
                </div>
                {referralMsg && (
                  <div role={referralValid ? "status" : "alert"} aria-live="polite" className={`text-xs mt-1.5 font-medium break-words [overflow-wrap:anywhere] ${referralValid ? "text-emerald-600" : "text-rose-600"}`}>{referralMsg}</div>
                )}
              </div>

              <div>
                <label htmlFor="register-password" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kata Sandi <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    name="password"
                    autoComplete="new-password" autoCapitalize="none" spellCheck={false} enterKeyHint="go"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    disabled={formBusy}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                    onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                    onBlur={() => setCapsLock(false)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none transition-all"
                    placeholder="8–64 karakter, huruf besar, kecil, angka, spesial"
                  />
                  <button
                    type="button"
                    disabled={formBusy}
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-600 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {showPassword ? <EyeOff aria-hidden="true" className="w-5 h-5" /> : <Eye aria-hidden="true" className="w-5 h-5" />}
                  </button>
                </div>
                {capsLock && <p role="status" aria-live="polite" className="mt-1.5 text-xs font-semibold text-amber-700">Caps Lock menyala — huruf kata sandi jadi besar semua, kata sandi bisa tidak cocok.</p>}
              </div>

              <div className="pt-2">
                <button
                  ref={submitButtonRef}
                  type="submit"
                  aria-describedby={missingFields.length ? "register-submit-hint" : undefined}
                  disabled={missingFields.length > 0 || formBusy}
                  className={`w-full min-h-[48px] py-3.5 px-5 font-bold rounded-xl text-sm sm:text-base flex items-center justify-center gap-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                    missingFields.length > 0 || formBusy
                      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20"
                  }`}
                >
                  {otpLoading ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-5 h-5 animate-spin motion-reduce:animate-none" />
                      <span>Mengirim Kode verifikasi (OTP) ke Email...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {selectedPlan.id === "free_trial" && selectedPlanPrice === 0
                          ? `Daftar dan lanjut ke pembayaran (uji coba gratis Rp0, ${planText(selectedPlan.durationShort, selectedPlanDuration, 80)})`
                          : `Daftar & Lanjut ke Pembayaran (${selectedPlanName})`}
                      </span>
                      <ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
                    </>
                  )}
                </button>
                {missingFields.length > 0 && !formBusy && (
                  <p id="register-submit-hint" role="status" aria-live="polite" className="mt-2 text-xs leading-relaxed text-slate-500">
                    Tombol daftar aktif setelah kamu mengisi {missingFields.join(", ")}.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
                  <ShieldCheck aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                  Kriteria Keamanan Password
                </h3>
                <div className="space-y-2 text-xs">
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.length ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.length ? (
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span><span className="sr-only">{criteria.length ? "Terpenuhi: " : "Belum terpenuhi: "}</span>8–64 karakter</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.uppercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.uppercase ? (
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span><span className="sr-only">{criteria.uppercase ? "Terpenuhi: " : "Belum terpenuhi: "}</span>Huruf kapital (A-Z)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.lowercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.lowercase ? (
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span><span className="sr-only">{criteria.lowercase ? "Terpenuhi: " : "Belum terpenuhi: "}</span>Huruf kecil (a-z)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.number ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.number ? (
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span><span className="sr-only">{criteria.number ? "Terpenuhi: " : "Belum terpenuhi: "}</span>Mengandung angka (0-9)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.special ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.special ? (
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X aria-hidden="true" className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span><span className="sr-only">{criteria.special ? "Terpenuhi: " : "Belum terpenuhi: "}</span>Karakter spesial (!@#$%^&amp;*)</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
                  <Zap aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB]" />
                  Jaminan Privasi &amp; Layanan
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Data keuangan kamu dienkripsi secara aman dan privasi kamu terlindungi. Kamu dapat mengupgrade, mengubah, atau memperpanjang paket kapan saja melalui menu Profil di web.
                </p>
                <div className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
                  Sudah punya akun sebelumnya?{" "}
                  <Link to={(() => { const params = new URLSearchParams(); if (safeNext) params.set("next", safeNext); if (isValidEmail(email)) params.set("email", cleanEmail(email)); const qs = params.toString(); return qs ? `/login?${qs}` : "/login"; })()} aria-disabled={formBusy} onClick={(e) => { if (formBusy) e.preventDefault(); }} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg">
                    Masuk di sini
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Email OTP Verification Modal */}
      {otpModalOpen && (
        <div
          ref={otpOverlayRef}
          onMouseDown={(e) => {
            // Tap backdrop menutup sheet (pola bottom-sheet mobile),
            // kecuali saat verifikasi/kirim ulang sedang berjalan.
            if (e.target === e.currentTarget && !otpLoading) setOtpModalOpen(false);
          }}
          className="otp-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-none touch-none bg-slate-900/50 backdrop-blur-sm"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="register-otp-title"
            className="otp-sheet bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[calc(100dvh-0.75rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain touch-pan-y sm:my-auto p-6 sm:p-8 shadow-2xl"
          >
            <div className="sticky -top-4 sm:-top-6 z-10 -mx-6 sm:-mx-8 -mt-6 sm:-mt-8 px-6 sm:px-8 pt-4 sm:pt-6 pb-2.5 mb-3 bg-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
                  <KeyRound aria-hidden="true" className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </div>
                <div>
                  <h3 id="register-otp-title" className="text-base sm:text-lg leading-tight font-extrabold text-slate-900">Verifikasi Email OTP</h3>
                  <p className="text-[11px] sm:text-xs leading-tight mt-0.5 text-slate-500">Keamanan pendaftaran akun</p>
                </div>
              </div>
              <button
                type="button"
                data-modal-close
                onClick={() => { if (!otpLoading) setOtpModalOpen(false); }}
                aria-label="Tutup verifikasi OTP"
                aria-disabled={otpLoading || undefined}
                className={`min-w-[44px] min-h-[44px] -mr-2 shrink-0 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${otpLoading ? "opacity-40" : ""}`}
              >
                <X aria-hidden="true" className="w-5 h-5" />
              </button>
            </div>

            {otpInfo && (
              <div key={`info-${otpNoticeNonce}`} id="otp-info" role="status" className="mb-3 p-2.5 sm:p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] sm:text-xs leading-relaxed flex items-start gap-2">
                <Mail aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{otpInfo}</span>
              </div>
            )}

            {otpError && (
              <div key={`error-${otpNoticeNonce}`} id="otp-error" role="alert" className="mb-3 p-2.5 sm:p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] sm:text-xs leading-relaxed flex items-start gap-2">
                <X aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{otpError}</span>
              </div>
            )}

            <form noValidate id="otp-verify-form" onSubmit={handleVerifyOtp} className="space-y-3 pb-1">
              <div>
                <label htmlFor="otp-code" className="block text-[11px] sm:text-xs font-bold uppercase tracking-wide text-slate-600 mb-1.5">
                  Masukkan 6 digit kode OTP
                </label>
                <input
                  ref={otpInputRef}
                  id="otp-code"
                  name="otp"
                  aria-invalid={otpError ? true : undefined}
                  aria-describedby={[otpInfo && "otp-info", otpError && "otp-error"].filter(Boolean).join(" ") || undefined}
                  onFocus={() => {
                    // Keyboard mobile membuka sesudah fokus. v5: scroll
                    // hanya di dalam sheet (scrollIntoView bisa ikut
                    // menggeser halaman/overlay di iOS dan melawan
                    // sinkronisasi visualViewport -> sheet meloncat),
                    // hanya sejauh perlu agar input tidak tertutup
                    // header/aksi sticky, tanpa smooth yang bertabrakan
                    // animasi keyboard. Timer dibatalkan saat blur/tutup.
                    window.clearTimeout(otpFocusScrollTimer.current);
                    otpFocusScrollTimer.current = window.setTimeout(() => {
                      const input = otpInputRef.current;
                      // v6: area scroll adalah form (header/info/aksi
                      // ter-pin di luar form), jadi ukur terhadap form.
                      const scroller = input?.closest<HTMLElement>('form');
                      if (!input || !scroller) return;
                      const ir = input.getBoundingClientRect();
                      const sr = scroller.getBoundingClientRect();
                      if (ir.bottom > sr.bottom - 8) {
                        scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
                      } else if (ir.top < sr.top + 8) {
                        scroller.scrollBy({ top: ir.top - (sr.top + 8) });
                      }
                    }, 320);
                  }}
                  onBlur={() => window.clearTimeout(otpFocusScrollTimer.current)}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  enterKeyHint="done"
                  autoComplete="one-time-code"
                  maxLength={6}
                  aria-label="Kode verifikasi OTP 6 digit"
                  disabled={otpLoading || !!pendingClaimToken}
                  value={otpCode}
                  onChange={(e) => { setOtpCode(cleanOtpInput(e.target.value)); setOtpError(""); }}
                  placeholder="••••••"
                  className="w-full min-h-[52px] scroll-mb-28 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-3 py-2.5 text-slate-900 font-mono text-lg sm:text-2xl text-center tracking-[0.3em] [text-indent:0.3em] outline-none tabular-nums"
                />
              </div>

              <div className="otp-resend-row flex items-center justify-between gap-x-2 text-[11px] sm:text-xs text-slate-500">
                  <span className="min-w-0 py-1">Tidak menerima email? Cek folder Spam.</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || otpLoading}
                    onClick={requestRegisterOtp}
                    className="min-h-[44px] px-3 -mr-3 shrink-0 inline-flex items-center whitespace-nowrap text-[13px] text-[#2563EB] hover:text-[#1D4ED8] font-bold disabled:text-slate-400 touch-manipulation rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {resendCooldown > 0 ? `Kirim Ulang (${resendCooldown}s)` : "Kirim Ulang OTP"}
                </button>
              </div>
              {/* Aksi sticky: tombol verifikasi selalu terlihat di
                  layar pendek/keyboard terbuka tanpa menutupi input.
                  Kirim ulang di atasnya agar tidak tertutup aksi sticky
                  saat sheet di-scroll. Sheet .otp-sheet padding-bottom 0
                  (lihat index.css) agar tidak ada celah dobel di bawah
                  aksi; offset -bottom-* lama mati kalah .sheet-actions. */}
            </form>
            {/* v6: aksi di luar form (terhubung via atribut form)
                dan sheet flex-column: tombol verifikasi benar-benar
                ter-pin di bawah sheet. Sticky bottom saja tidak
                mem-pin saat konten lebih tinggi dari sheet
                (landscape+keyboard: tombol di bawah fold). */}
            <div className="sheet-actions -mx-6 sm:-mx-8 px-6 sm:px-8">
                {/* v7: aria-disabled, bukan disabled — tap saat kode
                    belum 6 digit menampilkan petunjuk error dan
                    fokus kembali ke input (disabled diam saja dan
                    mencabut fokus keyboard saat loading mulai).
                    Submit ganda dijaga otpBusyRef di handler. */}
                <button
                  ref={otpSubmitRef}
                  type="submit"
                  form="otp-verify-form"
                  aria-disabled={otpLoading || (!pendingClaimToken && otpCode.length !== 6) || undefined}
                  className={`w-full min-h-[48px] py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white font-bold rounded-2xl text-[13px] sm:text-sm flex items-center justify-center gap-2 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${otpLoading || otpCode.length !== 6 ? "opacity-50" : ""}`}
                >
                  {otpLoading ? <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin motion-reduce:animate-none" /> : <CheckCircle2 aria-hidden="true" className="w-4 h-4" />}
                  <span>{pendingClaimToken ? "Selesaikan Pendaftaran" : "Verifikasi & Lanjutkan"}</span>
                </button>
            </div>
          </div>
        </div>
      )}
    </LandingLayout>
  );
}
