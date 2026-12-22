import crypto from 'crypto';
import type express from 'express';
import { DEFAULT_BANNERS, sanitizeBanners } from './banners';

// CMS self-hosted terintegrasi Portal Uang (pengganti Payload CMS eksternal).
//
// Keputusan teknis: Payload CMS asli adalah aplikasi Next.js tersendiri
// (runtime, build, auth admin, skema database, dan penyimpanan media
// sendiri). App Portal Uang saat ini satu instance Express + Vite di
// Altare dengan satu perintah start dan satu port, jadi Payload asli tidak
// bisa ditempel di path /admin/cms tanpa proses kedua/reverse proxy atau
// migrasi framework. Modul ini menyediakan kebutuhan yang sama untuk
// Portal Uang di dalam app dan domain yang sama: koleksi artikel, FAQ,
// halaman, banner, dan media teks, dengan draft, publish, preview di UI,
// riwayat versi, dan penyimpanan Supabase (app_state). Publish menyalin
// snapshot ke kunci publik yang sudah dipakai situs (blog_posts, faqs,
// content_<slug>, home_banners, cms_media_text) sehingga konten langsung
// tampil tanpa domain tambahan dan tanpa biaya tambahan.

export type CmsCollection = 'article' | 'faq' | 'page' | 'banner' | 'media';
export const CMS_COLLECTIONS: CmsCollection[] = ['article', 'faq', 'page', 'banner', 'media'];

export interface CmsFields {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  order: number;
  link: string;
  ctaLabel: string;
  color: string;
  placement: string;
  mediaUrl: string;
  altText: string;
  seoTitle: string;
  seoDescription: string;
}

export interface CmsVersion {
  id: string;
  savedAt: string;
  action: 'draft' | 'publish' | 'unpublish' | 'restore' | 'seed';
  fields: CmsFields;
}

export interface CmsEntry extends CmsFields {
  id: string;
  collection: CmsCollection;
  status: 'draft' | 'published';
  hasUnpublishedChanges: boolean;
  publishedSnapshot: CmsFields | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  version: number;
  history: CmsVersion[];
}

interface CmsStore {
  entries: CmsEntry[];
  seededAt: string;
}

const STORE_KEY = 'cms_studio';
const MAX_ENTRIES = 500;
const MAX_HISTORY = 20;
const PAGE_IDS = ['about', 'features', 'blog', 'faq', 'privacy', 'terms', 'visi-misi', 'contact'];

const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const slugify = (value: unknown) =>
  clean(value, 120)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

function parseData(value: any): any {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value ?? null;
}

async function readKey(pool: any, key: string): Promise<any> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [key]);
  return r.rows.length ? parseData(r.rows[0].data) : null;
}

async function writeKey(pool: any, key: string, data: unknown) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [key, JSON.stringify(data)],
  );
}

function emptyFields(partial: Partial<CmsFields> = {}): CmsFields {
  return {
    title: '', slug: '', excerpt: '', content: '', category: '', order: 1,
    link: '', ctaLabel: '', color: 'biru', placement: 'both',
    mediaUrl: '', altText: '', seoTitle: '', seoDescription: '',
    ...partial,
  };
}

function fieldsOf(entry: CmsEntry): CmsFields {
  const { id, collection, status, hasUnpublishedChanges, publishedSnapshot, createdAt, updatedAt, publishedAt, version, history, ...fields } = entry as any;
  return emptyFields(fields);
}

function makeEntry(collection: CmsCollection, id: string, fields: Partial<CmsFields>, published: boolean): CmsEntry {
  const now = new Date().toISOString();
  const cleanFields = emptyFields(fields);
  return {
    ...cleanFields,
    id,
    collection,
    status: published ? 'published' : 'draft',
    hasUnpublishedChanges: false,
    publishedSnapshot: published ? { ...cleanFields } : null,
    createdAt: now,
    updatedAt: now,
    publishedAt: published ? now : null,
    version: 1,
    history: [{ id: `v_${crypto.randomUUID()}`, savedAt: now, action: 'seed', fields: { ...cleanFields } }],
  };
}

