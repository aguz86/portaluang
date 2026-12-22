import pdfkit from 'pdfkit';
import { randomBytes } from 'crypto';
import {
  sendEmail,
  getEmailConfig,
  getEmailTemplates,
  renderTemplateText,
  textToHtmlParagraphs,
  wrapEmailLayout,
  localizedEmailTemplate,
  resolveEmailLanguage
} from './email';

const PDFDocument = (pdfkit as any).default || pdfkit;

export type InvoicePdfOptions = {
  /** PIN user: file PDF terenkripsi dan hanya terbuka dengan PIN ini. */
  pin?: string;
  /** Username sosmed admin terbaru dari Pengaturan Situs saat file dibuat. */
  socials?: Array<{ label: string; username: string; url?: string }>;
  contactEmail?: string;
  address?: string;
};


const DIGIT_STARTS = [0x660, 0x6f0, 0x966, 0x9e6, 0xe50];
const foldDigits = (v: string) => v.normalize('NFKC').replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59]/g,
  (c) => String(c.charCodeAt(0) - (DIGIT_STARTS.find((start) => c.charCodeAt(0) >= start && c.charCodeAt(0) <= start + 9) ?? 0x660)));
const foldText = (v: any) => foldDigits(String(v ?? ''))
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');
const boolWord = (v: any) => typeof v === 'string'
  ? foldText(v).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ') : '';
const strictTrue = (v: any) => v === true || v === 1 ||
  ['true', '1', '01', 'ya', 'yes', 'aktif', 'active', 'on', 'enabled'].includes(boolWord(v));
const templateDisabled = (tpl: any) => !!tpl && (tpl.enabled === false || tpl.enabled === 0 ||
  ['false', '0', '00', 'no', 'tidak', 'off', 'nonaktif', 'tidak aktif', 'non aktif', 'disabled', 'mati', 'tutup'].includes(boolWord(tpl.enabled)));
const cleanText = (value: any, fallback = '-', max = 300) => {
  if (typeof value === 'number' && !Number.isFinite(value)) return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') return fallback;
  const t = foldText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? [...t].slice(0, max).join('') : fallback;
};
/** Nominal sah: angka atau string desimal/tergrup ("49.000", "Rp 349.000,00", "49,000"); selain itu 0. */
const parseAmount = (value: any): number => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  if (typeof value !== 'string') return 0;
  let t = foldText(value).trim()
    .replace(/^(rp\.?|idr)\s*/i, '').replace(/\s*(rupiah|,-)$/i, '').trim();
  if (/^\d{1,3}([.,]\d{3})+([.,]00)?$/.test(t)) t = t.replace(/([.,])00$/, '').replace(/[.,]/g, '');
  else if (/^\d+([.,]0+)?$/.test(t)) t = t.replace(/[.,]0+$/, '');
  else return 0;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
