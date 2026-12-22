import React, { useEffect, useId, useRef, useState } from 'react';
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

// --- Guard data korup (polling realtime/DB lama): baris rusak tidak crash,
// nominal string tergrup terbaca benar, boolean string "false" tidak truthy.
const cleanText = (v: unknown, cap = 120): string =>
  typeof v === 'string'
    ? Array.from(v.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, cap).join('')
    : '';
const cleanAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.min(Math.max(Math.round(v), 0), 1e15) : 0;
  if (typeof v !== 'string') return 0;
  const t = v.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim().replace(/^(rp|idr)\s*/i, '').replace(/,-$/, '');
  if (!/^\d{1,3}([.,]\d{3})*(,00)?$|^\d+(,00)?$/.test(t)) return 0;
  const n = Number(t.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(/,00$/, ''));
  return Number.isFinite(n) ? Math.min(n, 1e15) : 0;
};
const cleanBool = (v: unknown): boolean => v === true || v === 1 || (typeof v === 'string' && ['true','1','ya','aktif'].includes(v.normalize('NFKC').trim().toLowerCase()));
const cleanDueDay = (v: unknown): number => {
  const t = typeof v === 'string' ? v.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim() : v;
  const n = typeof t === 'number' ? t : typeof t === 'string' && /^\d{1,2}$/.test(t) ? Number(t) : NaN;
  return Number.isFinite(n) ? Math.min(31, Math.max(1, Math.round(n))) : 1;
};
// Hari ini zona Asia/Jakarta (bukan zona perangkat) + tanggal 31 dijepit
// akhir bulan (31 Feb = 28/29 Feb, bukan rollover 3 Mar).
const jakartaToday = (): { y: number; m: number; d: number } => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (t: string) => Number(parts.find((x) => x.type === t)?.value);
    const y = get('year'), m = get('month'), d = get('day');
    if (y > 0 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return { y, m, d };
  } catch { /* jatuh ke tanggal lokal */ }
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
};
const diffDaysToDue = (dueDay: number): number => {
  const t = jakartaToday();
  const lastDay = new Date(Date.UTC(t.y, t.m, 0)).getUTCDate();
  const due = Date.UTC(t.y, t.m - 1, Math.min(dueDay, lastDay));
  return Math.round((due - Date.UTC(t.y, t.m - 1, t.d)) / 86400000);
};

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
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const safeAccounts = (Array.isArray(accounts) ? accounts : [])
    .filter((a: any) => a && typeof a === 'object' && typeof a.id === 'string' && a.id)
    .map((a: any) => ({ id: a.id as string, name: cleanText(a.name) || 'Dompet' }));
  const seenBill = new Set<string>();
  const safeBills = (Array.isArray(bills) ? bills : [])
    .filter((b: any) => {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !b.id || seenBill.has(b.id)) return false;
      seenBill.add(b.id);
      return true;
    })
    .map((b: any) => ({
      id: b.id as string,
      name: cleanText(b.name) || 'Tagihan',
      amount: cleanAmount(b.amount),
      dueDate: cleanDueDay(b.dueDate),
      category: cleanText(b.category) || 'Tagihan Rutin',
      accountId: typeof b.accountId === 'string' ? b.accountId : '',
      isPaid: cleanBool(b.isPaid),
      autoPay: cleanBool(b.autoPay),
    }));

  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('250.000');
  const [dueDate, setDueDate] = useState('15');
  const [category, setCategory] = useState('Listrik, Air & Internet');
  const [editingBill, setEditingBill] = useState<{ id: string } | null>(null);
  const [accountId, setAccountId] = useState(safeAccounts[0]?.id || '');
  const [autoPay, setAutoPay] = useState(true);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const submitGuard = useRef(false);
  const actionGuard = useRef(new Set<string>());

  const closeBillForm = () => {
    setIsAdding(false);
    setEditingBill(null);
    setFormError('');
  };

  useEffect(() => {
    if (accountId && !safeAccounts.some((a) => a.id === accountId)) setAccountId(safeAccounts[0]?.id || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, accountId]);

  useEffect(() => {
    if (!isAdding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !(e as any).isComposing) closeBillForm();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAdding]);

  // Aksi per tagihan anti dobel klik/Enter di tick yang sama (lunas<->refund).
  const runOnce = (key: string, fn: () => void) => {
    if (actionGuard.current.has(key)) return;
    actionGuard.current.add(key);
    try { fn(); } finally { window.setTimeout(() => actionGuard.current.delete(key), 800); }
  };

  const totalBillAmount = safeBills.reduce((sum, b) => sum + b.amount, 0);
  const totalPaidAmount = safeBills.filter((b) => b.isPaid).reduce((sum, b) => sum + b.amount, 0);
  const percentPaid = totalBillAmount > 0
    ? Math.min(100, Math.max(0, Math.round((totalPaidAmount / totalBillAmount) * 100)))
    : 0;

  // Kalender bulan ini zona Asia/Jakarta; tanggal 31 dijepit akhir bulan.
  const jt = jakartaToday();
  const todayDay = jt.d;
  const daysInMonth = new Date(Date.UTC(jt.y, jt.m, 0)).getUTCDate();
  const firstOffset = (new Date(Date.UTC(jt.y, jt.m - 1, 1)).getUTCDay() + 6) % 7; // Senin dulu
  const clampDay = (d: number) => Math.min(Math.max(1, d || 1), daysInMonth);
  const billsByDay = new Map<number, typeof safeBills>();
  safeBills.forEach((b) => { const d = clampDay(b.dueDate); billsByDay.set(d, [...(billsByDay.get(d) || []), b]); });
  const sortedBills = [...safeBills]
    .filter((b) => selectedDay === null || clampDay(b.dueDate) === selectedDay)
    .sort((a, b) => a.dueDate - b.dueDate);
  const monthLabel = new Date(Date.UTC(jt.y, jt.m - 1, 1))
    .toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const openEditBill = (bill: (typeof safeBills)[number]) => {
    setEditingBill({ id: bill.id });
    setName(bill.name);
    setAmount(formatRpInput(bill.amount));
    setDueDate(String(bill.dueDate));
    setCategory(bill.category || 'Listrik, Air & Internet');
    setAccountId(bill.accountId);
    setAutoPay(bill.autoPay);
    setFormError('');
    setIsAdding(true);
  };

  const handleCreateBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitGuard.current) return;
    const cleanName = cleanText(name);
    const nominal = parseRpInput(amount);
    const dueRaw = dueDate.normalize('NFKC').trim();
    const due = /^\d{1,2}$/.test(dueRaw) ? Number(dueRaw) : NaN;
    // Rekening terpilih bisa hilang via polling: wajib masih ada, bukan id basi.
    const targetAccountId = safeAccounts.some((a) => a.id === accountId) ? accountId : safeAccounts[0]?.id;
    if (!/[\p{L}\p{N}]/u.test(cleanName)) { setFormError('Nama tagihan wajib diisi huruf/angka.'); return; }
    if (!Number.isFinite(nominal) || nominal <= 0) { setFormError('Nominal tagihan harus lebih dari Rp0.'); return; }
    if (!Number.isFinite(due) || due < 1 || due > 31) { setFormError('Tanggal jatuh tempo harus 1 sampai 31.'); return; }
    if (!targetAccountId) { setFormError('Belum ada dompet/rekening. Buat dompet dulu agar tagihan tidak yatim.'); return; }
    submitGuard.current = true;
    try {
      const payload = {
        name: cleanName,
        amount: Math.round(nominal),
        dueDate: due,
        category: cleanText(category) || 'Listrik, Air & Internet',
        accountId: targetAccountId,
        autoPay,
      };
      if (editingBill) {
        onUpdateBill(editingBill.id, payload);
      } else {
        onAddBill({ ...payload, isPaid: false, recurringFrequency: 'monthly' });
      }
    } finally {
      window.setTimeout(() => { submitGuard.current = false; }, 800);
    }
    setName('');
    setAmount('250.000');
    setDueDate('15');
    setCategory('Listrik, Air & Internet');
    setAutoPay(true);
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
            onClick={() => { setEditingBill(null); setName(''); setAmount('250.000'); setDueDate('15'); setCategory('Listrik, Air & Internet'); setAutoPay(true); setFormError(''); setIsAdding(!isAdding); }}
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
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={percentPaid} aria-valuemin={0} aria-valuemax={100} aria-label="Persentase tagihan lunas">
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
            className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto"
            role="dialog" aria-modal="true" aria-label={editingBill ? 'Ubah Tagihan' : 'Tambah Tagihan Rutin'} noValidate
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
                <label htmlFor={`${uid}-bill-name`} className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Tagihan</label>
                <input
                  id={`${uid}-bill-name`} maxLength={120} autoComplete="off"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="misal: Indihome, BPJS Kesehatan, PLN"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-bill-amount`} className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal (Rp)</label>
                <input
                  id={`${uid}-bill-amount`} maxLength={19}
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
                <label htmlFor={`${uid}-bill-due`} className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Tanggal Jatuh Tempo (1-31)
                </label>
                <input
                  id={`${uid}-bill-due`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-bill-category`} className="text-xs font-semibold text-slate-600 block mb-1.5">Kategori</label>
                <input
                  id={`${uid}-bill-category`} maxLength={120} autoComplete="off"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="misal: Listrik, Air & Internet"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-bill-account`} className="text-xs font-semibold text-slate-600 block mb-1.5">Sumber Rekening</label>
                <select
                  id={`${uid}-bill-account`}
                  value={safeAccounts.some((a) => a.id === accountId) ? accountId : safeAccounts[0]?.id || ''}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {safeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {formError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{formError}</p>
            )}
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
                  className="flex-1 min-h-[44px] py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm "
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
            const overdue = unpaid.length > 0 && day < todayDay;
            const isToday = day === todayDay;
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
      {safeBills.length === 0 && (
        <p className="rounded-3xl border border-slate-200/80 bg-white p-6 text-center text-sm text-slate-500">
          Belum ada tagihan rutin tercatat. Tekan Tambah Tagihan untuk mencatat listrik, internet, BPJS, dan sejenisnya.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {sortedBills.map((bill) => {
          const accName = safeAccounts.find((a) => a.id === bill.accountId)?.name || 'Rekening tidak ditemukan';

          const diffDays = diffDaysToDue(bill.dueDate);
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
                        onClick={() => confirmDeleteId === bill.id
                          ? runOnce(`del:${bill.id}`, () => { onDeleteBill(bill.id); setConfirmDeleteId(null); })
                          : setConfirmDeleteId(bill.id)}
                        onBlur={() => setConfirmDeleteId((cur) => (cur === bill.id ? null : cur))}
                        className={`w-11 h-11 rounded-xl transition-colors flex items-center justify-center shrink-0 ${confirmDeleteId === bill.id ? 'bg-rose-600 text-white' : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'}`}
                        title={confirmDeleteId === bill.id ? 'Klik lagi untuk yakin hapus' : 'Hapus Tagihan'}
                        aria-label={confirmDeleteId === bill.id ? `Yakin hapus tagihan ${bill.name}? Klik lagi untuk menghapus` : `Hapus tagihan ${bill.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => runOnce(`refund:${bill.id}`, () => onRefundPaid(bill.id))}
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
                      onClick={() => runOnce(`pay:${bill.id}`, () => onTogglePaid(bill.id))}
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
                      onClick={() => confirmDeleteId === bill.id
                        ? runOnce(`del:${bill.id}`, () => { onDeleteBill(bill.id); setConfirmDeleteId(null); })
                        : setConfirmDeleteId(bill.id)}
                      onBlur={() => setConfirmDeleteId((cur) => (cur === bill.id ? null : cur))}
                      className={`w-11 h-11 rounded-xl transition-colors flex items-center justify-center shrink-0 ${confirmDeleteId === bill.id ? 'bg-rose-600 text-white' : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'}`}
                      title={confirmDeleteId === bill.id ? 'Klik lagi untuk yakin hapus' : 'Hapus Tagihan'}
                      aria-label={confirmDeleteId === bill.id ? `Yakin hapus tagihan ${bill.name}? Klik lagi untuk menghapus` : `Hapus tagihan ${bill.name}`}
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
