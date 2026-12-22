import React from 'react';
import {
  Download,
  Smartphone,
  X,
  Sparkles,
  Zap,
  Share2,
  PlusSquare,
  CheckCircle2,
  ShieldCheck,
  Layers,
  Laptop
} from 'lucide-react';
import { PWAInstallState } from '../hooks/usePWAInstall';
import { useLanguage } from '../i18n';

interface InstallAppModalProps {
  pwa: PWAInstallState;
  onClose: () => void;
}

export const InstallAppModal: React.FC<InstallAppModalProps> = ({ pwa, onClose }) => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  const [busy, setBusy] = React.useState(false);
  const [iconFailed, setIconFailed] = React.useState(false);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  // Guard sinkron: state busy belum tentu ter-render saat klik/Enter
  // kedua datang di tick yang sama di HP lambat.
  const busyRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  React.useEffect(() => {
    if (!pwa.showModal) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Tahan Escape (repeat) / komposisi IME tidak menutup modal,
        // dan modal tidak ditutup selagi prompt pasang browser terbuka.
        if (e.repeat || e.isComposing || busyRef.current) return;
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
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
      // Fokus kembali ke pemanggil (tombol Panduan), bukan hilang ke body.
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [pwa.showModal, onClose]);

  if (!pwa.showModal) return null;

  const { platform, browser, promptInstall, hasDeferredPrompt } = pwa;

  const handleActionClick = async () => {
    if (busyRef.current) return;
    if (platform === 'ios' || (browser === 'safari' && platform !== 'android')) {
      onClose();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await promptInstall();
    } catch {
      // Panduan manual tetap terbuka agar pengguna bisa pasang sendiri.
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  // Selagi prompt pasang bawaan browser terbuka, tutup/Ingatkan Nanti
  // tidak boleh jalan: modal hilang di belakang prompt dan penanda
  // dismiss 24 jam tertulis walau pemasangan sedang berjalan.
  const requestClose = () => {
    if (busyRef.current) return;
    onClose();
  };

  const getDeviceLabel = () => {
    if (platform === 'ios') return 'iPhone / iPad (iOS)';
    if (platform === 'android') return 'Android';
    if (platform === 'desktop') return en ? 'Computer / Laptop' : 'Komputer / Laptop';
    // Platform belum terdeteksi/tidak dikenal jangan dilabeli komputer
    // (selaras banner pasang publik v34).
    return en ? 'this device' : 'perangkat ini';
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 backdrop-blur-sm" onClick={requestClose} role="dialog" aria-modal="true" aria-labelledby="install-app-title">
      {/* Modal Container */}
      <div ref={panelRef} className="bg-white border border-slate-200/80 rounded-t-[2rem] sm:rounded-3xl max-w-lg w-full max-h-[92dvh] sm:max-h-[85dvh] flex flex-col shadow-[0_20px_50px_rgba(15,23,42,0.16)] relative overflow-hidden" onClick={(e) => e.stopPropagation()}>

        {/* Mobile Pull Bar Indicator */}
        <div className="pt-3 pb-1 flex justify-center sm:hidden shrink-0">
          <div className="w-12 h-1 bg-slate-200 rounded-full" />
        </div>

        {/* Sticky Header */}
        <div className="px-5 sm:px-6 pt-2 sm:pt-5 pb-3.5 border-b border-slate-100 bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] flex items-center justify-center p-1.5 shadow-sm shrink-0">
              {iconFailed ? (
                <Download aria-hidden="true" className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
              ) : (
                <img
                  src="/icon.svg"
                  alt="" aria-hidden="true"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl"
                  onError={() => setIconFailed(true)}
                />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="install-app-title" className="text-base sm:text-lg font-bold text-slate-900 leading-tight break-words">{en ? 'Install Portal Uang' : 'Pasang Portal Uang'}</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-[#1D4ED8] border border-blue-200/70 shrink-0">
                  App PWA
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-tight mt-0.5">
                {en ? 'Run it like a native app on' : 'Jalankan layaknya aplikasi native di'} <b className="text-slate-700">{getDeviceLabel()}</b>
              </p>
            </div>
          </div>

          <button
            ref={closeRef}
            data-modal-close
            type="button"
            onClick={requestClose}
            disabled={busy}
            className="w-11 h-11 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            aria-label={en ? 'Close install app guide' : 'Tutup modal pasang aplikasi'}
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="overflow-y-auto overscroll-contain flex-1 px-5 sm:px-6 py-4 space-y-4 text-slate-700">

          {/* Key Advantages Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Zap aria-hidden="true" className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs break-words">{en ? 'One-tap access' : 'Akses 1-Klik'}</div>
                <div className="text-[11px] text-slate-600 break-words">{en ? 'Home screen & taskbar' : 'Layar utama & bilah tugas'}</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Layers aria-hidden="true" className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs break-words">{en ? 'Full screen' : 'Layar Penuh'}</div>
                <div className="text-[11px] text-slate-600 break-words">{en ? 'No address bar' : 'Bebas bilah alamat'}</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <ShieldCheck aria-hidden="true" className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs break-words">{en ? 'Very light' : 'Super Ringan'}</div>
                <div className="text-[11px] text-slate-600 break-words">{en ? 'Saves memory & data' : 'Hemat memori & kuota'}</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center shrink-0">
                <Sparkles aria-hidden="true" className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs break-words">{en ? 'Auto sync' : 'Auto Sinkron'}</div>
                <div className="text-[11px] text-slate-600 break-words">{en ? 'No app download' : 'Tanpa unduh aplikasi'}</div>
              </div>
            </div>
          </div>

          {/* DEVICE-SPECIFIC STEP GUIDE */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2.5">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                {platform === 'ios' ? (
                  <Smartphone aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                ) : platform === 'android' ? (
                  <Smartphone aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                ) : (
                  <Laptop aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                )}
                <span>{en ? 'Install guide for' : 'Panduan Pasang'} {getDeviceLabel()}</span>
              </span>
              <span className="text-[11px] text-slate-500 font-medium">{en ? 'Takes seconds' : 'Hanya 3 Detik'}</span>
            </div>

            {/* iOS Safari Steps */}
            {platform === 'ios' ? (
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Open Safari and tap the' : 'Buka Safari & ketuk ikon'} <span className="text-[#2563EB] font-bold inline-flex items-center gap-0.5">{en ? 'Share' : 'Bagikan (Share)'} <Share2 aria-hidden="true" className="w-3.5 h-3.5 inline" /></span> {en ? 'icon in the bottom bar.' : 'di bilah bawah layar.'}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#1D4ED8] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Choose' : 'Pilih menu'} <span className="text-[#1D4ED8] font-bold inline-flex items-center gap-0.5">{en ? 'Add to Home Screen' : 'Tambah ke Layar Utama'} <PlusSquare aria-hidden="true" className="w-3.5 h-3.5 inline" /></span>{en ? '.' : ' (Add to Home Screen).'}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    3
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Tap' : 'Ketuk'} <span className="text-[#1D4ED8] font-bold">{en ? 'Add' : 'Tambah (Add)'}</span> {en ? 'at the top right. Done!' : 'di kanan atas. Selesai!'}
                  </div>
                </div>
              </div>
            ) : platform === 'android' ? (
              /* Android Steps */
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Tap the' : 'Ketuk tombol'} <span className="text-[#1D4ED8] font-bold">{en ? '"Install App Now"' : '"Pasang Aplikasi Sekarang"'}</span> {en ? 'button below.' : 'di bawah ini.'}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Or tap the' : 'Atau ketuk menu'} <b>{en ? 'three-dot (⋮) menu' : 'titik tiga (⋮)'}</b> {en ? 'in Chrome/Edge, then choose' : 'di browser Chrome/Edge lalu pilih'} <span className="text-[#2563EB] font-semibold">{en ? '"Install app"' : '"Instal aplikasi"'}</span> {en ? 'or' : 'atau'} <span className="text-[#2563EB] font-semibold">{en ? '"Add to Home Screen"' : '"Tambahkan ke Layar Utama"'}</span>.
                  </div>
                </div>
              </div>
            ) : platform === 'other' ? (
              /* Perangkat belum terdeteksi: jangan janjikan langkah komputer */
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    {hasDeferredPrompt
                      ? (en ? 'Tap the install button below and confirm in your browser prompt.' : 'Ketuk tombol pasang di bawah ini lalu konfirmasi pada prompt browser kamu.')
                      : (en ? 'Open your browser menu and look for "Install app" or "Add to Home Screen".' : 'Buka menu browser kamu lalu cari "Instal aplikasi" atau "Tambahkan ke Layar Utama".')}
                  </div>
                </div>
              </div>
            ) : (
              /* Desktop / Laptop Steps */
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Click the' : 'Klik tombol'} <span className="text-[#2563EB] font-bold">{en ? '"Install on Computer"' : '"Pasang di Komputer"'}</span> {en ? 'button below.' : 'di bawah.'}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    {en ? 'Or click the install icon' : 'Atau klik ikon install'} <Download aria-hidden="true" className="w-3.5 h-3.5 inline text-[#2563EB] mx-0.5" /> {en ? 'at the right end of your browser address bar.' : 'di ujung kanan bilah alamat peramban kamu.'}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer Action Bar */}
        <div className="px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-100 bg-white shrink-0 space-y-2.5">
          <span role="status" className="sr-only">{busy ? (en ? 'Preparing installation…' : 'Menyiapkan pemasangan…') : ''}</span>
          {(platform !== 'ios' && hasDeferredPrompt) ? (
            <button
              type="button"
              onClick={handleActionClick}
              disabled={busy}
              aria-busy={busy}
              className="w-full min-h-[44px] py-3.5 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Download aria-hidden="true" className="w-4 h-4" />
              <span>
                {busy
                  ? (en ? 'Preparing…' : 'Menyiapkan…')
                  : platform === 'android'
                    ? (en ? 'Install App Now' : 'Pasang Aplikasi Sekarang')
                    : platform === 'desktop'
                      ? (en ? 'Install on Computer / Laptop' : 'Pasang di Komputer / Laptop')
                      : (en ? 'Install App' : 'Pasang Aplikasi')}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={requestClose}
              className="w-full min-h-[44px] py-3.5 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <CheckCircle2 aria-hidden="true" className="w-4 h-4" />
              <span>{en ? 'Got it, close guide' : 'Saya Mengerti, Tutup Panduan'}</span>
            </button>
          )}

          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span className="flex items-center gap-1">
              <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{en ? '100% light & verified' : '100% Ringan & Terverifikasi'}</span>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (busyRef.current) return;
                pwa.dismissPrompt();
                onClose();
              }}
              className="hover:text-slate-800 underline min-h-[44px] px-2 -mr-2 rounded-lg disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              {en ? 'Remind me later' : 'Ingatkan Nanti'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
