import { ExportDateRangeModal } from "./ExportDateRangeModal";
import { formatDateToDDMMYYYY_HHMM , jakartaMonthStr } from '../utils/format';
import React, { useState, useMemo } from 'react';
import { BudgetCategory, Transaction, Investment, formatRupiah } from '../types';
import { PieChart as PieIcon, Printer, FileSpreadsheet, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, PieChart, Pie, Cell, CartesianGrid } from 'recharts';

interface FinancialReportsViewProps {
  budgetCategories: BudgetCategory[];
  transactions: Transaction[];
  investments?: Investment[];
  marketPrices?: Record<string, { price: number; loading: boolean }>;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const COLORS = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#64748B', '#14B8A6'];

// Data dari DB/polling bisa korup: jangan crash, jangan salah baca nominal.
const cleanAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string') return 0;
  const t = v.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
    .replace(/^(?:rp|idr)\s*/i, '').replace(/,00$/, '').replace(/\.00$/, '');
  if (!/^-?\d{1,3}(?:[.,]\d{3})+$/.test(t) && !/^-?\d+(?:[.,]\d+)?$/.test(t)) return 0;
  const n = /^-?\d{1,3}(?:[.,]\d{3})+$/.test(t)
    ? Number(t.replace(/[.,]/g, ''))
    : Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const cleanText = (v: unknown, fallback = ''): string => {
  if (typeof v !== 'string') return fallback;
  const t = v.normalize('NFKC').replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim();
  return t ? [...t].slice(0, 120).join('') : fallback;
};
const cleanDate = (v: unknown): string => {
  if (typeof v !== 'string') return '';
  const d = v.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const dt = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== d ? '' : d;
};
const normKey = (v: unknown): string => cleanText(v).toLowerCase().replace(/\s+/g, ' ');
const axisTick = (val: number): string => {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 999500000) return `${sign}${String(Math.round(abs / 1e8) / 10).replace('.', ',')}M`;
  if (abs >= 999500) return `${sign}${String(Math.round(abs / 1e5) / 10).replace('.', ',')}Jt`;
  if (abs >= 1000) return `${sign}${Math.round(abs / 1000)}rb`;
  return `${sign}${Math.round(abs)}`;
};
// Sel CSV: kutip selalu, formula (=,+,-,@) dinetralkan agar tidak jalan di Sheets/Excel.
const csvCell = (v: unknown): string => {
  let t = typeof v === 'number' && Number.isFinite(v) ? String(v) : cleanText(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};

export const FinancialReportsView: React.FC<FinancialReportsViewProps> = ({
  budgetCategories,
  transactions,
  investments = [],
  marketPrices = {},
}) => {
  const [exportModalConfig, setExportModalConfig] = useState<{ isOpen: boolean; type: 'pdf' | 'csv' }>({
    isOpen: false,
    type: 'csv',
  });
  const [printDateRange, setPrintDateRange] = useState<{ start: string; end: string } | null>(null);
  const [exportError, setExportError] = useState('');
  const busyRef = React.useRef(false);
  const [exportBusy, setExportBusy] = useState(false);
  const currentMonth = jakartaMonthStr();

  const safeTransactions = (Array.isArray(transactions) ? transactions : [])
    .filter((t) => t && typeof t === 'object')
    .map((t) => ({
      date: cleanDate((t as Transaction).date),
      category: normKey((t as Transaction).category),
      type: normKey((t as Transaction).type),
      amount: cleanAmount((t as Transaction).amount),
    }));
  const safeCategories = (Array.isArray(budgetCategories) ? budgetCategories : [])
    .filter((c) => c && typeof c === 'object')
    .map((c, i) => ({
      id: cleanText((c as BudgetCategory).id, `cat-${i}`),
      group: cleanText((c as BudgetCategory).group, 'Lainnya'),
      name: cleanText((c as BudgetCategory).name, 'Tanpa nama'),
      planned: Math.max(0, cleanAmount((c as BudgetCategory).planned)),
    }));

  const effectiveTransactions = printDateRange
    ? safeTransactions.filter((t) => t.date && t.date >= printDateRange.start && t.date <= printDateRange.end)
    : safeTransactions;

  const monthTransactions = printDateRange
    ? effectiveTransactions
    : safeTransactions.filter((t) => t.date.startsWith(currentMonth));

  const getActualForCategory = (catName: string) => {
    const key = normKey(catName);
    return monthTransactions
      .filter((t) => t.category === key && t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);
  };

  const seenCatIds = new Set<string>();
  const varianceReport = safeCategories
    .filter((c) => normKey(c.group) !== 'pemasukan')
    .map((c) => {
      const actual = getActualForCategory(c.name);
      const diff = c.planned - actual;
      let id = c.id;
      if (seenCatIds.has(id)) id = `${id}-${seenCatIds.size}`;
      seenCatIds.add(id);
      return { id, group: c.group, name: c.name, planned: c.planned, actual, diff };
    });

  const totalPlanned = varianceReport.reduce((sum, r) => sum + r.planned, 0);
  const totalActual = varianceReport.reduce((sum, r) => sum + r.actual, 0);

  const safeInvestments = (Array.isArray(investments) ? investments : [])
    .filter((inv) => inv && typeof inv === 'object')
    .map((inv) => {
      const ticker = cleanText((inv as Investment).ticker).toUpperCase();
      const live = ticker && marketPrices && typeof marketPrices === 'object'
        ? cleanAmount((marketPrices as Record<string, { price?: unknown }>)[ticker]?.price)
        : 0;
      const buy = Math.max(0, cleanAmount((inv as Investment).averageBuyPrice));
      const qty = Math.max(0, cleanAmount((inv as Investment).quantity));
      const mult = normKey((inv as Investment).category) === 'saham' ? 100 : 1;
      return {
        name: cleanText((inv as Investment).name, ticker || 'Investasi'),
        value: qty * (live > 0 ? live : buy) * mult,
        cost: qty * buy * mult,
      };
    })
    .filter((inv) => Number.isFinite(inv.value) && inv.value > 0);
  const mergedInvestments = new Map<string, { name: string; value: number; cost: number }>();
  safeInvestments.forEach((inv) => {
    const prev = mergedInvestments.get(normKey(inv.name));
    if (prev) { prev.value += inv.value; prev.cost += inv.cost; }
    else mergedInvestments.set(normKey(inv.name), { ...inv });
  });
  const currentInvestmentValues = [...mergedInvestments.values()]
    .sort((a, b) => b.value - a.value)
    .slice(0, 12);

  const totalCurrentMarketValue = currentInvestmentValues.reduce((sum, inv) => sum + inv.value, 0);

  const monthlyComparisonBarData = useMemo(() => {
    const [cy, cm] = currentMonth.split('-').map(Number);
    const buckets: { key: string; name: string; Pemasukan: number; Pengeluaran: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(cy, cm - 1 - i, 1));
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      buckets.push({
        key: `${yyyy}-${mm}`,
        name: `${SHORT_MONTHS[d.getUTCMonth()]} ${String(yyyy).slice(2)}`,
        Pemasukan: 0,
        Pengeluaran: 0,
      });
    }
    safeTransactions.forEach((tx) => {
      if (!tx.date) return;
      const target = buckets.find((b) => b.key === tx.date.substring(0, 7));
      if (target) {
        if (tx.type === 'income') target.Pemasukan += tx.amount;
        else if (tx.type === 'expense') target.Pengeluaran += tx.amount;
      }
    });
    buckets.forEach((b) => {
      b.Pemasukan = Math.max(0, b.Pemasukan);
      b.Pengeluaran = Math.max(0, b.Pengeluaran);
    });
    return buckets;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, currentMonth]);

  const handlePrint = () => {
    setExportModalConfig({ isOpen: true, type: 'pdf' });
  };

  const executePrint = (startDate: string, endDate: string) => {
    setPrintDateRange({ start: startDate, end: endDate });
    setTimeout(() => {
      import('../utils/pdfGenerator').then(({ generatePDF }) => {
        generatePDF('financial-reports-view', `Laporan_Keuangan_${formatDateToDDMMYYYY_HHMM()}.pdf`);
        setTimeout(() => setPrintDateRange(null), 500);
      });
    }, 300);
  };

  const handleExportGoogleSheets = () => {
    setExportModalConfig({ isOpen: true, type: 'csv' });
  };

  const executeExportGoogleSheets = (startDate: string, endDate: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setExportBusy(true);
    setExportError('');
    setPrintDateRange({ start: startDate, end: endDate });
    setTimeout(() => {
      try {
        exportGoogleSheetsInternal();
      } catch {
        setExportError('File CSV gagal dibuat. Coba lagi.');
      } finally {
        setTimeout(() => setPrintDateRange(null), 500);
        busyRef.current = false;
        setExportBusy(false);
      }
    }, 300);
  };

  const exportGoogleSheetsInternal = () => {
    const headers = ['Kelompok', 'Jenis Anggaran', 'Rencana (IDR)', 'Sudah Terpakai (IDR)', 'Selisih (IDR)'];
    const rows = varianceReport.map((r) => [csvCell(r.group), csvCell(r.name), r.planned, r.actual, r.diff].join(','));
    const blob = new Blob(['\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Portal Uang_Laporan_Budget_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Jujur: tidak ada data riwayat tersimpan, jadi jangan karang 6 bulan.
  // Tampilkan perbandingan modal vs nilai pasar saat ini saja.
  const investmentChartData = useMemo(() => {
    const currentMarketValue = currentInvestmentValues.reduce((sum, inv) => sum + inv.value, 0);
    const currentCostBasis = currentInvestmentValues.reduce((sum, inv) => sum + inv.cost, 0);
    if (currentMarketValue <= 0 && currentCostBasis <= 0) return [];
    return [{
      name: 'Saat ini',
      'Nilai Pasar': currentMarketValue,
      'Modal Investasi': currentCostBasis,
    }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [investments, marketPrices]);

  const tooltipStyle = {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderRadius: '14px',
    boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
    fontSize: '12px',
    color: '#0F172A',
  };

  return (
    <>
      <ExportDateRangeModal
        isOpen={exportModalConfig.isOpen}
        onClose={() => setExportModalConfig({ ...exportModalConfig, isOpen: false })}
        onConfirm={exportModalConfig.type === 'pdf' ? executePrint : executeExportGoogleSheets}
        transactions={transactions}
        exportType={exportModalConfig.type}
      />

      <div id="financial-reports-view" className="space-y-6 animate-fadeIn">
        {/* Top Banner */}
        <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <PieIcon className="w-5 h-5 text-[#2563EB]" />
              <h2 className="text-xl font-bold text-slate-900">Statistik & Laporan Keuangan</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Audit rinci selisih pengeluaran anggaran, perbandingan arus kas bulanan, dan ringkasan portofolio investasi kamu.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportGoogleSheets}
              disabled={exportBusy}
              title="Unduh file CSV kompatibel Google Sheets & Excel"
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] text-xs font-semibold flex items-center gap-1.5 border border-blue-200 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#2563EB]" />
              <span>Unduh File CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={exportBusy}
              title="Cetak atau Simpan sebagai Laporan PDF"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak PDF</span>
            </button>
          </div>
        </div>

        {exportError && (
          <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-2xl px-4 py-3 break-words">
            {exportError}
          </div>
        )}

        {/* Bar Chart: Multi-month Income vs Spending */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Perbandingan Pemasukan vs Pengeluaran</h3>
            <p className="text-xs text-slate-500">Statistik arus kas 6 bulan terakhir</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyComparisonBarData} margin={{ top: 10, right: 10, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#64748B"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val: number) => axisTick(val)}
                />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatRupiah(val)} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Pemasukan" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={28} />
                <Bar dataKey="Pengeluaran" fill="#F43F5E" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Investment Charts */}
        {(investments.length > 0 || investmentChartData.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[#2563EB]" />
                <span>Alokasi Portofolio Investasi</span>
              </h3>
              {currentInvestmentValues.length > 0 ? (
                <div className="h-64 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={currentInvestmentValues}
                        innerRadius={56}
                        outerRadius={78}
                        paddingAngle={4}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="46%"
                        stroke="none"
                      >
                        {currentInvestmentValues.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatRupiah(val)} contentStyle={tooltipStyle} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} formatter={(value: string) => { const item = currentInvestmentValues.find((i) => i.name === value); const pct = item && totalCurrentMarketValue > 0 ? Math.round((item.value / totalCurrentMarketValue) * 100) : 0; return `${value} · ${pct}%`; }} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-10">
                    <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Total</span>
                    <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                      {formatRupiah(totalCurrentMarketValue)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center text-slate-400 text-sm">
                  Belum ada portofolio investasi aktif
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[#2563EB]" />
                <span>Modal vs Nilai Pasar Investasi (Saat Ini)</span>
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={investmentChartData} margin={{ top: 10, right: 10, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="name" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val: number) => axisTick(val)}
                    />
                    <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatRupiah(val)} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Modal Investasi" fill="#94A3B8" radius={[6, 6, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="Nilai Pasar" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* Variance Report Table */}
        <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="p-5 bg-slate-50/70 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 text-sm">Laporan Selisih Anggaran (Bulan Ini)</h3>
            <div className="text-xs font-mono flex flex-wrap items-center gap-3">
              <span>
                <span className="text-slate-500">Anggaran: </span>
                <span className="font-bold text-[#2563EB] tabular-nums">{formatRupiah(totalPlanned)}</span>
              </span>
              <span>
                <span className="text-slate-500">Realisasi: </span>
                <span className="font-bold text-slate-900 tabular-nums">{formatRupiah(totalActual)}</span>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50 text-[#1E3A8A] font-bold uppercase text-[13px] tracking-wide border-b-2 border-blue-200">
                <tr>
                  <th className="py-3 px-4">Kelompok</th>
                  <th className="py-3 px-4">Jenis Anggaran</th>
                  <th className="py-3 px-4 text-right bg-blue-100">Rencana</th>
                  <th className="py-3 px-4 text-right bg-rose-50 text-rose-700">Sudah Terpakai</th>
                  <th className="py-3 px-4 text-right bg-emerald-50 text-emerald-700">Selisih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {varianceReport.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                      Belum ada kategori anggaran. Buat anggaran dulu di menu Anggaran Nol.
                    </td>
                  </tr>
                )}
                {varianceReport.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 text-slate-500">{r.group}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{r.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(r.planned)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(r.actual)}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                        r.diff >= 0 ? 'text-[#2563EB]' : 'text-rose-600'
                      }`}
                    >
                      {r.diff >= 0 ? `+${formatRupiah(r.diff)}` : `-${formatRupiah(Math.abs(r.diff))}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
};
