import pdfkit from 'pdfkit';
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

const cleanInvoiceLabel = (value: any) =>
  String(value || 'Pembayaran Aman Portal Uang').replace(/duitku/gi, 'Portal Uang').replace(/\s+/g, ' ').trim();

export const generateInvoicePDFBuffer = (invoiceData: any, options: InvoicePdfOptions = {}): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    try {
      const pin = String(options.pin || '').trim();
      const doc = new PDFDocument({
        margin: 42,
        compress: true,
        size: 'A5',
        info: {
          Title: `Invoice Portal Uang ${invoiceData.merchantOrderId || ''}`.trim(),
          Author: 'Portal Uang',
          Subject: 'Invoice resmi Portal Uang',
        },
        ...(pin
          ? {
              userPassword: pin,
              ownerPassword: `portal-uang-${Math.random().toString(36).slice(2)}-${Date.now()}`,
              permissions: { printing: 'highResolution', modifying: false, copying: false, annotating: false },
            }
          : {}),
      });
      const buffers: Buffer[] = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const isComp = Boolean(invoiceData.isCompensation);

      // Logo Portal Uang: alphabet PU di dalam shield modern (vektor,
      // sama dengan public/icon.svg / favicon). Digambar di tengah atas.
      (() => {
        const cx = 210, top = 34, w = 54, h = 62;
        const x0 = cx - w / 2;
        doc.save();
        doc.roundedRect(x0 - 5, top - 5, w + 10, h + 10, 12).fill('#1E3A8A');
        doc
          .moveTo(cx, top)
          .lineTo(x0 + w, top + 8)
          .lineTo(x0 + w, top + 31)
          .bezierCurveTo(x0 + w, top + 47, cx + 14, top + 56, cx, top + h)
          .bezierCurveTo(cx - 14, top + 56, x0, top + 47, x0, top + 31)
          .lineTo(x0, top + 8)
          .closePath()
          .fill('#FFFFFF');
        doc.lineWidth(4.4).lineCap('round').lineJoin('round');
        // P (navy)
        doc.strokeColor('#123B8F');
        doc.moveTo(cx - 13, top + 44).lineTo(cx - 13, top + 18).lineTo(cx - 7, top + 18)
          .bezierCurveTo(cx + 2, top + 18, cx + 2, top + 31, cx - 7, top + 31)
          .lineTo(cx - 13, top + 31).stroke();
        // U (gold)
        doc.strokeColor('#D97706');
        doc.moveTo(cx + 5, top + 18).lineTo(cx + 5, top + 36)
          .bezierCurveTo(cx + 5, top + 46, cx + 16, top + 46, cx + 16, top + 36)
          .lineTo(cx + 16, top + 18).stroke();
        doc.restore();
        doc.y = top + h + 16;
      })();

      const rawStatus = String(invoiceData.status || invoiceData.resultCode || '').toUpperCase();
      const isPaid = isComp || ['SUCCESS', 'PAID', '00', 'LUNAS'].includes(rawStatus);
      const isExpired = ['EXPIRED', 'KEDALUWARSA'].includes(rawStatus);
      const isFailed = ['FAILED', 'GAGAL', '02'].includes(rawStatus);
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
        ['Nomor tagihan / Invoice no.', String(invoiceData.merchantOrderId || '-')],
        ...(invoiceData.reference ? [['Referensi pembayaran / Payment ref.', String(invoiceData.reference)] as [string, string]] : []),
        ['Tanggal terbit / Issued', new Date(invoiceData.paidAt || invoiceData.createdAt || Date.now()).toLocaleString('id-ID')],
        ['Pelanggan / Customer', `${invoiceData.customerName || invoiceData.email || '-'} (${invoiceData.email || '-'})`],
        ['Paket langganan / Plan', String(invoiceData.planName || '-')],
        ['Metode pembayaran / Payment method', cleanInvoiceLabel(invoiceData.paymentMethodName)],
      ];
      const paymentType = String(invoiceData.paymentType || '').toLowerCase();
      if (paymentType === 'retail' && (invoiceData.paymentCode || invoiceData.vaNumber)) {
        rows.push(['Kode bayar gerai / Retail payment code', String(invoiceData.paymentCode || invoiceData.vaNumber)]);
      } else if (invoiceData.vaNumber) {
        rows.push(['Nomor akun virtual / Virtual account', String(invoiceData.vaNumber)]);
      }
      if (isComp && invoiceData.bonusDays) rows.push(['Tambahan masa aktif / Bonus days', `+${invoiceData.bonusDays} hari (days)`]);
      if (invoiceData.reason) rows.push(['Keterangan / Note', cleanInvoiceLabel(invoiceData.reason)]);
      if (invoiceData.newExpiresAt) {
        rows.push(['Aktif hingga / Active until', new Date(invoiceData.newExpiresAt).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })]);
      }
      rows.push(['Status / Status', statusLabel]);

      // Tabel rapi baris label-nilai.
      const labelW = width * 0.42;
      rows.forEach(([label, value], i) => {
        const rowH = Math.max(21, doc.heightOfString(value, { width: width - labelW - 16 }) + 9);
        if (i % 2 === 0) doc.rect(left, y, width, rowH).fill('#F1F5F9');
        doc.rect(left, y, width, rowH).lineWidth(0.5).stroke('#E2E8F0');
        doc.moveTo(left + labelW, y).lineTo(left + labelW, y + rowH).lineWidth(0.5).stroke('#E2E8F0');
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text(label, left + 8, y + 6, { width: labelW - 14 });
        doc.font('Helvetica').fontSize(9).fillColor('#0F172A').text(value, left + labelW + 8, y + 6, { width: width - labelW - 16 });
        y += rowH;
      });

      y += 14;
      doc.roundedRect(left, y, width, 40, 8).fill(isPaid ? '#ECFDF5' : '#FFFBEB');
      doc.font('Helvetica').fontSize(9).fillColor('#475569').text('Total pembayaran / Total paid', left + 12, y + 7);
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A')
        .text(isComp ? 'Rp 0 (kompensasi / compensation)' : `Rp ${Number(invoiceData.amount || 0).toLocaleString('id-ID')}`, left + 12, y + 19);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(statusColor)
        .text(watermark, left, y + 14, { width: width - 12, align: 'right' });
      y += 54;

      const socials = (options.socials || []).filter((s) => s && s.username);
      if (socials.length > 0 || options.contactEmail || options.address) {
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Portal Uang', left, y);
        y += 12;
        const lines: string[] = [];
        if (options.address) lines.push(String(options.address));
        if (options.contactEmail) lines.push(String(options.contactEmail));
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
    const cfg = await getEmailConfig(pool);
    const templates = await getEmailTemplates(pool);
    const lang = await resolveEmailLanguage(pool, userEmail, invoiceData);
    const tpl = templates.invoice;
    if (tpl && !tpl.enabled) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    const vars: Record<string, string> = {
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };
    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false) + (lang === 'en' ? '\n\nYour Portal Uang invoice PDF is available in Profile & Subscription. The file is encrypted and opens only with your Portal Uang PIN; set your PIN there first if you have not yet.' : '\n\nFile PDF invoice Portal Uang tersedia di menu Profil & Langganan. File terenkripsi dan hanya terbuka dengan PIN Portal Uang kamu; buat PIN dulu di menu itu bila belum ada.');

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, textToHtmlParagraphs(plainBody), cfg.appUrl, lang),
    });

    if (result.success) {
      console.log(`[Email Service] Invoice sent via ${result.provider} to ${userEmail}`);
    } else {
      console.warn(`[Email Service] Could not send invoice to ${userEmail}: ${result.error}`);
    }
    return result;
  } catch (error) {
    console.error(`[Email Service] Failed to send invoice to ${userEmail}:`, error);
    return { success: false, error: String(error) };
  }
};

