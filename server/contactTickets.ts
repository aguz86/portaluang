import crypto from 'crypto';
import type express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import {
  notifyTicketCreated,
  notifyTicketReply,
  notifyTicketStatusChanged,
  type TicketNotificationLog,
} from './contactTicketNotifications';

// Tiket kontak Portal Uang.
// Form kontak (/contact) membuat case yang tersimpan di database Supabase
// pada app_state key `contact_tickets` ({ seq, tickets: [...] }). Nomor
// tiket berurutan unik format PU-000001, PU-000002, dst. Saat DATABASE_URL
// ada (production Supabase), penambahan tiket memakai satu pernyataan SQL
// atomik (upsert jsonb) sehingga nomor urut tidak pernah dobel walau dua
// pengiriman datang bersamaan. Tanpa database (dev lokal) dipakai mutex
// dalam proses + baca-ubah-tulis pada penyimpanan memori.
//
// Admin memonitoring case lewat /api/admin/contact-tickets (di belakang
// adminAuthMiddleware global /api/admin), mengubah status manual:
// pending (Menunggu) -> approved (Disetujui) -> done (Selesai), atau
// rejected (Ditolak), dan membalas user lewat .../:id/reply. Balasan admin
// (replies) memang untuk user: tampil di cek status (nomor tiket + email
// pengirim wajib cocok) dan dikirim via email. Catatan admin (adminNote)
// tetap internal dan tidak pernah diekspos ke user. Endpoint ini tidak
// pernah membaca saldo/data user.

const STORE_KEY = 'contact_tickets';
const SUBJECTS_KEY = 'contact_ticket_subjects';
const MAX_TICKETS_KEPT = 1000;
const MAX_RESERVATIONS_KEPT = 500;
const MAX_REPLIES_PER_TICKET = 50;
const MAX_REPLY_LENGTH = 2000;
const RESERVATION_TTL_MS = 2 * 60 * 60 * 1000;
export const OTHER_SUBJECT = 'Lainnya';
export const OTHER_SUBJECT_EN = 'Other';
export type ContactSubjectOption = { label: string; labelEn: string };
export const DEFAULT_CONTACT_SUBJECTS: ContactSubjectOption[] = [
  { label: 'Pertanyaan umum', labelEn: 'General question' },
  { label: 'Kendala pembayaran', labelEn: 'Payment issue' },
  { label: 'Langganan dan paket', labelEn: 'Subscription and plans' },
  { label: 'Akun dan login', labelEn: 'Account and login' },
  { label: 'Bot Telegram', labelEn: 'Telegram bot' },
  { label: 'Foto struk', labelEn: 'Receipt photo' },
  { label: 'Afiliasi dan komisi', labelEn: 'Affiliate and commission' },
  { label: 'Saran fitur', labelEn: 'Feature suggestion' },
  { label: 'Laporan bug', labelEn: 'Bug report' },
  { label: 'Keamanan dan privasi', labelEn: 'Security and privacy' },
];
const defaultSubjectEn = (label: string) =>
  DEFAULT_CONTACT_SUBJECTS.find((x) => x.label.toLowerCase() === label.trim().toLowerCase().replace(/\s+/g, ' '))?.labelEn || label;

export const CONTACT_TICKET_STATUSES = ['pending', 'approved', 'done', 'rejected'] as const;
export type ContactTicketStatus = (typeof CONTACT_TICKET_STATUSES)[number];

// Balasan admin untuk user. id berasal dari clientRequestId admin agar
// kirim ulang / dobel klik tidak menggandakan balasan maupun emailnya.
export type ContactTicketReply = {
  id: string;
  message: string;
  at: string;
};

export type ContactTicket = {
  id: string;
  ticketNumber: string;
  seq: number;
  name: string;
  email: string;
  subject: string;
  subjectEn?: string;
  subjectOption?: string;
  subjectOptionEn?: string;
  customSubject?: string;
  message: string;
  lang?: 'id' | 'en';
  notifications?: TicketNotificationLog[];
  replies?: ContactTicketReply[];
  status: ContactTicketStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  history: { status: ContactTicketStatus; at: string }[];
};

type TicketReservation = {
  id: string;
  seq: number;
  ticketNumber: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
};
type TicketStore = { seq: number; tickets: ContactTicket[]; reservations: TicketReservation[] };

const formatTicketNumber = (seq: number) => `PU-${String(seq).padStart(6, '0')}`;

// Tempelan salin-tempel (fullwidth, zero-width, bidi) dinormalisasi dulu;
// nilai non-string (objek/array/boolean payload korup) tidak pernah jadi
// teks "[object Object]"/"true" yang lolos validasi nama/subjek/pesan.
const foldText = (value: unknown) =>
  typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g, '')
    : '';
const cleanText = (value: unknown, max: number) =>
  [...foldText(value).replace(/<[^>]*>/g, '')].slice(0, max).join('').trim();
