import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ConfirmRequest {
  kind: 'confirm';
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (value: boolean) => void;
}

interface PromptRequest {
  kind: 'prompt';
  title: string;
  message: string;
  placeholder: string;
  defaultValue: string;
  confirmLabel: string;
  cancelLabel: string;
  resolve: (value: string | null) => void;
}

type DialogRequest = ConfirmRequest | PromptRequest;

// Teks dari pemanggil/payload korup tidak dipercaya mentah: objek bisa
// crash render React, teks raksasa tanpa spasi memenuhi layar HP, dan
// karakter bidi/kontrol membalik arah teks. Hanya string, dibersihkan,
// dipotong per code point. Baris baru pesan dialog dipertahankan.
const cleanText = (value: unknown, max: number, fallback = ''): string => {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .trim();
  if (!cleaned) return fallback;
  const chars = Array.from(cleaned);
  return chars.length > max ? chars.slice(0, max).join('') : cleaned;
};

const cleanToastType = (value: unknown): ToastType =>
  value === 'success' || value === 'error' || value === 'warning' ? value : 'info';

const TOAST_EVENT = 'portaluang-admin-toast';
const DIALOG_EVENT = 'portaluang-admin-dialog';
let nextToastId = 1;

export function adminToast(message: string, type: ToastType = 'info') {
  const cleanMessage = cleanText(message, 300);
  if (!cleanMessage) return;
  window.dispatchEvent(new CustomEvent<ToastItem>(TOAST_EVENT, {
    detail: { id: nextToastId++, message: cleanMessage, type: cleanToastType(type) },
  }));
}

export function adminConfirm(
  message: string,
  options: { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean } = {},
): Promise<boolean> {
  const opts = options && typeof options === 'object' ? options : {};
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<DialogRequest>(DIALOG_EVENT, {
      detail: {
        kind: 'confirm',
        title: cleanText(opts.title, 80, 'Konfirmasi'),
        message: cleanText(message, 1000, 'Lanjutkan tindakan ini?'),
        confirmLabel: cleanText(opts.confirmLabel, 40, 'Ya, lanjutkan'),
        cancelLabel: cleanText(opts.cancelLabel, 40, 'Batal'),
        // "false"/0 string-angka korup tidak boleh jadi danger; bawaan
        // tetap danger hanya bila pemanggil tidak menyebutnya.
        danger: opts.danger === undefined ? true : opts.danger === true,
        resolve,
      },
    }));
  });
}

export function adminPrompt(
  message: string,
  options: {
    title?: string;
    placeholder?: string;
    defaultValue?: string;
    confirmLabel?: string;
    cancelLabel?: string;
  } = {},
): Promise<string | null> {
  const opts = options && typeof options === 'object' ? options : {};
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<DialogRequest>(DIALOG_EVENT, {
      detail: {
        kind: 'prompt',
        title: cleanText(opts.title, 80, 'Isi data'),
        message: cleanText(message, 1000, 'Isi data berikut.'),
        placeholder: cleanText(opts.placeholder, 120),
        defaultValue: cleanText(opts.defaultValue, 2000),
        confirmLabel: cleanText(opts.confirmLabel, 40, 'Simpan'),
        cancelLabel: cleanText(opts.cancelLabel, 40, 'Batal'),
        resolve,
      },
    }));
  });
}

const toastStyles: Record<ToastType, string> = {
  success: 'border-emerald-500/40 bg-emerald-950 text-emerald-100',
  error: 'border-rose-500/40 bg-rose-950 text-rose-100',
  warning: 'border-amber-500/40 bg-amber-950 text-amber-100',
  info: 'border-blue-500/40 bg-blue-950 text-blue-100',
};

const ToastIcon: React.FC<{ type: ToastType }> = ({ type }) => {
  if (type === 'success') return <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-400" />;
  if (type === 'error') return <XCircle aria-hidden="true" className="h-5 w-5 shrink-0 text-rose-400" />;
  if (type === 'warning') return <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-400" />;
  return <Info aria-hidden="true" className="h-5 w-5 shrink-0 text-blue-400" />;
};

