import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

// Clean in-app feedback for the member dashboard: toast notifications and a
// promise-based confirmation modal, replacing browser alert()/confirm().
// Mount <UserFeedbackHost /> once in the view that calls userToast/userConfirm.

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (value: boolean) => void;
}

const TOAST_EVENT = 'portaluang-user-toast';
const CONFIRM_EVENT = 'portaluang-user-confirm';
let nextToastId = 1;

// Pesan dari pemanggil/payload rusak tidak boleh merender objek (crash
// React), memenuhi layar HP, atau membalik arah teks. Hanya string,
// karakter kontrol/bidi/format dibuang, dipotong per code point.
const cleanText = (value: unknown, max: number): string => {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '')
    .trim();
  return Array.from(cleaned).slice(0, max).join('');
};
const cleanType = (value: unknown): ToastType =>
  value === 'success' || value === 'error' || value === 'warning' ? value : 'info';

export function userToast(message: string, type: ToastType = 'info') {
  const text = cleanText(message, 300);
  if (!text || typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ToastItem>(TOAST_EVENT, {
      detail: { id: nextToastId++, message: text, type: cleanType(type) },
    }),
  );
}

export function userConfirm(
  message: string,
  options: { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent<ConfirmRequest>(CONFIRM_EVENT, {
        detail: {
          title: cleanText(options.title, 80) || 'Konfirmasi',
          message: cleanText(message, 500),
          confirmLabel: cleanText(options.confirmLabel, 40) || 'Ya, lanjutkan',
          cancelLabel: cleanText(options.cancelLabel, 40) || 'Batal',
          danger: options.danger === true,
          resolve,
        },
      }),
    );
  });
}

const toastStyles: Record<ToastType, string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  error: 'border-rose-200 bg-rose-50 text-rose-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-sky-200 bg-sky-50 text-sky-900',
};

const ToastIcon: React.FC<{ type: ToastType }> = ({ type }) => {
  if (type === 'success') return <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" />;
  if (type === 'error') return <XCircle aria-hidden="true" className="h-5 w-5 shrink-0 text-rose-600" />;
  if (type === 'warning') return <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-600" />;
  return <Info aria-hidden="true" className="h-5 w-5 shrink-0 text-sky-600" />;
};

export const UserFeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<ConfirmRequest | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef(new Map<number, number>());
  const resolvedRef = useRef(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const titleId = `user-feedback-title-${uid}`;
  const messageId = `user-feedback-message-${uid}`;

  const dismissToast = (id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timersRef.current.delete(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    const onToast = (event: Event) => {
      const raw = (event as CustomEvent<Partial<ToastItem>>).detail;
      const message = cleanText(raw?.message, 300);
      if (!message) return;
      const item: ToastItem = { id: nextToastId++, message, type: cleanType(raw?.type) };
      setToasts((prev) => [...prev.slice(-3), item]);
      timersRef.current.set(item.id, window.setTimeout(() => dismissToast(item.id), 4500));
    };
    const onConfirm = (event: Event) => {
      const raw = (event as CustomEvent<Partial<ConfirmRequest>>).detail;
      if (!raw || typeof raw.resolve !== 'function') return;
      const request: ConfirmRequest = {
        title: cleanText(raw.title, 80) || 'Konfirmasi',
        message: cleanText(raw.message, 500),
        confirmLabel: cleanText(raw.confirmLabel, 40) || 'Ya, lanjutkan',
        cancelLabel: cleanText(raw.cancelLabel, 40) || 'Batal',
        danger: raw.danger === true,
        resolve: raw.resolve,
      };
      resolvedRef.current = false;
      restoreFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDialog((current) => {
        if (current) current.resolve(false);
        return request;
      });
    };
    window.addEventListener(TOAST_EVENT, onToast);
    window.addEventListener(CONFIRM_EVENT, onConfirm);
    const timers = timersRef.current;
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener(CONFIRM_EVENT, onConfirm);
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.repeat && !event.isComposing) closeDialog(false);
      if (event.key === 'Tab') {
        // Fokus tidak boleh lolos ke halaman di belakang dialog modal.
        const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled])',
        );
        if (!focusables?.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
    // closeDialog reads the current dialog from state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  const closeDialog = (confirmed: boolean) => {
    if (!dialog || resolvedRef.current) return;
    resolvedRef.current = true;
    dialog.resolve(confirmed);
    setDialog(null);
    restoreFocusRef.current?.focus?.();
    restoreFocusRef.current = null;
  };

  return (
    <>
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[120] flex max-h-[45dvh] flex-col items-stretch gap-2 overflow-y-auto sm:left-auto sm:right-5 sm:bottom-24 sm:w-[380px]"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-xl shadow-slate-900/10 ${toastStyles[toast.type]}`}
          >
            <ToastIcon type={toast.type} />
            <p className="min-w-0 flex-1 break-words text-sm font-medium leading-5 [overflow-wrap:anywhere]">{toast.message}</p>
            <button
              type="button"
              aria-label="Tutup pemberitahuan"
              onClick={() => dismissToast(toast.id)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-current opacity-70 transition hover:bg-black/5 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] motion-reduce:transition-none"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {dialog && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog(false);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={dialog.message ? messageId : undefined}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl shadow-slate-900/20 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  dialog.danger ? 'bg-rose-50 text-rose-600' : 'bg-sky-50 text-sky-600'
                }`}
              >
                {dialog.danger ? <AlertTriangle aria-hidden="true" className="h-5 w-5" /> : <Info aria-hidden="true" className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="break-words text-base font-extrabold [overflow-wrap:anywhere]">
                  {dialog.title}
                </h2>
                {dialog.message && (<p id={messageId} className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">{dialog.message}</p>)}
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => closeDialog(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] motion-reduce:transition-none"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                ref={cancelRef}
                type="button"
                onClick={() => closeDialog(false)}
                className="min-h-[48px] break-words rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] motion-reduce:transition-none [overflow-wrap:anywhere]"
              >
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => closeDialog(true)}
                className={`min-h-[48px] break-words rounded-2xl px-4 text-sm font-extrabold text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 motion-reduce:transition-none [overflow-wrap:anywhere] ${
                  dialog.danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                }`}
              >
                {dialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