const STRICT_EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/;
const isStrictEmail = (email: string) => email.length <= 254 && STRICT_EMAIL_RE.test(email);
// Header "Nama <a@b.co>", tautan mailto: (termasuk %40 + query), kurung/
// tanda baca akhir salinan chat, dan titik akar FQDN adalah alamat yang
// sama dengan bentuk polosnya (selaras lane auth/pricing server).
const cleanEmailInput = (value: unknown) => {
  let email = foldText(value).trim();
  const angle = email.match(/^(?:[^<>@]*|"[^"]*")<([^<>]+)>[.,;:!?)]*$/);
  if (angle) email = angle[1].trim();
  if (/^mailto:/i.test(email)) {
    email = email.slice(7).split('?')[0].trim();
    try { email = decodeURIComponent(email); } catch { /* bentuk mentah divalidasi regex */ }
  }
  email = email.replace(/^[([{"'«“]+/, '').replace(/[,;:!?)\]}"'»”]+$/, '').trim().toLowerCase();
  if (email.endsWith('.') && !email.endsWith('..')) email = email.slice(0, -1);
  return email.slice(0, 254);
};
// Nomor tiket salinan user: pu-000001 / PU000001 / PU 000001 / digit
// fullwidth / PU-1 adalah tiket yang sama; kanonis PU- + 6 digit.
const cleanTicketNumberInput = (value: unknown) => {
  const raw = foldText(value).trim().toUpperCase().replace(/[\s_-]+/g, '');
  const m = raw.match(/^PU(\d{1,9})$/);
  return m ? `PU-${m[1].padStart(6, '0')}` : '';
};
const cleanStatusInput = (value: unknown) => foldText(value).trim().toLowerCase();
const subjectKey = (value: unknown) => foldText(value).trim().toLowerCase().replace(/\s+/g, ' ');
// Seq hanya integer asli/string digit polos: boolean true, hex "0x10",
// dan notasi ilmiah payload korup tidak jadi nomor urut palsu.
const strictSeq = (value: unknown) => {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && /^\d{1,9}$/.test(foldText(value).trim()) ? Number(foldText(value).trim())
    : NaN;
  return Number.isInteger(n) && n >= 0 ? Math.min(999_999_999, n) : 0;
};
const cleanInstant = (value: unknown) => {
  const raw = foldText(value).trim();
  const ms = Date.parse(raw);
  return raw && Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}/.test(raw) ? new Date(ms).toISOString() : '';
};

const cleanOneLine = (value: unknown, max: number) =>
  cleanText(value, max).replace(/\s+/g, ' ');

function parseStore(data: unknown): TicketStore {
  let parsed: any = data;
  // JSON double-encoded (string di dalam string) tetap terbaca, maks 2x.
  for (let i = 0; i < 2 && typeof parsed === 'string'; i++) {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; break; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.tickets)) {
    return { seq: 0, tickets: [], reservations: [] };
  }
  const seenIds = new Set<string>();
  const tickets = parsed.tickets.filter((t: any) => {
    if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.id !== 'string' || !t.id) return false;
    if (seenIds.has(t.id)) return false;
    seenIds.add(t.id);
    const st = cleanStatusInput(t.status);
    t.status = (CONTACT_TICKET_STATUSES as readonly string[]).includes(st) ? st : 'pending';
    t.seq = strictSeq(t.seq);
    t.ticketNumber = cleanTicketNumberInput(t.ticketNumber) || formatTicketNumber(t.seq);
    // Field teks korup (objek/array) tidak diekspos ke admin/user apa adanya.
    t.name = cleanOneLine(t.name, 80);
    t.email = cleanEmailInput(t.email);
    t.subject = cleanOneLine(t.subject, 160);
    t.subjectEn = cleanOneLine(t.subjectEn, 160) || t.subject;
    t.subjectOption = cleanOneLine(t.subjectOption, 80) || t.subject;
    t.subjectOptionEn = cleanOneLine(t.subjectOptionEn, 80) || t.subjectEn;
    t.customSubject = cleanOneLine(t.customSubject, 80);
    t.message = cleanText(t.message, 2000);
    t.lang = foldText(t.lang).trim().toLowerCase().startsWith('en') ? 'en' : 'id';
    t.adminNote = cleanText(t.adminNote, 500);
    t.createdAt = cleanInstant(t.createdAt);
    t.updatedAt = cleanInstant(t.updatedAt) || t.createdAt;
    const seenReplyIds = new Set<string>();
    t.replies = (Array.isArray(t.replies) ? t.replies : [])
      .filter((r: any) => r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' && r.id && !seenReplyIds.has(r.id) && seenReplyIds.add(r.id))
      .map((r: any) => ({ id: r.id, message: cleanText(r.message, MAX_REPLY_LENGTH), at: cleanInstant(r.at) }))
      .filter((r: any) => r.message)
      .slice(-MAX_REPLIES_PER_TICKET);
    t.history = (Array.isArray(t.history) ? t.history : [])
      .filter((h: any) => h && typeof h === 'object' && (CONTACT_TICKET_STATUSES as readonly string[]).includes(cleanStatusInput(h.status)))
      .map((h: any) => ({ status: cleanStatusInput(h.status), at: cleanInstant(h.at) }))
      .slice(-100);
    t.notifications = (Array.isArray(t.notifications) ? t.notifications : [])
      .filter((n: any) => n && typeof n === 'object' && !Array.isArray(n))
      .slice(-20);
    return true;
  });
  const seenReservationIds = new Set<string>();
  const reservations = (Array.isArray(parsed.reservations) ? parsed.reservations : [])
    .filter((r: any) => {
      if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.id !== 'string' || !r.id) return false;
      if (seenReservationIds.has(r.id)) return false;
      seenReservationIds.add(r.id);
      // Hash token wajib bentuk sha256 hex; kedaluwarsa wajib tanggal sah
      // (string korup "9999" dulu menahan reservasi selamanya).
      if (!/^[a-f0-9]{64}$/i.test(String(r.tokenHash || ''))) return false;
      r.expiresAt = cleanInstant(r.expiresAt);
      if (!r.expiresAt) return false;
      r.createdAt = cleanInstant(r.createdAt);
      r.seq = strictSeq(r.seq);
      r.ticketNumber = cleanTicketNumberInput(r.ticketNumber) || formatTicketNumber(r.seq);
      return true;
    });
  const maxRowSeq = [...tickets, ...reservations].reduce((max: number, t: any) => Math.max(max, strictSeq(t.seq)), 0);
  const seq = Math.min(999_999_999, Math.max(strictSeq(parsed.seq), maxRowSeq));
  return { seq, tickets, reservations };
}

async function loadStore(pool: any): Promise<TicketStore> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  return parseStore(Array.isArray(r?.rows) ? r.rows[0]?.data : undefined);
}

async function saveStore(pool: any, store: TicketStore) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [STORE_KEY, JSON.stringify(store)],
  );
}

