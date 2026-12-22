import { useEffect, useState } from 'react';
import { safeParseJson } from '../utils/safeFetch';

export type SocialPlatform =
  | 'instagram' | 'facebook' | 'tiktok' | 'youtube'
  | 'telegram' | 'x' | 'whatsapp' | 'threads';

export interface SocialLink {
  platform: SocialPlatform;
  url: string;
  active: boolean;
}

export interface SiteSettings {
  tagline: string;
  contactEmail: string;
  address: string;
  socials: SocialLink[];
  heroTypingSpeedMs: number;
}

export const HERO_TYPING_SPEED_DEFAULT_MS = 380;
export const HERO_TYPING_SPEED_MIN_MS = 120;
export const HERO_TYPING_SPEED_MAX_MS = 1200;

export function clampHeroTypingSpeed(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return HERO_TYPING_SPEED_DEFAULT_MS;
  return Math.min(HERO_TYPING_SPEED_MAX_MS, Math.max(HERO_TYPING_SPEED_MIN_MS, n));
}

export const SOCIAL_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  telegram: 'Telegram',
  x: 'X',
  whatsapp: 'WhatsApp',
  threads: 'Threads',
};

export const DEFAULT_TAGLINE = 'Uang tenang, keputusan jelas';

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  tagline: DEFAULT_TAGLINE,
  contactEmail: 'support@portaluang.id',
  address: 'Jakarta, Indonesia',
  socials: [],
  heroTypingSpeedMs: HERO_TYPING_SPEED_DEFAULT_MS,
};

/**
 * Pengaturan situs dari server (tagline, email kontak, alamat, sosmed
 * footer, kecepatan ketik hero) yang dikontrol admin di
 * /admin/site-settings. Polling ringan 20 detik + saat tab fokus agar
 * perubahan admin tampil live tanpa deploy/reload.
 */
export function useSiteSettings(): SiteSettings {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/site-settings', { cache: 'no-store' });
        const data = await safeParseJson(res);
        if (active && data?.success && data.settings) {
          setSettings({
            tagline: data.settings.tagline || DEFAULT_SITE_SETTINGS.tagline,
            contactEmail: data.settings.contactEmail || DEFAULT_SITE_SETTINGS.contactEmail,
            address: data.settings.address || DEFAULT_SITE_SETTINGS.address,
            socials: Array.isArray(data.settings.socials) ? data.settings.socials : [],
            heroTypingSpeedMs: clampHeroTypingSpeed(data.settings.heroTypingSpeedMs),
          });
        }
      } catch { /* abaikan, tetap pakai bawaan */ }
    };
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 20_000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return settings;
}