/** Hari bonus wajib bilangan bulat utuh; pecahan tidak dibulatkan jadi hari lain. */
const parseDays = (value: any): number => {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && /^\+?\d{1,4}(\s*(hari|days?))?$/i.test(foldText(value).trim())
      ? Number(foldText(value).trim().replace(/\s*(hari|days?)$/i, '')) : NaN;
  return Number.isInteger(n) && n > 0 && n <= 3650 ? n : 0;
};
const dateMs = (value: any): number => {
  let ms = NaN;
  if (typeof value === 'number' && Number.isFinite(value)) ms = value;
  else if (typeof value === 'string') {
    const t = foldText(value).trim();
    if (/^\d{10}(\.\d+)?$/.test(t) || /^\d{13}$/.test(t)) ms = Number(t);
    else {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
      if (m) {
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return NaN;
      }
      ms = Date.parse(t);
    }
  }
  if (!Number.isFinite(ms) || ms <= 0) return NaN;
  if (ms < 1e11) ms *= 1000; // epoch detik, bukan milidetik 1970
  const year = new Date(ms).getUTCFullYear();
  return year >= 2000 && year <= 2100 ? ms : NaN;
};
const fmtDateWib = (value: any, long = false): string => {
  const ms = dateMs(value);
  if (!Number.isFinite(ms)) return '-';
  try {
    return new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', ...(long ? { dateStyle: 'long', timeStyle: 'short' } : {}) } as any) + ' WIB';
  } catch { return '-'; }
};
const isPrivateHost = (host: string) => {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '::1' || /^fe[89ab]/.test(h) || /^f[cd]/.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [+m[1], +m[2]];
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const safeAppUrl = (value: any): string => {
  try {
    let t = foldText(value).trim();
    const md = /^\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)$/.exec(t);
    if (md) t = md[1];
    t = t.replace(/^[([<]+/, '').replace(/[)\]>.,;]+$/, '');
    const u = new URL(t);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || isPrivateHost(u.hostname)) return 'https://portaluang.id';
    return 'https://' + u.host + u.pathname.replace(/\/+$/, '');
  } catch { return 'https://portaluang.id'; }
};
/** Penerima sah saja: header/mailto/fullwidth dikanonikkan, alamat korup ditolak jujur. */
const cleanEmailInput = (value: any): string => {
  if (typeof value !== 'string') return '';
  let t = foldText(value).trim();
  const md = /^\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)$/.exec(t);
  if (md) t = md[1];
  const header = /<([^<>]+)>\s*[.,;]?$/.exec(t);
  if (header) t = header[1];
  if (/\.\.[)\]>"'`]*$/.test(t.trim())) return ''; // titik akar ganda tidak valid
  t = t.replace(/^[([<"'`]+/, '').replace(/[)\]>"'`.,;]+$/, '').trim();
  if (/^mailto:/i.test(t)) {
    t = t.replace(/^mailto:/i, '').split('?')[0];
    try { t = decodeURIComponent(t); } catch { return ''; }
  }
  t = t.trim().toLowerCase();
  if (t.endsWith('..')) return '';
  if (t.endsWith('.')) t = t.slice(0, -1);
  return /^[^\s@<>()[\]\\.,;:"']+(\.[^\s@<>()[\]\\.,;:"']+)*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(t) ? t : '';
};
const maskEmail = (email: string) => {
  const [local, domain] = email.split('@');
  return domain ? `${(local || '').slice(0, 1)}***@${domain}` : '***';
};
const normalizeResult = (result: any) => result && typeof result === 'object'
  ? { ...result, success: result.success === true }
  : { success: false, error: 'Layanan email tidak memberi hasil' };

const cleanInvoiceLabel = (value: any) =>
  cleanText(value, 'Pembayaran Aman Portal Uang').replace(/duit\s*[-_.]?\s*ku/gi, 'Portal Uang');

export const generateInvoicePDFBuffer = (invoiceData: any, options: InvoicePdfOptions = {}): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    try {
      invoiceData = invoiceData && typeof invoiceData === 'object' ? invoiceData : {};
      const pin = (typeof options.pin === 'string' || typeof options.pin === 'number')
        ? [...foldText(options.pin).replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, 64).join('') : '';
      const doc = new PDFDocument({
        margin: 42,
        compress: true,
        size: 'A5',
        info: {
          Title: `Invoice Portal Uang ${cleanText(invoiceData.merchantOrderId, '', 80)}`.trim(),
          Author: 'Portal Uang',
          Subject: 'Invoice resmi Portal Uang',
        },
        ...(pin
          ? {
              userPassword: pin,
              ownerPassword: `portal-uang-${randomBytes(18).toString('hex')}`,
              permissions: { printing: 'highResolution', modifying: false, copying: false, annotating: false },
            }
          : {}),
      });
      const buffers: Buffer[] = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const isComp = strictTrue(invoiceData.isCompensation);
      const rawStatus = cleanText(invoiceData.status ?? invoiceData.resultCode, '', 40).toUpperCase().replace(/[\s-]+/g, '_');
      const isPaid = isComp || ['SUCCESS', 'PAID', '0', '00', 'LUNAS', 'SETTLEMENT', 'CAPTURE', 'COMPLETED', 'SELESAI'].includes(rawStatus);
      const expiryMs = dateMs(invoiceData.expiresAt);
      const isExpired =
        ['EXPIRED', 'KEDALUWARSA', 'EXPIRE'].includes(rawStatus) ||
        (!isPaid && rawStatus === 'PENDING' && Number.isFinite(expiryMs) && expiryMs < Date.now());
      const isFailed = ['FAILED', 'GAGAL', '2', '02', 'CANCELLED', 'CANCELED', 'DIBATALKAN'].includes(rawStatus);
      const watermark = isPaid ? 'LUNAS' : isExpired ? 'KEDALUWARSA' : isFailed ? 'GAGAL' : 'BELUM LUNAS';
      const statusLabel = isPaid ? 'LUNAS / PAID' : isExpired ? 'KEDALUWARSA / EXPIRED' : isFailed ? 'GAGAL / FAILED' : 'MENUNGGU PEMBAYARAN / PENDING';
      const statusColor = isPaid ? '#059669' : isExpired || isFailed ? '#DC2626' : '#D97706';
      const pageW = doc.page.width;
      const left = 42;
      const right = pageW - 42;
      const width = right - left;

      // Watermark transparan miring sesuai status, di belakang isi.
      doc.save();
      doc.opacity(0.1);
      doc.rotate(-28, { origin: [pageW / 2, doc.page.height / 2] });
      doc.font('Helvetica-Bold').fontSize(watermark.length > 8 ? 40 : 58).fillColor(statusColor);
      doc.text(watermark, 0, doc.page.height / 2 - 30, { width: pageW, align: 'center' });
      doc.restore();
      doc.opacity(1);

      // Header: logo Portal Uang (kotak biru, lengkung portal putih, koin emas).
      const lx = left;
      const ly = 36;
      doc.roundedRect(lx, ly, 44, 44, 10).fill('#2563EB');
      doc.save();
      doc.lineWidth(4).strokeColor('#FFFFFF');
      doc.path(`M ${lx + 10} ${ly + 34} A 13 13 0 0 1 ${lx + 34} ${ly + 34}`).stroke();
      doc.restore();
      doc.circle(lx + 33, ly + 12, 6).fill('#F59E0B');
      doc.font('Helvetica-Bold').fontSize(17).fillColor('#0F172A').text('Portal Uang', lx + 54, ly + 2);
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text('Uang tenang, keputusan jelas', lx + 54, ly + 23);
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#2563EB').text('INVOICE RESMI', left, ly + 2, { width, align: 'right' });
      doc.font('Helvetica-Bold').fontSize(9).fillColor(statusColor).text(statusLabel, left, ly + 16, { width, align: 'right' });
      doc.font('Helvetica').fontSize(8).fillColor('#64748B')
        .text(`Atas nama: Portal Uang`, left, ly + 29, { width, align: 'right' });

      let y = ly + 58;
      doc.moveTo(left, y).lineTo(right, y).lineWidth(1.4).stroke('#2563EB');
      y += 12;

      const rows: Array<[string, string]> = [
        ['Nomor tagihan / Invoice no.', cleanText(invoiceData.merchantOrderId, '-', 80)],
        ...(cleanText(invoiceData.reference, '', 80) ? [['Referensi pembayaran / Payment ref.', cleanText(invoiceData.reference, '', 80)] as [string, string]] : []),
        ['Tanggal terbit / Issued', fmtDateWib(Number.isFinite(dateMs(invoiceData.createdAt)) ? invoiceData.createdAt : Number.isFinite(dateMs(invoiceData.paidAt)) ? invoiceData.paidAt : Date.now())],
        ...(isPaid && invoiceData.paidAt
          ? [['Tanggal lunas / Paid at', fmtDateWib(invoiceData.paidAt)] as [string, string]]
          : []),
        ...(!isPaid && invoiceData.expiresAt
          ? [['Batas pembayaran / Pay before', fmtDateWib(invoiceData.expiresAt)] as [string, string]]
          : []),
        ['Pelanggan / Customer', `${cleanText(invoiceData.customerName, cleanText(invoiceData.email))} (${cleanEmailInput(invoiceData.email) || cleanText(invoiceData.email, '-', 120)})`],
        ['Paket langganan / Plan', cleanInvoiceLabel(invoiceData.planName || '-')],
        ['Metode pembayaran / Payment method', cleanInvoiceLabel(invoiceData.paymentMethodName)],
      ];
      const paymentType = foldText(invoiceData.paymentType).trim().toLowerCase();
      if (paymentType === 'retail' && cleanText(invoiceData.paymentCode || invoiceData.vaNumber, '', 60)) {
        rows.push(['Kode bayar gerai / Retail payment code', cleanText(invoiceData.paymentCode || invoiceData.vaNumber, '-', 60)]);
      } else if (cleanText(invoiceData.vaNumber, '', 60)) {
        rows.push(['Nomor akun virtual / Virtual account', cleanText(invoiceData.vaNumber, '-', 60)]);
      }
      const bonusDays = parseDays(invoiceData.bonusDays);
      if (isComp && bonusDays > 0 && bonusDays <= 3650) rows.push(['Tambahan masa aktif / Bonus days', `+${bonusDays} hari (days)`]);
      if (invoiceData.reason) rows.push(['Keterangan / Note', cleanInvoiceLabel(invoiceData.reason)]);
      if (invoiceData.newExpiresAt) {
        rows.push(['Aktif hingga / Active until', fmtDateWib(invoiceData.newExpiresAt, true)]);
      }
      rows.push(['Status / Status', statusLabel]);

      // Tabel rapi baris label-nilai.
      const labelW = width * 0.42;
      rows.forEach(([label, value], i) => {
        const rowH = Math.max(21, doc.heightOfString(value, { width: width - labelW - 16 }) + 9);
        if (y + rowH > doc.page.height - 120) { doc.addPage(); y = 42; }
        if (i % 2 === 0) doc.rect(left, y, width, rowH).fill('#F1F5F9');
        doc.rect(left, y, width, rowH).lineWidth(0.5).stroke('#E2E8F0');
        doc.moveTo(left + labelW, y).lineTo(left + labelW, y + rowH).lineWidth(0.5).stroke('#E2E8F0');
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text(label, left + 8, y + 6, { width: labelW - 14 });
        doc.font('Helvetica').fontSize(9).fillColor('#0F172A').text(value, left + labelW + 8, y + 6, { width: width - labelW - 16 });
        y += rowH;
      });

      y += 14;
      if (y + 54 > doc.page.height - 64) { doc.addPage(); y = 42; }
      doc.roundedRect(left, y, width, 40, 8).fill(isPaid ? '#ECFDF5' : '#FFFBEB');
      doc.font('Helvetica').fontSize(9).fillColor('#475569')
        .text(isPaid ? 'Total pembayaran / Total paid' : 'Total tagihan / Total due', left + 12, y + 7);
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A')
        .text(isComp ? 'Rp 0 (kompensasi / compensation)' : parseAmount(invoiceData.amount) > 0 ? `Rp ${parseAmount(invoiceData.amount).toLocaleString('id-ID')}` : 'Rp -', left + 12, y + 19);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(statusColor)
        .text(watermark, left, y + 14, { width: width - 12, align: 'right' });
      y += 54;

      const socials = (Array.isArray(options.socials) ? options.socials : []).filter((s) => s && cleanText(s.username, '', 80)).slice(0, 8)
        .map((s) => ({ label: cleanText(s.label, 'Sosial', 40), username: cleanText(s.username, '', 80) }));
      const socialLineCount = socials.length + (options.contactEmail ? 1 : 0) + (options.address ? 1 : 0);
      if (y + 54 > doc.page.height - 64) { doc.addPage(); y = 42; }
      if (socialLineCount > 0 && y + 16 + socialLineCount * 11 > doc.page.height - 64) {
        doc.addPage();
        y = 42;
      }
      if (socials.length > 0 || options.contactEmail || options.address) {
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Portal Uang', left, y);
        y += 12;
        const lines: string[] = [];
        if (cleanText(options.address, '', 200)) lines.push(cleanText(options.address, '', 200));
        if (cleanEmailInput(options.contactEmail)) lines.push(cleanEmailInput(options.contactEmail));
        for (const s of socials) lines.push(`${s.label}: ${s.username}`);
        doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
        for (const line of lines) {
          doc.text(line, left, y, { width });
          y += 11;
        }
        y += 4;
      }

      doc.font('Helvetica').fontSize(7.5).fillColor('#94A3B8')
        .text(
          pin
            ? 'Invoice resmi atas nama Portal Uang. File ini terenkripsi dan hanya terbuka dengan PIN user Portal Uang kamu.'
            : 'Invoice resmi atas nama Portal Uang.',
          left, Math.max(y, doc.page.height - 52), { width, align: 'center' }
        );

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
};

export const sendInvoiceEmail = async (userEmail: string, invoiceData: any, pool?: any) => {
  try {
    invoiceData = invoiceData && typeof invoiceData === 'object' ? invoiceData : {};
    const recipient = cleanEmailInput(userEmail);
    if (!recipient) return { success: false, error: 'Alamat email penerima tidak valid' };
    const cfg = (await getEmailConfig(pool)) || {};
    const appName = cleanText(cfg.appName, 'Portal Uang', 80);
    const templates = (await getEmailTemplates(pool)) || {};
    const lang = await resolveEmailLanguage(pool, recipient, invoiceData);
    const tpl = templates.invoice || {};
    if (templateDisabled(tpl)) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    const vars: Record<string, string> = {
      name: cleanText(invoiceData.customerName, recipient, 120),
      email: recipient,
      planName: cleanInvoiceLabel(invoiceData.planName || 'Pro'),
      amount: parseAmount(invoiceData.amount).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: cleanText(invoiceData.merchantOrderId, '-', 80),
      appName,
      appVersion: cleanText(cfg.appVersion, '', 40),
      appUrl: safeAppUrl(cfg.appUrl),
    };
    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false) + (lang === 'en' ? '\n\nYour Portal Uang invoice PDF is available in Profile & Subscription. The file is encrypted and opens only with your Portal Uang PIN; set your PIN there first if you have not yet.' : '\n\nFile PDF invoice Portal Uang tersedia di menu Profil & Langganan. File terenkripsi dan hanya terbuka dengan PIN Portal Uang kamu; buat PIN dulu di menu itu bila belum ada.');

    const result = await sendEmail(pool, {
      to: recipient,
      subject,
      text: plainBody,
      html: wrapEmailLayout(appName, title, textToHtmlParagraphs(plainBody), safeAppUrl(cfg.appUrl), lang),
    });

    if (result && result.success === true) {
      console.log(`[Email Service] Invoice sent via ${result.provider} to ${maskEmail(recipient)}`);
    } else {
      console.warn(`[Email Service] Could not send invoice to ${maskEmail(recipient)}: ${result?.error}`);
    }
    return normalizeResult(result);
  } catch (error) {
    console.error(`[Email Service] Failed to send invoice to ${maskEmail(recipient)}:`, error);
    return { success: false, error: String(error) };
  }
};

export const sendCheckoutInvoiceEmail = async (userEmail: string, invoiceData: any, pool?: any) => {
  try {
    invoiceData = invoiceData && typeof invoiceData === 'object' ? invoiceData : {};
    const recipient = cleanEmailInput(userEmail);
    if (!recipient) return { success: false, error: 'Alamat email penerima tidak valid' };
    const cfg = (await getEmailConfig(pool)) || {};
    const appName = cleanText(cfg.appName, 'Portal Uang', 80);
    const templates = (await getEmailTemplates(pool)) || {};
    const lang = await resolveEmailLanguage(pool, recipient, invoiceData);
    const tpl = templates.checkout_invoice || {};
    if (templateDisabled(tpl)) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    let instructionParts: string[] = [];
    const retailCode = cleanText(invoiceData.paymentCode || (foldText(invoiceData.paymentType).trim().toLowerCase() === 'retail' ? invoiceData.vaNumber : ''), '', 60) || undefined;
    if (retailCode) {
      instructionParts.push(lang === 'en' ? `Retail outlet payment code: ${retailCode}` : `Kode Pembayaran Gerai Retail: ${retailCode}`);
      instructionParts.push(lang === 'en' ? `Show this payment code to the cashier at the nearest ${cleanInvoiceLabel(invoiceData.paymentMethodName || 'retail outlet')} before it expires.` : `Tunjukkan kode pembayaran di atas kepada kasir gerai ${cleanInvoiceLabel(invoiceData.paymentMethodName || 'Retail')} terdekat sebelum masa berlaku berakhir.`);
    } else if (invoiceData.vaNumber) {
      instructionParts.push(lang === 'en' ? `Virtual account number: ${cleanText(invoiceData.vaNumber, '-', 60)}` : `Nomor akun virtual: ${cleanText(invoiceData.vaNumber, '-', 60)}`);
    } else if (invoiceData.qrString) {
      instructionParts.push(lang === 'en' ? 'QRIS method: scan the QRIS code directly on your payment page.' : `Metode QRIS: pindai kode QRIS langsung di halaman pembayaranmu.`);
    } else {
      instructionParts.push(lang === 'en' ? 'Please finish payment through the payment page link below.' : `Silakan selesaikan pembayaran melalui tautan halaman pembayaran di bawah ini.`);
    }
    const checkoutUrl = `${safeAppUrl(cfg.appUrl)}/checkout?orderId=${encodeURIComponent(cleanText(invoiceData.merchantOrderId, '', 80))}`;
    instructionParts.push(lang === 'en' ? `Invoice payment page: ${checkoutUrl}` : `Halaman Pembayaran Invoice: ${checkoutUrl}`);

    const vars: Record<string, string> = {
      name: cleanText(invoiceData.customerName, recipient, 120),
      email: recipient,
      planName: cleanInvoiceLabel(invoiceData.planName || 'Pro'),
      amount: parseAmount(invoiceData.amount).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: cleanText(invoiceData.merchantOrderId, '-', 80),
      paymentMethodName: cleanInvoiceLabel(invoiceData.paymentMethodName || invoiceData.paymentMethod),
      paymentInstruction: instructionParts.join('\n'),
      appName,
      appVersion: cleanText(cfg.appVersion, '', 40),
      appUrl: safeAppUrl(cfg.appUrl),
    };

    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false);

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${checkoutUrl}" style="display: inline-block; padding: 12px 24px; background-color: #2563EB; color: #ffffff; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Open payment page' : 'Buka halaman pembayaran'}</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: recipient,
      subject,
      text: plainBody,
      html: wrapEmailLayout(appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, safeAppUrl(cfg.appUrl), lang),
    });

    if (result && result.success === true) {
      console.log(`[Email Service] Checkout invoice sent via ${result.provider} to ${maskEmail(recipient)}`);
    } else {
      console.warn(`[Email Service] Could not send checkout invoice to ${maskEmail(recipient)}: ${result?.error}`);
    }
    return normalizeResult(result);
  } catch (error) {
    console.error(`[Email Service] Failed to send checkout invoice to ${maskEmail(recipient)}:`, error);
    return { success: false, error: String(error) };
  }
};

