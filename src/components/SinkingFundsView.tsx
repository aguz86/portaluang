import React, { useState } from 'react';
import { SinkingFund, Account, formatRupiah } from '../types';
import { formatRpInput, parseRpInput } from '../utils/format';
import { Target, Plus, Trash2, ArrowUpRight, ArrowDownLeft, Calendar, Pencil, X } from 'lucide-react';

interface SinkingFundsViewProps {
  sinkingFunds: SinkingFund[];
  accounts: Account[];
  onAddSinkingFund: (fund: Omit<SinkingFund, 'id'>) => void;
  onUpdateSinkingFund: (id: string, patch: Partial<SinkingFund>) => void;
  onDeposit: (id: string, amount: number, accountId: string) => void;
  onWithdraw: (id: string, amount: number, accountId: string) => void;
  onDeleteSinkingFund: (id: string) => void;
}

export const SinkingFundsView: React.FC<SinkingFundsViewProps> = ({
  sinkingFunds,
  accounts,
  onAddSinkingFund,
  onUpdateSinkingFund,
  onDeposit,
  onWithdraw,
  onDeleteSinkingFund,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [selectedFundForAction, setSelectedFundForAction] = useState<{
    id: string;
    mode: 'deposit' | 'withdraw';
  } | null>(null);
  const [actionAmount, setActionAmount] = useState('500.000');
  const [selectedAccountId, setSelectedAccountId] = useState('');

  const assetAccounts = accounts.filter((a) => a.category === 'asset');

  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('15.000.000');
  const [currentAmount, setCurrentAmount] = useState('3.500.000');
  const [targetDate, setTargetDate] = useState('2027-03-01');
  const [category, setCategory] = useState('Dana Tabungan Terencana');
  const [editingFund, setEditingFund] = useState<SinkingFund | null>(null);

  const totalSaved = sinkingFunds.reduce((sum, f) => sum + f.currentAmount, 0);
  const totalTarget = sinkingFunds.reduce((sum, f) => sum + f.targetAmount, 0);
  const overallPercent = totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 100) : 0;

  const openEditFund = (fund: SinkingFund) => {
    setEditingFund(fund);
    setName(fund.name);
    setTargetAmount(formatRpInput(fund.targetAmount));
    setCurrentAmount(formatRpInput(fund.currentAmount));
    setTargetDate(fund.targetDate);
    setCategory(fund.category || 'Dana Tabungan Terencana');
    setIsAdding(true);
  };

  const closeFundForm = () => {
    setIsAdding(false);
    setEditingFund(null);
  };

  const handleCreateFund = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const tAmt = parseRpInput(targetAmount) || 0;
    const cAmt = parseRpInput(currentAmount) || 0;
    if (tAmt <= 0 || cAmt < 0 || !targetDate) return;

    const months = Math.max(1, Math.round((new Date(targetDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30)));
    const monthlyContrib = Math.max(0, Math.round((tAmt - cAmt) / months));
    const payload = {
      name: name.trim(),
      targetAmount: tAmt,
      currentAmount: cAmt,
      targetDate,
      category: category.trim() || 'Dana Tabungan Terencana',
      monthlyContrib,
    };
    if (editingFund) onUpdateSinkingFund(editingFund.id, payload);
    else onAddSinkingFund(payload);

    setName('');
    closeFundForm();
  };

  const handleExecuteAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFundForAction || !selectedAccountId) return;
    const amt = parseRpInput(actionAmount) || 0;
    if (amt <= 0) return;

    let finalAmount = amt;
    const account = accounts.find((a) => a.id === selectedAccountId);
    const fund = sinkingFunds.find((f) => f.id === selectedFundForAction.id);

    if (selectedFundForAction.mode === 'deposit' && account) {
      if (finalAmount > account.balance) finalAmount = account.balance;
    } else if (selectedFundForAction.mode === 'withdraw' && fund) {
      if (finalAmount > fund.currentAmount) finalAmount = fund.currentAmount;
    }

    if (finalAmount <= 0) return;
    if (selectedFundForAction.mode === 'deposit') {
      onDeposit(selectedFundForAction.id, finalAmount, selectedAccountId);
    } else {
      onWithdraw(selectedFundForAction.id, finalAmount, selectedAccountId);
    }

    setSelectedFundForAction(null);
    setActionAmount('500.000');
    setSelectedAccountId('');
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Target className="w-5 h-5 text-[#2563EB]" />
              <h2 className="text-xl font-bold text-slate-900">Target Tabungan (Sinking Fund)</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Cegah lonjakan pengeluaran besar (Mudik, Pajak Kendaraan, Kurban, Liburan) dengan mencicil dana target secara terencana.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsAdding(!isAdding)}
            className="px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Buat Target Tabungan</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Total Dana Terkumpul</span>
            <div className="text-xl font-extrabold text-[#2563EB] font-mono tabular-nums mt-1">
              {formatRupiah(totalSaved)}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Total Target Pos</span>
            <div className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatRupiah(totalTarget)}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Persentase Capaian</span>
            <div className="text-xl font-extrabold text-emerald-600 font-mono tabular-nums mt-1">
              {overallPercent}% Terkumpul
            </div>
          </div>
        </div>
      </div>

      {/* Add Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form
            onSubmit={handleCreateFund}
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">{editingFund ? 'Ubah Target Tabungan' : 'Buat Target Tabungan Baru'}</h3>
              <button
                type="button"
                onClick={closeFundForm}
                aria-label="Tutup"
                className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor="sf-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Target Pos</label>
                <input id="sf-field-1"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="misal: Mudik Lebaran, Pajak Mobil"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="sf-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Target Nominal (Rp)</label>
                <input id="sf-field-2"
                  type="text"
                  inputMode="numeric"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(formatRpInput(e.target.value))}
                  placeholder="15.000.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="sf-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Saldo Terkumpul Saat Ini (Rp)
                </label>
                <input id="sf-field-3"
                  type="text"
                  inputMode="numeric"
                  value={currentAmount}
                  onChange={(e) => setCurrentAmount(formatRpInput(e.target.value))}
                  placeholder="3.500.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="sf-field-4" className="text-xs font-semibold text-slate-600 block mb-1.5">Target Tanggal Terkumpul</label>
                <input id="sf-field-4"
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="sf-field-5" className="text-xs font-semibold text-slate-600 block mb-1.5">Kategori</label>
                <input id="sf-field-5"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="misal: Dana Tabungan Terencana"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="sheet-actions flex gap-3 pt-2">
              <button
                type="button"
                onClick={closeFundForm}
                className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm"
              >
                {editingFund ? 'Simpan Perubahan' : 'Simpan Target'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deposit / Withdraw Modal */}
      {selectedFundForAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form
            onSubmit={handleExecuteAction}
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">
                {selectedFundForAction.mode === 'deposit'
                  ? 'Setor Dana ke Tabungan'
                  : 'Tarik Dana dari Tabungan'}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedFundForAction(null)}
                aria-label="Tutup"
                className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor="sf-field-6" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Pilih Rekening {selectedFundForAction.mode === 'deposit' ? 'Sumber' : 'Tujuan'}
                </label>
                <select id="sf-field-6"
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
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
                <label htmlFor="sf-field-7" className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal (Rp)</label>
                <input id="sf-field-7"
                  type="text"
                  inputMode="numeric"
                  value={actionAmount}
                  onChange={(e) => setActionAmount(formatRpInput(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 font-mono font-bold focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                  autoFocus
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  *Nominal dibatasi otomatis sesuai saldo maksimal yang tersedia.
                </p>
              </div>
              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedFundForAction(null)}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`flex-1 py-3 px-4 rounded-xl text-sm font-bold text-white transition-colors shadow-sm ${
                    selectedFundForAction.mode === 'deposit'
                      ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Konfirmasi {selectedFundForAction.mode === 'deposit' ? 'Setoran' : 'Penarikan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Goal Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {sinkingFunds.map((fund) => {
          const percent = fund.targetAmount > 0
            ? Math.max(0, Math.min(Math.round((fund.currentAmount / fund.targetAmount) * 100), 100))
            : 0;

          return (
            <div
              key={fund.id}
              className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 transition-all"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase font-bold text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-full">
                    {fund.category}
                  </span>
                  <h3 className="text-lg font-bold text-slate-900 mt-2 truncate">{fund.name}</h3>
                  {fund.notes && <p className="text-xs text-slate-500 mt-0.5">{fund.notes}</p>}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditFund(fund)}
                  className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                  title="Ubah Target Tabungan"
                  aria-label={`Ubah target ${fund.name}`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSinkingFund(fund.id)}
                  className="w-11 h-11 min-w-11 min-h-11 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                  title="Hapus Pos Target"
                  aria-label={`Hapus pos target ${fund.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between font-mono tabular-nums gap-2">
                <div className="min-w-0">
                  <span className="text-2xl font-extrabold text-slate-900">{formatRupiah(fund.currentAmount)}</span>
                  <span className="text-slate-500 text-xs ml-1.5">/ {formatRupiah(fund.targetAmount)}</span>
                </div>
                <div className="text-[#2563EB] font-bold text-base shrink-0">{percent}%</div>
              </div>

              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Kemajuan ${fund.name} ${percent}%`}>
                <div
                  className="h-full bg-[#2563EB] rounded-full transition-all duration-500"
                  style={{ width: `${percent}%` }}
                />
              </div>

              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3 flex flex-wrap items-center justify-between text-xs text-slate-600 gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Target: {fund.targetDate}</span>
                </div>
                <div>
                  Setoran Saran:{' '}
                  <span className="text-[#2563EB] font-mono font-bold tabular-nums">
                    {formatRupiah(fund.monthlyContrib)}/bln
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedFundForAction({ id: fund.id, mode: 'deposit' })}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm shadow-blue-600/15"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Setor</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedFundForAction({ id: fund.id, mode: 'withdraw' })}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>Tarik</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
