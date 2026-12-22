import React from 'react';
import { Download, X } from 'lucide-react';
import { PWAInstallState } from '../hooks/usePWAInstall';
import { useLanguage } from '../i18n';

interface InstallAppBannerProps {
  pwa: PWAInstallState;
}

export const InstallAppBanner: React.FC<InstallAppBannerProps> = ({ pwa }) => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  const [busy, setBusy] = React.useState(false);
  const [iconError, setIconError] = React.useState(false);
  // Guard sinkron: state busy belum tentu ter-render saat klik/Enter
  // kedua datang di tick yang sama di HP lambat.
  const busyRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const { shouldShowBanner, isStandalone, isInstalled, platform, promptInstall, dismissPrompt, setShowModal } = pwa;

  if (!shouldShowBanner || isStandalone || isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (busyRef.current) return;
    if (platform === 'ios') {
      setShowModal(true);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await promptInstall();
      if (result === 'manual_guide' && mountedRef.current) {
        setShowModal(true);
      }
    } catch {
      if (mountedRef.current) setShowModal(true);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  // Platform 'other' (belum terdeteksi/tidak dikenal) jangan diklaim Desktop.
  const deviceLabel = platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : platform === 'desktop' ? 'Desktop' : (en ? 'this device' : 'perangkat ini');

  return (
    <div role="region" aria-label={en ? 'Install the Portal Uang app' : 'Pasang aplikasi Portal Uang'} className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-[calc(6rem+env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] left-[max(0.75rem,env(safe-area-inset-left))] sm:left-auto sm:right-[max(1.5rem,env(safe-area-inset-right))] sm:w-96 z-40 animate-fadeIn motion-reduce:animate-none select-none">
      <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-4 shadow-xl shadow-slate-900/10 relative overflow-hidden">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] border border-blue-200 p-1 flex items-center justify-center shrink-0">
            {iconError ? (
              <Download className="w-6 h-6 text-[#2563EB]" aria-hidden="true" />
            ) : (
              <img
                src="/icon.svg"
                alt="" aria-hidden="true"
                className="w-8 h-8 rounded-xl"
                onError={() => setIconError(true)}
              />
            )}
          </div>

          <div className="flex-1 min-w-0 pr-10">
            <h4 className="text-sm font-bold text-slate-900 break-words">{en ? 'Install the Portal Uang App' : 'Pasang Aplikasi Portal Uang'}</h4>
            <p className="text-[13px] text-slate-500 leading-snug break-words mt-0.5">
              {en ? 'Run full screen without the browser on' : 'Jalankan layar penuh tanpa browser di'} {deviceLabel}.
            </p>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                type="button"
                onClick={handleInstallClick}
                disabled={busy}
                aria-busy={busy}
                className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 motion-reduce:active:scale-100 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busy ? (en ? 'Preparing…' : 'Menyiapkan…') : en ? 'Install Now' : 'Pasang Sekarang'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setShowModal(true)}
                className="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                {en ? 'Guide' : 'Panduan'}
              </button>
              <span role="status" className="sr-only">{busy ? (en ? 'Preparing installation…' : 'Menyiapkan pemasangan…') : ''}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={dismissPrompt}
            className="absolute top-1 right-1 w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-60 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            title={en ? 'Close / Remind me later' : 'Tutup / Ingatkan Nanti'}
            aria-label={en ? 'Close banner' : 'Tutup Banner'}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
