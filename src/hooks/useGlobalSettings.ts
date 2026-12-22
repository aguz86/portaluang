import { useState, useEffect } from 'react';
import { safeParseJson } from '../utils/safeFetch';

export interface GlobalSettings {
  appName: string;
  supportEmail: string;
  appVersion: string;
  aiName?: string;
  aiRoleTitle?: string;
  aiTone?: string;
  aiSystemPrompt?: string;
  heroTitle1?: string;
  heroTitle2Prefix?: string;
  heroSubtitle?: string;
  heroFont?: string;
  emailConfigured?: boolean;
  emailOtpEnabled?: boolean;
}

// Judul hero lama bawaan dimigrasi ke teks baru Sam; judul kustom admin
// yang berbeda tidak disentuh.
const OLD_HERO_TITLES = ['Tinggalkan Spreadsheet Rumit.', 'Tinggalkan spreadsheet rumit.'];
const OLD_HERO_PREFIXES = ['Kuasai uangmu dengan ', 'Kuasai Uang Anda dengan ', 'Kuasai uang Anda dengan '];
export function migrateHeroTitle(value: unknown, fallback: string, oldValues: string[]): string {
  const text = typeof value === 'string' ? value : '';
  return !text || oldValues.includes(text) ? fallback : text;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  appName: "Portal Uang",
  supportEmail: "support@portaluang.id",
  appVersion: "1.0.0",
  aiName: "Penasihat Portal Uang",
  aiRoleTitle: "AI Wealth Strategist",
  aiTone: "professional_supportive",
  aiSystemPrompt: "",
  heroTitle1: 'Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan,',
  heroTitle2Prefix: 'kuasai laporan keuanganmu dengan ',
  heroSubtitle: 'Hentikan "bocor halus" seketika dengan sistem <strong class="text-amber-300">Anggaran Terencanaing</strong>, integrasi <strong class="text-cyan-300">Telegram Bot 3 Detik</strong>, dan wawasan <strong class="text-emerald-300">AI Cerdas</strong>.',
  heroFont: '"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
};

export const useGlobalSettings = () => {
  const [settings, setSettings] = useState<GlobalSettings>(() => {
    try {
      const stored = localStorage.getItem('auraledger_global_settings');
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          heroTitle1: migrateHeroTitle(parsed.heroTitle1, DEFAULT_SETTINGS.heroTitle1!, OLD_HERO_TITLES),
          heroTitle2Prefix: migrateHeroTitle(parsed.heroTitle2Prefix, DEFAULT_SETTINGS.heroTitle2Prefix!, OLD_HERO_PREFIXES),
        };
      }
    } catch (e) {
      console.error(e);
    }
    return DEFAULT_SETTINGS;
  });

  const fetchSettingsFromServer = async () => {
    try {
      const res = await fetch('/api/public-settings');
      const data = await safeParseJson(res);
      if (data?.success && data.appName) {
        const newSettings = {
          appName: data.appName || DEFAULT_SETTINGS.appName,
          supportEmail: data.supportEmail || DEFAULT_SETTINGS.supportEmail,
          appVersion: data.appVersion || DEFAULT_SETTINGS.appVersion,
          aiName: data.aiName || DEFAULT_SETTINGS.aiName,
          aiRoleTitle: data.aiRoleTitle || DEFAULT_SETTINGS.aiRoleTitle,
          aiTone: data.aiTone || DEFAULT_SETTINGS.aiTone,
          aiSystemPrompt: data.aiSystemPrompt || DEFAULT_SETTINGS.aiSystemPrompt,
          heroTitle1: migrateHeroTitle(data.heroTitle1, DEFAULT_SETTINGS.heroTitle1!, OLD_HERO_TITLES),
          heroTitle2Prefix: migrateHeroTitle(data.heroTitle2Prefix, DEFAULT_SETTINGS.heroTitle2Prefix!, OLD_HERO_PREFIXES),
          heroSubtitle: data.heroSubtitle || DEFAULT_SETTINGS.heroSubtitle,
          heroFont: /Plus Jakarta|Outfit|Inter/.test(data.heroFont || '') ? DEFAULT_SETTINGS.heroFont : (data.heroFont || DEFAULT_SETTINGS.heroFont),
          emailConfigured: Boolean(data.emailConfigured),
          emailOtpEnabled: data.emailOtpEnabled !== false
        };
        
        // Only update if changed
        const currentStr = localStorage.getItem('auraledger_global_settings');
        if (currentStr !== JSON.stringify(newSettings)) {
          localStorage.setItem('auraledger_global_settings', JSON.stringify(newSettings));
          setSettings(newSettings);
          window.dispatchEvent(new CustomEvent('auraledger_settings_update', { detail: newSettings }));
        }
      }
    } catch (err) {
      // Ignore network errors during polling
    }
  };

  useEffect(() => {
    // Fetch immediately on mount
    fetchSettingsFromServer();
    
    // Poll every 5 minutes (settings rarely change); skip hidden tabs.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchSettingsFromServer();
    }, 5 * 60 * 1000);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'auraledger_global_settings' && e.newValue) {
        setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(e.newValue) });
      }
    };
    
    const handleCustomEvent = (e: CustomEvent<GlobalSettings>) => {
      setSettings(e.detail);
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('auraledger_settings_update', handleCustomEvent as EventListener);
    
    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('auraledger_settings_update', handleCustomEvent as EventListener);
    };
  }, []);

  const updateSettings = (newSettings: Partial<GlobalSettings>) => {
    const updated = { ...settings, ...newSettings };
    localStorage.setItem('auraledger_global_settings', JSON.stringify(updated));
    setSettings(updated);
    window.dispatchEvent(new CustomEvent('auraledger_settings_update', { detail: updated }));
  };

  return { settings, updateSettings };
};
