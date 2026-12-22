import crypto from 'crypto';

export interface PayloadEnvConfig {
  url: string;
  apiKey: string;
  webhookSecret: string;
  configured: boolean;
}

export interface PayloadCmsSettings {
  syncMode: 'hybrid' | 'payload_priority' | 'local';
  autoSyncOnWebhook: boolean;
  postsCollection: string;
  pagesCollection: string;
  guidesCollection: string;
}

export const DEFAULT_CMS_SETTINGS: PayloadCmsSettings = {
  syncMode: 'hybrid',
  autoSyncOnWebhook: true,
  postsCollection: 'posts',
  pagesCollection: 'pages',
  guidesCollection: 'guides',
};

export interface PayloadSyncCache {
  lastSyncedAt: string;
  posts: any[];
  pages: Record<string, { title: string; content: string; updatedAt?: string; seoTitle?: string; seoDescription?: string; source: 'payload' }>;
  guides: any[];
  stats: {
    postsCount: number;
    pagesCount: number;
    guidesCount: number;
  };
}

const isRecord = (value: any): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Only real strings pass; objects/numbers never render as "[object Object]". */
const textValue = (value: any, fallback = ''): string =>
  typeof value === 'string' && value.trim() ? value.trim() : fallback;

const cappedText = (value: any, fallback: string, maxLength: number): string =>
  Array.from(textValue(value, fallback)).slice(0, maxLength).join('');

const positiveInt = (value: any, fallback: number, max: number): number => {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(num)));
};

const validDateString = (value: any, fallback: string): string => {
  const inRange = (time: number) => {
    const year = new Date(time).getUTCFullYear();
    return Number.isFinite(time) && year >= 2020 && year <= 2100;
  };
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return inRange(value) ? new Date(value).toISOString() : fallback;
  }
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const time = Date.parse(value.trim());
  return inRange(time) ? value.trim() : fallback;
};

/** Draft/archived/unknown statuses fail closed; only explicit published (or no status field) is public. */
const isPublishedDoc = (doc: Record<string, any>): boolean => {
  const raw = doc._status ?? doc.status;
  if (raw === undefined || raw === null || raw === '') return true;
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'published';
};

const cleanSlug = (value: any): string =>
  textValue(value)
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 200);

const docId = (doc: Record<string, any>): string => {
  if (typeof doc.id === 'string' && doc.id.trim()) return doc.id.trim().slice(0, 200);
  if (typeof doc.id === 'number' && Number.isFinite(doc.id)) return String(doc.id);
  return '';
};

/** Encode characters that would break out of a Markdown link/image destination. */
const mdDestination = (url: string): string =>
  url.replace(/[\s()<>\\]/g, (ch) =>
    ch === ' ' ? '%20' : ch === '(' ? '%28' : ch === ')' ? '%29' : ch === '<' ? '%3C' : ch === '>' ? '%3E' : '%5C'
  );

const cleanAlt = (value: any): string =>
  cappedText(value, 'Gambar', 200).replace(/[\[\]\n\r]/g, ' ').trim() || 'Gambar';

export const isSafeExternalUrl = (rawUrl: string | undefined | null): boolean => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\\\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    // Block cloud metadata endpoints (WHATWG URL normalizes decimal/hex IPs)
    if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata') return false;
    return Boolean(host);
  } catch {
    return false;
  }
};

export const getPayloadConfig = (): PayloadEnvConfig => {
  const rawUrl = (process.env.PAYLOAD_CMS_URL || '').trim();
  const apiKey = (process.env.PAYLOAD_CMS_API_KEY || '').trim();
  const webhookSecret = (process.env.PAYLOAD_WEBHOOK_SECRET || '').trim();
  let validUrl = '';
  if (rawUrl && /^https?:\/\//i.test(rawUrl) && isSafeExternalUrl(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      // Query/fragment would corrupt `${url}/api/...` fetch paths; base path is kept.
      parsed.search = '';
      parsed.hash = '';
      parsed.pathname = parsed.pathname.replace(/\/+$/, '');
      validUrl = parsed.toString().replace(/\/$/, '');
    } catch {
      validUrl = '';
    }
  }
  return {
    url: validUrl,
    apiKey,
    webhookSecret,
    configured: Boolean(validUrl),
  };
};

