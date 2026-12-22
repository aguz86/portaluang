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
// halaman, banner, dan media (URL atau unggahan gambar biner), dengan
// draft, publish, preview di UI, riwayat versi, dan penyimpanan Supabase
// (app_state). Publish menyalin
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
  // Versi Inggris opsional; kosong = tampil versi Indonesia (fallback jujur).
  titleEn: string;
  excerptEn: string;
  contentEn: string;
  categoryEn: string;
  ctaLabelEn: string;
  altTextEn: string;
  seoTitleEn: string;
  seoDescriptionEn: string;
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
  // Revisi monoton untuk compare-and-swap: simpan hanya bila revisi di
  // database masih sama dengan yang dibaca, agar admin yang membuka CMS
  // bersamaan tidak saling menimpa diam-diam.
  revision?: number;
}

const STORE_KEY = 'cms_studio';
const LOCK_KEY = 'cms_studio_lock';
const MEDIA_BLOB_PREFIX = 'cms_media_blob_';
const MAX_ENTRIES = 500;
const MAX_HISTORY = 20;
// Unggahan media biner Rp0 di Supabase app_state (baris terpisah per berkas,
// bukan di baris cms_studio agar daftar entri tetap ringan). Batas tegas
// menjaga kuota Supabase gratis dan backup 30 menit: blob media dikecualikan
// dari autobackup (lihat server/dbBackup.ts).
export const CMS_MEDIA_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const CMS_MEDIA_MAX_TOTAL_BYTES = 24 * 1024 * 1024;
export const CMS_MEDIA_MAX_FILES = 100;
const CMS_MEDIA_MAX_DIMENSION = 6000;
const CMS_MEDIA_MAX_PIXELS = 25_000_000;
const LOCK_LEASE_MS = 45_000;
const LOCK_WAIT_MS = 12_000;

class CmsHttpError extends Error {
  status: number;
  payload?: Record<string, unknown>;
  constructor(status: number, message: string, payload?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}
const conflictError = (entry?: CmsEntry) => new CmsHttpError(
  409,
  'Konten ini baru saja diubah admin lain. Muat versi terbaru dulu, lalu terapkan kembali perubahanmu agar tidak menimpa pekerjaan admin lain.',
  entry ? { conflict: true, entry } : { conflict: true },
);
const PAGE_IDS = ['about', 'features', 'blog', 'faq', 'privacy', 'terms', 'visi-misi', 'contact'];

// Hanya string (dan angka finite) yang jadi teks: objek/array/boolean dari
// data rusak sebelumnya tampil "[object Object]"/"true" ke publik.
const clean = (value: unknown, max: number) =>
  (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '')
    .trim().slice(0, max);
const parseOrder = (value: unknown, fallback = 1) => {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && /^\d{1,6}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isInteger(n) ? Math.max(1, Math.min(9999, n)) : fallback;
};
const normChoice = (value: unknown, allowed: string[], fallback: string) => {
  const v = clean(value, 30).toLowerCase();
  return allowed.includes(v) ? v : fallback;
};
const isPublishedStatus = (value: unknown) =>
  value === undefined || value === null || clean(value, 30).toLowerCase() === 'published';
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
    titleEn: '', excerptEn: '', contentEn: '', categoryEn: '', ctaLabelEn: '',
    altTextEn: '', seoTitleEn: '', seoDescriptionEn: '',
    ...partial,
  };
}

function sanitizeFields(raw: any): CmsFields {
  return emptyFields({
    title: clean(raw?.title, 300), slug: slugify(raw?.slug || raw?.title),
    excerpt: clean(raw?.excerpt, 600), content: clean(raw?.content, 100000),
    category: clean(raw?.category, 80), order: parseOrder(raw?.order),
    link: clean(raw?.link, 500), ctaLabel: clean(raw?.ctaLabel, 60),
    color: normChoice(raw?.color, ['biru', 'zamrud', 'ungu', 'kuning', 'merah-muda', 'toska', 'slate'], 'biru'),
    placement: normChoice(raw?.placement, ['both', 'landing', 'dashboard'], 'both'),
    mediaUrl: clean(raw?.mediaUrl, 1000), altText: clean(raw?.altText, 300),
    seoTitle: clean(raw?.seoTitle, 180), seoDescription: clean(raw?.seoDescription, 400),
    titleEn: clean(raw?.titleEn, 300), excerptEn: clean(raw?.excerptEn, 600),
    contentEn: clean(raw?.contentEn, 100000), categoryEn: clean(raw?.categoryEn, 80),
    ctaLabelEn: clean(raw?.ctaLabelEn, 60), altTextEn: clean(raw?.altTextEn, 300),
    seoTitleEn: clean(raw?.seoTitleEn, 180), seoDescriptionEn: clean(raw?.seoDescriptionEn, 400),
  });
}