// Mutex sederhana untuk jalur tanpa database / perubahan status admin.
let mutex: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = mutex.then(fn, fn);
  mutex = run.catch(() => {});
  return run;
}

const hasRealDb = () => Boolean((process.env.DATABASE_URL || '').trim());

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const tokenMatches = (token: string, tokenHash: string) => {
  const a = Buffer.from(hashToken(token));
  const b = Buffer.from(String(tokenHash || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Subjek custom admin dwibahasa: { label (ID), labelEn (EN) }.
// Format lama berupa string tetap diterima (labelEn diisi dari bawaan/label).
export function sanitizeSubjects(value: unknown): ContactSubjectOption[] {
  const raw = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const out: ContactSubjectOption[] = [];
  for (const item of raw) {
    const obj = item && typeof item === 'object' ? (item as any) : null;
    const label = cleanOneLine(obj ? obj.label : item, 80);
    const key = label.toLowerCase().replace(/\s+/g, ' ');
    if (label.length < 3 || key === OTHER_SUBJECT.toLowerCase() || key === OTHER_SUBJECT_EN.toLowerCase() || seen.has(key)) continue;
    seen.add(key);
    const labelEnRaw = cleanOneLine(obj?.labelEn, 80);
    out.push({ label, labelEn: labelEnRaw.length >= 3 ? labelEnRaw : defaultSubjectEn(label) });
    if (out.length >= 30) break;
  }
  return out;
}

async function loadSubjects(pool: any): Promise<{ subjects: ContactSubjectOption[]; customized: boolean }> {
  try {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [SUBJECTS_KEY]);
    let data: any = Array.isArray(r?.rows) ? r.rows[0]?.data : undefined;
    for (let i = 0; i < 2 && typeof data === 'string'; i++) {
      try { data = JSON.parse(data); } catch { data = null; break; }
    }
    const subjects = sanitizeSubjects(data?.subjects);
    if (subjects.length) return { subjects, customized: true };
  } catch { /* daftar bawaan tetap dipakai */ }
  return { subjects: DEFAULT_CONTACT_SUBJECTS.map((x) => ({ ...x })), customized: false };
}

async function saveSubjects(pool: any, subjects: ContactSubjectOption[]) {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [SUBJECTS_KEY, JSON.stringify({ subjects, updatedAt: new Date().toISOString() })],
  );
}

// Nomor tiket diterbitkan & dikunci sejak halaman kontak dibuka (reservasi),
// lalu nomor yang sama dipakai saat form dikirim. Reservasi kedaluwarsa
// 2 jam; nomornya tidak dipakai ulang agar tidak ada dua case bernomor sama.
async function reserveTicket(pool: any) {
  const now = new Date();
  const token = crypto.randomBytes(24).toString('base64url');
  const reservation: TicketReservation = {
    id: crypto.randomUUID(),
    seq: 0,
    ticketNumber: '',
    tokenHash: hashToken(token),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS).toISOString(),
  };
  if (hasRealDb()) {
    const initial: TicketStore = {
      seq: 1,
      tickets: [],
      reservations: [{ ...reservation, seq: 1, ticketNumber: formatTicketNumber(1) }],
    };
    const r = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         data = jsonb_build_object(
           'seq', COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1,
           'tickets', COALESCE(app_state.data->'tickets', '[]'::jsonb),
           'reservations', (
             SELECT COALESCE(jsonb_agg(x ORDER BY (CASE WHEN x->>'seq' ~ '^[0-9]{1,9}$' THEN (x->>'seq')::int ELSE 0 END)), '[]'::jsonb)
             FROM (
               SELECT x FROM (
                 SELECT value AS x FROM jsonb_array_elements(COALESCE(app_state.data->'reservations', '[]'::jsonb))
                 WHERE COALESCE(value->>'expiresAt', '') > $4
                 UNION ALL
                 SELECT $3::jsonb || jsonb_build_object(
                   'seq', COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1,
                   'ticketNumber', 'PU-' || lpad((COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1)::text, 6, '0'))
               ) merged ORDER BY (CASE WHEN x->>'seq' ~ '^[0-9]{1,9}$' THEN (x->>'seq')::int ELSE 0 END) DESC LIMIT ${MAX_RESERVATIONS_KEPT}
             ) kept
           )
         ), updated_at = NOW()
       RETURNING data`,
      [STORE_KEY, JSON.stringify(initial), JSON.stringify(reservation), now.toISOString()],
    );
    const found = parseStore(r.rows[0]?.data).reservations.find((x) => x.id === reservation.id);
    if (!found) throw new Error('Nomor tiket gagal diterbitkan.');
    return { ...found, token };
  }
  return withLock(async () => {
    const store = await loadStore(pool);
    const seq = store.seq + 1;
    const saved = { ...reservation, seq, ticketNumber: formatTicketNumber(seq) };
    store.seq = seq;
    store.reservations = [...store.reservations.filter((x) => x.expiresAt > now.toISOString()), saved]
      .slice(-MAX_RESERVATIONS_KEPT);
    await saveStore(pool, store);
    return { ...saved, token };
  });
}

async function createTicket(
  pool: any,
  input: { name: string; email: string; subject: string; subjectEn?: string; subjectOption?: string; subjectOptionEn?: string; customSubject?: string; message: string; lang?: 'id' | 'en' },
  reserved?: TicketReservation,
): Promise<ContactTicket> {
  const now = new Date().toISOString();
  const base = {
    id: reserved?.id || crypto.randomUUID(),
    name: input.name,
    email: input.email,
    subject: input.subject,
    subjectEn: input.subjectEn || input.subject,
    subjectOption: input.subjectOption || input.subject,
    subjectOptionEn: input.subjectOptionEn || input.subjectEn || input.subject,
    customSubject: input.customSubject || '',
    message: input.message,
    lang: input.lang === 'en' ? 'en' as const : 'id' as const,
    notifications: [] as TicketNotificationLog[],
    replies: [] as ContactTicketReply[],
    status: 'pending' as ContactTicketStatus,
    adminNote: '',
    createdAt: now,
    updatedAt: now,
    history: [{ status: 'pending' as ContactTicketStatus, at: now }],
  };

  if (hasRealDb()) {
    // Satu pernyataan atomik: seq naik di dalam SQL, tiket baru ditempel
    // dengan nomor PU-xxxxxx sesuai seq hasil kenaikan. Baris app_state
    // terkunci selama UPDATE, jadi pengiriman bersamaan tetap berurutan.
    const initial: TicketStore = {
      seq: reserved?.seq || 1,
      tickets: [{ ...base, seq: reserved?.seq || 1, ticketNumber: reserved?.ticketNumber || formatTicketNumber(1) }],
      reservations: [],
    };
    const r = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         data = jsonb_build_object(
           'seq', CASE WHEN $4::int > 0 THEN GREATEST(COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0), $4::int)
                       ELSE COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1 END,
           'reservations', (
             SELECT COALESCE(jsonb_agg(x ORDER BY (CASE WHEN x->>'seq' ~ '^[0-9]{1,9}$' THEN (x->>'seq')::int ELSE 0 END)), '[]'::jsonb)
             FROM jsonb_array_elements(COALESCE(app_state.data->'reservations', '[]'::jsonb)) AS y(x)
             WHERE x->>'id' <> $5 AND COALESCE(x->>'expiresAt', '') > $6
           ),
           'tickets', (
             SELECT COALESCE(jsonb_agg(t ORDER BY (CASE WHEN t->>'seq' ~ '^[0-9]{1,9}$' THEN (t->>'seq')::int ELSE 0 END)), '[]'::jsonb)
             FROM (
               SELECT t FROM (
                 SELECT value AS t
                 FROM jsonb_array_elements(COALESCE(app_state.data->'tickets', '[]'::jsonb))
                 WHERE value->>'id' <> $5
                 UNION ALL
                 SELECT $3::jsonb || jsonb_build_object(
                   'seq', CASE WHEN $4::int > 0 THEN $4::int ELSE COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1 END,
                   'ticketNumber', CASE WHEN $4::int > 0 THEN $7::text
                     ELSE 'PU-' || lpad((COALESCE(CASE WHEN app_state.data->>'seq' ~ '^[0-9]{1,9}$' THEN (app_state.data->>'seq')::int END, 0) + 1)::text, 6, '0') END
                 )
               ) merged
               ORDER BY (CASE WHEN t->>'seq' ~ '^[0-9]{1,9}$' THEN (t->>'seq')::int ELSE 0 END) DESC
               LIMIT ${MAX_TICKETS_KEPT}
             ) kept
           )
         ),
         updated_at = NOW()
       RETURNING data`,
      [STORE_KEY, JSON.stringify(initial), JSON.stringify(base), reserved?.seq || 0, reserved?.id || '', now, reserved?.ticketNumber || ''],
    );
    const store = parseStore(r.rows[0]?.data);
    const created = store.tickets.find((t) => t.id === base.id);
    if (!created) throw new Error('Tiket kontak gagal tersimpan.');
    return created;
  }

  return withLock(async () => {
    const store = await loadStore(pool);
    const existing = store.tickets.find((t) => t.id === base.id);
    if (existing) return existing;
    const seq = reserved?.seq || store.seq + 1;
    const ticket: ContactTicket = { ...base, seq, ticketNumber: reserved?.ticketNumber || formatTicketNumber(seq) };
    store.seq = Math.max(store.seq, seq);
    store.reservations = store.reservations.filter((x) => x.id !== reserved?.id && x.expiresAt > now);
    store.tickets = [...store.tickets, ticket].slice(-MAX_TICKETS_KEPT);
    await saveStore(pool, store);
    return ticket;
  });
}