export const maskPayloadUrl = (url: string): string => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
};

const resolveMediaUrl = (baseUrl: string, mediaField: any): string => {
  if (!mediaField) return '';
  const candidate =
    typeof mediaField === 'string'
      ? mediaField
      : isRecord(mediaField)
        ? textValue(mediaField.url) || textValue(mediaField.thumbnailURL)
        : '';
  if (!candidate) return '';
  if (candidate.startsWith('/') && !candidate.startsWith('//') && baseUrl) {
    const full = `${baseUrl.replace(/\/+$/, '')}${candidate}`;
    return isSafeExternalUrl(full) ? full : '';
  }
  return isSafeExternalUrl(candidate) ? candidate : '';
};

const formatLexicalLeaf = (node: any): string => {
  let text = typeof node.text === 'string' ? node.text : '';
  if (!text) return '';
  const fmt = typeof node.format === 'number' && Number.isFinite(node.format) ? node.format : 0;
  // Lexical format bitmask: 1=bold, 2=italic, 4=strikethrough, 8=underline, 16=code
  if (fmt & 16) return `\`${text}\``;
  if (fmt & 1) text = `**${text}**`;
  if (fmt & 2) text = `_${text}_`;
  if (fmt & 4) text = `~~${text}~~`;
  return text;
};

const MAX_RICH_TEXT_DEPTH = 50;

const serializeLexicalChildren = (children: any[], baseUrl: string, depth = 0): string => {
  if (!Array.isArray(children) || depth > MAX_RICH_TEXT_DEPTH) return '';
  return children
    .map((child) => {
      if (!isRecord(child)) return '';
      if (child.type === 'text') return formatLexicalLeaf(child);
      if (child.type === 'linebreak') return '  \n';
      if (child.type === 'tab') return '  ';
      if (child.type === 'link' || child.type === 'autolink') {
        const href = textValue(child.fields?.url) || textValue(child.url);
        const inner = serializeLexicalChildren(child.children || [], baseUrl, depth + 1) || href;
        if (href && isSafeExternalUrl(href)) {
          return `[${inner}](${mdDestination(href)})`;
        }
        return inner;
      }
      if (Array.isArray(child.children)) {
        return serializeLexicalChildren(child.children, baseUrl, depth + 1);
      }
      return '';
    })
    .join('');
};

