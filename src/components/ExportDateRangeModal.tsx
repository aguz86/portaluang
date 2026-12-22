import React, { useState, useEffect, useId, useRef } from 'react';
import { X, Calendar, AlertCircle } from 'lucide-react';
import { Transaction } from '../types';

interface ExportDateRangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (startDate: string, endDate: string) => void | Promise<void>;
  transactions: Transaction[];
  exportType: 'pdf' | 'csv';
}

/** Tanggal hari ini zona Asia/Jakarta (YYYY-MM-DD); UTC dini hari WIB masih kemarin. */
function jakartaToday(): string {
  try {
    // formatToParts: urutan en-CA tidak dijamin YYYY-MM-DD di semua engine.
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const get = (t: string) => parts.find((x) => x.type === t)?.value || '';
    const ymd = `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}`;
    if (isValidYmd(ymd)) return ymd;
  } catch { /* jatuh ke UTC */ }
  return new Date().toISOString().slice(0, 10);
}

function foldDigits(value: string): string {
  return value.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (c) => {
    const cp = c.codePointAt(0) || 48;
    const bases = [0x0660, 0x06F0, 0x0966, 0x09E6, 0x0E50];
    const base = bases.find((b) => cp >= b && cp <= b + 9) || 48;
    return String(cp - base);
  });
}

/** Tanggal transaksi bentuk impor: ISO, DD/MM/YYYY, epoch detik/ms, digit non-Latin. */
export function transactionYmd(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e11 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      try {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
        const get = (t: string) => parts.find((x) => x.type === t)?.value || '';
        const ymd = `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}`;
        if (isValidYmd(ymd)) return ymd;
      } catch { /* abaikan */ }
    }
    return '';
  }
  if (typeof raw !== 'string') return '';
  const text = foldDigits(raw).trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
  if (iso) {
    const ymd = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    return isValidYmd(ymd) ? ymd : '';
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T ].*)?$/.exec(text);
  if (dmy) {
    const ymd = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    return isValidYmd(ymd) ? ymd : '';
  }
  if (/^\d{10,13}$/.test(text)) return transactionYmd(Number(text));
  return '';
}

function isEnglish(): boolean {
  try {
    const lang = document.documentElement.lang || localStorage.getItem('portaluang_language') || '';
    return /^en\b/i.test(lang.normalize('NFKC').trim());
  } catch { return false; }
}

