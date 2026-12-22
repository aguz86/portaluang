import { ExportDateRangeModal } from "./ExportDateRangeModal";
import { AccountIcon, CategoryIcon, TickerBadge } from './FinanceIcon';
import { formatDateToDDMMYYYY_HHMM } from '../utils/format';
import React, { useState } from 'react';
import { Account, Transaction, formatRupiah } from '../types';
import {
  Search,
  Plus,
  Trash2,
  ArrowUpDown,
  FileSpreadsheet,
  Printer,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRightLeft,
} from 'lucide-react';

const HighlightText = ({ text, highlight }: { text: string; highlight: string }) => {
  if (!highlight.trim()) return <>{text}</>;
  const regex = new RegExp(`(${highlight.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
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

  const categories = Array.from(new Set(transactions.map((t) => t.category))).sort();

  const filteredTransactions = transactions
    .filter((tx) => {
      const term = searchTerm.trim().toLowerCase();
      const matchesDate = printDateRange
        ? tx.date >= printDateRange.start && tx.date <= printDateRange.end
        : true;
      const matchesSearch =
        !term ||
        tx.payee.toLowerCase().includes(term) ||
        tx.category.toLowerCase().includes(term) ||
        (tx.notes && tx.notes.toLowerCase().includes(term));

      const matchesCat = selectedCategory === 'ALL' || tx.category === selectedCategory;
      const matchesAcc = selectedAccount === 'ALL' || tx.accountId === selectedAccount;
      const matchesType = selectedType === 'ALL' || tx.type === selectedType;

      return matchesDate && matchesSearch && matchesCat && matchesAcc && matchesType;
    })
    .sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      return sortAsc ? dateA - dateB : dateB - dateA;
    });

  const handlePrint = () => {
    setExportModalConfig({ isOpen: true, type: 'pdf' });
  };

  const executePrint = (startDate: string, endDate: string) => {
    setPrintDateRange({ start: startDate, end: endDate });
    setTimeout(() => {
      import('../utils/pdfGenerator').then(({ generatePDF }) => {
        generatePDF('transactions-view', `Laporan_Transaksi_${formatDateToDDMMYYYY_HHMM()}.pdf`);
        setTimeout(() => setPrintDateRange(null), 500);
      });
    }, 300);
  };

  const handleExportGoogleSheets = () => {
    setExportModalConfig({ isOpen: true, type: 'csv' });
  };

  const executeExportGoogleSheets = (startDate: string, endDate: string) => {
    const headers = ['Tanggal', 'Penerima/Merchant/Keterangan', 'Kategori', 'Rekening', 'Jumlah (IDR)', 'Jenis', 'Status', 'Catatan'];
    const rows = filteredTransactions
      .filter((t) => t.date >= startDate && t.date <= endDate)
      .map((t) => {
        const acc = accounts.find((a) => a.id === t.accountId)?.name || 'Dompet';
        return [
          t.date,
          `"${t.payee.replace(/"/g, '""')}"`,
          `"${t.category}"`,
          `"${acc}"`,
          t.amount,
          t.type,
          t.status,
          `"${(t.notes || '').replace(/"/g, '""')}"`,
        ].join(',');
      });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Portal Uang_Unduh File_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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
        transactions={transactions}
        exportType={exportModalConfig.type}
      />

      <div id="transactions-view" className="space-y-5 animate-fadeIn">
        {/* Filter & Export Header Card */}
        <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Riwayat Transaksi</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan {filteredTransactions.length} dari {transactions.length} entri transaksi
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
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
              <input
                type="text"
                aria-label="Cari transaksi"
                placeholder="Cari merchant, catatan, kategori..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && searchTerm) { e.stopPropagation(); setSearchTerm(''); } }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-9 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 transition-all"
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
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2563EB]"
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
              value={selectedAccount}
              onChange={(e) => setSelectedAccount(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2563EB]"
            >
              <option value="ALL">Semua Rekening / Dompet</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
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
                {filteredTransactions.map((tx) => {
                  const accName = accounts.find((a) => a.id === tx.accountId)?.name || 'Dompet';
                  const isIncome = tx.type === 'income';
                  const isTransfer = tx.type === 'transfer';

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          {tx.category === 'Investasi'
                            ? <TickerBadge ticker={tx.subcategory} name={tx.payee} size="sm" />
                            : <CategoryIcon category={tx.category} />}
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 text-sm">
                              <HighlightText text={tx.payee} highlight={searchTerm} />
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              <HighlightText text={tx.category} highlight={searchTerm} />
                              <span className="md:hidden"> · {accName}</span>
                              {tx.notes && (
                                <span className="text-slate-400">
                                  {' · '}
                                  <HighlightText text={tx.notes} highlight={searchTerm} />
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
                        {formatRupiah(Math.abs(tx.amount))}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          className="w-11 h-11 min-w-11 min-h-11 inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                          title={`Hapus transaksi ${tx.category}`}
                          aria-label={`Hapus transaksi ${tx.notes || tx.category || ""}`.trim()}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
                        {(searchTerm || selectedCategory !== 'ALL' || selectedAccount !== 'ALL' || selectedType !== 'ALL') && (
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
