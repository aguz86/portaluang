import type express from 'express';

// Pengaturan situs Portal Uang: tagline web, email kontak, alamat, dan
// link icon sosmed footer. Disimpan server di app_state key
// `site_settings`, dikontrol admin lewat /api/admin/site-settings (di
// belakang adminAuthMiddleware global /api/admin). Publik hanya membaca
// versi tampil lewat /api/site-settings (sosmed nonaktif/kosong disaring).
// Endpoint ini tidak pernah membaca data/saldo user.

const STORE_KEY = 'site_settings';

export const SOCIAL_PLATFORMS = [
  'instagram', 'facebook', 'tiktok', 'youtube', 'telegram', 'x', 'whatsapp', 'threads',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export type SocialLink = { platform: SocialPlatform; url: string; active: boolean };

export type SiteSettings = {
  tagline: string;
  contactEmail: string;
  address: string;
  socials: SocialLink[];
  /** Jeda antar kata efek ketik hero (ms), diatur admin. */
  heroTypingSpeedMs: number;
};

export const HERO_TYPING_SPEED_DEFAULT_MS = 380;
export const HERO_TYPING_SPEED_MIN_MS = 120;
export const HERO_TYPING_SPEED_MAX_MS = 1200;

export function clampHeroTypingSpeed(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return HERO_TYPING_SPEED_DEFAULT_MS;
  return Math.min(HERO_TYPING_SPEED_MAX_MS, Math.max(HERO_TYPING_SPEED_MIN_MS, n));
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  tagline: 'Uang tenang, keputusan jelas',
  contactEmail: 'support@portaluang.id',
  address: 'Jakarta, Indonesia',
  socials: SOCIAL_PLATFORMS.map((platform) => ({ platform, url: '', active: false })),
  heroTypingSpeedMs: HERO_TYPING_SPEED_DEFAULT_MS,
};

const cleanText = (value: unknown, max: number) =>
  String(value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanHttpsUrl(value: unknown): string | null {
  const url = String(value ?? '').trim().slice(0, 500);
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password && parsed.hostname.includes('.')) {
      return parsed.toString();
    }
  } catch { /* invalid */ }
  return null;
}

export function sanitizeSiteSettings(input: any): { settings: SiteSettings } | { error: string } {
  const tagline = cleanText(input?.tagline, 90);
  const contactEmail = cleanText(input?.contactEmail, 120).toLowerCase();
  const address = cleanText(input?.address, 240);
  if (!tagline) return { error: 'Tagline web wajib diisi.' };
  if (!EMAIL_RE.test(contactEmail)) return { error: 'Email kontak tidak valid. Contoh: support@portaluang.id' };
  if (!address) return { error: 'Alamat wajib diisi.' };

  const rawSocials: any[] = Array.isArray(input?.socials) ? input.socials : [];
  const byPlatform = new Map<string, any>();
  for (const raw of rawSocials) {
    if (raw && (SOCIAL_PLATFORMS as readonly string[]).includes(raw.platform)) {
      byPlatform.set(raw.platform, raw);
    }
  }

  const socials: SocialLink[] = [];
  for (const platform of SOCIAL_PLATFORMS) {
    const raw = byPlatform.get(platform) || {};
    const url = cleanHttpsUrl(raw.url);
    if (url === null) {
      return { error: `Link ${platform} harus URL https yang sah, contoh https://${platform}.com/namaakun` };
    }
    const active = raw.active === true;
    if (active && !url) return { error: `Link ${platform} wajib diisi bila iconnya diaktifkan.` };
    socials.push({ platform, url, active });
  }

  return { settings: { tagline, contactEmail, address, socials, heroTypingSpeedMs: clampHeroTypingSpeed(input?.heroTypingSpeedMs) } };
}

