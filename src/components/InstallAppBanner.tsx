import React from 'react';
import { Download, X } from 'lucide-react';
import { PWAInstallState } from '../hooks/usePWAInstall';

interface InstallAppBannerProps {
  pwa: PWAInstallState;
}

export const InstallAppBanner: React.FC<InstallAppBannerProps> = ({ pwa }) => {
  const { shouldShowBanner, isStandalone, isInstalled, platform, promptInstall, dismissPrompt, setShowModal } = pwa;

  if (!shouldShowBanner || isStandalone || isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (platform === 'ios') {
      setShowModal(true);
    } else {
      const result = await promptInstall();
      if (result === 'manual_guide') {
        setShowModal(true);
      }
    }
  };

  return (
    <div className="fixed bottom-20 lg:bottom-24 right-3 left-3 sm:left-auto sm:right-6 sm:w-96 z-40 animate-fadeIn select-none">
      <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-4 shadow-xl shadow-slate-900/10 relative overflow-hidden">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] border border-blue-200 p-1 flex items-center justify-center shrink-0">
            <img
              src="/icon.svg"
              alt="Portal Uang"
              className="w-8 h-8 rounded-xl"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>

          <div className="flex-1 min-w-0 pr-6">
            <h4 className="text-sm font-bold text-slate-900 break-words">Pasang Aplikasi Portal Uang</h4>
            <p className="text-[13px] text-slate-500 leading-snug break-words mt-0.5">
              Jalankan layar penuh tanpa browser di {platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : 'Desktop'}.
            </p>

            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={handleInstallClick}
                className="px-3.5 py-1.5 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Pasang Sekarang</span>
              </button>

              <button
                onClick={() => setShowModal(true)}
                className="px-3 py-1.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Panduan
              </button>
            </div>
          </div>

          <button
            onClick={dismissPrompt}
            className="absolute top-1 right-1 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            title="Tutup / Ingatkan Nanti"
            aria-label="Tutup Banner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
