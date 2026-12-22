import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { setUserAuthSession, getRememberedEmail } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";
import { Check, Eye, EyeOff, Lock, Mail, ArrowRight } from "lucide-react";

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

// Token sesi/claim dari payload rusak tidak boleh tersimpan apa adanya:
// spasi tepi membuat header Authorization beda dari token asli, spasi/
// kontrol di tengah dan token raksasa adalah payload korup, bukan sesi sah.
function cleanAuthToken(value: unknown) {
  if (typeof value !== "string") return "";
  const token = value.trim();
  return token && token.length <= 8192 && !/[\s\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/.test(token) ? token : "";
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();
  const { lang } = useLanguage();
  const en = lang === "en";
  const nextParam = searchParams.get("next") || "";
  const safeNext = safeNextPath(nextParam, "checkout|app|affiliate");
  const nextPlan = safeNext ? new URLSearchParams((safeNext.split("?")[1] || "").split("#")[0]).get("plan") : null;

  // Email dari alur lupa kata sandi (?email=) didahulukan bila valid agar
  // pengguna tidak mengetik ulang; param rusak diabaikan, pakai email teringat.
  // Email teringat dari storage juga diguard seperti param ?email=:
  // nilai rusak/berkapital/ber-spasi di storage tidak boleh langsung
  // terisi lalu ditolak saat Masuk ditekan.
  const [email, setEmail] = useState(() => { const v = cleanEmail(searchParams.get("email") || ""); if (isValidEmail(v)) return v; const remembered = cleanEmail(getRememberedEmail() || ""); return isValidEmail(remembered) ? remembered : ""; });
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  // Durasi "Ingat Saya" diatur admin (userRememberDays 1–90 hari di
  // /api/session-settings, sama seperti yang dipakai setUserAuthSession):
  // label tidak boleh hardcode 30 hari bila admin mengubahnya.
  const [rememberDays, setRememberDays] = useState(30);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithTimeout("/api/session-settings", {}, 8000);
        const data = await safeParseJson(res);
        // Angka hasil salin-tempel admin (fullwidth/zero-width) tetap
        // terbaca; hex/notasi ilmiah data rusak tetap ditolak.
        const daysText = typeof data?.userRememberDays === "string" ? data.userRememberDays.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim() : "";
        const days = typeof data?.userRememberDays === "number" ? data.userRememberDays : /^\d+(\.\d+)?$/.test(daysText) ? Number(daysText) : NaN;
        if (!cancelled && res.ok && data?.success === true && Number.isFinite(days)) {
          setRememberDays(Math.min(90, Math.max(1, Math.floor(days))));
        }
      } catch { /* tetap label bawaan 30 hari */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  // Error yang sama persis berulang (klik lagi tanpa mengubah isian)
  // sebelumnya tidak memicu efek scroll dan role=alert tidak mengumumkan
  // ulang karena state/node tidak berubah: seq memaksa keduanya jalan lagi.
  const showError = (msg: string) => { setError(msg); setErrorSeq((s) => s + 1); };
  const [claimRequired, setClaimRequired] = useState(false);
  // Guard ref sinkron: state loading belum tentu ter-render saat Enter/klik
  // kedua datang di tick yang sama, dua request login bisa terkirim.
  const loginInFlightRef = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [error, errorSeq]);
  // appName admin hanya berisi karakter format/bidi tidak boleh tampil
  // kosong/membalik teks judul: bersihkan seperti pesan server, lalu
  // jatuh ke nama bawaan bila tidak ada huruf yang tersisa.
  const appNameClean = typeof settings?.appName === "string" ? settings.appName.replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim() : "";
  const appName = appNameClean ? Array.from(appNameClean).slice(0, 80).join("") : "Portal Uang";
  // Email valid yang sudah diketik dibawa ke Register (sama seperti ke
  // lupa kata sandi) agar pengguna tidak mengetik ulang; email rusak tidak.
  const registerHref = (() => { const params = new URLSearchParams(); if (nextPlan) params.set("plan", nextPlan); if (safeNext) params.set("next", safeNext); if (isValidEmail(email)) params.set("email", cleanEmail(email)); const qs = params.toString(); return qs ? `/register?${qs}` : "/register"; })();
  // Email belum valid jangan dibawa ke lupa kata sandi: form di sana
  // langsung terisi alamat yang pasti ditolak OTP.
  const forgotHref = `/forgot-password${isValidEmail(email) ? `?email=${encodeURIComponent(cleanEmail(email))}` : ""}${safeNext ? `${isValidEmail(email) ? "&" : "?"}next=${encodeURIComponent(safeNext)}` : ""}`;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || loginInFlightRef.current) return;
    setError("");
    if (!isValidEmail(email)) {
      showError(en ? "Enter a valid email address, e.g. name@email.com" : "Masukkan alamat email yang valid, misalnya nama@email.com");
      return;
    }
    if (!password) {
      showError(en ? "Enter your password" : "Masukkan kata sandi kamu");
      return;
    }

    // Snapshot isian yang dikirim: sesi harus tercatat untuk email yang
    // benar-benar diautentikasi server, bukan isian yang diganti di tengah jalan.
    const submittedEmail = cleanEmail(email);
    const submittedRememberMe = rememberMe;
    loginInFlightRef.current = true;
    setLoading(true);
    setClaimRequired(false);

    try {
      const res = await fetchWithTimeout("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: submittedEmail, password, rememberMe: submittedRememberMe }),
      });
      const data = await safeParseJson(res);
      const authToken = cleanAuthToken(data?.token);
      if (res.ok && data?.success === true && authToken) {
        await setUserAuthSession(submittedEmail, submittedRememberMe, authToken, data.expiresAt);
        navigate(safeNext || "/app/dashboard");
        return;
      }
      if (data?.code === "legacy_claim_required") {
        // Jangan buat sesi palsu tanpa token: checkout/affiliate/WD akan
        // menolak 401 padahal header tampil login. Klaim via OTP email.
        setClaimRequired(true);
        showError(serverText(data?.error, en ? "This legacy account must be claimed first via email OTP." : "Akun lama ini perlu diklaim dulu lewat kode OTP email."));
        return;
      }
      showError(data?.success === true ? (en ? "Your sign-in session was not created. Try again; if it keeps happening, claim the account via email OTP." : "Sesi login belum terbentuk. Coba masuk lagi; bila berulang, klaim akun lewat OTP email.") : serverText(data?.error, en ? "Incorrect email or password." : "Email atau kata sandi salah."));
      return;
    } catch {
      showError(en ? "Could not connect to the server. Check your connection and try again." : "Gagal terhubung ke server. Periksa koneksi lalu coba lagi.");
      return;
    } finally {
      loginInFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="text-center mb-7">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center mb-3.5">
              <Lock aria-hidden="true" className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-1.5">
              {en ? "Welcome Back" : "Selamat Datang Kembali"}
            </h1>
            <p className="text-slate-500 text-sm">
              {en ? "Sign in to your " : "Masuk ke akun "}<span className="font-semibold text-slate-700 break-words [overflow-wrap:anywhere]">{appName}</span>{en ? " account." : " kamu."}
            </p>
          </div>

          {error && (
            <div key={errorSeq} ref={errorRef} role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm mb-5 font-medium scroll-mt-24 break-words [overflow-wrap:anywhere]">
              {error}
              {claimRequired && (
                <Link to={forgotHref} aria-disabled={loading} onClick={(e) => { if (loading) e.preventDefault(); }} className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
                  {en ? "Claim account via email OTP" : "Klaim akun lewat OTP email"}
                </Link>
              )}
            </div>
          )}

          <form noValidate className="space-y-4" onSubmit={handleLogin}>
            <div>
              <label htmlFor="login-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Mail aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                {en ? "Account Email" : "Email Akun"}
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
                required
                disabled={loading}
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(""); setClaimRequired(false); }}
                placeholder={en ? "name@email.com" : "nama@email.com"}
                className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Lock aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                  {en ? "Password" : "Kata Sandi"}
                </label>
                <Link
                  to={forgotHref}
                  aria-disabled={loading}
                  onClick={(e) => { if (loading) e.preventDefault(); }}
                  className="inline-flex min-h-[44px] items-center text-xs text-[#2563EB] hover:text-[#1D4ED8] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg"
                >
                  {en ? "Forgot password?" : "Lupa kata sandi?"}
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  autoComplete="current-password" autoCapitalize="none" spellCheck={false} enterKeyHint="go"
                  type={showPassword ? "text" : "password"}
                  required
                  disabled={loading}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(""); setClaimRequired(false); }}
                  onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onBlur={() => setCapsLock(false)}
                  aria-describedby={capsLock ? "login-capslock" : undefined}
                  placeholder={en ? "Enter your password" : "Masukkan kata sandi"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-600 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  title={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-label={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {capsLock && (
              <p id="login-capslock" role="status" className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {en ? "Caps Lock is on. Passwords are case-sensitive." : "Caps Lock menyala. Kata sandi peka huruf besar/kecil."}
              </p>
            )}

            <div className="pt-1">
              <label
                htmlFor="remember-me"
                className="flex items-start gap-3 cursor-pointer select-none group p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70"
              >
                <div className="relative flex items-center justify-center mt-0.5">
                  <input
                    id="remember-me"
                    type="checkbox"
                    disabled={loading}
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div
                    aria-hidden="true"
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB] peer-focus-visible:ring-offset-2 ${
                      rememberMe
                        ? "bg-[#2563EB] border-[#2563EB] shadow-sm shadow-blue-600/20"
                        : "bg-white border-slate-300 group-hover:border-slate-400"
                    }`}
                  >
                    {rememberMe && <Check aria-hidden="true" className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </div>
                </div>

                <div className="flex-1 text-left">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>{en ? `Remember Me (Stay Signed In ${rememberDays} Days)` : `Ingat Saya (Tetap Login ${rememberDays} Hari)`}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-[#2563EB] font-bold border border-blue-200/80">
                      {rememberDays} {en ? "Days" : "Hari"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    {en ? "Your sign-in session stays saved securely so you do not need to re-enter your password." : "Sesi login kamu akan tersimpan aman sehingga tidak perlu memasukkan password berulang kali."}
                  </p>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full min-h-[46px] disabled:opacity-60 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-all shadow-sm shadow-blue-600/20 flex items-center justify-center gap-2 mt-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span>{loading ? (en ? "Processing..." : "Memproses...") : (en ? "Go to Dashboard" : "Masuk ke Dashboard")}</span>
              <ArrowRight aria-hidden="true" className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            {en ? "No account yet?" : "Belum punya akun?"}{" "}
            <Link to={registerHref} aria-disabled={loading} onClick={(e) => { if (loading) e.preventDefault(); }} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg">
              {en ? "Register now" : "Daftar sekarang"}
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