async function updateTicketStatus(
  pool: any,
  id: string,
  status: ContactTicketStatus,
  adminNote: string | undefined,
): Promise<ContactTicket | null> {
  const now = new Date().toISOString();

  if (hasRealDb()) {
    // Atomik juga, agar perubahan status admin tidak menimpa tiket baru
    // yang masuk bersamaan dari form kontak.
    const patch: Record<string, unknown> = { status, updatedAt: now };
    if (adminNote !== undefined) patch.adminNote = adminNote;
    const r = await pool.query(
      `UPDATE app_state SET
         data = jsonb_set(data, '{tickets}', (
           SELECT COALESCE(jsonb_agg(
             CASE WHEN t->>'id' = $2 OR t->>'ticketNumber' = $2
               THEN t || $3::jsonb || jsonb_build_object(
                 'history', COALESCE(t->'history', '[]'::jsonb) || $4::jsonb)
               ELSE t END
             ORDER BY (CASE WHEN t->>'seq' ~ '^[0-9]{1,9}$' THEN (t->>'seq')::int ELSE 0 END)), '[]'::jsonb)
           FROM jsonb_array_elements(COALESCE(data->'tickets', '[]'::jsonb)) AS x(t)
         )),
         updated_at = NOW()
       WHERE id = $1 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(data->'tickets', '[]'::jsonb)) AS x(t)
         WHERE t->>'id' = $2 OR t->>'ticketNumber' = $2
       )
       RETURNING data`,
      [STORE_KEY, id, JSON.stringify(patch), JSON.stringify([{ status, at: now }])],
    );
    if (!r.rows.length) return null;
    const store = parseStore(r.rows[0]?.data);
    return store.tickets.find((t) => t.id === id || t.ticketNumber === id) || null;
  }

  return withLock(async () => {
    const store = await loadStore(pool);
    const idx = store.tickets.findIndex((t) => t.id === id || t.ticketNumber === id);
    if (idx < 0) return null;
    const prev = store.tickets[idx];
    const updated: ContactTicket = {
      ...prev,
      status,
      adminNote: adminNote !== undefined ? adminNote : prev.adminNote || '',
      updatedAt: now,
      history: [...(Array.isArray(prev.history) ? prev.history : []), { status, at: now }].slice(-100),
    };
    store.tickets[idx] = updated;
    await saveStore(pool, store);
    return updated;
  });
}


