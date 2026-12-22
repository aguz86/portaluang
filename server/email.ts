import * as nodemailer from 'nodemailer';

export type EmailProviderMode = 'auto' | 'freeresend' | 'smtp';
export type AutoEmailTemplateKey =
  | 'otp'
  | 'signup'
  | 'checkout_invoice'
  | 'renewal'
  | 'expiry_reminder'
  | 'invoice'
  | 'payment_status'
  | 'change_pin'
  | 'verify_email';

export interface EmailTemplateItem {
  enabled: boolean;
  subject: string;
  title: string;
  body: string;
  subjectEn?: string;
  titleEn?: string;
  bodyEn?: string;
}

export type EmailLanguage = 'id' | 'en';
export const normalizeEmailLanguage = (value: any): EmailLanguage =>
  String(value || '').toLowerCase().startsWith('en') ? 'en' : 'id';
export const localizedEmailTemplate = (tpl: EmailTemplateItem, lang: EmailLanguage) => ({
  subject: lang === 'en' && tpl.subjectEn?.trim() ? tpl.subjectEn : tpl.subject,
  title: lang === 'en' && tpl.titleEn?.trim() ? tpl.titleEn : tpl.title,
  body: lang === 'en' && tpl.bodyEn?.trim() ? tpl.bodyEn : tpl.body,
});
export async function resolveEmailLanguage(pool: any, email: string, data: any = {}): Promise<EmailLanguage> {
  const explicit = data?.language ?? data?.lang ?? data?.locale;
  if (explicit) return normalizeEmailLanguage(explicit);
  if (!pool || !email) return 'id';
  try {
    const res = await pool.query('SELECT data FROM app_state WHERE id = $1', [String(email).trim().toLowerCase()]);
    let saved = res.rows[0]?.data;
    if (typeof saved === 'string') saved = JSON.parse(saved);
    return normalizeEmailLanguage(saved?.language || saved?.notificationSettings?.telegramLanguage);
  } catch { return 'id'; }
}

