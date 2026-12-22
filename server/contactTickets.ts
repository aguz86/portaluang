import crypto from 'crypto';
import type express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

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
// adminAuthMiddleware global /api/admin) dan mengubah status manual:
// pending (Menunggu) -> approved (Disetujui) -> done (Selesai), atau
// rejected (Ditolak). Endpoint ini tidak pernah membaca saldo/data user.

const STORE_KEY = 'contact_tickets';
const MAX_TICKETS_KEPT = 1000;

export const CONTACT_TICKET_STATUSES = ['pending', 'approved', 'done', 'rejected'] as const;
export type ContactTicketStatus = (typeof CONTACT_TICKET_STATUSES)[number];

export type ContactTicket = {
  id: string;
  ticketNumber: string;
  seq: number;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: ContactTicketStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  history: { status: ContactTicketStatus; at: string }[];
};

type TicketStore = { seq: number; tickets: ContactTicket[] };

const formatTicketNumber = (seq: number) => `PU-${String(seq).padStart(6, '0')}`;

const cleanText = (value: unknown, max: number) =>
  String(value ?? '').replace(/<[^>]*>/g, '').trim().slice(0, max);

const cleanOneLine = (value: unknown, max: number) =>
  cleanText(value, max).replace(/\s+/g, ' ');

function parseStore(data: unknown): TicketStore {
  let parsed: any = data;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; }
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tickets)) {
    return { seq: 0, tickets: [] };
  }
  const tickets = parsed.tickets.filter((t: any) => t && typeof t === 'object' && t.id && t.ticketNumber);
  const seq = Number.isFinite(Number(parsed.seq))
    ? Number(parsed.seq)
    : tickets.reduce((max: number, t: any) => Math.max(max, Number(t.seq) || 0), 0);
  return { seq, tickets };
}

async function loadStore(pool: any): Promise<TicketStore> {
  const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [STORE_KEY]);
  return parseStore(r.rows[0]?.data);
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

async function createTicket(
  pool: any,
  input: { name: string; email: string; subject: string; message: string },
): Promise<ContactTicket> {
  const now = new Date().toISOString();
  const base = {
    id: crypto.randomUUID(),
    name: input.name,
    email: input.email,
    subject: input.subject,
    message: input.message,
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
      seq: 1,
      tickets: [{ ...base, seq: 1, ticketNumber: formatTicketNumber(1) }],
    };
    const r = await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         data = jsonb_build_object(
           'seq', COALESCE((app_state.data->>'seq')::int, 0) + 1,
           'tickets', (
             SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'seq')::int), '[]'::jsonb)
             FROM (
               SELECT t FROM (
                 SELECT value AS t
                 FROM jsonb_array_elements(COALESCE(app_state.data->'tickets', '[]'::jsonb))
                 UNION ALL
                 SELECT $3::jsonb || jsonb_build_object(
                   'seq', COALESCE((app_state.data->>'seq')::int, 0) + 1,
                   'ticketNumber', 'PU-' || lpad((COALESCE((app_state.data->>'seq')::int, 0) + 1)::text, 6, '0')
                 )
               ) merged
               ORDER BY (t->>'seq')::int DESC
               LIMIT ${MAX_TICKETS_KEPT}
             ) kept
           )
         ),
         updated_at = NOW()
       RETURNING data`,
      [STORE_KEY, JSON.stringify(initial), JSON.stringify(base)],
    );
    const store = parseStore(r.rows[0]?.data);
    const created = store.tickets.find((t) => t.id === base.id);
    if (!created) throw new Error('Tiket kontak gagal tersimpan.');
    return created;
  }

  return withLock(async () => {
    const store = await loadStore(pool);
    const seq = store.seq + 1;
    const ticket: ContactTicket = { ...base, seq, ticketNumber: formatTicketNumber(seq) };
    store.seq = seq;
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
             ORDER BY (t->>'seq')::int), '[]'::jsonb)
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
      history: [...(Array.isArray(prev.history) ? prev.history : []), { status, at: now }],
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
      `contact:${ipKeyGenerator(req.ip || '')}:${String(req.body?.email || '').trim().toLowerCase()}`,
    message: {
      success: false,
      error: 'Terlalu banyak pesan terkirim. Tunggu beberapa menit lalu coba lagi.',
    },
  });

  // Publik: kirim form kontak -> case tersimpan + nomor tiket otomatis.
  app.post('/api/contact/tickets', contactLimiter, async (req, res) => {
    try {
      // Honeypot anti bot: field tersembunyi yang hanya diisi bot.
      if (String(req.body?.website || '').trim()) {
        return res.status(400).json({ success: false, error: 'Pesan ditolak. Coba kirim ulang.' });
      }
      const name = cleanOneLine(req.body?.name, 80);
      const email = cleanOneLine(req.body?.email, 120).toLowerCase();
      const subject = cleanOneLine(req.body?.subject, 120) || 'Pertanyaan umum';
      const message = cleanText(req.body?.message, 2000);

      if (name.length < 2) {
        return res.status(400).json({ success: false, error: 'Masukkan nama lengkap minimal 2 karakter.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Format alamat email tidak valid.' });
      }
      if (subject.length < 3) {
        return res.status(400).json({ success: false, error: 'Subjek minimal 3 karakter.' });
      }
      if (message.length < 10) {
        return res.status(400).json({
          success: false,
          error: 'Pesan minimal 10 karakter agar tim kami dapat memahami kebutuhan Anda.',
        });
      }

      const ticket = await createTicket(pool, { name, email, subject, message });
      res.status(201).json({
        success: true,
        ticket: {
          ticketNumber: ticket.ticketNumber,
          status: ticket.status,
          createdAt: ticket.createdAt,
        },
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
        if (t.status in counts) (counts as any)[t.status] += 1;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, tickets, counts, statuses: CONTACT_TICKET_STATUSES });
    } catch (err) {
      console.error('Admin load contact tickets error:', err);
      res.status(500).json({ success: false, error: 'Gagal memuat tiket kontak.' });
    }
  });

  // Admin: ubah status case manual (Approve / Pending / Selesai / Ditolak).
  app.post('/api/admin/contact-tickets/:id/status', async (req, res) => {
    try {
      const status = String(req.body?.status || '') as ContactTicketStatus;
      if (!(CONTACT_TICKET_STATUSES as readonly string[]).includes(status)) {
        return res.status(400).json({ success: false, error: 'Status tidak dikenal.' });
      }
      const adminNote =
        req.body?.adminNote === undefined ? undefined : cleanText(req.body.adminNote, 500);
      const updated = await updateTicketStatus(pool, String(req.params.id || ''), status, adminNote);
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Tiket kontak tidak ditemukan.' });
      }
      res.json({ success: true, ticket: updated, message: 'Status tiket diperbarui.' });
    } catch (err) {
      console.error('Admin update contact ticket error:', err);
      res.status(500).json({ success: false, error: 'Gagal memperbarui status tiket.' });
    }
  });
}
