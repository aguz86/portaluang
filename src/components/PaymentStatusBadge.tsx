import React from 'react';
import { CheckCircle2, Clock, Gift, HelpCircle, RotateCcw, Sparkles, TimerOff, XCircle } from 'lucide-react';

/**
 * Badge status pembayaran bersama: warna sama di checkout/invoice,
 * riwayat pembayaran user, dan admin pembayaran.
 * - Lunas: hijau
 * - Menunggu: kuning
 * - Kedaluwarsa: merah
 * - Gagal: merah tua (teks putih)
 * Label bahasa Indonesia awam; mode EN diterjemahkan kamus i18n.
 */
export type PaymentStatusKind = 'paid' | 'pending' | 'expired' | 'failed' | 'free_trial' | 'compensation' | 'refunded' | 'unknown';

export function paymentStatusKind(status?: string | null): PaymentStatusKind {
  // Status salin-tempel/API: fullwidth, zero-width, spasi, dan tanda
  // hubung dinormalisasi ("free trial"/"free-trial" = FREE_TRIAL,
  // "awaiting transfer" = AWAITING_TRANSFER). Non-string = unknown,
  // bukan "[object Object]".
  const s = (typeof status === 'string' ? status : '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (['SUCCESS', 'PAID', 'LUNAS', 'SETTLEMENT', 'CAPTURE', 'APPROVED', 'DISETUJUI', 'AVAILABLE', 'TERSEDIA', 'CLEARED', 'TRANSFERRED', 'SUDAH_DITRANSFER'].includes(s)) return 'paid';
  if (['PENDING', 'MENUNGGU', 'WAITING', 'UNPAID', 'FLAGGED', 'DITINJAU', 'PROCESSING', 'DIPROSES', 'IN_PROGRESS', 'AWAITING_TRANSFER', 'TRANSFER_PENDING', 'MENUNGGU_TRANSFER'].includes(s)) return 'pending';
  if (['EXPIRED', 'KEDALUWARSA', 'KADALUARSA'].includes(s)) return 'expired';
  if (['FAILED', 'FAILURE', 'GAGAL', 'CANCELLED', 'CANCELED', 'DENY', 'REJECTED', 'DITOLAK', 'TRANSFER_FAILED', 'TRANSFER_GAGAL'].includes(s)) return 'failed';
  if (['FREE_TRIAL', 'TRIAL'].includes(s)) return 'free_trial';
  if (['COMPENSATION', 'KOMPENSASI'].includes(s)) return 'compensation';
  if (['REFUND', 'REFUNDED', 'PENGEMBALIAN', 'DIKEMBALIKAN', 'VOID', 'VOIDED', 'CHARGEBACK'].includes(s)) return 'refunded';
  return 'unknown';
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
  status?: string | null;
  /** Teks pengganti, misalnya "Menunggu Pembayaran" atau "Lunas / Aktif". */
  label?: string;
  /** dark untuk dashboard admin berlatar gelap. */
  variant?: 'light' | 'dark';
  className?: string;
}

export const PaymentStatusBadge: React.FC<PaymentStatusBadgeProps> = ({
  status,
  label,
  variant = 'light',
  className = '',
}) => {
  const kind = paymentStatusKind(status);
  const Icon = ICONS[kind];
  const colors = variant === 'dark' ? DARK[kind] : LIGHT[kind];
  // Label kosong/hanya spasi/format sebelumnya tampil badge kosong;
  // label non-string bisa crash render. Bersihkan + cap 80 code point,
  // kosong jatuh ke label bawaan status.
  const cleanLabel = (typeof label === 'string' ? label : '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const shownLabel = cleanLabel ? [...cleanLabel].slice(0, 80).join('') : LABELS[kind];
  const safeClassName = typeof className === 'string' ? className : '';
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${colors} ${safeClassName}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{shownLabel}</span>
    </span>
  );
};
