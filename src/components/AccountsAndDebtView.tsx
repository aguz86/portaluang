import React, { useEffect, useId, useRef, useState } from 'react';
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

// --- Guard data korup (polling realtime/DB lama): baris rusak tidak crash,
// saldo string tergrup terbaca benar, kategori kapital tidak hilang,
// APR koma desimal/fullwidth terbaca, tags non-array tidak crash.
const cleanText = (v: unknown, cap = 120): string =>
  typeof v === 'string'
    ? Array.from(v.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, cap).join('')
    : '';
const cleanSignedAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.min(Math.max(Math.round(v), -1e15), 1e15) : 0;
  if (typeof v !== 'string') return 0;
  const t = v.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim().replace(/^(rp|idr)\s*/i, '').replace(/,-$/, '');
  if (!/^-?\d{1,3}([.,]\d{3})*(,00)?$|^-?\d+(,00)?$/.test(t)) return 0;
  const n = Number(t.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(/,00$/, ''));
  return Number.isFinite(n) ? Math.min(Math.max(n, -1e15), 1e15) : 0;
};
const cleanApr = (v: unknown): number => {
  const t = typeof v === 'string' ? v.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff%\s]/g, '').replace(',', '.') : v;
  const n = typeof t === 'number' ? t : typeof t === 'string' && /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  return Number.isFinite(n) ? Math.min(200, Math.max(0, n)) : 0;
};
const jakartaTodayParts = (): { y: number; m: number } => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (t: string) => Number(parts.find((x) => x.type === t)?.value);
    if (get('year') > 0 && get('month') >= 1 && get('month') <= 12) return { y: get('year'), m: get('month') };
  } catch { /* jatuh ke lokal */ }
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth() + 1 };
};
const MONTHS_ID = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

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
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const seenAcc = new Set<string>();
  const safeAccounts = (Array.isArray(accounts) ? accounts : [])
    .filter((a: any) => {
      if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id || seenAcc.has(a.id)) return false;
      seenAcc.add(a.id);
      return true;
    })
    .map((a: any) => {
      const category = cleanText(a.category, 40).toLowerCase() === 'liability' ? 'liability' as const : 'asset' as const;
      const balance = cleanSignedAmount(a.balance);
      return {
        ...a,
        id: a.id as string,
        name: cleanText(a.name) || (category === 'liability' ? 'Utang' : 'Dompet'),
        category,
        type: (cleanText(a.type, 40).toLowerCase().replace(/[\s-]+/g, '_') || 'checking') as AccountType,
        institution: cleanText(a.institution) || undefined,
        // Sisa utang selalu positif; saldo aset boleh negatif (overdraft).
        balance: category === 'liability' ? Math.abs(balance) : balance,
        apr: cleanApr(a.apr),
        minPayment: Math.abs(cleanSignedAmount(a.minPayment)),
      };
    });
  const safeTransactions = (Array.isArray(transactions) ? transactions : [])
    .filter((tx: any) => tx && typeof tx === 'object' && typeof tx.id === 'string' && tx.id)
    .map((tx: any) => ({
      ...tx,
      accountId: typeof tx.accountId === 'string' ? tx.accountId : '',
      type: cleanText(tx.type, 40).toLowerCase(),
      category: cleanText(tx.category, 60),
      payee: cleanText(tx.payee),
      notes: cleanText(tx.notes, 300),
      amount: Math.abs(cleanSignedAmount(tx.amount)),
      tags: Array.isArray(tx.tags) ? tx.tags.filter((t: any) => typeof t === 'string') : [],
    }));
  const [reconcileConfirmId, setReconcileConfirmId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [editError, setEditError] = useState('');
  const [shareMsg, setShareMsg] = useState('');
  const submitGuard = useRef(false);
  const reconcileGuard = useRef(new Set<string>());

  // Rekonsiliasi aman: pembelian investasi versi lama (tanpa tag investasi-v2)
  // memotong saldo dua kali. Deteksi per dompet, tawarkan koreksi sekali saja
  // dengan konfirmasi manual user dan transaksi audit. Data tidak diubah diam-diam.
  const reconciledSourceIds = new Set(
    safeTransactions
      .filter((tx) => tx.tags.includes('rekonsiliasi-investasi'))
      .flatMap((tx) => (tx.tags || []).filter((tag) => tag.startsWith('sumber:')).map((tag) => tag.slice(7)))
  );
  const legacyByAccount = safeAccounts
    .filter((acc) => acc.category === 'asset')
    .map((acc) => {
      const legacy = safeTransactions.filter(
        (tx) =>
          tx.accountId === acc.id &&
          tx.type === 'expense' &&
          tx.category.toLowerCase() === 'investasi' &&
          /pembelian/i.test(`${tx.payee} ${tx.notes || ''}`) &&
          !tx.tags.includes('investasi-v2') &&
          !reconciledSourceIds.has(tx.id)
      );
      return { acc, legacy, total: legacy.reduce((sum, tx) => sum + tx.amount, 0) };
    })
    .filter((row) => row.legacy.length > 0 && row.total > 0);

  const handleReconcile = (acc: Account, legacy: Transaction[], total: number) => {
    if (!onAddTransaction || reconcileGuard.current.has(acc.id)) return;
    reconcileGuard.current.add(acc.id);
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

  const editingAccount = safeAccounts.find((a) => a.id === editingBalanceId) || null;

  const handleOpenEditBalance = (acc: Account) => {
    setEditingBalanceId(acc.id);
    setEditError('');
    setEditBalanceValue(acc.balance < 0 ? `-${formatRpInput(Math.abs(acc.balance))}` : formatRpInput(acc.balance));
    setEditName(acc.name);
    setEditType(acc.type);
    setEditInstitution(acc.institution || '');
    setEditApr(String(acc.apr || 0).replace('.', ','));
    setEditMinPayment(formatRpInput(acc.minPayment || 0));
  };

  const handleSaveBalance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBalanceId || !editingAccount || submitGuard.current) return;
    const cleanName = cleanText(editName);
    const raw = editBalanceValue.trim();
    // Kosong bukan Rp0: jangan hapus saldo diam-diam. Minus sah untuk aset.
    if (!/[\p{L}\p{N}]/u.test(cleanName)) { setEditError('Nama wajib diisi huruf/angka.'); return; }
    if (!raw || !/^-?[\d.]+$/.test(raw)) { setEditError('Nominal baru wajib angka. Kosong tidak disimpan sebagai Rp0.'); return; }
    const parsed = raw.startsWith('-') ? -parseRpInput(raw.slice(1)) : parseRpInput(raw);
    if (!Number.isFinite(parsed)) { setEditError('Nominal baru tidak terbaca, periksa lagi.'); return; }
    const isLiability = editingAccount.category === 'liability';
    const value = isLiability ? Math.abs(parsed) : parsed;
    const aprValue = isLiability ? cleanApr(editApr) : editingAccount.apr;
    if (isLiability && editApr.trim() && aprValue <= 0 && !/^0([.,]0+)?$/.test(editApr.normalize('NFKC').trim())) {
      setEditError('Bunga p.a tidak terbaca, contoh 12,5 untuk 12,5%.'); return;
    }
    const minValue = isLiability ? parseRpInput(editMinPayment) : editingAccount.minPayment;
    if (isLiability && value > 0 && minValue > value) {
      setEditError('Cicilan minimum tidak boleh lebih besar dari sisa utang.'); return;
    }
    submitGuard.current = true;
    try {
      onUpdateAccount(editingBalanceId, {
        name: cleanName,
        type: editType,
        balance: Math.round(value),
        institution: cleanText(editInstitution),
        apr: aprValue,
        minPayment: minValue,
      });
    } finally { window.setTimeout(() => { submitGuard.current = false; }, 800); }
    setEditError('');
    setEditingBalanceId(null);
  };

  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccountCategory>('asset');
  const [type, setType] = useState<AccountType>('checking');
  const [balance, setBalance] = useState('5.000.000');
  const [apr, setApr] = useState('0');
  const [minPayment, setMinPayment] = useState('0');

  const assets = safeAccounts.filter((a) => a.category === 'asset');
  const debts = safeAccounts.filter((a) => a.category === 'liability');

  const totalAssets = assets.reduce((sum, a) => sum + a.balance, 0);
  const totalDebts = debts.reduce((sum, a) => sum + a.balance, 0);

  const handleCreateAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitGuard.current) return;
    const cleanName = cleanText(name);
    const nominal = parseRpInput(balance);
    const aprValue = category === 'liability' ? cleanApr(apr) : 0;
    const minValue = category === 'liability' ? parseRpInput(minPayment) : 0;
    if (!/[\p{L}\p{N}]/u.test(cleanName)) { setFormError('Nama wajib diisi huruf/angka.'); return; }
    if (!Number.isFinite(nominal) || nominal < 0) { setFormError('Saldo/sisa utang tidak terbaca.'); return; }
    if (category === 'liability' && nominal <= 0) { setFormError('Sisa utang harus lebih dari Rp0.'); return; }
    if (category === 'liability' && apr.trim() && aprValue <= 0 && !/^0([.,]0+)?$/.test(apr.normalize('NFKC').trim())) {
      setFormError('Bunga p.a tidak terbaca, contoh 12,5 untuk 12,5%.'); return;
    }
    if (category === 'liability' && minValue > nominal) {
      setFormError('Cicilan minimum tidak boleh lebih besar dari sisa utang.'); return;
    }
    submitGuard.current = true;
    try {
      onAddAccount({
        name: cleanName,
        category,
        type,
        balance: Math.round(nominal),
        apr: aprValue || undefined,
        minPayment: minValue || undefined,
      });
    } finally {
      window.setTimeout(() => { submitGuard.current = false; }, 800);
    }
    setName('');
    setBalance('5.000.000');
    setApr('0');
    setMinPayment('0');
    setFormError('');
    setIsAdding(false);
  };

  // Debt Payoff Simulator Math
  const simulatePayoff = (strategy: 'avalanche' | 'snowball', initialDebts: typeof debts, extra: number) => {
    let currentDebts = initialDebts
      .map((d) => ({
        ...d,
        balance: Math.abs(cleanSignedAmount(d.balance)),
        apr: cleanApr(d.apr),
        minPayment: Math.abs(cleanSignedAmount(d.minPayment)) || Math.max(Math.abs(cleanSignedAmount(d.balance)) * 0.06, 50000),
      }))
      .filter((d) => d.balance > 0.01);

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

    return { months, totalInterest: totalInterestPaid, paidOff: currentDebts.length === 0 };
  };

  const totalMinPayment = debts
    .filter((d) => d.balance > 0)
    .reduce((sum, d) => sum + (d.minPayment || Math.max(Math.abs(d.balance) * 0.06, 50000)), 0);
  const totalMonthlyDebtPool = totalMinPayment + extraPayment;

  const currentSim = simulatePayoff(payoffStrategy, debts, extraPayment);
  const baselineSim = simulatePayoff(payoffStrategy, debts, 0);

  const sortedDebts = [...debts].sort((a, b) => {
    if (payoffStrategy === 'avalanche') return (b.apr || 0) - (a.apr || 0);
    return a.balance - b.balance;
  });

  const monthsToPayoff = currentSim.months;
  const payoffParts = jakartaTodayParts();
  const payoffTotalMonths = payoffParts.y * 12 + (payoffParts.m - 1) + monthsToPayoff;
  const estimatedPayoffLabel = `${MONTHS_ID[payoffTotalMonths % 12]} ${Math.floor(payoffTotalMonths / 12)}`;
  const progressPct = baselineSim.months > 0
    ? Math.min(100, Math.max(4, Math.round((1 - currentSim.months / Math.max(baselineSim.months, 1)) * 100) || 4))
    : 100;

  const monthsSaved = Math.max(0, baselineSim.months - currentSim.months);
  const interestSaved = Math.max(0, baselineSim.totalInterest - currentSim.totalInterest);

  const handleSharePlan = async () => {
    const horizon = currentSim.paidOff ? `lunas dalam ${monthsToPayoff} bulan (hemat ${monthsSaved} bulan)` : 'belum lunas dalam 30 tahun, perlu dana ekstra lebih besar';
    const text = `Rencana Bebas Utang Saya!\nDengan strategi ${payoffStrategy === 'avalanche' ? 'Bunga Tertinggi Dulu' : 'Saldo Terkecil Dulu'} dan tambahan dana Rp ${extraPayment.toLocaleString('id-ID')}/bln, saya ${horizon}! Dibuat via Portal Uang.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Rencana Bebas Utang', text });
        setShareMsg('Rencana dibagikan.');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setShareMsg('Rencana tersalin, siap ditempel.');
      } else {
        setShareMsg('Browser ini tidak mendukung bagikan/salin otomatis.');
      }
    } catch (err: any) {
      // Batal membagikan bukan error; kegagalan salin diberitahu jujur.
      if (err?.name !== 'AbortError') setShareMsg('Gagal membagikan/menyalin, coba lagi.');
    }
  };

  useEffect(() => {
    if (!isAdding && !editingBalanceId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !(e as any).isComposing) {
        setIsAdding(false);
        setEditingBalanceId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAdding, editingBalanceId]);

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
              setFormError('');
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
              setFormError('');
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
                  <button type="button" onClick={() => handleReconcile(acc as Account, legacy as Transaction[], total)} className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white">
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
            <button
              type="button"
              key={acc.id}
              onClick={() => handleOpenEditBalance(acc)}
              aria-label={`Ubah saldo ${acc.name}`}
              className={`relative w-full text-left overflow-hidden rounded-3xl bg-gradient-to-br ${CARD_GRADIENTS[idx % CARD_GRADIENTS.length]} p-5 text-white shadow-md cursor-pointer hover:scale-[1.01] transition-transform focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:ring-offset-2`}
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
            </button>
          ))}
        </div>
      )}

      {/* Add Account Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form
            onSubmit={handleCreateAccount}
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto"
            role="dialog" aria-modal="true" aria-label={category === 'asset' ? 'Tambah Rekening Baru' : 'Tambah Utang Baru'} noValidate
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
                <label htmlFor={`${uid}-acc-name`} className="text-xs font-semibold text-slate-600 block mb-1.5">
                  {category === 'asset' ? 'Nama Rekening' : 'Nama Pinjaman/Utang'}
                </label>
                <div className="flex items-center gap-3">
                  <AccountIcon name={name} type={type} category={category} />
                  <span className="text-xs text-slate-500">{name.trim() ? 'Icon mengikuti nama bank/utang ini' : 'Icon muncul mengikuti nama yang diketik'}</span>
                </div>
                <input
                  id={`${uid}-acc-name`} maxLength={120} autoComplete="off"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={category === 'asset' ? 'misal: BCA Utama' : 'misal: Kartu Kredit Mandiri'}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>

              <div>
                <label htmlFor={`${uid}-acc-type`} className="text-xs font-semibold text-slate-600 block mb-1.5">Jenis</label>
                <select
                  id={`${uid}-acc-type`}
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
                <label htmlFor={`${uid}-acc-balance`} className="text-xs font-semibold text-slate-600 block mb-1.5">
                  {category === 'asset' ? 'Saldo (Rp)' : 'Sisa Utang (Rp)'}
                </label>
                <input
                  id={`${uid}-acc-balance`} maxLength={19}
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
                    <label htmlFor={`${uid}-acc-apr`} className="text-xs font-semibold text-slate-600 block mb-1.5">Bunga p.a (%)</label>
                    <input
                      id={`${uid}-acc-apr`} maxLength={8}
                      type="text"
                      inputMode="decimal"
                      placeholder="misal 12,5"
                      value={apr}
                      onChange={(e) => setApr(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    />
                  </div>

                  <div>
                    <label htmlFor={`${uid}-acc-min`} className="text-xs font-semibold text-slate-600 block mb-1.5">Cicilan Min/bln (Rp)</label>
                    <input
                      id={`${uid}-acc-min`} maxLength={19}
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

            {formError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{formError}</p>
            )}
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
              {currentSim.paidOff ? monthsToPayoff : '>360'}{' '}
              <span className="text-xl sm:text-2xl text-slate-400 font-bold uppercase tracking-wide">
                Bulan
              </span>
            </div>

            <div className="w-full max-w-xs h-2 bg-slate-100 rounded-full mx-auto mt-4 mb-3 overflow-hidden">
              <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${progressPct}%` }} />
            </div>

            <div className="text-sm text-slate-500">
              Estimasi bebas utang:{' '}
              <span className="text-[#2563EB] font-bold">
                {currentSim.paidOff ? estimatedPayoffLabel : 'belum lunas dalam 30 tahun — cicilan belum menutup bunga, tambah dana ekstra'}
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
                  onChange={(e) => { const v = Number(e.target.value); setExtraPayment(Number.isFinite(v) ? Math.min(10000000, Math.max(0, Math.round(v))) : 0); }}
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
            {shareMsg && <p role="status" className="text-center text-xs font-semibold text-[#1D4ED8]">{shareMsg}</p>}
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
                        {acc.balance < 0 ? `-${formatRpInput(Math.abs(acc.balance))}` : formatRpInput(acc.balance)}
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
                      onClick={() => confirmDeleteId === acc.id
                        ? (() => { onDeleteAccount(acc.id); setConfirmDeleteId(null); })()
                        : setConfirmDeleteId(acc.id)}
                      onBlur={() => setConfirmDeleteId((cur) => (cur === acc.id ? null : cur))}
                      className={`w-11 h-11 rounded-xl transition-all flex items-center justify-center shrink-0 ${confirmDeleteId === acc.id ? 'bg-rose-600 text-white' : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'}`}
                      title={confirmDeleteId === acc.id ? 'Klik lagi untuk yakin hapus' : 'Hapus Rekening'}
                      aria-label={confirmDeleteId === acc.id ? `Yakin hapus rekening ${acc.name}? Klik lagi untuk menghapus` : `Hapus rekening ${acc.name}`}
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
                        {acc.balance < 0 ? `-${formatRpInput(Math.abs(acc.balance))}` : formatRpInput(acc.balance)}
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
                      onClick={() => confirmDeleteId === acc.id
                        ? (() => { onDeleteAccount(acc.id); setConfirmDeleteId(null); })()
                        : setConfirmDeleteId(acc.id)}
                      onBlur={() => setConfirmDeleteId((cur) => (cur === acc.id ? null : cur))}
                      className={`w-11 h-11 rounded-xl transition-all flex items-center justify-center shrink-0 ${confirmDeleteId === acc.id ? 'bg-rose-600 text-white' : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'}`}
                      title={confirmDeleteId === acc.id ? 'Klik lagi untuk yakin hapus' : 'Hapus Utang'}
                      aria-label={confirmDeleteId === acc.id ? `Yakin hapus utang ${acc.name}? Klik lagi untuk menghapus` : `Hapus utang ${acc.name}`}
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
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden max-h-[calc(100dvh-2rem)] overflow-y-auto" role="dialog" aria-modal="true" aria-label={editingAccount?.category === 'liability' ? 'Ubah Utang' : 'Ubah Rekening'}>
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

            <form onSubmit={handleSaveBalance} className="p-5 space-y-4" noValidate>
              <div>
                <label htmlFor={`${uid}-edit-name`} className="text-xs font-semibold text-slate-600 block mb-1.5">Nama</label>
                <input
                  id={`${uid}-edit-name`} maxLength={120} autoComplete="off"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-edit-type`} className="text-xs font-semibold text-slate-600 block mb-1.5">Jenis</label>
                <select
                  id={`${uid}-edit-type`}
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
                <label htmlFor={`${uid}-edit-institution`} className="text-xs font-semibold text-slate-600 block mb-1.5">Bank / Lembaga (opsional)</label>
                <input
                  id={`${uid}-edit-institution`} maxLength={120} autoComplete="off"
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
                    <label htmlFor={`${uid}-edit-apr`} className="text-xs font-semibold text-slate-600 block mb-1.5">Bunga p.a (%)</label>
                    <input id={`${uid}-edit-apr`} type="text" inputMode="decimal" maxLength={8} placeholder="misal 12,5" value={editApr} onChange={(e) => setEditApr(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
                  </div>
                  <div>
                    <label htmlFor={`${uid}-edit-min`} className="text-xs font-semibold text-slate-600 block mb-1.5">Cicilan Min/bln (Rp)</label>
                    <input id={`${uid}-edit-min`} type="text" inputMode="numeric" maxLength={19} value={editMinPayment} onChange={(e) => setEditMinPayment(formatRpInput(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor={`${uid}-edit-balance`} className="text-xs font-semibold text-slate-600 block mb-1.5">{editingAccount?.category === 'liability' ? 'Sisa Utang (Rp)' : 'Saldo (Rp)'}</label>
                <input
                  id={`${uid}-edit-balance`} maxLength={20}
                  type="text"
                  inputMode="numeric"
                  value={editBalanceValue}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setEditBalanceValue(raw.startsWith('-') ? `-${formatRpInput(raw.slice(1))}` : formatRpInput(raw));
                    if (editError) setEditError('');
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                  autoFocus
                  required
                />
              </div>

              {editError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{editError}</p>
              )}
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