const serializeLexicalBlocks = (nodes: any[], baseUrl: string, listDepth = 0, depth = 0): string => {
  if (!Array.isArray(nodes) || depth > MAX_RICH_TEXT_DEPTH) return '';
  const blocks: string[] = [];

  for (const node of nodes) {
    if (!isRecord(node)) continue;
    switch (node.type) {
      case 'heading': {
        const tag = textValue(node.tag, 'h2');
        const level = Math.min(6, Math.max(1, parseInt(tag.replace(/[^0-9]/g, ''), 10) || 2));
        const inner = serializeLexicalChildren(node.children || [], baseUrl).trim();
        if (inner) blocks.push(`${'#'.repeat(level)} ${inner}`);
        break;
      }
      case 'paragraph': {
        const inner = serializeLexicalChildren(node.children || [], baseUrl).trim();
        if (inner) blocks.push(inner);
        break;
      }
      case 'quote': {
        const inner = serializeLexicalChildren(node.children || [], baseUrl).trim();
        if (inner) {
          blocks.push(
            inner
              .split('\n')
              .map((line) => `> ${line}`)
              .join('\n')
          );
        }
        break;
      }
      case 'code': {
        const lang = textValue(node.language).replace(/[^a-zA-Z0-9_-]/g, '');
        const codeText = serializeLexicalChildren(node.children || [], baseUrl);
        blocks.push(`\`\`\`${lang}\n${codeText}\n\`\`\``);
        break;
      }
      case 'list': {
        const isOrdered = node.listType === 'number' || node.tag === 'ol';
        const isCheck = node.listType === 'check';
        const indent = '  '.repeat(listDepth);
        const items = Array.isArray(node.children) ? node.children : [];
        const lines: string[] = [];
        items.forEach((item: any, idx: number) => {
          if (!isRecord(item)) return;
          const itemChildren = Array.isArray(item.children) ? item.children : [];
          const nestedLists = itemChildren.filter((c: any) => c?.type === 'list');
          const inlineNodes = itemChildren.filter((c: any) => c?.type !== 'list');
          const text = serializeLexicalChildren(inlineNodes, baseUrl).trim();
          const prefix = isCheck
            ? `- [${item.checked === true ? 'x' : ' '}] `
            : isOrdered
            ? `${idx + 1}. `
            : '- ';
          if (text) lines.push(`${indent}${prefix}${text}`);
          if (nestedLists.length > 0) {
            lines.push(serializeLexicalBlocks(nestedLists, baseUrl, listDepth + 1, depth + 1));
          }
        });
        if (lines.length > 0) blocks.push(lines.join('\n'));
        break;
      }
      case 'horizontalrule': {
        blocks.push('---');
        break;
      }
      case 'upload': {
        const imgUrl = resolveMediaUrl(baseUrl, node.value);
        const alt = cleanAlt(isRecord(node.value) ? node.value.alt || node.value.filename : '');
        if (imgUrl) {
          blocks.push(`![${alt}](${mdDestination(imgUrl)})`);
        }
        break;
      }
      case 'table': {
        const rows = (Array.isArray(node.children) ? node.children : []).filter(isRecord);
        const tableLines: string[] = [];
        rows.forEach((row: any, rowIdx: number) => {
          const cells = (Array.isArray(row.children) ? row.children : []).filter(isRecord);
          const rowText = cells
            .map((cell: any) =>
              serializeLexicalBlocks(cell.children || [], baseUrl, 0, depth + 1).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim() || ' '
            )
            .join(' | ');
          tableLines.push(`| ${rowText} |`);
          if (rowIdx === 0 && cells.length > 0) {
            tableLines.push(`| ${cells.map(() => '---').join(' | ')} |`);
          }
        });
        if (tableLines.length > 0) blocks.push(tableLines.join('\n'));
        break;
      }
      default: {
        if (Array.isArray(node.children)) {
          const fallback = serializeLexicalChildren(node.children, baseUrl).trim();
          if (fallback) blocks.push(fallback);
        }
      }
    }
  }

  return blocks.join('\n\n');
};

const serializeSlateNodes = (nodes: any[], baseUrl: string, depth = 0): string => {
  if (!Array.isArray(nodes) || depth > MAX_RICH_TEXT_DEPTH) return '';
  return nodes
    .map((node) => {
      if (!isRecord(node)) return '';
      if (typeof node.text === 'string') {
        let t = node.text;
        if (!t) return '';
        if (node.code === true) return `\`${t}\``;
        if (node.bold === true) t = `**${t}**`;
        if (node.italic === true) t = `_${t}_`;
        if (node.strikethrough === true) t = `~~${t}~~`;
        return t;
      }
      const children = Array.isArray(node.children) ? node.children : [];
      const inner = serializeSlateNodes(children, baseUrl, depth + 1);
      switch (node.type) {
        case 'h1': return `# ${inner}`;
        case 'h2': return `## ${inner}`;
        case 'h3': return `### ${inner}`;
        case 'h4': return `#### ${inner}`;
        case 'blockquote': return `> ${inner}`;
        case 'ul':
          return children
            .filter(isRecord)
            .map((li: any) => `- ${serializeSlateNodes(Array.isArray(li.children) ? li.children : [], baseUrl, depth + 1)}`)
            .join('\n');
        case 'ol':
          return children
            .filter(isRecord)
            .map((li: any, i: number) => `${i + 1}. ${serializeSlateNodes(Array.isArray(li.children) ? li.children : [], baseUrl, depth + 1)}`)
            .join('\n');
        case 'link': {
          const href = textValue(node.url);
          return href && isSafeExternalUrl(href) ? `[${inner || href}](${mdDestination(href)})` : inner;
        }
        case 'upload': {
          const u = resolveMediaUrl(baseUrl, node.value);
          const alt = cleanAlt(isRecord(node.value) ? node.value.alt : '');
          return u ? `![${alt}](${mdDestination(u)})` : '';
        }
        default: return inner;
      }
    })
    .filter(Boolean)
    .join('\n\n');
};

