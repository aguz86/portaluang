import React, { useState, useEffect, useId, useRef } from 'react';
import { X, Calendar, AlertCircle } from 'lucide-react';
import { Transaction } from '../types';

interface ExportDateRangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (startDate: string, endDate: string) => void;
  transactions: Transaction[];
  exportType: 'pdf' | 'csv';
}

/** Tanggal hari ini zona Asia/Jakarta (YYYY-MM-DD); UTC dini hari WIB masih kemarin. */
function jakartaToday(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
  } catch { /* jatuh ke UTC */ }
  return new Date().toISOString().slice(0, 10);
}

/** YYYY-MM-DD yang benar-benar ada di kalender (2026-02-31 ditolak). */
export function isValidYmd(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Geser bulan pada YMD, hari dijepit ke akhir bulan tujuan (31 Mar -1 bln = 28/29 Feb, bukan 3 Mar). */
export function shiftMonthsYmd(ymd: string, deltaMonths: number): string {
  const y = Number(ymd.slice(0, 4)); const mo = Number(ymd.slice(5, 7)); const d = Number(ymd.slice(8, 10));
  const total = (y * 12 + (mo - 1)) + deltaMonths;
  const ny = Math.floor(total / 12); const nmo = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nmo, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${String(ny).padStart(4, '0')}-${String(nmo).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

export function diffDaysYmd(start: string, end: string): number {
  const ms = Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)))
    - Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)));
  return Math.round(ms / 86400000);
}

/** Rentang bawaan: transaksi sah paling awal (maks 1 tahun, tidak lewat hari ini) s.d. hari ini Jakarta. */
export function defaultExportRange(transactions: unknown, today: string): { startDate: string; endDate: string } {
  const oneYearAgo = shiftMonthsYmd(today, -12);
  let startDate = shiftMonthsYmd(today, -1);
  if (Array.isArray(transactions)) {
    let earliest: string | null = null;
    for (const t of transactions) {
      const raw = (t as { date?: unknown } | null)?.date;
      const ymd = typeof raw === 'string' ? raw.slice(0, 10) : '';
      if (isValidYmd(ymd) && (earliest === null || ymd < earliest)) earliest = ymd;
    }
    if (earliest !== null) {
      startDate = earliest < oneYearAgo ? oneYearAgo : (earliest > today ? today : earliest);
    }
  }
  return { startDate, endDate: today };
}

export const ExportDateRangeModal: React.FC<ExportDateRangeModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  transactions,
  exportType
}) => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `export-range-title-${uid}`;
  const startId = `export-range-start-${uid}`;
  const endId = `export-range-end-${uid}`;
  const startInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    // Hanya saat modal baru dibuka. Polling realtime mengganti identitas
    // array transactions; itu tidak boleh mereset tanggal yang sedang dipilih.
    if (isOpen && !wasOpenRef.current) {
      const range = defaultExportRange(transactionsRef.current, jakartaToday());
      setStartDate(range.startDate);
      setEndDate(range.endDate);
      setError('');
      busyRef.current = false;
      setBusy(false);
      startInputRef.current?.focus();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (busyRef.current) return;
    if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
      setError('Pilih rentang tanggal yang sah.');
      return;
    }
    if (startDate > endDate) {
      setError('Tanggal mulai tidak boleh lebih dari tanggal akhir.');
      return;
    }
    if (diffDaysYmd(startDate, endDate) > 366) {
      setError('Rentang tanggal maksimal 1 tahun.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      onConfirm(startDate, endDate);
    } catch {
      busyRef.current = false;
      setBusy(false);
      setError('Ekspor gagal dibuat. Coba lagi.');
      return;
    }
    onClose();
  };

  const handleClose = () => {
    if (busyRef.current) return;
    onClose();
  };

  const inputClass = 'w-full min-w-0 min-h-[44px] bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-slate-900 text-base sm:text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white transition-all disabled:opacity-60';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="bg-white border border-slate-200/80 rounded-3xl w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-[0_20px_50px_rgba(15,23,42,0.12)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div aria-hidden="true" className="w-9 h-9 shrink-0 rounded-2xl flex items-center justify-center bg-blue-50 text-[#2563EB]">
              <Calendar className="w-4 h-4" />
            </div>
            <h2 id={titleId} className="text-base font-bold text-slate-900 break-words">
              {exportType === 'pdf' ? 'Cetak Laporan PDF' : 'Unduh File Google Sheets'}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="min-w-[44px] min-h-[44px] shrink-0 grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-500 leading-relaxed">
            Pilih rentang tanggal untuk data yang akan diunduh file (maksimal 1 tahun atau sejak akun dibuat).
          </p>

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="break-words [overflow-wrap:anywhere]">{error}</p>
            </div>
          )}

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3.5">
            <div className="space-y-1.5 min-w-0">
              <label htmlFor={startId} className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Tanggal Mulai</label>
              <input id={startId}
                ref={startInputRef}
                type="date"
                value={startDate}
                max={isValidYmd(endDate) ? endDate : undefined}
                disabled={busy}
                onChange={(e) => { setStartDate(e.target.value); setError(''); }}
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <label htmlFor={endId} className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Tanggal Akhir</label>
              <input id={endId}
                type="date"
                value={endDate}
                min={isValidYmd(startDate) ? startDate : undefined}
                disabled={busy}
                onChange={(e) => { setEndDate(e.target.value); setError(''); }}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        <div className="sheet-actions px-5 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="min-h-[44px] px-4 py-2.5 rounded-2xl text-sm font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-colors whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shadow-sm bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            <span>{exportType === 'pdf' ? 'Cetak Sekarang' : 'Unduh File CSV'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
