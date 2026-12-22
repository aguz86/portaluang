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
  // Selaras server/siteSettings.ts (dashboard v28): hanya angka /
  // string desimal polos yang sah. Boolean/null/array/string
  // kosong/hex/notasi ilmiah dari data rusak sebelumnya terkonversi
  // Number() jadi kecepatan nyata di client (true/null/'' -> 120 ms)
  // dan mengubah efek ketik hero tanpa admin mengatur, padahal
  // server sudah menolaknya ke bawaan 380 ms. Nilai sah, default,
  // dan batas clamp 120-1200 tidak berubah — hero dikunci.
  const raw = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^[+-]?\d+(\.\d+)?$/.test(value.trim())
      ? Number(value.trim())
      : NaN;
  const n = Math.round(raw);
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
const SOCIAL_PLATFORMS = new Set<string>([
  'instagram', 'facebook', 'tiktok', 'youtube',
  'telegram', 'x', 'whatsapp', 'threads',
]);

const INVISIBLE_CHARS = /[\u200B\u200C\u200E\u200F\u2060\uFEFF]/g; // ZWJ (\u200D) dipertahankan: penggabung emoji

function cleanText(value: unknown, fallback: string, max = 300): string {
  // Objek/array dari data admin rusak sebelumnya bisa crash render footer.
  if (typeof value !== 'string') return fallback;
  // Karakter tak terlihat salin-tempel dibuang; potong per code point
  // agar emoji di tepi batas tidak terbelah jadi karakter rusak
  // (selaras server dashboard v28).
  const text = [...value.replace(INVISIBLE_CHARS, '').trim()].slice(0, max).join('').trim();
  // Tagline/alamat simbol/emoji saja ("---", "!!!") bukan teks tampil;
  // server menolaknya, client jatuh ke bawaan yang sama.
  if (!/[\p{L}\p{N}]/u.test(text)) return fallback;
  return text;
}

function cleanContactEmail(value: unknown): string {
  // Email kontak rusak (".a@b.co", "a..b@c.co", "a@-domain-.com")
  // sebelumnya tampil apa adanya di footer/kontak dan tautan
  // mailto-nya mati. Setegas email akun + server dashboard v28:
  // lokal 1-64 tanpa titik tepi/dobel, label domain rapi, TLD huruf
  // >=2 atau punycode xn--..., total <=254; rusak = email bawaan.
  if (typeof value !== 'string') return DEFAULT_SITE_SETTINGS.contactEmail;
  const email = value.replace(INVISIBLE_CHARS, '').trim().toLowerCase();
  if (!email || email.length > 254) return DEFAULT_SITE_SETTINGS.contactEmail;
  const parts = email.split('@');
  if (parts.length !== 2) return DEFAULT_SITE_SETTINGS.contactEmail;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.')
    || local.includes('..') || !/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+$/.test(local)) {
    return DEFAULT_SITE_SETTINGS.contactEmail;
  }
  const labels = domain.split('.');
  if (labels.length < 2
    || labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) {
    return DEFAULT_SITE_SETTINGS.contactEmail;
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/.test(tld) && !/^xn--[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(tld)) {
    return DEFAULT_SITE_SETTINGS.contactEmail;
  }
  return email;
}

function cleanBool(value: unknown): boolean {
  // Boolean string "false" dari JSON admin sebelumnya truthy = sosmed
  // nonaktif tetap tampil. Bentuk aktif longgar 1/"1"/"ya"/"aktif"/
  // "on"/"yes" selaras SocialIcons + float WhatsApp header v58:
  // sebelumnya hook membuangnya jadi nonaktif sehingga ikon hilang
  // walau admin mengaktifkan. "false"/0 tetap nonaktif.
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    return ['true', '1', 'ya', 'aktif', 'on', 'yes'].includes(
      value.replace(INVISIBLE_CHARS, '').trim().toLowerCase());
  }
  return false;
}

export function normalizeSiteSettings(raw: unknown): SiteSettings {
  const data = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {};
  const socials: SocialLink[] = Array.isArray(data.socials)
    ? data.socials.flatMap((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
        const e = entry as Record<string, unknown>;
        // Platform kapital/ber-spasi ("Instagram") sebelumnya dibuang
        // di hook sehingga ikon hilang, padahal server dashboard v28
        // dan SocialIcons header menerimanya.
        const platform = typeof e.platform === 'string'
          ? e.platform.replace(INVISIBLE_CHARS, '').trim().toLowerCase() : '';
        if (!SOCIAL_PLATFORMS.has(platform)) return [];
        if (typeof e.url !== 'string') return [];
        const url = e.url.replace(INVISIBLE_CHARS, '').trim();
        // URL >500 karakter sebelumnya dipotong jadi alamat lain yang
        // tetap ditaut ikon; sekarang utuh sampai cap 2048 yang sama
        // dengan SocialIcons/float, selebihnya entri dilewati.
        if (!url || url.length > 2048) return [];
        return [{
          platform: platform as SocialPlatform,
          url,
          active: cleanBool(e.active),
        }];
      })
    : [];
  return {
    tagline: cleanText(data.tagline, DEFAULT_SITE_SETTINGS.tagline),
    contactEmail: cleanContactEmail(data.contactEmail),
    address: cleanText(data.address, DEFAULT_SITE_SETTINGS.address),
    socials,
    // Kecepatan ketik hero: clamp/default lama tidak diubah (hero dikunci).
    heroTypingSpeedMs: clampHeroTypingSpeed(data.heroTypingSpeedMs),
  };
}

export function useSiteSettings(): SiteSettings {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    let active = true;
    let seq = 0;
    const load = async () => {
      const mySeq = ++seq;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15_000);
        let data: any;
        let resOk = false;
        try {
          const res = await fetch('/api/site-settings', { cache: 'no-store', signal: ctrl.signal });
          resOk = res.ok;
          data = await safeParseJson(res);
        } finally { clearTimeout(timer); }
        // Fokus + interval bisa jalan bersamaan; respons lama yang telat
        // tidak boleh menimpa pengaturan admin yang lebih baru.
        // success wajib boolean true persis: "false" string truthy
        // sebelumnya lolos dan pengaturan gagal bisa menimpa yang sah;
        // respons HTTP gagal juga tidak dipercaya walau body-nya JSON.
        if (!active || mySeq !== seq || !resOk || data?.success !== true
          || !data.settings || typeof data.settings !== 'object'
          || Array.isArray(data.settings)) return;
        const next = normalizeSiteSettings(data.settings);
        // Polling 20 detik tanpa perubahan tidak me-render ulang konsumen.
        setSettings((prev) => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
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