// Store tersimpan bisa rusak sebagian (edit manual DB/backup lama): entri
// null/koleksi tak dikenal/id hilang sebelumnya meng-crash daftar admin dan
// sync publik. Normalisasi per entri, entri sah dipertahankan.
function normalizeStore(data: any): CmsStore | null {
  if (!data || !Array.isArray(data.entries)) return null;
  const seenIds = new Set<string>();
  const entries: CmsEntry[] = [];
  for (const raw of data.entries.slice(0, MAX_ENTRIES)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const collection = clean(raw.collection, 20) as CmsCollection;
    const id = clean(raw.id, 100);
    if (!CMS_COLLECTIONS.includes(collection) || !id || seenIds.has(id)) continue;
    seenIds.add(id);
    const fields = sanitizeFields(raw);
    const snap = raw.publishedSnapshot && typeof raw.publishedSnapshot === 'object' && !Array.isArray(raw.publishedSnapshot)
      ? sanitizeFields(raw.publishedSnapshot) : null;
    const history = (Array.isArray(raw.history) ? raw.history : [])
      .filter((v: any) => v && typeof v === 'object' && clean(v.id, 100))
      .slice(0, MAX_HISTORY)
      .map((v: any) => ({
        id: clean(v.id, 100),
        savedAt: clean(v.savedAt, 40) || new Date(0).toISOString(),
        action: (['draft', 'publish', 'unpublish', 'restore', 'seed'].includes(v.action) ? v.action : 'draft') as CmsVersion['action'],
        fields: sanitizeFields(v.fields),
      }));
    const version = Number.isInteger(raw.version) && raw.version > 0 ? raw.version : 1;
    entries.push({
      ...fields, id, collection,
      status: snap ? 'published' : 'draft',
      hasUnpublishedChanges: snap ? JSON.stringify(fields) !== JSON.stringify(snap) : false,
      publishedSnapshot: snap,
      createdAt: clean(raw.createdAt, 40) || new Date(0).toISOString(),
      updatedAt: clean(raw.updatedAt, 40) || clean(raw.createdAt, 40) || new Date(0).toISOString(),
      publishedAt: snap ? (clean(raw.publishedAt, 40) || null) : null,
      version, history,
    });
  }
  const revision = Number.isInteger(data.revision) && data.revision >= 0 ? data.revision
    : typeof data.revision === 'string' && /^\d{1,15}$/.test(data.revision) ? Number(data.revision) : 0;
  return { entries, seededAt: clean(data.seededAt, 40), revision };
}

function fieldsOf(entry: CmsEntry): CmsFields {
  return sanitizeFields(entry);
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
      entries.push(makeEntry('article', clean(p.id, 100) || `article-${crypto.randomUUID()}`, {
        title: clean(p.title, 180), slug: slugify(p.slug || p.title),
        excerpt: clean(p.excerpt, 600), content: clean(p.content, 100000),
        category: clean(p.category || 'Edukasi Finansial', 80),
        mediaUrl: clean(p.coverImage, 1000), seoTitle: clean(p.seoTitle, 180),
        seoDescription: clean(p.seoDescription, 400),
        titleEn: clean(p.titleEn, 300), excerptEn: clean(p.excerptEn, 600),
        contentEn: clean(p.contentEn, 100000), categoryEn: clean(p.categoryEn, 80),
        seoTitleEn: clean(p.seoTitleEn, 180), seoDescriptionEn: clean(p.seoDescriptionEn, 400),
      }, isPublishedStatus(p.status)));
    }
  }

  if (Array.isArray(faqs)) {
    for (const f of faqs.slice(0, 200)) {
      if (!f?.question) continue;
      entries.push(makeEntry('faq', clean(f.id, 100) || `faq-${crypto.randomUUID()}`, {
        title: clean(f.question, 300), slug: slugify(f.question),
        content: clean(f.answer, 20000), order: parseOrder(f.order, entries.length + 1),
        titleEn: clean(f.questionEn, 300), contentEn: clean(f.answerEn, 20000),
      }, isPublishedStatus(f.status)));
    }
  }

  const bannerList = Array.isArray(banners) ? banners : DEFAULT_BANNERS;
  for (const b of bannerList.slice(0, 12)) {
    if (!b?.title) continue;
    entries.push(makeEntry('banner', clean(b.id, 100) || `banner-${crypto.randomUUID()}`, {
      title: clean(b.title, 120), slug: slugify(b.title), content: clean(b.text, 400),
      link: clean(b.link, 500), ctaLabel: clean(b.ctaLabel, 60),
      titleEn: clean(b.titleEn, 120), contentEn: clean(b.textEn, 400), ctaLabelEn: clean(b.ctaLabelEn, 60),
      color: clean(b.color || 'biru', 30), placement: clean(b.placement || 'both', 30),
      order: parseOrder(b.order),
    }, b.active === true || b.active === undefined || b.active === 'true'));
  }

  for (const pageId of PAGE_IDS) {
    const page = await readKey(pool, `content_${pageId}`);
    if (page && (page.title || page.content)) {
      entries.push(makeEntry('page', `page-${pageId}`, {
        title: clean(page.title || pageId, 180), slug: pageId,
        content: clean(page.content, 100000), excerpt: clean(page.excerpt, 600),
        seoTitle: clean(page.seoTitle, 180), seoDescription: clean(page.seoDescription, 400),
        titleEn: clean(page.titleEn, 300), excerptEn: clean(page.excerptEn, 600),
        contentEn: clean(page.contentEn, 100000),
        seoTitleEn: clean(page.seoTitleEn, 180), seoDescriptionEn: clean(page.seoDescriptionEn, 400),
      }, true));
    }
  }

  const store: CmsStore = normalizeStore({ entries, seededAt: new Date().toISOString(), revision: 0 })!;
  await writeKey(pool, STORE_KEY, store);
  return store;
}

async function loadStore(pool: any): Promise<CmsStore> {
  const store = normalizeStore(await readKey(pool, STORE_KEY));
  if (store) return store;
  return seedStore(pool);
}

// Baca saja tanpa seed: rute publik tidak boleh menulis.
async function loadStoreReadOnly(pool: any): Promise<CmsStore | null> {
  return normalizeStore(await readKey(pool, STORE_KEY));
}

// Simpan compare-and-swap pada revisi. Di bawah kunci CMS ini hampir selalu
// berhasil; CAS adalah pagar kedua bila lease kunci kedaluwarsa di tengah
// operasi lambat (Prague-Tokyo) dan admin lain sempat masuk.
async function saveStore(pool: any, store: CmsStore) {
  const expected = typeof store.revision === 'number' ? store.revision : 0;
  store.revision = expected + 1;
  const r = await pool.query(
    `UPDATE app_state SET data = $2, updated_at = NOW()
     WHERE id = $1 AND (CASE WHEN data->>'revision' ~ '^\d{1,15}$' THEN (data->>'revision')::bigint ELSE 0 END) = $3
     RETURNING id`,
    [STORE_KEY, JSON.stringify(store), expected],
  );
  if (!r.rows?.length) {
    store.revision = expected;
    throw conflictError();
  }
}

