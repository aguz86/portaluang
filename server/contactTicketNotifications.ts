import { getEmailConfig, sendEmail, wrapEmailLayout } from './email';
import { getErrorMonitorConfig, parseDeveloperEmails } from './errorMonitor';
import type { ContactTicket, ContactTicketReply, ContactTicketStatus } from './contactTickets';

// Notifikasi email tiket kontak Portal Uang.
//
// - Tiket baru: email konfirmasi ke pengirim (nomor tiket, subjek, status,
//   tautan cek status) dan email pemberitahuan ke admin (email kontak dari
//   Pengaturan Situs + email developer dari Monitor Error, bila terisi).
// - Status diubah admin: email update status ke pengirim.
// - Admin membalas: email berisi balasan admin ke pengirim. Balasan yang
//   sama juga tampil di cek status halaman kontak (nomor + email cocok),
//   jadi user tetap bisa membacanya walau email gagal/belum dikonfigurasi.
//
// Keamanan:
// - Isi pesan TIDAK diulang ke email pengirim (bila alamat salah ketik,
//   isi pesan tidak bocor ke orang lain); isi pesan hanya masuk email admin.
// - Catatan admin (adminNote) bersifat internal, tidak pernah dikirim ke user.
// - Semua teks dari user di-escape sebelum masuk HTML; subjek email hanya
//   memakai nomor tiket + subjek pilihan yang sudah disanitasi satu baris.
// - Kegagalan email tidak pernah menggagalkan pembuatan tiket / ubah status:
//   hasil tiap pengiriman dicatat di tiket (notifications) untuk admin.
// - Bila layanan email belum dikonfigurasi, hasil dicatat jujur sebagai
//   notConfigured, bukan diklaim terkirim.

export type TicketNotificationKind = 'created_user' | 'created_admin' | 'status_user' | 'reply_user';

export type TicketNotificationLog = {
  kind: TicketNotificationKind;
  channel: 'email';
  success: boolean;
  notConfigured?: boolean;
  status?: ContactTicketStatus;
  at: string;
};

export type TicketNotificationSummary = {
  userEmail: 'sent' | 'skipped' | 'failed';
  adminEmail?: 'sent' | 'skipped' | 'failed' | 'none';
};

const STATUS_LABEL: Record<ContactTicketStatus, { id: string; en: string }> = {
  pending: { id: 'Pending (Menunggu)', en: 'Pending' },
  approved: { id: 'Approve (Disetujui)', en: 'Approved' },
  done: { id: 'Selesai', en: 'Done' },
  rejected: { id: 'Ditolak', en: 'Rejected' },
};