export type EmailTemplatesMap = Record<AutoEmailTemplateKey, EmailTemplateItem>;

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplatesMap = {
  otp: {
    enabled: true,
    subject: '[{{otp}}] Kode Verifikasi OTP - {{appName}}',
    title: 'Kode verifikasi OTP kamu',
    body: 'Halo {{name}},\n\nGunakan kode OTP 6 digit berikut untuk menyelesaikan verifikasi akunmu:\n\nKODE OTP: {{otp}}\n\nKode ini berlaku selama 10 menit. Jangan bagikan kode ini kepada siapa pun.',
    subjectEn: '[{{otp}}] OTP Verification Code - {{appName}}',
    titleEn: 'Your OTP verification code',
    bodyEn: 'Hello {{name}},\n\nUse this 6-digit OTP code to finish verifying your account:\n\nOTP CODE: {{otp}}\n\nThis code is valid for 10 minutes. Do not share it with anyone.'
  },
  signup: {
    enabled: true,
    subject: 'Selamat Datang di {{appName}}!',
    title: 'Akunmu sudah terdaftar',
    body: 'Halo {{name}},\n\nTerima kasih telah bergabung dengan {{appName}}! Akunmu dengan paket {{planName}} sudah aktif dan siap digunakan untuk mengelola arus uang, anggaran, dan target keuanganmu.\n\nSelamat mengatur keuangan dengan lebih tenang!',
    subjectEn: 'Welcome to {{appName}}!',
    titleEn: 'Your account is registered',
    bodyEn: 'Hello {{name}},\n\nThank you for joining {{appName}}! Your {{planName}} plan is active and ready to help you manage cash flow, budgets, and money goals.\n\nEnjoy calmer money management!'
  },
  checkout_invoice: {
    enabled: true,
    subject: 'Tagihan Pembayaran {{invoiceId}} ({{planName}}) - {{appName}}',
    title: 'Menunggu Pembayaran Invoice',
    body: 'Halo {{name}},\n\nTagihan pembayaranmu sudah dibuat.\n\nNomor tagihan: {{invoiceId}}\nPaket: {{planName}}\nMetode Pembayaran: {{paymentMethodName}}\nTotal Tagihan: Rp {{amount}}\nStatus: MENUNGGU PEMBAYARAN (Berlaku 24 Jam)\n\n{{paymentInstruction}}\n\nPembayaran akan diverifikasi otomatis oleh sistem, tanpa perlu konfirmasi manual.',
    subjectEn: 'Payment Invoice {{invoiceId}} ({{planName}}) - {{appName}}',
    titleEn: 'Invoice Awaiting Payment',
    bodyEn: 'Hello {{name}},\n\nYour payment invoice has been created.\n\nInvoice number: {{invoiceId}}\nPlan: {{planName}}\nPayment method: {{paymentMethodName}}\nTotal: Rp {{amount}}\nStatus: AWAITING PAYMENT (valid for 24 hours)\n\n{{paymentInstruction}}\n\nPayment is verified automatically; no manual confirmation is needed.'
  },
  renewal: {
    enabled: true,
    subject: 'Perpanjangan Paket {{planName}} Berhasil - {{appName}}',
    title: 'Langganan Berhasil Diperpanjang',
    body: 'Halo {{name}},\n\nPembayaran perpanjangan paket langgananmu sudah kami terima.\n\nPaket: {{planName}}\nNominal: Rp {{amount}}\nBerlaku Hingga: {{expiresAt}}\nID Tagihan: {{invoiceId}}\n\nTerima kasih sudah mempercayakan pengelolaan keuanganmu kepada {{appName}}.',
    subjectEn: '{{planName}} Plan Renewal Successful - {{appName}}',
    titleEn: 'Subscription Renewed Successfully',
    bodyEn: 'Hello {{name}},\n\nWe have received your subscription renewal payment.\n\nPlan: {{planName}}\nAmount: Rp {{amount}}\nValid until: {{expiresAt}}\nInvoice ID: {{invoiceId}}\n\nThank you for trusting {{appName}} with your money management.'
  },
  expiry_reminder: {
    enabled: true,
    subject: 'Pengingat: Paket {{appName}} kamu berakhir dalam {{daysLeft}} hari',
    title: 'Masa Aktif Paket Akan Berakhir',
    body: 'Halo {{name}},\n\nPaket langganan {{planName}} kamu di {{appName}} akan berakhir dalam {{daysLeft}} hari ({{expiresAt}}).\n\nSegera perpanjang paketmu agar akses penasihat AI, sinkronisasi data, dan bot Telegram tetap berjalan tanpa jeda.',
    subjectEn: 'Reminder: Your {{appName}} plan ends in {{daysLeft}} days',
    titleEn: 'Your Plan Is About to Expire',
    bodyEn: 'Hello {{name}},\n\nYour {{planName}} plan on {{appName}} will end in {{daysLeft}} days ({{expiresAt}}).\n\nRenew soon so the AI advisor, data sync, and Telegram bot keep working without a break.'
  },
  invoice: {
    enabled: true,
    subject: 'Tagihan pembayaran lunas ({{invoiceId}}) - {{appName}}',
    title: 'Pembayaran Berhasil (LUNAS)',
    body: 'Halo {{name}},\n\nTerima kasih telah berlangganan / memperpanjang paket {{appName}}. Pembayaranmu untuk {{planName}} ({{invoiceId}}) sebesar Rp {{amount}} telah kami terima.\n\nTerlampir file PDF tagihan resmi sebagai bukti pembayaranmu.',
    subjectEn: 'Paid payment invoice ({{invoiceId}}) - {{appName}}',
    titleEn: 'Payment Successful (PAID)',
    bodyEn: 'Hello {{name}},\n\nThank you for subscribing to or renewing {{appName}}. We have received your {{planName}} payment ({{invoiceId}}) of Rp {{amount}}.\n\nYour official invoice PDF is attached as proof of payment.'
  },
  payment_status: {
    enabled: true,
    subject: 'Status Pembayaran {{statusLabel}} ({{invoiceId}}) - {{appName}}',
    title: 'Pembaruan Status Pembayaran Invoice',
    body: 'Halo {{name}},\n\nStatus tagihan {{invoiceId}} untuk paket {{planName}} (Rp {{amount}}) sudah berubah menjadi: {{statusLabel}}.\n\nMetode Pembayaran: {{paymentMethodName}}\nKeterangan: {{statusDetail}}\n\nKamu dapat membuat tagihan baru kapan saja melalui halaman pembayaran.',
    subjectEn: 'Payment Status {{statusLabel}} ({{invoiceId}}) - {{appName}}',
    titleEn: 'Invoice Payment Status Update',
    bodyEn: 'Hello {{name}},\n\nInvoice {{invoiceId}} for the {{planName}} plan (Rp {{amount}}) is now: {{statusLabel}}.\n\nPayment method: {{paymentMethodName}}\nDetails: {{statusDetail}}\n\nYou can create a new invoice any time from the payment page.'
  },
  change_pin: {
    enabled: true,
    subject: 'Pemberitahuan Keamanan: Kata Sandi / PIN Diperbarui - {{appName}}',
    title: 'Keamanan Akun Diperbarui',
    body: 'Halo {{name}},\n\nKata sandi atau PIN keamanan akun {{appName}} kamu baru saja diperbarui.\n\nJika kamu tidak merasa melakukan perubahan ini, segera hubungi tim bantuan kami.',
    subjectEn: 'Security Notice: Password / PIN Updated - {{appName}}',
    titleEn: 'Account Security Updated',
    bodyEn: 'Hello {{name}},\n\nYour {{appName}} account password or security PIN has just been updated.\n\nIf you did not make this change, contact our support team immediately.'
  },
  verify_email: {
    enabled: true,
    subject: 'Verifikasi email {{appName}} kamu',
    title: 'Verifikasi email kamu',
    body: 'Halo {{name}},\n\nKlik tombol di bawah untuk membuktikan email ini milikmu. Tautan berlaku 24 jam dan hanya bisa dipakai sekali.\n\n{{verifyUrl}}\n\nBila kamu tidak merasa mendaftar, abaikan email ini.',
    subjectEn: 'Verify your {{appName}} email',
    titleEn: 'Verify your email',
    bodyEn: 'Hello {{name}},\n\nUse the button below to prove this email is yours. The link is valid for 24 hours and can be used only once.\n\n{{verifyUrl}}\n\nIf you did not sign up, ignore this email.'
  }
};

