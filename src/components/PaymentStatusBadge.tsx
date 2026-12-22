import React from 'react';
import { CheckCircle2, Clock, Gift, HelpCircle, RotateCcw, Sparkles, TimerOff, XCircle } from 'lucide-react';

/**
 * Badge status pembayaran bersama: warna sama di checkout/invoice,
 * riwayat pembayaran user, dan admin pembayaran.
 * - Lunas: hijau
 * - Menunggu: kuning
 * - Kedaluwarsa: merah
 * - Gagal: merah tua (teks putih)
 * Label bawaan ID/EN langsung dari komponen (kamus i18n belum memuat
 * semua label, mis. "Dikembalikan"/"Status Lain").
 */
export type PaymentStatusKind = 'paid' | 'pending' | 'expired' | 'failed' | 'free_trial' | 'compensation' | 'refunded' | 'unknown';

export function paymentStatusKind(status?: unknown): PaymentStatusKind {
  // Status salin-tempel/API/impor: fullwidth, zero-width, camelCase
  // ("awaitingTransfer"), pemisah titik/slash/kolon ("payment.success",
  // "status: paid"), dan tanda baca ekor ("paid.") dinormalisasi.
  // Non-string = unknown, bukan "[object Object]".
  let s = (typeof status === 'string' ? status : '')
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  // Awalan konteks generik bukan statusnya: payment_success = SUCCESS,
  // transaction_failed = FAILED, status_paid = PAID. TRANSFER_ tidak
  // dibuang karena transfer_failed/transfer_pending bermakna sendiri.
  s = s.replace(/^(?:PAYMENT|TRANSACTION|INVOICE|STATUS)_/, '');
  if (['SUCCESS', 'SUCCEEDED', 'PAID', 'PAID_IN_FULL', 'FULLY_PAID', 'LUNAS', 'SETTLEMENT', 'SETTLED', 'CAPTURE', 'CAPTURED', 'APPROVED', 'DISETUJUI', 'AVAILABLE', 'TERSEDIA', 'CLEARED', 'TRANSFERRED', 'SUDAH_DITRANSFER', 'COMPLETED', 'COMPLETE', 'DONE', 'BERHASIL', 'SELESAI'].includes(s)) return 'paid';
  if (['PENDING', 'MENUNGGU', 'WAITING', 'UNPAID', 'BELUM_DIBAYAR', 'FLAGGED', 'DITINJAU', 'UNDER_REVIEW', 'REVIEW', 'PROCESSING', 'DIPROSES', 'IN_PROGRESS', 'AWAITING_TRANSFER', 'TRANSFER_PENDING', 'MENUNGGU_TRANSFER', 'AWAITING_PAYMENT', 'MENUNGGU_PEMBAYARAN', 'AWAITING_APPROVAL', 'MENUNGGU_PERSETUJUAN', 'CREATED', 'INITIATED', 'OPEN', 'INCOMPLETE', 'REQUIRES_ACTION', 'REQUIRES_CONFIRMATION', 'ON_HOLD', 'HOLD', 'HELD', 'MASA_TAHAN', 'QUEUED', 'ANTRE', 'ANTRI', 'SCHEDULED', 'REFUND_PENDING', 'REFUND_PROCESSING'].includes(s)) return 'pending';
  if (['EXPIRED', 'EXPIRY', 'KEDALUWARSA', 'KADALUARSA', 'TIMEOUT', 'TIMED_OUT'].includes(s)) return 'expired';
  if (['FAILED', 'FAILURE', 'GAGAL', 'TIDAK_BERHASIL', 'UNSUCCESSFUL', 'DECLINED', 'ERROR', 'ERRORED', 'ABORTED', 'CANCELLED', 'CANCELED', 'DIBATALKAN', 'BATAL', 'DENY', 'DENIED', 'REJECTED', 'DITOLAK', 'TRANSFER_FAILED', 'TRANSFER_GAGAL'].includes(s)) return 'failed';
  if (['FREE_TRIAL', 'TRIAL', 'TRIALING', 'TRIAL_ACTIVE', 'FREE_TRIAL_ACTIVE', 'UJI_COBA', 'UJI_COBA_GRATIS'].includes(s)) return 'free_trial';
  if (['COMPENSATION', 'COMPENSATED', 'KOMPENSASI', 'KOMPENSASI_DIBERIKAN'].includes(s)) return 'compensation';
  if (['REFUND', 'REFUNDED', 'PARTIAL_REFUND', 'PARTIALLY_REFUNDED', 'PENGEMBALIAN', 'DIKEMBALIKAN', 'VOID', 'VOIDED', 'CHARGEBACK'].includes(s)) return 'refunded';
  return 'unknown';
}

