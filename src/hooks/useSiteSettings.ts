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
};

/**
 * Pengaturan situs dari server (tagline, email kontak, alamat, sosmed
 * footer) yang dikontrol admin di /admin/site-settings. Polling ringan
 * 20 detik + saat tab fokus agar perubahan admin tampil realtime.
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
