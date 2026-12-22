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

const oneLine = (value: string, max = 120) =>
  String(value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) =>
      setTimeout(() => reject(new Error('Kirim email melebihi batas waktu.')), ms),
    ),
  ]);
}

async function sendSafe(
  pool: any,
  kind: TicketNotificationKind,
  payload: { to: string; subject: string; html: string; text: string },
  status?: ContactTicketStatus,
): Promise<TicketNotificationLog> {
  const at = new Date().toISOString();
  try {
    const result = await withTimeout(
      sendEmail(pool, { ...payload, skipErrorMonitor: true }),
      10_000,
    );
    return {
      kind,
      channel: 'email',
      success: Boolean(result.success),
      ...(result.notConfigured ? { notConfigured: true } : {}),
      ...(status ? { status } : {}),
      at,
    };
  } catch (err) {
    console.error(`[ContactTicket] Notifikasi ${kind} gagal:`, err);
    return { kind, channel: 'email', success: false, ...(status ? { status } : {}), at };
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
    const contactEmail = oneLine(String(data?.contactEmail || ''), 120).toLowerCase();
    if (EMAIL_RE.test(contactEmail)) out.add(contactEmail);
  } catch { /* abaikan, lanjut sumber lain */ }
  try {
    const cfg = await getErrorMonitorConfig(pool);
    for (const email of parseDeveloperEmails(cfg.developerEmail || '')) out.add(email);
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
  const statusLabel = STATUS_LABEL[ticket.status][en ? 'en' : 'id'];
  const subjectText = en ? (ticket.subjectEn || ticket.subject) : ticket.subject;
  const checkUrl = `${appUrl}/contact`;
  const subject = mode === 'created'
    ? (en
      ? `[${ticket.ticketNumber}] We received your message - ${appName}`
      : `[${ticket.ticketNumber}] Pesan kamu kami terima - ${appName}`)
    : (en
      ? `[${ticket.ticketNumber}] Ticket status: ${statusLabel} - ${appName}`
      : `[${ticket.ticketNumber}] Status tiket: ${statusLabel} - ${appName}`);
  const title = mode === 'created'
    ? (en ? 'Your message has been received' : 'Pesan kamu sudah kami terima')
    : (en ? 'Your ticket status has changed' : 'Status tiket kamu berubah');
  const intro = mode === 'created'
    ? (en
      ? `Hi ${ticket.name}, thank you for contacting ${appName}. Our team will review your message and reply by email.`
      : `Halo ${ticket.name}, terima kasih sudah menghubungi ${appName}. Tim kami akan meninjau pesanmu dan membalas melalui email.`)
    : (en
      ? `Hi ${ticket.name}, the status of your support ticket is now ${statusLabel}.`
      : `Halo ${ticket.name}, status tiket bantuan kamu sekarang ${statusLabel}.`);
  const rows: [string, string][] = en
    ? [
      ['Ticket number', ticket.ticketNumber],
      ['Subject', subjectText],
      ['Status', statusLabel],
    ]
    : [
      ['Nomor tiket', ticket.ticketNumber],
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
  const subject = `[${ticket.ticketNumber}] Tiket kontak baru: ${oneLine(ticket.subject, 80)} - ${appName}`;
  const title = 'Tiket Kontak Baru';
  const rows: [string, string][] = [
    ['Nomor tiket', ticket.ticketNumber],
    ['Nama', ticket.name],
    ['Email pengirim', ticket.email],
    ['Subjek', ticket.subject],
    ['Status', STATUS_LABEL[ticket.status].id],
    ['Waktu', new Date(ticket.createdAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB'],
  ];
  const tableHtml = rows
    .map(([k, v]) => `<tr><td style="padding:8px 12px;border:1px solid #292524;color:#a8a29e;">${escapeHtml(k)}</td><td style="padding:8px 12px;border:1px solid #292524;color:#ffffff;font-weight:700;">${escapeHtml(v)}</td></tr>`)
    .join('');
  const bodyHtml = `
    <p>Ada tiket kontak baru masuk. Balas pengirim lewat email, lalu ubah statusnya di dashboard admin.</p>
    <table style="border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;">${tableHtml}</table>
    <p style="color:#a8a29e;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">Isi pesan</p>
    <div style="white-space:pre-wrap;background-color:#0c0a09;border:1px solid #292524;border-radius:12px;padding:16px;color:#e7e5e4;">${escapeHtml(ticket.message)}</div>
    <p style="margin-top:20px;"><a href="${escapeHtml(appUrl)}/admin/contact-tickets" style="display:inline-block;padding:12px 24px;background-color:#2563eb;color:#ffffff;font-weight:800;text-decoration:none;border-radius:10px;">Buka Tiket Kontak Admin</a></p>
  `;
  const text = [
    'Ada tiket kontak baru masuk.',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Isi pesan:',
    ticket.message,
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
  const appName = cfg?.appName || 'Portal Uang';
  const appUrl = (cfg?.appUrl || process.env.APP_URL || 'https://portaluang.id').replace(/\/+$/, '');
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
  const appName = cfg?.appName || 'Portal Uang';
  const appUrl = (cfg?.appUrl || process.env.APP_URL || 'https://portaluang.id').replace(/\/+$/, '');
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
  const appName = cfg?.appName || 'Portal Uang';
  const appUrl = (cfg?.appUrl || process.env.APP_URL || 'https://portaluang.id').replace(/\/+$/, '');
  const en = ticket.lang === 'en';
  const statusLabel = STATUS_LABEL[ticket.status][en ? 'en' : 'id'];
  const subjectText = en ? (ticket.subjectEn || ticket.subject) : ticket.subject;
  const checkUrl = `${appUrl}/contact`;
  const subject = en
    ? `[${ticket.ticketNumber}] Reply from our team - ${appName}`
    : `[${ticket.ticketNumber}] Balasan dari tim kami - ${appName}`;
  const title = en ? 'Our team replied to your ticket' : 'Tim kami membalas tiket kamu';
  const intro = en
    ? `Hi ${ticket.name}, our team replied to your support ticket ${ticket.ticketNumber} (${subjectText}). Current status: ${statusLabel}.`
    : `Halo ${ticket.name}, tim kami membalas tiket bantuan kamu ${ticket.ticketNumber} (${subjectText}). Status saat ini: ${statusLabel}.`;
  const bodyHtml = `
    <p>${escapeHtml(intro)}</p>
    <p style="color:#a8a29e;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">${en ? 'Reply from our team' : 'Balasan tim kami'}</p>
    <div style="white-space:pre-wrap;background-color:#0c0a09;border:1px solid #292524;border-radius:12px;padding:16px;color:#e7e5e4;">${escapeHtml(reply.message)}</div>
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
    reply.message,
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
