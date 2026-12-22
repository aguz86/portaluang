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
// Homoglyph Cyrillic/Greek/Latin-1 dulu lolos semua bentuk owner:
// "аdmin bo santoso" (а Cyrillic), "оwner budi" (ο Greek),
// "admin bо santoso", "{\"οwner\":\"Budi\"}". Dipetakan ke Latin
// untuk pengenalan kunci/nama; varian separator di bawah menangani
// huruf skrip lain yang dipakai murni sebagai pemisah.
const CSV_CONFUSABLES: Record<string, string> = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y',
  'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'һ': 'h', 'ԁ': 'd',
  'в': 'b', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'А': 'A',
  'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O',
  'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'І': 'I', 'Ј': 'J',
  'Ѕ': 'S', 'α': 'a', 'β': 'b', 'ε': 'e', 'ι': 'i', 'κ': 'k',
  'μ': 'u', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u',
  'χ': 'x', 'ω': 'w', 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Η': 'H',
  'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P',
  'Τ': 'T', 'Χ': 'X', 'Ζ': 'Z', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe',
  'ø': 'o', 'đ': 'd', 'ł': 'l', 'þ': 'th', 'Æ': 'AE', 'Œ': 'OE',
  'Ø': 'O', 'Đ': 'D', 'Ł': 'L', 'Þ': 'TH',
  // Small-caps/IPA/modifier/letterlike dulu lolos: "ᴀdmin bo",
  // "ᴏwner budi", "ɑdmin bo", "ℯmail budi", "user ɪndra".
  'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f',
  'ɢ': 'g', 'ʜ': 'h', 'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l',
  'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p', 'ꞯ': 'q', 'ʀ': 'r',
  'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y',
  'ᴢ': 'z', 'ɑ': 'a', 'ɐ': 'a', 'ɒ': 'a', 'ɓ': 'b', 'ɔ': 'c',
  'ɗ': 'd', 'ə': 'e', 'ɛ': 'e', 'ɡ': 'g', 'ɦ': 'h', 'ɱ': 'm',
  'ɳ': 'n', 'ŋ': 'n', 'ɵ': 'o', 'ɾ': 'r', 'ʂ': 's', 'ʋ': 'v',
  'ʌ': 'v', 'ʐ': 'z', 'ʑ': 'z', 'ᵃ': 'a', 'ᵇ': 'b',
  'ᶜ': 'c', 'ᵈ': 'd', 'ᵉ': 'e', 'ᶠ': 'f', 'ᵍ': 'g', 'ʰ': 'h',
  'ⁱ': 'i', 'ʲ': 'j', 'ᵏ': 'k', 'ˡ': 'l', 'ᵐ': 'm', 'ⁿ': 'n',
  'ᵒ': 'o', 'ᵖ': 'p', 'ʳ': 'r', 'ˢ': 's', 'ᵗ': 't', 'ᵘ': 'u',
  'ᵛ': 'v', 'ʷ': 'w', 'ˣ': 'x', 'ʸ': 'y', 'ᶻ': 'z', 'ℯ': 'e',
  '℮': 'e', 'ℴ': 'o', 'ℓ': 'l', '℘': 'p', 'ℜ': 'r', 'ℑ': 'i',
  'ℭ': 'c', 'ℨ': 'z', 'ª': 'a', 'º': 'o', 'ϲ': 'c', 'ϳ': 'j',
  'Ϲ': 'C', 'Ϻ': 'M', 'Ͻ': 'C', 'ϐ': 'b', 'ϕ': 'o', 'ϰ': 'k',
  'ϱ': 'p', 'ϵ': 'e', 'є': 'e', 'ї': 'i', 'ґ': 'g', 'э': 'e',
  'я': 'r', 'ь': 'b', 'ѵ': 'v', 'ѡ': 'w', 'ҏ': 'p', 'қ': 'k',
  'ң': 'n', 'ү': 'y', 'ұ': 'y', 'ә': 'e', 'ө': 'o', 'ҫ': 'c',
  'ҭ': 't', 'ҽ': 'e', 'ӏ': 'l', 'ӑ': 'a', 'ӗ': 'e', 'ӟ': 'z',
  'ӧ': 'o', 'ӯ': 'y', 'ӱ': 'y', 'ӳ': 'y', 'ԝ': 'w',
  // Armenian/Cherokee/Lisu/Georgian lookalike dulu lolos:
  // "օwner budi", "աdmin bo", "Ꭺdmin bo", "ꓮdmin bo".
  'ա': 'a', 'բ': 'b', 'գ': 'g', 'դ': 'd', 'ե': 'e', 'ը': 'e',
  'թ': 't', 'ժ': 'j', 'ի': 'i', 'լ': 'l', 'խ': 'x', 'կ': 'k',
  'հ': 'h', 'մ': 'm', 'յ': 'y', 'ն': 'n', 'շ': 's', 'ո': 'o',
  'չ': 'c', 'պ': 'p', 'ռ': 'r', 'ս': 'u', 'վ': 'v', 'տ': 't',
  'ր': 'r', 'ց': 'c', 'ւ': 'u', 'փ': 'p', 'ք': 'q', 'օ': 'o',
  'ֆ': 'f', 'Ա': 'A', 'Բ': 'B', 'Գ': 'G', 'Դ': 'D', 'Ե': 'E',
  'Ի': 'I', 'Լ': 'L', 'Խ': 'X', 'Կ': 'K', 'Հ': 'H', 'Մ': 'M',
  'Յ': 'Y', 'Ն': 'N', 'Շ': 'S', 'Ո': 'O', 'Պ': 'P', 'Ռ': 'R',
  'Ս': 'U', 'Վ': 'V', 'Տ': 'T', 'Ր': 'R', 'Ց': 'C', 'Փ': 'P',
  'Ք': 'Q', 'Օ': 'O', 'Ֆ': 'F', 'Ꭺ': 'A', 'Ꭰ': 'D', 'Ꭼ': 'E',
  'Ꮋ': 'H', 'Ꭵ': 'i', 'Ꭲ': 'T', 'Ꭱ': 'R', 'Ᏼ': 'B', 'Ꮯ': 'C',
  'Ꮪ': 'S', 'Ꮐ': 'G', 'Ꮖ': 'Q', 'Ᏸ': 'b', 'ᏸ': 'p', 'ᏹ': 'p',
  'ꓮ': 'A', 'ꓐ': 'B', 'ꓚ': 'C', 'ꓓ': 'D', 'ꓰ': 'E', 'ꓖ': 'G',
  'ꓧ': 'H', 'ꓲ': 'I', 'ꓗ': 'K', 'ꓡ': 'L', 'ꓟ': 'M', 'ꓠ': 'N',
  'ꓳ': 'O', 'ꓑ': 'P', 'ꓣ': 'R', 'ꓢ': 'S', 'ꓔ': 'T', 'ꓴ': 'U',
  'ꓦ': 'V', 'ꓪ': 'W', 'ꓫ': 'X', 'ꓬ': 'Y', 'ꭰ': 'a', 'ꭱ': 'r',
  'ꭲ': 't', 'ꭳ': 's', 'ꭴ': 'u', 'ꭵ': 'v', 'ꭶ': 'w', 'ꭷ': 'x',
  'ꭸ': 'y', 'ꭹ': 'z', 'ა': 'a', 'ე': 'e', 'ი': 'i', 'ო': 'o',
  'უ': 'u', 'Ⴀ': 'A', 'Ⴄ': 'E', 'Ⴈ': 'I', 'Ⴍ': 'O', 'Ⴓ': 'U',
  // IPA/Latin-extended lookalike sisa dulu lolos: "Ɩd bo",
  // "ʃurel bo", "ɞwner budi", "ꭺdmin bo", "ɯy budi", "ʈim bo".
  'Ɩ': 'i', 'ɩ': 'i', 'ʅ': 'l', 'ʃ': 's', 'ƹ': 'e', 'ɞ': 'o',
  'ꭺ': 'a', 'ʚ': 'o', 'ƍ': 'e', 'ɯ': 'm', 'ɰ': 'm', 'ʈ': 't',
  'ɬ': 't', 'ƒ': 'f', 'ƀ': 'b', 'Ƃ': 'B', 'Ƅ': 'b', 'Ɔ': 'O',
  'Ƈ': 'C', 'ƈ': 'c', 'Ɖ': 'D', 'Ɗ': 'D', 'Ƌ': 'D', 'ƌ': 'd',
  'Ɛ': 'E', 'Ƒ': 'F', 'Ɠ': 'G', 'Ɣ': 'Y', 'ƕ': 'h', 'Ɨ': 'I',
  'Ƙ': 'K', 'ƙ': 'k', 'ƚ': 'l', 'Ɯ': 'M', 'Ɲ': 'N', 'ƞ': 'n',
  'Ɵ': 'O', 'Ơ': 'O', 'ơ': 'o', 'Ƥ': 'P', 'ƥ': 'p', 'Ʀ': 'R',
  'Ƨ': 'S', 'ƨ': 's', 'Ʃ': 'S', 'ƪ': 's', 'ƫ': 't', 'Ƭ': 'T',
  'ƭ': 't', 'Ʈ': 'T', 'Ư': 'U', 'ư': 'u', 'Ʊ': 'U', 'Ʋ': 'V',
  'Ƴ': 'Y', 'ƴ': 'y', 'Ƶ': 'Z', 'ƶ': 'z', 'Ʒ': 'Z', 'Ƹ': 'Z',
  'ƺ': 'z', 'ƻ': 'z', 'Ƽ': 's', 'ƽ': 's', 'ƾ': 's', 'ƿ': 'p',
  'ǂ': 't', 'ǃ': 'l', 'ʁ': 'r',
  'ʄ': 'f', 'ʇ': 't', 'ʉ': 'u', 'ʊ': 'u',
  'ʍ': 'w', 'ʎ': 'y', 
  'ʒ': 'z', 'ʔ': 'c', 'ʕ': 'c', 'ʖ': 'c', 'ʗ': 'c', 'ʘ': 'o',
  'ʛ': 'g', 'ʝ': 'j', 'ʞ': 'k',
  'ʠ': 'q', 'ʡ': 'c', 'ʢ': 'c', 'ʣ': 'd', 'ʤ': 'd',
  'ʥ': 'd', 'ʦ': 't', 'ʧ': 't', 'ʨ': 't', 'ʩ': 'f', 'ʪ': 'l',
  'ʫ': 'l', 'ʬ': 'w', 'ʭ': 'w', 'ʮ': 'h', 'ʯ': 'h',
  // IPA sisa + Lambda dulu lolos: "ɕustomer bo", "ɘmail bo",
  // "ɠrup bo", "ɨd bo", "ɫogin bo", "ɲama bo", "ʆurel bo",
  // "Λdmin bo".
  'ɕ': 'c', 'ɖ': 'd', 'ɘ': 'e', 'ɚ': 'e', 'ɜ': 'e', 'ɝ': 'e',
  'ɟ': 'j', 'ɠ': 'g', 'ɢ': 'g', 'ɣ': 'y', 'ɤ': 'y', 'ɥ': 'h',
  'ɧ': 'h', 'ɨ': 'i', 'ɫ': 'l', 'ɭ': 'l', 'ɮ': 'l', 'ɲ': 'n',
  'ɷ': 'w', 'ɸ': 'o', 'ɹ': 'r', 'ɺ': 'r', 'ɻ': 'r', 'ɼ': 'r',
  'ɽ': 'r', 'ɿ': 'r', 'ʆ': 's', 'ʓ': 'z', 'ʏ': 'y', 'Ʌ': 'a',
  'Ʉ': 'u', 'Ƀ': 'b', 'Ɇ': 'e', 'ɇ': 'e', 'Ɉ': 'j', 'ɉ': 'j',
  'Ɋ': 'q', 'ɋ': 'q', 'Ɍ': 'r', 'ɍ': 'r', 'Ɏ': 'y', 'ɏ': 'y',
  'Λ': 'A' };