export interface ResolvedEmailConfig {
  provider: EmailProviderMode;
  apiBaseUrl: string;
  apiKey: string;
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpAllowSelfSigned: boolean;
  smtpNoAuth: boolean;
  smtpUser: string;
  smtpPass: string;
  appName: string;
  appVersion: string;
  appUrl: string;
  emailOtpEnabled: boolean;
  emailWelcomeEnabled: boolean;
  emailRenewalReminderEnabled: boolean;
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface SendEmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: EmailAttachment[];
  skipErrorMonitor?: boolean;
}

export interface SendEmailResult {
  success: boolean;
  provider?: 'freeresend' | 'smtp';
  notConfigured?: boolean;
  error?: string;
  messageId?: string;
}

type EmailTelemetryHooks = {
  onError?: (pool: any, info: { action: string; message: string; details?: string }) => void;
  onSuccess?: (pool: any) => void;
};

let emailTelemetry: EmailTelemetryHooks = {};

export function registerEmailTelemetry(hooks: EmailTelemetryHooks): void {
  emailTelemetry = hooks;
}

export async function verifyEmailTransport(pool: any): Promise<{ ok: boolean; provider?: string; error?: string }> {
  const cfg = await getEmailConfig(pool);
  const hasFreeResend = Boolean(cfg.apiBaseUrl && cfg.apiKey);
  const hasSmtp = Boolean(cfg.smtpHost && (cfg.smtpNoAuth || (cfg.smtpUser && cfg.smtpPass)));

  if (cfg.provider === 'smtp' || (!hasFreeResend && hasSmtp)) {
    if (!hasSmtp) {
      return { ok: false, provider: 'smtp', error: 'Konfigurasi SMTP VPS belum lengkap.' };
    }
    try {
      const transportOptions: any = {
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
      };
      if (!cfg.smtpNoAuth && cfg.smtpUser) {
        transportOptions.auth = { user: cfg.smtpUser, pass: cfg.smtpPass };
      }
      if (cfg.smtpAllowSelfSigned) {
        transportOptions.tls = { rejectUnauthorized: false };
      }
      const transporter = nodemailer.createTransport(transportOptions);
      await transporter.verify();
      return { ok: true, provider: 'smtp' };
    } catch (err: any) {
      return { ok: false, provider: 'smtp', error: err?.message || 'Koneksi SMTP VPS gagal.' };
    }
  }

  if (hasFreeResend) {
    try {
      const parsed = new URL(cfg.apiBaseUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, provider: 'freeresend', error: 'Base URL FreeResend tidak valid.' };
      }
      const probeBase = normalizeBaseUrl(cfg.apiBaseUrl).replace(/\/emails$/i, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        await fetch(probeBase, { method: 'HEAD', signal: controller.signal });
        clearTimeout(timer);
        return { ok: true, provider: 'freeresend' };
      } catch (netErr: any) {
        clearTimeout(timer);
        const code = netErr?.cause?.code || netErr?.code || '';
        const msg = netErr?.message || 'Tidak dapat dihubungi';
        return {
          ok: false,
          provider: 'freeresend',
          error: `FreeResend (${probeBase}) tidak dapat dijangkau${code ? ` [${code}]` : ''}: ${msg}`,
        };
      }
    } catch {
      return { ok: false, provider: 'freeresend', error: 'Base URL FreeResend tidak valid.' };
    }
  }

  return { ok: false, error: 'Layanan email belum dikonfigurasi.' };
}