async function seedStore(pool: any): Promise<CmsStore> {
  const entries: CmsEntry[] = [];
  const [posts, faqs, banners] = await Promise.all([
    readKey(pool, 'blog_posts'),
    readKey(pool, 'faqs'),
    readKey(pool, 'home_banners'),
  ]);

  if (Array.isArray(posts)) {
    for (const p of posts.slice(0, 200)) {
      if (!p?.title) continue;
      entries.push(makeEntry('article', String(p.id || `article-${crypto.randomUUID()}`), {
        title: clean(p.title, 180), slug: slugify(p.slug || p.title),
        excerpt: clean(p.excerpt, 600), content: clean(p.content, 100000),
        category: clean(p.category || 'Edukasi Finansial', 80),
        mediaUrl: clean(p.coverImage, 1000), seoTitle: clean(p.seoTitle, 180),
        seoDescription: clean(p.seoDescription, 400),
      }, p.status !== 'draft'));
    }
  }

  if (Array.isArray(faqs)) {
    for (const f of faqs.slice(0, 200)) {
      if (!f?.question) continue;
      entries.push(makeEntry('faq', String(f.id || `faq-${crypto.randomUUID()}`), {
        title: clean(f.question, 300), slug: slugify(f.question),
        content: clean(f.answer, 20000), order: Number(f.order) || entries.length + 1,
      }, true));
    }
  }

  const bannerList = Array.isArray(banners) ? banners : DEFAULT_BANNERS;
  for (const b of bannerList.slice(0, 12)) {
    if (!b?.title) continue;
    entries.push(makeEntry('banner', String(b.id || `banner-${crypto.randomUUID()}`), {
      title: clean(b.title, 120), slug: slugify(b.title), content: clean(b.text, 400),
      link: clean(b.link, 500), ctaLabel: clean(b.ctaLabel, 60),
      color: clean(b.color || 'biru', 30), placement: clean(b.placement || 'both', 30),
      order: Number(b.order) || 1,
    }, b.active !== false));
  }

  for (const pageId of PAGE_IDS) {
    const page = await readKey(pool, `content_${pageId}`);
    if (page && (page.title || page.content)) {
      entries.push(makeEntry('page', `page-${pageId}`, {
        title: clean(page.title || pageId, 180), slug: pageId,
        content: clean(page.content, 100000), excerpt: clean(page.excerpt, 600),
        seoTitle: clean(page.seoTitle, 180), seoDescription: clean(page.seoDescription, 400),
      }, true));
    }
  }

  const store: CmsStore = { entries, seededAt: new Date().toISOString() };
  await writeKey(pool, STORE_KEY, store);
  return store;
}

async function loadStore(pool: any): Promise<CmsStore> {
  const data = await readKey(pool, STORE_KEY);
  if (data && Array.isArray(data.entries)) return data as CmsStore;
  return seedStore(pool);
}

async function saveStore(pool: any, store: CmsStore) {
  await writeKey(pool, STORE_KEY, store);
}

function validateFields(collection: CmsCollection, raw: any): { fields: CmsFields } | { error: string } {
  const fields = emptyFields({
    title: clean(raw?.title, 300),
    slug: slugify(raw?.slug || raw?.title),
    excerpt: clean(raw?.excerpt, 600),
    content: clean(raw?.content, 100000),
    category: clean(raw?.category, 80),
    order: Math.max(1, Math.min(9999, Number(raw?.order) || 1)),
    link: clean(raw?.link, 500),
    ctaLabel: clean(raw?.ctaLabel, 60),
    color: ['biru', 'zamrud', 'ungu', 'kuning', 'merah-muda', 'toska', 'slate'].includes(raw?.color) ? raw.color : 'biru',
    placement: ['both', 'landing', 'dashboard'].includes(raw?.placement) ? raw.placement : 'both',
    mediaUrl: clean(raw?.mediaUrl, 1000),
    altText: clean(raw?.altText, 300),
    seoTitle: clean(raw?.seoTitle, 180),
    seoDescription: clean(raw?.seoDescription, 400),
  });
  if (!fields.title) return { error: 'Judul wajib diisi.' };
  if (!fields.slug) return { error: 'Slug wajib diisi dan hanya boleh huruf kecil, angka, dan tanda hubung.' };
  if (collection !== 'media' && !fields.content) return { error: 'Isi konten wajib diisi.' };
  if (collection === 'media' && !fields.mediaUrl && !fields.content) {
    return { error: 'Media teks wajib memiliki URL media atau teks keterangan.' };
  }
  for (const url of [fields.link, fields.mediaUrl]) {
    if (!url) continue;
    if (url.startsWith('/') && !url.startsWith('//')) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        return { error: 'Tautan harus diawali / atau https:// yang sah tanpa kredensial.' };
      }
    } catch {
      return { error: 'Tautan harus diawali / atau https:// yang sah.' };
    }
  }
  return { fields };
}

