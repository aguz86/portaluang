import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { jakartaTodayStr } from '../utils/format';
import { Account, BudgetCategory, Transaction, TransactionType, formatRupiah } from '../types';
import { X } from 'lucide-react';
import { formatRpInput, parseRpInput } from '../utils/format';
import { AccountIcon, CategoryIcon } from './FinanceIcon';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  budgetCategories: BudgetCategory[];
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
}

// Teks isian/payload korup: hanya string, karakter kontrol/bidi/format
// dibuang, dipotong per code point agar tidak memenuhi layar HP.
const cleanText = (value: unknown, cap: number): string => {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...cleaned].slice(0, cap).join('');
};

// Nominal rencana pos bisa string tergrup dari payload lama ("500.000");
// boolean/hex/notasi ilmiah bukan nominal sah.
const cleanAmount = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, value) : 0;
  if (typeof value !== 'string') return 0;
  const text = value.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').trim().replace(/^(?:rp|idr)\s*/i, '');
  if (!/^\d{1,3}(?:[.,]\d{3})*(?:[.,]00)?$|^\d+(?:[.,]00)?$/.test(text)) return 0;
  const parsed = Number(text.replace(/[.,]00$/, '').replace(/[.,]/g, ''));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

const isValidDateStr = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
};

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  accounts,
  budgetCategories,
  onAddTransaction,
}) => {
  // Props korup (non-array/baris null/id dobel) tidak boleh crash render.
  const safeAccounts = useMemo(() => {
    const seen = new Set<string>();
    return (Array.isArray(accounts) ? accounts : []).filter((a) => {
      if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id.trim() || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    }).map((a) => ({ ...a, name: cleanText(a.name, 80) || 'Dompet' }));
  }, [accounts]);
  const safeCategories = useMemo(() => {
    const seen = new Set<string>();
    return (Array.isArray(budgetCategories) ? budgetCategories : []).filter((c) => {
      const name = c && typeof c === 'object' ? cleanText(c.name, 80) : '';
      if (!name || seen.has(name)) return false;
      seen.add(name);
      return true;
    }).map((c) => ({ ...c, name: cleanText(c.name, 80), planned: cleanAmount(c.planned) }));
  }, [budgetCategories]);

  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('50.000');
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState(() => cleanText(Array.isArray(budgetCategories) ? budgetCategories[0]?.name : '', 80) || 'Kebutuhan Dapur & Rumah');
  const [accountId, setAccountId] = useState(() => (Array.isArray(accounts) && typeof accounts[0]?.id === 'string' ? accounts[0].id : ''));
  const [date, setDate] = useState(jakartaTodayStr());
  const [notes, setNotes] = useState('');
  const [pauseConfirmed, setPauseConfirmed] = useState(false);
  const [error, setError] = useState('');
  const submittedRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const close = () => {
    const target = returnFocusRef.current;
    onClose();
    if (target && document.contains(target)) target.focus();
  };

  useEffect(() => {
    if (!isOpen) return;
    // Modal bisa terpasang berhari-hari: tanggal bawaan selalu hari ini
    // Asia/Jakarta saat dibuka, jeda-pikir & guard submit mulai bersih.
    setDate(jakartaTodayStr());
    setPauseConfirmed(false);
    setError('');
    submittedRef.current = false;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !e.isComposing) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  // Akun/kategori terpilih bisa hilang via polling realtime: jatuh ke
  // pilihan pertama yang masih ada, jangan kirim transaksi yatim.
  const effectiveAccountId = safeAccounts.some((a) => a.id === accountId) ? accountId : (safeAccounts[0]?.id || '');
  const effectiveCategory = safeCategories.some((c) => c.name === category) ? category : (safeCategories[0]?.name || category);
  const numericAmount = parseRpInput(amount) || 0;
  const selectedBudget = safeCategories.find((c) => c.name === effectiveCategory);
  const isLargeExpense = type === 'expense' && numericAmount >= 500000;
  const exceedsCategoryPlan = type === 'expense' && !!selectedBudget && selectedBudget.planned > 0 && numericAmount > selectedBudget.planned;
  const needsPause = isLargeExpense || exceedsCategoryPlan;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return; // dobel klik/Enter: satu transaksi saja
    const cleanPayee = cleanText(payee, 120);
    if (numericAmount <= 0) { setError('Jumlah harus lebih dari Rp0.'); return; }
    if (!cleanPayee) { setError('Isi penerima / deskripsi transaksi dulu.'); return; }
    if (!effectiveAccountId) { setError('Belum ada rekening/dompet. Buat dompet dulu, lalu catat lagi.'); return; }
    if (!isValidDateStr(date)) { setError('Tanggal tidak sah. Periksa lagi tanggalnya.'); return; }
    setError('');
    if (needsPause && !pauseConfirmed) {
      setPauseConfirmed(true);
      return;
    }
    submittedRef.current = true;
    onAddTransaction({
      date,
      amount: numericAmount,
      type,
      category: effectiveCategory,
      accountId: effectiveAccountId,
      payee: cleanPayee,
      notes: cleanText(notes, 300) || undefined,
      status: 'cleared',
    });
    setPayee('');
    setNotes('');
    setPauseConfirmed(false);
    close();
  };

  const fieldClass = 'w-full min-h-11 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fadeIn" onClick={close}>
      <div role="dialog" aria-modal="true" aria-labelledby={`quickadd-title-${uid}`} className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg shadow-2xl flex flex-col max-h-[calc(100dvh-1.5rem)] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="bg-slate-50/80 border-b border-slate-100 px-5 py-4 flex items-center justify-between shrink-0">
          <h3 id={`quickadd-title-${uid}`} className="font-bold text-slate-900 text-lg">Catat Transaksi Cepat</h3>
          <button
            type="button"
            onClick={close}
            className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0" aria-label="Tutup"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="px-5 py-4 sm:px-6 space-y-3 overflow-y-auto">
          <div>
            <label htmlFor={`quickadd-amount-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Jumlah (Rp)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-extrabold text-slate-400" aria-hidden="true">Rp</span>
              <input
                id={`quickadd-amount-${uid}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={24}
                value={amount}
                onChange={(e) => { setAmount(formatRpInput(e.target.value)); setPauseConfirmed(false); setError(''); }}
                className="amount-input w-full min-h-11 bg-slate-50 border border-slate-200 rounded-2xl pl-14 pr-4 py-3 text-base text-slate-900 font-mono focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`quickadd-type-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Jenis</label>
            <select
              id={`quickadd-type-${uid}`}
              value={type}
              onChange={(e) => { setType(e.target.value as TransactionType); setPauseConfirmed(false); }}
              className={fieldClass}
            >
              <option value="expense">Pengeluaran</option>
              <option value="income">Pemasukan</option>
              <option value="transfer">Transfer Bank</option>
              <option value="sinking_fund">Tabungan Tujuan</option>
            </select>
          </div>

          <div>
            <label htmlFor={`quickadd-payee-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Penerima / Deskripsi Transaksi</label>
            <input
              id={`quickadd-payee-${uid}`}
              type="text"
              autoComplete="off"
              maxLength={160}
              value={payee}
              onChange={(e) => { setPayee(e.target.value); setError(''); }}
              placeholder="misal: Indomaret, SPBU Pertamina, Gaji Kantor"
              className={fieldClass}
            />
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`quickadd-category-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Jenis Anggaran</label>
              <select
                id={`quickadd-category-${uid}`}
                value={effectiveCategory}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPauseConfirmed(false);
                  const cat = safeCategories.find((c) => c.name === e.target.value);
                  const group = cleanText(cat?.group, 40).toLowerCase();
                  if (group === 'pemasukan') setType('income');
                  else if (type === 'income') setType('expense');
                }}
                className={fieldClass}
              >
                {safeCategories.length === 0 && <option value={effectiveCategory}>{effectiveCategory}</option>}
                {safeCategories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`quickadd-account-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Rekening / Dompet</label>
              <select
                id={`quickadd-account-${uid}`}
                value={effectiveAccountId}
                onChange={(e) => { setAccountId(e.target.value); setPauseConfirmed(false); setError(''); }}
                className={fieldClass}
              >
                {safeAccounts.length === 0 && <option value="">Belum ada dompet</option>}
                {safeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`quickadd-date-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Tanggal</label>
              <input
                id={`quickadd-date-${uid}`}
                type="date"
                value={date}
                onChange={(e) => { setDate(e.target.value); setPauseConfirmed(false); setError(''); }}
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor={`quickadd-notes-${uid}`} className="text-sm font-semibold text-slate-700 block mb-1">Catatan (Opsional)</label>
              <input
                id={`quickadd-notes-${uid}`}
                type="text"
                autoComplete="off"
                maxLength={360}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Rincian / keterangan..."
                className={fieldClass}
              />
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2.5">
            <CategoryIcon category={effectiveCategory} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 truncate">{effectiveCategory}</div>
              <div className="text-[13px] text-slate-600 truncate">{safeAccounts.find((a) => a.id === effectiveAccountId)?.name || 'Dompet'}</div>
            </div>
            <AccountIcon name={safeAccounts.find((a) => a.id === effectiveAccountId)?.name} />
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-semibold text-rose-800" role="alert">
              {error}
            </div>
          )}

          {needsPause && pauseConfirmed && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950" role="status">
              <p className="font-bold">Jeda pikir sebentar</p>
              <p className="mt-1">
                Pengeluaran {formatRupiah(numericAmount)} ini termasuk besar
                {exceedsCategoryPlan && selectedBudget ? ` dan melewati rencana pos ${selectedBudget.name} (${formatRupiah(selectedBudget.planned)})` : ''}.
                Ini kebutuhan yang memang perlu sekarang, atau keinginan yang bisa menunggu semalam?
              </p>
              <p className="mt-1">Tidak ada yang salah dengan keduanya. Kalau sudah yakin, tekan Simpan sekali lagi.</p>
            </div>
          )}

          <div className="sheet-actions sticky bottom-0 bg-white border-t border-slate-100 flex justify-end gap-2.5 pt-3 pb-1 -mx-1 px-1">
            <button
              type="button"
              onClick={close}
              className="min-h-[52px] px-5 py-3 rounded-xl bg-slate-100 text-slate-800 text-base font-semibold hover:bg-slate-200 transition-colors shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[52px] px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-base font-bold shadow-sm shadow-blue-600/20 transition-colors"
            >
              {needsPause && pauseConfirmed ? 'Sudah kupikir, simpan' : needsPause ? 'Periksa dulu' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