export const AdminFeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const resolvedRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `admin-feedback-title-${uid}`;
  const messageId = `admin-feedback-message-${uid}`;

  useEffect(() => {
    const onToast = (event: Event) => {
      const raw = (event as CustomEvent<ToastItem>).detail as ToastItem | null;
      const message = cleanText(raw?.message, 300);
      if (!message) return;
      // Id diterbitkan host: id detail duplikat bentrok key React dan
      // timer lama bisa menghapus toast baru.
      const item: ToastItem = { id: nextToastId++, message, type: cleanToastType(raw?.type) };
      setToasts((prev) => [...prev.slice(-3), item]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(item.id);
        setToasts((prev) => prev.filter((toast) => toast.id !== item.id));
      }, 4500);
      toastTimersRef.current.set(item.id, timer);
    };
    const onDialog = (event: Event) => {
      const raw = (event as CustomEvent<DialogRequest>).detail as DialogRequest | null;
      if (!raw || typeof raw !== 'object' || typeof raw.resolve !== 'function') return;
      if (raw.kind !== 'confirm' && raw.kind !== 'prompt') return;
      const request: DialogRequest = raw.kind === 'confirm'
        ? {
            kind: 'confirm',
            title: cleanText(raw.title, 80, 'Konfirmasi'),
            message: cleanText(raw.message, 1000, 'Lanjutkan tindakan ini?'),
            confirmLabel: cleanText(raw.confirmLabel, 40, 'Ya, lanjutkan'),
            cancelLabel: cleanText(raw.cancelLabel, 40, 'Batal'),
            danger: raw.danger === true,
            resolve: raw.resolve,
          }
        : {
            kind: 'prompt',
            title: cleanText(raw.title, 80, 'Isi data'),
            message: cleanText(raw.message, 1000, 'Isi data berikut.'),
            placeholder: cleanText(raw.placeholder, 120),
            defaultValue: cleanText(raw.defaultValue, 2000),
            confirmLabel: cleanText(raw.confirmLabel, 40, 'Simpan'),
            cancelLabel: cleanText(raw.cancelLabel, 40, 'Batal'),
            resolve: raw.resolve,
          };
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) {
        returnFocusRef.current = active;
      }
      resolvedRef.current = false;
      setDialog((current) => {
        if (current?.kind === 'confirm') current.resolve(false);
        if (current?.kind === 'prompt') current.resolve(null);
        return request;
      });
      setPromptValue(request.kind === 'prompt' ? request.defaultValue : '');
    };
    window.addEventListener(TOAST_EVENT, onToast);
    window.addEventListener(DIALOG_EVENT, onDialog);
    const timers = toastTimersRef.current;
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener(DIALOG_EVENT, onDialog);
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const timer = window.setTimeout(() => {
      if (dialog.kind === 'prompt') inputRef.current?.focus();
      else cancelRef.current?.focus();
    }, 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.repeat && !event.isComposing) closeDialog(false);
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!dialogRef.current.contains(document.activeElement)) {
          event.preventDefault(); (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first.focus();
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
    if (dialog.kind === 'confirm') dialog.resolve(confirmed);
    else dialog.resolve(confirmed ? promptValue : null);
    setDialog(null);
    setPromptValue('');
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target && target.isConnected) {
      window.setTimeout(() => { try { target.focus(); } catch { /* abaikan */ } }, 0);
    }
  };

  const dismissToast = (id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <>
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 top-[calc(4.5rem+env(safe-area-inset-top))] z-[120] flex max-h-[45dvh] flex-col items-stretch gap-2 overflow-y-auto sm:left-auto sm:right-5 sm:top-[max(5rem,calc(4.5rem+env(safe-area-inset-top)))] sm:w-[380px]"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-2xl shadow-black/40 ${toastStyles[toast.type]}`}
          >
            <ToastIcon type={toast.type} />
            <p className="min-w-0 flex-1 break-words text-sm font-medium leading-5 [overflow-wrap:anywhere]">{toast.message}</p>
            <button
              type="button"
              aria-label="Tutup pemberitahuan"
              onClick={() => dismissToast(toast.id)}
              className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-current opacity-70 transition motion-reduce:transition-none hover:bg-white/10 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {dialog && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog(false);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={messageId}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-stone-700 bg-stone-900 p-5 text-stone-100 shadow-2xl shadow-black/60 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                dialog.kind === 'confirm' && dialog.danger
                  ? 'bg-rose-500/15 text-rose-400'
                  : 'bg-blue-500/15 text-blue-400'
              }`}>
                {dialog.kind === 'confirm' && dialog.danger
                  ? <AlertTriangle className="h-5 w-5" />
                  : <Info className="h-5 w-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="break-words text-base font-extrabold [overflow-wrap:anywhere]">{dialog.title}</h2>
                <p id={messageId} className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-stone-300 [overflow-wrap:anywhere]">{dialog.message}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => closeDialog(false)}
                className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-stone-400 transition motion-reduce:transition-none hover:bg-stone-800 hover:text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            {dialog.kind === 'prompt' && (
              <input
                ref={inputRef}
                value={promptValue}
                onChange={(event) => setPromptValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing) closeDialog(true);
                }}
                placeholder={dialog.placeholder}
                aria-label={dialog.title}
                className="mt-4 min-h-[48px] w-full rounded-2xl border border-stone-700 bg-stone-950 px-4 text-sm text-stone-100 outline-none placeholder:text-stone-500 focus:border-[#2563EB]"
              />
            )}

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                ref={cancelRef}
                type="button"
                onClick={() => closeDialog(false)}
                className="min-h-[48px] rounded-2xl border border-stone-700 bg-stone-950 px-4 text-sm font-bold text-stone-200 transition hover:bg-stone-800"
              >
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => closeDialog(true)}
                className={`min-h-[48px] rounded-2xl px-4 text-sm font-extrabold transition ${
                  dialog.kind === 'confirm' && dialog.danger
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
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
