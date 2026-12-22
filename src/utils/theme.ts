import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ThemeMode } from '../types';

export type CuratedThemeId = 'clean' | 'neobrutalism' | 'fintech_light' | 'wealth_elite' | 'fintech_dark' | 'aurora_finance';

export interface ThemeMeta {
  id: CuratedThemeId;
  name: string;
  shortName: string;
  description: string;
  isDark: boolean;
  recommended?: boolean;
  swatches: {
    canvas: string;
    card: string;
    accent: string;
    ink: string;
  };
}

export const CURATED_THEMES: ThemeMeta[] = [
  {
    id: 'clean',
    name: 'Clean',
    shortName: 'Clean',
    description: 'Tema utama: putih bersih, ruang lega, dan paling mudah dibaca',
    isDark: false,
    recommended: true,
    swatches: { canvas: '#F7F8FA', card: '#FFFFFF', accent: '#2563EB', ink: '#0F172A' },
  },
  {
    id: 'neobrutalism',
    name: 'Neobrutalism',
    shortName: 'Brutal',
    description: 'Tema berani: garis tepi tegas, tetap lega dan mudah dibaca',
    isDark: false,
    swatches: { canvas: '#FFF9EC', card: '#FFFFFF', accent: '#2563EB', ink: '#141414' },
  },
  {
    id: 'fintech_light',
    name: 'Slate Mist',
    shortName: 'Slate',
    description: 'Tema biru keabuan sangat muda yang tidak menyilaukan',
    isDark: false,
    swatches: {
      canvas: '#EEF2F7',
      card: '#FFFFFF',
      accent: '#2563EB',
      ink: '#0F172A',
    },
  },
  {
    id: 'wealth_elite',
    name: 'Warm Sand',
    shortName: 'Sand',
    description: 'Tema krem hangat sangat muda yang nyaman di mata',
    isDark: false,
    swatches: {
      canvas: '#F7F3EC',
      card: '#FFFCF7',
      accent: '#0F766E',
      ink: '#1C1917',
    },
  },
  {
    id: 'fintech_dark',
    name: 'Midnight Navy',
    shortName: 'Midnight',
    description: 'Tema biru tua gelap dengan kontras yang jelas',
    isDark: true,
    swatches: {
      canvas: '#0B1220',
      card: '#121C2E',
      accent: '#3B82F6',
      ink: '#F1F5F9',
    },
  },
  {
    id: 'aurora_finance',
    name: 'Emerald Slate',
    shortName: 'Emerald',
    description: 'Tema zamrud gelap yang tenang dan mudah dibaca',
    isDark: true,
    swatches: {
      canvas: '#0A1514',
      card: '#10201E',
      accent: '#10B981',
      ink: '#ECFDF5',
    },
  },
];

export const THEME_STORAGE_KEY = 'auraledger_theme_mode';
const THEME_CHANGE_EVENT = 'auraledger-theme-change';

/* Nilai tersimpan/server bentuk lain ("Fintech-Dark", " FINTECH_DARK ",
   fullwidth, zero-width) dulu tidak cocok switch persis sehingga tema
   pilihan user diam-diam jatuh Clean. Normalisasi dulu; sampah tetap
   Clean biru bawaan. */
const cleanThemeToken = (raw?: string | null): string =>
  String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

export function normalizeThemeMode(raw?: string | null): CuratedThemeId {
  switch (cleanThemeToken(raw)) {
    case 'fintech_dark':
    case 'amber_dark':
    case 'cyber_matrix':
    case 'mono_matrix':
      return 'fintech_dark';
    case 'aurora_finance':
      return 'aurora_finance';
    case 'wealth_elite':
      return 'wealth_elite';
    case 'neobrutalism':
      return 'neobrutalism';
    case 'clean':
      return 'clean';
    case 'fintech_light':
    case 'wordpress_blue':
    case 'retro_pixel':
    default:
      return 'fintech_light';
  }
}

