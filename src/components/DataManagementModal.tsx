import React, { useEffect, useId, useRef } from 'react';
import { X, FileText, Database, UploadCloud, Download } from 'lucide-react';

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAction: (action: 'print_pdf' | 'backup_local' | 'backup_drive' | 'restore_drive' | 'import_local') => void;
}

export const DataManagementModal: React.FC<DataManagementModalProps> = ({ isOpen, onClose, onAction }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const descId = useId();

  useEffect(() => {
    if (!isOpen) return;
    busyRef.current = false;
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.repeat || e.isComposing || busyRef.current) return;
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Klik/Enter kedua di tick yang sama tidak boleh memicu aksi dua kali
  // (cadangan/pulihkan dobel). Aksi pertama menang sampai modal dibuka lagi.
  const runAction = (action: Parameters<DataManagementModalProps['onAction']>[0]) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      onAction(action);
    } catch {
      busyRef.current = false;
    }
  };
  const safeClose = () => {
    if (!busyRef.current) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-fadeIn motion-reduce:animate-none"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) safeClose();
      }}
    >
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Pengelolaan Data dan Unduh File" aria-describedby={descId} className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-y-auto max-h-[calc(100dvh-2rem)]">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900">Pengelolaan Data &amp; Unduh File</h2>
          <button
            type="button"
            onClick={safeClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p id={descId} className="text-sm text-slate-600 leading-relaxed break-words">
            Pilih cara unduh file atau membuat cadangan data kamu. File cadangan terenkripsi menggunakan PIN untuk menjaga privasi finansial kamu.
          </p>

          <div className="grid gap-2.5">
            <button
              type="button"
              onClick={() => runAction('print_pdf')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <FileText aria-hidden="true" className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="block font-bold text-slate-900 text-sm break-words">Cetak PDF Laporan</span>
                <span className="block text-xs text-slate-500 mt-0.5 break-words">Format rapi siap cetak ke PDF (tanpa PIN)</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => runAction('backup_drive')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <UploadCloud aria-hidden="true" className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="block font-bold text-slate-900 text-sm break-words">Cadangan ke Google Drive</span>
                <span className="block text-xs text-slate-500 mt-0.5 break-words">Simpan cadangan terenkripsi ke Google Drive</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => runAction('backup_local')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Database aria-hidden="true" className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="block font-bold text-slate-900 text-sm break-words">Unduh Cadangan Lokal</span>
                <span className="block text-xs text-slate-500 mt-0.5 break-words">Simpan file terenkripsi (.json) ke perangkat</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => runAction('restore_drive')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Download aria-hidden="true" className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="block font-bold text-slate-900 text-sm break-words">Pulihkan dari Google Drive</span>
                <span className="block text-xs text-slate-500 mt-0.5 break-words">Pulihkan cadangan dari Google Drive</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => runAction('import_local')}
              className="flex min-h-[44px] items-center gap-3.5 p-3.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] border border-slate-200 bg-slate-50/70 hover:bg-blue-50/50 hover:border-blue-300 transition-all group text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Download aria-hidden="true" className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="block font-bold text-slate-900 text-sm break-words">Pulihkan Data (Masukkan File)</span>
                <span className="block text-xs text-slate-500 mt-0.5 break-words">Pulihkan dari file cadangan lokal (.json)</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
