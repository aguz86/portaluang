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
  // Hanya angka / string desimal polos yang sah: boolean/null/array/
  // string kosong/hex/notasi ilmiah dari data rusak sebelumnya
  // terkonversi Number() jadi kecepatan nyata (true -> 120 ms,
  // null -> 120 ms) dan mengubah efek ketik hero tanpa admin mengatur.
  // Nilai sah + batas clamp lama tidak berubah.
  const raw = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^[+-]?\d+(\.\d+)?$/.test(value.trim())
      ? Number(value.trim())
      : NaN;
  const n = Math.round(raw);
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

const cleanText = (value: unknown, max: number) => {
  // Hanya string yang sah: objek/angka/boolean dari data rusak
  // sebelumnya jadi "[object Object]"/"123" dan lolos sebagai
  // tagline/alamat publik. Potong per code point agar emoji di tepi
  // batas tidak terbelah jadi karakter rusak.
  if (typeof value !== 'string') return '';
  const text = value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, max).join('').trim();
};

// Setegas email akun: lokal 1-64 tanpa titik tepi/dobel, domain
// berlabel alnum/hubung tidak di tepi, TLD huruf >=2 atau punycode
// IDN (xn--...). Pola longgar lama menerima ".a@b.co", "a..b@c.co",
// "a@-domain-.com", "a@c..com" sebagai email kontak publik.
const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9](?:[A-Za-z0-9-]{0,57}[A-Za-z0-9])?)$/;

export function isValidContactEmail(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= 254
    && value.split('@')[0].length <= 64
    && EMAIL_RE.test(value);
}

// Host resmi per platform, selaras allowlist ikon footer client:
// ikon berlabel Instagram/Facebook/dst tidak boleh menaut ke host
// lain yang menyamar sebagai akun resmi bila data admin/API salah.
// Subdomain resmi tetap sah; host mirip "instagram.com.evil.test"
// ditolak.
const SOCIAL_HOSTS: Record<SocialPlatform, string[]> = {
  instagram: ['instagram.com', 'instagr.am'],
  facebook: ['facebook.com', 'fb.com', 'fb.me', 'fb.watch'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  telegram: ['t.me', 'telegram.me', 'telegram.org'],
  x: ['x.com', 'twitter.com'],
  whatsapp: ['wa.me', 'whatsapp.com'],
  threads: ['threads.net', 'threads.com'],
};

function cleanHttpsUrl(value: unknown, platform: SocialPlatform): string | null {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (!url) return '';
  // Tautan kepanjangan ditolak, bukan dipotong diam-diam jadi URL lain.
  if (url.length > 500) return null;
  try {
    const parsed = new URL(url);
    // Titik akar FQDN ("instagram.com.") adalah host resmi yang sama.
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    const hostOk = SOCIAL_HOSTS[platform].some((h) => host === h || host.endsWith(`.${h}`));
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password && hostOk) {
      return parsed.toString();
    }
  } catch { /* invalid */ }
  return null;
}

export function sanitizeSiteSettings(input: any): { settings: SiteSettings } | { error: string } {
  const tagline = cleanText(input?.tagline, 90);
  const contactEmail = cleanText(input?.contactEmail, 254).toLowerCase();
  const address = cleanText(input?.address, 240);
  // Simbol/emoji saja ("---", "!!!") bukan tagline/alamat asli.
  if (!/[\p{L}\p{N}]/u.test(tagline)) return { error: 'Tagline web wajib diisi.' };
  if (!isValidContactEmail(contactEmail)) return { error: 'Email kontak tidak valid. Contoh: support@portaluang.id' };
  if (!/[\p{L}\p{N}]/u.test(address)) return { error: 'Alamat wajib diisi.' };

  const rawSocials: any[] = Array.isArray(input?.socials) ? input.socials : [];
  const byPlatform = new Map<string, any>();
  for (const raw of rawSocials) {
    // Platform kapital/ber-spasi ("Instagram") sebelumnya dibuang
    // diam-diam sehingga ikon hilang; duplikat platform: entri
    // pertama yang dipakai, entri kosong berikutnya tidak menimpa
    // link aktif yang sudah sah.
    const platform = typeof raw?.platform === 'string' ? raw.platform.trim().toLowerCase() : '';
    if ((SOCIAL_PLATFORMS as readonly string[]).includes(platform) && !byPlatform.has(platform)) {
      byPlatform.set(platform, raw);
    }
  }

  const socials: SocialLink[] = [];
  for (const platform of SOCIAL_PLATFORMS) {
    const raw = byPlatform.get(platform) || {};
    const url = cleanHttpsUrl(raw.url, platform);
    if (url === null) {
      return { error: `Link ${platform} harus URL https resmi ${platform} yang sah, contoh https://${platform}.com/namaakun` };
    }
    // "true" string dari API parsial selaras cleanBool client;
    // "false"/0 tetap nonaktif.
    const active = raw.active === true
      || (typeof raw.active === 'string' && raw.active.trim().toLowerCase() === 'true');
    if (active && !url) return { error: `Link ${platform} wajib diisi bila iconnya diaktifkan.` };
    socials.push({ platform, url, active });
  }

  return { settings: { tagline, contactEmail, address, socials, heroTypingSpeedMs: clampHeroTypingSpeed(input?.heroTypingSpeedMs) } };
}

const cloneDefaults = (): SiteSettings => ({
  ...DEFAULT_SITE_SETTINGS,
  socials: DEFAULT_SITE_SETTINGS.socials.map((s) => ({ ...s })),
});

