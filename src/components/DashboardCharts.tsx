import React, { useId, useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatRupiah } from '../types';

export interface CashFlowPoint {
  month: string;
  income: number;
  expense: number;
}

export interface ExpenseSlice {
  name: string;
  value: number;
}

const CHART_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#06B6D4', '#EF4444'];


// Nominal grafik adalah besaran (pemasukan/pengeluaran), bukan saldo:
// data rusak (NaN/Infinity/negatif/objek/boolean) tidak boleh membuat
// sumbu meloncat atau batang terbalik. String tergrup sah dari data
// lama ("49.000", "Rp 349.000,00", "49,000") tetap terbaca benar;
// hex/notasi ilmiah ditolak jadi 0, selaras parser nominal lane lain.
// Digit non-Latin (Arab-Indic/Devanagari/Bengali/Thai) hasil salin-tempel
// impor tidak dilipat NFKC; tanpa ini nominal sah terbaca 0 di grafik.
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const zero = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - zero);
  });

const SUFFIX_MULTIPLIER: Record<string, number> = {
  rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6, miliar: 1e9, milyar: 1e9,
};

const chartAmount = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : 0;
  if (typeof val !== 'string') return 0;
  const s = foldDigits(val.normalize('NFKC'))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '').trim()
    .replace(/^(?:rp\.?|idr)\s*/i, '').replace(/\s*(?:rupiah)$/i, '').trim();
  // Singkatan nominal data lama/impor ("50rb", "1,5jt", "2 miliar")
  // sebelumnya terbaca 0 sehingga batang/irisan hilang diam-diam.
  const suffixed = s.match(/^\+?(\d+(?:[.,]\d{1,3})?)\s*(rb|ribu|k|jt|juta|miliar|milyar)$/i);
  if (suffixed) {
    const n = Number(suffixed[1].replace(',', '.')) * SUFFIX_MULTIPLIER[suffixed[2].toLowerCase()];
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  if (!/^\+?\d{1,3}(?:[., ]\d{3})+(?:[.,]\d{1,2})?$|^\+?\d+(?:[.,]\d{1,2})?$/.test(s)) return 0;
  const grouped = s.replace(/^\+/, '').replace(/[., ](?=\d{3}(?:[., ]|$))/g, '');
  const n = Number(grouped.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const cleanLabel = (val: unknown, fallback: string): string => {
  if (typeof val !== 'string') return fallback;
  // NFKC melipat fullwidth; bidi override salin-tempel dulu lolos dan
  // bisa membalik tampilan label bulan/kategori di tooltip + aria.
  const s = val.normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s ? Array.from(s).slice(0, 40).join('') : fallback;
};

const tooltipStyle = {
  backgroundColor: 'var(--ut-tooltip-bg)',
  borderColor: 'var(--ut-tooltip-border)',
  borderRadius: '14px',
  boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
  fontSize: '12px',
  color: 'var(--ut-ink)',
};

export const axisTickFormatter = (val: number) => {
  const n = Number.isFinite(val) ? val : 0;
  const abs = Math.abs(n);
  // Pembulatan tidak boleh menghasilkan "1000rb"/"1000Jt": naikkan
  // satuan bila hasil bulat menyentuh 1000 (999.999 -> 1Jt).
  if (abs >= 999500000) {
    const m = Math.round((n / 1000000000) * 10) / 10;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 999500) {
    const jt = Math.round((n / 1000000) * 10) / 10;
    return `${Number.isInteger(jt) ? jt.toFixed(0) : jt.toFixed(1).replace('.', ',')}Jt`;
  }
  if (abs >= 1000) return `${Math.round(n / 1000)}rb`;
  return `${Math.round(n)}`;
};

const tooltipFormatter = (val: number) => formatRupiah(chartAmount(val));

export const CashFlowChart: React.FC<{
  data: CashFlowPoint[];
  style: 'area' | 'bar';
  incomeLabel: string;
  expenseLabel: string;
}> = ({ data, style, incomeLabel, expenseLabel }) => {
  // ID gradien unik per instance: dua grafik area dalam satu halaman
  // (Beranda + Laporan) sebelumnya berbagi id yang sama, grafik kedua
  // memakai definisi pertama dan bisa kehilangan isi saat yang pertama
  // unmount.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const incomeGradId = `cobaltIncomeGrad-${uid}`;
  const expenseGradId = `slateExpenseGrad-${uid}`;
  const safeData = useMemo(
    () =>
      (Array.isArray(data) ? data : [])
        .filter((p) => p && typeof p === 'object')
        .slice(-24)
        .map((p) => ({
          month: cleanLabel(p.month, '-'),
          income: chartAmount(p.income),
          expense: chartAmount(p.expense),
        })),
    [data]
  );
  const totalIncome = safeData.reduce((sum, p) => sum + p.income, 0);
  const totalExpense = safeData.reduce((sum, p) => sum + p.expense, 0);
  return (
    <div
      className="h-full w-full"
      role="img"
      aria-label={`${cleanLabel(incomeLabel, 'Pemasukan')} ${formatRupiah(totalIncome)}, ${cleanLabel(expenseLabel, 'Pengeluaran')} ${formatRupiah(totalExpense)}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        {style === 'bar' ? (
          <BarChart data={safeData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
            <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
            <YAxis width={44} stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={axisTickFormatter} />
            <Tooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
            <Bar dataKey="income" name={incomeLabel} fill="var(--ut-accent)" radius={[6, 6, 0, 0]} maxBarSize={24} />
            <Bar dataKey="expense" name={expenseLabel} fill="#94A3B8" radius={[6, 6, 0, 0]} maxBarSize={24} />
          </BarChart>
        ) : (
          <AreaChart data={safeData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={incomeGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.26} />
                <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
              </linearGradient>
              <linearGradient id={expenseGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#94A3B8" stopOpacity={0.24} />
                <stop offset="95%" stopColor="#94A3B8" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
            <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
            <YAxis width={44} stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={axisTickFormatter} />
            <Tooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
            <Area type="monotone" dataKey="income" name={incomeLabel} stroke="#2563EB" fillOpacity={1} fill={`url(#${incomeGradId})`} strokeWidth={2.5} />
            <Area type="monotone" dataKey="expense" name={expenseLabel} stroke="#64748B" fillOpacity={1} fill={`url(#${expenseGradId})`} strokeWidth={2.5} />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
};

export const ExpenseDonutChart: React.FC<{ data: ExpenseSlice[] }> = ({ data }) => {
  const safeData = useMemo(() => {
    // Nama kategori sama digabung satu irisan (sebelumnya dua irisan
    // terbaca sebagai kategori berbeda di tooltip), nama non-string
    // tidak tampil "[object Object]".
    // Kunci gabung dinormalisasi: "Makanan", " makanan ", dan fullwidth
    // adalah kategori yang sama; sebelumnya jadi irisan terpisah.
    const byName = new Map<string, { name: string; value: number }>();
    for (const slice of Array.isArray(data) ? data : []) {
      if (!slice || typeof slice !== 'object') continue;
      const value = chartAmount(slice.value);
      if (value <= 0) continue;
      const name = cleanLabel(slice.name, 'Lainnya');
      const key = name.toLowerCase();
      const existing = byName.get(key);
      if (existing) existing.value += value;
      else byName.set(key, { name, value });
    }
    const sorted = Array.from(byName.values()).sort((a, b) => b.value - a.value);
    if (sorted.length <= 12) return sorted;
    // Irisan ke-13 dst sebelumnya dibuang diam-diam: persen tooltip dan
    // ringkasan aria dihitung dari total yang lebih kecil dari aslinya.
    // Sisa digabung ke "Lainnya" agar total tetap utuh.
    const top = sorted.slice(0, 11);
    const restTotal = sorted.slice(11).reduce((sum, s) => sum + s.value, 0);
    const lainnya = top.find((s) => s.name.toLowerCase() === 'lainnya');
    if (lainnya) lainnya.value += restTotal;
    else top.push({ name: 'Lainnya', value: restTotal });
    return top.sort((a, b) => b.value - a.value);
  }, [data]);
  const total = safeData.reduce((sum, s) => sum + s.value, 0);
  return (
    <div
      className="h-full w-full"
      role="img"
      aria-label={safeData.map((s) => `${s.name} ${formatRupiah(s.value)}`).join(', ') || 'Tidak ada data pengeluaran'}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={safeData}
            cx="50%"
            cy="50%"
            innerRadius={52}
            outerRadius={76}
            paddingAngle={safeData.length > 1 ? 3 : 0}
            dataKey="value"
            nameKey="name"
            stroke="none"
          >
            {safeData.map((slice, index) => (
              <Cell key={`cell-${slice.name}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{ ...tooltipStyle, borderRadius: '12px' }}
            formatter={(val: number, name: string) => [
              total > 0
                ? `${formatRupiah(chartAmount(val))} (${Math.round((chartAmount(val) / total) * 100)}%)`
                : formatRupiah(chartAmount(val)),
              name,
            ]}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};
