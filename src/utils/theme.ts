import { useEffect, useState, useCallback } from 'react';
import { ThemeMode } from '../types';

export type CuratedThemeId = 'fintech_light' | 'wealth_elite' | 'fintech_dark' | 'aurora_finance';

export interface ThemeMeta {
  id: CuratedThemeId;
  name: string;
  shortName: string;
  description: string;
  isDark: boolean;
  swatches: {
    canvas: string;
    card: string;
    accent: string;
    ink: string;
  };
}

export const CURATED_THEMES: ThemeMeta[] = [
  {
    id: 'fintech_light',
    name: 'Slate Mist',
    shortName: 'Slate',
    description: 'Biru abu lembut, bebas silau putih',
    isDark: false,
    swatches: {
      canvas: '#DCE6F4',
      card: '#EEF3FA',
      accent: '#2563EB',
      ink: '#0F172A',
    },
  },
  {
    id: 'wealth_elite',
    name: 'Warm Sand',
    shortName: 'Sand',
    description: 'Krem batu hangat, nyaman di mata',
    isDark: false,
    swatches: {
      canvas: '#E7DFD3',
      card: '#F5EFE4',
      accent: '#0F766E',
      ink: '#1C1917',
    },
  },
  {
    id: 'fintech_dark',
    name: 'Midnight Navy',
    shortName: 'Midnight',
    description: 'Gelap elegan bernuansa cobalt',
    isDark: true,
    swatches: {
      canvas: '#080E1A',
      card: '#111B30',
      accent: '#3B82F6',
      ink: '#F1F5F9',
    },
  },
  {
    id: 'aurora_finance',
    name: 'Emerald Slate',
    shortName: 'Emerald',
    description: 'Gelap zamrud modern & tenang',
    isDark: true,
    swatches: {
      canvas: '#071415',
      card: '#0E2224',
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

export function getStoredThemeMode(): CuratedThemeId {
  if (typeof window === 'undefined') return 'fintech_light';
  try {
    const direct = localStorage.getItem(THEME_STORAGE_KEY);
    if (direct) return normalizeThemeMode(direct);
    const savedStateRaw = localStorage.getItem('auraledger_state_v1');
    if (savedStateRaw) {
      const parsed = JSON.parse(savedStateRaw);
      if (parsed?.themeMode) return normalizeThemeMode(parsed.themeMode);
    }
  } catch {
    // ignore storage errors
  }
  return 'fintech_light';
}

export function persistThemeMode(mode: ThemeMode | string): CuratedThemeId {
  const normalized = normalizeThemeMode(mode);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: normalized }));
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export function useUserTheme() {
  const [themeMode, setThemeModeState] = useState<CuratedThemeId>(() => getStoredThemeMode());

  const setThemeMode = useCallback((next: ThemeMode | string) => {
    const normalized = persistThemeMode(next);
    setThemeModeState(normalized);
  }, []);

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const custom = e as CustomEvent<CuratedThemeId>;
      if (custom.detail) {
        setThemeModeState(normalizeThemeMode(custom.detail));
      } else {
        setThemeModeState(getStoredThemeMode());
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && e.newValue) {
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