export const sendPaymentStatusEmail = async (
  userEmail: string,
  invoiceData: any,
  status: 'FAILED' | 'EXPIRED',
  pool?: any
) => {
  try {
    invoiceData = invoiceData && typeof invoiceData === 'object' ? invoiceData : {};
    const recipient = cleanEmailInput(userEmail);
    if (!recipient) return { success: false, error: 'Alamat email penerima tidak valid' };
    const cfg = (await getEmailConfig(pool)) || {};
    const appName = cleanText(cfg.appName, 'Portal Uang', 80);
    const templates = (await getEmailTemplates(pool)) || {};
    const lang = await resolveEmailLanguage(pool, recipient, invoiceData);
    const tpl = templates.payment_status || {};
    if (templateDisabled(tpl)) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    const statusLabel = lang === 'en' ? (status === 'EXPIRED' ? 'EXPIRED' : 'FAILED / CANCELLED') : status === 'EXPIRED' ? 'KEDALUWARSA (EXPIRED)' : 'GAGAL / DIBATALKAN';
    const statusDetail = lang === 'en'
      ? status === 'EXPIRED'
        ? 'The 24-hour payment window for this invoice has ended.'
        : 'The transaction could not be completed or was cancelled before payment.'
      : status === 'EXPIRED'
        ? 'Batas waktu pembayaran 24 jam untuk tagihan ini telah berakhir.'
        : 'Transaksi tidak dapat diselesaikan atau dibatalkan sebelum pelunasan.';

    const vars: Record<string, string> = {
      name: cleanText(invoiceData.customerName, recipient, 120),
      email: recipient,
      planName: cleanInvoiceLabel(invoiceData.planName || 'Pro'),
      amount: parseAmount(invoiceData.amount).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: cleanText(invoiceData.merchantOrderId, '-', 80),
      paymentMethodName: cleanInvoiceLabel(invoiceData.paymentMethodName || invoiceData.paymentMethod),
      statusLabel,
      statusDetail,
      appName,
      appVersion: cleanText(cfg.appVersion, '', 40),
      appUrl: safeAppUrl(cfg.appUrl),
    };

    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false);
    const retryUrl = `${safeAppUrl(cfg.appUrl)}/checkout?plan=${encodeURIComponent(cleanText(invoiceData.planId, 'annual', 60))}`;

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${retryUrl}" style="display: inline-block; padding: 12px 24px; background-color: #2563EB; color: #ffffff; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Create a New Invoice' : 'Buat Tagihan Baru'}</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: recipient,
      subject,
      text: plainBody,
      html: wrapEmailLayout(appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, safeAppUrl(cfg.appUrl), lang),
    });

    if (result && result.success === true) {
      console.log(`[Email Service] Payment status (${status}) sent via ${result.provider} to ${maskEmail(recipient)}`);
    }
    return normalizeResult(result);
  } catch (error) {
    console.error(`[Email Service] Failed sending payment status (${status}) to ${maskEmail(recipient)}:`, error);
    return { success: false, error: String(error) };
  }
};

