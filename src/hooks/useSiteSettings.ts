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
  // Tempelan admin fullwidth/digit non-Latin/"380 ms" sebelumnya
  // ditolak ke bawaan 380 padahal nilainya sah; fold dulu, pola
  // ketat tetap (hex/notasi ilmiah/boolean tetap ditolak).
  const folded = typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g,
        (c) => { const cp = c.codePointAt(0)!;
          const base = cp >= 0x0E50 ? 0x0E50 : cp >= 0x09E6 ? 0x09E6
            : cp >= 0x0966 ? 0x0966 : cp >= 0x06F0 ? 0x06F0 : 0x0660;
          return String(cp - base); }).replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').trim()
        .replace(/\s*ms$/i, '')
    : '';
  const raw = typeof value === 'number'
    ? value
    : /^[+-]?\d+(\.\d+)?$/.test(folded)
      ? Number(folded)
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

const INVISIBLE_CHARS = /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g; // ZWJ (\u200D) dipertahankan: penggabung emoji; bidi override dibuang agar tagline tidak tampil terbalik

function foldText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE_CHARS, '');
}

function cleanText(value: unknown, fallback: string, max = 300): string {
  // Objek/array dari data admin rusak sebelumnya bisa crash render footer.
  if (typeof value !== 'string') return fallback;
  // Karakter tak terlihat salin-tempel dibuang; potong per code point
  // agar emoji di tepi batas tidak terbelah jadi karakter rusak
  // (selaras server dashboard v28).
  const text = [...foldText(value).trim()].slice(0, max).join('').trim();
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
  // Tempelan header "Nama <a@b.co>", mailto:, fullwidth, dan titik
  // akar FQDN sebelumnya jatuh ke email bawaan walau alamat admin
  // sah (selaras lane auth/afiliator); ekstrak dulu, validasi ketat
  // di bawah tetap, titik akar ganda tetap tidak valid.
  let email = foldText(value).trim().toLowerCase();
  const header = email.match(/<([^<>]+)>\s*[.,;]?$/);
  if (header) email = header[1].trim();
  if (email.startsWith('mailto:')) {
    email = email.slice(7).split('?')[0];
    try { email = decodeURIComponent(email); } catch { /* biarkan, validasi menolak */ }
  }
  email = email.replace(/^[(["'\u201C\u2018]+|[)\]"'\u201D\u2019,;]+$/g, '').trim();
  if (email.endsWith('.') && !email.endsWith('..')) email = email.slice(0, -1);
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
    const v = foldText(value).trim().toLowerCase().replace(/[\s_-]+/g, '');
    return ['true', '1', '001', 'ya', 'aktif', 'on', 'yes', 'enabled', 'enable'].includes(v);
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
        // Alias admin (ig/fb/wa/yt/tg/twitter) dan fullwidth
        // sebelumnya dibuang di hook sehingga ikon hilang walau
        // SocialIcons mengenal aliasnya; kanonikkan di sini.
        const rawPlatform = typeof e.platform === 'string'
          ? foldText(e.platform).trim().toLowerCase().replace(/[\s_-]+/g, '') : '';
        const platform = ({
          ig: 'instagram', insta: 'instagram', fb: 'facebook',
          wa: 'whatsapp', yt: 'youtube', tg: 'telegram',
          twitter: 'x', tt: 'tiktok',
        } as Record<string, string>)[rawPlatform] || rawPlatform;
        if (!SOCIAL_PLATFORMS.has(platform)) return [];
        if (typeof e.url !== 'string') return [];
        const url = foldText(e.url).trim();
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
  // Entri platform dobel (impor admin) dulu jadi ikon kembar di
  // footer; simpan kemunculan pertama, cap 16 entri.
  const seen = new Set<string>();
  const deduped = socials.filter((l) => !seen.has(l.platform) && seen.add(l.platform)).slice(0, 16);
  return {
    tagline: cleanText(data.tagline, DEFAULT_SITE_SETTINGS.tagline),
    contactEmail: cleanContactEmail(data.contactEmail),
    address: cleanText(data.address, DEFAULT_SITE_SETTINGS.address),
    socials: deduped,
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
        // Respons parsial (field hilang) dulu mereset tagline/
        // sosmed ke bawaan dan ikon hilang sesaat; field yang
        // tidak dikirim dipertahankan dari pengaturan kini,
        // field yang dikirim (termasuk socials: []) tetap menang.
        setSettings((prev) => {
          const merged = { ...prev, ...data.settings };
          const next = normalizeSiteSettings(merged);
          // Polling 20 detik tanpa perubahan tidak me-render ulang konsumen.
          return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
        });
      } catch { /* abaikan, tetap pakai bawaan */ }
    };
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 20_000);
    // Balik ke tab di HP sering hanya visibilitychange tanpa
    // focus, dan sesudah offline data basi sampai interval
    // berikutnya; refresh ketiganya dengan dedupe 1 detik agar
    // focus+visibility bersamaan tidak fetch dobel.
    let lastLoadAt = Date.now();
    const refresh = () => {
      const now = Date.now();
      if (now - lastLoadAt < 1000) return;
      lastLoadAt = now;
      load();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      seq += 1;
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return settings;
}
