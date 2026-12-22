/**
 * Auto-detect device terpusat Portal Uang (Sam, 2026-12-22 14:04 WIB).
 *
 * Prinsip: layout mengikuti VIEWPORT + pointer + orientasi, bukan merek
 * perangkat. Jendela PC yang disempitkan, tablet, HP lipat, dan HP kecil
 * semua mendapat layout yang sama rapinya. Hasil deteksi ditulis sebagai
 * atribut data-* di <html> + CSS variable, supaya CSS (index.css bagian
 * "device-system") dan komponen mana pun bisa menyesuaikan tanpa
 * mengulang matchMedia sendiri-sendiri.
 *
 * Kelas lebar (CSS px):
 *   fold        < 360   HP lipat tertutup / HP sangat kecil
 *   phone       360-429 HP umum (360px Samsung S10 Sam masuk sini)
 *   phone-lg    430-599 HP besar / fold terbuka portrait
 *   tablet      600-1023 tablet portrait & landscape kecil, fold terbuka
 *   laptop      1024-1439 laptop / tablet landscape besar
 *   desktop     1440-1919 desktop
 *   desktop-xl  >= 1920 desktop lebar
 * Landscape pendek (tinggi <= 500, lebar > tinggi): HP landscape —
 * header/bottom-nav dirampingkan agar konten tidak tertutup.
 */

export type DeviceClass =
  | 'fold'
  | 'phone'
  | 'phone-lg'
  | 'tablet'
  | 'laptop'
  | 'desktop'
  | 'desktop-xl';

export type PointerKind = 'coarse' | 'fine' | 'mixed';
export type Orientation = 'portrait' | 'landscape';

export interface DeviceInfo {
  deviceClass: DeviceClass;
  /** phone/fold = 'phone', tablet = 'tablet', laptop+ = 'desktop' */
  formFactor: 'phone' | 'tablet' | 'desktop';
  pointer: PointerKind;
  hover: boolean;
  orientation: Orientation;
  /** Landscape dengan tinggi pendek (HP diputar): chrome harus ramping. */
  shortLandscape: boolean;
  width: number;
  height: number;
  /** devicePixelRatio dibulatkan 2 desimal. */
  dpr: number;
}

export function classifyWidth(width: number): DeviceClass {
  if (!Number.isFinite(width) || width < 360) return 'fold';
  if (width < 430) return 'phone';
  if (width < 600) return 'phone-lg';
  if (width < 1024) return 'tablet';
  if (width < 1440) return 'laptop';
  if (width < 1920) return 'desktop';
  return 'desktop-xl';
}

export function formFactorOf(deviceClass: DeviceClass): DeviceInfo['formFactor'] {
  if (deviceClass === 'tablet') return 'tablet';
  if (deviceClass === 'laptop' || deviceClass === 'desktop' || deviceClass === 'desktop-xl') {
    return 'desktop';
  }
  return 'phone';
}

export interface DeviceSignals {
  width: number;
  height: number;
  /** Ukuran layar fisik (CSS px) bila ada: orientasi HP/tablet tidak
   *  boleh berbalik hanya karena keyboard layar terbuka. */
  screenWidth?: number;
  screenHeight?: number;
  coarsePointer: boolean;
  finePointer: boolean;
  anyCoarsePointer: boolean;
  anyFinePointer: boolean;
  hover: boolean;
  dpr: number;
}

/** Murni, tanpa DOM: gampang diuji unit untuk semua ukuran perangkat. */
export function classifyDevice(s: DeviceSignals): DeviceInfo {
  // floor, bukan round: selaras media query min-width CSS. Lebar
  // 1023,6px adalah tablet di CSS, jangan jadi laptop di JS.
  const width = Math.max(0, Math.floor(s.width) || 0);
  const height = Math.max(0, Math.floor(s.height) || 0);
  const deviceClass = classifyWidth(width);
  // Orientasi perangkat sentuh mengikuti layar fisik: keyboard layar
  // menyusutkan tinggi viewport sampai di bawah lebar dan dulu
  // membalik portrait jadi landscape + shortLandscape selagi mengetik.
  // Pointer halus (jendela PC disempitkan) tetap mengikuti jendela.
  const sw = Math.floor(s.screenWidth || 0);
  const sh = Math.floor(s.screenHeight || 0);
  const useScreen =
    (s.coarsePointer || s.anyCoarsePointer) && sw > 0 && sh > 0;
  const orientation: Orientation =
    (useScreen ? sw > sh : width > height) ? 'landscape' : 'portrait';
  const pointer: PointerKind =
    s.anyCoarsePointer && s.anyFinePointer
      ? 'mixed'
      : s.coarsePointer || s.anyCoarsePointer
        ? 'coarse'
        : 'fine';
  return {
    deviceClass,
    formFactor: formFactorOf(deviceClass),
    pointer,
    hover: Boolean(s.hover),
    orientation,
    shortLandscape: orientation === 'landscape' && height <= 500,
    width,
    height,
    dpr: Math.round(Math.min(5, Math.max(0.1, Number.isFinite(s.dpr) && s.dpr > 0 ? s.dpr : 1)) * 100) / 100,
  };
}