// Kunci lease satu baris app_state: serialisasi semua tulis CMS antar-admin
// dan antar-instance tanpa proses/layanan tambahan. Lease kedaluwarsa
// otomatis bila pemegang kunci crash, jadi CMS tidak terkunci selamanya.
async function acquireCmsLock(pool: any): Promise<string> {
  const owner = crypto.randomUUID();
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const now = Date.now();
    const r = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
       WHERE (CASE WHEN app_state.data->>'expiresAt' ~ '^\d{1,15}$' THEN (app_state.data->>'expiresAt')::bigint ELSE 0 END) < $3
       RETURNING id`,
      [LOCK_KEY, JSON.stringify({ owner, expiresAt: now + LOCK_LEASE_MS }), now],
    );
    if (r.rows?.length) return owner;
    if (Date.now() >= deadline) {
      throw new CmsHttpError(409, 'CMS sedang diubah admin lain. Tunggu beberapa detik lalu coba lagi.', { conflict: true, locked: true });
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function releaseCmsLock(pool: any, owner: string) {
  try {
    await pool.query(
      `DELETE FROM app_state WHERE id = $1 AND data->>'owner' = $2`,
      [LOCK_KEY, owner],
    );
  } catch { /* lease akan kedaluwarsa sendiri */ }
}

async function withCmsLock<T>(pool: any, fn: (assertLock: () => Promise<void>) => Promise<T>): Promise<T> {
  const owner = await acquireCmsLock(pool);
  const assertLock = async () => {
    const r = await pool.query(
      `SELECT id FROM app_state WHERE id = $1 AND data->>'owner' = $2
       AND (CASE WHEN data->>'expiresAt' ~ '^\d{1,15}$' THEN (data->>'expiresAt')::bigint ELSE 0 END) > $3`,
      [LOCK_KEY, owner, Date.now()],
    );
    if (!r.rows?.length) throw conflictError();
  };
  try {
    return await fn(assertLock);
  } finally {
    await releaseCmsLock(pool, owner);
  }
}

function assertExpectedVersion(entry: CmsEntry, raw: unknown, required = false) {
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw conflictError(entry);
    return;
  }
  const expected = typeof raw === 'number' ? raw
    : typeof raw === 'string' && /^\d{1,9}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isInteger(expected) || expected !== (entry.version || 0)) {
    throw conflictError(entry);
  }
}

const blobIdFromMediaUrl = (url: unknown): string | null => {
  const m = String(url || '').match(/^\/api\/cms\/media\/([0-9a-f-]{36})\/file$/i);
  return m ? m[1].toLowerCase() : null;
};
export const cmsMediaUrl = (id: string) => `/api/cms/media/${id}/file`;

// Gambar blok/galeri/kolom tersimpan sebagai URL media di dalam content
// markdown, bukan hanya di field mediaUrl. Semua referensi itu wajib
// dihitung agar blob tidak terhapus cleanup dan bisa disajikan publik.
const blobIdsFromText = (text: unknown): string[] => {
  const ids: string[] = [];
  const re = /\/api\/cms\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/file/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text || '')))) ids.push(m[1].toLowerCase());
  return ids;
};
const blobIdsFromFields = (f: Partial<CmsFields> | null | undefined): string[] => [
  ...(blobIdFromMediaUrl(f?.mediaUrl) ? [blobIdFromMediaUrl(f?.mediaUrl)!] : []),
  ...blobIdsFromText(f?.content),
  ...blobIdsFromText((f as any)?.contentEn),
];

function referencedBlobIds(store: CmsStore): Set<string> {
  const ids = new Set<string>();
  for (const e of store.entries) {
    for (const id of blobIdsFromFields(e)) ids.add(id);
    for (const id of blobIdsFromFields(e.publishedSnapshot)) ids.add(id);
    for (const v of e.history || []) {
      for (const id of blobIdsFromFields(v.fields)) ids.add(id);
    }
  }
  return ids;
}

// Hapus blob yang tidak lagi dirujuk draf, snapshot terbit, maupun riwayat.
async function cleanupOrphanBlobs(pool: any, store: CmsStore, candidates: Array<string | null>) {
  const referenced = referencedBlobIds(store);
  for (const id of candidates) {
    if (id && !referenced.has(id)) {
      await pool.query('DELETE FROM app_state WHERE id = $1', [MEDIA_BLOB_PREFIX + id]);
    }
  }
}

async function mediaUsage(pool: any): Promise<{ count: number; totalBytes: number }> {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS n,
            COALESCE(SUM(CASE WHEN data->>'size' ~ '^\d{1,15}$' THEN (data->>'size')::bigint ELSE 0 END), 0)::bigint AS total
     FROM app_state WHERE id LIKE $1`,
    [MEDIA_BLOB_PREFIX + '%'],
  );
  return { count: Number(r.rows?.[0]?.n || 0), totalBytes: Number(r.rows?.[0]?.total || 0) };
}

// --- Validasi gambar biner -------------------------------------------------
// Hanya raster PNG/JPEG/WebP/GIF. SVG ditolak (bisa membawa skrip/XSS),
// begitu juga berkas yang ekstensi/MIME-nya tidak cocok dengan magic byte.
// Metadata EXIF/XMP/teks dibuang agar lokasi/perangkat admin tidak bocor.
export interface CmsImageInfo { mime: string; ext: string; width: number; height: number; buffer: Buffer }


function checkDimensions(width: number, height: number) {
  if (!width || !height || width > CMS_MEDIA_MAX_DIMENSION || height > CMS_MEDIA_MAX_DIMENSION
      || width * height > CMS_MEDIA_MAX_PIXELS) {
    throw new CmsHttpError(400, `Dimensi gambar tidak aman atau terlalu besar (maks ${CMS_MEDIA_MAX_DIMENSION}x${CMS_MEDIA_MAX_DIMENSION} dan 25 megapiksel). Kecilkan gambar lalu unggah lagi.`);
  }
}

