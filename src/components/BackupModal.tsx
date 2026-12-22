import { formatDateToDDMMYYYY_HHMM } from '../utils/format';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';
import React, { useRef, useState } from 'react';
import { X, Download, Upload, RotateCcw, ShieldCheck, CheckCircle2, FileSpreadsheet, Printer } from 'lucide-react';


// --- CSV helpers: parser quoted-field, validasi, anti-dobel ---
const parseCSVWith = (clean: string, delimiter: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
};

// Header tidak wajib baris pertama: file bisa diawali judul/metadata
// pemilik. Cari header inti (Tanggal+Jumlah+Jenis) di 25 baris awal.
const normCSVKey = (h: string): string => h.normalize('NFKC').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const csvHeaderIndex = (rows: string[][]): number => {
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const keys = new Set(rows[i].map(normCSVKey));
    const has = (...names: string[]) => names.some((n) => keys.has(n));
    if (has('tanggal', 'date') && has('jumlahidr', 'jumlah', 'amount', 'nominal') &&
        has('jenis', 'type')) return i;
  }
  return -1;
};
const parseCSV = (text: string): string[][] => {
  const clean = text.replace(/^\uFEFF/, '');
  // Delimiter dari header yang benar-benar terdeteksi di sampel awal:
  // baris metadata pertama bisa memakai delimiter lain dari tabelnya,
  // dan file Sheets lokal ID memakai titik koma. Sampel dibatasi agar
  // file besar tidak diparse berkali-kali.
  const sample = clean.slice(0, 65536);
  for (const delimiter of [',', ';', '\t']) {
    if (csvHeaderIndex(parseCSVWith(sample, delimiter)) >= 0) {
      return parseCSVWith(clean, delimiter);
    }
  }
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length >
    (firstLine.match(/,/g) || []).length ? ';' : ',';
  return parseCSVWith(clean, delimiter);
};

const txKey = (t: any) => [t?.date, String(t?.payee || '').trim().toLowerCase(), String(t?.category || '').trim().toLowerCase(), t?.accountId || '', Number(t?.amount), t?.type, String(t?.notes || '').trim().toLowerCase()].join('|');

// Metadata pemilik CSV: ekspor lama tidak membawa owner, jadi file
// akun A terimpor diam-diam ke akun B. Ekspor kini menulis kolom
// Owner Email; impor memeriksa kolom owner, kolom metadata/container,
// dan baris metadata sebelum/sesudah header secara kanonis se-inbox.
// CSV lama/eksternal tanpa metadata owner tetap bisa diimpor manual,
// sama seperti cadangan JSON lama tanpa owner.
const CSV_OWNER_HEADERS = new Set(['owner', 'owneremail', 'useremail',
  'email', 'emailpemilik', 'pemilik', 'pemilikemail', 'userid',
  'user', 'accountemail', 'emailakun', 'akun', 'pengguna',
  'emailpengguna', 'createdby', 'exportedby', 'authoremail',
  'ownerid', 'customeremail', 'memberemail', 'emailowner',
  'accountowner', 'accountowneremail', 'author', 'creator',
  'uploader', 'importedby', 'uploadedby', 'creatoremail',
  'loginemail', 'mail', 'emailaddress', 'profileemail',
  'holder', 'holderemail', 'dibuatoleh', 'dieksporoleh',
  'penulis', 'pembuat', 'pengunggah', 'pemilikakun',
  'akunpemilik', 'penggunaemail', 'ownedby', 'belongsto',
  'primaryemail', 'idpengguna', 'idpemilik', 'customer', 'member',
  'clientemail', 'contactemail', 'billingemail', 'adminemail',
  'operator', 'staff', 'petugas', 'pengelola', 'dikelolaoleh',
  'managedby', 'account', 'client', 'customerid', 'memberid',
  'emailuser', 'useremailaddress', 'owneremailaddress', 'alamatemail',
  'surel', 'ownersurel', 'emailpemilikakun', 'pemilikdata',
  'dataowner', 'recordowner', 'transactionowner', 'pemiliktransaksi',
  'username', 'namapengguna', 'namapemilik', 'namaakun', 'accountname',
  'login', 'userlogin', 'emaillogin', 'pemilikrekening', 'nasabah',
  'namanasabah', 'customername', 'holdername', 'ownersemail',
  'emailpemilikdata', 'akunlogin', 'loginakun', 'surelpemilik',
  'alamatsurel', 'kontakpemilik', 'pemilikakunemail', 'emailnasabah',
  'akunemail', 'usermail', 'mailuser', 'loginuser', 'idakun',
  'accountid', 'membername', 'namauser', 'namapelanggan', 'pelanggan',
  'emailpelanggan', 'customerusername', 'pemilikrekeningemail']);
const CSV_METADATA_HEADERS = new Set(['metadata', 'meta', 'profile',
  'accountinfo', 'userinfo', 'ownerinfo', 'identity', 'context',
  'tenant', 'workspace', 'organization', 'org', 'household',
  'headers', 'claims', 'backup', 'data', 'state', 'snapshot',
  'payload', 'ownership', 'createdbyinfo', 'accountdata', 'userdata',
  'profiledata', 'ownerdata', 'metadatapemilik', 'infoakun',
  'infopemilik', 'authorinfo', 'creatorinfo', 'info', 'extra',
  'extras', 'additionalinfo', 'detail', 'details', 'attributes',
  'attribute', 'properties', 'customfields', 'lampiran', 'infotambahan',
  'profil', 'datapemilik', 'profilpemilik', 'detailakun', 'dataakun',
  'atribut', 'properti', 'identitas', 'keteranganpemilik', 'infouser',
  'profilakun', 'profiluser', 'datapengguna', 'detailpemilik']);