export function getThemeMeta(mode?: ThemeMode | string | null): ThemeMeta {
  const id = normalizeThemeMode(mode);
  return CURATED_THEMES.find((t) => t.id === id) || CURATED_THEMES[0];
}

/* Tema tersimpan PER USER: kunci localStorage membawa userId, dan state sync
   server juga per user (/api/sync/<userId>). Tanpa userId = scope landing
   publik saja, tidak pernah membaca/menulis pilihan user mana pun.
   Tidak ada penulisan tema/aksen ke global_settings. */
/* userId ber-spasi tepi/karakter format dulu membuat kunci beda dari
   user yang sama (tema hilang, seolah bocor scope). Trim + buang
   karakter format saja; kapital tidak diubah agar identitas beda
   tidak tergabung. Kosong sesudah dibersihkan = scope landing. */
const cleanScopeId = (userId?: string | null): string =>
  String(userId ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .trim();

export function themeStorageKey(userId?: string | null): string {
  const scope = cleanScopeId(userId);
  return scope ? `${THEME_STORAGE_KEY}:${scope}` : `${THEME_STORAGE_KEY}:landing`;
}
export function getStoredThemeMode(userId?: string | null): CuratedThemeId {
  if (typeof window === 'undefined') return 'clean';
  try {
    const direct = localStorage.getItem(themeStorageKey(userId));
    if (direct) return normalizeThemeMode(direct);
  } catch {
    // ignore storage errors
  }
  return 'clean';
}

export function persistThemeMode(mode: ThemeMode | string, userId?: string | null): CuratedThemeId {
  const normalized = normalizeThemeMode(mode);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(themeStorageKey(userId), normalized);
    } catch {
      // Storage penuh/mode privat: pilihan tetap berlaku sesi ini,
      // event di bawah wajib tetap terkirim agar UI tab ini berubah.
    }
    try {
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode: normalized, scope: cleanScopeId(userId) || 'landing' } }));
    } catch {
      // ignore event errors
    }
  }
  return normalized;
}


export interface AccentColor { id: string; name: string; value: string; hover: string; soft: string; ink: string; }
/* Kontras aman dan matching: aksen hanya untuk aksi/menu aktif/kartu saldo.
   Makna pemasukan (hijau), pengeluaran (merah), peringatan (kuning tua)
   tetap token semantik terpisah di index.css, tidak ikut berubah aksen.
   Di tema gelap aksen diganti versi terang di index.css agar terbaca. */