function parsePng(buf: Buffer): CmsImageInfo {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b)) throw new CmsHttpError(400, 'Berkas bukan gambar PNG yang sah.');
  const chunks: Buffer[] = [buf.subarray(0, 8)];
  let off = 8; let width = 0; let height = 0; let sawIend = false; let first = true;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (len > buf.length || off + 12 + len > buf.length) throw new CmsHttpError(400, 'Struktur PNG rusak.');
    const chunk = buf.subarray(off, off + 12 + len);
    // CRC chunk tidak dijadikan penolakan: sebagian PNG sah di browser
    // punya CRC lama yang tidak cocok; struktur panjang chunk tetap tegas.
    if (first && type !== 'IHDR') throw new CmsHttpError(400, 'Struktur PNG rusak.');
    first = false;
    if (type === 'IHDR') { width = buf.readUInt32BE(off + 8); height = buf.readUInt32BE(off + 12); }
    if (!['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) chunks.push(Buffer.from(chunk));
    off += 12 + len;
    if (type === 'IEND') { sawIend = true; break; }
  }
  if (!sawIend) throw new CmsHttpError(400, 'Struktur PNG rusak (tidak ada penutup IEND).');
  checkDimensions(width, height);
  return { mime: 'image/png', ext: 'png', width, height, buffer: Buffer.concat(chunks) };
}

function parseJpeg(buf: Buffer): CmsImageInfo {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new CmsHttpError(400, 'Berkas bukan gambar JPEG yang sah.');
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let off = 2; let width = 0; let height = 0;
  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff) throw new CmsHttpError(400, 'Struktur JPEG rusak.');
    const marker = buf[off + 1];
    if (marker === 0xda) { // SOS: sisa data gambar disalin apa adanya
      parts.push(Buffer.from(buf.subarray(off)));
      off = buf.length;
      break;
    }
    const len = buf.readUInt16BE(off + 2);
    if (len < 2 || off + 2 + len > buf.length) throw new CmsHttpError(400, 'Struktur JPEG rusak.');
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      height = buf.readUInt16BE(off + 5);
      width = buf.readUInt16BE(off + 7);
    }
    // APP1 = EXIF/XMP, COM = komentar: dibuang demi privasi.
    if (marker !== 0xe1 && marker !== 0xfe) parts.push(Buffer.from(buf.subarray(off, off + 2 + len)));
    off += 2 + len;
  }
  const out = Buffer.concat(parts);
  if (!width || out.length < 2 || out[out.length - 2] !== 0xff || out[out.length - 1] !== 0xd9) {
    throw new CmsHttpError(400, 'Struktur JPEG rusak atau terpotong.');
  }
  checkDimensions(width, height);
  return { mime: 'image/jpeg', ext: 'jpg', width, height, buffer: out };
}

function parseGif(buf: Buffer): CmsImageInfo {
  const head = buf.toString('ascii', 0, 6);
  if (buf.length < 14 || (head !== 'GIF87a' && head !== 'GIF89a')) throw new CmsHttpError(400, 'Berkas bukan gambar GIF yang sah.');
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  checkDimensions(width, height);
  if (buf[buf.length - 1] !== 0x3b) throw new CmsHttpError(400, 'Struktur GIF rusak atau terpotong.');
  return { mime: 'image/gif', ext: 'gif', width, height, buffer: buf };
}

function parseWebp(buf: Buffer): CmsImageInfo {
  if (buf.length < 21 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new CmsHttpError(400, 'Berkas bukan gambar WebP yang sah.');
  }
  const chunks: Buffer[] = [];
  let off = 12; let width = 0; let height = 0;
  while (off + 8 <= buf.length) {
    const type = buf.toString('ascii', off, off + 4);
    const len = buf.readUInt32LE(off + 4);
    const total = 8 + len + (len % 2);
    if (off + total > buf.length) throw new CmsHttpError(400, 'Struktur WebP rusak.');
    const data = off + 8;
    if (type === 'VP8X' && len >= 10) {
      width = 1 + (buf[data + 4] | (buf[data + 5] << 8) | (buf[data + 6] << 16));
      height = 1 + (buf[data + 7] | (buf[data + 8] << 8) | (buf[data + 9] << 16));
      const copy = Buffer.from(buf.subarray(off, off + total));
      copy[8] &= ~0x0c; // matikan flag EXIF/XMP sesudah chunk-nya dibuang
      chunks.push(copy);
    } else if (type === 'VP8 ' && len >= 10) {
      width = buf.readUInt16LE(data + 6) & 0x3fff;
      height = buf.readUInt16LE(data + 8) & 0x3fff;
      chunks.push(Buffer.from(buf.subarray(off, off + total)));
    } else if (type === 'VP8L' && len >= 5) {
      const bits = buf.readUInt32LE(data + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
      chunks.push(Buffer.from(buf.subarray(off, off + total)));
    } else if (type !== 'EXIF' && type !== 'XMP ') {
      chunks.push(Buffer.from(buf.subarray(off, off + total)));
    }
    off += total;
  }
  if (!width || !chunks.length) throw new CmsHttpError(400, 'Struktur WebP rusak.');
  checkDimensions(width, height);
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length, 4);
  return { mime: 'image/webp', ext: 'webp', width, height, buffer: Buffer.concat([header, body]) };
}

export function validateCmsImage(buf: Buffer, declaredMime?: unknown): CmsImageInfo {
  if (!buf.length) throw new CmsHttpError(400, 'Berkas gambar kosong.');
  if (buf.length > CMS_MEDIA_MAX_FILE_BYTES) {
    throw new CmsHttpError(413, `Gambar maksimal ${CMS_MEDIA_MAX_FILE_BYTES / 1024 / 1024} MB agar kuota Supabase gratis aman. Kecilkan/kompres gambar lalu unggah lagi.`);
  }
  let info: CmsImageInfo;
  if (buf[0] === 0x89) info = parsePng(buf);
  else if (buf[0] === 0xff) info = parseJpeg(buf);
  else if (buf.toString('ascii', 0, 3) === 'GIF') info = parseGif(buf);
  else if (buf.toString('ascii', 0, 4) === 'RIFF') info = parseWebp(buf);
  else throw new CmsHttpError(400, 'Format tidak didukung. Unggah gambar PNG, JPEG, WebP, atau GIF. SVG dan berkas lain ditolak demi keamanan.');
  const declared = clean(declaredMime, 80).toLowerCase();
  if (declared && declared !== info.mime && !(declared === 'image/jpg' && info.mime === 'image/jpeg')) {
    throw new CmsHttpError(400, 'Jenis berkas tidak cocok dengan isi gambar. Unggah berkas gambar aslinya.');
  }
  return info;
}