/** YYYY-MM-DD yang benar-benar ada di kalender (2026-02-31 ditolak). */
export function isValidYmd(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  dt.setUTCHours(0, 0, 0, 0);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Geser bulan pada YMD, hari dijepit ke akhir bulan tujuan (31 Mar -1 bln = 28/29 Feb, bukan 3 Mar). */
export function shiftMonthsYmd(ymd: string, deltaMonths: number): string {
  if (!isValidYmd(ymd) || !Number.isFinite(deltaMonths)) return isValidYmd(ymd) ? ymd : '';
  deltaMonths = Math.trunc(deltaMonths);
  const y = Number(ymd.slice(0, 4)); const mo = Number(ymd.slice(5, 7)); const d = Number(ymd.slice(8, 10));
  const total = (y * 12 + (mo - 1)) + deltaMonths;
  const ny = Math.floor(total / 12); const nmo = (total % 12) + 1;
  const lastDate = new Date(0); lastDate.setUTCFullYear(ny, nmo, 0);
  const lastDay = lastDate.getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${String(ny).padStart(4, '0')}-${String(nmo).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

export function diffDaysYmd(start: string, end: string): number {
  if (!isValidYmd(start) || !isValidYmd(end)) return NaN;
  const toMs = (v: string) => { const d = new Date(0); d.setUTCFullYear(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10))); d.setUTCHours(0, 0, 0, 0); return d.getTime(); };
  return Math.round((toMs(end) - toMs(start)) / 86400000);
}

/** Rentang bawaan: transaksi sah paling awal (maks 1 tahun, tidak lewat hari ini) s.d. hari ini Jakarta. */
export function defaultExportRange(transactions: unknown, today: string): { startDate: string; endDate: string } {
  if (!isValidYmd(today)) today = jakartaToday();
  const oneYearAgo = shiftMonthsYmd(today, -12);
  let startDate = shiftMonthsYmd(today, -1);
  if (Array.isArray(transactions)) {
    let earliest: string | null = null;
    for (const t of transactions) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) continue;
      const ymd = transactionYmd((t as { date?: unknown }).date);
      if (ymd && (earliest === null || ymd < earliest)) earliest = ymd;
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
  const endInputRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const [errorNonce, setErrorNonce] = useState(0);
  const en = isEnglish();
  const isPdf = exportType === 'pdf';
  const today = jakartaToday();
  const showError = (msg: string) => { setError(msg); setErrorNonce((n) => n + 1); };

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
      try { restoreRef.current = document.activeElement as HTMLElement | null; } catch { restoreRef.current = null; }
      startInputRef.current?.focus();
    }
    if (!isOpen && wasOpenRef.current) {
      const el = restoreRef.current; restoreRef.current = null;
      if (el && el.isConnected) { try { el.focus(); } catch { /* abaikan */ } }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.repeat || e.isComposing) return;
        e.preventDefault();
        if (!busyRef.current) onClose();
      } else if (e.key === 'Tab') {
        const root = (e.target as HTMLElement | null)?.closest?.('[role="dialog"]');
        const items = root ? Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')) : [];
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? items[idx <= 0 ? items.length - 1 : idx - 1] : items[idx === items.length - 1 || idx < 0 ? 0 : idx + 1];
        e.preventDefault(); next.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (busyRef.current) return;
    if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
      showError(en ? 'Choose a valid date range.' : 'Pilih rentang tanggal yang sah.');
      return;
    }
    if (startDate > endDate) {
      showError(en ? 'Start date cannot be after end date.' : 'Tanggal mulai tidak boleh lebih dari tanggal akhir.');
      return;
    }
    if (endDate > today) {
      showError(en ? 'End date cannot be in the future.' : 'Tanggal akhir tidak boleh di masa depan.');
      return;
    }
    if (diffDaysYmd(startDate, endDate) > 366) {
      showError(en ? 'Date range is at most 1 year.' : 'Rentang tanggal maksimal 1 tahun.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm(startDate, endDate);
    } catch {
      busyRef.current = false;
      setBusy(false);
      showError(en ? 'Export failed. Please try again.' : 'Ekspor gagal dibuat. Coba lagi.');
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
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) handleClose(); }} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-busy={busy} aria-labelledby={titleId} className="bg-white border border-slate-200/80 rounded-3xl w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-[0_20px_50px_rgba(15,23,42,0.12)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div aria-hidden="true" className="w-9 h-9 shrink-0 rounded-2xl flex items-center justify-center bg-blue-50 text-[#2563EB]">
              <Calendar className="w-4 h-4" />
            </div>
            <h2 id={titleId} className="text-base font-bold text-slate-900 break-words">
              {isPdf ? (en ? 'Print PDF Report' : 'Cetak Laporan PDF') : (en ? 'Download Google Sheets File' : 'Unduh File Google Sheets')}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="min-w-[44px] min-h-[44px] shrink-0 grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label={en ? 'Close' : 'Tutup'}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-500 leading-relaxed">
            {en ? 'Choose a date range for the exported data (at most 1 year, or since your account was created).' : 'Pilih rentang tanggal untuk data yang akan diunduh file (maksimal 1 tahun atau sejak akun dibuat).'}
          </p>

          {error && (
            <div key={errorNonce} role="alert" className="flex items-start gap-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="break-words [overflow-wrap:anywhere]">{error}</p>
            </div>
          )}

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3.5">
            <div className="space-y-1.5 min-w-0">
              <label htmlFor={startId} className="text-xs font-bold text-slate-500 uppercase tracking-wider block">{en ? 'Start Date' : 'Tanggal Mulai'}</label>
              <input id={startId}
                ref={startInputRef}
                type="date"
                value={startDate}
                max={isValidYmd(endDate) && endDate < today ? endDate : today}
                disabled={busy}
                onChange={(e) => { setStartDate(e.target.value); setError(''); }}
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <label htmlFor={endId} className="text-xs font-bold text-slate-500 uppercase tracking-wider block">{en ? 'End Date' : 'Tanggal Akhir'}</label>
              <input id={endId}
                ref={endInputRef}
                type="date"
                max={today}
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
            ref={closeRef}
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="min-h-[44px] px-4 py-2.5 rounded-2xl text-sm font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-colors whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            {en ? 'Cancel' : 'Batal'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shadow-sm bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            <span>{busy ? (en ? 'Exporting…' : 'Mengekspor…') : isPdf ? (en ? 'Print Now' : 'Cetak Sekarang') : (en ? 'Download CSV File' : 'Unduh File CSV')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
