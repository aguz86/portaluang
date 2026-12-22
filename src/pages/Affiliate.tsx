import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { useLanguage } from '../i18n';
import { LandingLayout } from '../components/LandingLayout';
import { useUserTheme } from '../utils/theme';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';
import { SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from '../utils/subscription';

// Nominal rusak (boolean/array/objek/Infinity) tampil Rp0, bukan Rp1/RpInfinity;
// saldo minus tampil -Rp5.000, bukan Rp-5.000. String angka server tetap sah.
// Angka string format Indonesia/Inggris ("49.000", "Rp 349.000,00",
// "49,000") sebelumnya terbaca Number() jadi 49/NaN: saldo/komisi tampil
// jauh lebih kecil dari aslinya. Hex/notasi ilmiah data rusak ("0x10",
// "1e5") juga lolos jadi nominal nyata. Hanya desimal polos/tergrup sah.
// Digit tempelan fullwidth/non-Latin (４９０００, ٤٩٠٠٠) dulu NaN:
// saldo server tampil Rp0 dan nominal WD/simulasi ditolak walau sah.
// NFKC + petakan digit Arab-Indic/Devanagari/Bengali/Thai ke ASCII,
// karakter format/zero-width dibuang, selaras PIN/email v46.
const normalizeDigits = (v: string) => v.normalize('NFKC')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, '')
  .replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59]/g,
    (c) => { const n = c.charCodeAt(0);
      const base = n >= 0x0e50 ? 0x0e50 : n >= 0x09e6 ? 0x09e6 : n >= 0x0966 ? 0x0966 : n >= 0x06f0 ? 0x06f0 : 0x0660;
      return String(n - base); });
// Hitungan simulasi tempelan tergrup/satuan ("100.000", "1,000",
// "10 orang", "12 bulan") dulu ditolak "harus angka bulat" walau sah,
// dan maxLength 6 memotong tempelan "100.000" jadi "100.00" sebelum
// sempat dibersihkan. Grup ribuan sah + satuan ekor dilepas; pecahan
// nyata "10.5" tetap mentah agar validasi menolaknya, bukan jadi 105.
const cleanCountInput = (v: string, max: number) => {
  // Tempelan kalimat ("100.000 orang.", "12 bulan!") dulu satuan +
  // tanda baca ekor tidak terlepas sehingga ditolak walau sah; dan
  // maxLength 12 memotong "100.000 orang" jadi "100.000 oran" sebelum
  // onChange. Nol di depan juga dipotong slice jadi hitungan lain
  // ("0000000100" -> 0): buang nol depan dulu, kelebihan digit tetap
  // dipertahankan agar validasi batas menolaknya jujur.
  // Tempelan berlabel ("Jumlah: 100 pengguna", "Periode: 12 bulan")
  // dulu ditolak walau hitungannya sah; label hanya dilepas bila
  // sisanya diawali digit, teks bebas tidak jadi hitungan.
  let t = normalizeDigits(v).trim()
    .replace(/^(?:jumlah|total|downline|periode|period|count)(?:\s+(?:downline|pengguna|users?|orang|bulan|months?|kali|times|pembayaran|payments?))?\s*[:=]\s*(?=\d)/i, '')
    .replace(/\s*(?:orang|people|pengguna|users?|members?|bulan|months?|kali|times|pembayaran|payments?)[.!?)]*$/i, '').trim();
  if (/^\d{1,3}(?:[.,\s]\d{3})+$/.test(t)) t = t.replace(/[.,\s]/g, '');
  if (/^\d+$/.test(t)) t = t.replace(/^0+(?=\d)/, '');
  return t.slice(0, max + 3);
};
const parseServerAmount = (v: any): number => {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  let t = normalizeDigits(v).trim().replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*rupiah$/i, '').trim();
  if (!t) return NaN;
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^[+-]?\d+[.,]\d+$/.test(t)) return Number(t.replace(',', '.'));
  return NaN;
};
const rp = (n: any, lang: string = 'id') => {
  const v = parseServerAmount(n);
  const rounded = Number.isFinite(v) ? Math.round(v) : 0;
  return (rounded < 0 ? '-Rp' : 'Rp') + Math.abs(rounded).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID');
};
const planLabel = (id: string, lang: string) => { const key = typeof id === 'string' ? id.trim().toLowerCase() : '';
  const known = lang === 'en'
    ? ({ monthly: 'Monthly', semi_annual: '6 Months', annual: '1 Year', free_trial: 'Free Trial' } as any)[key]
    : ({ monthly: 'Bulanan', semi_annual: '6 Bulan', annual: '1 Tahun', free_trial: 'Uji Coba Gratis' } as any)[key];
  if (known) return known;
  const pretty = key.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return pretty ? pretty.replace(/\b\w/g, (c) => c.toUpperCase()) : (lang === 'en' ? 'Plan' : 'Paket'); };