function normalizeBaseUrl(url: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTemplateText(template: string, vars: Record<string, string>, htmlEscapeValues = false): string {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const raw = vars[key] ?? '';
    return htmlEscapeValues ? escapeHtml(raw) : raw;
  });
}

export function textToHtmlParagraphs(text: string): string {
  return String(text || '')
    .split(/\n{2,}/)
    .map((block) => {
      const safeBlock = escapeHtml(block).replace(/\n/g, '<br/>');
      return `<p style="margin: 0 0 14px;">${safeBlock}</p>`;
    })
    .join('');
}

export async function getEmailTemplates(pool?: any): Promise<EmailTemplatesMap> {
  const merged: EmailTemplatesMap = JSON.parse(JSON.stringify(DEFAULT_EMAIL_TEMPLATES));
  if (!pool) return merged;

  try {
    const res = await pool.query('SELECT data FROM app_state WHERE id = $1', ['email_templates']);
    if (res.rows.length > 0 && res.rows[0].data) {
      const saved = typeof res.rows[0].data === 'string'
        ? JSON.parse(res.rows[0].data)
        : res.rows[0].data;
      (Object.keys(merged) as AutoEmailTemplateKey[]).forEach((key) => {
        if (saved[key] && typeof saved[key] === 'object') {
          merged[key] = {
            enabled: saved[key].enabled !== undefined ? Boolean(saved[key].enabled) : merged[key].enabled,
            subject: typeof saved[key].subject === 'string' && saved[key].subject.trim() ? saved[key].subject : merged[key].subject,
            title: typeof saved[key].title === 'string' && saved[key].title.trim() ? saved[key].title : merged[key].title,
            body: typeof saved[key].body === 'string' && saved[key].body.trim() ? saved[key].body : merged[key].body,
            subjectEn: typeof saved[key].subjectEn === 'string' && saved[key].subjectEn.trim() ? saved[key].subjectEn : merged[key].subjectEn,
            titleEn: typeof saved[key].titleEn === 'string' && saved[key].titleEn.trim() ? saved[key].titleEn : merged[key].titleEn,
            bodyEn: typeof saved[key].bodyEn === 'string' && saved[key].bodyEn.trim() ? saved[key].bodyEn : merged[key].bodyEn,
          };
        }
      });
    }
  } catch (err) {
    console.warn('[Email Templates] Failed loading custom templates:', err);
  }
  return merged;
}

export async function getEmailConfig(pool?: any): Promise<ResolvedEmailConfig> {
  let dbSettings: any = {};

  if (pool) {
    try {
      const res = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
      if (res.rows.length > 0 && res.rows[0].data) {
        dbSettings = typeof res.rows[0].data === 'string'
          ? JSON.parse(res.rows[0].data)
          : res.rows[0].data;
      }
    } catch (err) {
      console.warn('[Email Config] Failed to load global_settings from DB:', err);
    }
  }

  const appName = dbSettings.appName || 'Portal Uang';
  const appVersion = dbSettings.appVersion || '1.0.0';
  const appUrl = (process.env.APP_URL || 'https://portaluang.id').replace(/\/+$/, '');

  // All integration credentials & server endpoints MUST come from Environment Variables
  const apiBaseUrl = normalizeBaseUrl(process.env.RESEND_BASE_URL || '');
  const apiKey = (process.env.RESEND_API_KEY || '').trim();

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = parseInt(String(process.env.SMTP_PORT || '587'), 10) || 587;
  const smtpSecure = process.env.SMTP_SECURE === 'true' || smtpPort === 465;
  const smtpAllowSelfSigned = process.env.SMTP_ALLOW_SELF_SIGNED === 'true';
  const smtpNoAuth = process.env.SMTP_NO_AUTH === 'true';
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();

  const defaultFromAddress = smtpUser && smtpUser.includes('@')
    ? smtpUser
    : (dbSettings.supportEmail || 'noreply@portaluang.id');
  const from = (
    process.env.EMAIL_FROM ||
    dbSettings.emailFrom ||
    `${appName} <${defaultFromAddress}>`
  ).trim();

  const provider: EmailProviderMode =
    dbSettings.emailProvider === 'freeresend' || dbSettings.emailProvider === 'smtp'
      ? dbSettings.emailProvider
      : 'auto';

  return {
    provider,
    apiBaseUrl,
    apiKey,
    from,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpAllowSelfSigned,
    smtpNoAuth,
    smtpUser,
    smtpPass,
    appName,
    appVersion,
    appUrl,
    emailOtpEnabled: dbSettings.emailOtpEnabled !== false,
    emailWelcomeEnabled: dbSettings.emailWelcomeEnabled !== false,
    emailRenewalReminderEnabled: dbSettings.emailRenewalReminderEnabled !== false,
  };
}

