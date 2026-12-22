import { ExportDateRangeModal } from "./ExportDateRangeModal";
import { AccountIcon, CategoryIcon, TickerBadge } from './FinanceIcon';
import { formatDateToDDMMYYYY_HHMM } from '../utils/format';
import React, { useEffect, useRef, useState } from 'react';
import { Account, Transaction, formatRupiah } from '../types';
import {
  Search,
  Plus,
  Trash2,
  ArrowUpDown,
  FileSpreadsheet,
  Printer,
  X,
} from 'lucide-react';

const cleanText = (v: unknown, cap = 300): string =>
  typeof v === 'string'
    ? Array.from(v.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')).slice(0, cap).join('')
    : '';

const foldDigits = (v: string): string =>
  v.normalize('NFKC').replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59]/g, (c) =>
    String('0123456789'['\u0660\u06f0\u0966\u09e6\u0e50'.split('').findIndex((z) => c >= z && c <= String.fromCharCode(z.charCodeAt(0) + 9)) >= 0
      ? c.charCodeAt(0) - [0x660, 0x6f0, 0x966, 0x9e6, 0xe50].find((z) => c.charCodeAt(0) >= z && c.charCodeAt(0) <= z + 9)!
      : 0]));

const parseAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string') return 0;
  const t = foldDigits(v).replace(/[\u200b-\u200f\ufeff\s]/g, '').replace(/^(?:rp|idr)/i, '');
  if (!/^[+-]?(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/.test(t)) return 0;
  const neg = t.startsWith('-');
  const body = t.replace(/^[+-]/, '');
  const dec = body.match(/[.,](\d{1,2})$/);
  const intPart = (dec ? body.slice(0, -dec[0].length) : body).replace(/[.,]/g, '');
  const n = Number(intPart + (dec ? '.' + dec[1] : ''));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
};

const normType = (v: unknown): string => cleanText(v, 40).trim().toLowerCase().replace(/[\s-]+/g, '_');
const validDateMs = (v: unknown): number => {
  const t = cleanText(v, 40).trim();
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return 0;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.getTime() : 0;
};
const csvCell = (v: unknown): string => {
  let t = cleanText(typeof v === 'number' ? String(v) : v, 1000);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
};

const HighlightText = ({ text, highlight }: { text: unknown; highlight: string }) => {
  const clean = cleanText(text);
  const term = cleanText(highlight, 200).trim();
  if (!term) return <>{clean}</>;
  const regex = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  const parts = clean.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="bg-blue-100 text-[#1D4ED8] rounded px-0.5 font-semibold">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
};

