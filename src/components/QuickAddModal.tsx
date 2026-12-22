import React, { useEffect, useState } from 'react';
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
  editingTransaction?: Transaction | null;
  onEditTransaction?: (id: string, tx: Omit<Transaction, 'id'>) => void;
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  accounts,
  budgetCategories,
  onAddTransaction,
  editingTransaction,
  onEditTransaction,
}) => {
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('50.000');
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState(budgetCategories[0]?.name || 'Kebutuhan Dapur & Rumah');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [date, setDate] = useState(jakartaTodayStr());
  const [notes, setNotes] = useState('');
  const [pauseConfirmed, setPauseConfirmed] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    // Isi form dari transaksi yang diedit, atau reset bersih untuk catat baru
    // (dulu sisa isian lama bisa ikut tersimpan sebagai transaksi baru).
    setFormError('');
    setPauseConfirmed(false);
    if (editingTransaction) {
      setPayee(editingTransaction.payee);
      setAmount(formatRpInput(editingTransaction.amount));
      setType(editingTransaction.type);
      setCategory(editingTransaction.category);
      setAccountId(editingTransaction.accountId);
      setDate(editingTransaction.date);
      setNotes(editingTransaction.notes || '');
    } else {
      setPayee('');
      setAmount('50.000');
      setType('expense');
      setCategory(budgetCategories.find((c) => c.group !== 'Pemasukan')?.name || budgetCategories[0]?.name || 'Kebutuhan Dapur & Rumah');
      setAccountId(accounts[0]?.id || '');
      setDate(jakartaTodayStr());
      setNotes('');
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const numericAmount = parseRpInput(amount) || 0;
  const selectedBudget = budgetCategories.find((c) => c.name === category);
  const isLargeExpense = type === 'expense' && numericAmount >= 500000;
  const exceedsCategoryPlan = type === 'expense' && !!selectedBudget && selectedBudget.planned > 0 && numericAmount > selectedBudget.planned;
  const needsPause = !editingTransaction && (isLargeExpense || exceedsCategoryPlan);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payee.trim()) { setFormError('Isi dulu penerima / deskripsi transaksinya.'); return; }
    if (numericAmount <= 0) { setFormError('Nominal harus lebih dari Rp 0.'); return; }
    if (!accounts.some((a) => a.id === accountId)) { setFormError('Pilih rekening yang masih ada dulu.'); return; }
    if (!date) { setFormError('Tanggal transaksi wajib diisi.'); return; }
    setFormError('');
    if (needsPause && !pauseConfirmed) {
      setPauseConfirmed(true);
      return;
    }

    const payload = {
      date,
      amount: numericAmount,
      type,
      category,
      accountId,
      payee: payee.trim(),
      notes: notes.trim() || undefined,
      status: editingTransaction?.status || ('cleared' as const),
    };
    if (editingTransaction && onEditTransaction) {
      onEditTransaction(editingTransaction.id, payload);
    } else {
      onAddTransaction(payload);
    }

    setPayee('');
    setPauseConfirmed(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fadeIn" onClick={onClose}>
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg shadow-2xl flex flex-col max-h-[calc(100dvh-1.5rem)] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="bg-slate-50/80 border-b border-slate-100 px-5 py-4 flex items-center justify-between shrink-0">
          <h3 className="font-bold text-slate-900 text-lg">{editingTransaction ? 'Ubah Transaksi' : 'Catat Transaksi Cepat'}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0" aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-5 py-4 sm:px-6 space-y-3 overflow-y-auto">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1">Jumlah (Rp)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-extrabold text-slate-400">Rp</span>
              <input
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(e) => { setAmount(formatRpInput(e.target.value)); setPauseConfirmed(false); }}
                className="amount-input w-full bg-slate-50 border border-slate-200 rounded-2xl pl-14 pr-4 py-3 text-slate-900 font-mono focus:outline-none focus:bg-white focus:border-[#2563EB]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">Jenis</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as TransactionType)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                <option value="expense">Pengeluaran</option>
                <option value="income">Pemasukan</option>
                {editingTransaction?.type === 'transfer' && <option value="transfer">Transfer Bank</option>}
                {editingTransaction?.type === 'sinking_fund' && <option value="sinking_fund">Tabungan Tujuan</option>}
              </select>
            </div>

          </div>

          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1">Penerima / Deskripsi Transaksi</label>
            <input
              type="text"
              value={payee}
              onChange={(e) => { setPayee(e.target.value); setPauseConfirmed(false); }}
              placeholder="misal: Indomaret, SPBU Pertamina, Gaji Kantor"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">Jenis Anggaran</label>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  const cat = budgetCategories.find((c) => c.name === e.target.value);
                  if (cat?.group === 'Pemasukan') setType('income');
                  else if (type === 'income') setType('expense');
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                {budgetCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">Rekening / Dompet</label>
              <select
                value={accountId}
                onChange={(e) => { setAccountId(e.target.value); setPauseConfirmed(false); }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">Tanggal</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                required
              />
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">Catatan (Opsional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Rincian / keterangan..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2.5">
            <CategoryIcon category={category} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 truncate">{category}</div>
              <div className="text-[13px] text-slate-600 truncate">{accounts.find((a) => a.id === accountId)?.name || 'Dompet'}</div>
            </div>
            <AccountIcon name={accounts.find((a) => a.id === accountId)?.name} />
          </div>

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

          {formError && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700" role="alert">{formError}</div>
          )}

          <div className="sheet-actions sticky bottom-0 bg-white border-t border-slate-100 flex justify-end gap-2.5 pt-3 pb-1 -mx-1 px-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[52px] px-5 py-3 rounded-xl bg-slate-100 text-slate-800 text-base font-semibold hover:bg-slate-200 transition-colors shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[52px] px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-base font-bold shadow-sm shadow-blue-600/20 transition-colors"
            >
              {editingTransaction ? 'Simpan Perubahan' : needsPause && pauseConfirmed ? 'Sudah kupikir, simpan' : needsPause ? 'Periksa dulu' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