export function extractSenderEmailAddress(cfg: ResolvedEmailConfig): string {
  const envMerchant = (process.env.DUITKU_NOTIFY_EMAIL || '').trim();
  if (envMerchant && envMerchant.includes('@')) return envMerchant;

  const angleMatch = cfg.from.match(/<([^>]+@[^>]+)>/);
  if (angleMatch?.[1]) return angleMatch[1].trim();
  if (cfg.from.includes('@') && !cfg.from.includes(' ')) return cfg.from.trim();
  if (cfg.smtpUser && cfg.smtpUser.includes('@')) return cfg.smtpUser.trim();
  return 'billing@portaluang.id';
}

export function isEmailConfigured(cfg: ResolvedEmailConfig): boolean {
  const hasFreeResend = Boolean(cfg.apiBaseUrl && cfg.apiKey);
  const hasSmtp = Boolean(cfg.smtpHost && (cfg.smtpNoAuth || (cfg.smtpUser && cfg.smtpPass)));
  if (cfg.provider === 'freeresend') return hasFreeResend;
  if (cfg.provider === 'smtp') return hasSmtp;
  return hasFreeResend || hasSmtp;
}

async function sendViaFreeResendApi(cfg: ResolvedEmailConfig, payload: SendEmailPayload): Promise<SendEmailResult> {
  if (!cfg.apiBaseUrl) {
    return { success: false, provider: 'freeresend', error: 'Base URL FreeResend VPS belum dikonfigurasi.' };
  }
  const base = cfg.apiBaseUrl.replace(/\/emails$/i, '');
  const endpoint = `${base}/emails`;

  const body: any = {
    from: cfg.from,
    to: [payload.to],
    subject: payload.subject,
    html: payload.html,
  };
  if (payload.text) body.text = payload.text;
  if (payload.attachments && payload.attachments.length > 0) {
    body.attachments = payload.attachments.map((att) => ({
      filename: att.filename,
      content: att.content.toString('base64'),
    }));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (netErr: any) {
    clearTimeout(timer);
    const code = netErr?.cause?.code || netErr?.code || '';
    const detail = netErr?.cause?.message || netErr?.message || 'Koneksi gagal';
    return {
      success: false,
      provider: 'freeresend',
      error: `FreeResend tidak dapat dihubungi (${endpoint})${code ? ` [${code}]` : ''}: ${detail}`,
    };
  }
  clearTimeout(timer);

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.message || data?.error || `HTTP ${res.status} ${res.statusText}`;
    return { success: false, provider: 'freeresend', error: `FreeResend API Error: ${errMsg}` };
  }

  return {
    success: true,
    provider: 'freeresend',
    messageId: data?.id || data?.data?.id || 'sent',
  };
}

async function sendViaSmtp(cfg: ResolvedEmailConfig, payload: SendEmailPayload): Promise<SendEmailResult> {
  if (!cfg.smtpHost) {
    return { success: false, provider: 'smtp', error: 'SMTP Host VPS belum dikonfigurasi.' };
  }

  const transportOptions: any = {
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
  };
  if (!cfg.smtpNoAuth && cfg.smtpUser) {
    transportOptions.auth = {
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    };
  }
  if (cfg.smtpAllowSelfSigned) {
    transportOptions.tls = { rejectUnauthorized: false };
  }

  const transporter = nodemailer.createTransport(transportOptions);

  const info = await transporter.sendMail({
    from: cfg.from,
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    attachments: payload.attachments?.map((att) => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType || 'application/octet-stream',
    })),
  });

  return {
    success: true,
    provider: 'smtp',
    messageId: info.messageId,
  };
}