const fmtDate = (iso: string, lang: string) => {
  const raw = typeof iso === 'string' ? iso.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/.exec(raw);
  if (!m) return '';
  const probe = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (probe.getUTCFullYear() !== +m[1] || probe.getUTCMonth() !== +m[2] - 1 || probe.getUTCDate() !== +m[3]) return '';
  if (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59)) return '';
  if (m[7] && m[7] !== 'Z') { const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]); if (!off || +off[1] > 14 || +off[2] > 59 || (+off[1] === 14 && +off[2] !== 0)) return ''; }
  if (+m[1] > 2100) return '';
  const normalized = m[4] === undefined ? raw : raw.replace(' ', 'T') + (m[7] ? '' : 'Z');
  const d = new Date(normalized); if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 2020) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
};
// Pesan server parsial/rusak (objek/angka) tidak boleh masuk state msg:
// dirender sebagai child React akan crash seluruh dashboard afiliator.
// Pesan server raksasa/berkarakter kontrol-bidi dari payload rusak dulu
// dirender utuh: banner memenuhi layar HP dan menenggelamkan formulir.
// Bersihkan + potong 300 karakter per code point, selaras lane auth.
const serverText = (v: any, fallback: string) => {
  if (typeof v !== 'string') return fallback;
  const clean = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? [...clean].slice(0, 300).join('') : fallback;
};
// Teks baris daftar (email pembeli/nama file/catatan) payload rusak
// raksasa dirender ulang tiap polling 15 detik: batasi tampilannya.
const displayText = (v: any, fallback = '') => (typeof v === 'string' && v.trim()
  ? [...v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ').trim()].slice(0, 160).join('') : fallback);
// Angka server parsial/rusak: Number(null/false/'')=0 dan Number(true)=1
// finite, jadi masa tahan tampil "0 hari", minimum WD tampil Rp1, dan
// guard nominal lolos di bawah minimum asli. Hanya number/string angka
// yang sah; boolean/null/array/objek jatuh ke fallback pemanggil.
const serverNumber = (v: any): number => parseServerAmount(v);
// Email setegas email akun: regex longgar lama menerima a..b@c.com,
// .a@c.com, a@-c.com, a@c..com — lolos form lalu ditolak server,
// formulir gabung tidak pernah terbuka tanpa penjelasan yang benar.
// Salin-tempel fullwidth/zero-width (nama＠gmail.com) dulu ditolak form
// walau email membernya sah; normalisasi NFKC + buang karakter format
// sebelum validasi/kirim, selaras server normalizeEmailBasic.
const cleanEmail = (v: any) => {
  // Salin-tempel header email "Nama <nama@email.com>" / tautan mailto:
  // dari halaman kontak dulu ditolak form walau alamatnya sah (lane auth
  // sudah menerima, afiliator belum). Hanya bentuk header utuh yang
  // diekstrak; teks bebas memuat <email> di tengah tetap tidak valid.
  let t = String(v || '').normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, '').trim();
  // Tempelan chat/dokumen ("Email: nama@email.com", "- **nama@email.com**,",
  // "[nama](mailto:nama@email.com)", "(nama@email.com)") dulu ditolak form
  // walau alamatnya sama; lane auth sudah menerima bentuk ini. Kupas
  // berulang hanya bila sisanya memuat @, teks bebas tidak jadi alamat.
  for (let i = 0; i < 8; i++) {
    const before = t;
    // Salin bio/kontak anti-spam ("nama [at] email [dot] com",
    // "nama(at)email(dot)com", "nama{at}email{dot}com",
    // "nama <at> email <dot> com", bentuk entitas HTML hasil salin
    // halaman web "&lt;at&gt;", "&#64;", "&commat;", "&#46;",
    // "&period;", berlabel/header) dan spasi sekitar @/titik domain
    // ("nama @ email . com") dulu ditolak form walau alamatnya sama;
    // lane auth sudah menerima bentuk ini (v81-v83), afiliator belum
    // untuk kurung sudut/entitas. Hanya penanda kurung at/dot dan
    // entitas @/titik yang diganti; kata at/dot telanjang di kalimat
    // bebas tidak jadi alamat, dan spasi hanya dirapikan bila tepat
    // satu @ (dua alamat telanjang tetap tidak valid).
    t = t.replace(/&(?:#0*64|#x0*40|commat);/gi, '@')
      .replace(/&(?:#0*46|#x0*2e|period);/gi, '.')
      .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/\s*[\[({<]\s*at\s*[\])}>]\s*/gi, '@')
      .replace(/\s*[\[({<]\s*dot\s*[\])}>]\s*/gi, '.');
    if ((t.match(/@/g) || []).length === 1) {
      const at = t.indexOf('@');
      t = t.slice(0, at).replace(/\s+$/, '') + '@'
        + t.slice(at + 1).replace(/^\s+/, '').replace(/\s*\.\s*/g, '.');
    }
    // Tempelan terstruktur ekspor kontak/CMS JSON
    // ({"email":"nama@email.com"}) dan XML
    // (<email>nama@email.com</email>) dulu ditolak form walau
    // alamatnya sama; lane auth sudah menerima bentuk ini (v84),
    // afiliator belum. Hanya nilai satu token ber-@ yang diambil,
    // teks bebas/dua alamat tetap tidak valid.
    // Lane auth v85 juga menerima JSON multi-field/nested/array berkunci
    // email_address/userEmail/contactEmail, XML ber-atribut/pembungkus
    // (<contact><email type="work">…</email></contact>), dan duplikat
    // identik; afiliator baru kunci "email"/"mail" persis + tepat satu
    // @ sehingga bentuk itu ditolak walau alamatnya sama. Sekarang
    // diambil hanya bila seluruh tempelan memuat tepat satu alamat
    // berbeda dan nilai berlabel email-nya alamat itu juga; dua alamat
    // berbeda tetap ambigu dan tidak diam-diam dipilih.
    const emailTokens = [...new Set((t.match(/[^\s"'<>\[\]{}(),;]+@[^\s"'<>\[\]{}(),;]+/g) || [])
      .map((s) => s.replace(/^(?:(?:email address|alamat e-?mail|alamat email|address)|[\w-]*?(?:e-?mail|mail|surel|pos-?el)(?:[_-][\w-]+|Address)?|note|catatan|kontak|contact)[=:]/i, '')
        .replace(/\.+$/, '').toLowerCase()))];
    const onlyEmail = emailTokens.length === 1 ? emailTokens[0] : null;
    if (onlyEmail) {
      const jsonVals = /^[\[{].*[\]}]$/s.test(t)
        ? [...t.matchAll(/["'](?:[\w-]*?(?:e-?mail|mail|surel|pos-?el)(?:[_-][\w-]+|Address)?|alamat email|email address|alamat surel|surel utama)["']\s*:\s*["']([^"'\s]+@[^"'\s]+)["']/gi)].map((m) => m[1].toLowerCase())
        : [];
      const xmlVals = [...t.matchAll(/<([\w-]*?(?:e-?mail|mail|surel|pos-?el)[\w-]*)(?:\s[^>]*)?>\s*([^<>\s]+@[^<>\s]+)\s*<\/\1>/gi)]
        .map((m) => m[2].toLowerCase());
      const structuredVals = [...jsonVals, ...xmlVals];
      if (structuredVals.length && structuredVals.every((v) => v === onlyEmail)) { t = onlyEmail; continue; }
    }
    // Tempelan terstruktur lain hasil salin ekspor kontak/CMS/config:
    // fragmen JSON tanpa kurung kurawal ('"email": "nama@email.com",'),
    // label field berawalan/berakhiran kata email ("user_email:",
    // "email_address ="), dan blok YAML/INI banyak baris yang hanya
    // satu barisnya berlabel email ("[Kontak]\nemail=nama@email.com",
    // "- platform: whatsapp\n  email: nama@email.com") dulu ditolak
    // form walau alamatnya sama. Hanya diambil bila tepat satu @ di
    // seluruh tempelan dan barisnya berlabel email; teks bebas, baris
    // tanpa label email, dan dua alamat tetap tidak valid.
    if (onlyEmail) {
      const frag = /^"?[\w-]*?(?:e-?mail|mail|surel|pos-?el)(?:[_-][\w-]+|Address)?"?\s*[:=]\s*"?([^"\s,;]+@[^"\s,;]+)"?\s*,?$/i.exec(t);
      if (frag) { t = frag[1].trim(); continue; }
      const lines = t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (lines.length > 1) {
        // Baris berlabel email duplikat identik diterima; baris tanpa
        // label email tetap tidak dipilih (onlyEmail menjaga dua
        // alamat berbeda tetap tidak valid).
        const labeled = lines
          .map((l) => /^(?:[-*•]\s*)?"?(?:(?:email address|alamat e-?mail|alamat email|alamat surel|surel utama)|[\w-]*?(?:e-?mail|mail|surel|pos-?el)(?:[_-][\w-]+|Address)?)"?\s*[:=]\s*"?([^"\s,;]+@[^"\s,;]+)"?\s*,?$/i.exec(l))
          .filter(Boolean).map((m) => (m as RegExpExecArray)[1].toLowerCase());
        if (labeled.length && labeled.every((v) => v === onlyEmail)) { t = onlyEmail; continue; }
      }
    }
    // Baris CSV/TSV/titik-koma ekspor kontak/spreadsheet
    // ("Budi,nama@email.com,Jakarta", sel berkutip, TSV tab) dulu
    // ditolak form walau alamatnya sama; lane auth sudah menerima
    // bentuk ini (v86), afiliator belum. Hanya diambil bila sel
    // emailnya satu alamat berbeda (duplikat identik boleh) dan sel
    // lain pendek berbentuk nama/kota/nomor; kalimat bebas ber-koma,
    // dua alamat berbeda, dan teks bebas tetap tidak valid.
    if (onlyEmail && /[,;\t]/.test(t) && !/\n/.test(t)) {
      const cells = t.split(/[,;\t]/).map((c) => c.trim()
        .replace(/^"([^"]*)"$/, '$1').replace(/^'([^']*)'$/, '$1').trim());
      const emailCells = cells.filter((c) => /^\S+@\S+$/.test(c));
      if (cells.length >= 2 && cells.length <= 6 && emailCells.length >= 1
        && emailCells.every((c) => c.toLowerCase().replace(/\.+$/, '') === onlyEmail)
        && cells.every((c) => emailCells.includes(c)
          || (c.length <= 40 && /^[\p{L}\p{N} .'+()-]+$/u.test(c)))) { t = onlyEmail; continue; }
    }
    // Tabel ekspor spreadsheet/markdown ber-baris header
    // ("name,email,city\nBudi,nama@email.com,Jakarta", TSV, tabel
    // markdown "| Nama | Email |" + baris pemisah) dulu ditolak form
    // walau kolom emailnya jelas; lane auth sudah menerima bentuk ini
    // (v87), afiliator belum. Hanya diambil bila tepat satu kolom
    // berlabel email, tepat satu baris isi, jumlah sel header=isi, sel
    // emailnya satu-satunya alamat (onlyEmail), dan sel lain pendek
    // berbentuk nama/kota/nomor; dua alamat, baris isi banyak, jumlah
    // sel beda, dan teks bebas tetap tidak valid.
    if (onlyEmail && /\n/.test(t)) {
      const rows = t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        .filter((l) => !/^\|?[\s|:-]+$/.test(l));
      const sep = rows.length >= 2 && rows[0].startsWith('|') ? '|'
        : rows.length >= 2 && rows[0].includes('\t') ? '\t'
        : rows.length >= 2 && rows[0].includes(';') ? ';' : ',';
      const splitRow = (l: string) => l.replace(/^\||\|$/g, '').split(sep)
        .map((c) => c.trim().replace(/^"([^"]*)"$/, '$1').replace(/^'([^']*)'$/, '$1')
          .replace(/^\*\*([^*]*)\*\*$/, '$1').trim());
      if (rows.length === 2) {
        const head = splitRow(rows[0]); const cells = splitRow(rows[1]);
        const emailCols = head.map((h, i) => (/(?:mail|surel|pos-?el)/i.test(h) && h.length <= 30 ? i : -1)).filter((i) => i >= 0);
        if (head.length >= 2 && head.length <= 6 && cells.length === head.length
          && emailCols.length === 1
          && head.every((h) => h.length <= 30 && /^[\p{L}\p{N} _-]+$/u.test(h))
          && cells[emailCols[0]].toLowerCase().replace(/\.+$/, '') === onlyEmail
          && cells.every((c, i) => i === emailCols[0]
            || (c.length <= 40 && /^[\p{L}\p{N} .'+()-]+$/u.test(c)))) { t = onlyEmail; continue; }
      }
    }
    // Header nama tampil berkutip ber-@ ('Budi @ kantor' <nama@...>)
    // dulu ditolak: kupas kutip generik membuang kutip pembuka lalu
    // angle gagal. Ekstrak utuh dulu; alamat telanjang ber-@ di depan
    // kurung tetap ditolak (dua alamat tidak diam-diam dipilih).
    const header = /^(?:"(?:\\.|[^"\\])*"|'[^']*'|[^<>@]*)\s*<([^<>]+)>$/.exec(t);
    if (header && header[1].includes('@')) { t = header[1].trim(); continue; }
    const md = /^\[[^\]]*\]\(\s*<?([^<>\s)]+)>?(?:\s+["'][^"']*["'])?\s*\)$/.exec(t);
    const bb = /^\[email\](.+)\[\/email\]$/i.exec(t) || /^\[url=([^\]]+)\][^\[]*\[\/url\]$/i.exec(t);
    // Anchor HTML editor/dokumen (<a href="mailto:...">Email</a>) dan
    // task-list/emoji bio ("- [ ] nama@email.com", "📧 nama@email.com")
    // dulu ditolak form walau alamatnya sama; lane auth sudah menerima
    // bentuk ini (v78/v79), afiliator belum. Kupas hanya bila sisanya
    // memuat @, teks bebas tidak jadi alamat.
    const anchor = /^<a\s[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>.*<\/a>$/i.exec(t);
    if (anchor) t = (anchor[1] || anchor[2] || anchor[3] || '').replace(/&amp;/gi, '&').trim();
    else if (md) t = md[1].trim();
    else if (bb) t = bb[1].trim();
    else {
      t = t.replace(/^(?:(?:[-*•+>]|\d+[.)])\s+)?\[[ xX]\]\s+(?=\S*@|[^<>]*<[^<>]*@)/, '')
        .replace(/^(?:>\s*)+(?=\S*@|[^<>]*<[^<>]*@|(?:e-?mail|mail|surel|pos-?el|email address|alamat e-?mail|kontak|contact|hubungi|alamat email|alamat surel|surel utama)\b[^@]*@)/i, '')
        .replace(/^(?:[-*•+]|\d+[.)])\s+(?=\S*@|[^<>]*<[^<>]*@|(?:e-?mail|mail|surel|pos-?el|email address|alamat e-?mail|kontak|contact|hubungi|alamat email|alamat surel|surel utama)\b[^@]*@)/i, '')
        .replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+\s*(?=\S*@|[^<>]*<[^<>]*@|(?:e-?mail|mail|surel|pos-?el|email address|alamat e-?mail|kontak|contact|alamat email|alamat surel|surel utama)\b[^@]*@)/iu, '')
        // vCard kontak ("EMAIL;TYPE=INTERNET:nama@email.com"), label
        // berpisah koma/titik koma/panah ("Email, nama@email.com",
        // "Email → nama@email.com"), "Email saya:", dan label ekor
        // ("nama@email.com (Email)") dulu ditolak form walau alamatnya
        // sama; lane auth sudah menerima bentuk ini (v80), afiliator
        // belum. Kupas hanya bila sisanya memuat @, teks bebas utuh.
        .replace(/^email(?:;[^:\s]+)*\s*:\s*(?=\S*@|[^<>]*<[^<>]*@)/i, '')
        // Label "Email utama:"/"Primary email:" hasil salin kontak
        // dulu ditolak form walau alamatnya sama (auth v87 menerima).
        // Label ber-spasi "Email address:"/"Alamat e-mail:" dan label
        // LDIF "mail:" sesudah penanda daftar ("- mail: ...") juga
        // ditolak form walau alamatnya sama (auth v88 menerima);
        // Label Indonesia "Surel:"/"Pos-el:"/"Alamat surel:"/"Surel utama:"
        // (daftar, JSON/XML, header tabel, config, label ekor) juga
        // ditolak form walau alamatnya sama (auth v89 menerima).
        // kunci config dua kata di blok YAML/INI ("email address:")
        // ikut diterima di regex baris berlabel di atas.
        .replace(/^(?:email utama|primary email|main email|email address|alamat e-?mail|surel utama|alamat surel|e-?mail|mail|surel|pos-?el|kontak|contact|hubungi|alamat email)(?:\s+saya|ku)?\s*(?:[:=,;]|->|→|»|-)\s*(?=\S*@|[^<>]*<[^<>]*@)/i, '')
        .replace(/\s*[\(\[](?:e-?mail|surel|pos-?el|kontak|contact)[\)\]]$/i, '')
        // Bungkus kutip melengkung hasil salin chat/dokumen Word
        // ("“nama@email.com”", "‘nama@email.com’", "„nama@email.com“",
        // header "“Budi <nama@email.com>”") dulu ditolak form walau
        // alamatnya sama; lane auth sudah menerima bentuk ini,
        // afiliator baru guillemet «»/‹›. Kupas hanya bila sisanya
        // memuat @, teks bebas dan titik akar ganda tetap tidak valid.
        // Bungkus kurung/siku + tanda baca kalimat di ekor
        // ("(nama@email.com).", "[nama@email.com],") dulu tanda baca
        // sesudah kurung tutup tidak terlepas sehingga alamat sah
        // ditolak; sekarang tanda baca ekor dilepas dulu, baru
        // bungkusnya, hanya bila sisanya memuat @.
        .replace(/([)\]}»›”’"'])[,;:!?.]+$/, '$1')
        .replace(/^\*([^*\s]+@[^*\s]+)\*$/, '$1')
        .replace(/^_([^_\s]+@[^_\s]+)_$/, '$1')
        .replace(/^(?:\*\*|__|~~|`+|["'«‹(\[“‘„‚])\s*(?=\S*@|[^<>]*<[^<>]*@)/, '')
        .replace(/\s*(?:\*\*|__|~~|`+|["'»›)\]”’“])$/, '')
        .replace(/[,;:!?。…]+$/, '').replace(/\.{3,}$/, '').trim();
    }
    if (t === before) break;
  }
  const mailto = /^<mailto:([^<>]+)>$/i.exec(t) || /^mailto:(.+)$/i.exec(t);
  if (mailto) { t = mailto[1].trim().replace(/^<|>$/g, '').split('?')[0];
    try { t = decodeURIComponent(t); } catch { /* % rusak dibiarkan, validasi menolak */ } }
  else { const angle = /^(?:"[^"]*"|[^<>@]*)\s*<([^<>]+)>$/.exec(t); if (angle) t = angle[1].trim(); }
  return t.toLowerCase().replace(/\.$/, '');
};
const isValidEmail = (v: string) => {
  const email = cleanEmail(v);
  const at = email.lastIndexOf('@');
  if (at < 1 || at !== email.indexOf('@')) return false;
  const local = email.slice(0, at); const domain = email.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (!labels.every((l) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  return /^[A-Za-z]{2,}$/.test(tld) || /^xn--[A-Za-z0-9-]{2,}$/i.test(tld);
};
// Tempel PIN berformat "123 456"/"123-456": maxLength={6} memotong tempelan
// jadi 5 digit sebelum onChange jalan. Saring digit dulu, baru potong 6.
// PIN tempelan fullwidth/digit non-Latin (１２３４５６, ١٢٣٤٥٦) dulu
// terstrip kosong oleh \D ASCII. NFKC + petakan digit Arab-Indic,
// Devanagari, Bengali, Thai ke ASCII dulu, baru saring.
// PIN 6 digit BUKAN kata sandi akun: autoComplete new/current-password
// membuat pengelola kata sandi menawarkan/mengisi kata sandi akun member
// (huruf terstrip pinDigits, sisa digit membingungkan) atau menimpa
// simpanan kata sandi member dengan PIN. Semua kolom PIN autoComplete off.
// Tempelan >6 digit dulu dipotong diam-diam jadi 6 digit pertama:
// "1234567" terkirim sebagai PIN 123456 yang tidak pernah diketik utuh,
// login/WD/ganti PIN gagal membingungkan atau lolos dengan PIN lain.
// Kelebihan digit dipertahankan (maks 10) agar validasi 6 digit di
// login/WD/ganti PIN menolaknya jujur; tempelan berlabel dengan tepat
// 6 digit ("PIN: 123456") tetap terbaca.
// Tempelan berlabel memuat digit labelnya sendiri ("PIN afiliator
// 6 digit: 123456", "123456 (6 digit)") dulu jadi 7 digit dan ditolak
// walau PIN-nya tepat 6 digit. Label dilepas dulu; PIN >6 digit polos
// tetap dipertahankan agar validasi menolaknya jujur (v64).
const pinDigits = (v: string) => normalizeDigits(v).trim()
  .replace(/^(?:\d+\s*digit\s+)?(?:kode\s+)?pin(?:\s+afiliator)?(?:\s+\d+\s*digit)?\s*(?:anda|kamu)?\s*[:=]?\s*(?=[\d\s-]{6,})/i, '')
  .replace(/\s*\(\d+\s*digit\)\s*$/i, '')
  .replace(/\D/g, '').slice(0, 10);
// Nominal WD digit polos ("500000") sulit dibaca/dicek sebelum centang
// pernyataan: tampilkan tergrup ribuan ("500.000") selagi mengetik.
// Hanya digit polos / grup sah yang diformat; tempelan pecahan koma
// ("50,5") dibiarkan mentah agar validasi menolak, bukan jadi 505.
const groupAmountInput = (v: string) => {
  // Tempelan dari aplikasi bank ("Rp50.000", "Rp 50.000,00", "50 000")
  // dulu dibiarkan mentah lalu ditolak validasi walau nominalnya sah.
  // Awalan Rp/IDR, grup spasi, dan ekor sen ,00/.00 dilepas; pecahan
  // nyata ("50,5") tetap mentah agar validasi menolak, bukan jadi 505.
  // Tempelan berlabel/ekor mata uang ("Nominal WD: Rp50.000",
  // "50.000 rupiah") dulu ditolak walau nominalnya sah; label hanya
  // dilepas bila sisanya nominal, pecahan nyata tetap mentah ditolak.
  let t = normalizeDigits(v).trim()
    .replace(/^(?:nominal|jumlah|amount)(?:\s+(?:wd|pencairan|withdrawal|payout))?\s*[:=]\s*(?=(?:rp\.?|idr|\d))/i, '')
    .replace(/\s*(?:rupiah|idr)$/i, '').trim()
    .replace(/^(?:rp\.?|idr)\s*/i, '').trim();
  if (/^\d{1,3}(?: \d{3})+$/.test(t)) t = t.replace(/ /g, '');
  // Tempelan bank format Inggris ("50,000" / "Rp50,000.00") dulu
  // dibiarkan mentah lalu ditolak validasi, padahal pesan mode EN
  // sendiri memberi contoh 50,000. Grup koma ribuan + sen .00 dilepas;
  // pecahan nyata "50,50" tetap mentah dan ditolak.
  if (/^\d{1,3}(?:,\d{3})+(?:\.0{1,2})?$/.test(t)) t = t.replace(/,/g, '').replace(/\.0{1,2}$/, '');
  t = t.replace(/([.,])0{1,2}$/, (m, sep, off, whole) => { const head = whole.slice(0, off);
    // "50.00" yang diketik manual bisa berarti grup belum selesai
    // (50.000): ekor titik hanya dilepas bila kepala sudah grup utuh
    // atau >=4 digit, ekor koma ,00 selalu sen tempelan bank.
    return sep === ',' || head.includes('.') || /^\d{4,}$/.test(head) ? '' : m; });
  if (!/^\d+$/.test(t) && !/^\d{1,3}(?:\.\d{3})+$/.test(t)) return v;
  // Nominal >15 digit dulu dipotong diam-diam jadi 15 digit: nominal
  // terkirim bisa beda dari yang dicentang. Kelebihan digit dipertahankan
  // (maks 18) agar guard saldo/minimum menolaknya jujur.
  const digits = t.replace(/\./g, '').replace(/^0+(?=\d)/, '').slice(0, 18);
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const ungroupAmount = (v: string) => {
  const t = normalizeDigits(v).trim();
  if (/^\d{1,3}(?:\.\d{3})+$/.test(t)) return t.replace(/\./g, '');
  if (/^\d{1,3}(?:,\d{3})+$/.test(t)) return t.replace(/,/g, '');
  return t;
};
// Status payload parsial berkapital/ber-spasi (" Pending ", "ACTIVE")
// sebelumnya tidak dikenali: banner approval/suspended hilang dan label
// komisi/pencairan kosong padahal statusnya sah. Normalisasi dulu.
const normStatus = (v: any) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const canonicalPuCode = (v: any) => {
  if (typeof v !== 'string') return '';
  const code = v.normalize('NFKC').replace(/[\u200b-\u200d\ufeff\s-]+/g, '').toUpperCase();
  return /^PU(?:\d{4}|[1-9]\d{4,9})$/.test(code) && Number(code.slice(2)) >= 1 ? code : '';
};
const canonicalJId = (v: any) => {
  if (typeof v !== 'string') return '';
  // Digit non-Latin (J١٢٣) dari payload/tempelan dulu gagal regex ASCII
  // sehingga tujuan WD sah tampil belum terverifikasi. normalizeDigits
  // memetakan Arab-Indic/Devanagari/Bengali/Thai + fullwidth ke ASCII.
  const id = normalizeDigits(v).replace(/[\u200b-\u200d\ufeff\s-]+/g, '').toUpperCase();
  return /^J\d{1,20}$/.test(id) ? id : '';
};
// Isian nomor J: tempelan berformat ("J 123-456", "J١٢٣") dulu digit
// non-Latin terstrip dan maxLength 21 memotong tempelan sebelum dibersihkan.
// Lebih bahaya: nomor >20 digit dipotong diam-diam jadi 20 digit, yaitu
// akun J LAIN yang lalu terkunci sebagai tujuan WD sesudah approval.
// Sekarang digit dinormalisasi, kelebihan digit dipertahankan (maks 25)
// agar validasi J+1-20 digit menolaknya jujur, bukan mengubah tujuannya.
const cleanJInput = (v: string) => {
  // Huruf lain selain J awalan dulu dibuang diam-diam dan digit di
  // kedua sisinya digabung: tempelan "J123abc456" berubah jadi J123456,
  // yaitu akun J LAIN yang bisa terkunci sebagai tujuan WD. Bentuk
  // tidak sah sekarang tampil apa adanya agar validasi menolaknya jujur.
  // Tempelan berlabel ("Nomor WD: J123", "JargonPayment: J123") dulu
  // tampil apa adanya lalu ditolak walau nomornya sah; label hanya
  // dilepas bila sisanya nomor J/digit, bentuk berhuruf lain tetap
  // tampil apa adanya dan ditolak validasi (v63).
  const t = normalizeDigits(v).toUpperCase().trim()
    .replace(/^(?:(?:NOMOR|NO\.?|ID|TUJUAN)(?:\s+(?:WD|JARGONPAYMENT|PAYOUT|PENCAIRAN))*|JARGONPAYMENT)\s*[:=\-]\s*(?=J?\s?\d)/, '');
  if (!/^J?[\d\s-]*$/.test(t)) return t.slice(0, 40);
  const digits = t.replace(/\D/g, '');
  return digits || t.startsWith('J') ? 'J' + digits.slice(0, 25) : '';
};
// Bukti wajib gambar asli sesuai mime: file teks yang diganti nama jadi
// .png lolos f.type, lalu server menolak join. Cek awalan base64 hasil
// FileReader (PNG iVBORw0KGgo, JPEG /9j/, WebP UklGR) sebelum dinyatakan siap.
const proofDataOk = (v: any) => {
  // Batas server 900rb karakter data URL: file 674.983-675.000 byte
  // dulu lolos klien tetapi base64+prefix melewati batas dan join
  // ditolak server tanpa sebab terlihat. Cek panjang di sini juga.
  if (typeof v !== 'string' || v.length > 900000) return false;
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m || m[2].length % 4 === 1) return false;
  return m[1] === 'png' ? m[2].startsWith('iVBORw0KGgo') : m[1] === 'jpeg' ? m[2].startsWith('/9j/') : m[2].startsWith('UklGR');
};
// File manager Android/webview sering memberi f.type kosong atau
// "image/jpg" nonstandar untuk screenshot sah: dulu ditolak sebelum
// dibaca, dan FileReader menghasilkan data:;base64 yang gagal
// proofDataOk walau magic bytes-nya PNG/JPEG/WebP asli. Mime kanonis
// ditentukan dari magic bytes base64, bukan label file manager.
const canonicalProofData = (v: any): string => {
  if (typeof v !== 'string') return '';
  const m = /^data:[^,]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(v.trim());
  if (!m || m[1].length % 4 === 1) return '';
  const mime = m[1].startsWith('iVBORw0KGgo') ? 'png' : m[1].startsWith('/9j/') ? 'jpeg' : m[1].startsWith('UklGR') ? 'webp' : '';
  return mime ? `data:image/${mime};base64,${m[1]}` : '';
};
// Bukti dari galeri HP sering HEIC/HEIF (iPhone), AVIF, BMP, atau GIF:
// server hanya menerima PNG/JPEG/WebP, jadi format itu wajib dikonversi
// JPEG di browser (shrinkProof) walau ukurannya kecil. File manager juga
// kadang memberi type application/octet-stream untuk screenshot sah;
// magic bytes tetap gerbang akhir. SVG sengaja tidak diterima.
const proofNeedsConvert = (type: string, name: string) => {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return ['heic', 'heif', 'avif', 'bmp', 'gif'].includes(ext)
    || ['image/heic', 'image/heif', 'image/avif', 'image/bmp', 'image/x-ms-bmp', 'image/gif'].includes(String(type || '').toLowerCase());
};
// Screenshot HP asli sering 1-3MB PNG: dulu langsung ditolak "kecilkan
// dulu" padahal mengecilkan gambar di HP itu sulit dan join macet.
// Perkecil otomatis di browser (maks 1600px, JPEG bertahap) sampai di
// bawah batas server 900rb karakter data URL; nomor J + email pada
// screenshot profil tetap terbaca di pratinjau sebelum dikirim.
const shrinkProof = async (f: File): Promise<string> => {
  let source: ImageBitmap | HTMLImageElement | null = null;
  let objectUrl = '';
  try {
    try { source = await createImageBitmap(f, { imageOrientation: 'from-image' } as ImageBitmapOptions); }
    catch { objectUrl = URL.createObjectURL(f);
      source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = objectUrl; }); }
    const sw = (source as ImageBitmap).width || (source as HTMLImageElement).naturalWidth;
    const sh = (source as ImageBitmap).height || (source as HTMLImageElement).naturalHeight;
    if (!sw || !sh) return '';
    // Gambar terkompresi kecil bisa mengembang puluhan megapiksel dan
    // membuat tab HP kehabisan memori saat digambar ke canvas.
    if (sw * sh > 50000000) return '';
    for (const maxDim of [1600, 1280, 1024, 800]) {
      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const ctx = canvas.getContext('2d'); if (!ctx) return '';
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      for (const q of [0.85, 0.75, 0.65, 0.55]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= 900000 && proofDataOk(url)) return url;
      }
    }
    return '';
  } catch { return ''; }
  finally { if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (source && 'close' in source) (source as ImageBitmap).close(); }
};
const deviceId = () => {
  // Mode privat/storage diblokir: localStorage bisa melempar dan login
  // afiliator crash sebelum fetch. Jatuh ke id sesaat, jangan gagal masuk.
  // Id tersimpan rusak/raksasa/berkarakter aneh dulu diteruskan apa adanya
  // ke server tiap login; hanya bentuk sah 8-64 karakter yang dipakai lagi.
  const fresh = () => { try { if (crypto.randomUUID) return crypto.randomUUID(); } catch { /* webview lama */ }
    return (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36); };
  try {
    let id = localStorage.getItem('pu_device_id') || '';
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) { id = fresh(); localStorage.setItem('pu_device_id', id); }
    return id;
  } catch { return fresh(); }
};

// Sesi afiliasi terpisah dari login Portal, tetapi token global lama
// membuat saldo/pencairan akun A tampil sesudah ganti akun ke B di tab
// yang sama. Token disimpan per inbox pemilik; token legacy tanpa
// pemilik tidak dimuat otomatis (masuk lagi dengan password member + PIN).
const affiliateTokenKey = (emailKey: string) => emailKey ? `affiliate_token:${emailKey}` : '';
const storedAffiliateSession = (): { email: string; token: string } => {
  try {
    const identity = getCurrentAuthIdentity();
    const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
    const emailKey = identity.key || ownerKey;
    if (!emailKey || (identity.key && ownerKey && ownerKey !== identity.key)) return { email: identity.email, token: '' };
    return { email: identity.email || sessionStorage.getItem('affiliate_token_email') || '',
      token: sessionStorage.getItem(affiliateTokenKey(emailKey)) || '' };
  } catch { return { email: '', token: '' }; }
};

export default function Affiliate() {
  useSubscriptionPlansVersion();
  const annualPrice = SUBSCRIPTION_PLANS.find((p) => p.id === 'annual')?.price ?? 349000;
  const { t, lang } = useLanguage();
  const { themeMode, isDark } = useUserTheme();
  const [busy, setBusy] = useState('');
  const [initialAffiliateSession] = useState(storedAffiliateSession);
  const [email, setEmail] = useState(() => {
    if (initialAffiliateSession.email) return initialAffiliateSession.email;
    try { return JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}').email || ''; } catch { return ''; }
  });
  const [memberPassword, setMemberPassword] = useState('');
  const [pin, setPin] = useState('');
  const [joinConfirmPin, setJoinConfirmPin] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [token, setToken] = useState(initialAffiliateSession.token);
  const [data, setData] = useState<any>(null);
  const [simDownline, setSimDownline] = useState('10');
  const [simPlan, setSimPlan] = useState('annual');
  const [simPeriods, setSimPeriods] = useState('1');
  const [simPayout, setSimPayout] = useState('20.000');
  const [simResult, setSimResult] = useState<any>(null);
  const [msg, setMsgState] = useState('');
  // Pesan yang sama persis berulang (validasi WD sama, "Tersalin." lagi):
  // state tidak berubah sehingga banner tidak scroll ke tampilan dan
  // aria-live tidak mengumumkan ulang; hasil aksi terasa tidak merespons.
  const [msgSeq, setMsgSeq] = useState(0);
  const setMsg = (v: string) => { setMsgState(v); if (v) setMsgSeq((s) => s + 1); };
  const [jargonPaymentId, setJargonPaymentId] = useState('');
  const [proofImage, setProofImage] = useState('');
  const [proofName, setProofName] = useState('');
  const [proofInputKey, setProofInputKey] = useState(0);
  const clearProof = () => { setProofImage(''); setProofName(''); setProofInputKey((k) => k + 1); };
  const [amount, setAmount] = useState('');
  const [confirmCredential, setConfirmCredential] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [emailChecked, setEmailChecked] = useState(false);
  const [emailOk, setEmailOk] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPinConfirm, setNewPinConfirm] = useState('');
  const payoutKeyRef = useRef<{ key: string; amount: number } | null>(null);
  // Gabung/masuk wajib email+password member DAN PIN afiliator 6 digit
  // (ruling Sam 16:39 WIB): token member yang masih login bukan
  // pengganti password, dan PIN saja tidak cukup.
  const simBalanceRef = useRef<number | null>(null);
  // Penjaga race async: hasil fetch/baca file lama tidak boleh menimpa
  // keadaan baru (Keluar, ganti email, ganti bukti) di perangkat sama.
  const tokenRef = useRef(initialAffiliateSession.token);
  const validateSeqRef = useRef(0);
  const proofSeqRef = useRef(0);
  const loadSeqRef = useRef(0);
  // Aksi lama yang selesai sesudah Keluar + aksi baru dimulai tidak boleh
  // melepas busy aksi baru (tombol aktif lagi di tengah proses = dobel klik).
  const busySeqRef = useRef(0);
  // Guard sinkron: state busy belum tentu ter-render saat klik/Enter kedua
  // datang di tick yang sama di HP lambat, dua request bisa terkirim
  // (ganti PIN kedua gagal membingungkan, validate kena rate-limit).
  const busyRef = useRef(false);
  // Banner pesan ada di atas halaman, sedangkan tombol WD/ganti PIN/
  // simulasi jauh di bawah: hasil aksi dulu tidak terlihat dan terasa
  // tidak merespons. Geser seperlunya (nearest: diam bila sudah terlihat,
  // jadi pesan awal halaman tidak melompat).
  const msgRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (msg) msgRef.current?.scrollIntoView({ block: 'nearest' }); }, [msg, msgSeq]);
  const beginBusy = (name: string) => { if (busyRef.current) return 0; busyRef.current = true; const seq = ++busySeqRef.current; setBusy(name); return seq; };
  const endBusy = (seq: number) => { if (busySeqRef.current === seq) { busyRef.current = false; setBusy(''); } };

  const apiJson = async (url: string, init?: RequestInit) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, { ...init, signal: ctrl.signal });
      const d = await r.json().catch(() => ({}));
      return { ...(d && typeof d === 'object' && !Array.isArray(d) ? d : {}), _httpStatus: r.status };
    } finally { clearTimeout(timer); }
  };
  const load = async (t = token, silent = false) => {
    if (!t) return;
    try {
      const d = await apiJson('/api/affiliate/me', { headers: { Authorization: `Bearer ${t}` } });
      // Sudah Keluar / masuk akun lain selagi fetch berjalan: hasil lama dibuang.
      if (tokenRef.current !== t) return;
      if (d.success === true) setData(d);
      // 429/5xx gangguan sementara: sesi+data dipertahankan.
      else if (![401, 403, 404].includes(d._httpStatus)) {
        if (!silent) setMsg(lang === 'en' ? 'The affiliate dashboard could not be refreshed just now. Your session is kept — please wait a moment.' : 'Dashboard afiliator belum bisa diperbarui saat ini. Sesimu tetap tersimpan, tunggu sebentar lalu coba lagi.');
      }
      // Sesi kedaluwarsa/ditolak server BUKAN gangguan jaringan: walau
      // polling senyap, saldo lama tidak boleh tetap tampil seolah realtime
      // dan WD berikutnya gagal membingungkan. Bersihkan sesi + data,
      // tampilkan formulir masuk lagi. Gangguan jaringan (catch di bawah)
      // tetap senyap agar polling berikutnya bisa pulih sendiri.
      else { tokenRef.current = ''; validateSeqRef.current++; proofSeqRef.current++; payoutKeyRef.current = null;
        setMsg(serverText(d.error, lang === 'en' ? 'Your affiliate session has ended. Sign in again.' : 'Sesi afiliator berakhir. Masuk lagi.')); setToken(''); setData(null); setSimResult(null); setQrUrl(''); setQrFailed(false);
        // Sesi kedaluwarsa membersihkan isian sensitif sama seperti Keluar:
        // PIN/nominal WD/nomor J/status email akun lama tidak boleh tinggal
        // di formulir atau dashboard akun berikutnya di perangkat sama.
        setMemberPassword(''); setPin(''); setJoinConfirmPin(''); clearProof();
        setAmount(''); setConfirmCredential(''); setConfirm(false); setCurrentPin(''); setNewPin(''); setNewPinConfirm(''); setHoneypot('');
        setJargonPaymentId(''); setEmailChecked(false); setEmailOk(false);
        try { const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
          if (ownerKey) sessionStorage.removeItem(affiliateTokenKey(ownerKey));
          sessionStorage.removeItem('affiliate_token_owner'); sessionStorage.removeItem('affiliate_token_email');
          sessionStorage.removeItem('affiliate_token'); } catch {} }
    } catch { if (tokenRef.current !== t || loadSeqRef.current !== seq) return; if (!silent) setMsg(lang === 'en' ? 'Connection failed. Check your internet, then reload this page.' : 'Koneksi gagal. Periksa internetmu, lalu muat ulang halaman ini.'); }
  };
  useEffect(() => { load(); }, []);
  // Email member yang masih login langsung divalidasi, formulir tampil
  // tanpa pengalihan; password+PIN tetap wajib diisi saat gabung/masuk.
  // Efek jalan lagi sesudah sesi kedaluwarsa/Keluar (token+data kosong).
  useEffect(() => {
    if (data || token) return;
    const identity = getCurrentAuthIdentity();
    if (!identity.email) return;
    const seq = ++validateSeqRef.current;
    setEmail(identity.email);
    (async () => {
      try {
        const d = await apiJson('/api/affiliate/validate-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: identity.email }) });
        if (validateSeqRef.current !== seq) return;
        if (typeof d.registered !== 'boolean') return;
        setEmailChecked(true); setEmailOk(d.registered === true);
        if (d.registered === true) setMsg(lang === 'en' ? 'Your Portal Uang email is registered. Complete the affiliate form below — no automatic redirect.' : 'Email Portal Uangmu terdaftar. Lengkapi formulir afiliator di bawah ini, tanpa pengalihan otomatis.');
      } catch { /* tombol Periksa tetap tersedia manual */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, token]);
  // Realtime: saldo komisi, status pencairan/transfer, dan referral diperbarui
  // otomatis tiap 15 detik selama tab terlihat, dan langsung saat tab fokus
  // lagi. Polling senyap: tidak menimpa pesan yang sedang dibaca pengguna.
  useEffect(() => {
    if (!token) return;
    const tick = () => { if (document.visibilityState === 'visible') load(token, true); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, [token]);

  const validateEmail = async () => {
    if (busy) return;
    if (!isValidEmail(email)) { setMsg(lang === 'en' ? 'The email format is not right yet. Example: name@gmail.com' : 'Format email belum benar. Contoh: nama@gmail.com'); return; }
    const busySeq = beginBusy('validate'); setMsg(''); if (!busySeq) return;
    const seq = ++validateSeqRef.current;
    const checkedEmail = cleanEmail(email);
    try {
    const d = await apiJson('/api/affiliate/validate-email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: checkedEmail }) });
    if (validateSeqRef.current !== seq) return;
    if (typeof d.registered !== 'boolean') { setMsg(serverText(d.error, lang === 'en' ? 'Email checking is temporarily unavailable. Wait a moment, then check again.' : 'Pemeriksaan email sedang terganggu. Tunggu sebentar lalu periksa lagi.')); return; }
    setEmailChecked(true); setEmailOk(d.registered === true);
    setMsg(serverText(d.message, serverText(d.error, lang === 'en' ? 'Failed to check the email.' : 'Gagal memeriksa email.')));
    // Tidak ada pengalihan otomatis: formulir gabung tetap di halaman ini,
    // tautan daftar JargonPayment hanya klik manual di tab baru.
    } catch { if (validateSeqRef.current === seq) setMsg(lang === 'en' ? 'Connection failed while checking the email. Try again in a moment.' : 'Koneksi gagal saat memeriksa email. Coba lagi sebentar lagi.'); }
    finally { endBusy(busySeq); }
  };

  const login = async () => {
    if (busy) return;
    if (!memberPassword) { setMsg(lang === 'en' ? 'Enter your Portal Uang member account password, the same as your member login. Both the password and the affiliate PIN are required.' : 'Isi password akun member Portal Uang yang sama dengan login member. Password dan PIN afiliator keduanya wajib.'); return; }
    if (pin.length !== 6) { setMsg(lang === 'en' ? 'The affiliate PIN must be 6 digits. New affiliates, and legacy affiliates without a PIN, create their PIN here after the member password is proven.' : 'PIN afiliator harus 6 digit angka. Afiliator baru/legacy tanpa PIN: buat PIN di sini sesudah password member terbukti.'); return; }
    if (joinConfirmPin !== pin) { setMsg(lang === 'en' ? 'The affiliate PIN confirmation does not match the PIN. Repeat exactly the same PIN.' : 'Konfirmasi PIN afiliator tidak sama dengan PIN. Ulangi PIN yang sama persis.'); return; }
    if (jargonPaymentId && (!/^J\d{1,20}$/.test(jargonPaymentId))) { setMsg(lang === 'en' ? 'The JargonPayment account number must start with J followed by digits, e.g. J123.' : 'Nomor akun JargonPayment harus awalan J diikuti angka, contoh J123.'); return; }
    const busySeq = beginBusy('login'); setMsg(''); if (!busySeq) return;
    // Snapshot email terkirim: sesi tidak boleh tercatat atas email lain
    // bila isian berubah selagi login lambat berjalan.
    const submittedEmail = cleanEmail(email);
    try {
      const d = await apiJson('/api/affiliate/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: submittedEmail, password: memberPassword, pin, confirmPin: joinConfirmPin, jargonPaymentId, proofImage, deviceId: deviceId(), website: honeypot }) });
      const sessionToken = typeof d.token === 'string' ? d.token.trim() : '';
      if (d.success !== true || !sessionToken) { setMsg(serverText(d.error, lang === 'en' ? 'Sign-in failed. Try again in a moment.' : 'Gagal masuk. Coba lagi sebentar lagi.')); return; }
      const emailKey = canonicalEmailKey(submittedEmail);
      try { if (emailKey) sessionStorage.setItem(affiliateTokenKey(emailKey), d.token);
        sessionStorage.setItem('affiliate_token_owner', emailKey);
        sessionStorage.setItem('affiliate_token_email', submittedEmail);
        sessionStorage.removeItem('affiliate_token'); } catch {}
      proofSeqRef.current++; validateSeqRef.current++;
      setMemberPassword(''); setPin(''); setJoinConfirmPin(''); clearProof();
      tokenRef.current = sessionToken;
      setToken(sessionToken); await load(sessionToken);
    } catch { setMsg(lang === 'en' ? 'Connection failed while signing in. Try again in a moment.' : 'Koneksi gagal saat masuk. Coba lagi sebentar lagi.'); }
    finally { endBusy(busySeq); }
  };

  const payout = async () => {
    if (busy) return;
    if (data?.codeLocked !== true) { setMsg(lang === 'en' ? 'Your PUxxxx affiliate ID has not been created yet. Sign out and sign in again so the system creates it.' : 'ID afiliator PUxxxx belum dibuat sistem. Keluar lalu masuk lagi untuk dibuatkan.'); return; }
    // Tujuan WD hanya string J terverifikasi; payload rusak non-string
    // tidak boleh terkirim sebagai objek ke server.
    const destination = canonicalJId(data?.jargonPaymentId);
    if (data?.payoutLocked !== true || !destination) { setMsg(lang === 'en' ? 'Withdrawal cannot be requested yet: your JargonPayment number is not verified/locked. Wait for manual admin approval of your original registration proof.' : 'WD belum bisa diajukan: nomor JargonPayment belum terverifikasi/terkunci. Tunggu approval manual admin atas bukti sejak awal daftar.'); return; }
    // Nominal pecahan/bertitik tidak boleh dibulatkan diam-diam (klien
    // floor vs server round bisa beda dari yang dicentang pengguna).
    const amountText = ungroupAmount(amount);
    if (!/^\d+$/.test(amountText)) { setMsg(lang === 'en' ? 'Payout amount must be a whole number of rupiah, without dots or commas. Example: 50000.' : 'Nominal pencairan harus angka bulat rupiah, tanpa titik atau koma. Contoh: 50000.'); return; }
    if (amountText.length > 15) { setMsg(lang === 'en' ? 'The payout amount is too large. Check the number of digits again.' : 'Nominal pencairan terlalu besar. Periksa lagi jumlah digitnya.'); return; }
    const nominal = Number(amountText);
    // Minimum sama persis dengan yang ditampilkan (dibulatkan ke bawah):
    // minPayout pecahan dari server tidak boleh menolak nominal yang
    // tampil memenuhi minimum.
    const minimum = Number.isFinite(serverNumber(data?.minPayout)) && serverNumber(data?.minPayout) > 0 ? Math.floor(serverNumber(data?.minPayout)) : 20000;
    if (!Number.isFinite(nominal) || nominal < minimum) { setMsg(lang === 'en' ? `Minimum payout amount is ${rp(minimum, lang)}.` : `Nominal pencairan minimal ${rp(minimum, lang)}.`); return; }
    const tersedia = serverNumber(data?.balance?.available);
    if (!Number.isFinite(tersedia)) { setMsg(lang === 'en' ? 'Your available commission balance has not loaded correctly yet. Wait a moment, then try again.' : 'Saldo komisi tersedia belum termuat dengan benar. Tunggu sebentar lalu coba lagi.'); return; }
    if (nominal > tersedia) { setMsg(lang === 'en' ? `The amount exceeds your available commission balance of ${rp(tersedia, lang)}. Commission still on hold cannot be withdrawn yet.` : `Nominal melebihi saldo komisi tersedia ${rp(tersedia, lang)}. Komisi masa tahan belum bisa dicairkan.`); return; }
    if (confirmCredential.length !== 6) { setMsg(lang === 'en' ? 'The affiliate PIN confirmation must be 6 digits.' : 'Konfirmasi PIN afiliator harus 6 digit angka.'); return; }
    if (!confirm) { setMsg(lang === 'en' ? 'Tick the statement confirming the payout destination and amount are correct.' : 'Centang pernyataan bahwa tujuan pencairan dan nominal sudah benar.'); return; }
    const busySeq = beginBusy('payout'); setMsg(''); if (!busySeq) return;
    // Kunci idempotensi per nominal: klik/retry dobel tidak membuat pencairan kedua.
    if (!payoutKeyRef.current || payoutKeyRef.current.amount !== nominal)
      payoutKeyRef.current = { key: (() => { try { return crypto.randomUUID(); } catch { return String(Date.now()) + Math.random(); } })(), amount: nominal };
    try {
      const d = await apiJson('/api/affiliate/payout', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': payoutKeyRef.current.key },
        body: JSON.stringify({ payoutId: destination, amount: nominal, pin: confirmCredential, confirm, website: honeypot }) });
      if (tokenRef.current !== token) return;
      setMsg(d.success === true ? (lang === 'en' ? `Payout to ${canonicalJId(d.payout?.payoutId) || destination} requested, waiting for admin approval. Once approved, admin manually transfers the commission as JargonPayment balance. That balance can be withdrawn to an e-wallet or used to pay bills such as electricity and mobile credit (PPOB).` : `Pencairan ${canonicalJId(d.payout?.payoutId) || destination} diajukan, menunggu persetujuan admin. Setelah disetujui, admin akan mentransfer komisi secara manual sebagai saldo JargonPayment. Saldo itu bisa ditarik ke dompet digital atau dipakai membayar tagihan seperti listrik dan pulsa (PPOB).`) : serverText(d.error, lang === 'en' ? 'The payout request failed.' : 'Pencairan gagal diajukan.'));
      if (d.success === true) { setConfirmCredential(''); setConfirm(false); setAmount(''); payoutKeyRef.current = null; await load(); }
      // Penolakan definitif server (4xx: PIN salah, saldo berubah, kunci
      // lama sudah ditolak admin) tidak membuat pencairan baru: kunci
      // idempotensi wajib diganti, kalau tidak retry nominal sama macet
      // 409 selamanya. Gangguan 429/5xx/jaringan TIDAK mengganti kunci,
      // karena pengajuan mungkin sudah tercatat dan retry harus idempoten.
      else if ([400, 401, 403, 404, 409, 422].includes(d._httpStatus)) payoutKeyRef.current = null;
    } catch { if (tokenRef.current === token) setMsg(lang === 'en' ? 'Connection failed while requesting the payout. Check your payout list before trying again so it is not duplicated.' : 'Koneksi gagal saat mengajukan pencairan. Periksa daftar pencairan sebelum mencoba lagi agar tidak dobel.'); }
    finally { endBusy(busySeq); }
  };

  const affiliateCode = canonicalPuCode(data?.code);
  const payoutDestination = canonicalJId(data?.jargonPaymentId);
  // Centang pernyataan WD menyebut tujuan terkunci: bila polling/admin
  // mengubah tujuan J, centang lama basi untuk tujuan baru. Lepas centang.
  const prevDestinationRef = useRef('');
  useEffect(() => { if (prevDestinationRef.current && prevDestinationRef.current !== payoutDestination) setConfirm(false);
    prevDestinationRef.current = payoutDestination; }, [payoutDestination]);
  const link = affiliateCode ? `https://portaluang.id/register?ref=${encodeURIComponent(affiliateCode)}` : '';
  useEffect(() => {
    // QR akun/kode sebelumnya tidak boleh tampil/terunduh selagi QR baru dibuat.
    setQrUrl('');
    if (!link) return;
    let cancelled = false;
    QRCode.toDataURL(link, { width: 512, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0F172A', light: '#FFFFFF' } })
      .then((url) => { if (!cancelled) setQrUrl(url); })
      .catch(() => { if (!cancelled) setQrUrl(''); });
    return () => { cancelled = true; };
  }, [link]);
  const downloadQr = () => {
    if (!qrUrl) return;
    // append/click bisa melempar di webview tertentu: anchor jangan
    // tertinggal di DOM dan jangan klaim "berhasil diunduh" bila gagal.
    const a = document.createElement('a');
    a.href = qrUrl; a.download = `qr-referral-${affiliateCode.replace(/[^A-Za-z0-9_-]/g, '') || 'afiliator'}.png`;
    try { document.body.appendChild(a); a.click();
      setMsg(lang === 'en' ? 'Referral QR downloaded.' : 'QR ajakan berhasil diunduh.');
    } catch { setMsg(lang === 'en' ? 'QR download failed. Copy the referral link instead.' : 'Unduh QR gagal. Salin tautan ajakan saja.'); }
    finally { try { a.remove(); } catch { /* sudah lepas */ } }
  };
  const promo = affiliateCode ? `Kelola uang dengan lebih tenang bersama Portal Uang. Catat transaksi, jaga anggaran agar tidak terlampaui, dan pantau target tabungan dalam satu aplikasi. Daftar melalui tautan saya: ${link}` : '';
  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(t); setMsg('Tersalin.'); }
    catch {
      const ta = document.createElement('textarea');
      // iOS Safari: textarea harus readOnly + setSelectionRange dan font
      // >=16px, kalau tidak select() gagal/zoom dan salin manual macet.
      ta.value = t; ta.readOnly = true;
      ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0'; ta.style.fontSize = '16px';
      let ok = false;
      try { document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, t.length); ok = document.execCommand('copy'); }
      catch { ok = false; }
      finally { try { ta.remove(); } catch { /* sudah lepas */ } }
      if (tokenRef.current === sessionToken) setMsg(ok ? (lang === 'en' ? 'Copied.' : 'Tersalin.') : (lang === 'en' ? 'Automatic copy failed. Copy the text above manually.' : 'Gagal menyalin otomatis. Salin manual teks di atas.'));
    }
  };

  const changePin = async () => {
    if (busy) return;
    if (currentPin.length !== 6 || newPin.length !== 6) { setMsg(lang === 'en' ? 'The current PIN and new PIN must each be 6 digits.' : 'PIN saat ini dan PIN baru harus 6 digit angka.'); return; }
    if (currentPin === newPin) { setMsg(lang === 'en' ? 'The new PIN must differ from the current PIN.' : 'PIN baru harus berbeda dari PIN saat ini.'); return; }
    // Tanpa konfirmasi, satu typo PIN baru mengunci afiliator dari
    // dashboard + WD berikutnya. Wajib sama persis sebelum dikirim.
    if (newPinConfirm !== newPin) { setMsg(lang === 'en' ? 'The new PIN confirmation does not match the new PIN. Repeat exactly the same new PIN.' : 'Konfirmasi PIN baru tidak sama dengan PIN baru. Ulangi PIN baru yang sama persis.'); return; }
    const busySeq = beginBusy('pin'); setMsg(''); if (!busySeq) return;
    try {
      const d = await apiJson('/api/affiliate/pin', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPin, newPin }) });
      if (tokenRef.current !== token) return;
      setMsg(d.success === true ? (lang === 'en' ? 'Affiliate PIN changed. Use the new PIN when signing in (together with your member password) and confirming your next payout.' : 'PIN afiliator berhasil diganti. Gunakan PIN baru saat masuk (bersama password member) dan konfirmasi pencairan berikutnya.') : serverText(d.error, lang === 'en' ? 'Failed to change the PIN.' : 'Gagal mengganti PIN.'));
      if (d.success === true) { setCurrentPin(''); setNewPin(''); setNewPinConfirm(''); }
    } catch { if (tokenRef.current === token) setMsg(lang === 'en' ? 'Connection failed while changing the PIN. Try again in a moment.' : 'Koneksi gagal saat mengganti PIN. Coba lagi sebentar lagi.'); }
    finally { endBusy(busySeq); }
  };

  const simulate = async () => {
    if (busy) return;
    if (data?.codeLocked !== true) { setMsg(lang === 'en' ? 'Your PUxxxx affiliate ID has not been created yet. Sign out and sign in again so the system creates it.' : 'ID afiliator PUxxxx belum dibuat sistem. Keluar lalu masuk lagi untuk dibuatkan.'); return; }
    const simDownlineText = cleanCountInput(simDownline, 7);
    const simPeriodsText = cleanCountInput(simPeriods, 4);
    const simPayoutText = ungroupAmount(simPayout);
    const simPeople = Number(simDownlineText); const simTimes = Number(simPeriodsText); const simAmount = Number(simPayoutText);
    if (!/^\d+$/.test(simDownlineText) || !Number.isInteger(simPeople) || simPeople < 0 || simPeople > 100000) { setMsg(lang === 'en' ? 'The number of people you invite must be a whole number from 0 to 100,000.' : 'Jumlah orang yang kamu ajak harus angka bulat 0 sampai 100.000.'); return; }
    if (!/^\d+$/.test(simPeriodsText) || !Number.isInteger(simTimes) || simTimes < 1 || simTimes > 120) { setMsg(lang === 'en' ? 'How many times they pay must be a whole number from 1 to 120.' : 'Berapa kali mereka membayar harus angka bulat 1 sampai 120.'); return; }
    if (!/^\d+$/.test(simPayoutText) || simPayoutText.length > 15 || !Number.isFinite(simAmount)) { setMsg(lang === 'en' ? 'The simulated payout amount must be a whole number of rupiah. Example: 50000 or 50,000.' : 'Nominal pencairan simulasi harus angka bulat rupiah. Contoh: 50000 atau 50.000.'); return; }
    const busySeq = beginBusy('simulate'); setMsg(''); if (!busySeq) return;
    try {
      const d = await apiJson('/api/affiliate/simulate', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ lang, downlineLevel1: simPeople, planId: simPlan,
          periods: simTimes, payoutAmount: simAmount, payoutId: payoutDestination }) });
      if (tokenRef.current !== token) return;
      if (d.success !== true) { setSimResult(null); setMsg(serverText(d.error, lang === 'en' ? 'The simulation failed to run.' : 'Simulasi gagal dijalankan.')); return; }
      setSimResult(d);
    } catch { if (tokenRef.current === token) setMsg(lang === 'en' ? 'Connection failed while running the simulation. No payout was requested.' : 'Koneksi gagal saat menjalankan simulasi. Tidak ada pencairan yang diajukan.'); }
    finally { endBusy(busySeq); }
  };

  // Keluar (v14/v15): token 12 jam tidak menjebak di akun lama; semua
  // state sensitif + nomor J/status email lama dibersihkan.
  const logout = () => {
    tokenRef.current = ''; validateSeqRef.current++; proofSeqRef.current++; loadSeqRef.current++; busySeqRef.current++; busyRef.current = false; setBusy('');
    try { const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
      if (ownerKey) sessionStorage.removeItem(affiliateTokenKey(ownerKey));
      sessionStorage.removeItem('affiliate_token_owner'); sessionStorage.removeItem('affiliate_token_email');
      sessionStorage.removeItem('affiliate_token'); } catch {}
    setToken(''); setData(null); setSimResult(null); setQrUrl('');
    setJargonPaymentId(''); setEmailChecked(false); setEmailOk(false);
    setMemberPassword(''); setPin(''); setJoinConfirmPin(''); clearProof();
    setAmount(''); setConfirmCredential(''); setConfirm(false);
    setCurrentPin(''); setNewPin(''); setNewPinConfirm(''); setHoneypot(''); payoutKeyRef.current = null;
    setMsg(lang === 'en' ? 'You have signed out of the affiliate dashboard.' : 'Kamu sudah keluar dari dashboard afiliator.');
  };

  const balance = data?.balance && typeof data.balance === 'object' && !Array.isArray(data.balance) ? data.balance : {};
  // Hasil simulasi dihitung dari saldo tersedia saat dijalankan: polling
  // realtime yang mengubah saldo (komisi cair/WD disetujui) membuat
  // "saldo + simulasi" basi dan bisa menjanjikan pencairan yang sudah
  // tidak cukup. Buang hasil lama, afiliator jalankan simulasi ulang.
  const availableNow = serverNumber(balance.available);
  useEffect(() => {
    if (simBalanceRef.current !== null && Number.isFinite(availableNow) && simBalanceRef.current !== availableNow) setSimResult(null);
    if (Number.isFinite(availableNow)) simBalanceRef.current = availableNow;
  }, [availableNow]);
  const awaitingTransfer = Number.isFinite(serverNumber(balance.awaitingTransfer)) && serverNumber(balance.awaitingTransfer) > 0 ? serverNumber(balance.awaitingTransfer) : 0;
  const deficit = Number.isFinite(serverNumber(balance.deficit)) && serverNumber(balance.deficit) > 0 ? serverNumber(balance.deficit) : 0;
  // Nilai server rusak (0/negatif/pecahan) tidak boleh tampil sebagai
  // "ditahan -5 hari" / "minimum Rp0" yang bertabrakan guard WD.
  const holdDays = Number.isFinite(serverNumber(data?.holdDays)) && serverNumber(data?.holdDays) >= 0 ? Math.floor(serverNumber(data?.holdDays)) : 14;
  const minPayout = Number.isFinite(serverNumber(data?.minPayout)) && serverNumber(data?.minPayout) > 0 ? Math.floor(serverNumber(data?.minPayout)) : 20000;
  // minPayout hasil simulasi rusak (null/boolean) tampil Rp0/Rp1 di pesan
  // lolos/di bawah minimum; jatuh ke minimum server yang sudah terguard.
  const simMinPayout = Number.isFinite(serverNumber(simResult?.minPayout)) && serverNumber(simResult?.minPayout) > 0 ? Math.floor(serverNumber(simResult?.minPayout)) : minPayout;
  // Status verifikasi wajib terlihat: afiliator pending/ditolak sebelumnya
  // hanya tahu saat WD/simulasi gagal, padahal approval manual admin
  // adalah gerbang komisi + WD. Payload tanpa status tidak memicu banner.
  const verificationStatus = normStatus(data?.verificationStatus);
  const affiliateStatus = normStatus(data?.status);
  const isRejected = verificationStatus === 'rejected' || affiliateStatus === 'rejected';
  const isPendingApproval = !isRejected && (verificationStatus === 'pending' || affiliateStatus === 'pending');
  const isSuspended = affiliateStatus === 'suspended';
  const allReferrals = (Array.isArray(data?.referrals) ? data.referrals : []).filter((r: any) => r && typeof r === 'object' && !Array.isArray(r));
  const allCommissions = (Array.isArray(data?.commissions) ? data.commissions : []).filter((c: any) => c && typeof c === 'object' && !Array.isArray(c));
  const allPayouts = (Array.isArray(data?.payouts) ? data.payouts : []).filter((p: any) => p && typeof p === 'object' && !Array.isArray(p));
  const referrals = [...allReferrals].reverse().slice(0, 20);
  const commissions = allCommissions.slice(0, 50);
  const payouts = allPayouts.slice(0, 50);
  const totalOf = (v: any, fallback: number) => Number.isFinite(serverNumber(v)) && serverNumber(v) >= fallback ? Math.floor(serverNumber(v)) : fallback;
  const referralsTotal = totalOf(data?.referralsTotal, allReferrals.length);
  const commissionsTotal = totalOf(data?.commissionsTotal, allCommissions.length);
  const payoutsTotal = totalOf(data?.payoutsTotal, allPayouts.length);
  return (
    <LandingLayout>
    <main data-user-theme={themeMode} data-theme-dark={isDark ? 'true' : 'false'} className="pu-affiliate-shell landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 w-full">
      <div className="pu-affiliate-shell__inner max-w-3xl mx-auto space-y-4">
        <header className="pu-affiliate-shell__header relative z-10 rounded-2xl bg-white/95 p-4 shadow-sm backdrop-blur-md sm:sticky sm:top-3 sm:z-40 sm:p-5">
          <nav aria-label={lang === 'en' ? 'Affiliate navigation' : 'Navigasi afiliasi'} className="flex flex-wrap gap-2 mb-3 text-sm font-semibold">
            <a href="/" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">{lang === 'en' ? '← Back to Home' : '← Kembali ke Beranda'}</a>
            <a href="/app/dashboard" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">{lang === 'en' ? 'Go to Dashboard' : 'Ke Dashboard'}</a>
            <a href="/program-afiliasi" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">{lang === 'en' ? 'Affiliate Program Article' : 'Artikel Program Afiliasi'}</a>
            {data && <button type="button" disabled={Boolean(busy)} onClick={logout} className="inline-flex min-h-[44px] items-center rounded-xl border border-[#2563EB] bg-white px-3 py-2 font-semibold text-[#1D4ED8] hover:bg-blue-50 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">{lang === 'en' ? 'Sign out' : 'Keluar'}</button>}
          </nav>
          <h1 className="text-2xl font-bold min-w-0">{t('affiliate.title')}</h1>
          <p className="text-sm text-slate-600 mt-1">{lang === 'en' ? '30% commission from people you invite directly, paid again every time they renew. Commission balance is separate from your wallet balance.' : 'Komisi 30% dari orang yang langsung kamu ajak, masuk lagi setiap mereka memperpanjang. Saldo komisi terpisah dari saldo dompetmu.'}</p>
          <div className="mt-3 rounded-2xl border-2 border-[#2563EB] bg-blue-50 p-4 text-sm text-slate-800" role="note">
            <p className="font-bold text-[#1D4ED8]">{lang === 'en' ? 'Important: two different balances' : 'Penting: ada dua saldo yang berbeda'}</p>
            <ul className="mt-1.5 space-y-1.5 list-disc pl-5">
              <li>{lang === 'en' ? <><strong>Affiliate balance is real money.</strong> It comes from commissions and can be withdrawn (minimum Rp20,000, after the 14-day hold and admin approval) to your verified JargonPayment account.</> : <><strong>Saldo afiliator adalah uang sungguhan.</strong> Saldo ini dari komisi dan bisa dicairkan (minimal Rp20.000, sesudah masa tahan 14 hari dan disetujui admin) ke akun JargonPayment terverifikasimu.</>}</li>
              <li>{lang === 'en' ? <><strong>Balances in the portaluang.id dashboard are records only.</strong> Wallets, budgets, savings and net worth there are your own financial notes — that money is not held by Portal Uang and cannot be withdrawn from Portal Uang.</> : <><strong>Saldo di dashboard portaluang.id hanya catatan keuanganmu sendiri.</strong> Dompet, anggaran, tabungan, dan kekayaan bersih di sana adalah pencatatan saja — uangnya tidak disimpan Portal Uang dan tidak bisa dicairkan dari Portal Uang.</>}</li>
            </ul>
          </div>
        </header>
        {msg && <div key={msgSeq} ref={msgRef} role="status" aria-live="polite" className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm">{msg}</div>}
        <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="font-semibold">{lang === 'en' ? 'Affiliate commission scheme' : 'Skema komisi afiliasi'}</h2>
          <ul className="text-sm text-slate-600 space-y-1.5 list-disc pl-5">
            <li>{lang === 'en' ? <>Commission is <strong>30%, one level only</strong>: only from people you invite <strong>directly</strong>, on their first payment and every verified renewal. People they invite earn you no commission.</> : <>Komisi <strong>30% satu tingkat saja</strong>: hanya dari orang yang <strong>langsung</strong> kamu ajak, pada pembayaran pertama dan setiap perpanjangan yang terverifikasi. Orang yang mereka ajak tidak memberi komisi kepadamu.</>}</li>
            <li>{lang === 'en' ? <>Free trials earn no commission. Commission is held for <strong>{holdDays} days</strong> in case of refunds.</> : <>Uji coba gratis tidak menghasilkan komisi. Komisi ditahan <strong>{holdDays} hari</strong> untuk mengantisipasi pengembalian dana.</>}</li>
            <li>{lang === 'en' ? <>Minimum payout <strong>{rp(minPayout, lang)}</strong>. Example: the 1-year plan at {rp(annualPrice, lang)} earns {rp(annualPrice * 0.3, lang)} commission on every renewal.</> : <>Minimal pencairan <strong>{rp(minPayout, lang)}</strong>. Contoh: paket 1 Tahun {rp(annualPrice, lang)} memberi komisi {rp(annualPrice * 0.3, lang)} tiap perpanjangan.</>}</li>
          </ul>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
            {lang === 'en' ? <>Admin sends commission manually as <strong>JargonPayment balance</strong> to your locked JargonPayment withdrawal account number (letter J followed by digits, e.g. J123). Your referral code is separate, in PUxxxx format from the system. That balance can be withdrawn to an e-wallet or used to pay bills such as electricity and mobile credit (PPOB).</> : <>Komisi dikirim admin secara manual sebagai <strong>saldo JargonPayment</strong> ke nomor akun JargonPayment tujuan WD terkunci milikmu (awalan J diikuti angka, contoh J123). Kode ajakanmu terpisah, format PUxxxx dari sistem. Saldo itu bisa ditarik ke dompet digital atau dipakai membayar tagihan seperti listrik dan pulsa (PPOB).</>}
          </div>
        </section>
        {!data ? (
          <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="font-semibold">{lang === 'en' ? 'Join / sign in to the affiliate program with the same member account' : 'Gabung / masuk afiliasi dengan akun member yang sama'}</h2>
            <p className="text-sm text-slate-600">{lang === 'en' ? 'Use your registered Portal Uang email, your member account password (the same as your member login), AND a 6-digit affiliate PIN. Both are required, even if you are still signed in as a member. New affiliates create their PIN when joining; legacy affiliates without a PIN create one after the password is proven, then that PIN is required at every sign-in. The affiliate session is separate and lasts 12 hours.' : 'Pakai email yang sudah terdaftar di Portal Uang, password akun member yang sama dengan login member, DAN PIN afiliator 6 digit. Keduanya wajib, termasuk bila kamu masih login sebagai member. Afiliator baru membuat PIN saat gabung; afiliator lama tanpa PIN membuat PIN sesudah password terbukti, lalu PIN itu wajib tiap masuk. Sesi afiliator terpisah dan berlaku 12 jam.'}</p>
            <ol className="text-sm text-slate-600 space-y-1 list-decimal pl-5">
              <li>{lang === 'en' ? 'Check your Portal Uang email in the form below (auto-validated and prefilled if you are still signed in as a member).' : 'Periksa email Portal Uangmu pada formulir di bawah ini (tervalidasi otomatis dan sudah terisi bila kamu masih login member).'}</li>
              <li>{lang === 'en' ? 'If you do not have one yet, register for JargonPayment yourself to get a withdrawal account number (letter J followed by digits, e.g. J123). This page never redirects you automatically.' : 'Kalau belum punya, daftar JargonPayment sendiri untuk mendapat nomor akun WD (awalan J diikuti angka, contoh J123). Halaman ini tidak mengalihkanmu otomatis.'}</li>
              <li>{lang === 'en' ? 'Enter that withdrawal number, your Portal Uang member account password, a 6-digit affiliate PIN, and upload a profile screenshot proof (J number + same email). Your PUxxxx referral ID is created by the system and only appears in the affiliate dashboard; the J number is locked after admin approves the proof.' : 'Isi nomor WD itu, password akun member Portal Uangmu, PIN afiliator 6 digit, dan upload bukti screenshot profil (nomor J + email sama). ID ajakan PUxxxx dibuat sistem dan hanya tampil di dashboard afiliator; nomor J terkunci sesudah admin menyetujui bukti.'}</li>
            </ol>
            <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Portal Uang member email' : 'Email member Portal Uang'} autoComplete="email" autoCapitalize="none" spellCheck={false} enterKeyHint="go" maxLength={512} className="w-full border rounded-xl p-3 min-h-[48px]" type="email" placeholder={lang === 'en' ? 'Portal Uang member email' : 'Email member Portal Uang'} value={email} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) validateEmail(); }} onChange={(e) => { validateSeqRef.current++; proofSeqRef.current++; setEmail(e.target.value); setEmailChecked(false); setEmailOk(false); clearProof(); setMemberPassword(''); setPin(''); setJoinConfirmPin(''); setJargonPaymentId(''); }} />
            <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={validateEmail}>{busy === 'validate' ? (lang === 'en' ? 'Checking…' : 'Memeriksa…') : (lang === 'en' ? 'Check my email' : 'Periksa email saya')}</button>
            {emailChecked && !emailOk && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
                {lang === 'en' ? 'This email is not registered with Portal Uang yet, so you cannot join as an affiliate yet.' : 'Email ini belum terdaftar di Portal Uang, jadi kamu belum bisa bergabung sebagai afiliator.'}
                <a className="mt-1 inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2" href="https://portaluang.id/register">{lang === 'en' ? 'Register for Portal Uang here' : 'Daftar Portal Uang di sini'}</a>
              </div>
            )}
            {emailOk && (
              <>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900 space-y-3">
                  <p>{lang === 'en' ? <>Your email is registered. Enter your JargonPayment withdrawal number, your Portal Uang member account password, your 6-digit affiliate PIN, and screenshot proof below. No J number yet? <a className="inline-flex min-h-[44px] items-center font-semibold text-[#1D4ED8] underline underline-offset-2" href="https://jargonpayment.com/register" target="_blank" rel="noopener noreferrer" aria-label="Register for JargonPayment (opens a new tab)">Register for JargonPayment</a> in a new tab, then return to this page.</> : <>Emailmu terdaftar. Isi nomor WD JargonPayment, password akun member Portal Uang, PIN afiliator 6 digit, dan bukti screenshot di bawah ini. Belum punya nomor J? <a className="inline-flex min-h-[44px] items-center font-semibold text-[#1D4ED8] underline underline-offset-2" href="https://jargonpayment.com/register" target="_blank" rel="noopener noreferrer" aria-label="Daftar JargonPayment (buka tab baru)">Daftar JargonPayment</a> di tab baru, lalu kembali ke halaman ini.</>}</p>
                  <p className="text-xs text-emerald-700">{lang === 'en' ? 'Your PUxxxx affiliate ID is created by the system and only appears in the affiliate dashboard. The J number is only the withdrawal destination, locked after admin approves your original registration proof.' : 'ID afiliator PUxxxx dibuat sistem dan hanya tampil di dashboard afiliator. Nomor J hanya tujuan WD, terkunci sesudah admin menyetujui bukti sejak awal daftar.'}</p>
                </div>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'JargonPayment withdrawal account number (locked after admin approval)' : 'Nomor akun JargonPayment tujuan WD (terkunci sesudah admin approve)'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'JargonPayment withdrawal number starting with J' : 'Nomor WD JargonPayment awalan J'} autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="go" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase" placeholder={lang === 'en' ? 'Example J123' : 'Contoh J123'} maxLength={40} value={jargonPaymentId} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) login(); if ((e.key === 'Backspace' || e.key === 'Delete') && jargonPaymentId === 'J') { e.preventDefault(); setJargonPaymentId(''); proofSeqRef.current++; clearProof(); } }} onChange={(e) => { setJargonPaymentId(cleanJInput(e.target.value)); proofSeqRef.current++; clearProof(); }} />
                </label>
                <p className="text-xs text-slate-500">{lang === 'en' ? 'The J number can still be corrected before admin approves the proof, with a new screenshot proof. After approval, the J number is locked and withdrawals go only to that number. Verified affiliates may leave this field empty when signing in again.' : 'Nomor J masih bisa dikoreksi sebelum bukti disetujui admin, wajib dengan bukti screenshot baru. Sesudah disetujui, nomor J terkunci dan WD hanya ke nomor itu. Afiliator yang sudah terverifikasi boleh mengosongkan kolom ini saat masuk lagi.'}</p>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'Portal Uang member account password' : 'Password akun member Portal Uang'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Portal Uang member account password' : 'Password akun member Portal Uang'} enterKeyHint="go" onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) login(); }} className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="password" autoComplete="current-password" placeholder={lang === 'en' ? 'Same password as your member login' : 'Password yang sama dengan login member'} value={memberPassword} onChange={(e) => setMemberPassword(e.target.value)} />
                </label>
                <p className="text-xs text-slate-500">{lang === 'en' ? 'This password is exactly your Portal Uang member login password and is required even if you are still signed in as a member. Not registered yet? Register as a Portal Uang member first, then join the affiliate program.' : 'Password ini sama persis dengan password login member Portal Uangmu dan wajib diisi walau kamu masih login member. Belum terdaftar? Daftar member Portal Uang dulu, baru gabung afiliasi.'}</p>
                <label className="block text-sm font-semibold">{lang === 'en' ? '6-digit affiliate PIN' : 'PIN afiliator 6 digit'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? '6-digit affiliate PIN' : 'PIN afiliator 6 digit'} className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} autoComplete="off" enterKeyHint="go" placeholder={lang === 'en' ? '6-digit affiliate PIN' : 'PIN afiliator 6 digit'} value={pin} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) login(); }} onChange={(e) => setPin(pinDigits(e.target.value))} />
                </label>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'Confirm affiliate PIN' : 'Konfirmasi PIN afiliator'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Confirm new affiliate PIN' : 'Konfirmasi PIN afiliator baru'} className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} autoComplete="off" enterKeyHint="go" placeholder={lang === 'en' ? 'Repeat the same affiliate PIN' : 'Ulangi PIN afiliator yang sama'} value={joinConfirmPin} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) login(); }} onChange={(e) => setJoinConfirmPin(pinDigits(e.target.value))} />
                </label>
                <p className="text-xs text-slate-500">{lang === 'en' ? 'The PIN is required together with the member password. New affiliates create their PIN here; legacy affiliates without a PIN create one after the password is proven, then that PIN is required at every sign-in and payout confirmation.' : 'PIN wajib bersama password member. Afiliator baru membuat PIN di sini; afiliator lama tanpa PIN membuat PIN sesudah password terbukti, lalu PIN itu wajib tiap masuk dan konfirmasi pencairan.'}</p>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'JargonPayment profile screenshot proof (J number + same email visible)' : 'Bukti screenshot profil JargonPayment (nomor J + email sama terlihat)'}
                  <input key={proofInputKey} disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Upload JargonPayment profile screenshot proof' : 'Upload bukti screenshot profil JargonPayment'} className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,image/bmp,image/gif,.png,.jpg,.jpeg,.webp,.heic,.heif,.avif,.bmp,.gif" onChange={(e) => { const seq = ++proofSeqRef.current; const f = e.target.files?.[0]; const clear = () => { setProofImage(''); setProofName(''); e.target.value = ''; }; if (!f) { clear(); return; } if (f.type && !['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/heic', 'image/heif', 'image/avif', 'image/bmp', 'image/x-ms-bmp', 'image/gif', 'application/octet-stream'].includes(f.type.toLowerCase())) { clear(); setMsg(lang === 'en' ? 'Proof must be a screenshot image (PNG, JPG, WebP, HEIC, AVIF, BMP, or GIF). Choose your JargonPayment profile screenshot.' : 'Bukti harus gambar screenshot (PNG, JPG, WebP, HEIC, AVIF, BMP, atau GIF). Pilih screenshot profil JargonPayment.'); return; } if (f.size > 12000000) { clear(); setMsg(lang === 'en' ? 'Proof is too large (over 12MB). Choose a JargonPayment profile screenshot, not an original camera photo.' : 'Bukti terlalu besar (di atas 12MB). Pilih screenshot profil JargonPayment, bukan foto asli kamera.'); return; } if (proofNeedsConvert(f.type, f.name) || f.size > 674900) { const busySeq = beginBusy('proof'); if (!busySeq) { clear(); return; } setMsg(lang === 'en' ? 'Preparing your proof automatically so it can be sent…' : 'Bukti sedang disiapkan otomatis agar bisa dikirim…'); void (async () => { try { const shrunk = await shrinkProof(f); if (proofSeqRef.current !== seq) return; if (!shrunk) { clear(); setMsg(lang === 'en' ? 'Proof could not be prepared automatically in this browser. Send a PNG/JPG screenshot, or crop it as needed (J number + email still visible), then choose it again.' : 'Bukti gagal disiapkan otomatis di browser ini. Kirim screenshot PNG/JPG, atau potong screenshot seperlunya (nomor J + email tetap terlihat), lalu pilih ulang.'); return; } setProofImage(shrunk); setProofName(f.name); setMsg(lang === 'en' ? 'Proof was prepared automatically and is ready for manual admin review. Check the preview: the J number and the same email must stay clearly visible before joining.' : 'Bukti disiapkan otomatis dan siap diperiksa admin manual. Periksa pratinjau: nomor J dan email yang sama harus tetap terlihat jelas sebelum bergabung.'); } finally { endBusy(busySeq); } })(); return; } const r = new FileReader(); r.onload = () => { if (proofSeqRef.current !== seq) return; const proofData = canonicalProofData(r.result); if (!proofDataOk(proofData)) { clear(); setMsg(lang === 'en' ? 'That file is not a genuine PNG/JPG/WebP image. Choose your actual JargonPayment profile screenshot.' : 'File itu bukan gambar PNG/JPG/WebP asli. Pilih screenshot profil JargonPayment yang sebenarnya.'); return; } setProofImage(proofData); setProofName(f.name); setMsg(lang === 'en' ? 'Proof is ready for manual admin review. Make sure the J number and the same email are clearly visible.' : 'Bukti siap diperiksa admin manual. Pastikan nomor J dan email yang sama terlihat jelas.'); }; r.onerror = () => { if (proofSeqRef.current !== seq) return; clear(); setMsg(lang === 'en' ? 'Proof could not be read. Choose your JargonPayment profile screenshot again.' : 'Bukti gagal dibaca. Pilih ulang screenshot profil JargonPayment.'); }; r.readAsDataURL(f); }} />
                </label>
                {proofImage && <div className="space-y-1"><p role="status" className="text-xs font-semibold text-emerald-700 break-all">{lang === 'en' ? <>Proof selected: {displayText(proofName, 'profile screenshot')} — ready to send for manual admin approval. Check the preview: the J number and the same email must be clearly visible before joining.</> : <>Bukti terpilih: {displayText(proofName, 'screenshot profil')} — siap dikirim untuk approval manual admin. Periksa pratinjau: nomor J dan email yang sama harus terlihat jelas sebelum bergabung.</>}</p><img src={proofImage} alt={lang === 'en' ? 'Preview of JargonPayment profile screenshot proof' : 'Pratinjau bukti screenshot profil JargonPayment'} className="max-h-64 w-auto max-w-full rounded-xl border-2 border-[#2563EB] object-contain" onError={() => { clearProof(); setMsg(lang === 'en' ? 'Proof could not be displayed (damaged file). Choose a clear JargonPayment profile screenshot again.' : 'Bukti gagal ditampilkan (file rusak). Pilih ulang screenshot profil JargonPayment yang jelas.'); }} /></div>}
                <p className="text-xs text-slate-500">{lang === 'en' ? 'Portal Uang does not access the JargonPayment database. Admin checks this proof manually; your account waits for approval, and commission & withdrawal activate after approval. Already-active affiliates may leave it empty.' : 'Portal Uang tidak mengakses database JargonPayment. Bukti ini diperiksa admin manual; akun berstatus menunggu persetujuan, komisi & pencairan aktif sesudah disetujui. Afiliator lama yang sudah aktif boleh kosongkan.'}</p>
                <input type="text" name="pu_hp_x" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
                <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={login}>{busy === 'login' ? (lang === 'en' ? 'Processing…' : 'Memproses…') : (lang === 'en' ? 'Join / sign in to affiliate page' : 'Bergabung / masuk ke halaman afiliator')}</button>
              </>
            )}
          </section>
        ) : (
          <>
            {(isPendingApproval || isRejected || isSuspended) && (
              <div role="status" className={`rounded-2xl border-2 p-4 text-sm ${isRejected || isSuspended ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
                <p className="font-bold">{isSuspended
                  ? (lang === 'en' ? 'Affiliate account suspended' : 'Akun afiliator ditangguhkan')
                  : isRejected
                  ? (lang === 'en' ? 'Verification rejected' : 'Verifikasi ditolak')
                  : (lang === 'en' ? 'Waiting for manual admin approval' : 'Menunggu approval manual admin')}</p>
                <p className="mt-1">{isSuspended
                  ? (lang === 'en' ? 'Commission and withdrawal are inactive while your account is suspended. Contact Portal Uang support for the reason and reactivation.' : 'Komisi dan pencairan nonaktif selama akunmu ditangguhkan. Hubungi bantuan Portal Uang untuk alasan dan pengaktifan kembali.')
                  : isRejected
                  ? (lang === 'en' ? 'Your proof screenshot was not approved, so commission and withdrawal are inactive. Sign out, then sign in again through the form with a clear new proof screenshot showing your J number and the same email — it will go back to manual admin review. Your J number can still be corrected before verification; after approval it is locked.' : 'Bukti screenshotmu belum disetujui, jadi komisi dan pencairan belum aktif. Keluar, lalu masuk lagi lewat formulir dengan bukti screenshot baru yang jelas menampilkan nomor J dan email yang sama — bukti masuk antrean periksa manual admin lagi. Nomor J masih bisa dikoreksi sebelum terverifikasi; sesudah disetujui nomor itu terkunci.')
                  : (lang === 'en' ? 'Your proof screenshot is being checked manually by admin. Commission and withdrawal become active only after approval; your verified J number is then locked as the only withdrawal destination. If the screenshot is unclear or the J number is wrong, sign out and sign in again through the form with a corrected proof before approval.' : 'Bukti screenshotmu sedang diperiksa manual oleh admin. Komisi dan pencairan baru aktif sesudah disetujui; nomor J terverifikasimu lalu terkunci sebagai satu-satunya tujuan WD. Bila screenshot kurang jelas atau nomor J salah, keluar lalu masuk lagi lewat formulir dengan bukti koreksi sebelum disetujui.')}</p>
              </div>
            )}
            <section className="pu-affiliate-balance grid grid-cols-1 min-[480px]:grid-cols-3 gap-3">
              {[[t('affiliate.available'), balance.available], [t('affiliate.pending'), balance.pending], [t('affiliate.paidOut'), balance.paid]].map(([label, v]: any) => (
                <div key={label} className="bg-white rounded-2xl p-4 shadow-sm">
                  <div className="text-xs text-slate-500">{t('affiliate.balance')} · {label}</div>
                  <div className="font-bold tabular-nums">{rp(v, lang)}</div>
                </div>
              ))}
            </section>
            {(isPendingApproval || isRejected || isSuspended) && (
              <section role="status" className={`rounded-2xl border p-4 text-sm ${isPendingApproval ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-900'}`}>
                {isPendingApproval
                  ? (lang === 'en' ? 'Waiting for manual admin approval of your JargonPayment proof screenshot (J number + same email). Commission and payout activate after approval.' : 'Menunggu approval manual admin atas bukti screenshot JargonPayment (nomor J + email sama). Komisi dan pencairan aktif sesudah disetujui.')
                  : isRejected
                    ? (lang === 'en' ? 'Your affiliate application was rejected by admin. Check your proof and contact admin.' : 'Pengajuan afiliatormu ditolak admin. Periksa bukti lalu hubungi admin.')
                    : (lang === 'en' ? 'Your affiliate account is suspended. Contact admin.' : 'Akun afiliatormu sedang ditangguhkan. Hubungi admin.')}
              </section>
            )}
            {(serverNumber(balance.awaitingTransfer) > 0 || serverNumber(balance.deficit) > 0) && (
              <section className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
                {serverNumber(balance.awaitingTransfer) > 0 && <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4"><div className="text-xs text-amber-800">{lang === 'en' ? 'Approved, waiting for transfer' : 'Disetujui, menunggu transfer'}</div><div className="font-bold tabular-nums">{rp(balance.awaitingTransfer, lang)}</div></div>}
                {serverNumber(balance.deficit) > 0 && <div className="bg-red-50 border border-red-200 rounded-2xl p-4"><div className="text-xs text-red-800">{lang === 'en' ? 'Cancelled commission to cover before new payout' : 'Komisi dibatalkan yang harus tertutup sebelum pencairan baru'}</div><div className="font-bold tabular-nums">{rp(balance.deficit, lang)}</div></div>}
              </section>
            )}
            <p className="text-xs text-slate-500">{lang === 'en' ? `Commission is held for ${holdDays} days from the verified payment date in case of refunds, then becomes available. Minimum payout ${rp(minPayout, lang)}.` : `Komisi ditahan selama ${holdDays} hari sejak tanggal pembayaran terverifikasi untuk mengantisipasi pengembalian dana, lalu tersedia. Pencairan minimum ${rp(minPayout, lang)}.`}</p>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.marketingKit')}</h2>
              <div className="text-sm">{lang === 'en' ? 'Affiliate ID / Portal Uang referral code:' : 'ID afiliator / kode ajakan Portal Uang:'} <strong>{affiliateCode || (lang === 'en' ? 'Not created by the system yet' : 'Belum dibuat sistem')}</strong>{affiliateCode && <span className="ml-1 rounded-full bg-slate-900 text-white text-xs font-bold px-2 py-0.5">🔒 {lang === 'en' ? 'Locked' : 'Terkunci'}</span>}</div>
              <p className="text-xs text-slate-500">{lang === 'en' ? 'The link and QR use your PUxxxx ID. Withdrawals go separately: only to the verified JargonPayment Jxxxx number from your original registration.' : 'Tautan dan QR memakai ID PUxxxx. Tujuan pencairan terpisah: hanya nomor JargonPayment Jxxxx terverifikasi sejak awal daftar.'}</p>
              <div className="flex gap-2"><input readOnly aria-label={lang === 'en' ? 'Affiliate referral link' : 'Tautan ajakan afiliator'} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 border rounded-xl p-3 text-base sm:text-sm min-h-[44px]" value={link} />
                <button type="button" className="px-4 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={() => copy(link)}>{lang === 'en' ? 'Copy link' : 'Salin tautan'}</button></div>
              <textarea readOnly aria-label={lang === 'en' ? 'Affiliate promo text' : 'Teks promosi afiliator'} onFocus={(e) => e.currentTarget.select()} className="w-full border rounded-xl p-3 text-base sm:text-sm" rows={3} value={promo} />
              <button type="button" className="px-4 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={() => copy(promo)}>{lang === 'en' ? 'Copy promo text' : 'Salin teks promosi'}</button>
              <div className="rounded-2xl border border-slate-200 p-4 flex flex-col items-center gap-3 text-center">
                <div className="font-semibold text-sm">{lang === 'en' ? 'Your referral link QR' : 'QR tautan ajakanmu'}</div>
                {qrUrl
                  ? <img src={qrUrl} onError={() => { setQrUrl(''); setQrFailed(true); }} alt={lang === 'en' ? `Referral link QR ${affiliateCode}` : `QR tautan ajakan ${affiliateCode}`} className="w-44 h-44 sm:w-52 sm:h-52 rounded-xl border border-slate-100" />
                  : <div className="w-44 h-44 flex items-center justify-center text-center text-xs text-slate-500" role={qrFailed ? 'alert' : undefined}>{qrFailed ? (lang === 'en' ? 'QR could not be created. Copy your referral link above instead.' : 'QR gagal dibuat. Salin tautan ajakanmu di atas sebagai gantinya.') : (lang === 'en' ? 'Creating QR…' : 'QR sedang dibuat…')}</div>}
                <p className="text-xs text-slate-500 max-w-xs">{lang === 'en' ? 'People who scan this QR go to registration with your referral code filled in automatically.' : 'Orang yang memindai QR ini diarahkan ke pendaftaran dengan kode ajakanmu terisi otomatis.'}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" disabled={!qrUrl} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={downloadQr}>{qrUrl ? (lang === 'en' ? 'Download QR (PNG)' : 'Unduh QR (PNG)') : qrFailed ? (lang === 'en' ? 'QR unavailable' : 'QR tidak tersedia') : (lang === 'en' ? 'Creating QR…' : 'QR sedang dibuat…')}</button>
                  </div>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white p-5">
                <div className="font-bold text-lg">Portal Uang</div>
                <div className="text-sm">{lang === 'en' ? 'Calm money, clear decisions.' : 'Uang yang tenang, keputusan yang jelas.'}</div>
                <div className="text-xs mt-2 break-all">{link}</div>
              </div>
              <p className="text-xs text-slate-500">{lang === 'en' ? 'You may screenshot the banner above to share it. Do not promise profits, send spam, or use your own referral code.' : 'Kamu dapat mengambil tangkapan layar banner di atas untuk dibagikan. Dilarang menjanjikan keuntungan, mengirim spam, atau menggunakan kode ajakan sendiri.'}</p>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.payout')}</h2>
              <label className="block text-sm font-semibold">{lang === 'en' ? 'Payout destination = your locked account number' : 'Tujuan pencairan = nomor akun terkunci milikmu'}
                <input readOnly aria-label={lang === 'en' ? 'Verified locked J withdrawal number' : 'Nomor WD J terverifikasi terkunci'} aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={payoutDestination || (lang === 'en' ? 'Not verified yet' : 'Belum terverifikasi')} />
              </label>
              <p className="text-xs text-slate-500">{lang === 'en' ? '🔒 The payout destination cannot be changed. After approval, admin manually sends commission as JargonPayment balance to this number.' : '🔒 Tujuan pencairan tidak bisa diganti. Setelah disetujui, admin mengirim komisi manual sebagai saldo JargonPayment ke nomor ini.'}</p>
              <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Payout amount' : 'Nominal pencairan'} maxLength={32} enterKeyHint="send" className="w-full border rounded-xl p-3 min-h-[48px]" type="text" inputMode="numeric" autoComplete="off" placeholder={lang === 'en' ? `Payout amount (min. ${rp(minPayout, lang)})` : `Nominal pencairan (min. ${rp(minPayout, lang)})`} value={amount} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) payout(); }} onChange={(e) => { setAmount(groupAmountInput(e.target.value)); setConfirm(false); }} />
              <label className="block text-sm font-semibold">{lang === 'en' ? 'Payout confirmation' : 'Konfirmasi pencairan'}
              <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Confirm affiliate PIN' : 'Konfirmasi PIN afiliator'} autoComplete="off" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} placeholder={lang === 'en' ? 'Confirm affiliate PIN' : 'Konfirmasi PIN afiliator'} value={confirmCredential} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) payout(); }} onChange={(e) => setConfirmCredential(pinDigits(e.target.value))} />
              </label>
              <p className="text-xs text-slate-500">{lang === 'en' ? 'Enter your 6-digit affiliate PIN. The member password alone is not enough for a payout.' : 'Isi PIN afiliator 6 digitmu. Password member saja tidak cukup untuk pencairan.'}</p>
              <label className="flex min-h-[44px] items-center gap-2 text-sm"><input disabled={Boolean(busy)} className="h-5 w-5 shrink-0 accent-[#2563EB]" type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                {lang === 'en' ? 'I confirm the payout amount above is correct and goes to my locked JargonPayment account number.' : 'Saya memastikan nominal pencairan di atas sudah benar dan masuk ke nomor akun JargonPayment terkunci milik saya.'}</label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={payout}>{busy === 'payout' ? (lang === 'en' ? 'Submitting…' : 'Mengajukan…') : (lang === 'en' ? 'Request Withdrawal' : 'Ajukan Pencairan')}</button>
            </section>

            {data.hasPin ? (
            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{lang === 'en' ? 'Change Affiliate PIN' : 'Ganti PIN Afiliator'}</h2>
              <p className="text-xs text-slate-500">{lang === 'en' ? 'Your affiliate PIN is required together with your member password when joining/signing in to the affiliate program and to confirm payouts (WD). Change it regularly and never share it with anyone.' : 'PIN ini wajib bersama password member saat gabung/masuk afiliasi dan untuk konfirmasi pencairan (WD). Ganti berkala dan jangan bagikan ke siapa pun.'}</p>
              <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Current affiliate PIN' : 'PIN afiliator saat ini'} autoComplete="off" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} placeholder={lang === 'en' ? 'Current PIN' : 'PIN saat ini'} value={currentPin} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) changePin(); }} onChange={(e) => setCurrentPin(pinDigits(e.target.value))} />
              <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'New 6-digit affiliate PIN' : 'PIN afiliator baru 6 digit'} autoComplete="off" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} placeholder={lang === 'en' ? 'New 6-digit PIN' : 'PIN baru 6 digit'} value={newPin} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) changePin(); }} onChange={(e) => setNewPin(pinDigits(e.target.value))} />
              <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Confirm new affiliate PIN' : 'Konfirmasi PIN afiliator baru'} autoComplete="off" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={64} placeholder={lang === 'en' ? 'Repeat the same new PIN' : 'Ulangi PIN baru yang sama'} value={newPinConfirm} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) changePin(); }} onChange={(e) => setNewPinConfirm(pinDigits(e.target.value))} />
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={changePin}>{busy === 'pin' ? (lang === 'en' ? 'Changing…' : 'Mengganti…') : (lang === 'en' ? 'Change PIN' : 'Ganti PIN')}</button>
            </section>
            ) : (
            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">PIN Afiliator Belum Dibuat</h2>
              <p className="text-xs text-slate-500">Keluar lalu masuk lagi dengan password akun member + PIN 6 digit baru untuk membuat PIN. Sesudah itu PIN wajib tiap masuk dan konfirmasi pencairan.</p>
            </section>
            )}

            <section className="bg-white rounded-2xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">{lang === 'en' ? `People you invited (${referralsTotal}) and commissions` : `Pengguna yang kamu ajak (${referralsTotal}) dan komisi`}</h2>
              {referrals.map((r: any, i: number) => (
                <div key={`referral-${i}`} className="flex justify-between border-b py-2 text-sm">
                  <span className="min-w-0 break-all">{displayText(r.buyer) ? displayText(r.buyer) : (lang === 'en' ? 'Invited user' : 'Pengguna yang diajak')}</span>
                  <span className="shrink-0 text-slate-500">{fmtDate(r.firstAt, lang)}</span>
                </div>))}
              {referralsTotal > referrals.length && <p className="py-1 text-xs text-slate-500">{lang === 'en' ? `Showing the latest ${referrals.length} of ${referralsTotal} invited users.` : `Menampilkan ${referrals.length} pengguna terakhir dari ${referralsTotal} yang kamu ajak.`}</p>}
              {commissions.length === 0 ? <p className="text-sm text-slate-500">{lang === 'en' ? 'No commission yet. Commission appears after someone you invited pays for a subscription and the payment is verified.' : 'Belum ada komisi. Komisi akan muncul setelah pengguna yang kamu ajak membayar langganan dan pembayarannya terverifikasi.'}</p> :
                commissions.map((c: any, i: number) => { const cStatus = normStatus(c.status); return (
                  <div key={typeof c.id === 'string' || typeof c.id === 'number' ? c.id : `commission-${i}`} className="flex justify-between border-b py-2 text-sm">
                    <span className="flex min-w-0 flex-wrap items-center gap-2 break-all">{displayText(c.buyerEmail)} · {planLabel(c.planId, lang)} <PaymentStatusBadge status={cStatus} label={lang === 'en' ? (cStatus === 'available' ? 'Available' : cStatus === 'flagged' ? 'Under Review' : cStatus === 'cancelled' ? 'Cancelled' : cStatus === 'pending' ? 'On Hold' : undefined) : (cStatus === 'available' ? 'Tersedia' : cStatus === 'flagged' ? 'Ditinjau' : cStatus === 'cancelled' ? 'Dibatalkan' : cStatus === 'pending' ? 'Masa Tahan' : undefined)} />{c.isRenewal === true ? (lang === 'en' ? ` · renewal #${Math.max(1, (Number.isFinite(serverNumber(c.recurringCount)) ? Math.floor(serverNumber(c.recurringCount)) : 2) - 1)} (recurring)` : ` · perpanjangan ke-${Math.max(1, (Number.isFinite(serverNumber(c.recurringCount)) ? Math.floor(serverNumber(c.recurringCount)) : 2) - 1)} (berulang)`) : (lang === 'en' ? ' · first payment' : ' · pembayaran pertama')}{fmtDate(c.createdAt, lang) ? ` · ${fmtDate(c.createdAt, lang)}` : ''}{cStatus === 'pending' && fmtDate(c.availableAt, lang) ? (lang === 'en' ? ` · available ${fmtDate(c.availableAt, lang)}` : ` · tersedia ${fmtDate(c.availableAt, lang)}`) : ''}</span><strong className="tabular-nums">{rp(c.commission, lang)}</strong>
                  </div>); })}
              {payouts.map((p: any, i: number) => { const pStatus = normStatus(p.status); const pTransfer = normStatus(p.transferStatus); return (
                <div key={typeof p.id === 'string' || typeof p.id === 'number' ? p.id : `payout-${i}`} className="flex justify-between border-b py-2 text-sm">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 break-all">{lang === 'en' ? 'Payout' : 'Pencairan'} {canonicalJId(p.payoutId)}{fmtDate(p.createdAt, lang) ? ` · ${fmtDate(p.createdAt, lang)}` : ''} <PaymentStatusBadge status={pTransfer === 'transferred' ? 'approved' : pStatus} label={lang === 'en' ? (pTransfer === 'transferred' ? 'Transferred' : pTransfer === 'transfer_failed' ? 'Transfer Failed, Retrying' : pTransfer === 'awaiting_transfer' || pStatus === 'approved' ? 'Approved, Waiting for Transfer' : pStatus === 'rejected' ? 'Rejected' : pStatus === 'pending' ? 'Waiting for Approval' : undefined) : (pTransfer === 'transferred' ? 'Sudah Ditransfer' : pTransfer === 'transfer_failed' ? 'Transfer Gagal, Dicoba Lagi' : pTransfer === 'awaiting_transfer' || pStatus === 'approved' ? 'Disetujui, Menunggu Transfer' : pStatus === 'rejected' ? 'Ditolak' : pStatus === 'pending' ? 'Menunggu Persetujuan' : undefined)} /></span><strong className="tabular-nums">{rp(p.amount, lang)}</strong>
                </div>); })}
              {(commissionsTotal > commissions.length || payoutsTotal > payouts.length) && <p className="py-1 text-xs text-slate-500">{lang === 'en' ? `Showing the latest ${commissions.length} of ${commissionsTotal} commissions and ${payouts.length} of ${payoutsTotal} payouts.` : `Menampilkan ${commissions.length} komisi terakhir dari ${commissionsTotal} dan ${payouts.length} pencairan terakhir dari ${payoutsTotal}.`}</p>}
            </section>
    <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{lang === 'en' ? 'Commission & Payout Simulation' : 'Simulasi Komisi & Pencairan'}</h2>
              <p className="text-xs text-slate-500">{lang === 'en' ? 'Calculation only: it requests no payout, changes no balance, and moves no money. 30% commission only from people you invite directly.' : 'Hanya hitungan: tidak mengajukan pencairan, tidak mengubah saldo, tidak ada uang bergerak. Komisi 30% hanya dari orang yang langsung kamu ajak.'}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-sm font-semibold">{lang === 'en' ? 'Number of people you invite directly' : 'Jumlah orang yang langsung kamu ajak'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Simulated direct invitee count' : 'Jumlah downline simulasi'} maxLength={24} enterKeyHint="next" autoComplete="off" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="text" inputMode="numeric" value={simDownline} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) simulate(); }} onChange={(e) => { setSimDownline(cleanCountInput(e.target.value, 7)); setSimResult(null); }} />
                </label>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'Their subscription plan' : 'Paket langganan mereka'}
                  <select disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Simulated subscription plan' : 'Paket langganan simulasi'} className="mt-1 w-full border rounded-xl p-3 min-h-[48px] bg-white" value={simPlan} onChange={(e) => { setSimPlan(e.target.value); setSimResult(null); }}>
                    <option value="monthly">{lang === 'en' ? 'Monthly (30 days)' : 'Bulanan (30 hari)'}</option>
                    <option value="semi_annual">{lang === 'en' ? '6 Months (180 days)' : '6 Bulan (180 hari)'}</option>
                    <option value="annual">{lang === 'en' ? '1 Year (365 days)' : '1 Tahun (365 hari)'}</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'How many times they pay / renew' : 'Berapa kali mereka membayar / memperpanjang'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Simulated payment count' : 'Periode simulasi bulan'} maxLength={24} enterKeyHint="next" autoComplete="off" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="text" inputMode="numeric" value={simPeriods} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) simulate(); }} onChange={(e) => { setSimPeriods(cleanCountInput(e.target.value, 4)); setSimResult(null); }} />
                </label>
                <label className="block text-sm font-semibold">{lang === 'en' ? 'Simulated payout amount' : 'Nominal pencairan yang disimulasikan'}
                  <input disabled={Boolean(busy)} aria-label={lang === 'en' ? 'Simulated payout amount' : 'Nominal WD simulasi'} maxLength={32} enterKeyHint="send" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="text" inputMode="numeric" value={simPayout} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) simulate(); }} onChange={(e) => { setSimPayout(groupAmountInput(e.target.value)); setSimResult(null); }} />
                </label>
              </div>
              <label className="block text-sm font-semibold">{lang === 'en' ? 'Simulated payout destination (locked)' : 'Tujuan pencairan simulasi (terkunci)'}
                <input readOnly aria-label={lang === 'en' ? 'Verified locked J withdrawal number' : 'Nomor WD J terverifikasi terkunci'} aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={payoutDestination || (lang === 'en' ? 'Not verified yet' : 'Belum terverifikasi')} />
              </label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]" onClick={simulate}>{busy === 'simulate' ? (lang === 'en' ? 'Calculating…' : 'Menghitung…') : (lang === 'en' ? 'Run Simulation (no withdrawal requested)' : 'Jalankan Simulasi (tanpa mengajukan pencairan)')}</button>
              {simResult && (
                <div className="rounded-2xl border border-slate-200 p-4 space-y-1 text-sm" role="status">
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? `Commission per payment (30% × ${rp(simResult.planPrice, lang)})` : `Komisi per pembayaran (30% × ${rp(simResult.planPrice, lang)})`}</span><strong className="tabular-nums">{rp(simResult.commissionPerPayment, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? `Commission per period (${Number.isFinite(serverNumber(simResult.downlineLevel1)) && serverNumber(simResult.downlineLevel1) > 0 ? Math.floor(serverNumber(simResult.downlineLevel1)) : 0} people you invited)` : `Komisi per periode (${Number.isFinite(serverNumber(simResult.downlineLevel1)) && serverNumber(simResult.downlineLevel1) > 0 ? Math.floor(serverNumber(simResult.downlineLevel1)) : 0} orang yang kamu ajak)`}</span><strong className="tabular-nums">{rp(simResult.commissionPerPeriod, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? 'Commission from people they invite' : 'Komisi dari orang yang mereka ajak'}</span><strong className="tabular-nums">{rp(simResult.downlineLevel2Commission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? `Total simulated commission (${Number.isFinite(serverNumber(simResult.periods)) && serverNumber(simResult.periods) > 0 ? Math.floor(serverNumber(simResult.periods)) : 0}× payments)` : `Total komisi simulasi (${Number.isFinite(serverNumber(simResult.periods)) && serverNumber(simResult.periods) > 0 ? Math.floor(serverNumber(simResult.periods)) : 0}× pembayaran)`}</span><strong className="tabular-nums">{rp(simResult.totalCommission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? 'Current available balance + simulated commission' : 'Saldo tersedia sekarang + komisi simulasi'}</span><strong className="tabular-nums">{rp(simResult.simulatedAvailable, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>{lang === 'en' ? `Simulated payout to locked number ${displayText(simResult.payoutId, payoutDestination)}` : `Pencairan simulasi ke nomor terkunci ${displayText(simResult.payoutId, payoutDestination)}`}</span><strong className="tabular-nums">{rp(simResult.payoutAmount, lang)}</strong></div>
                  <p className={simResult.payoutEligible === true ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {simResult.payoutEligible === true
                      ? (lang === 'en'
                        ? `Simulation passes: the amount meets the ${rp(simResult.minPayout, lang)} minimum and does not exceed the simulated balance. Remaining simulated balance ${rp(simResult.remainingAfterPayout, lang)}. Real commission is still held for ${simResult.holdDays} days, and a real payout still needs your affiliate PIN confirmation and admin approval.`
                        : `Simulasi lolos: nominal mencapai minimum ${rp(simResult.minPayout, lang)} dan tidak melebihi saldo simulasi. Sisa saldo simulasi ${rp(simResult.remainingAfterPayout, lang)}. Komisi asli tetap ditahan ${simResult.holdDays} hari dan pencairan asli tetap butuh konfirmasi PIN afiliator serta persetujuan admin.`)
                      : !simResult.payoutChecks?.affiliateActive || !simResult.payoutChecks?.payoutLocked
                        ? (lang === 'en' ? 'Not payable yet: affiliate verification/admin approval is not complete, so the JargonPayment payout destination is not locked yet.' : 'Belum bisa dicairkan: verifikasi bukti/approval admin belum selesai, jadi tujuan WD JargonPayment belum terkunci.')
                        : !simResult.payoutChecks?.deficitCovered
                        ? (lang === 'en' ? 'Not payable yet in this simulation: a cancelled-commission deficit is not covered yet.' : 'Simulasi belum bisa dicairkan: defisit komisi yang dibatalkan belum tertutup.')
                      : !simResult.payoutChecks?.meetsMinimum
                        ? (lang === 'en' ? `Not payable yet in this simulation: the amount is below the ${rp(simResult.minPayout, lang)} minimum.` : `Simulasi belum bisa dicairkan: nominal di bawah minimum ${rp(simResult.minPayout, lang)}.`)
                        : (lang === 'en' ? 'Not payable yet in this simulation: the amount exceeds available balance + simulated commission.' : 'Simulasi belum bisa dicairkan: nominal melebihi saldo tersedia + komisi simulasi.')}
                  </p>
                  <p className="text-xs text-slate-500">{serverText(simResult.note, '')}</p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
</main>
    </LandingLayout>
  );
}