// Tempel balasan admin ke tiket secara atomik. Balasan dengan id yang
// sama (kirim ulang) tidak digandakan: duplicate=true dan pemanggil tidak
// mengirim email lagi. Status boleh sekalian diubah dalam satu aksi;
// riwayat status hanya ditambah bila status benar berubah.
async function appendTicketReply(
  pool: any,
  id: string,
  reply: ContactTicketReply,
  nextStatus: ContactTicketStatus | undefined,
): Promise<{ ticket: ContactTicket; duplicate: boolean } | null> {
  const now = reply.at;

  if (hasRealDb()) {
    const before = (await loadStore(pool)).tickets.find(
      (t) => t.id === id || t.ticketNumber === id,
    );
    if (!before) return null;
    const existingReplies = Array.isArray(before.replies) ? before.replies : [];
    if (existingReplies.some((r) => r.id === reply.id)) {
      return { ticket: before, duplicate: true };
    }
    if (existingReplies.length >= MAX_REPLIES_PER_TICKET) {
      throw new Error('REPLY_LIMIT');
    }
    const statusChanged = Boolean(nextStatus && nextStatus !== before.status);
    const patch: Record<string, unknown> = { updatedAt: now };
    if (statusChanged) patch.status = nextStatus;
    const r = await pool.query(
      `UPDATE app_state SET
         data = jsonb_set(data, '{tickets}', (
           SELECT COALESCE(jsonb_agg(
             CASE WHEN (t->>'id' = $2 OR t->>'ticketNumber' = $2)
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(t->'replies', '[]'::jsonb)) AS r(x) WHERE x->>'id' = ($4::jsonb->0->>'id'))
               THEN t || $3::jsonb || jsonb_build_object(
                 'replies', COALESCE(t->'replies', '[]'::jsonb) || $4::jsonb,
                 'history', COALESCE(t->'history', '[]'::jsonb) || $5::jsonb)
               ELSE t END
             ORDER BY (CASE WHEN t->>'seq' ~ '^[0-9]{1,9}$' THEN (t->>'seq')::int ELSE 0 END)), '[]'::jsonb)
           FROM jsonb_array_elements(COALESCE(data->'tickets', '[]'::jsonb)) AS x(t)
         )),
         updated_at = NOW()
       WHERE id = $1 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(data->'tickets', '[]'::jsonb)) AS x(t)
         WHERE t->>'id' = $2 OR t->>'ticketNumber' = $2
       )
       RETURNING data`,
      [
        STORE_KEY,
        id,
        JSON.stringify(patch),
        JSON.stringify([reply]),
        JSON.stringify(statusChanged ? [{ status: nextStatus, at: now }] : []),
      ],
    );
    if (!r.rows.length) return null;
    const ticket = parseStore(r.rows[0]?.data).tickets.find(
      (t) => t.id === id || t.ticketNumber === id,
    );
    return ticket ? { ticket, duplicate: false } : null;
  }

  return withLock(async () => {
    const store = await loadStore(pool);
    const idx = store.tickets.findIndex((t) => t.id === id || t.ticketNumber === id);
    if (idx < 0) return null;
    const prev = store.tickets[idx];
    const existingReplies = Array.isArray(prev.replies) ? prev.replies : [];
    if (existingReplies.some((r) => r.id === reply.id)) {
      return { ticket: prev, duplicate: true };
    }
    if (existingReplies.length >= MAX_REPLIES_PER_TICKET) {
      throw new Error('REPLY_LIMIT');
    }
    const statusChanged = Boolean(nextStatus && nextStatus !== prev.status);
    const updated: ContactTicket = {
      ...prev,
      status: statusChanged ? (nextStatus as ContactTicketStatus) : prev.status,
      replies: [...existingReplies, reply],
      updatedAt: now,
      history: statusChanged
        ? [...(Array.isArray(prev.history) ? prev.history : []), { status: nextStatus as ContactTicketStatus, at: now }]
        : prev.history,
    };
    store.tickets[idx] = updated;
    await saveStore(pool, store);
    return { ticket: updated, duplicate: false };
  });
}

// Catat hasil pengiriman notifikasi email ke tiket (maks 20 entri terakhir)
// agar admin bisa melihat apakah email user/admin benar terkirim, dilewati
// karena layanan email belum dikonfigurasi, atau gagal. Atomik di SQL.
async function appendNotificationLogs(
  pool: any,
  ticketId: string,
  logs: TicketNotificationLog[],
): Promise<ContactTicket | null> {
  if (!logs.length) return null;
  if (hasRealDb()) {
    const r = await pool.query(
      `UPDATE app_state SET
         data = jsonb_set(data, '{tickets}', (
           SELECT COALESCE(jsonb_agg(
             CASE WHEN t->>'id' = $2
               THEN jsonb_set(t, '{notifications}', (
                 SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'at')), '[]'::jsonb)
                 FROM (
                   SELECT x FROM (
                     SELECT value AS x FROM jsonb_array_elements(COALESCE(t->'notifications', '[]'::jsonb))
                     UNION ALL
                     SELECT value AS x FROM jsonb_array_elements($3::jsonb)
                   ) merged ORDER BY (x->>'at') DESC LIMIT 20
                 ) kept
               ))
               ELSE t END
             ORDER BY (CASE WHEN t->>'seq' ~ '^[0-9]{1,9}$' THEN (t->>'seq')::int ELSE 0 END)), '[]'::jsonb)
           FROM jsonb_array_elements(COALESCE(data->'tickets', '[]'::jsonb)) AS x(t)
         )),
         updated_at = NOW()
       WHERE id = $1
       RETURNING data`,
      [STORE_KEY, ticketId, JSON.stringify(logs)],
    );
    if (!r.rows.length) return null;
    return parseStore(r.rows[0]?.data).tickets.find((t) => t.id === ticketId) || null;
  }
  return withLock(async () => {
    const store = await loadStore(pool);
    const idx = store.tickets.findIndex((t) => t.id === ticketId);
    if (idx < 0) return null;
    const prev = store.tickets[idx];
    const updated: ContactTicket = {
      ...prev,
      notifications: [...(Array.isArray(prev.notifications) ? prev.notifications : []), ...logs].slice(-20),
    };
    store.tickets[idx] = updated;
    await saveStore(pool, store);
    return updated;
  });
}

