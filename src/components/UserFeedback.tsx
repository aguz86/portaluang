import React, { useEffect, useRef, useState } from 'react';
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

export function userToast(message: string, type: ToastType = 'info') {
  window.dispatchEvent(
    new CustomEvent<ToastItem>(TOAST_EVENT, {
      detail: { id: nextToastId++, message, type },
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
          title: options.title || 'Konfirmasi',
          message,
          confirmLabel: options.confirmLabel || 'Ya, lanjutkan',
          cancelLabel: options.cancelLabel || 'Batal',
          danger: options.danger ?? false,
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
  if (type === 'success') return <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />;
  if (type === 'error') return <XCircle className="h-5 w-5 shrink-0 text-rose-600" />;
  if (type === 'warning') return <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />;
  return <Info className="h-5 w-5 shrink-0 text-sky-600" />;
};

export const UserFeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<ConfirmRequest | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onToast = (event: Event) => {
      const item = (event as CustomEvent<ToastItem>).detail;
      setToasts((prev) => [...prev.slice(-3), item]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== item.id));
      }, 4500);
    };
    const onConfirm = (event: Event) => {
      const request = (event as CustomEvent<ConfirmRequest>).detail;
      setDialog((current) => {
        if (current) current.resolve(false);
        return request;
      });
    };
    window.addEventListener(TOAST_EVENT, onToast);
    window.addEventListener(CONFIRM_EVENT, onConfirm);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener(CONFIRM_EVENT, onConfirm);
    };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDialog(false);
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
    if (!dialog) return;
    dialog.resolve(confirmed);
    setDialog(null);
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
            <p className="min-w-0 flex-1 text-sm font-medium leading-5">{toast.message}</p>
            <button
              type="button"
              aria-label="Tutup pemberitahuan"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-current opacity-70 transition hover:bg-black/5 hover:opacity-100"
            >
              <X className="h-4 w-4" />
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
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-feedback-title"
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl shadow-slate-900/20 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  dialog.danger ? 'bg-rose-50 text-rose-600' : 'bg-sky-50 text-sky-600'
                }`}
              >
                {dialog.danger ? <AlertTriangle className="h-5 w-5" /> : <Info className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="user-feedback-title" className="text-base font-extrabold">
                  {dialog.title}
                </h2>
                <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-600">{dialog.message}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => closeDialog(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                ref={cancelRef}
                type="button"
                onClick={() => closeDialog(false)}
                className="min-h-[48px] rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
              >
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => closeDialog(true)}
                className={`min-h-[48px] rounded-2xl px-4 text-sm font-extrabold text-white transition ${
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
