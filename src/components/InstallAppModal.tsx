import React, { useEffect, useRef } from 'react';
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

interface InstallAppModalProps {
  pwa: PWAInstallState;
  onClose: () => void;
}

export const InstallAppModal: React.FC<InstallAppModalProps> = ({ pwa, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!pwa.showModal) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pwa.showModal, onClose]);
  if (!pwa.showModal) return null;

  const { platform, browser, promptInstall, hasDeferredPrompt } = pwa;

  const handleActionClick = async () => {
    if (platform === 'ios' || (browser === 'safari' && platform !== 'android')) {
      onClose();
      return;
    }
    await promptInstall();
  };

  const getDeviceLabel = () => {
    if (platform === 'ios') return 'iPhone / iPad (iOS)';
    if (platform === 'android') return 'Android';
    return 'Komputer / Laptop';
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="install-app-title">
      {/* Modal Container */}
      <div className="bg-white border border-slate-200/80 rounded-t-[2rem] sm:rounded-3xl max-w-lg w-full max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-[0_20px_50px_rgba(15,23,42,0.16)] relative overflow-hidden" onClick={(e) => e.stopPropagation()}>

        {/* Mobile Pull Bar Indicator */}
        <div className="pt-3 pb-1 flex justify-center sm:hidden shrink-0">
          <div className="w-12 h-1 bg-slate-200 rounded-full" />
        </div>

        {/* Sticky Header */}
        <div className="px-5 sm:px-6 pt-2 sm:pt-5 pb-3.5 border-b border-slate-100 bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] flex items-center justify-center p-1.5 shadow-sm shrink-0">
              <img
                src="/icon.svg"
                alt="Portal Uang"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="install-app-title" className="text-base sm:text-lg font-bold text-slate-900 leading-tight">Pasang Portal Uang</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-[#1D4ED8] border border-blue-200/70 shrink-0">
                  App PWA
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-tight mt-0.5">
                Jalankan layaknya aplikasi native di <b className="text-slate-700">{getDeviceLabel()}</b>
              </p>
            </div>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            data-modal-close
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            aria-label="Tutup modal pasang aplikasi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="overflow-y-auto overscroll-contain flex-1 px-5 sm:px-6 py-4 space-y-4 text-slate-700">

          {/* Key Advantages Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs truncate">Akses 1-Klik</div>
                <div className="text-[11px] text-slate-500 truncate">Layar utama & bilah tugas</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs truncate">Layar Penuh</div>
                <div className="text-[11px] text-slate-500 truncate">Bebas bilah alamat</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs truncate">Super Ringan</div>
                <div className="text-[11px] text-slate-500 truncate">Hemat memori & kuota</div>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-xs truncate">Auto Sinkron</div>
                <div className="text-[11px] text-slate-500 truncate">Tanpa unduh aplikasi</div>
              </div>
            </div>
          </div>

          {/* DEVICE-SPECIFIC STEP GUIDE */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2.5">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                {platform === 'ios' ? (
                  <Smartphone className="w-4 h-4 text-[#2563EB]" />
                ) : platform === 'android' ? (
                  <Smartphone className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Laptop className="w-4 h-4 text-[#2563EB]" />
                )}
                <span>Panduan Pasang {getDeviceLabel()}</span>
              </span>
              <span className="text-[11px] text-slate-500 font-medium">Hanya 3 Detik</span>
            </div>

            {/* iOS Safari Steps */}
            {platform === 'ios' ? (
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-blue-50 text-[#2563EB] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    Buka Safari & ketuk ikon <span className="text-[#2563EB] font-bold inline-flex items-center gap-0.5">Bagikan (Share) <Share2 className="w-3.5 h-3.5 inline" /></span> di bilah bawah layar.
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    Pilih menu <span className="text-indigo-700 font-bold inline-flex items-center gap-0.5">Tambah ke Layar Utama <PlusSquare className="w-3.5 h-3.5 inline" /></span> (Add to Home Screen).
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    3
                  </div>
                  <div className="text-xs leading-relaxed">
                    Ketuk <span className="text-emerald-700 font-bold">Tambah (Add)</span> di kanan atas. Selesai!
                  </div>
                </div>
              </div>
            ) : platform === 'android' ? (
              /* Android Steps */
              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    1
                  </div>
                  <div className="text-xs leading-relaxed">
                    Ketuk tombol <span className="text-emerald-700 font-bold">"Pasang Aplikasi Sekarang"</span> di bawah ini.
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    Atau ketuk menu <b>titik tiga (⋮)</b> di browser Chrome/Edge lalu pilih <span className="text-[#2563EB] font-semibold">"Instal aplikasi"</span> atau <span className="text-[#2563EB] font-semibold">"Tambahkan ke Layar Utama"</span>.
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
                    Klik tombol <span className="text-[#2563EB] font-bold">"Pasang di Komputer"</span> di bawah.
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200/70">
                  <div className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    2
                  </div>
                  <div className="text-xs leading-relaxed">
                    Atau klik ikon install <Download className="w-3.5 h-3.5 inline text-[#2563EB] mx-0.5" /> di ujung kanan bilah alamat peramban kamu.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer Action Bar */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-white shrink-0 space-y-2.5">
          {(platform !== 'ios' && hasDeferredPrompt) ? (
            <button
              onClick={handleActionClick}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>
                {platform === 'android' ? 'Pasang Aplikasi Sekarang' : 'Pasang di Komputer / Laptop'}
              </span>
            </button>
          ) : (
            <button
              onClick={onClose}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Saya Mengerti, Tutup Panduan</span>
            </button>
          )}

          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>100% Ringan & Terverifikasi</span>
            </span>
            <button
              onClick={() => {
                pwa.dismissPrompt();
                onClose();
              }}
              className="hover:text-slate-800 underline py-0.5"
            >
              Ingatkan Nanti
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