const csvMapConfusables = (v: string): string =>
  v.replace(/[^\x00-\x7F]/g, (c) => CSV_CONFUSABLES[c] ?? c);
// Dua varian pemeriksaan owner: (A) homoglyph dipetakan ke Latin,
// (B) semua non-ASCII (huruf skrip lain α/ж/的/あ/한/א, emoji,
// simbol) dianggap separator spasi. Varian B menutup separator
// huruf skrip lain yang lolos kelas \p{L} v42: "adminαbo santoso",
// "admin bo的santoso", "myαbudi santoso", "ownerαbudi",
// "budiαowner". Mark gabungan di luar U+0300-036F (VS16/keycap/
// enclosing), format tak terlihat (bidi/tag/ZWJ) dan private-use
// dibuang dulu: "admin b\ufe0fo santoso", "bud\ufe0fi owner",
// "budi own\ufe0fer" dulu lolos. Digit di antara huruf adalah
// separator ("admin bo1santoso", keycap "bo1\ufe0f\u20e3santoso")
// sekaligus memperbaiki tertolak palsu v42 "file1name"/
// "order1id"/"admin2toko bersama"/"user2friendly" menjadi frasa
// biasa yang memang dikecualikan.
const csvOwnerVariants = (v: string): string[] => {
  const base = v.normalize('NFKC').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/\p{Cf}/gu, '');
  const digitSep = (t: string) =>
    t.replace(/([A-Za-z])\d+(?=[A-Za-z])/g, '$1 ');
  const mappedRaw = csvMapConfusables(base).replace(/\p{Co}/gu, '');
  const mapped = digitSep(mappedRaw);
  const spaced = digitSep(base.replace(/[^\x20-\x7E]/g, ' '));
  // Invisible di antara nama ("admin bo\u{e0100}santoso",
  // "admin bo\u202esantoso") kalau dibuang menyambung jadi satu
  // kata panjang dan lolos; varian ketiga menjadikannya spasi.
  // Mark aksen biasa tetap dibuang agar "admin tökö bersama"
  // tidak tertolak palsu.
  const spacedInvisible = digitSep(v.normalize('NFKC').normalize('NFD')
    .replace(/[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\p{Me}]/gu, ' ')
    .replace(/\p{M}/gu, '').replace(/[^\x20-\x7E]/g, ' '));
  // Leet + homoglyph multi-huruf dulu lolos utuh: "0wner budi",
  // "adm1n bo", "us3r budi", "p3milik budi", "adrnin bo" (rn->m),
  // "ovvner budi" (vv->w), "budi0wner". Dekode hanya token yang
  // hasil dekodenya kunci owner (persis/awalan/ekoran) DAN digit/
  // pasangan hurufnya berada di dalam bagian kunci, agar frasa
  // sah v43 "admin2toko bersama"/"file1name"/"order1id"/
  // "user2friendly"/"my2data pribadi" tidak tertolak palsu.
  const leetKeys = ['owneremail', 'pemilikemail', 'emailpemilik',
    'accountemail', 'useremail', 'namapemilik', 'atasnama',
    'pengguna', 'pelanggan', 'customer', 'username', 'operator',
    'pengelola', 'pemilik', 'nasabah', 'author', 'creator',
    'member', 'client', 'surel', 'holder', 'petugas', 'admin',
    'owner', 'email', 'akun', 'nama', 'user', 'milik', 'my',
    'me', 'tim', 'id', 'account', 'staff', 'pegawai', 'karyawan',
    'kontak', 'contact', 'profil', 'profile', 'tenant', 'workspace',
    'name', 'login', 'team', 'group', 'grup', 'orang', 'mitra',
    'agen', 'agent', 'vendor', 'partner', 'merchant', 'keluarga',
    'pribadi', 'identitas', 'identity', 'perwakilan', 'subscriber',
    'pendaftar', 'penerima', 'pembayar', 'pengirim', 'penjual',
    'pembeli', 'uid', 'metadata'];
  // Leet simbol + gabungan dulu lolos utuh: "@dmin bo", "u$er bo",
  // "!d bo", "+im bo", "€mail bo", "0vvner budi" (digit+vv),
  // "adrn1n bo" (rn+digit), "@dm1n bo". Kandidat dekode kini
  // komposisional (simbol -> digit -> rn/vv/cl -> tukar i/l),
  // tetap hanya diterima bila hasil dekode kunci owner dan
  // karakter yang berubah berada di dalam rentang kunci, agar
  // "admin2toko"/"file1name"/"user2friendly" tetap sah.
  const SYM = /[0-9@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩~]/;
  const decodeToken = (tok: string): string => {
    const low = tok.toLowerCase();
    if (!SYM.test(low) && !/rn|vv|cl|[il]/.test(low)) return tok;
    let cands = new Set<string>([low]);
    const step = (fn: (t: string) => string[]) => {
      const next = new Set<string>();
      for (const c of cands) for (const r of fn(c)) next.add(r);
      cands = next;
    };
    // Simbol leet tunggal sisa dulu lolos utuh: "^dmin bo",
    // "§taff bo", "†im bo", "(ustomer bo", "∅wner budi",
    // "adm¦n bo", "=mail bo", "#older bo", "₽rofil bo",
    // "₩orkspace bo", "∪ser bo", "∨endor bo", "∩ama bo".
    step((t) => ['i', 'l'].map((one) => t
      .replace(/[@^∀₳]/g, 'a').replace(/[♭₿]/g, 'b')
      .replace(/[∁⊂©([\{<₵¢]/g, 'c').replace(/[=∃€]/g, 'e')
      .replace(/[#♯]/g, 'h').replace(/[£₾]/g, 'l')
      .replace(/₭/g, 'k').replace(/[₼♏]/g, 'm')
      .replace(/[₦∩⋂]/g, 'n')
      .replace(/[∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚]/g, 'o')
      .replace(/[¶℗₽₱]/g, 'p').replace(/[®℞]/g, 'r')
      .replace(/[$§∫~]/g, 's').replace(/[+†‡₮₸₺]/g, 't')
      .replace(/[∪⋃⊔]/g, 'u').replace(/[∨⋁]/g, 'v')
      .replace(/₩/g, 'w').replace(/¥/g, 'y')
      .replace(/[!|¦│┃¡❘❙❚╎┆┇┊┋╏║]/g, one)));
    step((t) => ['i', 'l'].map((one) => t
      .replace(/0/g, 'o').replace(/1/g, one).replace(/3/g, 'e')
      .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
      .replace(/8/g, 'b').replace(/9/g, 'g').replace(/6/g, 'g')
      .replace(/2/g, 'z')));
    step((t) => [t, t.replace(/rn/g, 'm').replace(/vv/g, 'w')
      .replace(/cl/g, 'd')]);
    step((t) => [t, t.replace(/l/g, '\u0001').replace(/i/g, 'l')
      .replace(/\u0001/g, 'i')]);
    for (const cand of cands) {
      if (cand === low || /[^a-z]/.test(cand)) continue;
      for (const k of leetKeys) {
        const at = cand === k ? 0
          : cand.startsWith(k) && cand.length - k.length >= 2 ? 0
          : cand.endsWith(k) && cand.length - k.length >= 2
            ? cand.length - k.length : -1;
        if (at < 0) continue;
        const shrink = low.length - cand.length;
        const hit = [...low].some((c, i) =>
          (SYM.test(c) ||
            /^(?:rn|vv|cl)/.test(low.slice(i)) ||
            (c === 'i' || c === 'l')) &&
          i >= at && i < at + k.length + shrink &&
          // Tukar i/l saja tidak cukup bila hurufnya memang i/l
          // asli kunci ("admin" polos tidak berubah jadi kunci
          // lain); digit/simbol/pasangan selalu hit.
          (SYM.test(c) ||
            /^(?:rn|vv|cl)/.test(low.slice(i)) ||
            cand[i - (i > at + k.length ? shrink : 0)] !== c));
        if (hit) return cand;
      }
    }
    return tok;
  };
  // Rangkaian simbol leet dulu lolos utuh: "|-|older bo",
  // "|_|ser bo", "|<ontak bo", "|_ogin bo", "|*rofil bo",
  // "c|2eator bo", "mem|3er bo", "sta|=|= bo", "a|)min bo",
  // "\/endor bo", "\/\/orkspace bo", "/\/\itra bo",
  // "|\/|itra bo", "|\|ama bo", "/\dmin bo". Chunk hanya
  // diganti bila hasil dekodenya kunci owner (persis/awalan/
  // ekoran) dan rangkaiannya di dalam rentang kunci, agar
  // "file\/name"/"order\/id"/"|-|arga €100" tetap sah.
  // Rangkaian sisa dulu lolos utuh: "/-\dmin", "[-]older",
  // ")-(older", "|~|older", "a|]min", "mem|8er", "|>rofil",
  // "c|^eator" (| ^=p/r ambigu), "()wner"/"[]wner"/"{}wner"/
  // "<>wner", "(_)+rup", "|{ontak"/"|(ontak", "(\/)itra"/
  // "[\/]itra"/"|v|itra", "/\/ama"/"|\/ama"/"(\)ama"/"[\]ama",
  // "(_)ser"/"[_]ser"/"{_}ser", "s-|-aff", "[-mail",
  // "sta|==|==", "kar\|/awan", varian glyph "¦-¦older"/
  // "│-│older"/"|–|older"/"╲╱endor"/"⧵∕endor" dan berjarak
  // "| _ |ser"/"\ /endor"/"/ \dmin".
  // Rangkaian sisa v48 dulu lolos utuh: "adm][n"/"][d"/"][im"
  // (][ ambigu i/t), "|__ogin", "^^itra"/"/V\itra"/"|\/\|itra",
  // "C-rup"/"(-rup", "|+|older"/")(older"/"}{older"/"|=|older"/
  // "|#|older"/"|*|older"/"|_|older" (|_| ambigu u/h), "/<ontak"/
  // "\<ontak", "|/endor", "mem13er", "|orofil"/"|°rofil"/"|0rofil",
  // "c|?eator"/"c|~eator", "\_/ser"/"|_\ser", "al>min",
  // "|\/\/orkspace", glyph "⌃⌃itra"/"│__ogin"/"C−rup"/"／<ontak"
  // dan berjarak "] [d"/"| _ _ ogin"/"^ ^itra"/"| + |older"/
  // "C - rup"/"| o rofil".
  // Rangkaian sisa v49 dulu lolos utuh: "mem]3er", "\_|ser"/
  // "|_/ser"/"|__|ser"/"[__]ser"/"|___|older", "|--|older"/
  // "|~~|older"/"|+++|older"/"|###|older"/"|***|older"/
  // "sta|==|"/"|===|older", "|^^|itra"/"^^^itra", "|><|older"/
  // "|><|ontak" (|><| ambigu h/k), "><ontak"/"|Contak",
  // "|/\|itra"/"\/\itra"/"//\itra"/"|//|itra", "/\/\/orkspace",
  // "|<<ontak"/"|>>rofil"/"<<ustomer"/">>rofil", "|\/itra"
  // (|\/ ambigu n/m), glyph "∣-∣older"/"⧸<ontak"/"∧∧itra"/
  // "C⁃rup"/"∟ogin"/"⌈ustomer"/"⊏rofil"/"∈mail"/"⊙wner"
  // dan berjarak "^^ itra"/"C- rup"/"\/ endor"/"adm ][ n".
  // Rangkaian sisa v51 dulu lolos utuh: urutan alternasi
  // "\\/\\/orkspace"/"|\\/\\/itra" tertelan "\\/\\"/"|/"
  // lebih dulu, "|++|older"/"|##|older"/"|..|older"/
  // "|::|older"/"|;;|older", "><|older"/"> <|ontak"
  // (><| ambigu h/k), "1<ontak"/"|<|ontak", "^^^^itra"/
  // "|^^^|itra", "^^ama"/"|\\/|ama" (^^ dan |\\/| ambigu
  // m/n), "\\/\\/endor" (\\/\\/ ambigu v/w), "|v|orkspace"/
  // "|\\/\\/itra" (ambigu m/w), "c|>eator"/"a|>min"/
  // "|>rofil" (|> ambigu p/r/d), "c|*eator" (|* ambigu p/r),
  // "|<<ustomer" (|<< ambigu k/c), glyph box "├-┤older"/
  // "┌─┐wner"/"└─┘ser"/"┬im", panah "↑im"/"→im", lingkaran
  // "⊗wner"/"⚫wner", "‹ustomer"/"›rofil"/"⟨⟩wner",
  // "⊃ustomer", "∊mail", "⌋ogin"/"└ogin", "/--\\dmin",
  // "a])min", "C_rup"/"(_,rup", "|=-mail", "~taff".
  const seqMap: Record<string, string> = {
    "|\\/\\/": "\u000b", "|\\/\\|": "m", "/V\\": "m", "/v\\": "m", "^^": "\u0009", "][": "\u0002", "|__": "l", "|+|": "h", "|=|": "\u0004", "|#|": "h", "|*|": "h", ")(": "h", "}{": "h", "C-": "g", "(-": "g", "[-[": "g", "/<": "k", "\\<": "k", "|/": "v", "13": "b", "|o": "p", "|°": "p", "|0": "p", "|?": "r", "|~": "r", "\\_/": "u", "|_\\": "u", "l>": "d", "c-": "g", "-/": "y", "|--": "l", "|D": "p", "|d": "p",
    '|\\/\\/|': '\u000b', '(\\/)': 'm', '[\\/]': 'm', '(_)+': 'g',
    '(_-': 'g', '[-]': 'h', ')-(': 'h', '|~|': 'h', '}-{': 'h',
    ']-[': 'h', '/-\\': 'a', '/_\\': 'a', '|-|': 'h', '|_|': '\u0003',
    '\\/\\/': '\u000c', '/\\/\\': 'm', '|\\/|': '\u000f', '|\\|': 'n',
    '(_)': 'u', '[_]': 'u', '{_}': 'u', '()': 'o', '[]': 'o',
    '{}': 'o', '<>': 'o', '|v|': '\u000b', '\\|/': 'y', '-|-': 't',
    '|==': 'f', '[-': 'e', '/\\/': 'n', '|\\/': '\u0006', '(\\)':'n',
    '[\\]': 'n', "'/": 'y', '|<': 'k', '|_': 'l', '|*': '\u0008',
    '|2': 'r', '|3': 'b', '|8': 'b', '|=': 'f', '|)': 'd',
    '|]': 'd', '|}': 'd', '[)': 'd', '|{': 'k', '|(': 'k',
    '|>': '\u0007', '\\/': 'v', '/\\': 'a',
    ']3': 'b', '\\_|': 'u', '|_/': 'u', '|__|': '\u0003',
    '[__]': 'u', '{__}': 'u', '(__)': 'u', '|___|': '\u0003',
    '[___]': 'u', '{___}': 'u', '(___)': 'u', '|--|': 'h',
    '|---|': 'h', '|~~|': 'h', '|~~~|': 'h', '|+++|': 'h',
    '|###|': 'h', '|***|': 'h', '|==|': '\u0004', '|===|': '\u0004',
    '|^^|': '\u0009', '|^^': '\u0009', '^^|': '\u0009', '^^^': 'm',
    '|><|': '\u0005', '><': 'k', '|><': 'k', '|C': 'k', '|c': 'k',
    '|/\\|': 'm', '\\/\\': 'm', '//\\': 'm', '|//|': 'm',
    '/\\/\\/': '\u000b', '|<<|': '\u000e', '|>>|': 'p', '|<<': '\u000e',
    '|>>': 'p', '<<': 'c', '>>': 'p', '|++|': 'h', '|##|': 'h', '|..|': 'h', '|::|': 'h', '|;;|': 'h', '||': 'h', '><|': '\u0005', '|<|': 'k', '1<': 'k', '^^^^': 'm', '|^^^|': 'm', '^^^|': 'm', '|^^^': 'm', '/--\\': 'a', '])': 'd', '|=-': 'e', 'C_': 'g', 'c_': 'g', '(_,': 'g', '(<': 'c', '\\/\\/\\/': '\u000b', '(-)': 'o', '{-}': 'o', '<->': 'o', '>': 'p' };
  const seqSrc = String.raw`\|\+\+\||\|##\||\|\.\.\||\|::\||\|;;\||\|\\/\\/\\\||\|\\/\\/|\|/\\\||\|\\/\\\||\\/\\/\\/|\/\\/\\/|\|//\||\\/\\/|\/\\\/|\\/\\|><\||\|<\||1<|\^\^\^\^|\|\^\^\^\||/--\\|\]\)|\|=-|C_|c_|\(_,|\(<|\|\||\|\+\+\+\||\|###\||\|\*\*\*\||\|~~~\||\|---\||\|===\||\|___\||\[___\]|\{___\}|\(___\)|\|__\||\[__\]|\{__\}|\(__\)|\|><\||\|<<\||\|>>\||\|==\||\|--\||\|~~\||\|\^\^\||/\\/\\/|\|/\\\||\|//\||\^\^\^|\|\^\^|\^\^\||\\_\||\|_/|\]3|><|\|><|\|C|\|c|\\/\\|//\\|\|<<|\|>>|<<|>>|\|d|\|\-\-|\|D|c\-|\-/|\|\\/\\/|\|\\/\\\||/V\\|/v\\|\^\^|\]\[|\|__|\|\+\||\|=\||\|\#\||\|\*\||\)\(|\}\{|C\-|\(\-|\[\-\[|/<|\\<|\|/|13|\|o|\|°|\|0|\|\?|\\_/|\|_\\|l>|\|\\\/\\\/\||\(\\\/\)|\[\\\/\]|\(_\)\+|\(_\-|\[-\]|\)-\(|\|~\||\|~|\}-\{|\]-\[|\/-\\|\/_\\|\|\-\||\|_\||\\\/\\\/|\/\\\/\\|\|\\\/\||\|\\\||\(_\)|\[_\]|\{_\}|\(\)|\[\]|\{\}|<>|\|v\||\\\|/|\-\|-|\|==|\[-|\/\\\/|\|\\\/|\(\\\)|\[\\\]|'\/|\|\^|\|<|\|_|\|\*|\|2|\|3|\|8|\|=|\|\)|\|\]|\|\}|\[\)|\|\{|\|\(|\|>|\\\/|\/\\|>`;
  const seqNorm = mappedRaw.replace(/\\{2,}/g, '\\')
    .replace(/[┌╔][─═][┐╗]/g, '()').replace(/[└╚][─═][┘╝]/g, '(_)')
    .replace(/[├╟╠][─═-]?[┤╢╣]/g, '|-|')
    .replace(/[¦│┃ǀǁ❘❙❚╎┆┇┊┋╏║∣∥⏐⦀⎪⎮∤├┤╟╢╠╣]/g, '|')
    .replace(/[‐‑–—−―⁃⸺⸻─═]/g, '-').replace(/[⌃∧ˆ˄⋀]/g, '^')
    .replace(/[∕⁄╱⧸]/g, '/')
    .replace(/[⧵╲⧹]/g, '\\').replace(/╳/g, '><')
    .replace(/[∟⌊⌋└╚]/g, 'l').replace(/[⌈⊃⊇⊆⊄⊅]/g, 'c')
    .replace(/[⊏⊐]/g, 'p').replace(/[∈∋∊∌]/g, 'e')
    .replace(/[⊙☺♡♥⊗⊕⊖⊚⊛⊜⊝☉◐◑⚫]/g, 'o')
    .replace(/[┬┴┼╬╦╩↑↓→←↔⇑⇓⇒⇐]/g, 't')
    .replace(/[⟨«‹]/g, '<').replace(/[⟩»›]/g, '>')
    .replace(/([|/\\\-_<>()\[\]{}~?+#*°^])\s+(?=[|/\\\-_<>()\[\]{}~?+#*°^])/g, '$1')
    .replace(/([|/\\\-_<>()\[\]{}~?+#*°^])\s+(?=[|/\\\-_<>()\[\]{}~?+#*°^])/g, '$1')
    .replace(/\|\s+(?=o)/g, '|').replace(/\bC\s+-\s+(?=[rg])/g, 'C-')
    .replace(/\bC\s+(?=-[rg])/g, 'C')
    .replace(/\|(?=\]\[)/g, '').replace(/\|__\s+/g, '|__')
    // Rangkaian berjarak dari sisa kunci dulu lolos footer:
    // "^^ itra bo", "C- rup bo", "\/ endor bo", "/\ dmin bo",
    // "adm ][ n bo", "|_| ser bo". Rapat hanya rangkaian+huruf
    // dan huruf+rangkaian; chunk tetap hanya diganti bila hasil
    // dekode kunci owner, jadi "^^ halo"/"file \/ name" sah.
    .replace(new RegExp(`(${seqSrc})\\s+(?=[A-Za-z])`, 'g'), '$1')
    .replace(new RegExp(`([A-Za-z])\\s+(?=(?:${seqSrc}))`, 'g'), '$1')
    .replace(new RegExp(`(${seqSrc})\\s+(?=[A-Za-z])`, 'g'), '$1');
  const seqDecoded = seqNorm.replace(
    new RegExp(`(?:${seqSrc}|[A-Za-z0-9@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩~\\]}>\\-?'])+`, 'g'),
    (chunk) => {
      const seqAt = [...chunk.matchAll(new RegExp(seqSrc, 'g'))]
        .map((m) => m.index ?? 0);
      if (!seqAt.length) return chunk;
      const base = chunk.replace(
        new RegExp(seqSrc, 'g'), (sq) => seqMap[sq] ?? sq);
      const dims: [RegExp, string[]][] = [
        [/\|\^/g, ['p', 'r']], [/\u0002/g, ['i', 't']],
        [/\u0003/g, ['u', 'h']], [/\u0004=?/g, ['h', 'ff']],
        [/\u0005/g, ['h', 'k']], [/\u0006/g, ['n', 'm']],
        [/\u0007/g, ['p', 'r', 'd']], [/\u0008/g, ['p', 'r']],
        [/\u0009/g, ['m', 'n']], [/\u000b/g, ['m', 'w']],
        [/\u000c/g, ['v', 'w']], [/\u000e/g, ['k', 'c']],
        [/\u000f/g, ['m', 'n']]];
      const lows = [...new Set(dims
        .filter(([re]) => re.test(base))
        .reduce<string[]>((acc, [re, opts]) =>
          acc.flatMap((t) => opts.map((o) => t.replace(re, o))), [base]))]
        .map((s) => decodeToken(s).toLowerCase());
      for (const low of lows) {
        for (const k of leetKeys) {
          const at = low === k ? 0
            : low.startsWith(k) && low.length - k.length >= 2 ? 0
            : low.endsWith(k) && low.length - k.length >= 2
              ? low.length - k.length : -1;
          if (at < 0) continue;
          const shrink = chunk.length - low.length;
          if (seqAt.some((i) => i >= at && i < at + k.length + shrink)) {
            return low;
          }
        }
      }
      return chunk;
    });
  const leet = digitSep(seqDecoded.replace(
    /[A-Za-z0-9@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩~]+/g, decodeToken));
  return [...new Set([mapped, spaced, spacedInvisible, leet])];
};
const normCSVKey = (h: string): string => {
  const raw = csvMapConfusables(h.normalize('NFKC').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/\p{Cf}/gu, ''))
    .replace(/[┌╔][─═][┐╗]/g, '()').replace(/[└╚][─═][┘╝]/g, '(_)')
    .replace(/[├╟╠][─═-]?[┤╢╣]/g, '|-|')
    .replace(/[¦│┃ǀǁ❘❙❚╎┆┇┊┋╏║∣∥⏐⦀⎪⎮∤├┤╟╢╠╣]/g, '|')
    .replace(/[‐‑–—−―⁃⸺⸻─═]/g, '-').replace(/[⌃∧ˆ˄⋀]/g, '^')
    .replace(/[∕⁄╱⧸]/g, '/')
    .replace(/[⧵╲⧹]/g, '\\').replace(/╳/g, '><')
    .replace(/[∟⌊⌋└╚]/g, 'l').replace(/[⌈⊃⊇⊆⊄⊅]/g, 'c')
    .replace(/[⊏⊐]/g, 'p').replace(/[∈∋∊∌]/g, 'e')
    .replace(/[⊙☺♡♥⊗⊕⊖⊚⊛⊜⊝☉◐◑⚫]/g, 'o')
    .replace(/[┬┴┼╬╦╩↑↓→←↔⇑⇓⇒⇐]/g, 't')
    .replace(/[⟨«‹]/g, '<').replace(/[⟩»›]/g, '>').replace(/\\{2,}/g, '\\')
    .replace(/\|(?=\]\[)/g, '')
    .toLowerCase().replace(/[^a-z0-9@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩\-_()*\/\\~\]}>?'.:;,]/g, '');
  const n = raw.replace(/[^a-z0-9]/g, '');
  // Kunci sel pasangan/JSON leet+multi-huruf dulu lolos karena
  // normCSVKey tidak mendekode: "0wner,Budi", "{\"adrnin\":...}".
  // Leet simbol + gabungan juga dulu lolos: "@dmin,Bo",
  // "{\"u$er\":...}", "0vvner,Budi", "{\"@dm1n\":...}".
  // Dekode komposisional hanya bila hasilnya persis kunci owner
  // agar header sah "order1id"/"file1name" tidak berubah.
  const keys = ['owneremail', 'pemilikemail', 'emailpemilik',
    'accountemail', 'useremail', 'namapemilik', 'atasnama',
    'pengguna', 'pelanggan', 'customer', 'username', 'operator',
    'pengelola', 'pemilik', 'nasabah', 'author', 'creator',
    'member', 'client', 'surel', 'holder', 'petugas', 'admin',
    'owner', 'email', 'akun', 'nama', 'user', 'milik', 'account',
    'staff', 'pegawai', 'karyawan', 'kontak', 'contact', 'profil',
    'profile', 'tenant', 'workspace', 'name', 'login', 'team',
    'group', 'grup', 'orang', 'mitra', 'agen', 'agent', 'vendor',
    'partner', 'merchant', 'keluarga', 'pribadi', 'identitas',
    'identity', 'perwakilan', 'subscriber', 'pendaftar', 'penerima',
    'pembayar', 'pengirim', 'penjual', 'pembeli', 'uid', 'metadata',
    'my', 'me', 'tim', 'id'];
  // Rangkaian simbol pada kunci pasangan/JSON dulu lolos:
  // "|-|older,Budi", "{\"\/endor\":...}", "sta|=|=,Budi";
  // rangkaian sisa v47 sama seperti varian owner.
  const seqMap: Record<string, string> = {
    "|\\/\\/": "\u000b", "|\\/\\|": "m", "/V\\": "m", "/v\\": "m", "^^": "\u0009", "][": "\u0002", "|__": "l", "|+|": "h", "|=|": "\u0004", "|#|": "h", "|*|": "h", ")(": "h", "}{": "h", "C-": "g", "(-": "g", "[-[": "g", "/<": "k", "\\<": "k", "|/": "v", "13": "b", "|o": "p", "|°": "p", "|0": "p", "|?": "r", "|~": "r", "\\_/": "u", "|_\\": "u", "l>": "d", "c-": "g", "-/": "y", "|--": "l", "|D": "p", "|d": "p",
    '|\\/\\/|': '\u000b', '(\\/)': 'm', '[\\/]': 'm', '(_)+': 'g',
    '(_-': 'g', '[-]': 'h', ')-(': 'h', '|~|': 'h', '}-{': 'h',
    ']-[': 'h', '/-\\': 'a', '/_\\': 'a', '|-|': 'h', '|_|': '\u0003',
    '\\/\\/': '\u000c', '/\\/\\': 'm', '|\\/|': '\u000f', '|\\|': 'n',
    '(_)': 'u', '[_]': 'u', '{_}': 'u', '()': 'o', '[]': 'o',
    '{}': 'o', '<>': 'o', '|v|': '\u000b', '\\|/': 'y', '-|-': 't',
    '|==': 'f', '[-': 'e', '/\\/': 'n', '|\\/': '\u0006', '(\\)':'n',
    '[\\]': 'n', "'/": 'y', '|<': 'k', '|_': 'l', '|*': '\u0008',
    '|2': 'r', '|3': 'b', '|8': 'b', '|=': 'f', '|)': 'd',
    '|]': 'd', '|}': 'd', '[)': 'd', '|{': 'k', '|(': 'k',
    '|>': '\u0007', '\\/': 'v', '/\\': 'a',
    ']3': 'b', '\\_|': 'u', '|_/': 'u', '|__|': '\u0003',
    '[__]': 'u', '{__}': 'u', '(__)': 'u', '|___|': '\u0003',
    '[___]': 'u', '{___}': 'u', '(___)': 'u', '|--|': 'h',
    '|---|': 'h', '|~~|': 'h', '|~~~|': 'h', '|+++|': 'h',
    '|###|': 'h', '|***|': 'h', '|==|': '\u0004', '|===|': '\u0004',
    '|^^|': '\u0009', '|^^': '\u0009', '^^|': '\u0009', '^^^': 'm',
    '|><|': '\u0005', '><': 'k', '|><': 'k', '|C': 'k', '|c': 'k',
    '|/\\|': 'm', '\\/\\': 'm', '//\\': 'm', '|//|': 'm',
    '/\\/\\/': '\u000b', '|<<|': '\u000e', '|>>|': 'p', '|<<': '\u000e',
    '|>>': 'p', '<<': 'c', '>>': 'p', '|++|': 'h', '|##|': 'h', '|..|': 'h', '|::|': 'h', '|;;|': 'h', '||': 'h', '><|': '\u0005', '|<|': 'k', '1<': 'k', '^^^^': 'm', '|^^^|': 'm', '^^^|': 'm', '|^^^': 'm', '/--\\': 'a', '])': 'd', '|=-': 'e', 'C_': 'g', 'c_': 'g', '(_,': 'g', '(<': 'c', '\\/\\/\\/': '\u000b', '(-)': 'o', '{-}': 'o', '<->': 'o', '>': 'p' };
  const seqBase = raw.replace(
    new RegExp(String.raw`\|\+\+\||\|##\||\|\.\.\||\|::\||\|;;\||\|\\/\\/\\\||\|\\/\\/|\|/\\\||\|\\/\\\||\\/\\/\\/|\/\\/\\/|\|//\||\\/\\/|\/\\\/|\\/\\|><\||\|<\||1<|\^\^\^\^|\|\^\^\^\||/--\\|\]\)|\|=-|C_|c_|\(_,|\(<|\|\||\|\+\+\+\||\|###\||\|\*\*\*\||\|~~~\||\|---\||\|===\||\|___\||\[___\]|\{___\}|\(___\)|\|__\||\[__\]|\{__\}|\(__\)|\|><\||\|<<\||\|>>\||\|==\||\|--\||\|~~\||\|\^\^\||/\\/\\/|\|/\\\||\|//\||\^\^\^|\|\^\^|\^\^\||\\_\||\|_/|\]3|><|\|><|\|C|\|c|\\/\\|//\\|\|<<|\|>>|<<|>>|\|d|\|\-\-|\|D|c\-|\-/|\|\\/\\/|\|\\/\\\||/V\\|/v\\|\^\^|\]\[|\|__|\|\+\||\|=\||\|\#\||\|\*\||\)\(|\}\{|C\-|\(\-|\[\-\[|/<|\\<|\|/|13|\|o|\|°|\|0|\|\?|\\_/|\|_\\|l>|\|\\\/\\\/\||\(\\\/\)|\[\\\/\]|\(_\)\+|\(_\-|\[-\]|\)-\(|\|~\||\|~|\}-\{|\]-\[|\/-\\|\/_\\|\|\-\||\|_\||\\\/\\\/|\/\\\/\\|\|\\\/\||\|\\\||\(_\)|\[_\]|\{_\}|\(\)|\[\]|\{\}|<>|\|v\||\\\|/|\-\|-|\|==|\[-|\/\\\/|\|\\\/|\(\\\)|\[\\\]|'\/|\|\^|\|<|\|_|\|\*|\|2|\|3|\|8|\|=|\|\)|\|\]|\|\}|\[\)|\|\{|\|\(|\|>|\\\/|\/\\|>`, 'g'),
    (sq) => seqMap[sq] ?? sq);
  const dims: [RegExp, string[]][] = [
    [/\|\^/g, ['p', 'r']], [/\u0002/g, ['i', 't']],
    [/\u0003/g, ['u', 'h']], [/\u0004=?/g, ['h', 'ff']],
    [/\u0005/g, ['h', 'k']], [/\u0006/g, ['n', 'm']],
    [/\u0007/g, ['p', 'r', 'd']], [/\u0008/g, ['p', 'r']],
    [/\u0009/g, ['m', 'n']], [/\u000b/g, ['m', 'w']],
    [/\u000c/g, ['v', 'w']], [/\u000e/g, ['k', 'c']],
    [/\u000f/g, ['m', 'n']]];
  let cands = new Set<string>([raw, ...dims
    .filter(([re]) => re.test(seqBase))
    .reduce<string[]>((acc, [re, opts]) =>
      acc.flatMap((t) => opts.map((o) => t.replace(re, o))), [seqBase])]);
  const step = (fn: (t: string) => string[]) => {
    const next = new Set<string>();
    for (const c of cands) for (const r of fn(c)) next.add(r);
    cands = next;
  };
  step((t) => ['i', 'l'].map((one) => t
    .replace(/[@^∀₳]/g, 'a').replace(/[♭₿]/g, 'b')
    .replace(/[∁⊂©([\{<₵¢]/g, 'c').replace(/[=∃€]/g, 'e')
    .replace(/[#♯]/g, 'h').replace(/[£₾]/g, 'l')
    .replace(/₭/g, 'k').replace(/[₼♏]/g, 'm')
    .replace(/[₦∩⋂]/g, 'n')
    .replace(/[∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚]/g, 'o')
    .replace(/[¶℗₽₱]/g, 'p').replace(/[®℞]/g, 'r')
    .replace(/[$§∫~]/g, 's').replace(/[+†‡₮₸₺]/g, 't')
    .replace(/[∪⋃⊔]/g, 'u').replace(/[∨⋁]/g, 'v')
    .replace(/₩/g, 'w').replace(/¥/g, 'y')
    .replace(/[!|¦│┃¡❘❙❚╎┆┇┊┋╏║]/g, one)));
  step((t) => ['i', 'l'].map((one) => t
    .replace(/0/g, 'o').replace(/1/g, one).replace(/3/g, 'e')
    .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
    .replace(/8/g, 'b').replace(/9/g, 'g').replace(/6/g, 'g')
    .replace(/2/g, 'z')));
  step((t) => [t, t.replace(/rn/g, 'm').replace(/vv/g, 'w')
    .replace(/cl/g, 'd')]);
  step((t) => [t, t.replace(/l/g, '\u0001').replace(/i/g, 'l')
    .replace(/\u0001/g, 'i')]);
  return [...cands].find((c) => c !== raw && keys.includes(c)) ?? n;
};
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
  // Kunci generik multi-kata "Nama Lengkap" dulu lolos semua bentuk:
  // spasi "nama lengkap bo santoso", kolon "Nama Lengkap: Bo",
  // pasangan sel "Nama Lengkap,Bo Santoso" bukan header owner.
  'namalengkap',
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
  const keys = [...v.matchAll(/["'`]?([A-Za-z0-9@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩?_\\\/~\]}>'][\w ./\-@$!+€£¥¢|^∀₳♭₿∁⊂©([\{<₵=∃#♯¦│┃¡❘❙❚╎┆┇┊┋╏║₭₾₼♏₦∩⋂∅⊘○◯⚪⭕°∘◦•●◎◉⬤⦿˚¶℗₽₱®℞§∫†‡₮₸₺∪⋃⊔∨⋁₩)*\\\/~\]}>']{0,40}?)["'`]?\s*(?:[:=]|\s[-|\u2013\u2014]\s|->|=>)/g)]
    .map((m) => m[1]);
  // Kunci JSON ber-quote ber-= di dalamnya dulu terpotong di = pertama
  // oleh ekstraksi di atas: {"sta|=|=bo":"Budi"} lolos padahal
  // footer/pasangan selnya ditolak.
  keys.push(...[...v.matchAll(/"([^"]{1,60})"\s*:/g)].map((m) => m[1]));
  const mentionsOwner = keys.some((rawKey) => {
    const k = normCSVKey(rawKey);
    if (CSV_OWNER_HEADERS.has(k) || CSV_METADATA_HEADERS.has(k) ||
        isCSVOwnerHeader(k) ||
        // Kunci JSON my/me polos dulu lolos: {"my":"Budi"}/{"me":"Budi"}
        // di sel metadata adalah metadata pemilik tanpa email terverifikasi.
        k === 'my' || k === 'me') return true;
    // Kunci JSON rapat kunci+nilai dulu lolos padahal footer/pasangan
    // selnya ditolak: {"adminbo":"Budi"}, {"ownerbudi":"Budi"},
    // {"^^itrabo":"Budi"}. Kunci generik bernilai panjang bukan
    // metadata ("namaToko") tetap sah.
    const glued = csvCellKeyGlued(rawKey.trim());
    if (glued && (CSV_FOOTER_OWNER_KEYS.has(glued[0]) ||
        glued[1].length === 2)) return true;
    // Kunci JSON rangkaian simbol berjarak persis kunci dulu lolos:
    // {"^^ itra":"Budi"}, {"adm ][ n":"Budi"}, {"\/ endor":"Budi"}.
    // Kunci frasa polos tanpa simbol ("nama toko") tetap sah.
    return /[^A-Za-z0-9]/.test(rawKey) &&
      CSV_GLUED_OWNER_KEYS.includes(k);
  });
  if (mentionsOwner) return found.length > 0;
  // Bentuk spasi/rapat di sel metadata ("owner Budi", "OwnerBudi")
  // dan kunci owner polos tanpa nilai dulu lolos karena tidak ada
  // pasangan kunci:nilai; teks biasa ("user friendly") tetap sah.
  if (CSV_STRONG_OWNER_KEYS.has(normCSVKey(v)) ||
      CSV_FOOTER_OWNER_KEYS.has(normCSVKey(v)) ||
      isCSVMetadataHeader(v)) return false;
  const kv = csvCellKeySpace(v, true) || csvCellKeyGlued(v) ||
    csvCellKeySpaceShort(v);
  // Ekor rapat di sel metadata ("budiuser"/"BudiAdmin") dulu lolos
  // karena hanya baris longgar yang memeriksa kunci di ekor.
  if (!kv && csvCellTrailingOwner(v) !== null) return found.length > 0;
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
  'emailnasabah', 'nasabah',
  // Awalan multi-kata kuat dulu lolos: "nama lengkap pemilik budi",
  // "alamat email pemilik budi", "nama lengkap pemilik akun budi".
  'namalengkappemilik', 'alamatemailpemilik', 'namalengkappengguna',
  'alamatemailpengguna', 'namalengkappemilikakun',
  'alamatemailpemilikakun', 'emailakunpengguna']);
// Kunci owner longgar khusus baris di luar tabel: di catatan transaksi
// sah "Author: Budi"/"Username: budi" adalah data wajar, di footer
// "Author Budi"/"Atas nama Budi" adalah metadata pemilik.
const CSV_FOOTER_OWNER_KEYS = new Set([...CSV_STRONG_OWNER_KEYS,
  'author', 'creator', 'username', 'milik', 'kepemilikan', 'atasnama',
  'penulis', 'pembuat', 'pengunggah', 'namapelanggan', 'pengguna',
  'pelanggan', 'customer', 'member', 'client', 'surel', 'holder',
  'operator', 'petugas', 'pengelola',
  'namapengguna', 'namaakun', 'accountname', 'dikelolaoleh',
  'managedby',
  // Bentuk spasi kunci generik multi-kata dulu lolos footer/sel
  // metadata: "nama lengkap bo santoso", "alamat email bo"
  // (kolon/pasangan selnya sudah tertangkap header owner).
  'namalengkap', 'alamatemail']);
const csvCellKeyValue = (v: string): [string, string] | null => {
  const m = v.normalize('NFKC')
    .match(/^\s*(?:#|\/\/|--|<!--|\/\*)?\s*["'`]?([^:=\-|–—"'`]{1,40}?)["'`]?\s*(?:[:=]|\s(?:[-|–—]|->|=>)\s)\s*(.*)$/);
  return m ? [m[1], m[2] || ''] : null;
};
// "Owner lain@x" / "Pemilik Budi" tanpa pemisah dulu lolos footer
// multi-sel karena bukan email polos dan bukan kunci:nilai.
const csvCellKeySpaceRaw = (v: string, footer = false): [string, string] | null => {
  const words = v.normalize('NFKC').trim()
    .replace(/^(?:#|\/\/|--|<!--|\/\*)\s*/, '').split(/\s+/);
  const keySet = footer ? CSV_FOOTER_OWNER_KEYS : CSV_STRONG_OWNER_KEYS;
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const key = words.slice(0, n).join(' ');
    if (keySet.has(normCSVKey(key)) || isCSVMetadataHeader(key)) {
      return [key, words.slice(n).join(' ')];
    }
  }
  return null;
};
// Spasi generik bernilai nama 2 huruf di footer/sel metadata dulu
// lolos: "admin bo", "nama bo", "team bo", "mitra bo", "user bo".
// Nilai panjang bentuk spasi generik ("admin toko") tetap teks sah,
// jadi hanya nilai tepat 2 karakter yang dianggap metadata pemilik.
const csvCellKeySpaceShortRaw = (v: string): [string, string] | null => {
  // Token simbol murni/emoji dan simbol di tepi kata dulu lolos:
  // "admin * bo santoso", "admin \u{1F464} bo santoso",
  // "[admin] bo santoso", "admin [bo] santoso". Simbol internal
  // (o'brien, file_name) dipertahankan.
  const words = v.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f\u200b-\u200d\ufeff\u00ad\u2060]/g, '').trim()
    .replace(/^(?:#|\/\/|--|<!--|\/\*)\s*/, '').split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}0-9]+|[^\p{L}0-9]+$/gu, ''))
    .filter(Boolean);
  if (!words.length) return null;
  // Separator simbol apa pun (mata uang, panah lain, emoji, bintang,
  // centang, box-drawing) dulu lolos semua bentuk di bawah karena
  // kelas v41 hanya enumerasi; sekarang kelas Unicode bukan huruf/
  // angka/spasi di semua regex separator v42.
  // Kunci pendek awalan my/me/id/tim bernilai nama multi-kata dulu
  // lolos karena hanya bentuk tepat 2 kata yang diperiksa:
  // "my budi santoso"/"id budi santoso"/"tim budi santoso"/
  // "me budi santoso"/"my bo santoso" footer/sel metadata, dan
  // bentuk separator "my-budi santoso"/"id_budi santoso".
  // Frasa biasa dikecualikan kata keduanya: my god, me too much,
  // id transaksi baru, tim kerja sama, my data pribadi.
  const shortKey = words[0].match(
    /^(?:[[({]\s*)?(my|me|id|tim)(?:\s*[\])}])?(?:[^\p{L}0-9\s]+([A-Za-z][A-Za-z0-9.+-]*))?$/iu);
  if (shortKey && words.length >= 2) {
    const valueWords = shortKey[2]
      ? [shortKey[2], ...words.slice(1)] : words.slice(1);
    // Nilai ber-underscore/apostrof dulu lolos: "my budi_santoso",
    // "my o'brien santoso" bukan nama multi-kata yang dikenali.
    if (/^[A-Za-z][A-Za-z0-9.'’_-]{1,}$/.test(valueWords[0]) &&
        valueWords.slice(1).every((w) =>
          /^[A-Za-z0-9][A-Za-z0-9.'’_-]*$/.test(w)) &&
        !['god', 'too', 'transaksi', 'transaction', 'kerja', 'work',
          'data', 'file', 'order', 'produk', 'product', 'toko',
          'warung'].includes(
          valueWords[0].toLowerCase().replace(/\d+$/, ''))) {
      return [shortKey[1], valueWords.join(' ')];
    }
    return null;
  }
  // Rapat kunci+nama diikuti kata berikutnya dulu lolos:
  // "adminbo santoso"/"mybudi santoso"/"ownerbudi santoso"
  // (termasuk zero-width "admin\u200bbo santoso" sesudah strip).
  const gluedFirst = csvCellKeyGlued(words[0]);
  if (gluedFirst && words.length >= 2 &&
      words.slice(1).every((w) =>
        /^[A-Za-z][A-Za-z0-9.'’_-]*$/.test(w))) {
    return [gluedFirst[0],
      [gluedFirst[1], ...words.slice(1)].join(' ')];
  }
  // Kunci generik dipisah separator dari nama 2 huruf multi-kata
  // dulu lolos: "admin-bo santoso"/"admin_bo santoso"/
  // "admin/bo santoso" footer/sel metadata. Nilai panjang sesudah
  // separator ("admin-toko bersama") tetap frasa biasa sah.
  const genericSep = words[0].match(
    /^([A-Za-z]+)[^\p{L}0-9\s]+([A-Za-z][A-Za-z0-9])$/u);
  if (genericSep && words.length >= 2 &&
      CSV_GLUED_OWNER_KEYS.includes(normCSVKey(genericSep[1])) &&
      words.slice(1).every((w) =>
        /^[A-Za-z][A-Za-z0-9.'’_-]*$/.test(w))) {
    return [genericSep[1],
      [genericSep[2], ...words.slice(1)].join(' ')];
  }
  if (words.length < 2 ||
      !CSV_GLUED_OWNER_KEYS.includes(normCSVKey(words[0]))) return null;
  // Nama 2 huruf ditempel separator ke kata berikutnya dulu lolos:
  // "admin bo_santoso"/"admin bo-santoso"/"admin bo.santoso"/
  // "nama bo_santoso wijaya" bukan nilai tepat 2 karakter.
  if (/^[A-Za-z][A-Za-z0-9](?:[^\p{L}0-9\s]+[A-Za-z][A-Za-z0-9.'’_-]*)+$/u
        .test(words[1]) &&
      words.slice(2).every((w) =>
        /^[A-Za-z][A-Za-z0-9.'’_-]*$/.test(w))) {
    return [words[0], words.slice(1).join(' ')];
  }
  if (/^[A-Za-z][A-Za-z0-9]$/.test(words[1])) {
    // Nama 2 huruf multi-kata dulu lolos karena hanya tepat 2 kata
    // yang diperiksa: "admin bo santoso"/"nama bo santoso"/
    // "user bo santoso" footer/sel metadata. Frasa biasa bernilai
    // panjang ("admin toko bersama", "nama toko santoso") tetap sah.
    if (words.slice(2).every((w) =>
        /^[A-Za-z][A-Za-z0-9.'’_-]*$/.test(w))) {
      return [words[0], words.slice(1).join(' ')];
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
  'pengelola',
  // Kunci generik rapat yang dulu lolos utuh: "AdminBudi",
  // "NamaBudi", "ProfilBudi", "KontakBudi", "AccountBudi",
  // "PegawaiBudi" bukan kunci owner kuat bentuk spasi (catatan sah),
  // tapi bentuk rapat di footer/sel metadata adalah metadata pemilik.
  'account', 'admin', 'staff', 'pegawai', 'karyawan', 'kontak',
  'contact', 'profil', 'profile', 'tenant', 'workspace', 'nama',
  'name', 'login', 'akun', 'user', 'email',
  // Kunci generik kecil/baru rapat yang dulu lolos utuh:
  // "orangbudi", "keluargabudi", "mitrabudi", "agenbudi",
  // "penerimabudi", "uidbudi", "IdBudi", "TimBudi", "MyBudi".
  // id/tim/my/me hanya bentuk kapital/pemisah agar kata biasa
  // idaman/timbul/timur/Medan/Myanmar tidak tertolak.
  'representative', 'perwakilan', 'subscriber', 'pendaftar',
  'penerima', 'pembayar', 'pengirim', 'penjual', 'pembeli',
  'identitas', 'identity', 'keluarga', 'pribadi', 'merchant',
  'partner', 'vendor', 'agent', 'orang', 'mitra', 'group',
  'grup', 'team', 'agen', 'uid', 'id', 'tim', 'my', 'me'];
const csvCellKeyGluedRaw = (v: string): [string, string] | null => {
  const s = v.normalize('NFKC').trim()
    .replace(/^(?:#|\/\/|--|<!--|\/\*)\s*/, '')
    .replace(/^[^\p{L}0-9]+/u, '').replace(/[^\p{L}0-9]+$/u, '')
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
    const sep = rest.match(/^[^\p{L}0-9\s](.+)$/u);
    if (sep) return [key, sep[1].trim().replace(/[)\]}"'`]+$/, '')];
    // Kata biasa kapital semua "TIME" bukan kunci tim + nilai "E":
    // kunci pendek wajib sisa kapital >=2 karakter ("MyBo"/"IdBudi").
    if (/^[A-Z0-9]/.test(rest) &&
        !(['id', 'tim', 'my', 'me'].includes(key) && rest.length < 2)) {
      return [key, rest];
    }
    // Rapat huruf kecil kunci sangat pendek + nama 2 huruf dulu
    // lolos: "idbo"/"timbo"/"mybo"/"mebo" footer/sel metadata.
    // Hanya sisa tepat 2 karakter dan bukan akhiran kata biasa
    // (idul/idol/idea, timur/timah, myth, meja/menu/mega/memo).
    if (['id', 'tim', 'my', 'me'].includes(key) &&
        /^[a-z][a-z0-9]$/.test(rest) &&
        !['ul', 'ol', 'ea', 'ur', 'ah', 'th', 'ja', 'nu', 'ga',
          'mo', 'ra', 'ta', 'sa', 'ka', 'ma', 'pa', 'da', 'ba',
          'la', 'wa', 'ya', 'na', 'ha', 'di', 'du', 'ti', 'tu',
          'mi', 'mu', 'ri', 'ru', 'si', 'su', 'ki', 'ku', 'er',
          'on', 'in', 'at', 'is', 'un', 'e2', 'e3'].includes(rest)) {
      return [key, rest];
    }
    // Rapat huruf kecil kunci pendek + nama >=3 huruf dulu lolos:
    // "mybudi"/"Mybudi"/"idbudi"/"timbudi" footer/sel metadata.
    // Ekor digit rapat juga dulu lolos: "mybudi123"/"idbudi2"/
    // "timbudi99"/"mybo2" karena sisa wajib huruf murni.
    // Kata biasa dikecualikan per kunci: myanmar/mythology, idaman/
    // ideal/identitas, timbul/timur/timah/timun/timbang (termasuk
    // bentuk berdigitnya). Kunci "me" sengaja tidak ikut: awalan
    // me- bahasa Indonesia terlalu umum (mereka/melalui/menjadi,
    // termasuk kapital "Mereka"/"Mebudi" tak terbedakan) untuk
    // dibedakan dari nama rapat.
    if (['my', 'id', 'tim'].includes(key) &&
        /^[a-z]{2,}\d*$/.test(rest) &&
        (rest.replace(/\d+$/, '').length >= 3 || /\d$/.test(rest)) &&
        !(key === 'my' && ['anmar', 'th', 'thic', 'thical',
          'thology', 'stery', 'stic', 'ul', 'ol', 'ea', 'ur', 'ah',
          'ja', 'nu', 'ga', 'mo', 'ra', 'ta', 'sa', 'ka', 'ma',
          'pa', 'da', 'ba', 'la', 'wa', 'ya', 'na', 'ha', 'di',
          'du', 'ti', 'tu', 'mi', 'mu', 'ri', 'ru', 'si', 'su',
          'ki', 'ku', 'er', 'on', 'in', 'at', 'is', 'un'].includes(
          rest.replace(/\d+$/, ''))) &&
        !(key === 'id' && ['aman', 'eal', 'ea', 'ol', 'ola',
          'entitas', 'entity', 'iom', 'iot', 'eologi', 'ealisme',
          'ealis', 'ul', 'ur', 'ah', 'th', 'ja', 'nu', 'ga', 'mo',
          'ra', 'ta', 'sa', 'ka', 'ma', 'pa', 'da', 'ba', 'la',
          'wa', 'ya', 'na', 'ha', 'di', 'du', 'ti', 'tu', 'mi',
          'mu', 'ri', 'ru', 'si', 'su', 'ki', 'ku', 'er', 'on',
          'in', 'at', 'is', 'un'].includes(
          rest.replace(/\d+$/, ''))) &&
        !(key === 'tim' && ['bul', 'ur', 'ah', 'un', 'bang',
          'bal', 'bun', 'nas', 'pa', 'pang', 'er', 'ing',
          'eless', 'ely', 'ul', 'ol', 'ea', 'ah', 'th', 'ja',
          'nu', 'ga', 'mo', 'ra', 'ta', 'sa', 'ka', 'ma', 'da',
          'ba', 'la', 'wa', 'ya', 'na', 'ha', 'di', 'du', 'ti',
          'tu', 'mi', 'mu', 'ri', 'ru', 'si', 'su', 'ki', 'ku',
          'on', 'in', 'at', 'is'].includes(
          rest.replace(/\d+$/, '')))) {
      return [key, rest];
    }
    // Rapat huruf kecil semua hanya untuk kunci tak ambigu dan sisa
    // bukan akhiran kata biasa (ownership/pemiliknya/nasabahnya).
    // Kunci generik rapat huruf kecil dulu lolos: "userbudi",
    // "emailbudi", "akunbudi", "loginbudi", "memberbudi",
    // "adminbudi", "namabudi" di footer/sel metadata.
    if (['owner', 'pemilik', 'owneremail', 'pemilikemail',
         'emailpemilik', 'accountemail', 'useremail', 'metadata',
         'nasabah', 'author', 'creator', 'username', 'milik',
         'penulis', 'pembuat', 'pengunggah', 'pengguna',
         'pelanggan', 'customer', 'surel', 'kepemilikan',
         'atasnama', 'dataowner', 'pemilikdata', 'surelpemilik',
         'emailnasabah', 'member', 'client', 'holder', 'operator',
         'petugas', 'pengelola', 'account', 'admin', 'staff',
         'pegawai', 'karyawan', 'kontak', 'contact', 'profil',
         'profile', 'tenant', 'workspace', 'nama', 'name', 'login',
         'akun', 'user', 'email', 'representative', 'perwakilan',
         'subscriber', 'pendaftar', 'penerima', 'pembayar',
         'pengirim', 'penjual', 'pembeli', 'identitas', 'identity',
         'keluarga', 'pribadi', 'merchant', 'partner', 'vendor',
         'agent', 'orang', 'mitra', 'group', 'grup', 'team',
         'agen', 'uid'].includes(key) &&
        // Nama 2 huruf rapat generik kecil dulu lolos:
        // "userbo"/"adminbo"/"akunbo"/"namabo" di footer/metadata.
        /^[a-z]{2,}$/.test(rest) &&
        !['ship', 'less', 'nya', 'kan', 'tansi', 'ity', 'ized',
          'isation', 'ization',
          // Akhiran kata biasa kunci generik: userfriendly,
          // emailmarketing, loginpage, accounting/accountable,
          // administrator/administrasi, memberikan, akuntan,
          // nameless/namesake, profiling/staffing, contactless.
          'friendly', 'marketing', 'page', 'ing', 'able', 'istrator',
          'istrasi', 'istrative', 'ikan', 'tan', 'sake',
          'names', 'name',
          // Akhiran biasa kunci baru/2 huruf: namaku/namamu/akunku,
          // agenda/agensi, penerimaan/pembelian/penjualan,
          // orangtua, teamwork, agendakan/agendanya.
          'ku', 'mu', 'an', 'da', 'si', 'tua', 'work', 'member', 'dakan',
          'danya'].includes(rest)) {
      return [key, rest];
    }
  }
  return null;
};
// Kunci owner di ekor footer: "Budi (Owner)", "Budi selaku pemilik"
// dulu lolos karena kunci tidak di awal sel.
const csvCellTrailingOwnerRaw = (v: string): string | null => {
  const raw = v.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  // Simbol berjarak spasi dan kurung ekor dulu lolos: "budi * owner",
  // "budi \u2022 owner", "budi [owner]", "budi {owner}". Token simbol
  // murni dibuang dan simbol tepi kata di-strip; simbol internal
  // (file_name, oh-my) dipertahankan.
  const s = raw.split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}0-9]+|[^\p{L}0-9]+$/gu, ''))
    .filter(Boolean).join(' ');
  const m = s.match(/^(.+?)\s*\(\s*(?:owner|pemilik|author|creator|username|pengguna|pelanggan|customer|nasabah|holder|operator|petugas|pengelola|member|client|admin|user|akun|email|login|nama|name|profil|profile|kontak|contact|staff|pegawai|karyawan|account|surel|tenant|workspace|orang|team|tim|grup|group|mitra|agen|agent|partner|vendor|merchant|uid|id|my|me)\s*\)\s*$/i) ||
    s.match(/^(.+?)\s+(?:selaku|sebagai)\s+(?:pemilik|owner|author|creator)\s*$/i) ||
    // Ekor rapat kapital: "BudiOwner"/"BudiPemilik" dulu lolos footer,
    // ekor generik "BudiUser"/"BudiAkun"/"BudiAdmin" juga.
    s.match(/^([A-Za-z][\w.+-]{1,}?)(?:Owner|Pemilik|Author|Creator|Username|Pengguna|Pelanggan|Customer|Nasabah|Holder|Operator|Petugas|Pengelola|Member|Client|Admin|User|Akun|Email|Login|Nama|Name|Profil|Profile|Kontak|Contact|Staff|Pegawai|Karyawan|Account|Surel|Tenant|Workspace|Orang|Team|Tim|Grup|Group|Mitra|Agen|Agent|Partner|Vendor|Merchant|Uid|Id|My|Me)$/) ||
    // Ekor rapat generik huruf kecil dulu lolos utuh: "budiuser",
    // "budiadmin", "budiakun", "budiemail", "budilogin", "budinama",
    // "budiprofil", "budimitra" di footer/sel metadata. Kata biasa
    // superuser/enduser/poweruser/multiuser/teammember dikecualikan;
    // ekor "name" huruf kecil sengaja tidak ikut (filename/hostname).
    // Nama 2 huruf di depan ekor dulu lolos karena awalan wajib
    // >=3 huruf: "bouser"/"boadmin"/"boakun"/"bonama"/"boteam"/
    // "b2user" footer dan sel metadata {"bouser"}. Ekor kunci kuat
    // huruf kecil juga belum ikut: "boowner"/"bopemilik"/"boauthor"/
    // "bocreator" dan "budiowner"/"budipemilik" lolos utuh.
    // Ekor dua/empat huruf nama 2 huruf dulu lolos: "boname"/
    // "budiname" (ekor name huruf kecil sengaja absen v32-v33) dan
    // "boid"/"budiid", "bopegawai", "boaccount", "bosurel", "bouid".
    // Komposit kata biasa dikecualikan di daftar awalan bawah:
    // filename/hostname/surname/codename, valid/covid/rapid/solid.
    s.match(/^([a-z][a-z0-9.+-]{1,}?)(?:owner|pemilik|author|creator|username|pengguna|pelanggan|customer|nasabah|holder|operator|petugas|pengelola|workspace|profile|contact|member|client|admin|user|akun|email|login|nama|name|profil|kontak|staff|pegawai|karyawan|account|surel|tenant|orang|team|grup|group|mitra|agent|agen|partner|vendor|merchant|tim|uid|id|my|me)$/) ||
    // Ekor name/id dipisah underscore/slash/pipe/titik koma dulu
    // lolos utuh: "budi_name"/"budi_id"/"bo_user"/"budi_owner"/
    // "budi/name"/"budi|id" footer dan sel metadata. Identifier
    // snake_case biasa dikecualikan awalan bawah: file_name,
    // user_name, order_id, transaction_id, product_name.
    s.match(/^([A-Za-z][\w.+-]{1,}?)[^\p{L}0-9\s]+(?:owner|pemilik|author|creator|username|pengguna|pelanggan|customer|nasabah|holder|operator|petugas|pengelola|member|client|admin|user|akun|email|login|nama|name|profil|profile|kontak|contact|staff|pegawai|karyawan|account|surel|tenant|workspace|orang|team|tim|grup|group|mitra|agen|agent|partner|vendor|merchant|uid|id|my|me)$/iu) ||
    // Ekor name/id bentuk spasi dulu lolos: "budi name"/"budi id"/
    // "bo name"/"budi santoso id"/"budi my" di footer/sel metadata.
    // Frasa biasa dikecualikan awalan bawah: file name, toko name,
    // warung id, user name, oh my.
    s.match(/^([A-Za-z][A-Za-z0-9.+-]{1,}(?:\s+[A-Za-z][A-Za-z0-9.+-]*)?)\s+(?:owner|pemilik|author|creator|username|pengguna|pelanggan|customer|nasabah|holder|operator|petugas|pengelola|member|client|admin|user|akun|email|login|nama|name|profil|profile|kontak|contact|staff|pegawai|karyawan|account|surel|tenant|workspace|orang|team|tim|grup|group|mitra|agen|agent|partner|vendor|merchant|uid|id|my|me)$/i) ||
    // Ekor my/me varian separator dash/titik/en-dash dulu lolos:
    // "budi-my"/"budi.my"/"bo-me"/"budi–my" footer/sel metadata.
    // Kata biasa dikecualikan awalan bawah: oh-my, e-me tidak ada;
    // nama file "backup-my" awalan backup dikecualikan.
    s.match(/^([A-Za-z][A-Za-z0-9+]{1,})[-.–—](?:my|me)\d*$/i) ||
    // Ekor my/me kapital semua dulu lolos: "BUDIMY"/"BUDIME"/"BOMY".
    // Komposit biasa ECONOMY/HOME/TIME/WELCOME lolos via daftar
    // awalan bawah (perbandingan huruf kecil).
    s.match(/^([A-Z][A-Z0-9+]{1,}?)(?:MY|ME)\d*$/) ||
    // Ekor my/me berdigit rapat dulu lolos: "budimy123"/"bome2".
    s.match(/^([a-z][a-z0-9+]{1,}?)(?:my|me)\d+$/) ||
    // Ekor my/me kurung siku/kurawal dan pemisah spasi-simbol dulu
    // lolos: "budi [my]"/"budi {me}"/"budi - my"/"budi | me".
    s.match(/^(.+?)\s*[\[{]\s*(?:owner|pemilik|author|creator|username|pengguna|pelanggan|customer|nasabah|holder|operator|petugas|pengelola|member|client|admin|user|akun|email|login|nama|name|profil|profile|kontak|contact|staff|pegawai|karyawan|account|surel|tenant|workspace|orang|team|tim|grup|group|mitra|agen|agent|partner|vendor|merchant|uid|id|my|me)\s*[\]}]\s*$/i) ||
    s.match(/^([A-Za-z][A-Za-z0-9.+-]{1,})\s+[-|–—]\s+(?:my|me)$/i);
  if (!m) return null;
  const name = m[1].trim();
  if (['super', 'end', 'power', 'multi', 'single', 'team', 'staff',
       'head', 'file', 'host', 'domain', 'screen', 'nick', 'real',
       'full', 'first', 'last',
       // Kata biasa berawalan 2 huruf/komposit ekor baru:
       // relogin, coadmin/coowner/coauthor/cocreator, onlogin,
       // homeowner/landowner/shopowner/businessowner.
       're', 'co', 'on', 'home', 'land', 'shop', 'car', 'business',
       'store', 'house', 'pet', 'stake', 'place', 'card', 'share',
       'policy', 'bond', 'lease', 'free',
       // Komposit ekor name/id huruf kecil: surname/codename/
       // brandname/maidenname/penname/stagename/tradename,
       // valid/covid/rapid/solid/liquid/pyramid/stupid/humid.
       'sur', 'code', 'brand', 'maiden', 'pen', 'stage', 'trade',
       'middle', 'val', 'cov', 'rap', 'sol', 'liqu', 'pyr', 'stup',
       'hum', 'ac', 'flu', 'rig', 'frig', 'insul', 'morb', 'squ',
       'liq', 'pyram', 'sq', 'dr',
       // Komposit ekor my/me huruf kecil: economy/academy/astronomy/
       // autonomy/anatomy/enemy/dummy/mummy/yummy, home/come/some/
       // time/same/game/name, welcome/become/outcome/income/volume/
       // resume/perfume/costume/sesame/awesome/handsome.
       'econo', 'acade', 'astrono', 'autono', 'taxono', 'anato',
       'alche', 'blasphe', 'infa', 'ene', 'dum', 'mum', 'yum', 'tum',
       'gum', 'mom', 'tom', 'jim', 'sam', 'ho', 'so', 'ti', 'sa',
       'ga', 'na', 'welco', 'beco', 'outco', 'inco', 'volu', 'resu',
       'perfu', 'costu', 'sesa', 'aweso', 'handso', 'whole so',
       'whole', 'oh',
       // Identifier/frasa biasa ekor separator/spasi: file_name,
       // user_name, order_id, transaction_id, product_name,
       // session_id, device_id, toko name, warung id, store name.
       'user', 'order', 'transaction', 'transaksi', 'product',
       'produk', 'session', 'device', 'app', 'item', 'category',
       'kategori', 'toko', 'warung', 'account', 'member',
       'customer', 'group', 'vendor', 'merchant', 'payment',
       'invoice', 'backup', 'export', 'import', 'data',
       'file name', 'host name', 'user name', 'toko name',
       'warung name', 'store name', 'shop name'].includes(
         name.toLowerCase().replace(/[-.+]+$/, '')) ||
      // Frasa spasi biasa dua kata: "file name" tertangkap awalan
      // "file", "toko abc name" awalan "toko abc" — kata pertama
      // generik berarti frasa biasa, bukan nama pemilik.
      ['file', 'host', 'user', 'toko', 'warung', 'store', 'shop',
       'order', 'transaction', 'transaksi', 'product', 'produk',
       'account', 'member', 'customer', 'oh'].includes(
         name.toLowerCase().split(/\s+/)[0])) return null;
  return name;
};
// Wrapper varian Unicode/emoji v43: bentuk mentah di atas hanya
// mengenal ASCII; setiap pemeriksaan dijalankan pada varian
// homoglyph-terpetakan dan varian non-ASCII-sebagai-separator.
const csvCellKeySpace = (v: string, footer = false):
    [string, string] | null => {
  for (const t of csvOwnerVariants(v)) {
    const r = csvCellKeySpaceRaw(t, footer);
    if (r) return r;
  }
  return null;
};
const csvCellKeySpaceShort = (v: string): [string, string] | null => {
  for (const t of csvOwnerVariants(v)) {
    const r = csvCellKeySpaceShortRaw(t);
    if (r) return r;
  }
  return null;
};
const csvCellKeyGlued = (v: string): [string, string] | null => {
  for (const t of csvOwnerVariants(v)) {
    const r = csvCellKeyGluedRaw(t);
    if (r) return r;
  }
  return null;
};
const csvCellTrailingOwner = (v: string): string | null => {
  for (const t of csvOwnerVariants(v)) {
    const r = csvCellTrailingOwnerRaw(t);
    if (r !== null) return r;
  }
  return null;
};
const csvExplicitMetadataOk = (row: string[], key: string,
    spaceName = true): boolean =>
  row.every((c) => {
    const v = c.trim();
    if (v === '') return true;
    const kvSep = csvCellKeyValue(v);
    const kvGlued = !kvSep && spaceName
      ? (csvCellKeyGlued(v) || csvCellKeySpaceShort(v)) : null;
    const kv = kvSep || csvCellKeySpace(v, spaceName) || kvGlued;
    // Kunci di ekor hanya metadata di baris longgar; payee transaksi
    // sah "Budi (Owner)" tidak disentuh.
    if (spaceName && !kv) {
      const trailing = csvCellTrailingOwner(v);
      if (trailing !== null) return csvOwnerCellOk(trailing, key, false);
    }
    // "budi - my"/"budi | me"/"budi:owner"/"budi=admin" tertangkap
    // kunci-nilai (kunci budi, nilai owner) sehingga ekor kunci
    // tidak pernah diperiksa; "admin bo:santoso" kunci generik +
    // nama 2 huruf juga tertangkap kunci-nilai lebih dulu.
    if (spaceName && kvSep &&
        CSV_GLUED_OWNER_KEYS.includes(normCSVKey(kvSep[1])) &&
        !CSV_GLUED_OWNER_KEYS.includes(normCSVKey(kvSep[0])) &&
        !['oh', 'file', 'backup', 'data', 'export', 'import'].includes(
          normCSVKey(kvSep[0]))) {
      return csvOwnerCellOk(kvSep[0], key, false);
    }
    if (spaceName && kvSep &&
        (csvCellKeySpaceShort(v) ||
         csvCellKeySpaceShort(`${kvSep[0]} ${kvSep[1]}`))) {
      return csvOwnerCellOk(`${kvSep[0]} ${kvSep[1]}`, key, false);
    }
    // Ekor owner pada kunci kolon dulu lolos: "budiαowner: x"/
    // "Budi (Owner): x" tertangkap kunci-nilai (kunci budiαowner)
    // sehingga ekor tidak diperiksa. Identifier biasa
    // ("file_name: x") tetap sah via pengecualian ekor.
    if (spaceName && kvSep) {
      const trailingKey = csvCellTrailingOwner(kvSep[0]);
      if (trailingKey !== null) {
        return csvOwnerCellOk(trailingKey, key, false);
      }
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
      // Nilai polos sesudah kunci metadata eksplisit ("Tenant: Bo",
      // "Profil: Bo", "Profil Budi") dulu lolos karena sel metadata
      // teks biasa dianggap sah; metadata eksplisit tanpa email/
      // JSON yang bisa diverifikasi adalah metadata rusak.
      const val = kv[1].trim();
      if (val && !/[[{]/.test(val) && csvCellEmails(val).length === 0) {
        return csvOwnerCellOk(val, key, false);
      }
      return csvMetadataCellOk(kv[1], key);
    }
    // Kolon kunci generik di baris longgar dulu lolos karena kunci
    // generik hanya dikenali bentuk rapat: "Admin: Bo", "Nama: Bo",
    // "Team: Bo", "Mitra: Bo", "Orang: Bo", "Tenant: Bo",
    // "Name: Bo" footer/preamble (nama 2 huruf maupun panjang).
    // Di catatan transaksi sah (spaceName=false) tidak disentuh;
    // nilai email sendiri tetap sah.
    if (kvSep && spaceName &&
        CSV_GLUED_OWNER_KEYS.includes(normCSVKey(kvSep[0]))) {
      return csvOwnerCellOk(kvSep[1], key, false);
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
    const val = row.slice(1).join(',').trim();
    // Pasangan sel metadata bernilai nama/teks polos dulu lolos
    // ("Profil,Bo Santoso"/"Tenant,Bo"/"₽rofil,Bo Santoso")
    // padahal bentuk kolonnya ("Tenant: Bo") sudah ditolak:
    // nilai polos tanpa JSON/email terverifikasi adalah
    // metadata rusak.
    if (val && !/[[{]/.test(val) && csvCellEmails(val).length === 0) {
      return csvOwnerCellOk(val, key, false);
    }
    return csvMetadataCellOk(val, key);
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
      const kRaw = filled[i].trim();
      const k = /[:=]$/.test(kRaw) &&
          (isCSVOwnerHeader(kRaw) ||
           CSV_GLUED_OWNER_KEYS.includes(normCSVKey(kRaw)) ||
           ['my', 'me', 'id', 'tim'].includes(normCSVKey(kRaw)))
        ? kRaw : kRaw.replace(/[:=]\s*$/, '');
      // Sel yang sudah membawa nilai ("Pemilik: sendiri@x") bukan
      // sel kunci pasangan; jangan validasi sel sesudahnya.
      // Kunci pasangan leet simbol ber-= dulu dilewati utuh:
      // "=mail,Bo Santoso"/"sta|=|=,Bo Santoso" bukan sel kunci
      // bernilai; norm terdekodenya kunci owner/generik.
      if (csvCellEmails(k).length > 0 ||
          (/[:=]/.test(k) && !isCSVOwnerHeader(k) &&
           !CSV_GLUED_OWNER_KEYS.includes(normCSVKey(k)) &&
           !['my', 'me', 'id', 'tim'].includes(normCSVKey(k))) ||
          k.split(/\s+/).length > 4) continue;
      if (isCSVOwnerHeader(k) ||
          // Pasangan sel kunci my/me/id/tim dulu lolos sebagian:
          // "My,Budi"/"Me,Budi" sudah ditolak, "Id,Budi"/"Tim,Budi"
          // footer multi-sel masih lolos. Nilai frasa biasa
          // ("Tim,Kerja"/"Id,Transaksi") tetap sah.
          (['my', 'me', 'id', 'tim'].includes(normCSVKey(k)) &&
           !['god', 'too', 'transaksi', 'transaction', 'kerja',
             'work', 'data', 'file', 'order', 'produk', 'product',
             'toko', 'warung'].includes(
             filled[i + 1].trim().toLowerCase())) ||
          // Pasangan sel generik bernilai nama 2 huruf multi-kata
          // dulu lolos: "Admin,Bo Santoso"/"Nama,Bo Santoso".
          // Nilai frasa biasa ("Admin,Toko Bersama") tetap sah.
          (CSV_GLUED_OWNER_KEYS.includes(normCSVKey(k)) &&
           // Nilai nama 2 huruf ber-separator dulu lolos pasangan
           // sel: "Admin,Bo_Santoso"/"Admin,Bo-Santoso".
           // Separator huruf skrip lain/digit/homoglyph pada nilai
           // pasangan dulu lolos: "Admin,BoαSantoso",
           // "Admin,Bo1Santoso", "Admin,Bо Santoso".
           csvOwnerVariants(filled[i + 1].trim()).some((t) =>
             /^[A-Za-z][A-Za-z0-9](?:[^\p{L}0-9\s]+[A-Za-z][A-Za-z0-9.'’_-]*)*(?:\s+[A-Za-z][A-Za-z0-9.'’_-]*)*$/u
               .test(t)))) {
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