export const sendCheckoutInvoiceEmail = async (userEmail: string, invoiceData: any, pool?: any) => {
  try {
    const cfg = await getEmailConfig(pool);
    const templates = await getEmailTemplates(pool);
    const lang = await resolveEmailLanguage(pool, userEmail, invoiceData);
    const tpl = templates.checkout_invoice;
    if (tpl && !tpl.enabled) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    let instructionParts: string[] = [];
    const retailCode = invoiceData.paymentCode || (invoiceData.paymentType === 'retail' ? invoiceData.vaNumber : undefined);
    if (retailCode) {
      instructionParts.push(lang === 'en' ? `Retail outlet payment code: ${retailCode}` : `Kode Pembayaran Gerai Retail: ${retailCode}`);
      instructionParts.push(lang === 'en' ? `Show this payment code to the cashier at the nearest ${invoiceData.paymentMethodName || 'retail outlet'} before it expires.` : `Tunjukkan kode pembayaran di atas kepada kasir gerai ${invoiceData.paymentMethodName || 'Retail'} terdekat sebelum masa berlaku berakhir.`);
    } else if (invoiceData.vaNumber) {
      instructionParts.push(lang === 'en' ? `Virtual account number: ${invoiceData.vaNumber}` : `Nomor akun virtual: ${invoiceData.vaNumber}`);
    } else if (invoiceData.qrString) {
      instructionParts.push(lang === 'en' ? 'QRIS method: scan the QRIS code directly on your payment page.' : `Metode QRIS: pindai kode QRIS langsung di halaman pembayaranmu.`);
    } else {
      instructionParts.push(lang === 'en' ? 'Please finish payment through the payment page link below.' : `Silakan selesaikan pembayaran melalui tautan halaman pembayaran di bawah ini.`);
    }
    const checkoutUrl = `${cfg.appUrl}/checkout?orderId=${encodeURIComponent(invoiceData.merchantOrderId || '')}`;
    instructionParts.push(lang === 'en' ? `Invoice payment page: ${checkoutUrl}` : `Halaman Pembayaran Invoice: ${checkoutUrl}`);

    const vars: Record<string, string> = {
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      paymentMethodName: cleanInvoiceLabel(invoiceData.paymentMethodName || invoiceData.paymentMethod),
      paymentInstruction: instructionParts.join('\n'),
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };

    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false);

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${checkoutUrl}" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Open payment page' : 'Buka halaman pembayaran'}</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, cfg.appUrl, lang),
    });

    if (result.success) {
      console.log(`[Email Service] Checkout invoice sent via ${result.provider} to ${userEmail}`);
    } else {
      console.warn(`[Email Service] Could not send checkout invoice to ${userEmail}: ${result.error}`);
    }
    return result;
  } catch (error) {
    console.error(`[Email Service] Failed to send checkout invoice to ${userEmail}:`, error);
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
    const cfg = await getEmailConfig(pool);
    const templates = await getEmailTemplates(pool);
    const lang = await resolveEmailLanguage(pool, userEmail, invoiceData);
    const tpl = templates.payment_status;
    if (tpl && !tpl.enabled) {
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
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      paymentMethodName: cleanInvoiceLabel(invoiceData.paymentMethodName || invoiceData.paymentMethod),
      statusLabel,
      statusDetail,
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };

    const localized = localizedEmailTemplate(tpl, lang);
    const subject = renderTemplateText(localized.subject, vars, false);
    const title = renderTemplateText(localized.title, vars, false);
    const plainBody = renderTemplateText(localized.body, vars, false);
    const retryUrl = `${cfg.appUrl}/checkout?plan=${encodeURIComponent(invoiceData.planId || 'annual')}`;

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${retryUrl}" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">${lang === 'en' ? 'Create a New Invoice' : 'Buat Tagihan Baru'}</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, cfg.appUrl, lang),
    });

    if (result.success) {
      console.log(`[Email Service] Payment status (${status}) sent via ${result.provider} to ${userEmail}`);
    }
    return result;
  } catch (error) {
    console.error(`[Email Service] Failed sending payment status (${status}) to ${userEmail}:`, error);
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
    const cfg = await getEmailConfig(pool);
    const lang = await resolveEmailLanguage(pool, userEmail, data);
    const expiryFormatted = new Date(data.newExpiresAt).toLocaleString(lang === 'en' ? 'en-GB' : 'id-ID', {
      dateStyle: 'long',
      timeStyle: 'short',
    });

    const plainBody = (lang === 'en' ? [
      `Hello ${data.customerName || userEmail},`,
      ``,
      `As appreciation and compensation for ${cfg.appName} system maintenance/updates, we have added +${data.bonusDays} days to your subscription.`,
      ``,
      `Compensation details:`,
      `- Extra duration: +${data.bonusDays} days`,
      `- Note: ${data.reason}`,
      `- New expiry: ${expiryFormatted}`,
      data.invoiceData?.merchantOrderId ? `- Compensation invoice number: ${data.invoiceData.merchantOrderId} (Rp 0 / PAID)` : '',
      ``,
      `The compensation invoice is available in your Profile and Subscription menu.`,
      `Thank you for your trust and patience while using ${cfg.appName}.`,
    ] : [
      `Halo ${data.customerName || userEmail},`,
      ``,
      `Sebagai bentuk apresiasi dan kompensasi atas pemeliharaan/pembaruan sistem ${cfg.appName}, kami telah menambahkan masa aktif langgananmu sebanyak +${data.bonusDays} Hari.`,
      ``,
      `Rincian Kompensasi:`,
      `- Tambahan Durasi: +${data.bonusDays} Hari`,
      `- Keterangan: ${data.reason}`,
      `- Masa Aktif Baru Berakhir Pada: ${expiryFormatted}`,
      data.invoiceData?.merchantOrderId ? `- Nomor tagihan kompensasi: ${data.invoiceData.merchantOrderId} (Rp 0 / LUNAS)` : '',
      ``,
      `Tagihan kompensasi sudah tersedia di menu Profil dan Langganan pada akunmu.`,
      `Terima kasih atas kepercayaan dan kesabaranmu menggunakan ${cfg.appName}.`,
    ])
      .filter(Boolean)
      .join('\n');

    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];

    const result = await sendEmail(pool, {
      to: userEmail,
      subject: lang === 'en' ? `[${cfg.appName}] Subscription Compensation +${data.bonusDays} Days` : `[${cfg.appName}] Kompensasi Perpanjangan Langganan +${data.bonusDays} Hari`,
      text: plainBody,
      html: wrapEmailLayout(
        cfg.appName,
        lang === 'en' ? `Subscription Compensation +${data.bonusDays} Days Active` : `Kompensasi Langganan +${data.bonusDays} Hari Aktif`,
        textToHtmlParagraphs(plainBody),
        cfg.appUrl,
        lang
      ),
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    return result;
  } catch (error) {
    console.error(`[Email Service] Failed sending compensation email to ${userEmail}:`, error);
    return { success: false, error: String(error) };
  }
};
