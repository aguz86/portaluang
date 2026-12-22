// Batas 15 digit: di atas itu parseInt kehilangan presisi (dan tempel
// ratusan digit bisa tampil "∞" di input lalu tersimpan salah).
const MAX_RP_DIGITS = 15;

const cleanRpDigits = (value: string): string => {
  // Tempelan dari bank/invoice ("Rp 349.000,00", digit fullwidth
  // "４９０００") sebelumnya: desimal sen ikut jadi digit sehingga
  // nominal 100x lipat, fullwidth terstrip kosong. Normalisasi NFKC
  // dulu, lalu buang ekor desimal 1-2 digit di belakang pemisah
  // terakhir bila bentuknya desimal Indonesia (koma, atau titik
  // sesudah grup ribuan koma Inggris). Grup ribuan 3 digit utuh.
  let s = String(value).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  s = s.replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*(?:rupiah)$/i, '').trim();
  const dec = s.match(/^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/)
    || s.match(/^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/);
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
  const digits = cleanRpDigits(strVal);
  if (!digits) return negative ? '-' : '';
  const formatted = parseInt(digits, 10).toLocaleString('id-ID');
  return negative && digits !== '0' ? `-${formatted}` : formatted;
};

export const parseRpInput = (value: string): number => {
  if (!value) return 0;
  const negative = String(value).trim().startsWith('-');
  const digits = cleanRpDigits(String(value));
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
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
};

export const formatDateToDDMMYYYY = (date: Date = new Date()): string => {
  const p = jakartaParts(date);
  return `${p.day}${p.month}${p.year}`;
};

export const formatDateToDDMMYYYY_HHMM = (date: Date = new Date()): string => {
  const p = jakartaParts(date);
  return `${p.day}${p.month}${p.year}_${p.hour}${p.minute}`;
};

export const jakartaTodayStr = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const jakartaMonthStr = (): string => jakartaTodayStr().slice(0, 7);