/**
 * Converts Payload CMS rich text (Lexical JSON, Slate JSON array, or plain Markdown/HTML string)
 * into clean Markdown ready for Portal Uang SafeMarkdown renderer.
 */
export const payloadRichTextToMarkdown = (field: any, baseUrl = ''): string => {
  if (!field) return '';
  if (typeof field === 'string') return field;
  if (field?.root && Array.isArray(field.root.children)) {
    return serializeLexicalBlocks(field.root.children, baseUrl);
  }
  if (Array.isArray(field)) {
    return serializeSlateNodes(field, baseUrl);
  }
  return '';
};

const estimateReadTimeMinutes = (text: string): number => {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
};

const payloadFetch = async (endpoint: string, cfg: PayloadEnvConfig): Promise<{ ok: boolean; status: number; data: any }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (cfg.apiKey) {
      headers['Authorization'] = `users API-Key ${cfg.apiKey}`;
    }
    const res = await fetch(`${cfg.url}${endpoint}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
      // Never follow redirects from the configured CMS host to somewhere else
      // (SSRF / cache poisoning); admin should set the final PAYLOAD_CMS_URL.
      redirect: 'manual',
    });
    const declaredLength = Number(res.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > 10 * 1024 * 1024) {
      throw new Error('Respons Payload CMS terlalu besar');
    }
    const raw = await res.text().catch(() => '');
    if (raw.length > 10 * 1024 * 1024) {
      throw new Error('Respons Payload CMS terlalu besar');
    }
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
};

const cleanCollection = (value: any, fallback: string): string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value.trim()) ? value.trim() : fallback;

export const checkPayloadHealth = async (settings: PayloadCmsSettings = DEFAULT_CMS_SETTINGS) => {
  const cfg = getPayloadConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      urlMasked: '',
      detail: 'PAYLOAD_CMS_URL belum diset di ENV (saat ini menggunakan CMS internal Supabase)',
      collectionsDetected: [] as string[],
    };
  }

  try {
    const candidates = Array.from(
      new Set([
        cleanCollection(settings?.postsCollection, 'posts'),
        cleanCollection(settings?.pagesCollection, 'pages'),
        cleanCollection(settings?.guidesCollection, 'guides'),
      ])
    );
    // Deterministic order + error priority (auth first), regardless of which
    // parallel probe finishes last.
    const probes = await Promise.all(
      candidates.map(async (col) => {
        try {
          const r = await payloadFetch(`/api/${encodeURIComponent(col)}?limit=1&depth=0`, cfg);
          if (r.ok && r.data && Array.isArray(r.data.docs)) return { col, ok: true, error: '', priority: 0 };
          if (r.status === 401 || r.status === 403) {
            return { col, ok: false, error: 'Payload menolak akses — periksa PAYLOAD_CMS_API_KEY di ENV', priority: 3 };
          }
          if (r.status >= 300 && r.status < 400) {
            return { col, ok: false, error: 'Payload CMS mengalihkan permintaan — set PAYLOAD_CMS_URL ke alamat final', priority: 2 };
          }
          if (r.status === 404) {
            return { col, ok: false, error: `Koleksi /api/${col} belum tersedia di Payload CMS`, priority: 1 };
          }
          return { col, ok: false, error: 'Payload CMS merespons tidak seperti yang diharapkan', priority: 1 };
        } catch (err: any) {
          return { col, ok: false, error: textValue(err?.message, 'Timeout menghubungi server Payload CMS'), priority: 2 };
        }
      })
    );
    const detected = probes.filter((p) => p.ok).map((p) => p.col);
    const anyReachable = detected.length > 0;
    const lastError = probes
      .filter((p) => !p.ok)
      .sort((a, b) => b.priority - a.priority)[0]?.error || '';

    return {
      configured: true,
      connected: anyReachable,
      urlMasked: maskPayloadUrl(cfg.url),
      detail: anyReachable
        ? `Terhubung ke ${maskPayloadUrl(cfg.url)} (${detected.join(', ')})`
        : lastError || `Gagal terhubung ke ${maskPayloadUrl(cfg.url)}`,
      collectionsDetected: detected,
    };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      urlMasked: maskPayloadUrl(cfg.url),
      detail: textValue(err?.message, 'Gagal menghubungi Payload CMS'),
      collectionsDetected: [],
    };
  }
};

export const getCmsSettings = async (pool: any): Promise<PayloadCmsSettings> => {
  try {
    const res = await pool.query('SELECT data FROM app_state WHERE id = $1', ['cms_settings']);
    const data = res.rows?.[0]?.data;
    if (isRecord(data)) {
      return {
        syncMode: ['hybrid', 'payload_priority', 'local'].includes(data.syncMode)
          ? data.syncMode
          : DEFAULT_CMS_SETTINGS.syncMode,
        // "false" string must not keep webhook auto-sync alive.
        autoSyncOnWebhook:
          data.autoSyncOnWebhook === undefined
            ? DEFAULT_CMS_SETTINGS.autoSyncOnWebhook
            : data.autoSyncOnWebhook === true ||
              (typeof data.autoSyncOnWebhook === 'string' &&
                data.autoSyncOnWebhook.trim().toLowerCase() === 'true'),
        postsCollection: cleanCollection(data.postsCollection, DEFAULT_CMS_SETTINGS.postsCollection),
        pagesCollection: cleanCollection(data.pagesCollection, DEFAULT_CMS_SETTINGS.pagesCollection),
        guidesCollection: cleanCollection(data.guidesCollection, DEFAULT_CMS_SETTINGS.guidesCollection),
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_CMS_SETTINGS };
};

export const getPayloadSyncCache = async (pool: any): Promise<PayloadSyncCache | null> => {
  try {
    const res = await pool.query('SELECT data FROM app_state WHERE id = $1', ['payload_sync_cache']);
    const data = res.rows?.[0]?.data;
    if (!isRecord(data)) return null;
    const posts = (Array.isArray(data.posts) ? data.posts : []).filter(isRecord);
    const guides = (Array.isArray(data.guides) ? data.guides : []).filter(isRecord);
    const pages: PayloadSyncCache['pages'] = {};
    if (isRecord(data.pages)) {
      for (const [slug, page] of Object.entries(data.pages)) {
        if (!isRecord(page)) continue;
        const clean = cleanSlug(slug);
        if (!clean || pages[clean]) continue;
        pages[clean] = {
          title: textValue(page.title),
          content: typeof page.content === 'string' ? page.content : '',
          updatedAt: validDateString(page.updatedAt, '') || undefined,
          seoTitle: textValue(page.seoTitle),
          seoDescription: textValue(page.seoDescription),
          source: 'payload',
        };
      }
    }
    return {
      lastSyncedAt: validDateString(data.lastSyncedAt, ''),
      posts,
      pages,
      guides,
      // Recompute: stored stats may be stale/corrupt and must not mislead admin.
      stats: {
        postsCount: posts.length,
        pagesCount: Object.keys(pages).length,
        guidesCount: guides.length,
      },
    };
  } catch {
    // ignore
  }
  return null;
};

export const syncFromPayload = async (
  pool: any,
  maliciousInspector?: (obj: any) => { isMalicious: boolean; reason?: string }
): Promise<{ success: boolean; error?: string; warning?: string; cache?: PayloadSyncCache }> => {
  const cfg = getPayloadConfig();
  if (!cfg.configured) {
    return { success: false, error: 'PAYLOAD_CMS_URL belum dikonfigurasi pada Environment Variables.' };
  }

  const settings = await getCmsSettings(pool);
  const postsCol = cleanCollection(settings.postsCollection, 'posts');
  const pagesCol = cleanCollection(settings.pagesCollection, 'pages');
  const guidesCol = cleanCollection(settings.guidesCollection, 'guides');
  const previous = await getPayloadSyncCache(pool);
  const nowIso = new Date().toISOString();

  const isMalicious = (obj: any): boolean => {
    if (!maliciousInspector) return false;
    try {
      return maliciousInspector(obj)?.isMalicious === true;
    } catch {
      return true; // fail closed for that doc only, not the whole sync
    }
  };

  const relationName = (value: any, fallback: string): string =>
    cappedText(
      typeof value === 'string' ? value : isRecord(value) ? value.name || value.title : '',
      fallback,
      120
    );

  const internalRoute = (value: any): string => {
    const route = textValue(value);
    // Rekonsiliasi dashboard v31: rute aksi panduan hanya /app atau /admin.
    return /^\/(app|admin)(\/|$)/.test(route) && !/[\s\\\u0000-\u001f\u007f]/.test(route)
      ? route.slice(0, 300)
      : '/app/dashboard';
  };

  const fetchDocs = async (endpoint: string): Promise<any[]> => {
    const res = await payloadFetch(endpoint, cfg);
    if (!res.ok || !Array.isArray(res.data?.docs)) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'Payload menolak akses — periksa PAYLOAD_CMS_API_KEY di ENV'
          : res.status >= 300 && res.status < 400
            ? 'Payload CMS mengalihkan permintaan — set PAYLOAD_CMS_URL ke alamat final'
            : 'Koleksi Payload CMS belum tersedia atau responsnya tidak valid'
      );
    }
    return res.data.docs.filter(isRecord);
  };

  const failures: string[] = [];
  let syncedPosts: any[] | null = null;
  let syncedPages: Record<string, any> | null = null;
  let syncedGuides: any[] | null = null;

  // 1. Sync Posts Collection
  try {
    const docs = await fetchDocs(`/api/${encodeURIComponent(postsCol)}?limit=100&depth=2&sort=-createdAt`);
    syncedPosts = [];
    const seenSlugs = new Set<string>();
    for (const doc of docs) {
      if (!isPublishedDoc(doc)) continue;
      const id = docId(doc);
      const slug = cleanSlug(doc.slug) || cleanSlug(id);
      if (!id || !slug || seenSlugs.has(slug)) continue;
      const mdContent = payloadRichTextToMarkdown(doc.content || doc.body, cfg.url).slice(0, 500000);
      const postItem = {
        id: `payload_${id}`,
        title: cappedText(doc.title, 'Tanpa Judul', 300),
        slug,
        excerpt: cappedText(doc.excerpt || doc.summary, Array.from(mdContent).slice(0, 160).join(''), 500),
        content: mdContent,
        coverImage: resolveMediaUrl(cfg.url, doc.coverImage || doc.heroImage || doc.thumbnail),
        category: relationName(doc.category, 'Edukasi Finansial'),
        author: relationName(doc.author, textValue(doc.authorName, 'Tim Portal Uang')),
        readingTime: positiveInt(doc.readingTime, estimateReadTimeMinutes(mdContent), 600),
        seoTitle: cappedText(isRecord(doc.meta) ? doc.meta.title : doc.seoTitle, '', 300),
        seoDescription: cappedText(isRecord(doc.meta) ? doc.meta.description : doc.seoDescription, '', 500),
        createdAt: validDateString(doc.publishedAt, validDateString(doc.createdAt, nowIso)),
        updatedAt: validDateString(doc.updatedAt, nowIso),
        status: 'published',
        source: 'payload',
      };
      if (!isMalicious(postItem)) {
        seenSlugs.add(slug);
        syncedPosts.push(postItem);
      }
    }
  } catch (err: any) {
    failures.push(`artikel: ${textValue(err?.message, 'gagal diambil')}`);
  }

  // 2. Sync Pages Collection (about, privacy, terms, faq, blog, features)
  try {
    const docs = await fetchDocs(`/api/${encodeURIComponent(pagesCol)}?limit=50&depth=2`);
    syncedPages = {};
    for (const doc of docs) {
      if (!isPublishedDoc(doc)) continue;
      const slug = cleanSlug(doc.slug);
      if (!slug || syncedPages[slug]) continue;
      const pageObj = {
        title: cappedText(doc.title, '', 300),
        content: payloadRichTextToMarkdown(doc.content || doc.body || doc.layout, cfg.url).slice(0, 500000),
        updatedAt: validDateString(doc.updatedAt, nowIso),
        seoTitle: cappedText(isRecord(doc.meta) ? doc.meta.title : '', '', 300),
        seoDescription: cappedText(isRecord(doc.meta) ? doc.meta.description : '', '', 500),
        source: 'payload' as const,
      };
      if (!isMalicious(pageObj)) syncedPages[slug] = pageObj;
    }
  } catch (err: any) {
    failures.push(`halaman: ${textValue(err?.message, 'gagal diambil')}`);
  }

  // 3. Sync Guides Collection (Long-form knowledge base for /app/guide)
  try {
    const docs = await fetchDocs(`/api/${encodeURIComponent(guidesCol)}?limit=100&depth=2&sort=chapterNumber`);
    syncedGuides = [];
    const seenSlugs = new Set<string>();
    docs.forEach((doc: any, idx: number) => {
      if (!isPublishedDoc(doc)) return;
      const id = docId(doc);
      const slug = cleanSlug(doc.slug) || cleanSlug(id);
      if (!id || !slug || seenSlugs.has(slug)) return;
      const mdContent = payloadRichTextToMarkdown(doc.content || doc.body, cfg.url).slice(0, 500000);
      const takeaways = Array.isArray(doc.keyTakeaways)
        ? doc.keyTakeaways
            .map((k: any) =>
              cappedText(typeof k === 'string' ? k : isRecord(k) ? k.point || k.text : '', '', 300)
            )
            .filter(Boolean)
            .slice(0, 20)
        : [];
      const guideObj = {
        id: `payload_guide_${id}`,
        chapterNumber: positiveInt(doc.chapterNumber ?? doc.order, idx + 1, 10000),
        title: cappedText(doc.title, 'Panduan', 300),
        slug,
        category: relationName(doc.category, 'Dasar Finansial'),
        readTimeMinutes: positiveInt(doc.readTimeMinutes, estimateReadTimeMinutes(mdContent), 600),
        summary: cappedText(doc.summary || doc.excerpt, '', 500),
        content: mdContent ? [mdContent] : [],
        markdownContent: mdContent,
        keyTakeaways: takeaways,
        actionableStep: cappedText(
          doc.actionableStep,
          'Praktikkan panduan ini langsung pada menu dashboard Portal Uang.',
          500
        ),
        actionRoute: internalRoute(doc.actionRoute),
        source: 'payload',
      };
      if (!isMalicious(guideObj)) {
        seenSlugs.add(slug);
        syncedGuides!.push(guideObj);
      }
    });
  } catch (err: any) {
    failures.push(`panduan: ${textValue(err?.message, 'gagal diambil')}`);
  }

  // A failed collection must never wipe the previously synced section, and a
  // total failure must not overwrite the cache with empty content.
  if (syncedPosts === null && syncedPages === null && syncedGuides === null) {
    return {
      success: false,
      error: `Gagal sinkronisasi dari Payload CMS (${failures.join('; ')}). Cache lama dipertahankan.`,
    };
  }

  const cache: PayloadSyncCache = {
    lastSyncedAt: nowIso,
    posts: syncedPosts ?? previous?.posts ?? [],
    pages: syncedPages ?? previous?.pages ?? {},
    guides: syncedGuides ?? previous?.guides ?? [],
    stats: { postsCount: 0, pagesCount: 0, guidesCount: 0 },
  };
  cache.stats = {
    postsCount: cache.posts.length,
    pagesCount: Object.keys(cache.pages).length,
    guidesCount: cache.guides.length,
  };

  try {
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      ['payload_sync_cache', JSON.stringify(cache)]
    );
  } catch (err: any) {
    return { success: false, error: textValue(err?.message, 'Gagal menyimpan cache sinkronisasi Payload CMS.') };
  }

  if (failures.length) {
    // Rekonsiliasi CMS v32 + dashboard v31: cache gabungan di atas tetap
    // ditulis (bagian gagal memakai cache lama, konten tidak hilang), tapi
    // hasil dilaporkan gagal agar admin/webhook melihatnya — bukan sukses diam.
    const warning = `Sebagian koleksi gagal (${failures.join('; ')}); bagian itu memakai cache lama.`;
    return { success: false, error: warning, warning, cache };
  }
  return { success: true, cache };
};

export const verifyPayloadWebhookSecret = (providedSecret: string, expectedSecret: string): boolean => {
  if (typeof providedSecret !== 'string' || typeof expectedSecret !== 'string' || !expectedSecret) return false;
  const a = Buffer.from(providedSecret);
  const b = Buffer.from(expectedSecret);
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

export const PAYLOAD_SCHEMA_BLUEPRINT = `// payload.config.ts — Payload CMS v3 + Supabase PostgreSQL (Schema Terpisah 'payload')
import { buildConfig } from 'payload'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'

const syncWebhookHook = async ({ doc, req }: any) => {
  const targetUrl = process.env.PORTAL_UANG_WEBHOOK_URL // https://portaluang.id/api/webhooks/payload
  const secret = process.env.PAYLOAD_WEBHOOK_SECRET
  if (!targetUrl || !secret) return doc
  await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-payload-webhook-secret': secret },
    body: JSON.stringify({ collection: req?.collection?.config?.slug, id: doc?.id }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {})
  return doc
}

export default buildConfig({
  editor: lexicalEditor({}),
  db: postgresAdapter({
    pool: { connectionString: process.env.DATABASE_URL },
    schemaName: 'payload', // Aman berdampingan di Supabase tanpa mengganggu tabel Portal Uang
  }),
  collections: [
    {
      slug: 'posts',
      versions: { drafts: true },
      access: { read: () => true },
      hooks: { afterChange: [syncWebhookHook] },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'text', required: true, unique: true },
        { name: 'category', type: 'text', defaultValue: 'Edukasi Finansial' },
        { name: 'excerpt', type: 'textarea' },
        { name: 'coverImage', type: 'text', label: 'URL Gambar Cover' },
        { name: 'content', type: 'richText', required: true },
        { name: 'publishedAt', type: 'date' },
      ],
    },
    {
      slug: 'pages',
      access: { read: () => true },
      hooks: { afterChange: [syncWebhookHook] },
      fields: [
        { name: 'slug', type: 'select', required: true, unique: true, options: ['about', 'blog', 'faq', 'privacy', 'terms', 'features'] },
        { name: 'title', type: 'text', required: true },
        { name: 'content', type: 'richText', required: true },
      ],
    },
    {
      slug: 'guides',
      versions: { drafts: true },
      access: { read: () => true },
      hooks: { afterChange: [syncWebhookHook] },
      fields: [
        { name: 'chapterNumber', type: 'number', required: true },
        { name: 'title', type: 'text', required: true },
        { name: 'category', type: 'text', required: true },
        { name: 'readTimeMinutes', type: 'number', defaultValue: 5 },
        { name: 'summary', type: 'textarea', required: true },
        { name: 'content', type: 'richText', required: true },
        { name: 'keyTakeaways', type: 'array', fields: [{ name: 'point', type: 'text' }] },
        { name: 'actionableStep', type: 'text' },
        { name: 'actionRoute', type: 'text', defaultValue: '/app/dashboard' },
      ],
    },
  ],
})`;