function pushHistory(entry: CmsEntry, action: CmsVersion['action']) {
  entry.history = [
    { id: `v_${crypto.randomUUID()}`, savedAt: new Date().toISOString(), action, fields: fieldsOf(entry) },
    ...(entry.history || []),
  ].slice(0, MAX_HISTORY);
}

// Salin snapshot terbit ke kunci publik yang sudah dibaca situs. Item yang
// tidak dikelola CMS (dibuat lewat menu lama) dipertahankan.
async function syncPublished(pool: any, store: CmsStore) {
  const managedIds = new Set(store.entries.map((e) => e.id));
  const published = store.entries.filter((e) => e.publishedSnapshot);

  const existingPosts = await readKey(pool, 'blog_posts');
  const keptPosts = Array.isArray(existingPosts)
    ? existingPosts.filter((p: any) => !managedIds.has(String(p.id)))
    : [];
  const cmsPosts = published
    .filter((e) => e.collection === 'article')
    .map((e) => {
      const f = e.publishedSnapshot!;
      return {
        id: e.id, title: f.title, slug: f.slug, content: f.content, excerpt: f.excerpt,
        coverImage: f.mediaUrl, category: f.category || 'Edukasi Finansial',
        author: 'Tim Portal Uang', seoTitle: f.seoTitle, seoDescription: f.seoDescription,
        createdAt: e.createdAt, updatedAt: e.updatedAt, status: 'published', source: 'local',
      };
    });
  await writeKey(pool, 'blog_posts', [...cmsPosts, ...keptPosts]);

  const existingFaqs = await readKey(pool, 'faqs');
  const keptFaqs = Array.isArray(existingFaqs)
    ? existingFaqs.filter((f: any) => !managedIds.has(String(f.id)))
    : [];
  const cmsFaqs = published
    .filter((e) => e.collection === 'faq')
    .map((e) => ({ id: e.id, question: e.publishedSnapshot!.title, answer: e.publishedSnapshot!.content, order: e.publishedSnapshot!.order }));
  await writeKey(pool, 'faqs', [...cmsFaqs, ...keptFaqs].sort((a, b) => (a.order || 0) - (b.order || 0)));

  for (const entry of store.entries.filter((e) => e.collection === 'page')) {
    if (entry.publishedSnapshot) {
      const f = entry.publishedSnapshot;
      await writeKey(pool, `content_${f.slug}`, {
        title: f.title, content: f.content, excerpt: f.excerpt,
        seoTitle: f.seoTitle, seoDescription: f.seoDescription,
        updatedAt: entry.updatedAt, source: 'local',
      });
    }
  }

  const existingBanners = await readKey(pool, 'home_banners');
  const keptBanners = Array.isArray(existingBanners)
    ? existingBanners.filter((b: any) => !managedIds.has(String(b.id)))
    : [];
  const cmsBanners = published
    .filter((e) => e.collection === 'banner')
    .map((e) => {
      const f = e.publishedSnapshot!;
      return {
        id: e.id, title: f.title, text: f.content, ctaLabel: f.ctaLabel, link: f.link,
        color: f.color, placement: f.placement, active: true, order: f.order,
      };
    });
  const cleanBanners = sanitizeBanners([...cmsBanners, ...keptBanners].slice(0, 12));
  if ('banners' in cleanBanners) await writeKey(pool, 'home_banners', cleanBanners.banners);

  const media = published
    .filter((e) => e.collection === 'media')
    .map((e) => ({ id: e.id, ...e.publishedSnapshot }));
  await writeKey(pool, 'cms_media_text', media);
}