interface TransactionsViewProps {
  transactions: Transaction[];
  accounts: Account[];
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
  onDeleteTransaction: (id: string) => void;
  onToggleStatus: (id: string) => void;
  onOpenQuickAdd: () => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  accounts,
  onDeleteTransaction,
  onOpenQuickAdd,
}) => {
  const safeTransactions = (Array.isArray(transactions) ? transactions : []).filter(
    (t: any) => t && typeof t === 'object' && !Array.isArray(t)
  );
  const safeAccounts = (Array.isArray(accounts) ? accounts : []).filter(
    (a: any) => a && typeof a === 'object' && !Array.isArray(a)
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const printBusyRef = useRef(false);
  const printTimersRef = useRef<number[]>([]);
  useEffect(() => () => { printTimersRef.current.forEach((t) => window.clearTimeout(t)); }, []);
  const [searchTerm, setSearchTerm] = useState('');
  const [exportModalConfig, setExportModalConfig] = useState<{ isOpen: boolean; type: 'pdf' | 'csv' }>({
    isOpen: false,
    type: 'csv',
  });
  const [printDateRange, setPrintDateRange] = useState<{ start: string; end: string } | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedAccount, setSelectedAccount] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  const categories = Array.from(
    new Map(
      safeTransactions
        .map((t: any) => cleanText(t.category, 120).trim() || 'Lainnya')
        .map((c: string) => [c.toLowerCase(), c] as const)
    ).values()
  ).sort((a, b) => a.localeCompare(b, 'id'));
  const effectiveCategory = selectedCategory === 'ALL' || categories.includes(selectedCategory) ? selectedCategory : 'ALL';
  const effectiveAccount =
    selectedAccount === 'ALL' || safeAccounts.some((a: any) => String(a.id) === selectedAccount) ? selectedAccount : 'ALL';

  const filteredTransactions = safeTransactions
    .filter((tx: any) => {
      const term = cleanText(searchTerm, 200).trim().toLowerCase();
      const dateText = cleanText(tx.date, 40).trim();
      const matchesDate = printDateRange
        ? validDateMs(dateText) > 0 && dateText.slice(0, 10) >= printDateRange.start && dateText.slice(0, 10) <= printDateRange.end
        : true;
      const accName = cleanText(safeAccounts.find((a: any) => String(a.id) === String(tx.accountId))?.name, 120) || 'Dompet';
      const haystack = [tx.payee, tx.category, tx.notes, accName, dateText, String(Math.abs(parseAmount(tx.amount)))]
        .map((v) => cleanText(v).toLowerCase())
        .join(' ');
      const matchesSearch = !term || haystack.includes(term);
      const cat = cleanText(tx.category, 120).trim() || 'Lainnya';
      const matchesCat = effectiveCategory === 'ALL' || cat.toLowerCase() === effectiveCategory.toLowerCase();
      const matchesAcc = effectiveAccount === 'ALL' || String(tx.accountId) === effectiveAccount;
      const matchesType = selectedType === 'ALL' || normType(tx.type) === selectedType;
      return matchesDate && matchesSearch && matchesCat && matchesAcc && matchesType;
    })
    .sort((a: any, b: any) => {
      const diff = validDateMs(a.date) - validDateMs(b.date);
      const byDate = sortAsc ? diff : -diff;
      return byDate !== 0 ? byDate : String(a.id ?? '').localeCompare(String(b.id ?? ''));
    });

  const handlePrint = () => {
    setExportModalConfig({ isOpen: true, type: 'pdf' });
  };

  const executePrint = (startDate: string, endDate: string) => {
    if (printBusyRef.current) return;
    printBusyRef.current = true;
    setPrintDateRange({ start: startDate, end: endDate });
    const t1 = window.setTimeout(() => {
      import('../utils/pdfGenerator')
        .then(({ generatePDF }) => generatePDF('transactions-view', `Laporan_Transaksi_${formatDateToDDMMYYYY_HHMM()}.pdf`))
        .catch(() => undefined)
        .finally(() => {
          const t2 = window.setTimeout(() => {
            setPrintDateRange(null);
            printBusyRef.current = false;
          }, 500);
          printTimersRef.current.push(t2);
        });
    }, 300);
    printTimersRef.current.push(t1);
  };

  const handleExportGoogleSheets = () => {
    setExportModalConfig({ isOpen: true, type: 'csv' });
  };

  const executeExportGoogleSheets = (startDate: string, endDate: string) => {
    const headers = ['Tanggal', 'Penerima/Merchant/Keterangan', 'Kategori', 'Rekening', 'Jumlah (IDR)', 'Jenis', 'Status', 'Catatan'];
    const rows = filteredTransactions
      .filter((t: any) => validDateMs(t.date) > 0 && cleanText(t.date, 40).slice(0, 10) >= startDate && cleanText(t.date, 40).slice(0, 10) <= endDate)
      .map((t: any) => {
        const acc = cleanText(safeAccounts.find((a: any) => String(a.id) === String(t.accountId))?.name, 120) || 'Dompet';
        return [
          csvCell(cleanText(t.date, 40).slice(0, 10)),
          csvCell(t.payee),
          csvCell(cleanText(t.category, 120).trim() || 'Lainnya'),
          csvCell(acc),
          String(parseAmount(t.amount)),
          csvCell(normType(t.type)),
          csvCell(cleanText(t.status, 40).trim().toLowerCase()),
          csvCell(t.notes),
        ].join(',');
      });
    const blob = new Blob(['\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Portal Uang_Unduh File_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const typeTabs = [
    { id: 'ALL', label: 'Semua' },
    { id: 'expense', label: 'Pengeluaran' },
    { id: 'income', label: 'Pemasukan' },
    { id: 'transfer', label: 'Transfer' },
    { id: 'sinking_fund', label: 'Tabungan' },
  ];

  return (
    <>
      <ExportDateRangeModal
        isOpen={exportModalConfig.isOpen}
        onClose={() => setExportModalConfig({ ...exportModalConfig, isOpen: false })}
        onConfirm={exportModalConfig.type === 'pdf' ? executePrint : executeExportGoogleSheets}
        transactions={safeTransactions}
        exportType={exportModalConfig.type}
      />

      <div id="transactions-view" className="space-y-5 animate-fadeIn">
        {/* Filter & Export Header Card */}
        <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Riwayat Transaksi</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan {filteredTransactions.length} dari {safeTransactions.length} entri transaksi
                {searchTerm && <span className="ml-1 text-[#2563EB] font-semibold">· "{searchTerm}"</span>}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleExportGoogleSheets}
                title="Unduh File data transaksi dalam format CSV"
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 border border-emerald-200 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Unduh File CSV</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                title="Cetak atau Simpan sebagai Laporan PDF"
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 border border-slate-200 transition-colors whitespace-nowrap"
              >
                <Printer className="w-4 h-4 text-slate-600" />
                <span>Cetak PDF</span>
              </button>

              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Tambah Transaksi</span>
              </button>
            </div>
          </div>

          {/* Type Filter Segmented Pills */}
          <div role="group" aria-label="Saring jenis transaksi" className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-2xl overflow-x-auto scrollbar-none">
            {typeTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedType(tab.id)}
                aria-pressed={selectedType === tab.id}
                className={`min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  selectedType === tab.id
                    ? 'bg-white text-[#2563EB] shadow-sm'
                    : 'text-slate-500 hover:text-[#1D4ED8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search & Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
              <input
                type="text"
                aria-label="Cari transaksi"
                placeholder="Cari merchant, catatan, kategori..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && searchTerm) { e.stopPropagation(); setSearchTerm(''); } }}
                className="w-full min-h-11 bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-9 py-2.5 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-0.5 top-0 flex h-11 w-11 items-center justify-center text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-200 transition-colors"
                  title="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Saring kategori transaksi"
              value={effectiveCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full min-h-11 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2563EB]"
            >
              <option value="ALL">Semua Kategori</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Saring rekening transaksi"
              value={effectiveAccount}
              onChange={(e) => setSelectedAccount(e.target.value)}
              className="w-full min-h-11 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2563EB]"
            >
              <option value="ALL">Semua Rekening / Dompet</option>
              {safeAccounts.map((acc: any) => (
                <option key={String(acc.id)} value={String(acc.id)}>
                  {cleanText(acc.name, 120) || 'Dompet'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Ledger Table / Card */}
        <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50 text-[#1E3A8A] font-bold uppercase text-[13px] tracking-wide border-b-2 border-blue-200">
                <tr>
                  <th aria-sort={sortAsc ? 'ascending' : 'descending'} className="py-3.5 px-4">
                    <button
                      type="button"
                      onClick={() => setSortAsc(!sortAsc)}
                      aria-label={`Urutkan tanggal ${sortAsc ? 'terbaru dulu' : 'terlama dulu'}`}
                      className="flex min-h-11 items-center gap-1.5 rounded-lg px-1 hover:text-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <span>Tanggal</span>
                      <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="sr-only">{sortAsc ? 'terlama dulu' : 'terbaru dulu'}</span>
                    </button>
                  </th>
                  <th className="py-3.5 px-4">Keterangan & Kategori</th>
                  <th className="py-3.5 px-4 hidden md:table-cell">Rekening</th>
                  <th className="py-3.5 px-4 text-right bg-blue-100">Nominal</th>
                  <th className="py-3.5 px-4 text-center bg-rose-50 text-rose-700">Hapus</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredTransactions.map((tx: any) => {
                  const accName = cleanText(safeAccounts.find((a: any) => String(a.id) === String(tx.accountId))?.name, 120) || 'Dompet';
                  const txType = normType(tx.type);
                  const isIncome = txType === 'income';
                  const isTransfer = txType === 'transfer' || txType === 'sinking_fund';
                  const payeeText = cleanText(tx.payee) || 'Transaksi';
                  const categoryText = cleanText(tx.category, 120).trim() || 'Lainnya';
                  const dateText = validDateMs(tx.date) > 0 ? cleanText(tx.date, 40).slice(0, 10) : '—';
                  const isPending = cleanText(tx.status, 40).trim().toLowerCase() === 'pending';

                  return (
                    <tr key={String(tx.id ?? payeeText + dateText)} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {dateText}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          {categoryText.toLowerCase() === 'investasi'
                            ? <TickerBadge ticker={cleanText(tx.subcategory, 40)} name={payeeText} size="sm" />
                            : <CategoryIcon category={categoryText} />}
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 text-sm break-words [overflow-wrap:anywhere]">
                              <HighlightText text={payeeText} highlight={searchTerm} />
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              <HighlightText text={categoryText} highlight={searchTerm} />
                              {isPending && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700">Menunggu</span>}
                              <span className="md:hidden"> · {accName}</span>
                              {cleanText(tx.notes) && (
                                <span className="text-slate-400">
                                  {' · '}
                                  <HighlightText text={cleanText(tx.notes)} highlight={searchTerm} />
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-medium hidden md:table-cell">
                        <span className="flex items-center gap-2 min-w-0">
                          <AccountIcon name={accName} />
                          <span className="truncate">{accName}</span>
                        </span>
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono font-bold text-sm tabular-nums whitespace-nowrap ${
                          isIncome ? 'text-emerald-600' : isTransfer ? 'text-[#2563EB]' : 'text-rose-600'
                        }`}
                      >
                        {isIncome ? '+' : isTransfer ? '' : '-'}
                        {formatRupiah(Math.abs(parseAmount(tx.amount)))}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {confirmDeleteId === String(tx.id) ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => { setConfirmDeleteId(null); onDeleteTransaction(tx.id); }}
                              className="min-h-11 rounded-xl bg-rose-600 px-2.5 text-[11px] font-bold text-white hover:bg-rose-700"
                              aria-label={`Yakin hapus transaksi ${payeeText}`}
                            >
                              Yakin?
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-11 rounded-xl bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
                              aria-label="Batal hapus transaksi"
                            >
                              Batal
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(String(tx.id))}
                            className="inline-flex h-11 w-11 min-w-11 min-h-11 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600"
                            title={`Hapus transaksi ${payeeText}`}
                            aria-label={`Hapus transaksi ${payeeText}`}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {filteredTransactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-slate-500">
                      <div className="flex flex-col items-center justify-center space-y-2.5">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                          <Search className="w-6 h-6" />
                        </div>
                        <p className="font-bold text-slate-800 text-sm">Tidak ada transaksi ditemukan</p>
                        <p className="text-xs text-slate-500 max-w-sm">
                          {searchTerm
                            ? `Tidak ada data yang cocok dengan kata kunci "${searchTerm}".`
                            : 'Belum ada transaksi pada filter yang dipilih.'}
                        </p>
                        {(searchTerm || effectiveCategory !== 'ALL' || effectiveAccount !== 'ALL' || selectedType !== 'ALL') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchTerm('');
                              setSelectedCategory('ALL');
                              setSelectedAccount('ALL');
                              setSelectedType('ALL');
                            }}
                            className="mt-1 min-h-[44px] px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold transition-colors"
                          >
                            Reset Filter
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
};
