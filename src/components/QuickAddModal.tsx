import React, { useState } from 'react';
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

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  accounts,
  budgetCategories,
  onAddTransaction,
}) => {
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('50.000');
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState(budgetCategories[0]?.name || 'Kebutuhan Dapur & Rumah');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [date, setDate] = useState(jakartaTodayStr());
  const [notes, setNotes] = useState('');
  const [pauseConfirmed, setPauseConfirmed] = useState(false);

  if (!isOpen) return null;

  const numericAmount = parseRpInput(amount) || 0;
  const selectedBudget = budgetCategories.find((c) => c.name === category);
  const isLargeExpense = type === 'expense' && numericAmount >= 500000;
  const exceedsCategoryPlan = type === 'expense' && !!selectedBudget && selectedBudget.planned > 0 && numericAmount > selectedBudget.planned;
  const needsPause = isLargeExpense || exceedsCategoryPlan;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payee.trim()) return;
    if (needsPause && !pauseConfirmed) {
      setPauseConfirmed(true);
      return;
    }

    onAddTransaction({
      date,
      amount: parseRpInput(amount) || 0,
      type,
      category,
      accountId: accountId || accounts[0]?.id || 'acc-1',
      payee: payee.trim(),
      notes: notes.trim() || undefined,
      status: 'cleared',
    });

    setPayee('');
    setPauseConfirmed(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-base">Catat Transaksi Cepat</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0" aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-600 block mb-1.5">Jumlah (Rp)</label>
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
              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Jenis</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as TransactionType)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                <option value="expense">Pengeluaran</option>
                <option value="income">Pemasukan</option>
                <option value="transfer">Transfer Bank</option>
                <option value="sinking_fund">Tabungan / Sinking Fund</option>
              </select>
            </div>

          </div>

          <div>
            <label className="text-xs font-semibold text-slate-600 block mb-1.5">Penerima / Deskripsi Transaksi</label>
            <input
              type="text"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              placeholder="misal: Indomaret, SPBU Pertamina, Gaji Kantor"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Pos Anggaran</label>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  const cat = budgetCategories.find((c) => c.name === e.target.value);
                  if (cat?.group === 'Pemasukan') setType('income');
                  else if (type === 'income') setType('expense');
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                {budgetCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Rekening / Dompet</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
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
              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Tanggal</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                required
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Catatan (Opsional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Rincian / keterangan..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2.5">
            <CategoryIcon category={category} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-900 truncate">{category}</div>
              <div className="text-[11px] text-slate-500 truncate">{accounts.find((a) => a.id === accountId)?.name || 'Dompet'}</div>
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

          <div className="sheet-actions flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-sm shadow-blue-600/20 transition-colors"
            >
              {needsPause && pauseConfirmed ? 'Sudah kupikir, simpan' : needsPause ? 'Periksa dulu' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