export async function loadSiteSettings(pool: any): Promise<SiteSettings> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  let data = r.rows[0]?.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
  if (data && typeof data === 'object') {
    const clean = sanitizeSiteSettings(data);
    if ('settings' in clean) return clean.settings;
  }
  // Belum pernah diatur lewat menu baru: warisi email + sosmed lama dari
  // global_settings (menu Pengaturan Sistem lama) agar link yang sudah
  // terpasang tidak hilang.
  try {
    const g = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
    let gd = g.rows[0]?.data;
    if (typeof gd === 'string') { try { gd = JSON.parse(gd); } catch { gd = null; } }
    if (gd && typeof gd === 'object') {
      const legacy = gd.socials && typeof gd.socials === 'object' ? gd.socials : {};
      const merged = {
        ...DEFAULT_SITE_SETTINGS,
        contactEmail: gd.supportEmail || DEFAULT_SITE_SETTINGS.contactEmail,
        socials: SOCIAL_PLATFORMS.map((platform) => {
          const url = typeof legacy[platform] === 'string' ? legacy[platform] : '';
          return { platform, url, active: Boolean(url) };
        }),
      };
      const clean = sanitizeSiteSettings(merged);
      if ('settings' in clean) return clean.settings;
    }
  } catch { /* abaikan, pakai bawaan */ }
  return DEFAULT_SITE_SETTINGS;
}

async function saveSiteSettings(pool: any, settings: SiteSettings) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [STORE_KEY, JSON.stringify(settings)],
  );
}

export function registerSiteSettingsRoutes(app: express.Express, pool: any) {
  // Publik: tagline, email, alamat, dan hanya sosmed aktif berlink.
  // Polling ringan dari footer/kontak membuat perubahan admin tampil
  // realtime tanpa reload.
  app.get('/api/site-settings', async (_req, res) => {
    try {
      const settings = await loadSiteSettings(pool);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        settings: {
          ...settings,
          socials: settings.socials.filter((s) => s.active && s.url),
        },
      });
    } catch (err) {
      console.error('Load site settings error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat pengaturan situs.' });
    }
  });

  // Admin: lengkap termasuk sosmed nonaktif. Rute /api/admin/* sudah
  // dijaga adminAuthMiddleware global di server.ts.
  app.get('/api/admin/site-settings', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, settings: await loadSiteSettings(pool), platforms: SOCIAL_PLATFORMS });
    } catch (err) {
      console.error('Admin load site settings error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat pengaturan situs.' });
    }
  });

  app.post('/api/admin/site-settings', async (req, res) => {
    try {
      const clean = sanitizeSiteSettings(req.body?.settings);
      if ('error' in clean) return res.status(400).json({ success: false, error: clean.error });
      await saveSiteSettings(pool, clean.settings);
      res.json({
        success: true,
        settings: clean.settings,
        message: 'Pengaturan situs tersimpan dan langsung tampil di footer, halaman kontak, dan kecepatan ketik hero.',
      });
    } catch (err) {
      console.error('Admin save site settings error:', err);
      res.status(500).json({ success: false, error: 'Gagal menyimpan pengaturan situs.' });
    }
  });
}

const SOCIAL_LABELS: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube',
  telegram: 'Telegram', x: 'X', whatsapp: 'WhatsApp', threads: 'Threads',
};

/** Username sosmed admin dari link Pengaturan Situs terbaru (realtime saat dipanggil). */
export function socialUsernames(settings: SiteSettings): Array<{ platform: string; label: string; username: string; url: string }> {
  const reserved = new Set(['channel', 'c', 'user', 'profile.php', 'p', 'reel', 'reels', 'stories', 'share', 'sharer', 'watch', 'shorts', 'live', 'groups', 'pages', 'people']);
  return settings.socials
    .filter((s) => s.active && s.url)
    .map((s) => {
      let username = '';
      try {
        const parsed = new URL(s.url);
        const parts = parsed.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
        const last = (parts[parts.length - 1] || '').replace(/^@/, '');
        if (s.platform === 'whatsapp') {
          const digits = last.replace(/\D/g, '');
          username = digits ? `+${digits}` : s.url.replace(/^https?:\/\//, '');
        } else if (s.platform === 'youtube' && parts[0] === 'channel') {
          username = s.url.replace(/^https?:\/\//, '');
        } else if (!last || reserved.has(last.toLowerCase()) || (parts.length > 1 && reserved.has(parts[0].toLowerCase()) && s.platform !== 'youtube')) {
          username = s.url.replace(/^https?:\/\//, '');
        } else {
          username = `@${last}`;
        }
      } catch { username = s.url; }
      return { platform: s.platform, label: SOCIAL_LABELS[s.platform] || s.platform, username, url: s.url };
    });
}
