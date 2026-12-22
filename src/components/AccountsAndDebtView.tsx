import React, { useState } from 'react';
import { Account, AccountCategory, AccountType, Transaction, formatRupiah } from '../types';
import { formatRpInput, parseRpInput, jakartaTodayStr } from '../utils/format';
import { AccountIcon, BankBadge, DebtIcon } from './FinanceIcon';
import {
  CreditCard,
  Plus,
  Trash2,
  Flame,
  Snowflake,
  Share2,
  Calculator,
  PartyPopper,
  Wallet,
  Pencil,
  X,
} from 'lucide-react';

interface AccountsAndDebtViewProps {
  accounts: Account[];
  transactions?: Transaction[];
  onAddAccount: (acc: Omit<Account, 'id' | 'updatedAt'>) => void;
  onUpdateAccountBalance: (id: string, newBalance: number) => void;
  onUpdateAccount: (id: string, patch: Partial<Account>) => void;
  onDeleteAccount: (id: string) => void;
  onAddTransaction?: (tx: Omit<Transaction, 'id'>) => void;
}

const CARD_GRADIENTS = [
  'from-[#2563EB] via-[#1D4ED8] to-[#1E3A8A]',
  'from-[#0F172A] via-[#1E293B] to-[#334155]',
  'from-[#059669] via-[#047857] to-[#065F46]',
];