export function registerContactTicketRoutes(app: express.Express, pool: any) {
  // Anti spam: maksimal 5 tiket per 15 menit per IP+email.
  const contactLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) =>
      `contact:${ipKeyGenerator(req.ip || '')}:${cleanEmailInput(req.body?.email)}`,
    message: {
      success: false,
      error: 'Terlalu banyak pesan terkirim. Tunggu beberapa menit lalu coba lagi.',
    },
  });

  const reserveLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) => `contact-reserve:${ipKeyGenerator(req.ip || '')}`,
    message: { success: false, error: 'Terlalu banyak nomor tiket diminta. Tunggu beberapa menit lalu coba lagi.' },
  });

  const statusLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) =>
      `contact-status:${ipKeyGenerator(req.ip || '')}:${cleanEmailInput(req.body?.email)}`,
    message: { success: false, error: 'Terlalu banyak cek status. Tunggu beberapa menit lalu coba lagi.' },
  });

  // Publik: daftar subjek pilihan dwibahasa (custom admin dari Supabase) + Lainnya/Other.
  app.get('/api/contact/subjects', async (_req, res) => {
    const { subjects } = await loadSubjects(pool);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, subjects, otherSubject: OTHER_SUBJECT, otherSubjectEn: OTHER_SUBJECT_EN });
  });

  // Publik: user cek status tiket dengan nomor tiket + email pengirim.
  // Email wajib cocok agar status/pesan orang lain tidak bisa diintip;
  // jawaban gagal dibuat umum (anti tebak nomor).
  app.post('/api/contact/tickets/status', statusLimiter, async (req, res) => {
    try {
      const ticketNumber = cleanTicketNumberInput(req.body?.ticketNumber);
      const email = cleanEmailInput(req.body?.email);
      if (!ticketNumber || !isStrictEmail(email)) {
        return res.status(400).json({
          success: false,
          error: 'Masukkan nomor tiket format PU-000001 dan email yang dipakai saat mengirim pesan.',
        });
      }
      const store = await loadStore(pool);
      const ticket = store.tickets.find(
        (t) => t.ticketNumber === ticketNumber && t.email === email,
      );
      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Tiket tidak ditemukan. Periksa nomor tiket dan email pengirimnya.',
        });
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        ticket: {
          ticketNumber: ticket.ticketNumber,
          status: ticket.status,
          subject: ticket.subject,
          subjectEn: ticket.subjectEn || ticket.subject,
          createdAt: ticket.createdAt,
          updatedAt: ticket.updatedAt,
          history: Array.isArray(ticket.history) ? ticket.history : [],
          // Balasan admin memang untuk user ini (email sudah cocok).
          // Catatan admin internal dan log notifikasi tidak ikut diekspos.
          replies: (Array.isArray(ticket.replies) ? ticket.replies : [])
            .filter((r) => r && typeof r.message === 'string' && r.message)
            .map((r) => ({ message: r.message, at: r.at })),
        },
      });
    } catch (err) {
      console.error('Check contact ticket status error:', err);
      res.status(500).json({ success: false, error: 'Gagal cek status tiket. Coba lagi sebentar lagi.' });
    }
  });

  // Publik: halaman kontak dibuka -> nomor tiket diterbitkan & terkunci.
  app.post('/api/contact/tickets/reserve', reserveLimiter, async (_req, res) => {
    try {
      const r = await reserveTicket(pool);
      res.status(201).json({
        success: true,
        reservation: {
          reservationId: r.id,
          ticketNumber: r.ticketNumber,
          token: r.token,
          expiresAt: r.expiresAt,
        },
      });
    } catch (err) {
      console.error('Reserve contact ticket error:', err);
      res.status(500).json({ success: false, error: 'Nomor tiket gagal diterbitkan. Coba lagi sebentar lagi.' });
    }
  });

  // Publik: kirim form kontak -> case tersimpan dengan nomor terkunci.
  app.post('/api/contact/tickets', contactLimiter, async (req, res) => {
    try {
      // Honeypot anti bot: field tersembunyi yang hanya diisi bot.
      if (foldText(req.body?.website).trim() || foldText(req.body?.pu_hp_x).trim()) {
        return res.status(400).json({ success: false, error: 'Pesan ditolak. Coba kirim ulang.' });
      }
      const name = cleanOneLine(req.body?.name, 80);
      const email = cleanEmailInput(req.body?.email);
      const subjectOptionRaw = cleanOneLine(req.body?.subject, 80);
      const customSubject = cleanOneLine(req.body?.customSubject, 80);
      const message = cleanText(req.body?.message, 2000);

      if (name.length < 2 || !/[\p{L}\p{N}]/u.test(name)) {
        return res.status(400).json({ success: false, error: 'Masukkan nama lengkap minimal 2 karakter.' });
      }
      if (!isStrictEmail(email)) {
        return res.status(400).json({ success: false, error: 'Format alamat email tidak valid.' });
      }
      const { subjects } = await loadSubjects(pool);
      const matched = subjects.find(
        (x) => subjectKey(x.label) === subjectKey(subjectOptionRaw)
          || subjectKey(x.labelEn) === subjectKey(subjectOptionRaw),
      );
      const isOther = subjectKey(subjectOptionRaw) === subjectKey(OTHER_SUBJECT)
        || subjectKey(subjectOptionRaw) === subjectKey(OTHER_SUBJECT_EN);
      if (!matched && !isOther) {
        return res.status(400).json({ success: false, error: 'Pilih subjek dari daftar yang tersedia.' });
      }
      if (isOther && customSubject.length < 3) {
        return res.status(400).json({ success: false, error: 'Isi subjek lainnya minimal 3 karakter.' });
      }
      const subjectOption = isOther ? OTHER_SUBJECT : (matched as ContactSubjectOption).label;
      const subjectOptionEn = isOther ? OTHER_SUBJECT_EN : (matched as ContactSubjectOption).labelEn;
      const subject = isOther ? `${OTHER_SUBJECT}: ${customSubject}` : subjectOption;
      const subjectEn = isOther ? `${OTHER_SUBJECT_EN}: ${customSubject}` : subjectOptionEn;
      if (message.length < 10 || !/[\p{L}\p{N}]/u.test(message)) {
        return res.status(400).json({
          success: false,
          error: 'Pesan minimal 10 karakter agar tim kami dapat memahami kebutuhan Anda.',
        });
      }

      // Klaim nomor terkunci dari saat halaman kontak dibuka.
      let reserved: TicketReservation | undefined;
      const reservationId = cleanOneLine(req.body?.reservationId, 80);
      const reservationToken = foldText(req.body?.reservationToken).trim();
      if (reservationId || reservationToken) {
        const store = await loadStore(pool);
        const existing = reservationToken ? store.tickets.find((t) => t.id === reservationId) : undefined;
        if (existing) {
          return res.status(201).json({
            success: true,
            ticket: { ticketNumber: existing.ticketNumber, status: existing.status, createdAt: existing.createdAt },
            message: `Pesan diterima. Nomor tiket Anda ${existing.ticketNumber}, status Menunggu.`,
          });
        }
        const found = store.reservations.find((x) => x.id === reservationId);
        if (!found || !tokenMatches(reservationToken, found.tokenHash)) {
          return res.status(400).json({
            success: false, code: 'TICKET_RESERVATION_INVALID',
            error: 'Nomor tiket tidak valid. Muat ulang halaman kontak untuk nomor baru.',
          });
        }
        if (found.expiresAt <= new Date().toISOString()) {
          return res.status(410).json({
            success: false, code: 'TICKET_RESERVATION_EXPIRED',
            error: 'Nomor tiket sudah kedaluwarsa. Nomor baru akan diterbitkan, lalu kirim lagi.',
          });
        }
        reserved = found;
      }
      const lang = foldText(req.body?.language).trim().toLowerCase().startsWith('en') ? 'en' as const : 'id' as const;
      const ticket = await createTicket(
        pool,
        { name, email, subject, subjectEn, subjectOption, subjectOptionEn, customSubject: isOther ? customSubject : '', message, lang },
        reserved,
      );
      // Notifikasi email user + admin. Kegagalan email tidak menggagalkan
      // tiket; hasilnya dicatat di tiket dan dilaporkan jujur ke user.
      const notification = await notifyTicketCreated(pool, ticket).catch((err) => {
        console.error('Notify contact ticket created error:', err);
        return null;
      });
      if (notification) {
        await appendNotificationLogs(pool, ticket.id, notification.logs).catch((err) =>
          console.error('Append ticket notification log error:', err));
      }
      res.status(201).json({
        success: true,
        ticket: {
          ticketNumber: ticket.ticketNumber,
          status: ticket.status,
          createdAt: ticket.createdAt,
        },
        notifications: notification?.summary || { userEmail: 'failed', adminEmail: 'failed' },
        message: `Pesan diterima. Nomor tiket Anda ${ticket.ticketNumber}, status Menunggu.`,
      });
    } catch (err) {
      console.error('Create contact ticket error:', err);
      res.status(500).json({ success: false, error: 'Gagal mengirim pesan. Coba lagi sebentar lagi.' });
    }
  });

  // Admin: monitoring semua case kontak, terbaru dulu, plus hitungan status.
  app.get('/api/admin/contact-tickets', async (_req, res) => {
    try {
      const store = await loadStore(pool);
      const tickets = [...store.tickets].sort((a, b) => (b.seq || 0) - (a.seq || 0));
      const counts = { total: tickets.length, pending: 0, approved: 0, done: 0, rejected: 0 };
      for (const t of tickets) {
        if ((CONTACT_TICKET_STATUSES as readonly string[]).includes(t.status)) (counts as any)[t.status] += 1;
      }
      res.setHeader('Cache-Control', 'no-store');
      const subjectInfo = await loadSubjects(pool);
      res.json({
        success: true, tickets, counts, statuses: CONTACT_TICKET_STATUSES,
        subjects: subjectInfo.subjects, subjectsCustomized: subjectInfo.customized,
        defaultSubjects: DEFAULT_CONTACT_SUBJECTS, otherSubject: OTHER_SUBJECT, otherSubjectEn: OTHER_SUBJECT_EN,
        activeReservations: store.reservations.filter((x) => x.expiresAt > new Date().toISOString()).length,
      });
    } catch (err) {
      console.error('Admin load contact tickets error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat tiket kontak.' });
    }
  });

  // Admin: ubah status case manual (Approve / Pending / Selesai / Ditolak).
  app.post('/api/admin/contact-tickets/:id/status', async (req, res) => {
    try {
      const status = cleanStatusInput(req.body?.status) as ContactTicketStatus;
      if (!(CONTACT_TICKET_STATUSES as readonly string[]).includes(status)) {
        return res.status(400).json({ success: false, error: 'Status tidak dikenal.' });
      }
      const adminNote =
        req.body?.adminNote === undefined ? undefined : cleanText(req.body.adminNote, 500);
      const ticketId = cleanTicketNumberInput(req.params.id) || foldText(req.params.id).trim();
      const before = (await loadStore(pool)).tickets.find(
        (t) => t.id === ticketId || t.ticketNumber === ticketId,
      );
      const updated = await updateTicketStatus(pool, ticketId, status, adminNote);
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Tiket kontak tidak ditemukan.' });
      }
      // Email update status ke user hanya bila status benar berubah;
      // catatan admin internal tidak ikut dikirim.
      let ticket = updated;
      let notifications: { userEmail: string } | undefined;
      if (before && before.status !== status) {
        const notification = await notifyTicketStatusChanged(pool, updated).catch((err) => {
          console.error('Notify contact ticket status error:', err);
          return null;
        });
        if (notification) {
          notifications = notification.summary;
          ticket = (await appendNotificationLogs(pool, updated.id, notification.logs).catch((err) => {
            console.error('Append ticket notification log error:', err);
            return null;
          })) || updated;
        } else {
          notifications = { userEmail: 'failed' };
        }
      }
      res.json({ success: true, ticket, notifications, message: 'Status tiket diperbarui.' });
    } catch (err) {
      console.error('Admin update contact ticket error:', err);
      res.status(500).json({ success: false, error: 'Gagal memperbarui status tiket.' });
    }
  });

  // Admin: balas user. Balasan tersimpan di tiket, tampil di cek status
  // user (nomor + email cocok), dan dikirim via email ke pengirim.
  // Di belakang adminAuthMiddleware global /api/admin. HTML dibuang,
  // clientRequestId membuat kirim ulang tidak menggandakan balasan/email.
  app.post('/api/admin/contact-tickets/:id/reply', async (req, res) => {
    try {
      const message = cleanText(req.body?.message, MAX_REPLY_LENGTH);
      if (message.length < 5) {
        return res.status(400).json({
          success: false,
          error: 'Isi balasan minimal 5 karakter agar pengguna memahami jawabannya.',
        });
      }
      let nextStatus: ContactTicketStatus | undefined;
      if (req.body?.status !== undefined && cleanStatusInput(req.body.status) !== '') {
        const status = cleanStatusInput(req.body.status) as ContactTicketStatus;
        if (!(CONTACT_TICKET_STATUSES as readonly string[]).includes(status)) {
          return res.status(400).json({ success: false, error: 'Status tidak dikenal.' });
        }
        nextStatus = status;
      }
      const clientRequestId = cleanOneLine(req.body?.clientRequestId, 80);
      const reply: ContactTicketReply = {
        id: /^[A-Za-z0-9_-]{8,80}$/.test(clientRequestId) ? clientRequestId : crypto.randomUUID(),
        message,
        at: new Date().toISOString(),
      };
      const ticketId = cleanTicketNumberInput(req.params.id) || foldText(req.params.id).trim();
      let result: { ticket: ContactTicket; duplicate: boolean } | null;
      try {
        result = await appendTicketReply(pool, ticketId, reply, nextStatus);
      } catch (err: any) {
        if (err?.message === 'REPLY_LIMIT') {
          return res.status(409).json({
            success: false,
            error: `Tiket ini sudah mencapai batas ${MAX_REPLIES_PER_TICKET} balasan.`,
          });
        }
        throw err;
      }
      if (!result) {
        return res.status(404).json({ success: false, error: 'Tiket kontak tidak ditemukan.' });
      }
      if (result.duplicate) {
        return res.json({
          success: true,
          ticket: result.ticket,
          duplicate: true,
          message: 'Balasan ini sudah tersimpan sebelumnya, tidak dikirim ulang.',
        });
      }
      // Email balasan ke user. Kegagalan email tidak menggagalkan balasan:
      // balasan tetap terbaca user di halaman kontak, hasil email dicatat.
      let ticket = result.ticket;
      let notifications: { userEmail: string } = { userEmail: 'failed' };
      const notification = await notifyTicketReply(pool, ticket, reply).catch((err) => {
        console.error('Notify contact ticket reply error:', err);
        return null;
      });
      if (notification) {
        notifications = notification.summary;
        ticket = (await appendNotificationLogs(pool, ticket.id, notification.logs).catch((err) => {
          console.error('Append ticket notification log error:', err);
          return null;
        })) || ticket;
      }
      res.status(201).json({
        success: true,
        ticket,
        notifications,
        message: 'Balasan tersimpan dan tampil untuk pengguna di halaman kontak.',
      });
    } catch (err) {
      console.error('Admin reply contact ticket error:', err);
      res.status(500).json({ success: false, error: 'Gagal mengirim balasan. Coba lagi sebentar lagi.' });
    }
  });

  // Admin: custom daftar subjek kontak, tersimpan Supabase, berlaku live.
  // "Lainnya" selalu ada otomatis dan tidak bisa dihapus.
  app.put('/api/admin/contact-tickets/subjects', async (req, res) => {
    try {
      const subjects = sanitizeSubjects(req.body?.subjects);
      if (!subjects.length) {
        return res.status(400).json({ success: false, error: 'Daftar subjek minimal 1 pilihan (selain Lainnya).' });
      }
      await saveSubjects(pool, subjects);
      res.json({
        success: true, subjects, otherSubject: OTHER_SUBJECT, otherSubjectEn: OTHER_SUBJECT_EN,
        message: 'Daftar subjek kontak (ID & EN) diperbarui dan langsung berlaku di halaman kontak.',
      });
    } catch (err) {
      console.error('Admin save contact subjects error:', err);
      res.status(500).json({ success: false, error: 'Gagal menyimpan daftar subjek.' });
    }
  });
}
