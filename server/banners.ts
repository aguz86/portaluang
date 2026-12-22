import crypto from 'crypto';
import type express from 'express';

// Banner slider beranda Portal Uang.
// Disimpan server di app_state key `home_banners`, dikontrol admin lewat
// /api/admin/banners (di belakang adminAuthMiddleware global /api/admin).
// Publik hanya membaca banner aktif lewat /api/banners. Tidak ada gambar
// eksternal/hotlink: banner murni teks + warna tema, jadi tidak ada aset
// yang bisa diunduh dari link publik. Endpoint ini tidak pernah membaca
// data/saldo user.

const STORE_KEY = 'home_banners';
const MAX_BANNERS = 12;
export const BANNER_COLORS = ['biru', 'zamrud', 'ungu', 'kuning', 'merah-muda', 'toska', 'slate'] as const;
export const BANNER_PLACEMENTS = ['both', 'landing', 'dashboard'] as const;

export type HomeBanner = {
  id: string;
  title: string;
  text: string;
  ctaLabel: string;
  titleEn?: string;
  textEn?: string;
  ctaLabelEn?: string;
  link: string;
  color: (typeof BANNER_COLORS)[number];
  placement: (typeof BANNER_PLACEMENTS)[number];
  active: boolean;
  order: number;
};

export const DEFAULT_BANNERS: HomeBanner[] = [
  {
    id: 'banner-afiliasi',
    title: 'Program Afiliasi Komisi Berulang 30%',
    text: 'Ajak teman menggunakan Portal Uang dan terima komisi setiap kali mereka memperpanjang langganan.',
    ctaLabel: 'Lihat Program',
    titleEn: '30% Recurring Affiliate Commission',
    textEn: 'Invite friends to use Portal Uang and earn a commission every time they renew their subscription.',
    ctaLabelEn: 'View Program',
    link: '/program-afiliasi',
    color: 'zamrud',
    placement: 'both',
    active: true,
    order: 1,
  },
  {
    id: 'banner-visi-misi',
    title: 'Uang Tenang, Keputusan Jelas',
    text: 'Kenali visi dan misi Portal Uang serta cara kami membantumu tetap berada dalam anggaran.',
    ctaLabel: 'Baca Visi dan Misi',
    titleEn: 'Calm Money, Clear Decisions',
    textEn: 'Learn Portal Uang\'s vision and mission, and how we help you stay within budget.',
    ctaLabelEn: 'Read Our Vision and Mission',
    link: '/visi-misi',
    color: 'biru',
    placement: 'both',
    active: true,
    order: 2,
  },
  {
    id: 'banner-paket',
    title: 'Mulai dari Uji Coba Gratis',
    text: 'Coba semua fitur selama 24 jam, lalu lanjutkan hanya jika terasa membantu.',
    ctaLabel: 'Lihat Paket',
    titleEn: 'Start with a Free Trial',
    textEn: 'Try every feature for 24 hours, then continue only if it truly helps.',
    ctaLabelEn: 'View Plans',
    link: '/pricing',
    color: 'ungu',
    placement: 'both',
    active: true,
    order: 3,
  },
];