export async function sendEmail(pool: any, payload: SendEmailPayload): Promise<SendEmailResult> {
  const cfg = await getEmailConfig(pool);

  const hasFreeResend = Boolean(cfg.apiBaseUrl && cfg.apiKey);
  const hasSmtp = Boolean(cfg.smtpHost && (cfg.smtpNoAuth || (cfg.smtpUser && cfg.smtpPass)));

  let useFreeResend = false;
  let useSmtp = false;

  if (cfg.provider === 'freeresend') {
    useFreeResend = hasFreeResend;
  } else if (cfg.provider === 'smtp') {
    useSmtp = hasSmtp;
  } else {
    if (hasFreeResend) useFreeResend = true;
    else if (hasSmtp) useSmtp = true;
  }

  if (!useFreeResend && !useSmtp) {
    console.warn(`[Email] Provider not configured. Skipping email "${payload.subject}" to ${payload.to}`);
    return {
      success: false,
      notConfigured: true,
      error: 'Layanan email (FreeResend / SMTP) belum dikonfigurasi di Admin Settings atau ENV.',
    };
  }

  try {
    if (useFreeResend) {
      const result = await sendViaFreeResendApi(cfg, payload);
      if (result.success) {
        console.log(`[Email FreeResend] Sent "${payload.subject}" to ${payload.to}`);
        if (!payload.skipErrorMonitor) emailTelemetry.onSuccess?.(pool);
        return result;
      }
      if (cfg.provider === 'auto' && hasSmtp) {
        console.warn('[Email] FreeResend failed, trying SMTP fallback:', result.error);
        const fallbackRes = await sendViaSmtp(cfg, payload);
        if (fallbackRes.success && !payload.skipErrorMonitor) emailTelemetry.onSuccess?.(pool);
        return fallbackRes;
      }
      if (!payload.skipErrorMonitor) {
        emailTelemetry.onError?.(pool, {
          action: 'sendViaFreeResendApi',
          message: result.error || 'FreeResend API gagal mengirim email',
          details: `Target: ${payload.to} | Subjek: ${payload.subject}`,
        });
      }
      return result;
    }

    const smtpResult = await sendViaSmtp(cfg, payload);
    console.log(`[Email SMTP] Sent "${payload.subject}" to ${payload.to}`);
    if (!payload.skipErrorMonitor) emailTelemetry.onSuccess?.(pool);
    return smtpResult;
  } catch (err: any) {
    console.error(`[Email Error] Failed sending "${payload.subject}" to ${payload.to}:`, err);
    if (!payload.skipErrorMonitor) {
      emailTelemetry.onError?.(pool, {
        action: useFreeResend ? 'sendViaFreeResendApi' : 'sendViaSmtp',
        message: err?.message || 'Gagal mengirim email via gateway',
        details: `Target: ${payload.to} | Subjek: ${payload.subject}`,
      });
    }
    return {
      success: false,
      provider: useFreeResend ? 'freeresend' : 'smtp',
      error: err?.message || 'Gagal mengirim email',
    };
  }
}