export const sendCompensationEmail = async (
  userEmail: string,
  data: {
    customerName?: string;
    bonusDays: number;
    reason: string;
    newExpiresAt: string;
    invoiceData?: any;
    language?: string;
  },
  pool?: any
) => {
  try {
    data = data && typeof data === 'object' ? data : ({} as any);
    const recipient = cleanEmailInput(userEmail);
    if (!recipient) return { success: false, error: 'Alamat email penerima tidak valid' };
    const bonusDays = parseDays(data.bonusDays);
    if (bonusDays <= 0) return { success: false, error: 'Tambahan masa aktif kompensasi tidak valid' };
    const cfg = (await getEmailConfig(pool)) || {};
    const appName = cleanText(cfg.appName, 'Portal Uang', 80);
    const lang = await resolveEmailLanguage(pool, recipient, data);
    const reason = cleanInvoiceLabel(data.reason);
    const expiryFormatted = fmtDateWib(data.newExpiresAt, true);

    const plainBody = (lang === 'en' ? [
      `Hello ${cleanText(data.customerName, recipient, 120)},`,
      ``,
      `As appreciation and compensation for ${appName} system maintenance/updates, we have added +${bonusDays} days to your subscription.`,
      ``,
      `Compensation details:`,
      `- Extra duration: +${bonusDays} days`,
      `- Note: ${reason}`,
      `- New expiry: ${expiryFormatted}`,
      data.invoiceData?.merchantOrderId ? `- Compensation invoice number: ${cleanText(data.invoiceData.merchantOrderId, '-', 80)} (Rp 0 / PAID)` : '',
      ``,
      `The compensation invoice is available in your Profile and Subscription menu.`,
      `Thank you for your trust and patience while using ${appName}.`,
    ] : [
      `Halo ${cleanText(data.customerName, recipient, 120)},`,
      ``,
      `Sebagai bentuk apresiasi dan kompensasi atas pemeliharaan/pembaruan sistem ${appName}, kami telah menambahkan masa aktif langgananmu sebanyak +${bonusDays} Hari.`,
      ``,
      `Rincian Kompensasi:`,
      `- Tambahan Durasi: +${bonusDays} Hari`,
      `- Keterangan: ${reason}`,
      `- Masa Aktif Baru Berakhir Pada: ${expiryFormatted}`,
      data.invoiceData?.merchantOrderId ? `- Nomor tagihan kompensasi: ${cleanText(data.invoiceData.merchantOrderId, '-', 80)} (Rp 0 / LUNAS)` : '',
      ``,
      `Tagihan kompensasi sudah tersedia di menu Profil dan Langganan pada akunmu.`,
      `Terima kasih atas kepercayaan dan kesabaranmu menggunakan ${appName}.`,
    ])
      .filter(Boolean)
      .join('\n');

    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];

    const result = await sendEmail(pool, {
      to: recipient,
      subject: lang === 'en' ? `[${appName}] Subscription Compensation +${bonusDays} Days` : `[${appName}] Kompensasi Perpanjangan Langganan +${bonusDays} Hari`,
      text: plainBody,
      html: wrapEmailLayout(
        appName,
        lang === 'en' ? `Subscription Compensation +${bonusDays} Days Active` : `Kompensasi Langganan +${bonusDays} Hari Aktif`,
        textToHtmlParagraphs(plainBody),
        safeAppUrl(cfg.appUrl),
        lang
      ),
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    return normalizeResult(result);
  } catch (error) {
    console.error(`[Email Service] Failed sending compensation email to ${maskEmail(recipient)}:`, error);
    return { success: false, error: String(error) };
  }
};
