import React, { useEffect, useState, useCallback } from 'react';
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

export function normalizeThemeMode(raw?: string | null): CuratedThemeId {
  switch (raw) {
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
      return 'fintech_light';
    case 'wordpress_blue':
    case 'retro_pixel':
    default:
      // Default Sam: Clean. Nilai lama/tidak dikenal tidak jatuh ke Slate.
      return 'clean';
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
export function themeStorageKey(userId?: string | null): string {
  return userId ? `${THEME_STORAGE_KEY}:${userId}` : `${THEME_STORAGE_KEY}:landing`;
}
export function getStoredThemeMode(userId?: string | null): CuratedThemeId {
  // Landing/publik selalu Clean + aksen biru bawaan; tema dashboard
  // per user tidak bocor ke halaman depan (Sam, 2026-12-22).
  if (!userId) return 'clean';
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
  if (!userId) return 'clean';
  const normalized = normalizeThemeMode(mode);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(themeStorageKey(userId), normalized);
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode: normalized, scope: userId || 'landing' } }));
    } catch {
      // ignore storage errors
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
  return ACCENT_COLORS.find((a) => a.id === raw) || ACCENT_COLORS[0];
}
export function accentStorageKey(userId?: string | null): string {
  return userId ? `${ACCENT_STORAGE_KEY}:${userId}` : `${ACCENT_STORAGE_KEY}:landing`;
}
export function getStoredAccent(userId?: string | null): AccentColor {
  // Aksen landing dikunci biru Clean; aksen user lain tidak terbaca.
  if (!userId) return ACCENT_COLORS[0];
  if (typeof window === 'undefined') return ACCENT_COLORS[0];
  try {
    return normalizeAccent(localStorage.getItem(accentStorageKey(userId)));
  } catch { return ACCENT_COLORS[0]; }
}
export function persistAccent(id: string, userId?: string | null): AccentColor {
  if (!userId) return ACCENT_COLORS[0];
  const accent = normalizeAccent(id);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(accentStorageKey(userId), accent.id);
      window.dispatchEvent(new CustomEvent(ACCENT_CHANGE_EVENT, { detail: accent.id }));
    } catch { /* ignore */ }
  }
  return accent;
}
export function accentCssVars(accent: AccentColor): React.CSSProperties {
  return {
    ['--ut-accent' as any]: accent.value,
    ['--ut-accent-hover' as any]: accent.hover,
    ['--ut-accent-soft' as any]: accent.soft,
    ['--ut-accent-ink' as any]: accent.ink,
  };
}

export function useUserTheme() {
  const [themeMode, setThemeModeState] = useState<CuratedThemeId>('clean');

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
      if (e.key === themeStorageKey() && e.newValue) {
        setThemeModeState(normalizeThemeMode(e.newValue));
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

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.userTheme = meta.id;
    root.dataset.themeDark = meta.isDark ? 'true' : 'false';
    if (meta.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    return () => {
      // Clean up dark class when leaving user shell (e.g., to admin portal)
      root.classList.remove('dark');
      delete root.dataset.userTheme;
      delete root.dataset.themeDark;
    };
  }, [meta.id, meta.isDark]);

  return { themeMode, setThemeMode, themeMeta: meta, isDark: meta.isDark };
}