const escapeHtml = (value: string) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const oneLine = (value: unknown, max = 120) =>
  Array.from(
    (typeof value === 'string' ? value : '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ).slice(0, max).join('');

const text = (value: unknown, fallback = '') =>
  typeof value === 'string' && value.trim() ? value : fallback;

// Setegas email akun: .a@b.co, a..b@c.co, a@-domain-.com, a@c..com ditolak,
// TLD punycode xn--... sah. Alamat kepanjangan ditolak utuh, tidak dipotong
// menjadi alamat orang lain (email admin berisi isi pesan user).
const isValidEmail = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  return /^[a-z]{2,}$/.test(tld) || /^xn--[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(tld);
};

const statusLabelOf = (ticket: ContactTicket, en: boolean) =>
  (STATUS_LABEL[ticket.status] || STATUS_LABEL.pending)[en ? 'en' : 'id'];

// appUrl dari config/env rusak (skema javascript:, kredensial tertanam,
// query/fragment) sebelumnya masuk href email apa adanya.
const safeAppUrl = (raw: unknown): string => {
  try {
    const url = new URL(typeof raw === 'string' && raw.trim() ? raw.trim() : 'https://portaluang.id');
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'https://portaluang.id';
    if (url.username || url.password) return 'https://portaluang.id';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return 'https://portaluang.id';
  }
};

const safeAppName = (raw: unknown): string => oneLine(raw, 60) || 'Portal Uang';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Kirim email melebihi batas waktu.')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function sendSafe(
  pool: any,
  kind: TicketNotificationKind,
  payload: { to: string; subject: string; html: string; text: string },
  status?: ContactTicketStatus,
): Promise<TicketNotificationLog> {
  try {
    const result: any = await withTimeout(
      sendEmail(pool, { ...payload, skipErrorMonitor: true }),
      10_000,
    );
    return {
      kind,
      channel: 'email',
      // success:"false" string truthy sebelumnya dicatat terkirim palsu.
      success: result?.success === true,
      ...(result?.notConfigured === true ? { notConfigured: true } : {}),
      ...(status ? { status } : {}),
      at: new Date().toISOString(),
    };
  } catch (err) {
    console.error(`[ContactTicket] Notifikasi ${kind} gagal:`, err);
    return { kind, channel: 'email', success: false, ...(status ? { status } : {}), at: new Date().toISOString() };
  }
}

const summarize = (logs: TicketNotificationLog[], kind: TicketNotificationKind) => {
  const mine = logs.filter((x) => x.kind === kind);
  if (!mine.length) return 'none' as const;
  if (mine.some((x) => x.success)) return 'sent' as const;
  if (mine.every((x) => x.notConfigured)) return 'skipped' as const;
  return 'failed' as const;
};

// Penerima admin: email kontak Pengaturan Situs (diatur admin) + email
// developer Monitor Error (diatur admin). Tanpa keduanya, tidak ada email
// admin yang dikirim ke alamat karangan.
async function adminRecipients(pool: any): Promise<string[]> {
  const out = new Set<string>();
  try {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', ['site_settings']);
    let data: any = r.rows[0]?.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
    const contactEmail = typeof data?.contactEmail === 'string' ? data.contactEmail.trim().toLowerCase() : '';
    if (isValidEmail(contactEmail)) out.add(contactEmail);
  } catch { /* abaikan, lanjut sumber lain */ }
  try {
    const cfg = await getErrorMonitorConfig(pool);
    for (const email of parseDeveloperEmails(cfg.developerEmail || '')) {
      const clean = String(email || '').trim().toLowerCase();
      if (isValidEmail(clean)) out.add(clean);
    }
  } catch { /* abaikan */ }
  return [...out].slice(0, 5);
}

function userTicketEmail(
  ticket: ContactTicket,
  appName: string,
  appUrl: string,
  mode: 'created' | 'status',
) {
  const en = ticket.lang === 'en';
  const statusLabel = statusLabelOf(ticket, en);
  const subjectText = oneLine(en ? text(ticket.subjectEn, text(ticket.subject)) : text(ticket.subject), 120) || '-';
  const ticketNumber = oneLine(ticket.ticketNumber, 40) || '-';
  const name = oneLine(ticket.name, 80) || (en ? 'there' : 'kak');
  const checkUrl = `${appUrl}/contact`;
  const subject = mode === 'created'
    ? (en
      ? `[${ticketNumber}] We received your message - ${appName}`
      : `[${ticketNumber}] Pesan kamu kami terima - ${appName}`)
    : (en
      ? `[${ticketNumber}] Ticket status: ${statusLabel} - ${appName}`
      : `[${ticketNumber}] Status tiket: ${statusLabel} - ${appName}`);
  const title = mode === 'created'
    ? (en ? 'Your message has been received' : 'Pesan kamu sudah kami terima')
    : (en ? 'Your ticket status has changed' : 'Status tiket kamu berubah');
  const intro = mode === 'created'
    ? (en
      ? `Hi ${name}, thank you for contacting ${appName}. Our team will review your message and reply by email.`
      : `Halo ${name}, terima kasih sudah menghubungi ${appName}. Tim kami akan meninjau pesanmu dan membalas melalui email.`)
    : (en
      ? `Hi ${name}, the status of your support ticket is now ${statusLabel}.`
      : `Halo ${name}, status tiket bantuan kamu sekarang ${statusLabel}.`);
  const rows: [string, string][] = en
    ? [
      ['Ticket number', ticketNumber],
      ['Subject', subjectText],
      ['Status', statusLabel],
    ]
    : [
      ['Nomor tiket', ticketNumber],
      ['Subjek', subjectText],
      ['Status', statusLabel],
    ];
  const tableHtml = rows
    .map(([k, v]) => `<tr><td style="padding:8px 12px;border:1px solid #292524;color:#a8a29e;">${escapeHtml(k)}</td><td style="padding:8px 12px;border:1px solid #292524;color:#ffffff;font-weight:700;">${escapeHtml(v)}</td></tr>`)
    .join('');
  const bodyHtml = `
    <p>${escapeHtml(intro)}</p>
    <table style="border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;">${tableHtml}</table>
    <p>${en
      ? 'Keep your ticket number. You can check the latest status on the contact page using your ticket number and this email address.'
      : 'Simpan nomor tiket ini. Kamu bisa cek status terbaru di halaman kontak memakai nomor tiket dan alamat email ini.'}</p>
    <p style="margin-top:20px;"><a href="${escapeHtml(checkUrl)}" style="display:inline-block;padding:12px 24px;background-color:#2563eb;color:#ffffff;font-weight:800;text-decoration:none;border-radius:10px;">${en ? 'Check Ticket Status' : 'Cek Status Tiket'}</a></p>
    <p style="font-size:12px;color:#a8a29e;">${en
      ? 'If you did not send this message, you can ignore this email.'
      : 'Bila kamu tidak merasa mengirim pesan ini, abaikan email ini.'}</p>
  `;
  const text = [
    intro,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    en ? `Check status: ${checkUrl}` : `Cek status: ${checkUrl}`,
  ].join('\n');
  return { subject, html: wrapEmailLayout(appName, title, bodyHtml, appUrl), text };
}

function adminTicketEmail(ticket: ContactTicket, appName: string, appUrl: string) {
  const ticketNumber = oneLine(ticket.ticketNumber, 40) || '-';
  const created = new Date(ticket.createdAt);
  const createdLabel = Number.isNaN(created.getTime())
    ? '-'
    : created.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
  const message = Array.from(text(ticket.message)).slice(0, 20_000).join('');
  const subject = `[${ticketNumber}] Tiket kontak baru: ${oneLine(ticket.subject, 80)} - ${appName}`;
  const title = 'Tiket Kontak Baru';
  const rows: [string, string][] = [
    ['Nomor tiket', ticketNumber],
    ['Nama', oneLine(ticket.name, 80) || '-'],
    ['Email pengirim', oneLine(ticket.email, 254) || '-'],
    ['Subjek', oneLine(ticket.subject, 120) || '-'],
    ['Status', statusLabelOf(ticket, false)],
    ['Waktu', createdLabel],
  ];
  const tableHtml = rows
    .map(([k, v]) => `<tr><td style="padding:8px 12px;border:1px solid #292524;color:#a8a29e;">${escapeHtml(k)}</td><td style="padding:8px 12px;border:1px solid #292524;color:#ffffff;font-weight:700;">${escapeHtml(v)}</td></tr>`)
    .join('');
  const bodyHtml = `
    <p>Ada tiket kontak baru masuk. Balas pengirim lewat email, lalu ubah statusnya di dashboard admin.</p>
    <table style="border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;">${tableHtml}</table>
    <p style="color:#a8a29e;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">Isi pesan</p>
    <div style="white-space:pre-wrap;background-color:#0c0a09;border:1px solid #292524;border-radius:12px;padding:16px;color:#e7e5e4;">${escapeHtml(message)}</div>
    <p style="margin-top:20px;"><a href="${escapeHtml(appUrl)}/admin/contact-tickets" style="display:inline-block;padding:12px 24px;background-color:#2563eb;color:#ffffff;font-weight:800;text-decoration:none;border-radius:10px;">Buka Tiket Kontak Admin</a></p>
  `;
  const text = [
    'Ada tiket kontak baru masuk.',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Isi pesan:',
    message,
    '',
    `Admin: ${appUrl}/admin/contact-tickets`,
  ].join('\n');
  return { subject, html: wrapEmailLayout(appName, title, bodyHtml, appUrl), text };
}

// Tiket baru dibuat: konfirmasi user + pemberitahuan admin, paralel.
export async function notifyTicketCreated(
  pool: any,
  ticket: ContactTicket,
): Promise<{ logs: TicketNotificationLog[]; summary: TicketNotificationSummary }> {
  const cfg = await getEmailConfig(pool).catch(() => null);
  const appName = safeAppName(cfg?.appName);
  const appUrl = safeAppUrl(cfg?.appUrl || process.env.APP_URL);
  const jobs: Promise<TicketNotificationLog>[] = [
    sendSafe(pool, 'created_user', { to: ticket.email, ...userTicketEmail(ticket, appName, appUrl, 'created') }, ticket.status),
  ];
  const recipients = await adminRecipients(pool);
  const adminMail = adminTicketEmail(ticket, appName, appUrl);
  for (const to of recipients) {
    jobs.push(sendSafe(pool, 'created_admin', { to, ...adminMail }, ticket.status));
  }
  const logs = await Promise.all(jobs);
  return {
    logs,
    summary: {
      userEmail: summarize(logs, 'created_user') as TicketNotificationSummary['userEmail'],
      adminEmail: summarize(logs, 'created_admin'),
    },
  };
}

// Status diubah admin: update ke user saja (admin yang mengubah, tidak
// perlu email ke dirinya sendiri). Catatan admin tidak ikut dikirim.
export async function notifyTicketStatusChanged(
  pool: any,
  ticket: ContactTicket,
): Promise<{ logs: TicketNotificationLog[]; summary: TicketNotificationSummary }> {
  const cfg = await getEmailConfig(pool).catch(() => null);
  const appName = safeAppName(cfg?.appName);
  const appUrl = safeAppUrl(cfg?.appUrl || process.env.APP_URL);
  const log = await sendSafe(
    pool,
    'status_user',
    { to: ticket.email, ...userTicketEmail(ticket, appName, appUrl, 'status') },
    ticket.status,
  );
  return {
    logs: [log],
    summary: { userEmail: summarize([log], 'status_user') as TicketNotificationSummary['userEmail'] },
  };
}

// Admin membalas tiket: email balasan ke pengirim. Isi balasan di-escape,
// pesan asli user dan catatan admin internal tidak ikut dikirim.
export async function notifyTicketReply(
  pool: any,
  ticket: ContactTicket,
  reply: ContactTicketReply,
): Promise<{ logs: TicketNotificationLog[]; summary: TicketNotificationSummary }> {
  const cfg = await getEmailConfig(pool).catch(() => null);
  const appName = safeAppName(cfg?.appName);
  const appUrl = safeAppUrl(cfg?.appUrl || process.env.APP_URL);
  const en = ticket.lang === 'en';
  const statusLabel = statusLabelOf(ticket, en);
  const subjectText = oneLine(en ? text(ticket.subjectEn, text(ticket.subject)) : text(ticket.subject), 120) || '-';
  const ticketNumber = oneLine(ticket.ticketNumber, 40) || '-';
  const name = oneLine(ticket.name, 80) || (en ? 'there' : 'kak');
  const replyMessage = Array.from(text(reply?.message)).slice(0, 20_000).join('');
  const checkUrl = `${appUrl}/contact`;
  const subject = en
    ? `[${ticketNumber}] Reply from our team - ${appName}`
    : `[${ticketNumber}] Balasan dari tim kami - ${appName}`;
  const title = en ? 'Our team replied to your ticket' : 'Tim kami membalas tiket kamu';
  const intro = en
    ? `Hi ${name}, our team replied to your support ticket ${ticketNumber} (${subjectText}). Current status: ${statusLabel}.`
    : `Halo ${name}, tim kami membalas tiket bantuan kamu ${ticketNumber} (${subjectText}). Status saat ini: ${statusLabel}.`;
  const bodyHtml = `
    <p>${escapeHtml(intro)}</p>
    <p style="color:#a8a29e;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">${en ? 'Reply from our team' : 'Balasan tim kami'}</p>
    <div style="white-space:pre-wrap;background-color:#0c0a09;border:1px solid #292524;border-radius:12px;padding:16px;color:#e7e5e4;">${escapeHtml(replyMessage)}</div>
    <p>${en
      ? 'You can also read this reply on the contact page using your ticket number and this email address.'
      : 'Balasan ini juga bisa kamu baca di halaman kontak memakai nomor tiket dan alamat email ini.'}</p>
    <p style="margin-top:20px;"><a href="${escapeHtml(checkUrl)}" style="display:inline-block;padding:12px 24px;background-color:#2563eb;color:#ffffff;font-weight:800;text-decoration:none;border-radius:10px;">${en ? 'View Ticket & Reply' : 'Lihat Tiket & Balasan'}</a></p>
    <p style="font-size:12px;color:#a8a29e;">${en
      ? 'If you did not send this message, you can ignore this email.'
      : 'Bila kamu tidak merasa mengirim pesan ini, abaikan email ini.'}</p>
  `;
  const text = [
    intro,
    '',
    en ? 'Reply from our team:' : 'Balasan tim kami:',
    replyMessage,
    '',
    en ? `View ticket: ${checkUrl}` : `Lihat tiket: ${checkUrl}`,
  ].join('\n');
  const log = await sendSafe(
    pool,
    'reply_user',
    { to: ticket.email, subject, html: wrapEmailLayout(appName, title, bodyHtml, appUrl), text },
    ticket.status,
  );
  return {
    logs: [log],
    summary: { userEmail: summarize([log], 'reply_user') as TicketNotificationSummary['userEmail'] },
  };
}
