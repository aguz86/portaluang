import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Label tombol konfirmasi; bawaan "Ya, lanjutkan". */
  confirmLabel?: string;
  /** danger = merah (hapus/berisiko), primary = biru (aksi biasa, mis. catat gaji). */
  tone?: 'danger' | 'primary';
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  confirmLabel = 'Ya, lanjutkan',
  tone = 'danger',
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `confirm-modal-title-${uid}`;
  const messageId = `confirm-modal-message-${uid}`;
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  // Setiap dialog baru (buka lagi / judul-pesan berganti) mulai bersih dan
  // fokus jatuh ke tombol aman "Batal", bukan tertinggal di belakang modal.
  useEffect(() => {
    if (!isOpen) return;
    busyRef.current = false;
    setBusy(false);
    cancelRef.current?.focus();
  }, [isOpen, title, message]);

  if (!isOpen) return null;

  const primary = tone === 'primary';

  const handleConfirm = () => {
    // Klik ganda / Enter beruntun di HP lambat tidak boleh menjalankan
    // aksi hapus dua kali sebelum modal sempat tertutup.
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      onConfirm();
    } catch {
      // Aksi gagal: modal tetap terbuka agar pengguna bisa coba lagi
      // atau batal, bukan tertutup seolah berhasil.
      busyRef.current = false;
      setBusy(false);
      return;
    }
    onCancel();
  };

  const handleCancel = () => {
    if (busyRef.current) return;
    onCancel();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn motion-reduce:animate-none">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto flex flex-col"
      >
        <div className="p-6 flex flex-col items-center text-center space-y-3">
          <div aria-hidden="true" className={`w-12 h-12 rounded-full border flex items-center justify-center ${primary ? 'bg-blue-50 border-blue-200' : 'bg-rose-50 border-rose-200'}`}>
            <AlertTriangle className={`w-6 h-6 ${primary ? 'text-[#2563EB]' : 'text-rose-600'}`} />
          </div>
          <h3 id={titleId} className="text-lg font-bold text-slate-900 break-words [overflow-wrap:anywhere] max-w-full">{title}</h3>
          <p id={messageId} className="text-sm text-slate-600 break-words [overflow-wrap:anywhere] max-w-full">{message}</p>
        </div>
        <div className="sheet-actions p-4 bg-slate-50 border-t border-slate-100 flex gap-3">
          <button
            ref={cancelRef}
            type="button"
            data-modal-close
            disabled={busy}
            onClick={handleCancel}
            className="flex-1 min-h-[48px] py-2.5 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-100 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`flex-1 min-h-[48px] py-2.5 px-4 rounded-xl text-white text-sm font-bold transition-colors shadow-sm disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${primary ? 'bg-[#2563EB] hover:bg-[#1D4ED8] focus-visible:ring-[#2563EB]' : 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