function readSignals(): DeviceSignals {
  const mq = (q: string) => {
    try {
      return window.matchMedia(q).matches;
    } catch {
      return false;
    }
  };
  return {
    // Layout viewport (innerWidth/innerHeight), BUKAN visualViewport:
    // pinch-zoom menyusutkan visualViewport sehingga kelas perangkat
    // dulu jatuh ke fold/phone dan layout melompat selagi zoom.
    // Keyboard layar juga tidak boleh mengubah kelas/orientasi.
    width: window.innerWidth,
    height: window.innerHeight,
    screenWidth: window.screen?.width,
    screenHeight: window.screen?.height,
    coarsePointer: mq('(pointer: coarse)'),
    finePointer: mq('(pointer: fine)'),
    anyCoarsePointer: mq('(any-pointer: coarse)'),
    anyFinePointer: mq('(any-pointer: fine)'),
    hover: mq('(hover: hover)'),
    dpr: window.devicePixelRatio || 1,
  };
}

let current: DeviceInfo | null = null;
const listeners = new Set<(info: DeviceInfo) => void>();

const FALLBACK_SIGNALS: DeviceSignals = {
  width: 1280,
  height: 800,
  coarsePointer: false,
  finePointer: true,
  anyCoarsePointer: false,
  anyFinePointer: true,
  hover: true,
  dpr: 1,
};

export function getDeviceInfo(): DeviceInfo {
  if (!current) {
    current = classifyDevice(
      typeof window === 'undefined' ? FALLBACK_SIGNALS : readSignals(),
    );
  }
  return current;
}

export function subscribeDevice(fn: (info: DeviceInfo) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function applyToDom(info: DeviceInfo) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.deviceClass = info.deviceClass;
  root.dataset.formFactor = info.formFactor;
  root.dataset.pointer = info.pointer;
  root.dataset.hover = info.hover ? 'true' : 'false';
  root.dataset.orientation = info.orientation;
  root.dataset.shortLandscape = info.shortLandscape ? 'true' : 'false';
  root.style.setProperty('--pu-vw', `${info.width}px`);
  root.style.setProperty('--pu-vh', `${info.height}px`);
}

let started = false;

/**
 * Pasang deteksi sekali di awal (main.tsx, sebelum render pertama)
 * agar layout pertama sudah benar tanpa lompat. Resize/orientasi/
 * keyboard diperbarui lewat rAF, tidak membanjiri render.
 */
export function initDeviceDetection(): DeviceInfo {
  if (typeof window === 'undefined') return getDeviceInfo();
  const first = classifyDevice(readSignals());
  current = first;
  applyToDom(first);
  if (started) return first;
  started = true;

  let raf = 0;
  const update = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const next = classifyDevice(readSignals());
      const prev = current;
      current = next;
      applyToDom(next);
      const changed =
        !prev ||
        prev.deviceClass !== next.deviceClass ||
        prev.formFactor !== next.formFactor ||
        prev.pointer !== next.pointer ||
        prev.orientation !== next.orientation ||
        prev.shortLandscape !== next.shortLandscape;
      if (changed) {
        // Satu pendengar rusak tidak boleh mematikan pendengar lain.
        listeners.forEach((fn) => {
          try {
            fn(next);
          } catch {
            /* abaikan */
          }
        });
      }
    });
  };

  window.addEventListener('resize', update, { passive: true });
  window.addEventListener('orientationchange', update, { passive: true });
  // visualViewport sengaja TIDAK didengar: pinch-zoom & keyboard layar
  // mengubahnya tanpa mengubah layout viewport.
  // Pointer bisa berubah (mouse dicolok/dicabut, mode desktop browser).
  for (const q of [
    '(pointer: coarse)',
    '(pointer: fine)',
    '(any-pointer: coarse)',
    '(any-pointer: fine)',
    '(hover: hover)',
    '(hover: none)',
  ]) {
    try {
      window.matchMedia(q).addEventListener('change', update);
    } catch {
      /* browser lama: resize tetap menutupi */
    }
  }
  return first;
}
