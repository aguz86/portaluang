// Batas 15 digit: di atas itu parseInt kehilangan presisi (dan tempel
// ratusan digit bisa tampil "∞" di input lalu tersimpan salah).
const MAX_RP_DIGITS = 15;

const cleanRpDigits = (value: string): string =>
  value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_RP_DIGITS);

export const formatRpInput = (value: string | number): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  const strVal = value.toString().trim();
  const negative = strVal.startsWith('-');
  const digits = cleanRpDigits(strVal);
  if (!digits) return negative ? '-' : '';
  const formatted = parseInt(digits, 10).toLocaleString('id-ID');
  return negative && formatted !== '0' ? `-${formatted}` : formatted;
};

export const parseRpInput = (value: string): number => {
  if (!value) return 0;
  const negative = value.trim().startsWith('-');
  const digits = cleanRpDigits(value);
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
