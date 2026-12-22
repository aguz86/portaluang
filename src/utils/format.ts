export const formatRpInput = (value: string | number): string => {
  if (value === undefined || value === null) return '';
  const strVal = value.toString().trim();
  const negative = strVal.startsWith('-');
  const digits = strVal.replace(/\D/g, '');
  if (!digits) return negative ? '-' : '';
  const formatted = parseInt(digits, 10).toLocaleString('id-ID');
  return negative && formatted !== '0' ? `-${formatted}` : formatted;
};

export const parseRpInput = (value: string): number => {
  if (!value) return 0;
  const negative = value.trim().startsWith('-');
  const digits = value.replace(/\D/g, '');
  const parsed = digits ? parseInt(digits, 10) : 0;
  return negative ? -parsed : parsed;
};

export const formatDateToDDMMYYYY = (date: Date = new Date()): string => {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}${m}${y}`;
};

export const formatDateToDDMMYYYY_HHMM = (date: Date = new Date()): string => {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d}${m}${y}_${hh}${mm}`;
};

export const jakartaTodayStr = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const jakartaMonthStr = (): string => jakartaTodayStr().slice(0, 7);
