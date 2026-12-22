import React, { useEffect, useState } from 'react';
import { Account, Bill, formatRupiah } from '../types';
import { formatRpInput, parseRpInput } from '../utils/format';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  Zap,
  AlertTriangle,
  RotateCcw,
  Pencil,
  X,
} from 'lucide-react';

interface BillsViewProps {
  bills: Bill[];
  accounts: Account[];
  onTogglePaid: (billId: string) => void;
  onRefundPaid: (billId: string) => void;
  onAddBill: (bill: Omit<Bill, 'id'>) => void;
  onUpdateBill: (billId: string, patch: Partial<Bill>) => void;
  onDeleteBill: (billId: string) => void;
}

export const BillsView: React.FC<BillsViewProps> = ({
  bills,
  accounts,
  onTogglePaid,
  onRefundPaid,
  onAddBill,
  onUpdateBill,
  onDeleteBill,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('250.000');
  const [dueDate, setDueDate] = useState('15');
  const [category, setCategory] = useState('Listrik, Air & Internet');
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [autoPay, setAutoPay] = useState(true);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  useEffect(() => {
    if (!accounts.some((a) => a.id === accountId)) setAccountId(accounts[0]?.id || '');
  }, [accounts, accountId]);

  const totalBillAmount = bills.reduce((sum, b) => sum + b.amount, 0);
  const totalPaidAmount = bills.filter((b) => b.isPaid).reduce((sum, b) => sum + b.amount, 0);
  const percentPaid = totalBillAmount > 0 ? Math.round((totalPaidAmount / totalBillAmount) * 100) : 0;

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const firstOffset = (new Date(now.getFullYear(), now.getMonth(), 1).getDay() + 6) % 7; // Senin dulu
  const clampDay = (d: number) => Math.min(Math.max(1, d || 1), daysInMonth);
  const billsByDay = new Map<number, Bill[]>();
  bills.forEach((b) => { const d = clampDay(b.dueDate); billsByDay.set(d, [...(billsByDay.get(d) || []), b]); });
  const sortedBills = [...bills]
    .filter((b) => selectedDay === null || clampDay(b.dueDate) === selectedDay)
    .sort((a, b) => a.dueDate - b.dueDate);
  const monthLabel = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

  const openEditBill = (bill: Bill) => {
    setEditingBill(bill);
    setName(bill.name);
    setAmount(formatRpInput(bill.amount));
    setDueDate(String(bill.dueDate));
    setCategory(bill.category || 'Listrik, Air & Internet');
    setAccountId(bill.accountId);
    setAutoPay(Boolean(bill.autoPay));
    setIsAdding(true);
  };

  const closeBillForm = () => {
    setIsAdding(false);
    setEditingBill(null);
  };

  const handleCreateBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || (parseRpInput(amount) || 0) <= 0) return;
    const chosenAccountId = accounts.some((a) => a.id === accountId) ? accountId : accounts[0]?.id;
    if (!chosenAccountId) return;
    const payload = {
      name: name.trim(),
      amount: parseRpInput(amount),
      dueDate: Math.min(31, Math.max(1, parseInt(dueDate, 10) || 1)),
      category: category.trim() || 'Listrik, Air & Internet',
      accountId: chosenAccountId,
      autoPay,
    };
    if (editingBill) {
      onUpdateBill(editingBill.id, payload);
    } else {
      onAddBill({ ...payload, isPaid: false, recurringFrequency: 'monthly' });
    }
    setName('');
    closeBillForm();
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header & Progress */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <CalendarDays className="w-5 h-5 text-[#2563EB]" />
              <h2 className="text-xl font-bold text-slate-900">Tagihan Bulanan</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Pantau tagihan rutin kamu. Menandai tagihan sebagai lunas akan otomatis mencatat transaksi ke rekening pilihan.
            </p>
          </div>

          <button
            type="button"
            onClick={() => { setEditingBill(null); setName(''); setAmount('250.000'); setDueDate('15'); setCategory('Listrik, Air & Internet'); setAutoPay(true); setIsAdding(!isAdding); }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Tambah Tagihan</span>
          </button>
        </div>

        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-slate-600 font-semibold">
              Terbayar {formatRupiah(totalPaidAmount)} dari {formatRupiah(totalBillAmount)}
            </span>
            <span className="text-[#2563EB] font-bold">{percentPaid}% Lunas</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#2563EB] rounded-full transition-all duration-500"
              style={{ width: `${percentPaid}%` }}
            />
          </div>
        </div>
      </div>

      {/* Add Bill Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form
            onSubmit={handleCreateBill}
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">{editingBill ? 'Ubah Tagihan' : 'Tambah Tagihan Rutin'}</h3>
              <button
                type="button"
                onClick={closeBillForm}
                aria-label="Tutup"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor="bill-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Tagihan</label>
                <input id="bill-field-1"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="misal: Indihome, BPJS Kesehatan, PLN"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal (Rp)</label>
                <input id="bill-field-2"
                  type="text"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(formatRpInput(e.target.value))}
                  placeholder="250.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Tanggal Jatuh Tempo (1-31)
                </label>
                <input id="bill-field-3"
                  type="number"
                  min="1"
                  max="31"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-field-4" className="text-xs font-semibold text-slate-600 block mb-1.5">Kategori</label>
                <input id="bill-field-4"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="misal: Listrik, Air & Internet"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="bill-field-5" className="text-xs font-semibold text-slate-600 block mb-1.5">Sumber Rekening</label>
                <select id="bill-field-5"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-4 pt-1">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPay}
                  onChange={(e) => setAutoPay(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Debet Otomatis (Auto-Debet)</span>
              </label>

              <div className="sheet-actions flex gap-3">
                <button
                  type="button"
                  onClick={closeBillForm}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!name.trim() || parseRpInput(amount) <= 0}
                  className="flex-1 min-h-[44px] py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {editingBill ? 'Simpan Perubahan' : 'Simpan Tagihan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Kalender Tagihan */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 text-base capitalize">Kalender · {monthLabel}</h3>
          {selectedDay !== null && (
            <button type="button" onClick={() => setSelectedDay(null)} className="min-h-[44px] px-3 rounded-xl bg-blue-50 text-[#1D4ED8] text-xs font-bold">
              Tampilkan semua tagihan
            </button>
          )}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500" aria-hidden="true">
          {['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map((d) => <div key={d} className="py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label={`Kalender tagihan ${monthLabel}`}>
          {Array.from({ length: firstOffset }).map((_, i) => <div key={`x${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
            const dayBills = billsByDay.get(day) || [];
            const unpaid = dayBills.filter((b) => !b.isPaid);
            const overdue = unpaid.length > 0 && day < now.getDate();
            const isToday = day === now.getDate();
            return (
              <button key={day} type="button" aria-pressed={selectedDay === day}
                aria-label={`Tanggal ${day}${dayBills.length ? `, ${dayBills.length} tagihan: ${dayBills.map((b) => b.name).join(', ')}` : ', tidak ada tagihan'}`}
                onClick={() => setSelectedDay(selectedDay === day ? null : day)}
                className={`min-h-[44px] rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-0.5 transition-colors ${selectedDay === day ? 'bg-[#2563EB] text-white' : isToday ? 'bg-blue-50 text-[#1D4ED8] ring-1 ring-[#2563EB]' : 'text-slate-700 hover:bg-slate-50'}`}>
                <span>{day}</span>
                {dayBills.length > 0 && (
                  <span className="flex gap-0.5" aria-hidden="true">
                    {dayBills.slice(0, 3).map((b) => (
                      <span key={b.id} className={`w-1.5 h-1.5 rounded-full ${selectedDay === day ? 'bg-white' : b.isPaid ? 'bg-emerald-500' : overdue ? 'bg-rose-500' : 'bg-[#2563EB]'}`} />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-500">Ketuk tanggal untuk menyaring tagihan hari itu. Titik biru belum lunas, hijau lunas, merah telat.</p>
        {selectedDay !== null && sortedBills.length === 0 && (
          <p className="text-xs font-semibold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">Tidak ada tagihan tanggal {selectedDay}. Ketuk “Tampilkan semua tagihan” untuk kembali.</p>
        )}
      </div>

      {/* Bill Matrix Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {sortedBills.map((bill) => {
          const accName = accounts.find((a) => a.id === bill.accountId)?.name || 'Rekening tidak ditemukan';

          const today = new Date();
          const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
          const dueMidnight = new Date(today.getFullYear(), today.getMonth(), Math.min(bill.dueDate, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()));
          const diffTime = dueMidnight.getTime() - todayMidnight.getTime();
          const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
          const isOverdue = !bill.isPaid && diffDays < 0;
          const lateDays = Math.abs(diffDays);
          const isDueToday = !bill.isPaid && diffDays === 0;

          return (
            <div
              key={bill.id}
              className={`p-5 rounded-3xl border transition-all space-y-4 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.03)] ${
                bill.isPaid
                  ? 'border-slate-200/70 opacity-85'
                  : isOverdue
                  ? 'border-rose-300'
                  : isDueToday
                  ? 'border-blue-300'
                  : 'border-slate-200/80 hover:border-blue-300'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs px-2.5 py-0.5 rounded-lg bg-blue-50 text-[#2563EB] font-bold">
                      Tgl {bill.dueDate}
                    </span>
                    {isOverdue && (
                      <span className="text-[10px] uppercase font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200 flex items-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5" /> Telat {lateDays} hr
                      </span>
                    )}
                    {isDueToday && (
                      <span className="text-[10px] uppercase font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" /> Hari Ini
                      </span>
                    )}
                    {bill.autoPay && (
                      <span className="text-[10px] uppercase font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Zap className="w-2.5 h-2.5 text-[#2563EB]" /> Auto
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-slate-900 text-base mt-2 truncate">{bill.name}</h3>
                  <p className="text-xs text-slate-500 truncate">
                    {bill.category} · {accName}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
                    {formatRupiah(bill.amount)}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                {bill.isPaid ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Lunas & Selesai</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditBill(bill)}
                        className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                        title="Ubah Tagihan"
                        aria-label={`Ubah tagihan ${bill.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBill(bill.id)}
                        className="min-w-[44px] min-h-[44px] text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                        title="Hapus Tagihan"
                        aria-label={`Hapus tagihan ${bill.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRefundPaid(bill.id)}
                      className="w-full min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors"
                      title="Batalkan pelunasan tagihan dan kembalikan dana ke rekening sumber"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>Batalkan (Refund Saldo)</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onTogglePaid(bill.id)}
                      className={`flex-1 min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                        isOverdue
                          ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
                          : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20'
                      }`}
                    >
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>Tandai Lunas</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditBill(bill)}
                      className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                      title="Ubah Tagihan"
                      aria-label={`Ubah tagihan ${bill.name}`}
                      >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteBill(bill.id)}
                      className="min-w-[44px] min-h-[44px] text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                      title="Hapus Tagihan"
                      aria-label={`Hapus tagihan ${bill.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
