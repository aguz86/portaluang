import { useState, useEffect, useRef } from 'react';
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
const FORMAT_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
function capCodePoints(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('') : text;
}
function cleanRawText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(FORMAT_RE, '').replace(/[\u0000-\u001f\u007f]/g, ' ')
    : '';
}

export function migrateHeroTitle(value: unknown, fallback: string, oldValues: string[]): string {
  // Judul hanya karakter format/spasi sebelumnya lolos jadi hero kosong;
  // judul lama ber-spasi ganda/fullwidth tidak termigrasi. Hero dikunci:
  // teks sah admin tidak diubah selain rapikan spasi + cap.
  const text = capCodePoints(cleanRawText(value).replace(/\s+/g, ' ').trim(), 300);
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


function cleanSettingText(value: unknown, fallback: string, max = 500): string {
  // Objek/array dari storage/server rusak sebelumnya bisa crash render
  // nama aplikasi/email/versi di dashboard & header. Teks hanya karakter
  // format/bidi sebelumnya lolos trim jadi nama kosong; slice UTF-16 bisa
  // memotong surrogate emoji.
  const text = capCodePoints(cleanRawText(value).trim(), max);
  return text ? text : fallback;
}

function cleanSupportEmail(value: unknown, fallback: string): string {
  // Email dukungan rusak sebelumnya tampil apa adanya dan tautan mailto
  // footer/kontak mati. Tempelan header "Nama <a@b.co>"/mailto diterima.
  let text = cleanRawText(value).trim();
  const angle = text.match(/<([^<>]+)>/);
  if (angle) text = angle[1].trim();
  text = text.replace(/^mailto:/i, '').split('?')[0].trim().replace(/\.$/, '');
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) && text.length <= 254 ? text : fallback;
}

function cleanAppVersion(value: unknown, fallback: string): string {
  const text = cleanRawText(value).trim().replace(/^v/i, '');
  return /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/.test(text) ? text.slice(0, 32) : fallback;
}

function cleanSettingBool(value: unknown, fallback: boolean): boolean {
  // Boolean string "false" sebelumnya truthy: OTP/email bisa dianggap
  // aktif padahal admin menonaktifkan. Bentuk "0"/"nonaktif"/fullwidth
  // sebelumnya jatuh fallback (OTP fallback aktif = tetap menyala).
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return fallback;
  }
  if (typeof value === 'string') {
    const v = cleanRawText(value).trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['true', '1', 'aktif', 'ya', 'on', 'enabled'].includes(v)) return true;
    if (['false', '0', 'nonaktif', 'tidakaktif', 'tidak', 'off', 'disabled'].includes(v)) return false;
  }
  return fallback;
}

export function normalizeGlobalSettings(raw: unknown): GlobalSettings {
  const data = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {};
  const heroFontRaw = typeof data.heroFont === 'string' ? data.heroFont : '';
  return {
    appName: cleanSettingText(data.appName, DEFAULT_SETTINGS.appName, 120),
    supportEmail: cleanSupportEmail(data.supportEmail, DEFAULT_SETTINGS.supportEmail),
    appVersion: cleanAppVersion(data.appVersion, DEFAULT_SETTINGS.appVersion),
    aiName: cleanSettingText(data.aiName, DEFAULT_SETTINGS.aiName!, 120),
    aiRoleTitle: cleanSettingText(data.aiRoleTitle, DEFAULT_SETTINGS.aiRoleTitle!, 120),
    aiTone: cleanSettingText(data.aiTone, DEFAULT_SETTINGS.aiTone!, 80),
    aiSystemPrompt: typeof data.aiSystemPrompt === 'string'
      ? capCodePoints(data.aiSystemPrompt.replace(FORMAT_RE, ''), 4000) : DEFAULT_SETTINGS.aiSystemPrompt,
    // Teks/font hero bawaan TIDAK diubah (hero dikunci Sam); hanya guard
    // tipe + migrasi judul lama yang sudah ada.
    heroTitle1: migrateHeroTitle(data.heroTitle1, DEFAULT_SETTINGS.heroTitle1!, OLD_HERO_TITLES),
    heroTitle2Prefix: migrateHeroTitle(data.heroTitle2Prefix, DEFAULT_SETTINGS.heroTitle2Prefix!, OLD_HERO_PREFIXES),
    heroSubtitle: cleanSettingText(data.heroSubtitle, DEFAULT_SETTINGS.heroSubtitle!, 1000),
    // Font wajib Microsoft YaHei saja (aturan Sam); font admin lain
    // (termasuk "inter" huruf kecil yang dulu lolos regex peka kapital)
    // jatuh ke tumpukan YaHei bawaan, hero tidak berubah.
    heroFont: !/microsoft yahei/i.test(heroFontRaw)
      ? DEFAULT_SETTINGS.heroFont : capCodePoints(cleanRawText(heroFontRaw).trim(), 300),
    emailConfigured: cleanSettingBool(data.emailConfigured, false),
    emailOtpEnabled: cleanSettingBool(data.emailOtpEnabled, true),
  };
}

