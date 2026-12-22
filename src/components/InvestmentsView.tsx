import React, { useState, useEffect } from 'react';
import { Investment, InvestmentCategory, Account, Transaction, formatRupiah, generateId } from '../types';
import { formatRpInput, parseRpInput, jakartaTodayStr } from '../utils/format';
import { safeParseJson } from '../utils/safeFetch';
import { TickerBadge } from './FinanceIcon';
import { UserFeedbackHost, userConfirm } from './UserFeedback';
import {
  CATEGORY_RULES,
  SHARES_PER_LOT,
  beiTickSize,
  isValidBeiPrice,
  roundToBeiTick,
  validateInvestmentInput,
} from '../utils/investmentRules';
import {
  TrendingUp,
  Plus,
  ArrowDownCircle,
  ArrowUpCircle,
  Trash2,
  Loader2,
  RefreshCw,
  Pencil,
  X,
} from 'lucide-react';

interface InvestmentsViewProps {
  investments: Investment[];
  setInvestments: React.Dispatch<React.SetStateAction<Investment[]>>;
  accounts: Account[];
  setAccounts: React.Dispatch<React.SetStateAction<Account[]>>;
  marketPrices: Record<string, { price: number; loading: boolean }>;
  setMarketPrices: React.Dispatch<React.SetStateAction<Record<string, { price: number; loading: boolean }>>>;
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
  showToast: (msg: string) => void;
}

const getUnitLabel = (cat: InvestmentCategory) => {
  if (cat === 'saham') return 'lot';
  if (cat === 'logam_mulia') return 'gram';
  return 'unit';
};

const getMultiplier = (cat: InvestmentCategory) => (cat === 'saham' ? 100 : 1);

