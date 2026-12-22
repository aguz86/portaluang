import React, { useState, useEffect } from 'react';
import { X, Calendar, AlertCircle } from 'lucide-react';
import { Transaction } from '../types';

interface ExportDateRangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (startDate: string, endDate: string) => void;
  transactions: Transaction[];
  exportType: 'pdf' | 'csv';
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

  useEffect(() => {
    if (isOpen) {
      // Default to last 30 days or earliest transaction if less
      const today = new Date();
      const start = new Date(today);
      start.setMonth(start.getMonth() - 1);

      let earliestDateStr = start.toISOString().split('T')[0];

      if (transactions.length > 0) {
        const sortedDates = [...transactions].map(t => t.date).sort();
        const earliestTxDate = sortedDates[0];
        // max 1 year ago
        const oneYearAgo = new Date(today);
        oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
        const oneYearAgoStr = oneYearAgo.toISOString().split('T')[0];

        if (earliestTxDate < oneYearAgoStr) {
          earliestDateStr = oneYearAgoStr;
        } else {
          earliestDateStr = earliestTxDate;
        }
      }

      setStartDate(earliestDateStr);
      setEndDate(today.toISOString().split('T')[0]);
      setError('');
    }
  }, [isOpen, transactions]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (!startDate || !endDate) {
      setError('Pilih rentang tanggal.');
      return;
    }
    if (startDate > endDate) {
      setError('Tanggal mulai tidak boleh lebih dari tanggal akhir.');
      return;
    }

    // Check max 1 year range
    const start = new Date(startDate);
    const end = new Date(endDate);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays > 366) {
      setError('Rentang tanggal maksimal 1 tahun (365 hari).');
      return;
    }

    onConfirm(startDate, endDate);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white border border-slate-200/80 rounded-3xl w-full max-w-md shadow-[0_20px_50px_rgba(15,23,42,0.12)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl flex items-center justify-center bg-blue-50 text-[#2563EB]">
              <Calendar className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              {exportType === 'pdf' ? 'Cetak Laporan PDF' : 'Unduh File Google Sheets'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-500 leading-relaxed">
            Pilih rentang tanggal untuk data yang akan diunduh file (maksimal 1 tahun atau sejak akun dibuat).
          </p>

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label htmlFor="exportdaterangemodal-field-1" className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Tanggal Mulai</label>
              <input id="exportdaterangemodal-field-1"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-slate-900 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white transition-all"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="exportdaterangemodal-field-2" className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Tanggal Akhir</label>
              <input id="exportdaterangemodal-field-2"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-slate-900 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white transition-all"
              />
            </div>
          </div>
        </div>

        <div className="sheet-actions px-5 py-4 border-t border-slate-100 bg-slate-50/70 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-2xl text-sm font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shadow-sm bg-[#2563EB] hover:bg-[#1D4ED8] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            <span>{exportType === 'pdf' ? 'Cetak Sekarang' : 'Unduh File CSV'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
