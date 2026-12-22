import { useState, useEffect, useCallback, useRef } from 'react';

// localStorage bisa melempar (mode privat/storage penuh): jangan crash dashboard.
const lsGet = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* abaikan */ } };
// Cap waktu rusak/masa depan jangan membungkam banner selamanya.
// parseInt lama menerima "123abc"/hex; digit fullwidth hasil salin-tempel
// juga harus terbaca agar penolakan banner tetap dihormati 24 jam.
const dismissedRecently = (): boolean => {
  const raw = lsGet('auraledger_pwa_dismissed_at');
  if (!raw) return false;
  const clean = raw.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').trim();
  if (!/^\d{1,16}$/.test(clean)) return false;
  const at = Number(clean);
  if (!Number.isFinite(at)) return false;
  const age = Date.now() - at;
  return age >= 0 && age <= 24 * 60 * 60 * 1000;
};

type Platform = 'ios' | 'android' | 'desktop' | 'other';
type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'other';

function detectPlatform(): Platform {
  try {
    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/android/.test(ua)) return 'android';
    return 'desktop';
  } catch { return 'other'; }
}

function detectBrowser(): Browser {
  try {
    const ua = window.navigator.userAgent.toLowerCase();
    // CriOS/FxiOS/EdgiOS (Chrome/Firefox/Edge di iOS) memuat kata "safari":
    // cek token khasnya dulu, kalau tidak panduan pasang salah browser.
    if (/edg(a|ios)?\//.test(ua)) return 'edge';
    if (/fxios|firefox\//.test(ua)) return 'firefox';
    if (/crios|chrome\/|chromium\//.test(ua) && !/opr\/|samsungbrowser/.test(ua)) return 'chrome';
    // Samsung Internet/Opera memuat token chrome+safari tetapi menu
    // pasangnya beda: jangan dilabeli Chrome/Safari, panduan generik.
    if (/safari\//.test(ua) && !/opr\/|samsungbrowser/.test(ua)) return 'safari';
    return 'other';
  } catch { return 'other'; }
}

// 'fullscreen' sengaja tidak ikut: F11 browser biasa juga cocok dan
// akan salah menandai aplikasi terpasang.
const DISPLAY_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'] as const;
function detectStandalone(): boolean {
  try {
    // PWA terpasang bisa berjalan minimal-ui/window-controls-overlay,
    // bukan hanya standalone: sebelumnya banner pasang tetap mengganggu
    // di dalam aplikasi yang sudah terpasang.
    if (DISPLAY_MODES.some((m) => window.matchMedia(`(display-mode: ${m})`).matches)) return true;
    if ((window.navigator as any).standalone === true) return true;
    return document.referrer.startsWith('android-app://');
  } catch { return false; }
}

export interface PWAInstallState {
  isInstallable: boolean;
  isInstalled: boolean;
  isStandalone: boolean;
  platform: Platform;
  browser: Browser;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'manual_guide'>;
  showModal: boolean;
  setShowModal: (show: boolean) => void;
  dismissPrompt: () => void;
  shouldShowBanner: boolean;
  hasDeferredPrompt: boolean;
}

export function usePWAInstall(): PWAInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  // Deteksi sinkron saat render pertama: nilai awal 'other'/false lama
  // membuat label perangkat salah sesaat dan timer banner terpasang
  // walau aplikasi sudah standalone.
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => detectStandalone() || lsGet('auraledger_pwa_installed') === 'true',
  );
  const [showModal, setShowModal] = useState<boolean>(false);
  const [shouldShowBanner, setShouldShowBanner] = useState<boolean>(false);
  const [platform] = useState<Platform>(detectPlatform);
  const [browser] = useState<Browser>(detectBrowser);
  const promptingRef = useRef(false);

  useEffect(() => {
    const standaloneNow = detectStandalone();
    setIsStandalone(standaloneNow);
    if (standaloneNow) setIsInstalled(true);

    // Beralih ke mode aplikasi terpasang tanpa reload harus menyembunyikan
    // banner; sebelumnya tidak ada listener perubahan display-mode.
    const queries = DISPLAY_MODES.map((m) => window.matchMedia(`(display-mode: ${m})`));
    const handleModeChange = () => {
      const now = detectStandalone();
      setIsStandalone(now);
      if (now) {
        setIsInstalled(true);
        setShouldShowBanner(false);
        setShowModal(false);
      }
    };
    queries.forEach((q) => { try { q.addEventListener('change', handleModeChange); } catch { /* browser lama */ } });

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      if (!detectStandalone() && !dismissedRecently()) setShouldShowBanner(true);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShouldShowBanner(false);
      setShowModal(false);
      // Prompt awal dari index.html sudah tidak berlaku; remount hook
      // tidak boleh memakai ulang event sekali pakai yang sudah habis.
      try { (window as any).__deferredInstallPrompt = null; } catch { /* abaikan */ }
      lsSet('auraledger_pwa_installed', 'true');
    };

    const early = (window as any).__deferredInstallPrompt;
    if (early && typeof early.prompt === 'function') handleBeforeInstallPrompt(early);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    // Tab lain memasang/menolak banner: tab ini ikut, jangan tetap menagih.
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'auraledger_pwa_installed' && e.newValue === 'true') {
        setIsInstalled(true);
        setShouldShowBanner(false);
        setShowModal(false);
      }
      if (e.key === 'auraledger_pwa_dismissed_at' && dismissedRecently()) {
        setShouldShowBanner(false);
      }
    };
    window.addEventListener('storage', handleStorage);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const previouslyInstalled = lsGet('auraledger_pwa_installed') === 'true';
    if (!previouslyInstalled && !standaloneNow && !dismissedRecently()) {
      timer = setTimeout(() => {
        // Cek ulang saat timer jalan: pengguna bisa saja baru memasang
        // aplikasi atau menolak banner di tab lain selama 1,5 detik ini.
        if (!detectStandalone() && lsGet('auraledger_pwa_installed') !== 'true' && !dismissedRecently()) {
          setShouldShowBanner(true);
        }
      }, 1500);
    }

    return () => {
      if (timer) clearTimeout(timer);
      queries.forEach((q) => { try { q.removeEventListener('change', handleModeChange); } catch { /* abaikan */ } });
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('storage', handleStorage);
    };
    // Sekali pasang saja: dependensi isStandalone lama memasang ulang
    // listener + timer dan menangani ulang prompt awal tiap perubahan.
  }, []);

  const dismissPrompt = useCallback(() => {
    setShouldShowBanner(false);
    lsSet('auraledger_pwa_dismissed_at', Date.now().toString());
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual_guide'> => {
    if (deferredPrompt) {
      if (promptingRef.current) return 'dismissed';
      promptingRef.current = true;
      try {
        // prompt() bisa mengembalikan promise yang menolak (gestur tidak
        // sah/prompt sudah dipakai): wajib ditunggu agar tidak jadi
        // unhandled rejection dan hasil tidak diklaim sebelum nyata.
        await deferredPrompt.prompt();
        const choiceResult = await deferredPrompt.userChoice;
        try { (window as any).__deferredInstallPrompt = null; } catch { /* abaikan */ }
        if (choiceResult?.outcome === 'accepted') {
          setIsInstalled(true);
          setShouldShowBanner(false);
          setShowModal(false);
          setDeferredPrompt(null);
          lsSet('auraledger_pwa_installed', 'true');
          return 'accepted';
        }
        if (choiceResult?.outcome === 'dismissed') {
          // Prompt browser sekali pakai: buang agar klik berikut buka panduan.
          setDeferredPrompt(null);
          dismissPrompt();
          return 'dismissed';
        }
        // Hasil tidak dikenal/rusak bukan penolakan pengguna: jangan tulis
        // penanda tolak 24 jam, arahkan ke panduan manual.
        setDeferredPrompt(null);
        setShowModal(true);
        return 'manual_guide';
      } catch (err) {
        setDeferredPrompt(null);
        try { (window as any).__deferredInstallPrompt = null; } catch { /* abaikan */ }
        console.error('PWA install prompt error:', err);
        setShowModal(true);
        return 'manual_guide';
      } finally {
        promptingRef.current = false;
      }
    }
    // For iOS Safari or browsers without beforeinstallprompt, open visual guide modal
    setShowModal(true);
    return 'manual_guide';
  }, [deferredPrompt, dismissPrompt]);

  return {
    isInstallable: !isStandalone && !isInstalled,
    isInstalled,
    isStandalone,
    platform,
    browser,
    promptInstall,
    showModal,
    setShowModal,
    dismissPrompt,
    shouldShowBanner: shouldShowBanner && !isStandalone && !isInstalled,
    hasDeferredPrompt: !!deferredPrompt,
  };
}
