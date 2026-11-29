import { formatDateToDDMMYYYY_HHMM } from '../utils/format';
import React, { useRef, useState } from 'react';
import { X, Download, Upload, RotateCcw, ShieldCheck, CheckCircle2, FileSpreadsheet, Printer } from 'lucide-react';

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  fullData: any;
  onImportData: (importedData: any) => void;
  onResetData: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  fullData,
  onImportData,
  onResetData,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(fullData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Portal Uang_Backup_${formatDateToDDMMYYYY_HHMM()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();

    setSuccessMsg('Full JSON backup berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleExportCSV = () => {
    const txs = fullData.transactions || [];
    const headers = ['Tanggal', 'Penerima/Keterangan', 'Kategori', 'Rekening ID', 'Jumlah (IDR)', 'Jenis', 'Status', 'Catatan'];
    const rows = txs.map((t: any) =>
      [
        t.date,
        `"${(t.payee || '').replace(/"/g, '""')}"`,
        `"${(t.category || '').replace(/"/g, '""')}"`,
        `"${t.accountId || ''}"`,
        t.amount,
        t.type,
        t.status,
        `"${(t.notes || '').replace(/"/g, '""')}"`,
      ].join(',')
    );

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Portal Uang_SemuaTransaksi_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setSuccessMsg('File CSV Google Sheets berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handlePrint = () => {
    import('../utils/pdfGenerator').then(({ generatePDF }) => {
      generatePDF('main-app-container', `Portal Uang_Backup_Report_${formatDateToDDMMYYYY_HHMM()}.pdf`);
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    if (e.target.files && e.target.files[0]) {
      fileReader.readAsText(e.target.files[0], 'UTF-8');
      fileReader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          if (parsed.accounts && parsed.transactions) {
            onImportData(parsed);
            setSuccessMsg('Backup berhasil dipulihkan!');
            setTimeout(() => {
              setSuccessMsg(null);
              onClose();
            }, 1500);
          } else {
            alert('Struktur file backup tidak valid.');
          }
        } catch {
          alert('Gagal membaca file JSON.');
        }
      };
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
            <h3 className="font-bold text-slate-900 text-base">Backup &amp; Manajemen Data</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            Portal Uang menyimpan data Kamu secara aman di cloud &amp; browser. Kamu tetap bisa mengunduh cadangan file secara berkala di sini.
          </p>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleExportJSON}
              className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor Backup Lengkap (.JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="w-full py-3 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-2 border border-emerald-200 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Ekspor Format Google Sheets (.CSV)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>Cetak / Simpan Laporan PDF</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-[#2563EB]" />
              <span>Pulihkan Backup (.JSON)</span>
            </button>
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".json" className="hidden" />

            <button
              type="button"
              onClick={() => {
                onResetData();
                onClose();
              }}
              className="w-full py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center justify-center gap-2 border border-rose-200 transition-colors mt-3"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Hapus &amp; Reset Semua Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