export const AccountsAndDebtView: React.FC<AccountsAndDebtViewProps> = ({
  accounts,
  transactions = [],
  onAddAccount,
  onUpdateAccountBalance,
  onUpdateAccount,
  onDeleteAccount,
  onAddTransaction,
}) => {
  const [reconcileConfirmId, setReconcileConfirmId] = useState<string | null>(null);

  // Rekonsiliasi aman: pembelian investasi versi lama (tanpa tag investasi-v2)
  // memotong saldo dua kali. Deteksi per dompet, tawarkan koreksi sekali saja
  // dengan konfirmasi manual user dan transaksi audit. Data tidak diubah diam-diam.
  const reconciledSourceIds = new Set(
    transactions
      .filter((tx) => tx.tags?.includes('rekonsiliasi-investasi'))
      .flatMap((tx) => (tx.tags || []).filter((tag) => tag.startsWith('sumber:')).map((tag) => tag.slice(7)))
  );
  const legacyByAccount = accounts
    .filter((acc) => acc.category === 'asset')
    .map((acc) => {
      const legacy = transactions.filter(
        (tx) =>
          tx.accountId === acc.id &&
          tx.type === 'expense' &&
          tx.category === 'Investasi' &&
          /pembelian/i.test(`${tx.payee} ${tx.notes || ''}`) &&
          !tx.tags?.includes('investasi-v2') &&
          !reconciledSourceIds.has(tx.id)
      );
      return { acc, legacy, total: legacy.reduce((sum, tx) => sum + tx.amount, 0) };
    })
    .filter((row) => row.legacy.length > 0 && row.total > 0);

  const handleReconcile = (acc: Account, legacy: Transaction[], total: number) => {
    if (!onAddTransaction) return;
    onAddTransaction({
      date: jakartaTodayStr(),
      amount: total,
      type: 'income',
      category: 'Koreksi Saldo',
      subcategory: 'Rekonsiliasi Investasi',
      accountId: acc.id,
      payee: 'Koreksi saldo pembelian investasi',
      notes: `Koreksi sekali: ${legacy.length} pembelian investasi lama terpotong dua kali, saldo dikembalikan ${formatRupiah(total)}.`,
      status: 'cleared',
      tags: ['rekonsiliasi-investasi', ...legacy.map((tx) => `sumber:${tx.id}`)],
    });
    setReconcileConfirmId(null);
  };
  const [isAdding, setIsAdding] = useState(false);
  const [payoffStrategy, setPayoffStrategy] = useState<'avalanche' | 'snowball'>('avalanche');

  const payoffStrategies = ['avalanche', 'snowball'] as const;
  type PayoffStrategy = (typeof payoffStrategies)[number];
  const handlePayoffStrategyKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentStrategy: PayoffStrategy) => {
    const currentIndex = payoffStrategies.indexOf(currentStrategy);
    const last = payoffStrategies.length - 1;
    const targetIndex = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(last, currentIndex + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, currentIndex - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last : -1;
    if (targetIndex >= 0 && targetIndex !== currentIndex) {
      e.preventDefault();
      const targetStrategy = payoffStrategies[targetIndex];
      setPayoffStrategy(targetStrategy);
      document.querySelector<HTMLElement>(`[data-payoff-strategy="${targetStrategy}"]`)?.focus();
    }
  };
  const [extraPayment, setExtraPayment] = useState<number>(1000000);

  const [editingBalanceId, setEditingBalanceId] = useState<string | null>(null);
  const [editBalanceValue, setEditBalanceValue] = useState<string>('');
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<AccountType>('checking');
  const [editInstitution, setEditInstitution] = useState('');
  const [editApr, setEditApr] = useState('0');
  const [editMinPayment, setEditMinPayment] = useState('0');

  const editingAccount = accounts.find((a) => a.id === editingBalanceId) || null;

  const handleOpenEditBalance = (acc: Account) => {
    setEditingBalanceId(acc.id);
    setEditBalanceValue(formatRpInput(acc.balance));
    setEditName(acc.name);
    setEditType(acc.type);
    setEditInstitution(acc.institution || '');
    setEditApr(String(acc.apr || 0));
    setEditMinPayment(formatRpInput(acc.minPayment || 0));
  };

  const handleSaveBalance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBalanceId || !editingAccount) return;
    if (!editName.trim() || !editBalanceValue.trim()) return;
    onUpdateAccount(editingBalanceId, {
      name: editName.trim(),
      type: editType,
      balance: parseRpInput(editBalanceValue),
      institution: editInstitution.trim(),
      apr: editingAccount.category === 'liability' ? parseFloat(editApr) || 0 : editingAccount.apr,
      minPayment: editingAccount.category === 'liability' ? parseRpInput(editMinPayment) : editingAccount.minPayment,
    });
    setEditingBalanceId(null);
  };

  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccountCategory>('asset');
  const [type, setType] = useState<AccountType>('checking');
  const [balance, setBalance] = useState('5.000.000');
  const [apr, setApr] = useState('0');
  const [minPayment, setMinPayment] = useState('0');

  const assets = accounts.filter((a) => a.category === 'asset');
  const debts = accounts.filter((a) => a.category === 'liability');

  const totalAssets = assets.reduce((sum, a) => sum + a.balance, 0);
  const totalDebts = debts.reduce((sum, a) => sum + a.balance, 0);

  const handleCreateAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddAccount({
      name: name.trim(),
      category,
      type,
      balance: parseRpInput(balance) || 0,
      apr: Math.min(100, Math.max(0, parseFloat(apr) || 0)) || undefined,
      minPayment: parseRpInput(minPayment) || undefined,
    });

    setName('');
    setIsAdding(false);
  };

  // Debt Payoff Simulator Math
  const simulatePayoff = (strategy: 'avalanche' | 'snowball', initialDebts: typeof debts, extra: number) => {
    let currentDebts = initialDebts.map((d) => ({
      ...d,
      balance: Math.abs(d.balance),
      apr: d.apr || 0,
      minPayment: d.minPayment || Math.max(Math.abs(d.balance) * 0.06, 50000),
    }));

    const fixedTotalMonthlyPayment = currentDebts.reduce((sum, d) => sum + d.minPayment, 0) + extra;

    let totalInterestPaid = 0;
    let months = 0;
    const MAX_MONTHS = 360;

    while (currentDebts.length > 0 && months < MAX_MONTHS) {
      months++;

      currentDebts.sort((a, b) => {
        if (strategy === 'avalanche') return b.apr - a.apr;
        return a.balance - b.balance;
      });

      let availableCash = fixedTotalMonthlyPayment;

      for (let i = 0; i < currentDebts.length; i++) {
        const d = currentDebts[i];
        const monthlyInterest = d.balance * (d.apr / 100 / 12);
        d.balance += monthlyInterest;
        totalInterestPaid += monthlyInterest;

        const payment = Math.min(d.minPayment, d.balance);
        d.balance -= payment;
        availableCash -= payment;
      }

      for (let i = 0; i < currentDebts.length; i++) {
        if (availableCash <= 0) break;
        if (currentDebts[i].balance > 0) {
          const payment = Math.min(availableCash, currentDebts[i].balance);
          currentDebts[i].balance -= payment;
          availableCash -= payment;
        }
      }

      currentDebts = currentDebts.filter((d) => d.balance > 0.01);
    }

    return { months, totalInterest: totalInterestPaid };
  };

  const totalMinPayment = debts.reduce(
    (sum, d) => sum + (d.minPayment || Math.max(Math.abs(d.balance) * 0.06, 50000)),
    0
  );
  const totalMonthlyDebtPool = totalMinPayment + extraPayment;

  const currentSim = simulatePayoff(payoffStrategy, debts, extraPayment);
  const baselineSim = simulatePayoff(payoffStrategy, debts, 0);

  const sortedDebts = [...debts].sort((a, b) => {
    if (payoffStrategy === 'avalanche') return (b.apr || 0) - (a.apr || 0);
    return a.balance - b.balance;
  });

  const monthsToPayoff = currentSim.months;
  const estimatedPayoffDate = new Date();
  estimatedPayoffDate.setMonth(estimatedPayoffDate.getMonth() + monthsToPayoff);

  const monthsSaved = Math.max(0, baselineSim.months - currentSim.months);
  const interestSaved = Math.max(0, baselineSim.totalInterest - currentSim.totalInterest);

  const handleSharePlan = () => {
    const text = `Rencana Bebas Utang Saya!\nDengan strategi ${payoffStrategy === 'avalanche' ? 'Bunga Tertinggi Dulu' : 'Saldo Terkecil Dulu'} dan tambahan dana Rp ${extraPayment.toLocaleString('id-ID')}/bln, saya akan lunas dalam ${monthsToPayoff} bulan (hemat ${monthsSaved} bulan)! Dibuat via Portal Uang.`;
    if (navigator.share) {
      navigator.share({ title: 'Rencana Bebas Utang', text }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <CreditCard className="w-5 h-5 text-[#2563EB]" />
            <h2 className="text-xl font-bold text-slate-900">Dompet, Rekening & Simulator Utang</h2>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl">
            Kelola seluruh rekening simpanan dan simulasikan percepatan pelunasan cicilan dengan metode Lunasi Terkecil Dulu atau Lunasi Bunga Terbesar Dulu.
          </p>
        </div>

        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setCategory('asset');
              setType('checking');
              setIsAdding(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Tambah Rekening</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCategory('liability');
              setType('credit_card');
              setIsAdding(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Tambah Utang</span>
          </button>
        </div>
      </div>

      {legacyByAccount.length > 0 && onAddTransaction && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 space-y-3" role="status">
          <h3 className="text-sm font-bold text-amber-950">Cek saldo dompet: pembelian investasi lama mungkin terpotong dua kali</h3>
          <p className="text-sm leading-relaxed text-amber-900">
            Versi lama aplikasi memotong saldo dua kali untuk pembelian investasi. Di bawah ini daftar yang terdeteksi.
            Saldo tidak kami ubah diam-diam: periksa dulu, lalu perbaiki sekali bila memang saldomu kurang sebesar angka itu.
            Koreksi tercatat sebagai transaksi audit &quot;Koreksi saldo pembelian investasi&quot; dan tidak bisa diulang untuk pembelian yang sama.
          </p>
          {legacyByAccount.map(({ acc, legacy, total }) => (
            <div key={acc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/80 px-4 py-3">
              <div className="text-sm text-amber-950">
                <span className="font-bold">{acc.name}</span>: {legacy.length} pembelian lama total {formatRupiah(total)},
                saldo sekarang {formatRupiah(acc.balance)}, setelah koreksi {formatRupiah(acc.balance + total)}.
              </div>
              {reconcileConfirmId === acc.id ? (
                <span className="flex gap-2">
                  <button type="button" onClick={() => handleReconcile(acc, legacy, total)} className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white">
                    Ya, perbaiki sekali
                  </button>
                  <button type="button" onClick={() => setReconcileConfirmId(null)} className="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700">
                    Batal
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setReconcileConfirmId(acc.id)} className="min-h-11 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white">
                  Perbaiki saldo
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Visual Virtual Bank Cards Strip */}
      {assets.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {assets.slice(0, 3).map((acc, idx) => (
            <div
              key={acc.id}
              role="button"
              tabIndex={0}
              aria-label={`Ubah saldo ${acc.name}`}
              onClick={() => handleOpenEditBalance(acc)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpenEditBalance(acc); } }}
              className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${CARD_GRADIENTS[idx % CARD_GRADIENTS.length]} p-5 text-white shadow-md cursor-pointer hover:scale-[1.01] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2`}
            >
              <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-white/10 blur-xl" />
              <div className="flex items-center justify-between mb-6 relative z-10">
                <span className="text-xs font-semibold text-white/80 uppercase tracking-wider">
                  {acc.type.replace('_', ' ')}
                </span>
                <BankBadge name={acc.name} className="h-7 w-auto" />
              </div>
              <div className="relative z-10">
                <p className="text-xs text-white/75 font-medium truncate">{acc.name}</p>
                <p className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                  {formatRupiah(acc.balance)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Account Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form
            onSubmit={handleCreateAccount}
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">
                {category === 'asset' ? 'Tambah Rekening Baru' : 'Tambah Utang / Pinjaman Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center" aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="accountsanddebtview-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  {category === 'asset' ? 'Nama Rekening' : 'Nama Pinjaman/Utang'}
                </label>
                <div className="flex items-center gap-3">
                  <AccountIcon name={name} type={type} category={category} />
                  <span className="text-xs text-slate-500">{name.trim() ? 'Icon mengikuti nama bank/utang ini' : 'Icon muncul mengikuti nama yang diketik'}</span>
                </div>
                <input id="accountsanddebtview-field-1"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={category === 'asset' ? 'misal: BCA Utama' : 'misal: Kartu Kredit Mandiri'}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>

              <div>
                <label htmlFor="accountsanddebtview-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Jenis</label>
                <select id="accountsanddebtview-field-2"
                  value={type}
                  onChange={(e) => setType(e.target.value as AccountType)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {category === 'asset' ? (
                    <>
                      <option value="checking">Rekening Giro / Utama</option>
                      <option value="savings">Tabungan / E-Wallet</option>
                      <option value="investment">Investasi (Reksadana/Saham)</option>
                      <option value="cash">Uang Tunai</option>
                    </>
                  ) : (
                    <>
                      <option value="credit_card">Kartu Kredit / Paylater</option>
                      <option value="student_loan">Pinjaman Pendidikan</option>
                      <option value="auto_loan">Kredit Kendaraan (KKB)</option>
                      <option value="mortgage">KPR / Pinjaman Rumah</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="accountsanddebtview-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  {category === 'asset' ? 'Saldo (Rp)' : 'Sisa Utang (Rp)'}
                </label>
                <input id="accountsanddebtview-field-3"
                  type="text"
                  inputMode="numeric"
                  value={balance}
                  onChange={(e) => setBalance(formatRpInput(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>

              {category === 'liability' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="accountsanddebtview-field-4" className="text-xs font-semibold text-slate-600 block mb-1.5">Bunga p.a (%)</label>
                    <input id="accountsanddebtview-field-4"
                      type="number"
                      step="0.01"
                      value={apr}
                      onChange={(e) => setApr(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    />
                  </div>

                  <div>
                    <label htmlFor="accountsanddebtview-field-5" className="text-xs font-semibold text-slate-600 block mb-1.5">Cicilan Min/bln (Rp)</label>
                    <input id="accountsanddebtview-field-5"
                      type="text"
                      inputMode="numeric"
                      value={minPayment}
                      onChange={(e) => setMinPayment(formatRpInput(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              )}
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
                className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm"
              >
                Simpan {category === 'asset' ? 'Rekening' : 'Utang'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Debt Payoff Interactive Simulator */}
      {debts.length > 0 && (
        <div className="bg-white border border-slate-200/80 p-5 sm:p-7 rounded-3xl space-y-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex flex-col gap-5">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <Calculator className="w-5 h-5 text-[#2563EB]" />
                <h3 className="text-lg font-bold text-slate-900">Simulator Pelunasan Utang</h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                Pilih strategi pelunasan dan geser alokasi dana ekstra bulanan untuk melihat percepatan bebas utang.
              </p>
            </div>

            {/* Strategy Selector */}
            <div role="radiogroup" aria-label="Pilihan strategi pelunasan utang" className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              <button
                type="button"
                onClick={() => setPayoffStrategy('avalanche')}
                onKeyDown={(e) => handlePayoffStrategyKeyDown(e, 'avalanche')}
                role="radio"
                aria-checked={payoffStrategy === 'avalanche'}
                tabIndex={payoffStrategy === 'avalanche' ? 0 : -1}
                data-payoff-strategy="avalanche"
                className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${
                  payoffStrategy === 'avalanche'
                    ? 'bg-blue-50/70 border-[#2563EB] ring-1 ring-[#2563EB]/20'
                    : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${payoffStrategy === 'avalanche' ? 'bg-[#2563EB] text-white' : 'bg-slate-200 text-slate-500'}`}>
                    <Flame className="w-4 h-4" />
                  </div>
                  <div className="text-left">
                    <div className={`font-bold text-sm ${payoffStrategy === 'avalanche' ? 'text-[#1D4ED8]' : 'text-slate-800'}`}>
                      Bunga Tertinggi Dulu
                    </div>
                    <div className="text-[11px] text-slate-500">Hemat total bunga paling maksimal</div>
                  </div>
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${payoffStrategy === 'avalanche' ? 'bg-[#2563EB] text-white' : 'bg-slate-200 text-slate-600'}`}>
                  Paling Hemat
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPayoffStrategy('snowball')}
                onKeyDown={(e) => handlePayoffStrategyKeyDown(e, 'snowball')}
                role="radio"
                aria-checked={payoffStrategy === 'snowball'}
                tabIndex={payoffStrategy === 'snowball' ? 0 : -1}
                data-payoff-strategy="snowball"
                className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${
                  payoffStrategy === 'snowball'
                    ? 'bg-blue-50/70 border-[#2563EB] ring-1 ring-[#2563EB]/20'
                    : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${payoffStrategy === 'snowball' ? 'bg-[#2563EB] text-white' : 'bg-slate-200 text-slate-500'}`}>
                    <Snowflake className="w-4 h-4" />
                  </div>
                  <div className="text-left">
                    <div className={`font-bold text-sm ${payoffStrategy === 'snowball' ? 'text-[#1D4ED8]' : 'text-slate-800'}`}>
                      Saldo Terkecil Dulu
                    </div>
                    <div className="text-[11px] text-slate-500">Lunasi utang kecil duluan</div>
                  </div>
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${payoffStrategy === 'snowball' ? 'bg-[#2563EB] text-white' : 'bg-slate-200 text-slate-600'}`}>
                  Cepat Termotivasi
                </span>
              </button>
            </div>
          </div>

          {/* Result Big Numbers */}
          <div className="text-center py-6 border-y border-slate-100">
            <div className="text-5xl sm:text-6xl font-black text-slate-900 tabular-nums flex items-baseline justify-center gap-2.5">
              {monthsToPayoff}{' '}
              <span className="text-xl sm:text-2xl text-slate-400 font-bold uppercase tracking-wide">
                Bulan
              </span>
            </div>

            <div className="w-full max-w-xs h-2 bg-slate-100 rounded-full mx-auto mt-4 mb-3 overflow-hidden">
              <div className="h-full bg-[#2563EB] rounded-full" style={{ width: '60%' }} />
            </div>

            <div className="text-sm text-slate-500">
              Estimasi bebas utang:{' '}
              <span className="text-[#2563EB] font-bold">
                {estimatedPayoffDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
              </span>
            </div>

            {monthsSaved > 0 && (
              <div className="mt-4 inline-flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-4 py-2 rounded-full text-xs font-semibold text-emerald-700 mx-auto">
                <PartyPopper className="w-4 h-4" />
                <span>
                  Hemat {monthsSaved} bulan & bunga {formatRupiah(interestSaved)}
                </span>
              </div>
            )}
          </div>

          {/* Controls & Metrics */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200">
                <div className="flex justify-between items-center mb-5">
                  <span className="text-sm font-bold text-slate-900">Dana Ekstra / Bulan</span>
                  <span className="text-sm font-bold text-[#2563EB] font-mono tabular-nums">
                    {formatRupiah(extraPayment)}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Dana ekstra per bulan"
                  aria-valuetext={formatRupiah(extraPayment)}
                  min="0"
                  max="10000000"
                  step="100000"
                  value={extraPayment}
                  onChange={(e) => setExtraPayment(parseInt(e.target.value, 10))}
                  className="w-full accent-[#2563EB] h-2 bg-slate-200 rounded-lg cursor-pointer mb-2"
                />
                <div className="flex justify-between items-center text-[11px] text-slate-400 font-mono">
                  <span>Rp 0</span>
                  <span>Rp 10.000.000</span>
                </div>
              </div>

              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 flex flex-col justify-center space-y-3">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-600">Cicilan Wajib Minimum</span>
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    {formatRupiah(totalMinPayment)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-[#2563EB] font-semibold">Dana Ekstra Percepatan</span>
                  <span className="font-mono font-semibold text-[#2563EB] tabular-nums">
                    +{formatRupiah(extraPayment)}
                  </span>
                </div>
                <div className="border-t border-slate-200 pt-3 flex justify-between items-center text-sm font-bold">
                  <span className="text-slate-900">Total Bayar / Bulan</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {formatRupiah(totalMonthlyDebtPool)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSharePlan}
              className="w-full py-3.5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-600/20"
            >
              <Share2 className="w-4 h-4" />
              <span>Bagikan Rencana Bebas Utang</span>
            </button>
          </div>
        </div>
      )}

      {/* Accounts & Liabilities Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Asset Accounts */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-bold text-slate-900 text-base">Rekening Bank & Simpanan</h3>
            <span className="font-mono font-bold text-emerald-600 text-sm tabular-nums">
              {formatRupiah(totalAssets)}
            </span>
          </div>

          <div className="space-y-2.5">
            {assets.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Belum ada rekening simpanan tercatat</p>
            ) : (
              assets.map((acc) => (
                <div
                  key={acc.id}
                  className="p-3.5 bg-slate-50/80 border border-slate-200/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-blue-300 transition-all"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <AccountIcon name={acc.name} type={acc.type} category={acc.category} />
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-900 text-sm truncate">{acc.name}</h4>
                      <p className="text-xs text-slate-500 capitalize mt-0.5 truncate">
                        {acc.type.replace('_', ' ')} {acc.institution ? `· ${acc.institution}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEditBalance(acc)}
                      className="flex items-center gap-1.5 bg-white border border-slate-200 hover:border-[#2563EB] rounded-xl px-3 py-2 transition-all group"
                      title="Ubah Nominal Saldo"
                    >
                      <span className="text-slate-400 text-xs font-mono">Rp</span>
                      <span className="text-xs font-mono font-bold text-emerald-600 tabular-nums group-hover:underline">
                        {formatRpInput(acc.balance)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditBalance(acc)}
                      className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-all flex items-center justify-center shrink-0"
                      title="Ubah Rekening"
                      aria-label={`Ubah ${acc.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteAccount(acc.id)}
                      className="w-11 h-11 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all flex items-center justify-center shrink-0"
                      title="Hapus Rekening"
                      aria-label={`Hapus rekening ${acc.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Debt Liabilities */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-bold text-slate-900 text-base">Daftar Utang & Cicilan</h3>
            <span className="font-mono font-bold text-rose-600 text-sm tabular-nums">
              {formatRupiah(totalDebts)}
            </span>
          </div>

          <div className="space-y-3">
            {sortedDebts.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Tidak ada utang aktif tercatat</p>
            ) : (
              sortedDebts.map((acc, index) => (
                <div
                  key={acc.id}
                  className="p-4 bg-slate-50/80 border border-slate-200/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-blue-300 transition-all"
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <DebtIcon name={acc.name} type={acc.type} />
                    <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[10px] font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded-md">
                        Prioritas #{index + 1}
                      </span>
                    </div>
                    <h4 className="font-bold text-slate-900 text-sm truncate">{acc.name}</h4>
                    <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                      {acc.apr ? `${acc.apr}% Bunga` : '0% Bunga'}
                      {acc.minPayment ? ` · Min ${formatRupiah(acc.minPayment)}/bln` : ''}
                    </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEditBalance(acc)}
                      className="flex items-center gap-1.5 bg-white border border-slate-200 hover:border-rose-300 rounded-xl px-3 py-2 transition-all group"
                      title="Ubah Nominal Utang"
                    >
                      <span className="text-slate-400 text-xs font-mono">Rp</span>
                      <span className="text-xs font-mono font-bold text-rose-600 tabular-nums group-hover:underline">
                        {formatRpInput(acc.balance)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditBalance(acc)}
                      className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-all flex items-center justify-center shrink-0"
                      title="Ubah Rekening"
                      aria-label={`Ubah ${acc.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteAccount(acc.id)}
                      className="w-11 h-11 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all flex items-center justify-center shrink-0"
                      title="Hapus Utang"
                      aria-label={`Hapus utang ${acc.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Edit Balance Modal */}
      {editingBalanceId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden max-h-[92dvh] overflow-y-auto">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900">{editingAccount?.category === 'liability' ? 'Ubah Utang' : 'Ubah Rekening'}</h3>
              <button
                type="button"
                onClick={() => setEditingBalanceId(null)}
                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center" aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBalance} className="p-5 space-y-4">
              <div>
                <label htmlFor="accountsanddebtview-field-6" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama</label>
                <input id="accountsanddebtview-field-6"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="accountsanddebtview-field-7" className="text-xs font-semibold text-slate-600 block mb-1.5">Jenis</label>
                <select id="accountsanddebtview-field-7"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as AccountType)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {editingAccount?.category === 'liability' ? (
                    <>
                      <option value="credit_card">Kartu Kredit / Paylater</option>
                      <option value="student_loan">Pinjaman Pendidikan</option>
                      <option value="auto_loan">Kredit Kendaraan (KKB)</option>
                      <option value="mortgage">KPR / Pinjaman Rumah</option>
                      <option value="personal_loan">Pinjaman Pribadi</option>
                    </>
                  ) : (
                    <>
                      <option value="checking">Rekening Giro / Utama</option>
                      <option value="savings">Tabungan / E-Wallet</option>
                      <option value="investment">Investasi (Reksadana/Saham)</option>
                      <option value="cash">Uang Tunai</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="accountsanddebtview-field-8" className="text-xs font-semibold text-slate-600 block mb-1.5">Bank / Lembaga (opsional)</label>
                <input id="accountsanddebtview-field-8"
                  type="text"
                  value={editInstitution}
                  onChange={(e) => setEditInstitution(e.target.value)}
                  placeholder="misal: BCA, Mandiri, DANA"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              {editingAccount?.category === 'liability' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="accountsanddebtview-field-9" className="text-xs font-semibold text-slate-600 block mb-1.5">Bunga p.a (%)</label>
                    <input id="accountsanddebtview-field-9" type="number" step="0.01" min="0" max="100" value={editApr} onChange={(e) => setEditApr(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
                  </div>
                  <div>
                    <label htmlFor="accountsanddebtview-field-10" className="text-xs font-semibold text-slate-600 block mb-1.5">Cicilan Min/bln (Rp)</label>
                    <input id="accountsanddebtview-field-10" type="text" inputMode="numeric" value={editMinPayment} onChange={(e) => setEditMinPayment(formatRpInput(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="accountsanddebtview-field-11" className="text-xs font-semibold text-slate-600 block mb-1.5">{editingAccount?.category === 'liability' ? 'Sisa Utang (Rp)' : 'Saldo (Rp)'}</label>
                <input id="accountsanddebtview-field-11"
                  type="text"
                  inputMode="numeric"
                  value={editBalanceValue}
                  onChange={(e) => setEditBalanceValue(formatRpInput(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                  autoFocus
                  required
                />
              </div>

              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBalanceId(null)}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors shadow-sm"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