export function wrapEmailLayout(appName: string, title: string, contentHtml: string, appUrl: string, lang: EmailLanguage = 'id'): string {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0c0a09; color: #e7e5e4; padding: 32px 16px;">
      <div style="max-width: 560px; margin: 0 auto; background-color: #1c1917; border: 1px solid #292524; border-radius: 16px; overflow: hidden;">
        <div style="padding: 24px 28px; border-bottom: 1px solid #292524; background: linear-gradient(135deg, #1c1917 0%, #292524 100%);">
          <div style="font-size: 12px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #f59e0b;">${escapeHtml(appName)}</div>
          <h1 style="margin: 6px 0 0; font-size: 20px; color: #ffffff; font-weight: 800;">${escapeHtml(title)}</h1>
        </div>
        <div style="padding: 28px; font-size: 14px; line-height: 1.65; color: #d6d3d1;">
          ${contentHtml}
        </div>
        <div style="padding: 18px 28px; border-top: 1px solid #292524; background-color: #141210; font-size: 12px; color: #78716c; text-align: center;">
          ${lang === 'en' ? 'Automatic email from' : 'Email otomatis dari'} <a href="${escapeHtml(appUrl)}" style="color: #f59e0b; text-decoration: none; font-weight: 600;">${escapeHtml(appName)}</a>.
        </div>
      </div>
    </div>
  `;
}

export const sendNotificationEmail = async (
  type: 'otp' | 'signup' | 'reset_pin' | 'change_pin' | 'renewal' | 'expiry_reminder' | 'test' | 'verify_email',
  email: string,
  data: any = {},
  pool?: any
): Promise<SendEmailResult> => {
  const cfg = await getEmailConfig(pool);
  const templates = await getEmailTemplates(pool);
  const lang = await resolveEmailLanguage(pool, email, data);
  const locale = lang === 'en' ? 'en-GB' : 'id-ID';

  const vars: Record<string, string> = {
    name: String(data.name || email),
    email: String(email),
    otp: String(data.otp || ''),
    planName: String(data.planName || 'Pro'),
    amount: Number(data.amount || 0).toLocaleString(locale),
    expiresAt: data.expiresAt
      ? new Date(data.expiresAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
      : '-',
    daysLeft: String(data.daysLeft ?? 3),
    invoiceId: String(data.invoiceId || '-'),
    resetCode: String(data.resetCode || ''),
    verifyUrl: String(data.verifyUrl || ''),
    appName: cfg.appName,
    appVersion: cfg.appVersion,
    appUrl: cfg.appUrl,
  };

  if (type === 'test') {
    const subject = lang === 'en' ? `[Test Email] ${cfg.appName} FreeResend / SMTP Integration Works!` : `[Test Email] Integrasi FreeResend / SMTP ${cfg.appName} Berhasil!`;
    const title = lang === 'en' ? 'Email Delivery Test Successful' : 'Uji Coba Pengiriman Email Berhasil';
    const bodyHtml = `
      <p>${lang === 'en' ? `Congratulations! The integrated email service in <strong>${escapeHtml(cfg.appName)}</strong> is working.` : `Selamat! Layanan email terintegrasi di <strong>${escapeHtml(cfg.appName)}</strong> berfungsi dengan baik.`}</p>
      <p>${lang === 'en' ? `OTP, registration, version update (v${escapeHtml(cfg.appVersion)}), renewal, and invoice PDF emails are ready to send automatically.` : `Email OTP, Pendaftaran, Update Versi (v${escapeHtml(cfg.appVersion)}), Perpanjangan, dan Invoice PDF kini siap dikirim otomatis dari 1 app slot.`}</p>
    `;
    return sendEmail(pool, {
      to: email,
      subject,
      text: lang === 'en' ? `Congratulations! ${cfg.appName} email configuration sent successfully.` : `Selamat! Konfigurasi email di ${cfg.appName} berhasil mengirim email.`,
      html: wrapEmailLayout(cfg.appName, title, bodyHtml, cfg.appUrl, lang),
    });
  }

  if (type === 'reset_pin') {
    const subject = lang === 'en' ? `Reset PIN / Account Security - ${cfg.appName}` : `Reset PIN / Keamanan Akun - ${cfg.appName}`;
    const title = lang === 'en' ? 'PIN Reset Request' : 'Permintaan Reset PIN';
    const bodyHtml = `
      <p>${lang === 'en' ? 'We received your PIN reset request. Use this code:' : 'Permintaan reset PIN telah kami terima. Gunakan kode berikut:'}</p>
      <div style="margin: 20px 0; padding: 16px; background-color: #0c0a09; border: 1px solid #f59e0b; border-radius: 12px; text-align: center; font-size: 24px; font-weight: 800; color: #fbbf24;">
        ${escapeHtml(vars.resetCode)}
      </div>
    `;
    return sendEmail(pool, {
      to: email,
      subject,
      text: lang === 'en' ? `Your PIN reset code: ${vars.resetCode}` : `Kode reset PIN kamu: ${vars.resetCode}`,
      html: wrapEmailLayout(cfg.appName, title, bodyHtml, cfg.appUrl, lang),
    });
  }

  const tpl = templates[type];
  if (tpl && !tpl.enabled) {
    return { success: true, messageId: 'skipped_disabled_by_admin' };
  }

  const localized = localizedEmailTemplate(tpl, lang);
  const subject = renderTemplateText(localized.subject, vars, false);
  const title = renderTemplateText(localized.title, vars, false);
  const plainBody = renderTemplateText(localized.body, vars, false);

  let extraHtml = '';
  if (type === 'otp') {
    extraHtml = `
      <div style="margin: 20px 0; padding: 18px; background-color: #0c0a09; border: 2px dashed #f59e0b; border-radius: 12px; text-align: center;">
        <div style="font-size: 32px; font-weight: 900; letter-spacing: 0.3em; color: #fbbf24; font-family: monospace;">${escapeHtml(vars.otp)}</div>
        <div style="font-size: 12px; color: #a8a29e; margin-top: 6px;">${lang === 'en' ? 'Valid for 10 minutes' : 'Berlaku 10 menit'}</div>
      </div>
    `;
  } else if (type === 'signup') {
    extraHtml = `
      <div style="margin-top: 22px;">
        <a href="${escapeHtml(cfg.appUrl)}/login" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Go to Dashboard' : 'Masuk ke Dashboard'}</a>
      </div>
    `;
  } else if (type === 'renewal') {
    extraHtml = `
      <div style="margin-top: 22px;">
        <a href="${escapeHtml(cfg.appUrl)}/app/dashboard" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Open the App' : 'Buka Aplikasi'}</a>
      </div>
    `;
  } else if (type === 'verify_email' && vars.verifyUrl) {
    extraHtml = `
      <div style="margin-top: 22px;">
        <a href="${escapeHtml(vars.verifyUrl)}" style="display: inline-block; padding: 12px 24px; background-color: #2563eb; color: #ffffff; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Verify Email' : 'Verifikasi Email'}</a>
      </div>
    `;
  } else if (type === 'expiry_reminder') {
    extraHtml = `
      <div style="margin-top: 22px;">
        <a href="${escapeHtml(cfg.appUrl)}/checkout?mode=renew" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Renew Your Plan Now' : 'Perpanjang Paket Sekarang'}</a>
      </div>
    `;
  }

  const bodyHtml = `${textToHtmlParagraphs(plainBody)}${extraHtml}`;

  return sendEmail(pool, {
    to: email,
    subject,
    text: plainBody,
    html: wrapEmailLayout(cfg.appName, title, bodyHtml, cfg.appUrl, lang),
  });
};

export interface BroadcastRecipient {
  email: string;
  name?: string;
  planName?: string;
  expiresAt?: string;
  language?: string;
}

export async function sendCustomBroadcastEmail(
  pool: any,
  recipient: BroadcastRecipient,
  template: { subject: string; title: string; body: string; subjectEn?: string; titleEn?: string; bodyEn?: string; ctaText?: string; ctaTextEn?: string; ctaUrl?: string }
): Promise<SendEmailResult> {
  const cfg = await getEmailConfig(pool);
  const lang = await resolveEmailLanguage(pool, recipient.email, recipient);
  const locale = lang === 'en' ? 'en-GB' : 'id-ID';

  const vars: Record<string, string> = {
    name: String(recipient.name || recipient.email),
    email: String(recipient.email),
    planName: String(recipient.planName || 'Member'),
    expiresAt: recipient.expiresAt
      ? new Date(recipient.expiresAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
      : '-',
    appName: cfg.appName,
    appVersion: cfg.appVersion,
    appUrl: cfg.appUrl,
  };

  const subject = renderTemplateText(lang === 'en' && template.subjectEn?.trim() ? template.subjectEn : template.subject, vars, false);
  const title = renderTemplateText(lang === 'en' && template.titleEn?.trim() ? template.titleEn : template.title || template.subject, vars, false);
  const plainBody = renderTemplateText(lang === 'en' && template.bodyEn?.trim() ? template.bodyEn : template.body, vars, false);

  let ctaHtml = '';
  if (template.ctaText && template.ctaText.trim()) {
    const rawUrl = (template.ctaUrl || cfg.appUrl).trim();
    const resolvedUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : `${cfg.appUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${escapeHtml(resolvedUrl)}" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${escapeHtml(lang === 'en' && template.ctaTextEn?.trim() ? template.ctaTextEn.trim() : template.ctaText.trim())}</a>
      </div>
    `;
  }

  const bodyHtml = `${textToHtmlParagraphs(plainBody)}${ctaHtml}`;

  return sendEmail(pool, {
    to: recipient.email,
    subject,
    text: plainBody,
    html: wrapEmailLayout(cfg.appName, title, bodyHtml, cfg.appUrl, lang),
  });
}