function readStoredSettings(): string | null {
  try { return localStorage.getItem('auraledger_global_settings'); } catch { return null; }
}
function writeStoredSettings(value: string) {
  // Mode privat/storage penuh tidak boleh crash dashboard.
  try { localStorage.setItem('auraledger_global_settings', value); } catch { /* abaikan */ }
}

export const useGlobalSettings = () => {
  const [settings, setSettings] = useState<GlobalSettings>(() => {
    try {
      const stored = readStoredSettings();
      if (stored) return normalizeGlobalSettings(JSON.parse(stored));
    } catch (e) {
      console.error(e);
    }
    return DEFAULT_SETTINGS;
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchSeq = useRef(0);
  const fetchSettingsFromServer = async () => {
    const mySeq = ++fetchSeq.current;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15_000);
      let data: any;
      try {
        const res = await fetch('/api/public-settings', { signal: ctrl.signal });
        if (!res.ok) return;
        data = await safeParseJson(res);
      } finally { clearTimeout(timer); }
      // Polling + mount bersamaan: respons lama tidak menimpa yang baru.
      if (mySeq !== fetchSeq.current || !mountedRef.current) return;
      // success string "false" sebelumnya truthy dan tetap diterapkan;
      // respons parsial tanpa appName sebelumnya diabaikan seluruhnya,
      // sedangkan field yang hilang mereset ke bawaan. Sekarang wajib
      // success === true dan digabung di atas setting kini.
      if (data?.success === true) {
        const { success: _success, ...fields } = data;
        const newSettings = normalizeGlobalSettings({ ...settingsRef.current, ...fields });
        const currentStr = readStoredSettings();
        if (currentStr !== JSON.stringify(newSettings)) {
          writeStoredSettings(JSON.stringify(newSettings));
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
        // JSON korup dari tab lain sebelumnya melempar di listener;
        // jalur ini juga melewatkan migrasi judul hero lama.
        try { setSettings(normalizeGlobalSettings(JSON.parse(e.newValue))); } catch { /* abaikan */ }
      } else if (e.key === null || (e.key === 'auraledger_global_settings' && !e.newValue)) {
        // Storage dibersihkan/dihapus tab lain: setting basi sebelumnya
        // tetap tampil di tab ini sampai reload.
        setSettings(DEFAULT_SETTINGS);
      }
    };
    
    const handleCustomEvent = (e: CustomEvent<GlobalSettings>) => {
      setSettings(normalizeGlobalSettings(e.detail));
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
    // Pakai ref, bukan closure: dua update beruntun/polling di antaranya
    // sebelumnya bisa menimpa perubahan pertama dengan salinan basi.
    const updated = normalizeGlobalSettings({ ...settingsRef.current, ...newSettings });
    settingsRef.current = updated;
    writeStoredSettings(JSON.stringify(updated));
    setSettings(updated);
    window.dispatchEvent(new CustomEvent('auraledger_settings_update', { detail: updated }));
  };

  return { settings, updateSettings };
};
