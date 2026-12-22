import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  /** Label tombol konfirmasi; bawaan "Hapus"/"Delete". */
  confirmLabel?: string;
  /** danger = merah (hapus/berisiko), primary = biru (aksi biasa, mis. catat gaji). */
  tone?: 'danger' | 'primary';
}

export function cleanConfirmText(value: unknown, fallback: string, cap = 500): string {
  if (typeof value !== 'string') return fallback;
  const clean = value.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '').trim();
  if (!clean) return fallback;
  return Array.from(clean).slice(0, cap).join('');
}
function isEnglish(): boolean {
  try {
    const lang = document.documentElement.lang || localStorage.getItem('portaluang_language') || '';
    return /^en\b/i.test(lang.normalize('NFKC').trim());
  } catch { return false; }
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  confirmLabel,
  tone = 'danger',
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `confirm-modal-title-${uid}`;
  const messageId = `confirm-modal-message-${uid}`;
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const restoreRef = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const en = isEnglish();
  const cleanTitle = cleanConfirmText(title, en ? 'Delete this data?' : 'Hapus data ini?', 200);
  const cleanMessage = cleanConfirmText(message, en ? 'This action cannot be undone.' : 'Tindakan ini tidak bisa dibatalkan.');
  const primary = tone === 'primary';
  const cleanConfirmLabel = cleanConfirmText(confirmLabel, en ? 'Delete' : 'Hapus', 60);

  // Hanya transisi buka yang mereset/fokus: judul-pesan berganti di tengah
  // aksi async tidak boleh menghidupkan tombol Hapus untuk klik kedua.
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      busyRef.current = false; setBusy(false);
      try { restoreRef.current = document.activeElement as HTMLElement | null; } catch { restoreRef.current = null; }
      cancelRef.current?.focus();
    }
    if (!isOpen && wasOpenRef.current) {
      busyRef.current = false; setBusy(false);
      const el = restoreRef.current; restoreRef.current = null;
      if (el && el.isConnected) { try { el.focus(); } catch { /* abaikan */ } }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const handleCancel = () => {
    if (busyRef.current) return;
    onCancel();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.repeat || e.isComposing) return;
        e.preventDefault(); handleCancel();
      } else if (e.key === 'Tab') {
        const items = [cancelRef.current, confirmRef.current].filter((el): el is HTMLButtonElement => !!el && !el.disabled);
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.shiftKey ? items[idx <= 0 ? items.length - 1 : idx - 1] : items[idx === items.length - 1 || idx < 0 ? 0 : idx + 1];
        e.preventDefault(); next.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    // Klik ganda / Enter beruntun di HP lambat tidak boleh menjalankan
    // aksi hapus dua kali sebelum modal sempat tertutup.
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } catch {
      // Aksi gagal: modal tetap terbuka agar pengguna bisa coba lagi
      // atau batal, bukan tertutup seolah berhasil.
      busyRef.current = false;
      setBusy(false);
      return;
    }
    onCancel();
  };

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) handleCancel(); }} className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn motion-reduce:animate-none">
      <div role="alertdialog" aria-modal="true" aria-busy={busy} aria-labelledby={titleId} aria-describedby={messageId} className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto flex flex-col">
        <div className="p-6 flex flex-col items-center text-center space-y-3">
          <div aria-hidden="true" className={`w-12 h-12 rounded-full border flex items-center justify-center ${primary ? 'bg-blue-50 border-blue-200' : 'bg-rose-50 border-rose-200'}`}>
            <AlertTriangle className={`w-6 h-6 ${primary ? 'text-[#2563EB]' : 'text-rose-600'}`} />
          </div>
          <h3 id={titleId} className="text-lg font-bold text-slate-900 break-words [overflow-wrap:anywhere] max-w-full">{cleanTitle}</h3>
          <p id={messageId} className="text-sm text-slate-600 break-words [overflow-wrap:anywhere] max-w-full">{cleanMessage}</p>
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
            {en ? 'Cancel' : 'Batal'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`flex-1 min-h-[48px] py-2.5 px-4 rounded-xl text-white text-sm font-bold transition-colors shadow-sm disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${primary ? 'bg-[#2563EB] hover:bg-[#1D4ED8] focus-visible:ring-[#2563EB]' : 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600'}`}
          >
            {busy ? (primary ? (en ? 'Processing…' : 'Memproses…') : (en ? 'Deleting…' : 'Menghapus…')) : cleanConfirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