const cleanText = (value: unknown, max: number) =>
  String(value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

function cleanLink(value: unknown): string | null {
  const link = String(value ?? '').trim().slice(0, 500);
  if (!link) return '';
  // Tautan internal aplikasi: hanya route yang benar-benar ada,
  // agar admin tidak menyimpan link rusak ke banner publik.
  if (link.startsWith('/') && !link.startsWith('//')) {
    const path = link.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const publicRoutes = ['/', '/affiliate', '/program-afiliasi', '/pricing', '/landing/pro', '/features', '/about', '/visi-misi', '/faq', '/blog', '/contact', '/login', '/register', '/checkout', '/forgot-password', '/legal/privacy', '/legal/terms'];
    const appRoutes = ['dashboard', 'budget', 'transactions', 'transactions/new', 'bills', 'goals', 'investments', 'accounts', 'net-worth', 'payday', 'profile', 'reports', 'settings', 'guide', 'settings/telegram', 'billing/checkout', 'billing/success'];
    if (publicRoutes.includes(path)) return link;
    if (path === '/app') return link;
    if (path.startsWith('/app/') && appRoutes.includes(path.slice(5))) return link;
    return null;
  }
  // Tautan luar hanya https, tanpa kredensial tertanam.
  try {
    const url = new URL(link);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.toString();
  } catch { /* invalid */ }
  return null;
}

export function sanitizeBanners(input: unknown): { banners: HomeBanner[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Data banner harus berupa daftar.' };
  if (input.length > MAX_BANNERS) return { error: `Maksimal ${MAX_BANNERS} banner.` };

  const seen = new Set<string>();
  const banners: HomeBanner[] = [];
  for (let i = 0; i < input.length; i++) {
    const raw: any = input[i] || {};
    const title = cleanText(raw.title, 80);
    const text = cleanText(raw.text, 180);
    const ctaLabel = cleanText(raw.ctaLabel, 32);
    const link = cleanLink(raw.link);
    if (!title) return { error: `Banner ke-${i + 1}: judul wajib diisi.` };
    if (link === null) return { error: `Banner ke-${i + 1}: tautan harus diawali / atau https:// yang sah.` };
    if (link && !ctaLabel) return { error: `Banner ke-${i + 1}: teks tombol wajib diisi bila ada tautan.` };

    let id = cleanText(raw.id, 64).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id || seen.has(id)) id = `banner-${crypto.randomUUID()}`;
    seen.add(id);

    banners.push({
      id,
      title,
      text,
      ctaLabel,
      titleEn: cleanText(raw.titleEn, 80),
      textEn: cleanText(raw.textEn, 180),
      ctaLabelEn: cleanText(raw.ctaLabelEn, 32),
      link,
      color: (BANNER_COLORS as readonly string[]).includes(raw.color) ? raw.color : 'biru',
      placement: (BANNER_PLACEMENTS as readonly string[]).includes(raw.placement) ? raw.placement : 'both',
      active: raw.active !== false,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : i + 1,
    });
  }
  banners.sort((a, b) => a.order - b.order);
  banners.forEach((b, i) => { b.order = i + 1; });
  return { banners };
}

async function loadBanners(pool: any): Promise<HomeBanner[]> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  let data = r.rows[0]?.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
  // Belum pernah diatur admin: tampilkan banner bawaan.
  if (!Array.isArray(data)) return DEFAULT_BANNERS;
  const clean = sanitizeBanners(data);
  return 'banners' in clean ? clean.banners : DEFAULT_BANNERS;
}

async function saveBanners(pool: any, banners: HomeBanner[]) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [STORE_KEY, JSON.stringify(banners)],
  );
}

export function registerBannerRoutes(app: express.Express, pool: any) {
  // Publik: hanya banner aktif sesuai penempatan. Polling ringan dari
  // beranda membuat perubahan admin tampil realtime tanpa reload.
  app.get('/api/banners', async (req, res) => {
    try {
      const placement = String(req.query.placement || 'both');
      const banners = (await loadBanners(pool)).filter(
        (b) => b.active && (placement === 'both' || b.placement === 'both' || b.placement === placement),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, banners });
    } catch (err) {
      console.error('Load banners error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat banner.' });
    }
  });

  // Admin: daftar lengkap termasuk nonaktif. Rute /api/admin/* sudah
  // dijaga adminAuthMiddleware global di server.ts.
  app.get('/api/admin/banners', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, banners: await loadBanners(pool), colors: BANNER_COLORS, placements: BANNER_PLACEMENTS });
    } catch (err) {
      console.error('Admin load banners error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat banner.' });
    }
  });

  app.post('/api/admin/banners', async (req, res) => {
    try {
      const clean = sanitizeBanners(req.body?.banners);
      if ('error' in clean) return res.status(400).json({ success: false, error: clean.error });
      await saveBanners(pool, clean.banners);
      res.json({ success: true, banners: clean.banners, message: 'Banner tersimpan dan langsung tampil di beranda.' });
    } catch (err) {
      console.error('Admin save banners error:', err);
      res.status(500).json({ success: false, error: 'Gagal menyimpan banner.' });
    }
  });
}