function validateFields(collection: CmsCollection, raw: any): { fields: CmsFields } | { error: string } {
  const fields = emptyFields({
    title: clean(raw?.title, 300),
    slug: slugify(raw?.slug || raw?.title),
    excerpt: clean(raw?.excerpt, 600),
    content: clean(raw?.content, 100000),
    category: clean(raw?.category, 80),
    order: parseOrder(raw?.order),
    link: clean(raw?.link, 500),
    ctaLabel: clean(raw?.ctaLabel, 60),
    color: normChoice(raw?.color, ['biru', 'zamrud', 'ungu', 'kuning', 'merah-muda', 'toska', 'slate'], 'biru'),
    placement: normChoice(raw?.placement, ['both', 'landing', 'dashboard'], 'both'),
    mediaUrl: clean(raw?.mediaUrl, 1000),
    altText: clean(raw?.altText, 300),
    seoTitle: clean(raw?.seoTitle, 180),
    seoDescription: clean(raw?.seoDescription, 400),
    titleEn: clean(raw?.titleEn, 300),
    excerptEn: clean(raw?.excerptEn, 600),
    contentEn: clean(raw?.contentEn, 100000),
    categoryEn: clean(raw?.categoryEn, 80),
    ctaLabelEn: clean(raw?.ctaLabelEn, 60),
    altTextEn: clean(raw?.altTextEn, 300),
    seoTitleEn: clean(raw?.seoTitleEn, 180),
    seoDescriptionEn: clean(raw?.seoDescriptionEn, 400),
  });
  if (!fields.title) return { error: 'Judul wajib diisi.' };
  if (!fields.slug) return { error: 'Slug wajib diisi dan hanya boleh huruf kecil, angka, dan tanda hubung.' };
  if (collection !== 'media' && !fields.content) return { error: 'Isi konten wajib diisi.' };
  if (collection === 'media' && !fields.mediaUrl && !fields.content) {
    return { error: 'Media wajib memiliki unggahan gambar, URL media, atau teks keterangan.' };
  }
  if (collection === 'banner' && fields.link && !fields.ctaLabel) {
    return { error: 'Teks tombol banner wajib diisi bila ada tautan.' };
  }
  for (const url of [fields.link, fields.mediaUrl]) {
    if (!url) continue;
    // Backslash/kontrol/spasi: "/\\host-lain" dibaca browser sebagai host
    // lain, dan spasi di tengah URL membuat tautan publik rusak.
    if (/[\\\s\u0000-\u001f\u007f]/.test(url)) {
      return { error: 'Tautan harus diawali / atau https:// yang sah tanpa spasi.' };
    }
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
async function syncPublished(pool: any, store: CmsStore, assertLock?: () => Promise<void>) {
  if (assertLock) await assertLock();
  const managedIds = new Set(store.entries.map((e) => e.id));
  const published = store.entries.filter((e) => e.publishedSnapshot);

  const existingPosts = await readKey(pool, 'blog_posts');
  const keptPosts = Array.isArray(existingPosts)
    ? existingPosts.filter((p: any) => p && typeof p === 'object' && !managedIds.has(clean(p.id, 100)))
    : [];
  const cmsPosts = published
    .filter((e) => e.collection === 'article')
    .map((e) => {
      const f = e.publishedSnapshot!;
      return {
        id: e.id, title: f.title, slug: f.slug, content: f.content, excerpt: f.excerpt,
        coverImage: f.mediaUrl, category: f.category || 'Edukasi Finansial',
        author: 'Tim Portal Uang', seoTitle: f.seoTitle, seoDescription: f.seoDescription,
        titleEn: f.titleEn, excerptEn: f.excerptEn, contentEn: f.contentEn,
        categoryEn: f.categoryEn, seoTitleEn: f.seoTitleEn, seoDescriptionEn: f.seoDescriptionEn,
        createdAt: e.createdAt, updatedAt: e.updatedAt, status: 'published', source: 'local',
      };
    });
  await writeKey(pool, 'blog_posts', [...cmsPosts, ...keptPosts]);

  const existingFaqs = await readKey(pool, 'faqs');
  const keptFaqs = Array.isArray(existingFaqs)
    ? existingFaqs.filter((f: any) => f && typeof f === 'object' && !managedIds.has(clean(f.id, 100)))
    : [];
  const cmsFaqs = published
    .filter((e) => e.collection === 'faq')
    .map((e) => ({ id: e.id, question: e.publishedSnapshot!.title, answer: e.publishedSnapshot!.content, order: e.publishedSnapshot!.order, questionEn: e.publishedSnapshot!.titleEn, answerEn: e.publishedSnapshot!.contentEn }));
  await writeKey(pool, 'faqs', [...cmsFaqs, ...keptFaqs].sort((a, b) => (a.order || 0) - (b.order || 0)));

  for (const entry of store.entries.filter((e) => e.collection === 'page')) {
    if (entry.publishedSnapshot) {
      const f = entry.publishedSnapshot;
      await writeKey(pool, `content_${f.slug}`, {
        title: f.title, content: f.content, excerpt: f.excerpt,
        seoTitle: f.seoTitle, seoDescription: f.seoDescription,
        titleEn: f.titleEn, contentEn: f.contentEn, excerptEn: f.excerptEn,
        seoTitleEn: f.seoTitleEn, seoDescriptionEn: f.seoDescriptionEn,
        updatedAt: entry.updatedAt, source: 'local',
      });
    }
  }

  const existingBanners = await readKey(pool, 'home_banners');
  const keptBanners = Array.isArray(existingBanners)
    ? existingBanners.filter((b: any) => b && typeof b === 'object' && !managedIds.has(clean(b.id, 100)))
    : [];
  const cmsBanners = published
    .filter((e) => e.collection === 'banner')
    .map((e) => {
      const f = e.publishedSnapshot!;
      return {
        id: e.id, title: f.title, text: f.content, ctaLabel: f.ctaLabel, link: f.link,
        titleEn: f.titleEn, textEn: f.contentEn, ctaLabelEn: f.ctaLabelEn,
        color: f.color, placement: f.placement, active: true, order: f.order,
      };
    });
  // Satu banner lama rusak tidak boleh menggagalkan seluruh sync (banner
  // yang baru di-unpublish akan tetap tampil publik): saring per item.
  const validKeptBanners = keptBanners.filter((b: any) => 'banners' in sanitizeBanners([b]));
  const cleanBanners = sanitizeBanners([...cmsBanners, ...validKeptBanners].slice(0, 12));
  if ('banners' in cleanBanners) await writeKey(pool, 'home_banners', cleanBanners.banners);

  if (assertLock) await assertLock();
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
  const fail = (res: any, err: any, fallback: string) => {
    if (err instanceof CmsHttpError) {
      return res.status(err.status).json({ success: false, error: err.message, ...(err.payload || {}) });
    }
    console.error('CMS studio error:', err);
    return res.status(500).json({ success: false, error: fallback });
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

  const sendBlob = async (req: any, res: any, publicOnly: boolean) => {
    const id = String(req.params.id || '').toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      return res.status(404).json({ success: false, error: 'Media tidak ditemukan.' });
    }
    if (publicOnly) {
      // Berkas draf tidak pernah disajikan publik: hanya snapshot terbit
      // yang merujuk URL ini yang membuatnya bisa dibuka tanpa login.
      const store = await loadStoreReadOnly(pool);
      const url = cmsMediaUrl(id);
      const published = store?.entries.some((e) => blobIdsFromFields(e.publishedSnapshot).includes(id));
      if (!published) return res.status(404).json({ success: false, error: 'Media tidak ditemukan.' });
    }
    const blob = await readKey(pool, MEDIA_BLOB_PREFIX + id);
    const mimeExt: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
    if (!blob?.dataBase64 || !mimeExt[clean(blob.mime, 80).toLowerCase()]
        || typeof blob.dataBase64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(blob.dataBase64)
        || blob.dataBase64.length % 4 === 1) {
      return res.status(404).json({ success: false, error: 'Media tidak ditemukan.' });
    }
    const sha = /^[0-9a-f]{64}$/i.test(clean(blob.sha256, 80)) ? clean(blob.sha256, 80).toLowerCase() : id;
    const etag = `"${sha}"`;
    res.setHeader('Content-Type', clean(blob.mime, 80).toLowerCase());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `inline; filename="portal-uang-media.${mimeExt[clean(blob.mime, 80).toLowerCase()]}"`);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', publicOnly ? 'public, max-age=31536000, immutable' : 'private, no-store');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    return res.send(Buffer.from(String(blob.dataBase64), 'base64'));
  };

  app.get('/api/cms/media/:id/file', async (req, res) => {
    try { await sendBlob(req, res, true); }
    catch (err) { fail(res, err, 'Gagal memuat berkas media CMS.'); }
  });

  // Pratinjau draf untuk admin (di belakang autentikasi admin global).
  app.get('/api/admin/cms/studio/media/:id/file', async (req, res) => {
    try { await sendBlob(req, res, false); }
    catch (err) { fail(res, err, 'Gagal memuat berkas media CMS.'); }
  });

  app.get('/api/admin/cms/studio', async (_req, res) => {
    try {
      const payload = await withCmsLock(pool, async () => {
        const store = await loadStore(pool);
        const stats = Object.fromEntries(
          CMS_COLLECTIONS.map((c) => [c, {
            total: store.entries.filter((e) => e.collection === c).length,
            published: store.entries.filter((e) => e.collection === c && e.publishedSnapshot).length,
            draft: store.entries.filter((e) => e.collection === c && !e.publishedSnapshot).length,
          }]),
        );
        return {
          success: true,
          mode: 'integrated-self-hosted',
          collections: CMS_COLLECTIONS,
          entries: store.entries,
          stats,
          seededAt: store.seededAt,
          revision: store.revision || 0,
          mediaUsage: {
            ...(await mediaUsage(pool)),
            maxFiles: CMS_MEDIA_MAX_FILES,
            maxTotalBytes: CMS_MEDIA_MAX_TOTAL_BYTES,
            maxFileBytes: CMS_MEDIA_MAX_FILE_BYTES,
          },
        };
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      fail(res, err, 'Gagal memuat CMS terintegrasi.');
    }
  });

  // Unggah gambar biner: divalidasi magic byte + dimensi, metadata dibuang,
  // disimpan sebagai baris Supabase terpisah, dedupe berdasarkan SHA-256.
  app.post('/api/admin/cms/studio/media/upload', async (req, res) => {
    try {
      const rawBase64 = String(req.body?.dataBase64 || '');
      if (!rawBase64 || rawBase64.length > Math.ceil(CMS_MEDIA_MAX_FILE_BYTES * 1.4)) {
        throw new CmsHttpError(413, `Gambar maksimal ${CMS_MEDIA_MAX_FILE_BYTES / 1024 / 1024} MB agar kuota Supabase gratis aman. Kecilkan/kompres gambar lalu unggah lagi.`);
      }
      const compactBase64 = rawBase64.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compactBase64) || compactBase64.length % 4 === 1) {
        throw new CmsHttpError(400, 'Data gambar tidak sah. Unggah ulang berkas gambarnya.');
      }
      const info = validateCmsImage(Buffer.from(compactBase64, 'base64'), req.body?.mime);
      const sha256 = crypto.createHash('sha256').update(info.buffer).digest('hex');
      const fileName = clean(req.body?.fileName, 160).replace(/[^\w.\- ]+/g, '').trim() || `media.${info.ext}`;
      const result = await withCmsLock(pool, async () => {
        const existing = await pool.query(
          `SELECT id FROM app_state WHERE id LIKE $1 AND data->>'sha256' = $2 LIMIT 1`,
          [MEDIA_BLOB_PREFIX + '%', sha256],
        );
        let id = existing.rows?.[0] ? String(existing.rows[0].id).slice(MEDIA_BLOB_PREFIX.length) : '';
        if (req.body?.createEntry === true) {
          // Cek kuota entri + slug duplikat SEBELUM blob ditulis agar
          // unggahan yang ditolak tidak meninggalkan blob yatim pemakan kuota.
          const store = await loadStore(pool);
          if (store.entries.length >= MAX_ENTRIES) {
            throw new CmsHttpError(400, `Maksimal ${MAX_ENTRIES} entri CMS.`);
          }
          if (id) {
            const title0 = clean(req.body?.title, 300) || fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
            const slug0 = `${slugify(title0) || 'media'}-${id.slice(0, 8)}`;
            if (store.entries.some((e) => e.collection === 'media' && e.slug === slug0)) {
              throw new CmsHttpError(400, 'Gambar ini sudah ada sebagai entri media. Pakai entri yang sudah ada.');
            }
          }
        }
        if (!id) {
          const usage = await mediaUsage(pool);
          if (usage.count >= CMS_MEDIA_MAX_FILES || usage.totalBytes + info.buffer.length > CMS_MEDIA_MAX_TOTAL_BYTES) {
            throw new CmsHttpError(413, `Kuota media CMS penuh (maks ${CMS_MEDIA_MAX_FILES} berkas / ${CMS_MEDIA_MAX_TOTAL_BYTES / 1024 / 1024} MB di Supabase gratis). Hapus media lama yang tidak dipakai lalu unggah lagi.`);
          }
          id = crypto.randomUUID();
          await writeKey(pool, MEDIA_BLOB_PREFIX + id, {
            mime: info.mime, ext: info.ext, size: info.buffer.length,
            width: info.width, height: info.height, sha256, fileName,
            createdAt: new Date().toISOString(),
            dataBase64: info.buffer.toString('base64'),
          });
        }
        const media = {
          id, url: cmsMediaUrl(id), mime: info.mime, size: info.buffer.length,
          width: info.width, height: info.height, sha256, fileName,
        };
        let entry: CmsEntry | undefined;
        if (req.body?.createEntry === true) {
          const store = await loadStore(pool);
          if (store.entries.length >= MAX_ENTRIES) {
            throw new CmsHttpError(400, `Maksimal ${MAX_ENTRIES} entri CMS.`);
          }
          const title = clean(req.body?.title, 300) || fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
          const validated = validateFields('media', {
            title,
            slug: `${slugify(title) || 'media'}-${id.slice(0, 8)}`,
            content: clean(req.body?.content, 20000),
            mediaUrl: media.url,
            altText: clean(req.body?.altText, 300) || title,
          });
          if ('error' in validated) throw new CmsHttpError(400, validated.error);
          entry = makeEntry('media', `media-${crypto.randomUUID()}`, validated.fields, false);
          entry.history = [];
          entry.version = 1;
          pushHistory(entry, 'draft');
          store.entries.unshift(entry);
          await saveStore(pool, store);
        }
        return { media, entry, usage: await mediaUsage(pool) };
      });
      res.json({
        success: true,
        ...result,
        message: result.entry
          ? 'Gambar terunggah ke Supabase dan tersimpan sebagai draf media. Terbitkan agar tampil publik.'
          : 'Gambar terunggah ke Supabase. Simpan draf lalu terbitkan agar tampil publik.',
      });
    } catch (err) {
      fail(res, err, 'Gagal mengunggah media CMS.');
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

      const entry = await withCmsLock(pool, async () => {
        const store = await loadStore(pool);
        const suppliedId = clean(req.body?.id, 100);
        if (suppliedId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(suppliedId)) {
          throw new CmsHttpError(400, 'ID entri CMS tidak sah.');
        }
        const id = suppliedId || `${collection}-${crypto.randomUUID()}`;
        const duplicate = store.entries.find(
          (e) => e.id !== id && e.collection === collection && e.slug === validated.fields.slug,
        );
        if (duplicate) {
          throw new CmsHttpError(400, `Slug "${validated.fields.slug}" sudah dipakai di koleksi ini.`);
        }
        let current = store.entries.find((e) => e.id === id);
        const orphanCandidates: Array<string | null> = [];
        if (!current) {
          if (store.entries.length >= MAX_ENTRIES) {
            throw new CmsHttpError(400, `Maksimal ${MAX_ENTRIES} entri CMS.`);
          }
          current = makeEntry(collection, id, validated.fields, false);
          current.history = [];
          store.entries.unshift(current);
        } else {
          if (current.collection !== collection) {
            throw new CmsHttpError(400, 'Koleksi entri tidak bisa diubah.');
          }
          assertExpectedVersion(current, req.body?.expectedVersion, true);
          orphanCandidates.push(blobIdFromMediaUrl(current.mediaUrl));
          Object.assign(current, validated.fields);
        }
        current.updatedAt = new Date().toISOString();
        current.version = (current.version || 0) + 1;
        current.status = current.publishedSnapshot ? 'published' : 'draft';
        current.hasUnpublishedChanges = current.publishedSnapshot
          ? JSON.stringify(fieldsOf(current)) !== JSON.stringify(current.publishedSnapshot)
          : false;
        pushHistory(current, 'draft');
        await saveStore(pool, store);
        await cleanupOrphanBlobs(pool, store, orphanCandidates);
        return current;
      });
      res.json({ success: true, entry, message: 'Draf tersimpan di Supabase. Konten publik belum berubah sampai diterbitkan.' });
    } catch (err) {
      fail(res, err, 'Gagal menyimpan draf CMS.');
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/publish', async (req, res) => {
    try {
      const entry = await withCmsLock(pool, async (assertLock) => {
        const store = await loadStore(pool);
        const current = store.entries.find((e) => e.id === String(req.params.id));
        if (!current) throw new CmsHttpError(404, 'Entri CMS tidak ditemukan.');
        assertExpectedVersion(current, req.body?.expectedVersion, true);
        const oldPublishedSlug = current.publishedSnapshot?.slug;
        const validated = validateFields(current.collection, fieldsOf(current));
        if ('error' in validated) throw new CmsHttpError(400, validated.error);
        if (store.entries.some((e) => e.id !== current.id && e.collection === current.collection && e.slug === validated.fields.slug)) {
          throw new CmsHttpError(400, `Slug "${validated.fields.slug}" sudah dipakai di koleksi ini.`);
        }
        const blocked = guard(validated.fields);
        if (blocked) throw new CmsHttpError(400, blocked);
        Object.assign(current, validated.fields);
        current.publishedSnapshot = { ...validated.fields };
        current.status = 'published';
        current.hasUnpublishedChanges = false;
        current.publishedAt = new Date().toISOString();
        current.updatedAt = current.publishedAt;
        current.version = (current.version || 0) + 1;
        pushHistory(current, 'publish');
        await saveStore(pool, store);
        await syncPublished(pool, store, assertLock);
        if (current.collection === 'page' && oldPublishedSlug && oldPublishedSlug !== current.publishedSnapshot?.slug) {
          await pool.query('DELETE FROM app_state WHERE id = $1', [`content_${oldPublishedSlug}`]);
        }
        return current;
      });
      res.json({ success: true, entry, message: 'Konten diterbitkan dan langsung tampil di situs.' });
    } catch (err) {
      fail(res, err, 'Gagal menerbitkan konten CMS.');
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/unpublish', async (req, res) => {
    try {
      const entry = await withCmsLock(pool, async (assertLock) => {
        const store = await loadStore(pool);
        const current = store.entries.find((e) => e.id === String(req.params.id));
        if (!current) throw new CmsHttpError(404, 'Entri CMS tidak ditemukan.');
        assertExpectedVersion(current, req.body?.expectedVersion, true);
        const oldSlug = current.publishedSnapshot?.slug;
        current.publishedSnapshot = null;
        current.status = 'draft';
        current.hasUnpublishedChanges = false;
        current.publishedAt = null;
        current.updatedAt = new Date().toISOString();
        current.version = (current.version || 0) + 1;
        pushHistory(current, 'unpublish');
        await saveStore(pool, store);
        await syncPublished(pool, store, assertLock);
        if (current.collection === 'page' && oldSlug) {
          await pool.query('DELETE FROM app_state WHERE id = $1', [`content_${oldSlug}`]);
        }
        return current;
      });
      res.json({ success: true, entry, message: 'Konten ditarik dari publik dan kembali menjadi draf.' });
    } catch (err) {
      fail(res, err, 'Gagal menarik konten CMS.');
    }
  });

  app.post('/api/admin/cms/studio/entry/:id/restore', async (req, res) => {
    try {
      const entry = await withCmsLock(pool, async () => {
        const store = await loadStore(pool);
        const current = store.entries.find((e) => e.id === String(req.params.id));
        if (!current) throw new CmsHttpError(404, 'Entri CMS tidak ditemukan.');
        assertExpectedVersion(current, req.body?.expectedVersion, true);
        const version = (current.history || []).find((v) => v.id === String(req.body?.versionId || ''));
        if (!version) throw new CmsHttpError(404, 'Versi CMS tidak ditemukan.');
        const validated = validateFields(current.collection, version.fields);
        if ('error' in validated) throw new CmsHttpError(400, validated.error);
        const blocked = guard(validated.fields);
        if (blocked) throw new CmsHttpError(400, blocked);
        if (store.entries.some((e) => e.id !== current.id && e.collection === current.collection && e.slug === validated.fields.slug)) {
          throw new CmsHttpError(400, `Slug "${validated.fields.slug}" sudah dipakai entri lain. Ubah slug entri itu dulu sebelum memulihkan versi ini.`);
        }
        Object.assign(current, validated.fields);
        current.updatedAt = new Date().toISOString();
        current.version = (current.version || 0) + 1;
        current.hasUnpublishedChanges = current.publishedSnapshot
          ? JSON.stringify(fieldsOf(current)) !== JSON.stringify(current.publishedSnapshot)
          : false;
        pushHistory(current, 'restore');
        await saveStore(pool, store);
        return current;
      });
      res.json({ success: true, entry, message: 'Versi lama dipulihkan sebagai draf. Terbitkan untuk menampilkannya.' });
    } catch (err) {
      fail(res, err, 'Gagal memulihkan versi CMS.');
    }
  });

  app.delete('/api/admin/cms/studio/entry/:id', async (req, res) => {
    try {
      await withCmsLock(pool, async (assertLock) => {
        const store = await loadStore(pool);
        const current = store.entries.find((e) => e.id === String(req.params.id));
        if (!current) throw new CmsHttpError(404, 'Entri CMS tidak ditemukan.');
        assertExpectedVersion(current, req.body?.expectedVersion, true);
        const oldSlug = current.publishedSnapshot?.slug;
        const orphanCandidates = [
          ...blobIdsFromFields(current),
          ...blobIdsFromFields(current.publishedSnapshot),
          ...(current.history || []).flatMap((v) => blobIdsFromFields(v.fields)),
        ];
        store.entries = store.entries.filter((e) => e.id !== current.id);
        await saveStore(pool, store);
        await syncPublished(pool, store, assertLock);
        if (current.collection === 'page' && oldSlug) {
          await pool.query('DELETE FROM app_state WHERE id = $1', [`content_${oldSlug}`]);
        }
        await cleanupOrphanBlobs(pool, store, orphanCandidates);
      });
      res.json({ success: true, message: 'Entri CMS dihapus.' });
    } catch (err) {
      fail(res, err, 'Gagal menghapus entri CMS.');
    }
  });
}