export function registerCmsStudioRoutes(
  app: express.Express,
  pool: any,
  inspect?: (value: unknown) => { isMalicious: boolean; reason?: string },
) {
  const guard = (value: unknown) => {
    if (!inspect) return null;
    const check = inspect(value);
    return check.isMalicious ? check.reason || 'Konten ditolak pemeriksaan keamanan.' : null;
  };

  app.get('/api/cms/media', async (_req, res) => {
    try {
      const media = await readKey(pool, 'cms_media_text');
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: Array.isArray(media) ? media : [] });
    } catch {
      res.status(500).json({ success: false, error: 'Gagal memuat media CMS.' });
    }
  });

  app.get('/api/admin/cms/studio', async (_req, res) => {
    try {
      const store = await loadStore(pool);
      const stats = Object.fromEntries(
        CMS_COLLECTIONS.map((c) => [c, {
          total: store.entries.filter((e) => e.collection === c).length,
          published: store.entries.filter((e) => e.collection === c && e.publishedSnapshot).length,
          draft: store.entries.filter((e) => e.collection === c && !e.publishedSnapshot).length,
        }]),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        mode: 'integrated-self-hosted',
        collections: CMS_COLLECTIONS,
        entries: store.entries,
        stats,
        seededAt: store.seededAt,
      });
    } catch (err) {
      console.error('CMS studio load error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat CMS terintegrasi.' });
    }
  });

  app.post('/api/admin/cms/studio/entry', async (req, res) => {
    try {
      const collection = String(req.body?.collection || '') as CmsCollection;
      if (!CMS_COLLECTIONS.includes(collection)) {
        return res.status(400).json({ success: false, error: 'Koleksi CMS tidak dikenal.' });
      }
      const validated = validateFields(collection, req.body);
      if ('error' in validated) return res.status(400).json({ success: false, error: validated.error });
      const blocked = guard(validated.fields);
      if (blocked) return res.status(400).json({ success: false, error: blocked });

      const store = await loadStore(pool);
      const id = clean(req.body?.id, 100) || `${collection}-${crypto.randomUUID()}`;
      const duplicate = store.entries.find(
        (e) => e.id !== id && e.collection === collection && e.slug === validated.fields.slug,
      );
      if (duplicate) {
        return res.status(400).json({ success: false, error: `Slug "${validated.fields.slug}" sudah dipakai di koleksi ini.` });
      }

      let entry = store.entries.find((e) => e.id === id);
      const now = new Date().toISOString();
      if (!entry) {
        if (store.entries.length >= MAX_ENTRIES) {
          return res.status(400).json({ success: false, error: `Maksimal ${MAX_ENTRIES} entri CMS.` });
        }
        entry = makeEntry(collection, id, validated.fields, false);
        entry.history = [];
        store.entries.unshift(entry);
      } else {
        if (entry.collection !== collection) {
          return res.status(400).json({ success: false, error: 'Koleksi entri tidak bisa diubah.' });
        }
        Object.assign(entry, validated.fields);
      }
      entry.updatedAt = now;
      entry.version = (entry.version || 0) + 1;
      entry.status = entry.publishedSnapshot ? 'published' : 'draft';
      entry.hasUnpublishedChanges = entry.publishedSnapshot
        ? JSON.stringify(fieldsOf(entry)) !== JSON.stringify(entry.publishedSnapshot)
        : false;
      pushHistory(entry, 'draft');
      await saveStore(pool, store);
      res.json({ success: true, entry, message: 'Draf tersimpan di Supabase. Konten publik belum berubah sampai diterbitkan.' });
    } catch (err) {
      console.error('CMS studio save error:', err);
      res.status(500).json({ success: false, error: 'Gagal menyimpan draf CMS.' });
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/publish', async (req, res) => {
    try {
      const store = await loadStore(pool);
      const entry = store.entries.find((e) => e.id === String(req.params.id));
      if (!entry) return res.status(404).json({ success: false, error: 'Entri CMS tidak ditemukan.' });
      const validated = validateFields(entry.collection, fieldsOf(entry));
      if ('error' in validated) return res.status(400).json({ success: false, error: validated.error });
      const blocked = guard(validated.fields);
      if (blocked) return res.status(400).json({ success: false, error: blocked });
      Object.assign(entry, validated.fields);
      entry.publishedSnapshot = { ...validated.fields };
      entry.status = 'published';
      entry.hasUnpublishedChanges = false;
      entry.publishedAt = new Date().toISOString();
      entry.updatedAt = entry.publishedAt;
      entry.version = (entry.version || 0) + 1;
      pushHistory(entry, 'publish');
      await saveStore(pool, store);
      await syncPublished(pool, store);
      res.json({ success: true, entry, message: 'Konten diterbitkan dan langsung tampil di situs.' });
    } catch (err) {
      console.error('CMS studio publish error:', err);
      res.status(500).json({ success: false, error: 'Gagal menerbitkan konten CMS.' });
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/unpublish', async (req, res) => {
    try {
      const store = await loadStore(pool);
      const entry = store.entries.find((e) => e.id === String(req.params.id));
      if (!entry) return res.status(404).json({ success: false, error: 'Entri CMS tidak ditemukan.' });
      const oldSlug = entry.publishedSnapshot?.slug;
      entry.publishedSnapshot = null;
      entry.status = 'draft';
      entry.hasUnpublishedChanges = false;
      entry.publishedAt = null;
      entry.updatedAt = new Date().toISOString();
      entry.version = (entry.version || 0) + 1;
      pushHistory(entry, 'unpublish');
      await saveStore(pool, store);
      await syncPublished(pool, store);
      if (entry.collection === 'page' && oldSlug) {
        await pool.query('DELETE FROM app_state WHERE id = $1', [`content_${oldSlug}`]);
      }
      res.json({ success: true, entry, message: 'Konten ditarik dari publik dan kembali menjadi draf.' });
    } catch (err) {
      console.error('CMS studio unpublish error:', err);
      res.status(500).json({ success: false, error: 'Gagal menarik konten CMS.' });
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/restore', async (req, res) => {
    try {
      const store = await loadStore(pool);
      const entry = store.entries.find((e) => e.id === String(req.params.id));
      if (!entry) return res.status(404).json({ success: false, error: 'Entri CMS tidak ditemukan.' });
      const version = (entry.history || []).find((v) => v.id === String(req.body?.versionId || ''));
      if (!version) return res.status(404).json({ success: false, error: 'Versi CMS tidak ditemukan.' });
      Object.assign(entry, version.fields);
      entry.updatedAt = new Date().toISOString();
      entry.version = (entry.version || 0) + 1;
      entry.hasUnpublishedChanges = entry.publishedSnapshot
        ? JSON.stringify(fieldsOf(entry)) !== JSON.stringify(entry.publishedSnapshot)
        : false;
      pushHistory(entry, 'restore');
      await saveStore(pool, store);
      res.json({ success: true, entry, message: 'Versi lama dipulihkan sebagai draf. Terbitkan untuk menampilkannya.' });
    } catch (err) {
      console.error('CMS studio restore error:', err);
      res.status(500).json({ success: false, error: 'Gagal memulihkan versi CMS.' });
    }
  });

  app.delete('/api/admin/cms/studio/entry/:id', async (req, res) => {
    try {
      const store = await loadStore(pool);
      const entry = store.entries.find((e) => e.id === String(req.params.id));
      if (!entry) return res.status(404).json({ success: false, error: 'Entri CMS tidak ditemukan.' });
      const oldSlug = entry.publishedSnapshot?.slug;
      store.entries = store.entries.filter((e) => e.id !== entry.id);
      await saveStore(pool, store);
      await syncPublished(pool, store);
      if (entry.collection === 'page' && oldSlug) {
        await pool.query('DELETE FROM app_state WHERE id = $1', [`content_${oldSlug}`]);
      }
      res.json({ success: true, message: 'Entri CMS dihapus.' });
    } catch (err) {
      console.error('CMS studio delete error:', err);
      res.status(500).json({ success: false, error: 'Gagal menghapus entri CMS.' });
    }
  });
}