function isEnglish(): boolean {
  try {
    const lang = document.documentElement.lang || localStorage.getItem('portaluang_language') || '';
    return /^en\b/i.test(lang.normalize('NFKC').trim());
  } catch {
    return false;
  }
}

const LABELS: Record<PaymentStatusKind, string> = {
  paid: 'Lunas',
  pending: 'Menunggu',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
  free_trial: 'Uji Coba Gratis',
  compensation: 'Kompensasi',
  refunded: 'Dikembalikan',
  unknown: 'Status belum diketahui',
};

const LABELS_EN: Record<PaymentStatusKind, string> = {
  paid: 'Paid',
  pending: 'Pending',
  expired: 'Expired',
  failed: 'Failed',
  free_trial: 'Free Trial',
  compensation: 'Compensation',
  refunded: 'Refunded',
  unknown: 'Other Status',
};

const LIGHT: Record<PaymentStatusKind, string> = {
  paid: 'bg-green-100 text-green-800 border-green-300',
  pending: 'bg-yellow-100 text-yellow-900 border-yellow-400',
  expired: 'bg-red-100 text-red-800 border-red-300',
  failed: 'bg-red-700 text-white border-red-800',
  free_trial: 'bg-blue-100 text-blue-800 border-blue-300',
  compensation: 'bg-blue-100 text-[#1D4ED8] border-blue-300',
  refunded: 'bg-slate-100 text-slate-800 border-slate-400',
  unknown: 'bg-slate-100 text-slate-700 border-slate-300',
};

const DARK: Record<PaymentStatusKind, string> = {
  paid: 'bg-green-500/20 text-green-300 border-green-400/50',
  pending: 'bg-yellow-400/20 text-yellow-200 border-yellow-400/60',
  expired: 'bg-red-500/20 text-red-300 border-red-400/50',
  failed: 'bg-red-800 text-red-50 border-red-600',
  free_trial: 'bg-blue-500/20 text-blue-300 border-blue-400/50',
  compensation: 'bg-[#2563EB]/20 text-blue-300 border-[#2563EB]/50',
  refunded: 'bg-slate-400/20 text-slate-200 border-slate-400/50',
  unknown: 'bg-slate-500/20 text-slate-200 border-slate-400/50',
};

const ICONS: Record<PaymentStatusKind, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>> = {
  paid: CheckCircle2,
  pending: Clock,
  expired: TimerOff,
  failed: XCircle,
  free_trial: Sparkles,
  compensation: Gift,
  refunded: RotateCcw,
  unknown: HelpCircle,
};

interface PaymentStatusBadgeProps {
  status?: unknown;
  /** Teks pengganti, misalnya "Menunggu Pembayaran" atau "Lunas / Aktif". */
  label?: unknown;
  /** dark untuk dashboard admin berlatar gelap. */
  variant?: string;
  className?: unknown;
}

export const PaymentStatusBadge: React.FC<PaymentStatusBadgeProps> = ({
  status,
  label,
  variant = 'light',
  className = '',
}) => {
  const kind = paymentStatusKind(status);
  const Icon = ICONS[kind];
  const colors = (typeof variant === 'string' && variant.normalize('NFKC').trim().toLowerCase() === 'dark') ? DARK[kind] : LIGHT[kind];
  // Label kosong/hanya spasi/format sebelumnya tampil badge kosong;
  // label non-string bisa crash render. Bersihkan + cap 80 code point,
  // kosong jatuh ke label bawaan status.
  const cleanLabel = (typeof label === 'string' ? label : '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const labelChars = [...cleanLabel];
  // Potongan diberi elipsis + title utuh, tidak diam-diam mengubah arti.
  const shownLabel = cleanLabel
    ? (labelChars.length > 80 ? `${labelChars.slice(0, 79).join('')}…` : cleanLabel)
    : (isEnglish() ? LABELS_EN[kind] : LABELS[kind]);
  const safeClassName = typeof className === 'string' ? className : '';
  return (
    <span
      title={cleanLabel && labelChars.length > 80 ? cleanLabel : undefined}
      className={`inline-flex max-w-full items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${colors} ${safeClassName}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{shownLabel}</span>
    </span>
  );
};