// Data tersimpan sebagian rusak (satu link sosmed host asing, email
// lama tidak sah) sebelumnya menggagalkan seluruh sanitize sehingga
// tagline/email/alamat/kecepatan hero yang sah ikut kembali ke
// bawaan. Di jalur baca, field yang sah dipertahankan per field;
// jalur simpan admin tetap ketat dengan pesan error.
function salvageSiteSettings(data: any): SiteSettings {
  const settings = cloneDefaults();
  const tagline = cleanText(data?.tagline, 90);
  if (/[\p{L}\p{N}]/u.test(tagline)) settings.tagline = tagline;
  const contactEmail = cleanText(data?.contactEmail, 254).toLowerCase();
  if (isValidContactEmail(contactEmail)) settings.contactEmail = contactEmail;
  const address = cleanText(data?.address, 240);
  if (/[\p{L}\p{N}]/u.test(address)) settings.address = address;
  settings.heroTypingSpeedMs = clampHeroTypingSpeed(data?.heroTypingSpeedMs);
  // Sosmed diselamatkan per platform: satu link rusak/host asing
  // tidak membuang link platform lain yang sah.
  const rawSocials: any[] = Array.isArray(data?.socials) ? data.socials : [];
  const byPlatform = new Map<string, any>();
  for (const raw of rawSocials) {
    const platform = typeof raw?.platform === 'string' ? raw.platform.trim().toLowerCase() : '';
    if ((SOCIAL_PLATFORMS as readonly string[]).includes(platform) && !byPlatform.has(platform)) {
      byPlatform.set(platform, raw);
    }
  }
  settings.socials = SOCIAL_PLATFORMS.map((platform) => {
    const raw = byPlatform.get(platform) || {};
    const url = cleanHttpsUrl(raw.url, platform) || '';
    const active = Boolean(url) && (raw.active === true
      || (typeof raw.active === 'string' && raw.active.trim().toLowerCase() === 'true'));
    return { platform, url, active };
  });
  return settings;
}

export async function loadSiteSettings(pool: any): Promise<SiteSettings> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  let data = r.rows[0]?.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const clean = sanitizeSiteSettings(data);
    if ('settings' in clean) return clean.settings;
    return salvageSiteSettings(data);
  }
  // Belum pernah diatur lewat menu baru: warisi email + sosmed lama dari
  // global_settings (menu Pengaturan Sistem lama) agar link yang sudah
  // terpasang tidak hilang.
  try {
    const g = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
    let gd = g.rows[0]?.data;
    if (typeof gd === 'string') { try { gd = JSON.parse(gd); } catch { gd = null; } }
    if (gd && typeof gd === 'object' && !Array.isArray(gd)) {
      const legacy = gd.socials && typeof gd.socials === 'object' && !Array.isArray(gd.socials) ? gd.socials : {};
      const merged = {
        ...cloneDefaults(),
        contactEmail: typeof gd.supportEmail === 'string' && gd.supportEmail
          ? gd.supportEmail
          : DEFAULT_SITE_SETTINGS.contactEmail,
        socials: SOCIAL_PLATFORMS.map((platform) => {
          const url = typeof legacy[platform] === 'string' ? legacy[platform] : '';
          return { platform, url, active: Boolean(url) };
        }),
      };
      const clean = sanitizeSiteSettings(merged);
      if ('settings' in clean) return clean.settings;
      // Satu link warisan host asing/email lama rusak tidak boleh
      // membuang link warisan lain yang sah.
      return salvageSiteSettings(merged);
    }
  } catch { /* abaikan, pakai bawaan */ }
  // Kloning: pemanggil tidak boleh memutasi objek bawaan bersama.
  return cloneDefaults();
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
  // Pengaturan parsial/rusak tidak boleh meng-crash pemanggil
  // (invoice/kontak): hanya baris aktif ber-url string yang dipakai.
  const socials = Array.isArray(settings?.socials) ? settings.socials : [];
  return socials
    .filter((s) => s && s.active === true && typeof s.url === 'string' && s.url)
    .map((s) => {
      let username = '';
      try {
        const parsed = new URL(s.url);
        const parts = parsed.pathname.split('/').filter(Boolean).map((part) => {
          try { return decodeURIComponent(part); } catch { return part; }
        });
        const last = (parts[parts.length - 1] || '').replace(/^@/, '');
        if (s.platform === 'whatsapp') {
          // api.whatsapp.com/send?phone=628... nomornya di query,
          // bukan segmen path terakhir ("send").
          const phone = (parsed.searchParams.get('phone') || '').replace(/\D/g, '');
          const digits = phone || last.replace(/\D/g, '');
          username = digits ? `+${digits}` : s.url.replace(/^https?:\/\//, '');
        } else if (s.platform === 'youtube' && parts[0] === 'channel') {
          username = s.url.replace(/^https?:\/\//, '');
        } else if (!last || reserved.has(last.toLowerCase()) || (parts.length > 1 && reserved.has(parts[0].toLowerCase()) && s.platform !== 'youtube')) {
          username = s.url.replace(/^https?:\/\//, '');
        } else {
          username = `@${last}`;
        }
      } catch { username = s.url; }
      username = [...username].slice(0, 80).join('');
      return { platform: s.platform, label: SOCIAL_LABELS[s.platform] || s.platform, username, url: s.url };
    });
}
