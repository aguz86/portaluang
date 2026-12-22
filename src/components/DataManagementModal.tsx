import React from 'react';
import { X, FileText, Database, UploadCloud, Download } from 'lucide-react';

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAction: (action: 'print_pdf' | 'backup_local' | 'backup_drive' | 'restore_drive' | 'import_local') => void;
}

export const DataManagementModal: React.FC<DataManagementModalProps> = ({ isOpen, onClose, onAction }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-label="Pengelolaan Data dan Unduh File" className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-y-auto max-h-[calc(100dvh-2rem)]">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900">Pengelolaan Data &amp; Unduh File</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            Pilih cara unduh file atau membuat cadangan data kamu. File cadangan terenkripsi menggunakan PIN untuk menjaga privasi finansial kamu.
          </p>

          <div className="grid gap-2.5">
            <button
              type="button"
              onClick={() => onAction('print_pdf')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Cetak PDF Laporan</h3>
                <p className="text-xs text-slate-500 mt-0.5">Format rapi siap cetak ke PDF (tanpa PIN)</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onAction('backup_drive')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Cadangan ke Google Drive</h3>
                <p className="text-xs text-slate-500 mt-0.5">Simpan cadangan terenkripsi ke Google Drive</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onAction('backup_local')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Unduh Cadangan Lokal</h3>
                <p className="text-xs text-slate-500 mt-0.5">Simpan file terenkripsi (.json) ke perangkat</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onAction('restore_drive')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Pulihkan dari Google Drive</h3>
                <p className="text-xs text-slate-500 mt-0.5">Pulihkan cadangan dari Google Drive</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onAction('import_local')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Pulihkan Data (Masukkan File)</h3>
                <p className="text-xs text-slate-500 mt-0.5">Pulihkan dari file cadangan lokal (.json)</p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