export const InvestmentsView: React.FC<InvestmentsViewProps> = ({
  investments,
  setInvestments,
  accounts,
  setAccounts,
  marketPrices,
  setMarketPrices,
  onAddTransaction,
  showToast,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [category, setCategory] = useState<InvestmentCategory>('saham');
  const [name, setName] = useState('');
  const [ticker, setTicker] = useState('');
  const [quantity, setQuantity] = useState('');
  const [averageBuyPrice, setAverageBuyPrice] = useState('');

  const [isTxOpen, setIsTxOpen] = useState(false);
  const [txType, setTxType] = useState<'buy' | 'sell'>('buy');
  const [txTargetId, setTxTargetId] = useState<string | null>(null);
  const [txQuantity, setTxQuantity] = useState('');
  const [txPrice, setTxPrice] = useState('');
  const [txAccountId, setTxAccountId] = useState('');

  const [tickerQuery, setTickerQuery] = useState('');
  const [tickerResults, setTickerResults] = useState<any[]>([]);
  const [isSearchingTicker, setIsSearchingTicker] = useState(false);
  const [showTickerDropdown, setShowTickerDropdown] = useState(false);
  const [activeTickerIndex, setActiveTickerIndex] = useState(-1);
  const [tickerSearchNote, setTickerSearchNote] = useState('');
  const [isTickerLocked, setIsTickerLocked] = useState(false);

  const [addAccountId, setAddAccountId] = useState('');
  const [editingInv, setEditingInv] = useState<Investment | null>(null);
  const [editName, setEditName] = useState('');
  const [editTicker, setEditTicker] = useState('');
  const [editQuantity, setEditQuantity] = useState('');
  const [editAvgPrice, setEditAvgPrice] = useState('');

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newCat = e.target.value as InvestmentCategory;
    setCategory(newCat);
    if (newCat === 'logam_mulia') {
      setTicker('ANTAM');
      setName('Emas Antam');
      setTickerQuery('ANTAM');
      setIsTickerLocked(true);
      fetchMarketPrice('ANTAM');
    } else {
      setIsTickerLocked(false);
      setTicker('');
      setName('');
      setTickerQuery('');
    }
  };

  const assetAccounts = accounts.filter((a) => a.category === 'asset');

  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (
        tickerQuery.trim().length >= 2 &&
        (category === 'saham' || category === 'obligasi' || category === 'logam_mulia')
      ) {
        setIsSearchingTicker(true);
        try {
          let q = tickerQuery.trim();
          if (category === 'saham' && !q.includes('.') && q.length === 4) {
            q = q + '.JK';
          }

          const res = await fetch(`/api/search-ticker?q=${encodeURIComponent(q)}`);
          const data = await safeParseJson(res);
          if (!data?.success) {
            setTickerResults([]);
            setTickerSearchNote(data?.error || 'Pencarian ticker gagal. Kamu tetap bisa memakai kode yang diketik manual di bawah.');
            setShowTickerDropdown(true);
          } else if (data?.success) {
            setTickerSearchNote(data.note || '');
            let results = data.results || [];
            if (category === 'saham') {
              results = results.filter((r: any) => r.exchange === 'JKT' || r.symbol.endsWith('.JK'));
            }
            setTickerResults(results);
            setShowTickerDropdown(true);
          }
        } catch (err) {
          console.error(err);
          setTickerResults([]);
          setTickerSearchNote('Pencarian ticker tidak merespons. Kamu tetap bisa memakai kode yang diketik manual di bawah.');
          setShowTickerDropdown(true);
        } finally {
          setIsSearchingTicker(false);
        }
      } else {
        setTickerResults([]);
        setShowTickerDropdown(false);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [tickerQuery, category]);

  useEffect(() => { setActiveTickerIndex(tickerResults.length ? 0 : -1); }, [tickerResults]);
  useEffect(() => {
    if (activeTickerIndex >= 0) document.getElementById(`ticker-option-${activeTickerIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeTickerIndex]);

  const handleSelectTicker = async (selected: any) => {
    setTicker(selected.symbol);
    setName(selected.shortname || selected.symbol);
    setTickerQuery(selected.symbol);
    setShowTickerDropdown(false);
    setActiveTickerIndex(-1);
    setIsTickerLocked(true);

    try {
      const res = await fetch(`/api/market-price?ticker=${encodeURIComponent(selected.symbol)}`);
      const data = await safeParseJson(res);
      if (data?.success && data.price) {
        setAverageBuyPrice(data.price.toString());
        showToast(`Harga terkini ${selected.symbol} berhasil diambil`);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchMarketPrice = async (t: string) => {
    if (!t) return;
    setMarketPrices((prev) => ({ ...prev, [t]: { ...prev[t], loading: true } }));
    try {
      const res = await fetch(`/api/market-price?ticker=${encodeURIComponent(t)}`);
      const data = await safeParseJson(res);
      if (data?.success && data.price) {
        setMarketPrices((prev) => ({ ...prev, [t]: { price: data.price, loading: false } }));
      } else {
        setMarketPrices((prev) => ({ ...prev, [t]: { price: prev[t]?.price || 0, loading: false } }));
      }
    } catch (err) {
      console.error(err);
      setMarketPrices((prev) => ({ ...prev, [t]: { price: prev[t]?.price || 0, loading: false } }));
    }
  };

  const refreshAllPrices = () => {
    investments.forEach((inv) => {
      if (inv.ticker) fetchMarketPrice(inv.ticker);
    });
  };

  useEffect(() => {
    refreshAllPrices();
  }, []);

  const handleAddInvestment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const mult = getMultiplier(category);
    const qty = parseFloat(quantity) || 0;
    const px = parseRpInput(averageBuyPrice) || 0;
    const ruleError = validateInvestmentInput(category, qty, px, 'buy');
    if (ruleError) {
      showToast(ruleError);
      return;
    }
    const totalValue = Math.round(qty * px * mult);

    if (totalValue > 0 && !addAccountId) {
      showToast('Pilih rekening sumber dana untuk pembelian awal ini');
      return;
    }

    if (totalValue > 0) {
      const account = accounts.find((a) => a.id === addAccountId);
      if (!account) {
        showToast('Rekening sumber dana tidak ditemukan, pilih rekening yang masih ada');
        return;
      }
      if (totalValue > account.balance) {
        showToast('Saldo rekening tidak mencukupi');
        return;
      }
    }

    const finalTicker = ticker.trim().toUpperCase();

    if (category === 'saham' && finalTicker) {
      if (!finalTicker.endsWith('.JK')) {
        showToast('Hanya saham BEI yang diperbolehkan. Ticker harus memiliki akhiran .JK (Pilih dari hasil pencarian).');
        return;
      }
    }

    const newInv: Investment = {
      id: generateId('inv'),
      category,
      name: name.trim(),
      ticker: finalTicker || undefined,
      quantity: qty,
      averageBuyPrice: px,
    };

    if (totalValue > 0 && addAccountId) {
      // Balance is deducted once by onAddTransaction; do not deduct here too.
      onAddTransaction({
        date: jakartaTodayStr(),
        amount: totalValue,
        type: 'expense',
        category: 'Investasi',
        subcategory: finalTicker || undefined,
        tags: ['investasi-v2'],
        accountId: addAccountId,
        payee: `Beli ${newInv.name}`,
        notes:
          category === 'saham'
            ? `Pembelian awal ${qty} lot (${qty * 100} lembar) ${newInv.name} @ ${formatRupiah(px)}/lembar`
            : `Pembelian awal ${qty} ${getUnitLabel(newInv.category)} ${newInv.name} @ ${formatRupiah(px)}`,
        status: 'cleared',
      });
    }

    setInvestments((prev) => [...prev, newInv]);
    showToast(`Investasi ${newInv.name} berhasil ditambahkan`);
    if (newInv.ticker) fetchMarketPrice(newInv.ticker);

    setIsAdding(false);
    setName('');
    setTicker('');
    setTickerQuery('');
    setQuantity('');
    setAverageBuyPrice('');
    setAddAccountId('');
    setIsTickerLocked(false);
  };

  const handleTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!txTargetId || !txAccountId) return;

    const qty = parseFloat(txQuantity) || 0;
    const px = parseRpInput(txPrice) || 0;
    if (qty <= 0) return;

    const account = accounts.find((a) => a.id === txAccountId);
    if (!account) return;

    const inv = investments.find((i) => i.id === txTargetId);
    if (!inv) return;

    const ruleError = validateInvestmentInput(inv.category, qty, px, txType);
    if (ruleError) {
      showToast(ruleError);
      return;
    }

    const mult = getMultiplier(inv.category);
    const totalTransactionValue = Math.round(qty * px * mult);

    if (txType === 'buy') {
      if (totalTransactionValue > account.balance) {
        showToast('Saldo rekening tidak mencukupi untuk pembelian ini');
        return;
      }
      // onAddTransaction deducts the wallet once.
    } else {
      if (qty > inv.quantity) {
        showToast(
          `Kuantitas penjualan (${qty} ${getUnitLabel(inv.category)}) melebihi jumlah terkumpul (Maksimal: ${inv.quantity} ${getUnitLabel(inv.category)})`
        );
        return;
      }
      // onAddTransaction credits the wallet once.
    }

    onAddTransaction({
      date: jakartaTodayStr(),
      amount: totalTransactionValue,
      type: txType === 'buy' ? 'expense' : 'income',
      category: 'Investasi',
      subcategory: inv.ticker || undefined,
      tags: ['investasi-v2'],
      accountId: txAccountId,
      payee: txType === 'buy' ? `Beli ${inv.name}` : `Jual ${inv.name}`,
      notes: `${txType === 'buy' ? 'Pembelian' : 'Penjualan'} ${qty} ${getUnitLabel(inv.category)}${
        inv.category === 'saham' ? ` (${qty * 100} lembar)` : ''
      } ${inv.name} @ ${formatRupiah(px)}${inv.category === 'saham' ? '/lembar' : ''}`,
      status: 'cleared',
    });

    setInvestments((prev) =>
      prev.map((invItem) => {
        if (invItem.id !== txTargetId) return invItem;

        if (txType === 'buy') {
          const itemMult = getMultiplier(invItem.category);
          const totalValueOld = invItem.quantity * invItem.averageBuyPrice * itemMult;
          const totalValueNew = qty * px * itemMult;
          const newQty = invItem.quantity + qty;
          const newAvg = (totalValueOld + totalValueNew) / (newQty * itemMult);
          return { ...invItem, quantity: newQty, averageBuyPrice: newAvg };
        } else {
          const newQty = Math.max(0, invItem.quantity - qty);
          return { ...invItem, quantity: newQty };
        }
      })
    );

    if (txType === 'sell') {
      const remainingQty = Math.max(0, inv.quantity - qty);
      if (remainingQty <= 1e-9) {
        showToast(
          `Penjualan berhasil. Seluruh aset ${inv.name} telah terjual (Kuantitas & Valuasi Rp 0). Kamu dapat menghapus aset ini jika diinginkan.`
        );
      } else {
        showToast(`Penjualan berhasil. Sisa kuantitas ${inv.name}: ${remainingQty} ${getUnitLabel(inv.category)}`);
      }
    } else {
      showToast('Setoran pembelian berhasil');
    }

    setIsTxOpen(false);
    setTxTargetId(null);
    setTxQuantity('');
    setTxPrice('');
    setTxAccountId('');
  };

  const openEditInvestment = (inv: Investment) => {
    setEditingInv(inv);
    setEditName(inv.name);
    setEditTicker(inv.ticker || '');
    setEditQuantity(String(inv.quantity));
    setEditAvgPrice(formatRpInput(inv.averageBuyPrice));
  };

  // Koreksi catatan saja: tidak memindahkan uang dari/ke rekening.
  // Beli/jual sungguhan tetap lewat tombol Beli/Setor dan Jual/Tarik.
  const handleSaveEditInvestment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInv) return;
    const qty = parseFloat(editQuantity) || 0;
    const px = parseRpInput(editAvgPrice) || 0;
    if (!editName.trim()) { showToast('Nama investasi wajib diisi'); return; }
    if (qty > 0) {
      const ruleError = validateInvestmentInput(editingInv.category, qty, px, 'buy');
      if (ruleError) { showToast(ruleError); return; }
    } else if (qty < 0 || px < 0) {
      showToast('Jumlah dan harga tidak boleh negatif');
      return;
    }
    const finalTicker = editTicker.trim().toUpperCase();
    if (editingInv.category === 'saham' && finalTicker && !finalTicker.endsWith('.JK')) {
      showToast('Hanya saham BEI yang diperbolehkan. Ticker harus memiliki akhiran .JK');
      return;
    }
    setInvestments((prev) => prev.map((inv) => (inv.id === editingInv.id ? {
      ...inv,
      name: editName.trim(),
      ticker: finalTicker || undefined,
      quantity: qty,
      averageBuyPrice: px,
    } : inv)));
    if (finalTicker) fetchMarketPrice(finalTicker);
    showToast(`Catatan investasi ${editName.trim()} berhasil diubah`);
    setEditingInv(null);
  };

  const handleDelete = async (id: string) => {
    const target = investments.find((inv) => inv.id === id);
    if (!target) return;

    const currentPrice =
      target.ticker && marketPrices[target.ticker]?.price ? marketPrices[target.ticker].price : target.averageBuyPrice;
    const mult = getMultiplier(target.category);
    const marketValuation = target.quantity * currentPrice * mult;

    if (target.quantity > 1e-9 || marketValuation > 1) {
      showToast(
        `Aset "${target.name}" tidak dapat dihapus karena masih memiliki valuasi (${formatRupiah(marketValuation)}). Silakan lakukan 'Jual / Tarik' seluruh unit hingga Rp 0 terlebih dahulu.`
      );
      return;
    }

    const deleteConfirmed = await userConfirm(
      `Apakah kamu yakin ingin menghapus "${target.name}" (Valuasi Rp 0)? Aset ini akan hilang dari portofolio.`,
      { title: 'Hapus Aset Investasi', confirmLabel: 'Ya, hapus', danger: true },
    );
    if (deleteConfirmed) {
      setInvestments((prev) => prev.filter((inv) => inv.id !== id));
      showToast(`Aset investasi "${target.name}" berhasil dihapus dari portofolio.`);
    }
  };

  const openTx = (id: string, type: 'buy' | 'sell') => {
    const target = investments.find((i) => i.id === id);
    if (type === 'sell' && target && target.quantity <= 0) {
      showToast(`Kuantitas aset "${target.name}" sudah 0. Kamu dapat langsung menghapus aset ini.`);
      return;
    }
    setTxTargetId(id);
    setTxType(type);
    setTxQuantity('');
    setTxPrice('');
    setIsTxOpen(true);
  };

  const totalInvestmentValue = investments.reduce((sum, inv) => {
    const currentPrice =
      inv.ticker && marketPrices[inv.ticker]?.price ? marketPrices[inv.ticker].price : inv.averageBuyPrice;
    const mult = getMultiplier(inv.category);
    return sum + inv.quantity * currentPrice * mult;
  }, 0);

  const totalCostBasis = investments.reduce((sum, inv) => {
    const mult = getMultiplier(inv.category);
    return sum + inv.quantity * inv.averageBuyPrice * mult;
  }, 0);
  const totalReturn = totalInvestmentValue - totalCostBasis;
  const returnPercentage = totalCostBasis > 0 ? (totalReturn / totalCostBasis) * 100 : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fadeIn">
      <UserFeedbackHost />
      {/* Header Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="text-[#2563EB] w-5 h-5" />
            <span>Portofolio Investasi</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pantau saham BEI, reksadana, SBN, dan emas. Pembelian & penjualan otomatis tercatat ke riwayat transaksi.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={refreshAllPrices}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Harga</span>
          </button>
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Aset</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <p className="text-xs text-slate-500 font-semibold mb-1">Total Nilai Pasar</p>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums truncate">
            {formatRupiah(totalInvestmentValue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <p className="text-xs text-slate-500 font-semibold mb-1">Total Modal Disetor</p>
          <p className="text-2xl font-extrabold text-slate-700 font-mono tabular-nums truncate">
            {formatRupiah(totalCostBasis)}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <p className="text-xs text-slate-500 font-semibold mb-1">Total Return</p>
          <div
            className={`flex flex-wrap items-baseline gap-x-2 text-2xl font-extrabold font-mono tabular-nums ${
              totalReturn >= 0 ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            <span>
              {totalReturn >= 0 ? '+' : ''}
              {formatRupiah(totalReturn)}
            </span>
            <span className="text-sm shrink-0">({returnPercentage.toFixed(2)}%)</span>
          </div>
        </div>
      </div>

      {/* Add Asset Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#2563EB]" />
                <span>Tambah Aset Baru</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                aria-label="Tutup tambah aset"
                className="w-11 h-11 min-w-11 min-h-11 rounded-xl bg-slate-100 text-slate-600 hover:text-slate-700 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddInvestment} className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
              <div>
                <label htmlFor="investmentsview-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">Kategori Investasi</label>
                <select id="investmentsview-field-1"
                  value={category}
                  onChange={handleCategoryChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  <option value="saham">Saham BEI</option>
                  <option value="reksadana">Reksa Dana</option>
                  <option value="obligasi">Obligasi/SBN</option>
                  <option value="logam_mulia">Logam Mulia (Emas/Perak)</option>
                </select>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs leading-relaxed text-amber-900">
                {CATEGORY_RULES[category].education}
              </div>

              {category === 'logam_mulia' ? (
                <div>
                  <label htmlFor="investmentsview-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Ticker / Jenis Logam Mulia</label>
                  <select id="investmentsview-field-2"
                    value={ticker}
                    onChange={(e) => {
                      const newTicker = e.target.value;
                      setTicker(newTicker);
                      setName(newTicker === 'ANTAM' ? 'Emas Antam' : 'Perak Logam Mulia');
                      setTickerQuery(newTicker);
                      fetchMarketPrice(newTicker);
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                  >
                    <option value="ANTAM">ANTAM (Emas Antam)</option>
                    <option value="PERAK">PERAK (Perak Logam Mulia)</option>
                  </select>
                </div>
              ) : isTickerLocked ? (
                <div className="relative">
                  <p className="text-xs font-semibold text-slate-600 block mb-1.5">Ticker Simbol Terpilih</p>
                  <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <TickerBadge ticker={ticker} name={name} size="sm" />
                      <span className="font-bold text-[#2563EB] font-mono text-base">{ticker}</span>
                      <span className="text-[10px] bg-white text-[#2563EB] font-semibold px-2 py-0.5 rounded border border-blue-200">
                        {category === 'saham' ? 'Saham BEI' : 'Terhubung'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsTickerLocked(false);
                        setTicker('');
                        setTickerQuery('');
                        setName('');
                      }}
                      className="min-h-11 text-xs text-slate-600 hover:text-rose-600 flex items-center gap-1 px-3 py-2 rounded-lg hover:bg-white"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Ganti</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <label htmlFor="investmentsview-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">
                    Ticker Simbol {category === 'saham' ? '(Otomatis Cari Saham BEI)' : '(Otomatis Cek Harga)'}
                  </label>
                  <div className="relative">
                    <input id="investmentsview-field-3"
                      type="text"
                      value={tickerQuery || ticker}
                      onChange={(e) => {
                        setTickerQuery(e.target.value);
                        setTicker(e.target.value);
                      }}
                      role="combobox"
                      aria-expanded={showTickerDropdown}
                      aria-controls="ticker-listbox"
                      aria-autocomplete="list"
                      aria-activedescendant={showTickerDropdown && activeTickerIndex >= 0 ? `ticker-option-${activeTickerIndex}` : undefined}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') { setShowTickerDropdown(false); setActiveTickerIndex(-1); return; }
                        if (e.key === 'Tab') { setShowTickerDropdown(false); return; }
                        if (!showTickerDropdown || tickerResults.length === 0) return;
                        if (e.key === 'ArrowDown') { e.preventDefault(); setActiveTickerIndex((i) => (i + 1) % tickerResults.length); }
                        else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveTickerIndex((i) => (i <= 0 ? tickerResults.length - 1 : i - 1)); }
                        else if (e.key === 'Home') { e.preventDefault(); setActiveTickerIndex(0); }
                        else if (e.key === 'End') { e.preventDefault(); setActiveTickerIndex(tickerResults.length - 1); }
                        else if (e.key === 'Enter' && activeTickerIndex >= 0) { e.preventDefault(); handleSelectTicker(tickerResults[activeTickerIndex]); }
                      }}
                      onFocus={() => {
                        if (tickerResults.length > 0) setShowTickerDropdown(true);
                      }}
                      onBlur={() => setTimeout(() => setShowTickerDropdown(false), 500)}
                      placeholder={category === 'saham' ? 'Ketik kode saham (BBCA, BBRI, BMRI...)' : 'misal: Kode Produk...'}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] uppercase font-mono"
                    />
                    {isSearchingTicker && (
                      <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-3.5" />
                    )}
                  </div>

                  {showTickerDropdown && tickerResults.length === 0 && !isSearchingTicker && tickerQuery.trim().length >= 2 && (
                    <div role="listbox" className="absolute left-0 right-0 z-50 mt-1 max-h-[50dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                      <p className="text-xs text-slate-600">{tickerSearchNote || 'Tidak ada saran ticker untuk pencarian ini.'}</p>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectTicker({ symbol: tickerQuery.trim().toUpperCase().endsWith('.JK') || category !== 'saham' ? tickerQuery.trim().toUpperCase() : `${tickerQuery.trim().toUpperCase()}.JK`, shortname: tickerQuery.trim().toUpperCase() })}
                        className="mt-2 min-h-[44px] w-full rounded-lg bg-slate-50 px-3 py-2 text-left text-sm font-semibold text-[#2563EB] hover:bg-slate-100"
                      >
                        Pakai kode manual: {tickerQuery.trim().toUpperCase()}
                      </button>
                    </div>
                  )}
                  {showTickerDropdown && tickerResults.length > 0 && (
                    <div id="ticker-listbox" role="listbox" aria-label="Saran ticker" className="absolute left-0 right-0 z-50 mt-1 max-h-[50dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                      {tickerResults.map((res, i) => (
                        <button
                          key={i}
                          id={`ticker-option-${i}`}
                          type="button"
                          tabIndex={-1}
                          role="option"
                          aria-selected={i === activeTickerIndex}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveTickerIndex(i)}
                          onClick={() => handleSelectTicker(res)}
                          className={`min-h-[44px] w-full border-b border-slate-100 px-4 py-3 text-left transition-colors last:border-0 hover:bg-slate-50 focus:bg-slate-50 ${i === activeTickerIndex ? 'bg-blue-50' : ''}`}
                        >
                          <div className="flex justify-between items-center gap-3">
                            <span className="flex items-center gap-2.5 min-w-0">
                              <TickerBadge ticker={res.symbol} name={res.shortname} size="sm" />
                              <span className="font-bold text-[#2563EB] font-mono text-sm">{res.symbol}</span>
                            </span>
                            <span className="shrink-0 rounded bg-slate-100 px-2 py-1 text-xs text-slate-600">
                              {res.exchange}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 truncate mt-0.5">{res.shortname}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="investmentsview-field-4" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Nama Aset {category === 'saham' ? '(Otomatis setelah pilih Ticker)' : ''}
                </label>
                <input id="investmentsview-field-4"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={category === 'saham' ? 'Terisi otomatis dari ticker' : 'misal: Sucorinvest, ORI...'}
                  className={`w-full ${
                    isTickerLocked || category === 'saham' || category === 'logam_mulia'
                      ? 'bg-slate-100 cursor-not-allowed text-slate-600'
                      : 'bg-slate-50 text-slate-900 focus:bg-white'
                  } border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[#2563EB]`}
                  readOnly={category === 'saham' || category === 'logam_mulia'}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="investmentsview-field-5" className="text-xs font-semibold text-slate-600 block mb-1.5">
                    Kuantitas ({getUnitLabel(category)})
                  </label>
                  <input id="investmentsview-field-5"
                    type="number"
                    step={CATEGORY_RULES[category].quantityStep}
                    min={CATEGORY_RULES[category].quantityMin}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    placeholder={category === 'saham' ? 'Minimal 1 lot' : '0'}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    required
                  />
                  {category === 'saham' && (
                    <div className="mt-2">
                      <label htmlFor="investmentsview-field-6" className="text-[11px] font-semibold text-slate-500 block mb-1">
                        Atau isi lembar (kelipatan 100)
                      </label>
                      <input id="investmentsview-field-6"
                        type="number"
                        step={SHARES_PER_LOT}
                        min={SHARES_PER_LOT}
                        value={quantity ? String(Math.round((parseFloat(quantity) || 0) * SHARES_PER_LOT)) : ''}
                        onChange={(e) => {
                          const shares = parseFloat(e.target.value) || 0;
                          setQuantity(shares ? String(shares / SHARES_PER_LOT) : '');
                        }}
                        placeholder="100 lembar = 1 lot"
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        {(parseFloat(quantity) || 0).toLocaleString('id-ID')} lot ={' '}
                        {Math.round((parseFloat(quantity) || 0) * SHARES_PER_LOT).toLocaleString('id-ID')} lembar
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="investmentsview-field-7" className="text-xs font-semibold text-slate-600 block mb-1.5">
                    Harga Beli / {category === 'saham' ? 'Lembar' : getUnitLabel(category)} (Rp)
                  </label>
                  <input id="investmentsview-field-7"
                    type="text"
                    inputMode="numeric"
                    value={averageBuyPrice}
                    onChange={(e) => setAverageBuyPrice(formatRpInput(e.target.value))}
                    placeholder="0"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                    required
                  />
                  {category === 'saham' && parseRpInput(averageBuyPrice) > 0 && (
                    <div className="mt-1.5 text-[11px] leading-relaxed">
                      {isValidBeiPrice(parseRpInput(averageBuyPrice)) ? (
                        <span className="text-emerald-600 font-semibold">
                          Harga sah, kelipatan fraksi Rp{beiTickSize(parseRpInput(averageBuyPrice))}.
                        </span>
                      ) : (
                        <span className="text-rose-600">
                          Harga harus kelipatan Rp{beiTickSize(parseRpInput(averageBuyPrice))}.{' '}
                          <button
                            type="button"
                            onClick={() => setAverageBuyPrice(formatRpInput(String(roundToBeiTick(parseRpInput(averageBuyPrice)))))}
                            className="font-bold underline"
                          >
                            Bulatkan ke Rp{roundToBeiTick(parseRpInput(averageBuyPrice)).toLocaleString('id-ID')}
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {quantity && averageBuyPrice && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex justify-between items-center text-xs">
                  <span className="text-slate-600">Estimasi Total Pembelian:</span>
                  <span className="font-bold text-[#2563EB] font-mono tabular-nums">
                    {formatRupiah(
                      (parseFloat(quantity) || 0) * (parseRpInput(averageBuyPrice) || 0) * (category === 'saham' ? 100 : 1)
                    )}
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="investmentsview-field-8" className="text-xs font-semibold text-slate-600 block mb-1.5">Rekening Sumber Dana</label>
                <select id="investmentsview-field-8"
                  value={addAccountId}
                  onChange={(e) => setAddAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required={parseFloat(quantity) > 0 && parseRpInput(averageBuyPrice) > 0}
                >
                  <option value="" disabled>
                    Pilih Rekening...
                  </option>
                  {assetAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (Saldo: {formatRupiah(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors shadow-sm"
                >
                  Simpan Aset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Portfolio Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {investments.map((inv) => {
          const currentPrice =
            inv.ticker && marketPrices[inv.ticker]?.price ? marketPrices[inv.ticker].price : inv.averageBuyPrice;
          const isLoading = inv.ticker ? marketPrices[inv.ticker]?.loading : false;

          const mult = getMultiplier(inv.category);
          const marketValue = inv.quantity * currentPrice * mult;
          const costBasis = inv.quantity * inv.averageBuyPrice * mult;
          const unrealizedReturn = marketValue - costBasis;
          const returnPct = costBasis > 0 ? (unrealizedReturn / costBasis) * 100 : 0;
          const isProfit = unrealizedReturn >= 0;
          const unitLabel = getUnitLabel(inv.category);
          const isSoldOut = inv.quantity <= 0;

          return (
            <div
              key={inv.id}
              className={`bg-white border rounded-3xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all relative ${
                isSoldOut ? 'border-slate-200/70 opacity-85' : 'border-slate-200/80 hover:border-blue-300'
              }`}
            >
              <button
                type="button"
                onClick={() => handleDelete(inv.id)}
                title={isSoldOut ? 'Hapus aset dari daftar' : 'Jual habis terlebih dahulu untuk menghapus aset'}
                className={`absolute top-4 right-4 p-2 rounded-xl transition-all flex items-center gap-1 text-xs font-semibold ${
                  isSoldOut
                    ? 'text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200'
                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                {isSoldOut && <span className="hidden sm:inline">Hapus</span>}
              </button>

              <div className="flex justify-between items-start mb-4 pr-14">
                <div className="flex items-start gap-3">
                  <TickerBadge ticker={inv.ticker} name={inv.name} />
                  <div>
                  <h3 className="font-bold text-slate-900 text-base">{inv.name}</h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 capitalize font-medium">
                      {inv.category.replace('_', ' ')}
                    </span>
                    {inv.ticker && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] font-mono font-bold">
                        {inv.ticker}
                      </span>
                    )}
                    {isSoldOut && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[11px] font-medium">
                        Terjual Habis
                      </span>
                    )}
                  </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-5">
                <div>
                  <p className="text-xs text-slate-500 mb-0.5">Nilai Pasar</p>
                  <p className={`font-mono font-bold tabular-nums ${isSoldOut ? 'text-slate-400' : 'text-slate-900'}`}>
                    {formatRupiah(marketValue)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-0.5">Return</p>
                  <p
                    className={`font-mono font-bold tabular-nums ${
                      isSoldOut ? 'text-slate-400' : isProfit ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {isSoldOut
                      ? 'Rp 0 (0.00%)'
                      : `${isProfit ? '+' : ''}${formatRupiah(unrealizedReturn)} (${returnPct.toFixed(2)}%)`}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-0.5">Avg Buy Price</p>
                  <p className="font-mono text-sm text-slate-700 tabular-nums">
                    {formatRupiah(inv.averageBuyPrice)}
                    {inv.category === 'saham' ? ' / lbr' : ''}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-0.5 flex items-center gap-1">
                    Market Price {isLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                  </p>
                  <p className="font-mono text-sm text-slate-700 tabular-nums">
                    {formatRupiah(currentPrice)}
                    {inv.category === 'saham' ? ' / lbr' : ''}
                  </p>
                </div>
                <div className="col-span-2 bg-slate-50 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Kepemilikan</span>
                  <span className="font-mono text-xs font-bold text-slate-800 tabular-nums">
                    {inv.quantity.toLocaleString('id-ID')} {unitLabel}
                    {inv.category === 'saham' && (
                      <span className="text-slate-500 font-sans font-normal ml-1">
                        ({(inv.quantity * 100).toLocaleString('id-ID')} lbr)
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => openEditInvestment(inv)}
                  className="min-w-[44px] min-h-[44px] px-3 py-2.5 flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] rounded-xl transition-colors"
                  title="Ubah catatan investasi"
                  aria-label={`Ubah investasi ${inv.name}`}
                >
                  <Pencil className="w-4 h-4" /> Ubah
                </button>
                <button
                  type="button"
                  onClick={() => openTx(inv.id, 'buy')}
                  className="flex-1 py-2.5 flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors"
                >
                  <ArrowDownCircle className="w-3.5 h-3.5" /> Beli / Setor
                </button>
                {isSoldOut ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(inv.id)}
                    className="flex-1 py-2.5 flex items-center justify-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Hapus Aset
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openTx(inv.id, 'sell')}
                    className="flex-1 py-2.5 flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" /> Jual / Tarik
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Investment Modal (koreksi catatan) */}
      {editingInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form onSubmit={handleSaveEditInvestment} className="bg-white border border-slate-200 p-6 rounded-3xl space-y-4 shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">Ubah Catatan Investasi</h3>
              <button type="button" onClick={() => setEditingInv(null)} className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center" aria-label="Tutup">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Koreksi nama, jumlah, dan harga rata-rata saja. Saldo rekening tidak berubah; beli/jual sungguhan lewat tombol Beli/Setor atau Jual/Tarik.
            </p>
            <div>
              <label htmlFor="investmentsview-field-9" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Investasi</label>
              <input id="investmentsview-field-9" type="text" value={editName} onChange={(e) => setEditName(e.target.value)} required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
            </div>
            <div>
              <label htmlFor="investmentsview-field-10" className="text-xs font-semibold text-slate-600 block mb-1.5">Kode / Ticker (opsional)</label>
              <input id="investmentsview-field-10" type="text" value={editTicker} onChange={(e) => setEditTicker(e.target.value.toUpperCase())}
                placeholder={editingInv.category === 'saham' ? 'misal: BBCA.JK' : 'misal: ANTAM'}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="investmentsview-field-11" className="text-xs font-semibold text-slate-600 block mb-1.5">Jumlah ({getUnitLabel(editingInv.category)})</label>
                <input id="investmentsview-field-11" type="number" step="any" min="0" value={editQuantity} onChange={(e) => setEditQuantity(e.target.value)} required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
              </div>
              <div>
                <label htmlFor="investmentsview-field-12" className="text-xs font-semibold text-slate-600 block mb-1.5">Harga Rata-rata (Rp)</label>
                <input id="investmentsview-field-12" type="text" inputMode="numeric" value={editAvgPrice} onChange={(e) => setEditAvgPrice(formatRpInput(e.target.value))} required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
              </div>
            </div>
            <div className="sheet-actions flex gap-3 pt-2">
              <button type="button" onClick={() => setEditingInv(null)} className="flex-1 min-h-[48px] py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors">Batal</button>
              <button type="submit" className="flex-1 min-h-[48px] py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm">Simpan Perubahan</button>
            </div>
          </form>
        </div>
      )}

      {/* Buy / Sell Modal */}
      {isTxOpen &&
        (() => {
          const targetInv = investments.find((i) => i.id === txTargetId);
          const unitLabel = targetInv ? getUnitLabel(targetInv.category) : 'unit';
          const isStock = targetInv?.category === 'saham';
          const mult = isStock ? 100 : 1;
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
              <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex justify-between items-center">
                  <div>
                    <h3 className="font-bold text-slate-900">
                      {txType === 'buy' ? 'Beli / Setor Investasi' : 'Jual / Tarik Investasi'}
                    </h3>
                    {targetInv && <p className="text-xs text-[#2563EB] font-semibold">{targetInv.name}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsTxOpen(false)}
                    aria-label="Tutup transaksi investasi"
                    className="w-11 h-11 min-w-11 min-h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleTransaction} className="p-5 space-y-4">
                  {targetInv && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs leading-relaxed text-amber-900">
                      {CATEGORY_RULES[targetInv.category].education}
                    </div>
                  )}
                  <div>
                    <label htmlFor="investmentsview-field-13" className="text-xs font-semibold text-slate-600 block mb-1.5">
                      Pilih Rekening {txType === 'buy' ? 'Sumber Dana' : 'Tujuan Dana'}
                    </label>
                    <select id="investmentsview-field-13"
                      value={txAccountId}
                      onChange={(e) => setTxAccountId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                      required
                    >
                      <option value="" disabled>
                        Pilih Rekening Aset...
                      </option>
                      {assetAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} (Saldo: {formatRupiah(acc.balance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label htmlFor="investmentsview-field-14" className="text-xs font-semibold text-slate-600">
                        Kuantitas ({unitLabel})
                      </label>
                      {txType === 'sell' && targetInv && (
                        <span className="text-[11px] text-[#2563EB] font-semibold">
                          Maks: {targetInv.quantity.toLocaleString('id-ID')} {unitLabel}
                        </span>
                      )}
                    </div>
                    <input id="investmentsview-field-14"
                      type="number"
                      step={targetInv ? CATEGORY_RULES[targetInv.category].quantityStep : '0.0001'}
                      min={targetInv ? CATEGORY_RULES[targetInv.category].quantityMin : undefined}
                      max={txType === 'sell' && targetInv ? targetInv.quantity : undefined}
                      value={txQuantity}
                      onChange={(e) => setTxQuantity(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                      autoFocus
                      required
                    />
                    {isStock && (
                      <div className="mt-2">
                        <label htmlFor="investmentsview-field-15" className="text-[11px] font-semibold text-slate-500 block mb-1">
                          Atau isi lembar (kelipatan 100)
                        </label>
                        <input id="investmentsview-field-15"
                          type="number"
                          step={SHARES_PER_LOT}
                          min={SHARES_PER_LOT}
                          value={txQuantity ? String(Math.round((parseFloat(txQuantity) || 0) * SHARES_PER_LOT)) : ''}
                          onChange={(e) => {
                            const shares = parseFloat(e.target.value) || 0;
                            setTxQuantity(shares ? String(shares / SHARES_PER_LOT) : '');
                          }}
                          placeholder="100 lembar = 1 lot"
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          {(parseFloat(txQuantity) || 0).toLocaleString('id-ID')} lot ={' '}
                          {Math.round((parseFloat(txQuantity) || 0) * SHARES_PER_LOT).toLocaleString('id-ID')} lembar
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="investmentsview-field-16" className="text-xs font-semibold text-slate-600 block mb-1.5">
                      Harga per {isStock ? 'Lembar' : unitLabel} (Rp)
                    </label>
                    <input id="investmentsview-field-16"
                      type="text"
                      inputMode="numeric"
                      value={txPrice}
                      onChange={(e) => setTxPrice(formatRpInput(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                      required
                    />
                    {isStock && parseRpInput(txPrice) > 0 && (
                      <div className="mt-1.5 text-[11px] leading-relaxed">
                        {isValidBeiPrice(parseRpInput(txPrice)) ? (
                          <span className="text-emerald-600 font-semibold">
                            Harga sah, kelipatan fraksi Rp{beiTickSize(parseRpInput(txPrice))}.
                          </span>
                        ) : (
                          <span className="text-rose-600">
                            Harga harus kelipatan Rp{beiTickSize(parseRpInput(txPrice))}.{' '}
                            <button
                              type="button"
                              onClick={() => setTxPrice(formatRpInput(String(roundToBeiTick(parseRpInput(txPrice)))))}
                              className="font-bold underline"
                            >
                              Bulatkan ke Rp{roundToBeiTick(parseRpInput(txPrice)).toLocaleString('id-ID')}
                            </button>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {txQuantity && txPrice && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex justify-between items-center text-xs">
                      <span className="text-slate-600">Estimasi Total:</span>
                      <span className="font-bold text-[#2563EB] font-mono tabular-nums">
                        {formatRupiah((parseFloat(txQuantity) || 0) * (parseRpInput(txPrice) || 0) * mult)}
                      </span>
                    </div>
                  )}

                  <div className="sheet-actions flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsTxOpen(false)}
                      className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors shadow-sm"
                    >
                      Konfirmasi
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

      {investments.length === 0 && !isAdding && (
        <div className="text-center py-16 px-4 bg-white border-2 border-dashed border-slate-200 rounded-3xl">
          <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-4">
            <TrendingUp className="w-8 h-8 text-[#2563EB]" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 mb-2">Belum ada portofolio investasi</h3>
          <p className="text-slate-500 max-w-sm mx-auto mb-6 text-sm">
            Mulai bangun kekayaan kamu dengan menambahkan saham BEI, reksadana, emas, atau obligasi.
          </p>
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="inline-flex items-center gap-2 bg-[#2563EB] text-white font-bold px-5 py-2.5 rounded-xl hover:bg-[#1D4ED8] transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" /> Tambah Aset Pertama
          </button>
        </div>
      )}
    </div>
  );
};