export const ACCENT_COLORS: AccentColor[] = [
  { id: 'blue', name: 'Biru', value: '#2563EB', hover: '#1D4ED8', soft: 'rgba(37,99,235,0.11)', ink: '#1D4ED8' },
  { id: 'emerald', name: 'Zamrud', value: '#047857', hover: '#065F46', soft: 'rgba(4,120,87,0.12)', ink: '#047857' },
  { id: 'violet', name: 'Ungu', value: '#6D28D9', hover: '#5B21B6', soft: 'rgba(109,40,217,0.12)', ink: '#6D28D9' },
  { id: 'rose', name: 'Merah Muda', value: '#BE123C', hover: '#9F1239', soft: 'rgba(190,18,60,0.11)', ink: '#BE123C' },
  { id: 'amber', name: 'Kuning Tua', value: '#B45309', hover: '#92400E', soft: 'rgba(180,83,9,0.13)', ink: '#B45309' },
  { id: 'teal', name: 'Toska', value: '#0F766E', hover: '#115E59', soft: 'rgba(15,118,110,0.12)', ink: '#0F766E' },
  { id: 'slate', name: 'Hitam Slate', value: '#1E293B', hover: '#0F172A', soft: 'rgba(30,41,59,0.10)', ink: '#1E293B' },
];
export const ACCENT_STORAGE_KEY = 'auraledger_accent_color';
const ACCENT_CHANGE_EVENT = 'auraledger-accent-change';
export function normalizeAccent(raw?: string | null): AccentColor {
  /* "EMERALD"/" emerald " dulu jatuh biru; nilai hex tersimpan versi
     lama ("#047857") juga tidak dikenal. Sampah tetap biru bawaan
     #2563EB/#1D4ED8. */
  const token = cleanThemeToken(raw);
  const byId = ACCENT_COLORS.find((a) => a.id === token);
  if (byId) return byId;
  const hex = token.startsWith('#') ? token : `#${token}`;
  return ACCENT_COLORS.find((a) => a.value.toLowerCase() === hex) || ACCENT_COLORS[0];
}
const accentStorageKey = (userId?: string | null): string => {
  const scope = cleanScopeId(userId);
  return scope ? `${ACCENT_STORAGE_KEY}:${scope}` : `${ACCENT_STORAGE_KEY}:landing`;
};
export function getStoredAccent(userId?: string | null): AccentColor {
  if (typeof window === 'undefined') return ACCENT_COLORS[0];
  try {
    return normalizeAccent(localStorage.getItem(accentStorageKey(userId)));
  } catch { return ACCENT_COLORS[0]; }
}
export function persistAccent(id: string, userId?: string | null): AccentColor {
  const accent = normalizeAccent(id);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(accentStorageKey(userId), accent.id);
    } catch { /* storage penuh/privat: event tetap wajib terkirim */ }
    try {
      window.dispatchEvent(new CustomEvent(ACCENT_CHANGE_EVENT, { detail: accent.id }));
    } catch { /* ignore */ }
  }
  return accent;
}
export function accentCssVars(accent: AccentColor): React.CSSProperties {
  /* Objek aksen korup dari pemanggil dulu menghasilkan CSS var
     undefined; normalisasi ke aksen sah (bawaan biru). */
  const safe = normalizeAccent(accent?.id || accent?.value);
  return {
    ['--ut-accent' as any]: safe.value,
    ['--ut-accent-hover' as any]: safe.hover,
    ['--ut-accent-soft' as any]: safe.soft,
    ['--ut-accent-ink' as any]: safe.ink,
  };
}

export function useUserTheme() {
  const [themeMode, setThemeModeState] = useState<CuratedThemeId>(() => getStoredThemeMode());

  const setThemeMode = useCallback((next: ThemeMode | string) => {
    const normalized = persistThemeMode(next);
    setThemeModeState(normalized);
  }, []);

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const custom = e as CustomEvent<{ mode: CuratedThemeId; scope: string }>;
      if (custom.detail?.scope === 'landing') {
        setThemeModeState(normalizeThemeMode(custom.detail.mode));
      }
    };
    const handleStorage = (e: StorageEvent) => {
      /* Kunci dihapus tab lain (newValue null) atau clear() (key null)
         dulu diabaikan: tema lama menetap padahal penyimpanan sudah
         kosong. Baca ulang; kosong = Clean biru bawaan. */
      if (e.key === null || e.key === themeStorageKey()) {
        setThemeModeState(e.newValue ? normalizeThemeMode(e.newValue) : getStoredThemeMode());
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const meta = getThemeMeta(themeMode);
  const metaIdRef = useRef(meta.id);
  metaIdRef.current = meta.id;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.userTheme = meta.id;
    root.dataset.themeDark = meta.isDark ? 'true' : 'false';
    if (meta.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    /* Tanpa cleanup per ganti tema: cleanup lama menghapus dataset +
       class dark lalu effect memasang lagi (kedip tema sesaat). */
  }, [meta.id, meta.isDark]);

  useEffect(() => () => {
    // Bersihkan hanya saat benar-benar meninggalkan shell, dan hanya
    // bila dataset masih milik hook ini (shell lain mungkin sudah
    // memasang temanya sendiri; jangan dihapus dari bawahnya).
    const root = document.documentElement;
    if (root.dataset.userTheme === metaIdRef.current) {
      root.classList.remove('dark');
      delete root.dataset.userTheme;
      delete root.dataset.themeDark;
    }
  }, []);

  return { themeMode, setThemeMode, themeMeta: meta, isDark: meta.isDark };
}
