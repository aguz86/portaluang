import pdfkit from 'pdfkit';
import {
  sendEmail,
  getEmailConfig,
  getEmailTemplates,
  renderTemplateText,
  textToHtmlParagraphs,
  wrapEmailLayout
} from './email';

const PDFDocument = (pdfkit as any).default || pdfkit;

export const generateInvoicePDFBuffer = (invoiceData: any): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50, compress: true, size: 'A5' });
      const buffers: Buffer[] = [];

      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const isComp = Boolean(invoiceData.isCompensation);
      const paymentType = String(invoiceData.paymentType || '').toLowerCase();

      doc
        .fontSize(9)
        .font('Helvetica-Bold')
        .fillColor('#d97706')
        .text('PORTAL UANG • OFFICIAL DIGITAL RECEIPT', { align: 'center' });
      doc.moveDown(0.3);
      doc
        .fontSize(16)
        .font('Helvetica-Bold')
        .fillColor('#111827')
        .text(isComp ? 'INVOICE KOMPENSASI & BONUS DURASI' : 'INVOICE PEMBAYARAN LUNAS', { align: 'center' });
      doc.moveDown(0.6);

      doc.moveTo(50, doc.y).lineTo(370, doc.y).lineWidth(1).stroke('#e5e7eb');
      doc.moveDown(0.8);

      doc.fontSize(10).font('Helvetica').fillColor('#374151');
      doc.text(`ID Tagihan / Invoice   : ${invoiceData.merchantOrderId}`);
      if (invoiceData.reference) {
        doc.text(`Referensi Gateway      : ${invoiceData.reference}`);
      }
      doc.text(
        `Tanggal Terbit         : ${new Date(invoiceData.paidAt || invoiceData.createdAt || Date.now()).toLocaleString('id-ID')}`
      );
      doc.text(`Pelanggan              : ${invoiceData.customerName || invoiceData.email} (${invoiceData.email || '-'})`);
      doc.moveDown(0.7);

      doc.font('Helvetica-Bold').fillColor('#111827').text('Rincian Layanan');
      doc.moveDown(0.2);
      doc.font('Helvetica').fillColor('#374151');
      doc.text(`Paket Langganan        : ${invoiceData.planName}`);
      doc.text(`Metode Pembayaran      : ${invoiceData.paymentMethodName || 'Payment Gateway Portal Uang'}`);
      if (paymentType === 'retail' && (invoiceData.paymentCode || invoiceData.vaNumber)) {
        doc.text(`Kode Bayar Gerai       : ${invoiceData.paymentCode || invoiceData.vaNumber}`);
      } else if (invoiceData.vaNumber) {
        doc.text(`Nomor Virtual Account  : ${invoiceData.vaNumber}`);
      }
      if (isComp && invoiceData.bonusDays) {
        doc.text(`Tambahan Masa Aktif    : +${invoiceData.bonusDays} Hari`);
      }
      if (invoiceData.reason) {
        doc.text(`Keterangan             : ${invoiceData.reason}`);
      }
      if (invoiceData.newExpiresAt) {
        doc.text(
          `Aktif Sampai Dengan    : ${new Date(invoiceData.newExpiresAt).toLocaleString('id-ID', {
            dateStyle: 'long',
            timeStyle: 'short',
          })}`
        );
      }
      doc.moveDown(0.8);

      doc.moveTo(50, doc.y).lineTo(370, doc.y).lineWidth(1).stroke('#e5e7eb');
      doc.moveDown(0.7);

      doc
        .fontSize(13)
        .font('Helvetica-Bold')
        .fillColor('#111827')
        .text(
          isComp
            ? `Total Pembayaran: Rp 0 (Kompensasi Gratis)`
            : `Total Pembayaran: Rp ${Number(invoiceData.amount || 0).toLocaleString('id-ID')}`
        );
      doc.moveDown(0.9);

      doc.roundedRect(doc.x, doc.y, 220, 34, 6).stroke('#10b981');
      doc
        .fontSize(12)
        .font('Helvetica-Bold')
        .fillColor('#10b981')
        .text(isComp ? 'KOMPENSASI AKTIF / LUNAS' : 'LUNAS / TERVERIFIKASI', doc.x, doc.y + 10, {
          align: 'center',
          width: 220,
        });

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
    const tpl = templates.invoice;
    if (tpl && !tpl.enabled) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    const pdfBuffer = await generateInvoicePDFBuffer(invoiceData);
    const vars: Record<string, string> = {
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString('id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };

    const subject = renderTemplateText(tpl.subject, vars, false);
    const title = renderTemplateText(tpl.title, vars, false);
    const plainBody = renderTemplateText(tpl.body, vars, false);

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, textToHtmlParagraphs(plainBody), cfg.appUrl),
      attachments: [
        {
          filename: `Invoice_Lunas_${invoiceData.merchantOrderId}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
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
    const tpl = templates.checkout_invoice;
    if (tpl && !tpl.enabled) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    let instructionParts: string[] = [];
    const retailCode = invoiceData.paymentCode || (invoiceData.paymentType === 'retail' ? invoiceData.vaNumber : undefined);
    if (retailCode) {
      instructionParts.push(`Kode Pembayaran Gerai Retail: ${retailCode}`);
      instructionParts.push(`Tunjukkan kode bayar di atas ke kasir gerai ${invoiceData.paymentMethodName || 'Retail'} terdekat sebelum masa berlaku berakhir.`);
    } else if (invoiceData.vaNumber) {
      instructionParts.push(`Nomor Virtual Account: ${invoiceData.vaNumber}`);
    } else if (invoiceData.qrString) {
      instructionParts.push(`Metode QRIS: Scan kode QRIS langsung di halaman pembayaran invoice Anda.`);
    } else {
      instructionParts.push(`Silakan selesaikan pembayaran melalui tautan halaman pembayaran invoice di bawah ini.`);
    }
    const checkoutUrl = `${cfg.appUrl}/checkout?orderId=${encodeURIComponent(invoiceData.merchantOrderId || '')}`;
    instructionParts.push(`Halaman Pembayaran Invoice: ${checkoutUrl}`);

    const vars: Record<string, string> = {
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString('id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      paymentMethodName: String(invoiceData.paymentMethodName || invoiceData.paymentMethod || 'Payment Gateway'),
      paymentInstruction: instructionParts.join('\n'),
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };

    const subject = renderTemplateText(tpl.subject, vars, false);
    const title = renderTemplateText(tpl.title, vars, false);
    const plainBody = renderTemplateText(tpl.body, vars, false);

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${checkoutUrl}" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">Buka Halaman Pembayaran Invoice</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, cfg.appUrl),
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
    const tpl = templates.payment_status;
    if (tpl && !tpl.enabled) {
      return { success: true, messageId: 'skipped_disabled_by_admin' };
    }

    const statusLabel = status === 'EXPIRED' ? 'KEDALUWARSA (EXPIRED)' : 'GAGAL / DIBATALKAN';
    const statusDetail =
      status === 'EXPIRED'
        ? 'Batas waktu pembayaran 24 jam untuk tagihan ini telah berakhir.'
        : 'Transaksi tidak dapat diselesaikan atau dibatalkan sebelum pelunasan.';

    const vars: Record<string, string> = {
      name: String(invoiceData.customerName || userEmail),
      email: String(userEmail),
      planName: String(invoiceData.planName || 'Pro'),
      amount: Number(invoiceData.amount || 0).toLocaleString('id-ID'),
      invoiceId: String(invoiceData.merchantOrderId || '-'),
      paymentMethodName: String(invoiceData.paymentMethodName || invoiceData.paymentMethod || 'Payment Gateway'),
      statusLabel,
      statusDetail,
      appName: cfg.appName,
      appVersion: cfg.appVersion,
      appUrl: cfg.appUrl,
    };

    const subject = renderTemplateText(tpl.subject, vars, false);
    const title = renderTemplateText(tpl.title, vars, false);
    const plainBody = renderTemplateText(tpl.body, vars, false);
    const retryUrl = `${cfg.appUrl}/checkout?plan=${encodeURIComponent(invoiceData.planId || 'annual')}`;

    const ctaHtml = `
      <div style="margin-top: 22px;">
        <a href="${retryUrl}" style="display: inline-block; padding: 12px 24px; background-color: #f59e0b; color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 10px;">Buat Tagihan Baru</a>
      </div>
    `;

    const result = await sendEmail(pool, {
      to: userEmail,
      subject,
      text: plainBody,
      html: wrapEmailLayout(cfg.appName, title, `${textToHtmlParagraphs(plainBody)}${ctaHtml}`, cfg.appUrl),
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
  },
  pool?: any
) => {
  try {
    const cfg = await getEmailConfig(pool);
    const expiryFormatted = new Date(data.newExpiresAt).toLocaleString('id-ID', {
      dateStyle: 'long',
      timeStyle: 'short',
    });

    const plainBody = [
      `Halo ${data.customerName || userEmail},`,
      ``,
      `Sebagai bentuk apresiasi dan kompensasi atas pemeliharaan/pembaruan sistem ${cfg.appName}, kami telah menambahkan durasi masa aktif langganan Anda sebanyak +${data.bonusDays} Hari.`,
      ``,
      `Rincian Kompensasi:`,
      `- Tambahan Durasi: +${data.bonusDays} Hari`,
      `- Keterangan: ${data.reason}`,
      `- Masa Aktif Baru Berakhir Pada: ${expiryFormatted}`,
      data.invoiceData?.merchantOrderId ? `- Nomor Invoice Kompensasi: ${data.invoiceData.merchantOrderId} (Rp 0 / LUNAS)` : '',
      ``,
      `Invoice kompensasi sudah terintegrasi di menu Profil & Langganan pada akun Anda.`,
      `Terima kasih atas kepercayaan dan kesabaran Anda menggunakan ${cfg.appName}.`,
    ]
      .filter(Boolean)
      .join('\n');

    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
    if (data.invoiceData) {
      try {
        const pdfBuffer = await generateInvoicePDFBuffer(data.invoiceData);
        attachments.push({
          filename: `Invoice_Kompensasi_${data.invoiceData.merchantOrderId}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        });
      } catch (pdfErr) {
        console.warn('[Email Service] Failed generating compensation PDF attachment:', pdfErr);
      }
    }

    const result = await sendEmail(pool, {
      to: userEmail,
      subject: `[${cfg.appName}] Kompensasi Perpanjangan Langganan +${data.bonusDays} Hari`,
      text: plainBody,
      html: wrapEmailLayout(
        cfg.appName,
        `Kompensasi Langganan +${data.bonusDays} Hari Aktif`,
        textToHtmlParagraphs(plainBody),
        cfg.appUrl
      ),
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    return result;
  } catch (error) {
    console.error(`[Email Service] Failed sending compensation email to ${userEmail}:`, error);
    return { success: false, error: String(error) };
  }
};