// Header berekor keterangan ("Owner Email (wajib)", "Metadata Akun")
// dulu lolos set persis: frasa owner/metadata di dalam header tetap
// kolom owner/metadata.
const isCSVOwnerHeader = (h: string): boolean => {
  const n = normCSVKey(h);
  return CSV_OWNER_HEADERS.has(n) ||
    ['owneremail', 'emailpemilik', 'pemilikemail', 'useremail',
     'accountemail', 'createdby', 'exportedby', 'ownerid', 'userid',
     'idpemilik', 'idpengguna', 'pemilik', 'surel', 'nasabah',
     'accountid', 'idakun', 'akunemail', 'emailakun', 'namapelanggan',
     'emailpelanggan'].some((k) => n.includes(k));
};
const isCSVMetadataHeader = (h: string): boolean => {
  const n = normCSVKey(h);
  return CSV_METADATA_HEADERS.has(n) ||
    ['metadata', 'profil', 'profile', 'tenant', 'workspace',
     'ownership', 'identitas', 'datapemilik', 'detailakun']
      .some((k) => n.includes(k));
};
const csvCellEmails = (cell: string): string[] => {
  // Email tersamar (fullwidth ＠, %40, [at]/(at)/{at} + [dot]) dulu
  // tidak terbaca pemindai metadata sehingga owner asing lolos.
  const plain = cell.normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/&(?:#0*64|#x0*40|commat);/gi, '@')
    .replace(/%2540/gi, '@').replace(/%40/gi, '@')
    .replace(/([\w.+-]+)\s+at\s+([\w-]+(?:\s+dot\s+[\w-]+)+)/gi,
      (_m, a, b) => `${a}@${String(b).replace(/\s+dot\s+/gi, '.')}`)
    .replace(/([\w.+-]+)\s*@\s*([\w-]+(?:\s*\.\s*[\w-]+)+)/g,
      (_m, a, b) => `${a}@${String(b).replace(/\s*\.\s*/g, '.')}`)
    .replace(/([\w.+-]+)\s*(?:\[at\]|\(at\)|\{at\})\s*([\w-]+(?:\s*(?:\[dot\]|\(dot\)|\.)\s*[\w-]+)+)/gi,
      (_m, a, b) => `${a}@${String(b).replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, '.').replace(/\s*\.\s*/g, '.')}`);
  // Kutip/kurung JSON tidak boleh ikut tertangkap sebagai bagian email:
  // {"ownerEmail":"sendiri@x"} dulu terbaca satu token rusak.
  return plain.match(/[^\s<>"'`,;|()[\]{}]+@[^\s<>"'`,;|()[\]{}]+/g) || [];
};
// Sel owner: kosong hanya sah di kolom tabel (file lama/Sheets);
// metadata eksplisit yang kosong/rusak wajib ditolak. Semua email di
// sel (format Nama <email>, mailto:, daftar) wajib se-inbox.
const csvOwnerCellOk = (cell: string, key: string, allowEmpty: boolean): boolean => {
  const v = (cell || '').trim().replace(/^'/, '');
  if (v === '') return allowEmpty;
  if (!key) return false;
  const found = csvCellEmails(v);
  return found.length
    ? found.every((e) => canonicalEmailKey(e) === key)
    : canonicalEmailKey(v) === key;
};
// Sel kolom metadata/container: JSON/teks ber-email akun lain dulu
// diabaikan karena headernya bukan alias owner. Email asing apa pun
// menolak; kunci owner tanpa email yang bisa diverifikasi juga rusak.
const csvMetadataCellOk = (cell: string, key: string): boolean => {
  const v = (cell || '').trim().replace(/^'/, '');
  if (v === '') return true;
  const found = csvCellEmails(v);
  if (found.some((e) => !key || canonicalEmailKey(e) !== key)) return false;
  // Kunci owner/container di dalam JSON/teks kunci-nilai tanpa email
  // terverifikasi adalah metadata rusak: {"owner":"user-123"} dan
  // {"pemilik":"Budi"} dulu lolos karena daftar frasa sempit. Kunci
  // diekstrak per pasangan kunci:nilai agar teks biasa ("user
  // friendly") tidak ikut tertolak.
  const keys = [...v.matchAll(/["'`]?([A-Za-z_][\w ./-]{0,40}?)["'`]?\s*(?:[:=]|\s[-|\u2013\u2014]\s|->|=>)/g)]
    .map((m) => normCSVKey(m[1]));
  const mentionsOwner = keys.some((k) => CSV_OWNER_HEADERS.has(k) ||
    CSV_METADATA_HEADERS.has(k) || isCSVOwnerHeader(k));
  if (mentionsOwner) return found.length > 0;
  // Bentuk spasi/rapat di sel metadata ("owner Budi", "OwnerBudi")
  // dan kunci owner polos tanpa nilai dulu lolos karena tidak ada
  // pasangan kunci:nilai; teks biasa ("user friendly") tetap sah.
  if (CSV_STRONG_OWNER_KEYS.has(normCSVKey(v)) ||
      CSV_FOOTER_OWNER_KEYS.has(normCSVKey(v)) ||
      isCSVMetadataHeader(v)) return false;
  const kv = csvCellKeySpace(v, true) || csvCellKeyGlued(v);
  return !kv || found.length > 0;
};
// Baris metadata kunci-nilai di luar tabel, mis. "Owner Email,akun@x"
// atau satu sel "# ownerEmail: akun@x" (preamble/footer/tengah file).
const csvMetadataRowOwner = (row: string[]): string | null => {
  // Sel ekstra sesudah nilai owner dulu membuat baris metadata tidak
  // dikenali sama sekali: "Owner Email,lain@x,catatan" lolos preamble
  // dan footer. Nilai + sel ekstra divalidasi bersama.
  // Sel pertama yang sudah membawa nilai ("Pemilik: sendiri@x")
  // bukan sel kunci murni: dulu "Pemilik: sendiri@x,catatan"
  // tertolak palsu karena sel catatan divalidasi sebagai owner.
  const firstKey = (row[0] || '').trim().replace(/[:=]\s*$/, '');
  if (row.length >= 2 && isCSVOwnerHeader(firstKey) &&
      csvCellEmails(firstKey).length === 0 && !/[:=]/.test(firstKey) &&
      (csvCellEmails(row[1] || '').length > 0 ||
       row.slice(2).every((c) => c.trim() === ''))) {
    return row.slice(1).join(',');
  }
  const m = (row[0] || '').normalize('NFKC')
    .match(/^\s*(?:#|\/\/|--|<!--|\/\*)?\s*([^:=\-|–—]{1,40}?)\s*(?:[:=]|\s(?:[-|–—]|->|=>)\s)\s*(.*)$/);
  if (m && isCSVOwnerHeader(m[1]) &&
      row.slice(1).every((c) => c.trim() === '')) return m[2] || '';
  return null;
};
// Kunci metadata eksplisit kuat di dalam sel mana pun, termasuk
// menyamar di baris transaksi sah ("Owner: lain@x" di catatan).
// Kunci generik (email/user/account) tidak ikut agar catatan kontak
// sah tidak tertolak; payee email asing polos tetap data sah.
const CSV_STRONG_OWNER_KEYS = new Set(['owner', 'owneremail', 'pemilik',
  'emailpemilik', 'pemilikemail', 'exportedby', 'createdby', 'userid',
  'ownerid', 'accountemail', 'emailakun', 'dataowner', 'pemilikdata',
  'ownedby', 'belongsto', 'dieksporoleh', 'dibuatoleh',
  // Frasa owner jelas yang dulu lolos bentuk spasi/kolon di footer
  // dan catatan transaksi sah: "User Email Budi", "Nama Pemilik: Budi",
  // "ID Pemilik 123", "Surel Pemilik Budi", "Nasabah Budi".
  'useremail', 'accountowner', 'namapemilik', 'idpemilik',
  'idpengguna', 'surelpemilik', 'pemilikakun', 'akunpemilik',
  'pemiliktransaksi', 'customeremail', 'memberemail', 'loginemail',
  'emailnasabah', 'nasabah']);
// Kunci owner longgar khusus baris di luar tabel: di catatan transaksi
// sah "Author: Budi"/"Username: budi" adalah data wajar, di footer
// "Author Budi"/"Atas nama Budi" adalah metadata pemilik.
const CSV_FOOTER_OWNER_KEYS = new Set([...CSV_STRONG_OWNER_KEYS,
  'author', 'creator', 'username', 'milik', 'kepemilikan', 'atasnama',
  'penulis', 'pembuat', 'pengunggah', 'namapelanggan', 'pengguna',
  'pelanggan', 'customer', 'member', 'client', 'surel', 'holder',
  'operator', 'petugas', 'pengelola',
  'namapengguna', 'namaakun', 'accountname', 'dikelolaoleh',
  'managedby']);
const csvCellKeyValue = (v: string): [string, string] | null => {
  const m = v.normalize('NFKC')
    .match(/^\s*(?:#|\/\/|--|<!--|\/\*)?\s*["'`]?([^:=\-|–—"'`]{1,40}?)["'`]?\s*(?:[:=]|\s(?:[-|–—]|->|=>)\s)\s*(.*)$/);
  return m ? [m[1], m[2] || ''] : null;
};
// "Owner lain@x" / "Pemilik Budi" tanpa pemisah dulu lolos footer
// multi-sel karena bukan email polos dan bukan kunci:nilai.
const csvCellKeySpace = (v: string, footer = false): [string, string] | null => {
  const words = v.normalize('NFKC').trim()
    .replace(/^(?:#|\/\/|--|<!--|\/\*)\s*/, '').split(/\s+/);
  const keySet = footer ? CSV_FOOTER_OWNER_KEYS : CSV_STRONG_OWNER_KEYS;
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const key = words.slice(0, n).join(' ');
    if (keySet.has(normCSVKey(key)) || isCSVMetadataHeader(key)) {
      return [key, words.slice(n).join(' ')];
    }
  }
  return null;
};
// Kunci+nilai rapat tanpa pemisah/spasi dulu lolos footer:
// "PemilikBudi", "ownerEmailBudi", "pemilikbudi", "Owner-Budi",
// "Owner|Budi", "Owner/Budi", "Owner;Budi", "Owner>Budi",
// "Owner\u200bBudi", "Owner%20Budi", "Owner&nbsp;Budi". Sel kunci
// murni berheader sah ("owner_email" pasangan sel berikutnya) dan
// kata biasa ("ownership", "pemiliknya", "authority") tidak disentuh.
const CSV_GLUED_OWNER_KEYS = ['owneremail', 'pemilikemail',
  'emailpemilik', 'accountemail', 'useremail', 'accountowner',
  'namapemilik', 'idpemilik', 'pemilikakun', 'exportedby',
  'createdby', 'dieksporoleh', 'dibuatoleh', 'ownerid', 'userid',
  'surelpemilik', 'emailnasabah', 'pemilikdata', 'dataowner',
  'namapelanggan', 'namapengguna', 'namaakun', 'accountname',
  'dikelolaoleh', 'managedby', 'kepemilikan', 'atasnama',
  'ownedby', 'belongsto', 'metadata', 'owner', 'pemilik',
  'nasabah', 'author', 'creator', 'username', 'milik', 'penulis',
  'pembuat', 'pengunggah', 'pengguna', 'pelanggan', 'customer',
  'member', 'client', 'surel', 'holder', 'operator', 'petugas',
  'pengelola', 'login', 'akun', 'user', 'email'];
const csvCellKeyGlued = (v: string): [string, string] | null => {
  const s = v.normalize('NFKC').trim()
    .replace(/^(?:#|\/\/|--|<!--|\/\*)\s*/, '')
    .replace(/^["'`\[{(\s]+/, '').replace(/["'`\]})\s]+$/, '')
    .replace(/[\u200b-\u200d\ufeff\u00ad\u2060\u180e]/g, '')
    .replace(/&(?:nbsp|thinsp|ensp|emsp);|&#0*(?:32|160|819[4-9]|8201|8239);|&#x0*(?:20|a0|200[2-9a]|202f);/gi, ' ')
    .replace(/%(?:20|09)/gi, ' ').replace(/%3a/gi, ':')
    .replace(/%3d/gi, '=').replace(/%40/gi, '@')
    .replace(/%23/gi, '#').replace(/%2f/gi, '/')
    .replace(/%5c/gi, '\\').replace(/%7c/gi, '|');
  if (/\s/.test(s)) {
    const sp = csvCellKeySpace(s, true);
    if (sp) return sp;
    // Spasi hasil decoding entity/%20 adalah pemisah tersamar:
    // "User&#32;Budi" metadata, "user friendly" literal teks sah.
    if (/&(?:nbsp|thinsp|ensp|emsp);|&#|%(?:20|09)/i.test(v)) {
      const w = s.split(/\s+/);
      if (w.length > 1 && CSV_GLUED_OWNER_KEYS.includes(normCSVKey(w[0]))) {
        return [w[0], w.slice(1).join(' ')];
      }
    }
    return null;
  }
  if (CSV_OWNER_HEADERS.has(normCSVKey(s)) ||
      CSV_METADATA_HEADERS.has(normCSVKey(s))) return null;
  for (const key of CSV_GLUED_OWNER_KEYS) {
    if (s.length <= key.length ||
        s.slice(0, key.length).toLowerCase() !== key) continue;
    const rest = s.slice(key.length);
    const sep = rest.match(/^[-|/\\>@#~+([{'"\u00bb\u00b7\u2022;._\u2236\u2013\u2014\u2026](.+)$/);
    if (sep) return [key, sep[1].trim().replace(/[)\]}"'`]+$/, '')];
    if (/^[A-Z0-9]/.test(rest)) return [key, rest];
    // Rapat huruf kecil semua hanya untuk kunci tak ambigu dan sisa
    // bukan akhiran kata biasa (ownership/pemiliknya/nasabahnya).
    if (['owner', 'pemilik', 'owneremail', 'pemilikemail',
         'emailpemilik', 'accountemail', 'useremail', 'metadata',
         'nasabah', 'author', 'creator', 'username', 'milik',
         'penulis', 'pembuat', 'pengunggah', 'pengguna',
         'pelanggan', 'customer', 'surel', 'kepemilikan',
         'atasnama', 'dataowner', 'pemilikdata', 'surelpemilik',
         'emailnasabah'].includes(key) && /^[a-z]{3,}$/.test(rest) &&
        !['ship', 'less', 'nya', 'kan', 'tansi', 'ity', 'ized',
          'isation', 'ization'].includes(rest)) {
      return [key, rest];
    }
  }
  return null;
};
// Kunci owner di ekor footer: "Budi (Owner)", "Budi selaku pemilik"
// dulu lolos karena kunci tidak di awal sel.
const csvCellTrailingOwner = (v: string): string | null => {
  const s = v.normalize('NFKC').trim();
  const m = s.match(/^(.+?)\s*\(\s*(?:owner|pemilik|author|creator)\s*\)\s*$/i) ||
    s.match(/^(.+?)\s+(?:selaku|sebagai)\s+(?:pemilik|owner|author|creator)\s*$/i) ||
    // Ekor rapat kapital: "BudiOwner"/"BudiPemilik" dulu lolos footer.
    s.match(/^([A-Za-z][\w.+-]{1,}?)(?:Owner|Pemilik|Author|Creator)$/);
  return m ? m[1].trim() : null;
};
const csvExplicitMetadataOk = (row: string[], key: string,
    spaceName = true): boolean =>
  row.every((c) => {
    const v = c.trim();
    if (v === '') return true;
    const kvSep = csvCellKeyValue(v);
    const kvGlued = !kvSep && spaceName ? csvCellKeyGlued(v) : null;
    const kv = kvSep || csvCellKeySpace(v, spaceName) || kvGlued;
    // Kunci di ekor hanya metadata di baris longgar; payee transaksi
    // sah "Budi (Owner)" tidak disentuh.
    if (spaceName && !kv) {
      const trailing = csvCellTrailingOwner(v);
      if (trailing !== null) return csvOwnerCellOk(trailing, key, false);
    }
    // Di baris transaksi sah, "Pemilik Toko" adalah payee wajar:
    // kunci spasi tanpa email hanya ditolak di baris longgar.
    if (!kvSep && kv && !spaceName && csvCellEmails(kv[1]).length === 0) {
      return true;
    }
    // Nilai kosong di sel kunci pasangan ("Owner:" + sel berikut)
    // divalidasi bersama sel berikutnya, bukan ditolak di sini.
    if (kv && kv[1].trim() === '' && row.length > 1) return true;
    if (kv && (CSV_STRONG_OWNER_KEYS.has(normCSVKey(kv[0])) ||
        (spaceName && CSV_FOOTER_OWNER_KEYS.has(normCSVKey(kv[0]))) ||
        // Kunci generik (user/email/akun/login) hanya metadata
        // bentuk rapat "UserBudi"; "user friendly" tetap teks sah.
        (kvGlued && CSV_GLUED_OWNER_KEYS.includes(normCSVKey(kv[0]))))) {
      return csvOwnerCellOk(kv[1], key, false);
    }
    if (kv && isCSVMetadataHeader(kv[0])) {
      return csvMetadataCellOk(kv[1], key);
    }
    // JSON tertanam sesudah teks ("data {\"owner\":...}") dulu lolos
    // karena hanya sel berawalan kurung yang dipindai.
    if (/[[{]/.test(v)) return csvMetadataCellOk(v, key);
    return true;
  });
// Baris di luar tabel (preamble/footer satu sel): JSON metadata
// bersarang {"metadata":{"ownerEmail":...}}, "Metadata: {...}", dan
// email asing polos di judul/footer dulu diabaikan diam-diam.
// Email di sel kunci rapat ("Owner-sendiri@x") terbaca satu alamat
// utuh oleh pemindai: yang divalidasi nilai sesudah kunci, bukan
// gabungannya, agar versi sendiri tidak tertolak palsu.
const csvLooseCellEmails = (c: string): string[] => {
  const kv = csvCellKeyGlued(c.trim());
  return csvCellEmails(kv ? kv[1] : c);
};
const csvLooseRowOk = (row: string[], key: string): boolean => {
  const owner = csvMetadataRowOwner(row);
  if (owner !== null) return csvOwnerCellOk(owner, key, false);
  if (row.length >= 2 && isCSVMetadataHeader(row[0] || '')) {
    return csvMetadataCellOk(row.slice(1).join(','), key);
  }
  const filled = row.filter((c) => c.trim() !== '');
  if (filled.length > 1) {
    // Footer/preamble multi-sel dulu lolos utuh: "Owner: lain@x,catatan",
    // "Metadata,{...},x", "Catatan,lain@x". Sinyal metadata (kunci
    // owner/metadata per sel, sel JSON, sel email polos) wajib
    // se-inbox; teks transaksi biasa tidak disentuh di sini.
    // Pasangan kunci-nilai beda sel di posisi mana pun
    // ("Catatan,Owner,Budi" / "Catatan,Owner:,sendiri@x") dulu lolos
    // atau tertolak palsu: sel kunci divalidasi bersama sel berikutnya.
    for (let i = 0; i < filled.length - 1; i++) {
      const k = filled[i].trim().replace(/[:=]\s*$/, '');
      // Sel yang sudah membawa nilai ("Pemilik: sendiri@x") bukan
      // sel kunci pasangan; jangan validasi sel sesudahnya.
      if (csvCellEmails(k).length > 0 || /[:=]/.test(k) ||
          k.split(/\s+/).length > 4) continue;
      if (isCSVOwnerHeader(k)) {
        if (!csvOwnerCellOk(filled[i + 1], key, false)) return false;
      } else if (isCSVMetadataHeader(k)) {
        if (!csvMetadataCellOk(filled[i + 1], key)) return false;
      }
    }
    if (!csvExplicitMetadataOk(filled, key)) return false;
    // Email asing dalam kalimat footer ("Diekspor oleh lain@x,2026")
    // dulu lolos karena hanya email polos satu token yang dicek;
    // konsisten footer satu sel, semua email baris longgar wajib
    // se-inbox. Baris transaksi sah tidak lewat sini.
    return filled.every((c) => csvLooseCellEmails(c)
      .every((e) => !!key && canonicalEmailKey(e) === key));
  }
  if (filled.length === 1) {
    const v = filled[0].trim();
    if (/^[[{]/.test(v)) return csvMetadataCellOk(v, key);
    if (!csvExplicitMetadataOk(filled, key)) return false;
    return csvLooseCellEmails(v)
      .every((e) => !!key && canonicalEmailKey(e) === key);
  }
  return true;
};
// Baris longgar ber-sinyal metadata yang sah bukan transaksi dan
// bukan baris invalid: dulu footer "Owner: sendiri@x,catatan" sah
// tetap dihitung baris tidak valid di pesan hasil impor.
const csvLooseMetadataSignal = (row: string[]): boolean =>
  csvMetadataRowOwner(row) !== null ||
  (row.length >= 2 && isCSVMetadataHeader(row[0] || '')) ||
  row.some((c) => {
    const v = c.trim();
    if (v === '') return false;
    if (csvCellEmails(v).length > 0 || /[[{]/.test(v)) return true;
    const k = v.replace(/[:=]\s*$/, '');
    if (isCSVOwnerHeader(k) || isCSVMetadataHeader(k)) return true;
    if (csvCellTrailingOwner(v) !== null) return true;
    const kv = csvCellKeyValue(v) || csvCellKeySpace(v, true) ||
      csvCellKeyGlued(v);
    return !!kv && (CSV_FOOTER_OWNER_KEYS.has(normCSVKey(kv[0])) ||
      isCSVMetadataHeader(kv[0]));
  });
const csvPreambleOwnerOk = (preamble: string[][], key: string): boolean =>
  preamble.every((row) => csvLooseRowOk(row, key));
// Transaksi ber-metadata owner/container akun lain tidak boleh dicuci
// jadi milik akun ini hanya karena diekspor dari dashboard ini.
// Payee/catatan ber-email asing adalah data transaksi sah, tidak dicek.
const txForeignOwner = (t: any, key: string, depth = 0): boolean => {
  if (!t || typeof t !== 'object') return false;
  // Terlalu dalam untuk diverifikasi = jangan dicuci jadi milik akun
  // ini; dulu kedalaman >3 langsung dianggap bersih.
  if (depth > 6) return true;
  if (Array.isArray(t)) return t.some((x) => txForeignOwner(x, key, depth + 1));
  return Object.entries(t).some(([k, v]) => {
    if (v === undefined) return false;
    const nk = normCSVKey(k);
    if (CSV_OWNER_HEADERS.has(nk) || isCSVOwnerHeader(k)) {
      // Array string owner (ownerEmail: ['lain@x']) dulu lolos karena
      // rekursi array hanya memeriksa elemen objek.
      if (Array.isArray(v)) return v.some((x) => x && typeof x === 'object'
        ? txForeignOwner(x, key, depth + 1)
        : !csvOwnerCellOk(String(x ?? ''), key, false));
      if (v && typeof v === 'object') return txForeignOwner(v, key, depth + 1);
      return !csvOwnerCellOk(String(v ?? ''), key, false);
    }
    if (CSV_METADATA_HEADERS.has(nk) || isCSVMetadataHeader(k)) {
      if (Array.isArray(v)) return v.some((x) => x && typeof x === 'object'
        ? txForeignOwner(x, key, depth + 1)
        : !csvMetadataCellOk(String(x ?? ''), key));
      if (v && typeof v === 'object') return txForeignOwner(v, key, depth + 1);
      return !csvMetadataCellOk(String(v ?? ''), key);
    }
    // Owner bersarang di kunci bebas (custom/extra/lampiran) dulu tidak
    // pernah dipindai: t.custom.ownerEmail akun lain lolos ekspor.
    // String payee/catatan tidak dipindai, hanya struktur objek.
    return !!v && typeof v === 'object' && txForeignOwner(v, key, depth + 1);
  });
};

const parseAmount = (raw: string): number => {
  const cleaned = raw.replace(/rp/gi, '').trim().replace(/\s/g, '');
  // Format Indonesia 1.000.000,50 atau internasional 1000000.50
  const normalized = /,\d{1,2}$/.test(cleaned) ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  return Math.abs(Number(normalized));
};

const parseDate = (raw: string): string | null => {
  const v = raw.trim();
  let y = 0, mo = 0, d = 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    [y, mo, d] = v.split('-').map(Number);
  } else {
    const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!m) return null;
    d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]);
  }
  // Tanggal mustahil (31/02, 2026-02-31) dulu lolos sebagai transaksi.
  if (y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  fullData: any;
  onImportData: (importedData: any) => boolean | void;
  onResetData: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  fullData,
  onImportData,
  onResetData,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  // fullData adalah prop akun yang membuka modal; bila identitas sudah
  // berganti, ekspor/impor data basi akun lama wajib berhenti.
  const ownerStillCurrent = (): boolean => {
    const key = getCurrentAuthIdentity().key;
    if (!key || canonicalEmailKey(fullData?.ownerEmail) !== key) return false;
    // Owner container (meta/profile/user/data) akun lain pada prop basi
    // dulu tidak terlihat: hanya ownerEmail datar yang dicek.
    const alias = new Set(['owneremail', 'useremail', 'email', 'owner',
      'userid', 'accountemail', 'ownerid', 'customeremail', 'profileemail',
      'createdby', 'createdbyemail', 'accountowner', 'accountowneremail',
      'emailaddress', 'uid', 'authuid', 'memberemail', 'holderemail',
      'exportedby', 'exportedbyemail', 'authoremail', 'importedby',
      'uploadedby', 'creatoremail', 'loginemail', 'mail', 'ownedby',
      'belongsto', 'managedby', 'primaryemail']);
    const containers = new Set(['metadata', 'meta', 'info', 'data',
      'state', 'backup', 'export', 'source', 'author', 'member', 'customer',
      'holder', 'identity', 'session', 'auth', 'creator', 'uploader',
      'accountinfo', 'userinfo', 'profileinfo', 'ownerprofile', 'userdata',
      'accountdata', 'snapshot', 'payload', 'record', 'document', 'doc',
      'profile', 'account', 'user', 'ownerinfo', 'ownership', 'createdbyinfo',
      'context', 'principal', 'tenant', 'workspace', 'organization', 'org',
      'household', 'headers', 'claims', 'permissions', 'access', 'acl',
      'members', 'collaborators', 'editors', 'viewers', 'roles']);
    const norm = (k: string) => k.normalize('NFKC').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const scan = (v: any, depth: number): boolean => {
      if (depth > 6) return false;
      if (Array.isArray(v)) return v.every((x) => scan(x, depth + 1));
      if (typeof v === 'string') {
        const ck = canonicalEmailKey(v);
        return !ck || ck === key;
      }
      if (!v || typeof v !== 'object') return true;
      return Object.entries(v).every(([k, value]) => {
        if (value === undefined) return true;
        const nk = norm(k);
        if (alias.has(nk)) {
          if (value && typeof value === 'object' && !Array.isArray(value)) {
            const vals = Object.entries(value as any)
              .filter(([ik]) => alias.has(norm(ik)) || norm(ik) === 'id')
              .map(([, iv]) => iv);
            return vals.length > 0 &&
              vals.every((iv) => canonicalEmailKey(iv) === key) &&
              scan(value, depth + 1);
          }
          return canonicalEmailKey(value) === key;
        }
        return !containers.has(nk) || scan(value, depth + 1);
      });
    };
    return scan(fullData, 0);
  };
  const rejectStaleOwner = (): boolean => {
    if (ownerStillCurrent()) return false;
    setSuccessMsg(null);
    setErrorMsg('Akun berubah, tindakan cadangan dibatalkan. Buka lagi dari akun yang sedang masuk.');
    return true;
  };

  const handleExportJSON = () => {
    if (rejectStaleOwner()) return;
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(fullData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Portal Uang_Backup_${formatDateToDDMMYYYY_HHMM()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();

    setSuccessMsg('Cadangan JSON lengkap berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleExportCSV = () => {
    if (rejectStaleOwner()) return;
    const txs = fullData.transactions || [];
    // Metadata owner per transaksi akun lain/rusak: jangan dicuci jadi
    // milik akun ini lewat kolom Owner Email hasil ekspor.
    if (txs.some((t: any) => txForeignOwner(t, getCurrentAuthIdentity().key))) {
      setSuccessMsg(null);
      setErrorMsg('Ada transaksi ber-metadata pemilik akun lain, unduhan dibatalkan.');
      return;
    }
    // Nominal korup (NaN/Infinity) dulu tertulis apa adanya ke CSV.
    if (txs.some((t: any) => !Number.isFinite(Number(t?.amount)))) {
      setSuccessMsg(null);
      setErrorMsg('Ada transaksi bernominal rusak, unduhan dibatalkan.');
      return;
    }
    const headers = ['ID', 'Tanggal', 'Penerima/Keterangan', 'Kategori', 'Subkategori', 'Rekening ID', 'Jumlah (IDR)', 'Jenis', 'Status', 'Catatan', 'Owner Email'];
    // Anti formula injection spreadsheet: payee/catatan berawalan
    // =/+/-/@ (dari impor CSV/JSON akun lain) dulu diekspor apa adanya
    // dan dieksekusi sebagai rumus saat dibuka di Excel/Sheets.
    const esc = (v: any) => {
      const raw = String(v ?? '');
      const safe = /^[\t\r ]*[=+\-@|%]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    // Tanggal/jenis/status dulu disisipkan mentah tanpa kutip: nilai
    // berkoma/baris baru/formula dari state korup merusak struktur CSV.
    const rows = txs.map((t: any) =>
      [esc(t.id), esc(t.date), esc(t.payee), esc(t.category), esc(t.subcategory), esc(t.accountId), Number(t.amount), esc(t.type), esc(t.status), esc(t.notes), esc(fullData.ownerEmail)].join(',')
    );
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Portal Uang_SemuaTransaksi_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
    setSuccessMsg('File CSV Google Sheets berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handlePrint = () => {
    if (rejectStaleOwner()) return;
    import('../utils/pdfGenerator').then(({ generatePDF }) => {
      generatePDF('main-app-container', `Portal Uang_Backup_Report_${formatDateToDDMMYYYY_HHMM()}.pdf`);
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    const input = e.target;
    if (rejectStaleOwner()) { input.value = ''; return; }
    if (input.files && input.files[0]) {
      if (input.files[0].size > 25 * 1024 * 1024) {
        setErrorMsg('File cadangan terlalu besar, impor dibatalkan.');
        input.value = '';
        return;
      }
      fileReader.onerror = () => {
        setErrorMsg('Gagal membaca file cadangan. Silakan ulangi.');
        input.value = '';
      };
      fileReader.onabort = () => {
        setErrorMsg('Pembacaan file cadangan dibatalkan.');
        input.value = '';
      };
      fileReader.readAsText(input.files[0], 'UTF-8');
      fileReader.onload = (event) => {
        try {
          if (rejectStaleOwner()) return;
          const parsed = JSON.parse(event.target?.result as string);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
              Array.isArray(parsed.accounts) && Array.isArray(parsed.transactions)) {
            // Impor bisa ditolak pemilik akun: jangan tampilkan sukses
            // palsu dan jangan tutup modal bila data tidak diterapkan.
            if (onImportData(parsed) === false) {
              setErrorMsg('Cadangan ditolak: milik akun lain, akun berubah, atau isi datanya rusak. Tidak ada data yang diganti.');
              return;
            }
            setSuccessMsg('Cadangan berhasil dipulihkan!');
            setTimeout(() => {
              setSuccessMsg(null);
              onClose();
            }, 1500);
          } else {
            setErrorMsg('Struktur file cadangan tidak valid: data akun dan transaksi harus berupa daftar.');
          }
        } catch {
          setErrorMsg('Gagal membaca file JSON. Pastikan file tersebut adalah file cadangan Portal Uang yang benar.');
        } finally {
          input.value = '';
        }
      };
    }
  };

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (rejectStaleOwner()) return;
    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('File tabel terlalu besar, impor dibatalkan.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setErrorMsg('Gagal membaca file tabel. Silakan ulangi.');
    reader.onabort = () => setErrorMsg('Pembacaan file tabel dibatalkan.');
    reader.readAsText(file, 'UTF-8');
    reader.onload = (event) => {
      try {
        if (rejectStaleOwner()) return;
        const rows = parseCSV(String(event.target?.result || ''));
        // Header bisa sesudah judul/metadata pemilik; baris sebelum
        // header bukan transaksi dan metadata owner-nya wajib dicek,
        // bukan membuat header tidak dikenali atau diabaikan diam-diam.
        const headerIdx = csvHeaderIndex(rows);
        if (headerIdx < 0) {
          setErrorMsg('Header CSV tidak dikenali. Wajib ada kolom Tanggal, Jumlah (IDR), dan Jenis.');
          return;
        }
        const dataRows = rows.slice(headerIdx + 1);
        // Cap baris: file 25 MB bisa ratusan ribu baris dan membekukan
        // tab saat dedupe/impor; batas sama daftar impor JSON.
        if (dataRows.length > 100000) { setErrorMsg('File tabel terlalu banyak baris, impor dibatalkan.'); return; }
        if (dataRows.length < 1) { setErrorMsg('File CSV kosong atau hanya berisi header.'); return; }
        const header = rows[headerIdx].map((h) => h.normalize('NFKC').trim().toLowerCase());
        const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
        const idx = {
          id: col('id'), date: col('tanggal', 'date'), payee: col('penerima/keterangan', 'penerima', 'keterangan', 'payee'),
          category: col('kategori', 'category'), subcategory: col('subkategori', 'subcategory'),
          accountId: col('rekening id', 'accountid', 'rekening'), amount: col('jumlah (idr)', 'jumlah', 'amount', 'nominal'),
          type: col('jenis', 'type'), status: col('status'), notes: col('catatan', 'notes'),
        };
        if (idx.date < 0 || idx.amount < 0 || idx.type < 0) {
          setErrorMsg('Header CSV tidak dikenali. Wajib ada kolom Tanggal, Jumlah (IDR), dan Jenis.');
          return;
        }
        // Metadata pemilik di semua posisi: kolom owner (termasuk
        // duplikat), kolom metadata/container JSON, baris metadata
        // sebelum header, dan baris metadata footer/tengah file.
        // Satu saja milik akun lain/rusak = seluruh impor ditolak
        // tanpa data berubah; kolom owner kosong tetap sah (lama).
        const ownerCols = header
          .map((h, i) => (isCSVOwnerHeader(h) ? i : -1))
          .filter((i) => i >= 0);
        const metadataCols = header
          .map((h, i) => (isCSVMetadataHeader(h) ? i : -1))
          .filter((i) => i >= 0);
        const currentKey = getCurrentAuthIdentity().key;
        const foreignOwner = !csvPreambleOwnerOk(rows.slice(0, headerIdx), currentKey) ||
          dataRows.some((r) => {
            // Baris footer/tengah satu sel (JSON metadata, email asing
            // polos, "Metadata: {...}") dulu dilewati sebagai baris
            // tidak valid sementara transaksinya tetap masuk.
            if (r.filter((c) => c.trim() !== '').length === 1 &&
                !csvLooseRowOk(r, currentKey)) return true;
            // Footer multi-sel ber-sinyal metadata pada baris yang
            // bukan transaksi sah (tanggal/jumlah/jenis tidak valid)
            // dulu dilewati sebagai baris invalid. Baris transaksi
            // sah ber-payee email asing tetap data sah.
            const coreOk = !!parseDate(r[idx.date] || '') &&
              Number.isFinite(parseAmount(r[idx.amount] || '')) &&
              parseAmount(r[idx.amount] || '') > 0 &&
              ['income', 'pemasukan', 'masuk', 'expense', 'pengeluaran',
               'keluar', 'transfer', 'sinking_fund']
                .includes((r[idx.type] || '').trim().toLowerCase());
            if (!coreOk && !csvLooseRowOk(r, currentKey)) return true;
            // Metadata eksplisit menyamar di baris transaksi sah
            // (catatan "Owner: lain@x") dulu ikut terimpor sebagai
            // data; payee email asing polos tetap sah.
            if (coreOk && !csvExplicitMetadataOk(r, currentKey, false)) return true;
            const metaOwner = csvMetadataRowOwner(r);
            if (metaOwner !== null) return !csvOwnerCellOk(metaOwner, currentKey, false);
            return ownerCols.some((c) => !csvOwnerCellOk(r[c] || '', currentKey, true)) ||
              metadataCols.some((c) => !csvMetadataCellOk(r[c] || '', currentKey));
          });
        if (!currentKey || foreignOwner) {
          setErrorMsg('File tabel ini milik akun lain, impor dibatalkan tanpa data berubah.');
          return;
        }
        // Header inti duplikat (dua kolom Tanggal/Jumlah/Jenis) ambigu:
        // kolom kedua dulu diam-diam diabaikan.
        const coreNames: Record<string, string[]> = {
          date: ['tanggal', 'date'], amount: ['jumlahidr', 'jumlah', 'amount', 'nominal'],
          type: ['jenis', 'type'], id: ['id'],
          accountId: ['rekeningid', 'accountid', 'rekening'],
          payee: ['penerimaketerangan', 'penerima', 'keterangan', 'payee'],
          category: ['kategori', 'category'],
          subcategory: ['subkategori', 'subcategory'],
          status: ['status'], notes: ['catatan', 'notes'],
        };
        const dupCore = Object.values(coreNames).some((names) =>
          header.filter((h) => names.includes(normCSVKey(h))).length > 1);
        if (dupCore) {
          setErrorMsg('Header CSV duplikat, impor dibatalkan tanpa data berubah.');
          return;
        }
        // Sel berisi di luar jumlah header dulu diam-diam diabaikan:
        // owner/data akun lain bisa diselundupkan di kolom tanpa nama.
        if (dataRows.some((r) => r.length > header.length &&
            r.slice(header.length).some((c) => c.trim() !== ''))) {
          setErrorMsg('File tabel punya kolom tanpa header, impor dibatalkan tanpa data berubah.');
          return;
        }
        const accounts = fullData.accounts || [];
        if (!accounts.length) { setErrorMsg('Belum ada dompet/rekening. Buat dompet dulu sebelum memasukkan file tabel.'); return; }
        const existing = fullData.transactions || [];
        const seenIds = new Set(existing.map((t: any) => t.id));
        const seenKeys = new Set(existing.map(txKey));
        const added: any[] = [];
        let skippedDuplicate = 0, skippedInvalid = 0;
        dataRows.forEach((r, i) => {
          // Baris metadata footer/tengah sudah divalidasi di atas;
          // bukan transaksi dan bukan baris tidak valid.
          if (csvMetadataRowOwner(r) !== null) return;
          if (r.length >= 2 && isCSVMetadataHeader(r[0] || '')) return;
          const filledCells = r.filter((c) => c.trim() !== '');
          if (filledCells.length === 1 &&
              (/^[[{]/.test(filledCells[0].trim()) ||
               csvCellEmails(filledCells[0]).length > 0)) return;
          // Footer multi-sel metadata sah bukan baris invalid.
          const coreValid = !!parseDate(r[idx.date] || '') &&
            parseAmount(r[idx.amount] || '') > 0 &&
            ['income', 'pemasukan', 'masuk', 'expense', 'pengeluaran',
             'keluar', 'transfer', 'sinking_fund']
              .includes((r[idx.type] || '').trim().toLowerCase());
          if (!coreValid && csvLooseMetadataSignal(r)) return;
          const date = parseDate(r[idx.date] || '');
          const amount = parseAmount(r[idx.amount] || '');
          const rawType = (r[idx.type] || '').trim().toLowerCase();
          const type = ['income', 'pemasukan', 'masuk'].includes(rawType) ? 'income'
            : ['expense', 'pengeluaran', 'keluar'].includes(rawType) ? 'expense'
            : ['transfer', 'sinking_fund'].includes(rawType) ? rawType : null;
          if (!date || !amount || !Number.isFinite(amount) || amount > 1e15 || !type) { skippedInvalid++; return; }
          const rawAccount = idx.accountId >= 0 ? (r[idx.accountId] || '').trim() : '';
          const accountId = accounts.some((a: any) => a.id === rawAccount) ? rawAccount : accounts[0].id;
          const rawStatus = idx.status >= 0 ? (r[idx.status] || '').trim().toLowerCase() : '';
          const tx: any = {
            id: (idx.id >= 0 && (r[idx.id] || '').trim().slice(0, 500)) || `tx-csv-${Date.now()}-${i}`,
            date, amount, type, accountId,
            payee: ((idx.payee >= 0 && (r[idx.payee] || '').trim().slice(0, 500)) || 'Masukkan File CSV'),
            category: ((idx.category >= 0 && (r[idx.category] || '').trim().slice(0, 500)) || 'Lainnya'),
            subcategory: idx.subcategory >= 0 ? (r[idx.subcategory] || '').trim().slice(0, 500) || undefined : undefined,
            status: ['cleared', 'pending'].includes(rawStatus) ? rawStatus : 'cleared',
            notes: idx.notes >= 0 ? (r[idx.notes] || '').trim().slice(0, 10000) || undefined : undefined,
          };
          if (seenIds.has(tx.id) || seenKeys.has(txKey(tx))) { skippedDuplicate++; return; }
          seenIds.add(tx.id); seenKeys.add(txKey(tx)); added.push(tx);
        });
        if (existing.length + added.length > 100000) {
          setErrorMsg('Total transaksi melebihi batas impor, file tabel dibatalkan tanpa data berubah.');
          return;
        }
        if (added.length && onImportData({ ownerEmail: getCurrentAuthIdentity().email, transactions: [...existing, ...added] }) === false) {
          setErrorMsg('Akun berubah, impor file tabel dibatalkan.');
          return;
        }
        setErrorMsg(null);
        setSuccessMsg(`Masukkan file tabel selesai: ${added.length} transaksi ditambahkan, ${skippedDuplicate} dobel dilewati, ${skippedInvalid} baris tidak valid dilewati.`);
        setTimeout(() => setSuccessMsg(null), 6000);
      } catch {
        setErrorMsg('Gagal membaca file CSV. Pastikan formatnya sesuai unduh file Portal Uang.');
      }
    };
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
            <h3 className="font-bold text-slate-900 text-base">Cadangan &amp; Pengelolaan Data</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            Portal Uang menyimpan data kamu secara aman di cloud &amp; browser. Kamu tetap bisa mengunduh cadangan file secara berkala di sini.
          </p>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold">{errorMsg}</div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleExportJSON}
              className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Cadangan Lengkap (file cadangan .JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="w-full py-3 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-2 border border-emerald-200 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Unduh File Tabel Google Sheets (.CSV)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>Cetak / Simpan Laporan PDF</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-[#2563EB]" />
              <span>Pulihkan Cadangan (file cadangan .JSON)</span>
            </button>
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".json" className="hidden" tabIndex={-1} aria-label="Pilih file cadangan (.JSON)" />

            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Masukkan Transaksi (.CSV)</span>
            </button>
            <input type="file" ref={csvInputRef} onChange={handleCSVUpload} accept=".csv,text/csv" className="hidden" tabIndex={-1} aria-label="Pilih file transaksi (.CSV)" />

            <button
              type="button"
              onClick={() => {
                if (rejectStaleOwner()) return;
                onResetData();
                onClose();
              }}
              className="w-full py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center justify-center gap-2 border border-rose-200 transition-colors mt-3"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Hapus &amp; Reset Semua Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
