// Batas 15 digit: di atas itu parseInt kehilangan presisi (dan tempel
// ratusan digit bisa tampil "∞" di input lalu tersimpan salah).
const MAX_RP_DIGITS = 15;

// Digit non-Latin (Arab-Indic, Devanagari, Bengali, Thai) tidak
// terfold NFKC; tanpa fold tempelan nominalnya terstrip kosong.
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const base = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });

const cleanRpDigits = (value: string): string => {
  // Tempelan dari bank/invoice ("Rp 349.000,00", digit fullwidth
  // "４９０００") sebelumnya: desimal sen ikut jadi digit sehingga
  // nominal 100x lipat, fullwidth terstrip kosong. Normalisasi NFKC
  // dulu, lalu buang ekor desimal 1-2 digit di belakang pemisah
  // terakhir bila bentuknya desimal Indonesia (koma, atau titik
  // sesudah grup ribuan koma Inggris). Grup ribuan 3 digit utuh.
  let s = foldDigits(String(value).normalize('NFKC')).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  // Tempelan berlabel ("Transfer 2026: Rp50.000") dulu digit label
  // ikut tergabung jadi nominal lain. Bila ada penanda Rp/IDR di
  // tengah, ambil nominal sesudah penanda pertama saja.
  const marked = s.match(/(?:rp\.?|idr)\s*([0-9][0-9.,\s]*(?:rb|ribu|jt|juta|miliar|k)?)/i);
  if (marked && !/^(?:rp\.?|idr)\b/i.test(s)) s = marked[1].trim();
  s = s.replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*(?:rupiah)$/i, '').trim();
  // Singkatan satuan tempelan chat ("50rb", "1,5jt", "2k") dulu
  // terbaca 50/15/2. Koma/titik di sini desimal satuan, bukan grup.
  const unit = s.match(/^(\d+(?:[.,]\d{1,3})?)\s*(rb|ribu|jt|juta|miliar|k)$/i);
  if (unit) {
    const mult = /^(?:rb|ribu|k)$/i.test(unit[2]) ? 1000 : /^miliar$/i.test(unit[2]) ? 1000000000 : 1000000;
    const amount = Math.trunc(parseFloat(unit[1].replace(',', '.')) * mult);
    return Number.isFinite(amount) ? String(amount).slice(0, MAX_RP_DIGITS) : '';
  }
  // Notasi ilmiah tempelan spreadsheet ("3.49E+5") dulu digitnya
  // tergabung jadi 3495. Hanya bentuk utuh yang diterima.
  if (/^\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(s)) {
    const amount = Number(s.replace(',', '.'));
    return Number.isFinite(amount) && amount >= 0 ? String(Math.trunc(amount)).slice(0, MAX_RP_DIGITS) : '';
  }
  // Desimal bank tanpa grup ribuan ("349000.00") dan sen tiga nol
  // sesudah grup ("349.000,000") dulu jadi 100-1000x lipat. Titik
  // desimal polos hanya bila bagian bulat >=4 digit (tidak mungkin
  // grup ribuan pertama) agar ketikan "49.50" menuju "49.500"
  // tidak berubah jadi 49 di tengah jalan.
  const dec = s.match(/^(\d{1,3}(?:\.\d{3})+),(?:\d{1,2}|000)$/)
    || s.match(/^(\d+),(\d{1,2})$/)
    || s.match(/^(\d{1,3}(?:,\d{3})+)\.(?:\d{1,2}|000)$/)
    || s.match(/^(\d{4,})\.(\d{1,2})$/);
  if (dec) s = dec[1];
  return s.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_RP_DIGITS);
};

export const formatRpInput = (value: string | number): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    // Saldo minus yang ditampilkan tanda minusnya dipertahankan;
    // sebelumnya saldo -5.000 tampil 5.000 seolah positif.
    // String(1e21) = "1e+21" -> digit "121" salah total; BigInt
    // menjaga digit utuh sebelum dipotong batas 15 digit.
    const digits = cleanRpDigits(String(BigInt(Math.trunc(Math.abs(value)))));
    if (!digits) return '';
    const formatted = parseInt(digits, 10).toLocaleString('id-ID');
    return value < 0 && digits !== '0' ? `-${formatted}` : formatted;
  }
  // Ketikan string: tanda minus dipertahankan agar edit saldo minus
  // tidak berubah positif; digit tetap dibatasi 15.
  const strVal = String(value).trim();
  const negative = strVal.startsWith('-');
  const digits = cleanRpDigits(negative ? strVal.slice(1) : strVal);
  if (!digits) return negative ? '-' : '';
  const formatted = parseInt(digits, 10).toLocaleString('id-ID');
  return negative && digits !== '0' ? `-${formatted}` : formatted;
};

export const parseRpInput = (value: string): number => {
  if (!value) return 0;
  const negative = String(value).trim().startsWith('-');
  const digits = cleanRpDigits(negative ? String(value).trim().slice(1) : String(value));
  const parsed = digits ? parseInt(digits, 10) : 0;
  return negative ? -parsed : parsed;
};

// Tanggal nama berkas ekspor/backup selalu Asia/Jakarta, bukan zona
// perangkat (perangkat di zona lain sebelumnya menghasilkan tanggal beda,
// dan tanggal rusak tampil "NaNNaNNaN" di nama berkas).
const jakartaParts = (date: Date): Record<string, string> => {
  const safe = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(safe);
  const out: Record<string, string> = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  // Sebagian ICU memberi jam "24" untuk tengah malam dan tahun
  // tanpa nol depan; nama berkas/tanggal ISO wajib lebar tetap.
  if (out.hour === '24') out.hour = '00';
  out.day = String(out.day || '01').padStart(2, '0');
  out.month = String(out.month || '01').padStart(2, '0');
  out.year = String(out.year || '1970').padStart(4, '0');
  out.hour = String(out.hour || '00').padStart(2, '0');
  out.minute = String(out.minute || '00').padStart(2, '0');
  return out;
};

export const formatDateToDDMMYYYY = (date: Date = new Date()): string => {
  const p = jakartaParts(date);
  return `${p.day}${p.month}${p.year}`;
};

export const formatDateToDDMMYYYY_HHMM = (date: Date = new Date()): string => {
  const p = jakartaParts(date);
  return `${p.day}${p.month}${p.year}_${p.hour}${p.minute}`;
};

// Dibangun dari parts, bukan format locale: urutan en-CA tidak
// dijamin YYYY-MM-DD di semua ICU/perangkat, dan tanggal transaksi
// yang tertukar bulan-tanggal merusak catatan diam-diam.
export const jakartaTodayStr = (): string => {
  const p = jakartaParts(new Date());
  return `${p.year}-${p.month}-${p.day}`;
};
export const jakartaMonthStr = (): string => jakartaTodayStr().slice(0, 7);
