import React, { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useLanguage } from '../i18n';
import { SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from '../utils/subscription';

const ITEMS_BEFORE_TRIAL_ID = [
  'Tinggalkan spreadsheet yang rumit dan aplikasi berat yang penuh iklan. Beralihlah ke Portal Uang yang ringan dan rapi',
];

const ITEMS_AFTER_TRIAL_ID = [
  'Catat pemasukan, pengeluaran, dan anggaran dengan bahasa awam',
  'Kirim foto struk lewat bot Telegram, lalu konfirmasi dulu sebelum transaksi tersimpan',
  'Peringatan anggaran agar belanjamu tidak melewati rencana',
  'Program afiliasi: komisi berulang 30% selama pengguna yang kamu ajak masih memperpanjang langganan',
  'Uang tenang, keputusan jelas',
];

const ITEMS_BEFORE_TRIAL_EN = [
  'Leave complicated spreadsheets and heavy, ad-filled apps behind. Switch to Portal Uang, a light and tidy alternative',
];

const ITEMS_AFTER_TRIAL_EN = [
  'Track income, spending, and budgets in plain language',
  'Send a receipt photo through the Telegram bot and confirm it before the transaction is saved',
  'Budget warnings so spending stays within plan',
  'Affiliate program: earn a recurring 30% commission whenever someone you invite renews',
  'Calm money, clear decisions',
];

// Angka admin bisa datang sebagai string JSON ("0"); boolean/null/"" bukan
// angka sah (Number(null) dan Number("") sama-sama 0, jangan dianggap gratis).
const asFiniteNumber = (value: unknown): number | null => {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

/**
 * Klaim uji coba di strip publik harus ikut data admin/Supabase realtime
 * (sumber yang sama dengan Pricing/Register/Checkout), bukan hardcode
 * "gratis 24 jam": admin menonaktifkan trial, mengubah durasi, memberi
 * harga, atau kuota habis -> strip tidak lagi menjanjikan yang tidak ada.
 * Mengembalikan null bila trial tidak boleh dijanjikan.
 */
const trialClaim = (lang: string): string | null => {
  const trial = SUBSCRIPTION_PLANS.find((plan) => plan.id === 'free_trial');
  if (!trial) return null;
  if (asFiniteNumber(trial.price) !== 0) return null;
  if (trial.isActive === false || trial.available === false) return null;
  const remaining = asFiniteNumber(trial.remainingQuota);
  if (remaining !== null && remaining < 1) return null;

  const hoursRaw = asFiniteNumber(trial.durationHours);
  const daysRaw = asFiniteNumber(trial.durationDays);
  const hours = hoursRaw !== null && hoursRaw > 0
    ? hoursRaw
    : daysRaw !== null && daysRaw > 0
      ? daysRaw * 24
      : null;
  if (hours === null) return null;

  const roundedHours = Math.round(hours);
  if (lang === 'en') {
    const duration = roundedHours !== 24 && roundedHours % 24 === 0
      ? `${roundedHours / 24}-day`
      : `${roundedHours}-hour`;
    return `Free ${duration} trial, no credit card needed`;
  }
  const duration = roundedHours !== 24 && roundedHours % 24 === 0
    ? `${roundedHours / 24} hari`
    : `${roundedHours} jam`;
  return `Uji coba gratis ${duration}, tanpa kartu kredit`;
};

/**
 * Running text strip for the front page, directly below the header.
 * Pauses on hover, focus, and touch; static for reduced-motion users.
 * Tombol jeda/lanjut 44px: di HP pause :active hanya selama jari menempel,
 * jadi tanpa tombol teks berjalan tidak bisa dihentikan untuk dibaca.
 */
export const RunningText: React.FC = () => {
  const { lang } = useLanguage();
  // Re-render saat sync /api/pricing admin selesai/berubah (polling 10 detik).
  useSubscriptionPlansVersion();
  const [paused, setPaused] = useState(false);

  const claim = trialClaim(lang);
  const items = lang === 'en'
    ? [...ITEMS_BEFORE_TRIAL_EN, ...(claim ? [claim] : []), ...ITEMS_AFTER_TRIAL_EN]
    : [...ITEMS_BEFORE_TRIAL_ID, ...(claim ? [claim] : []), ...ITEMS_AFTER_TRIAL_ID];

  const highlight = (item: string) => {
    const parts = item.split(/(spreadsheet yang rumit|spreadsheet rumit|aplikasi berat yang penuh iklan|aplikasi berat penuh iklan|Portal Uang|complicated spreadsheets|heavy, ad-filled apps)/gi);
    return parts.map((part, i) => {
      const lower = part.toLowerCase();
      if (lower === 'spreadsheet yang rumit' || lower === 'spreadsheet rumit' || lower === 'complicated spreadsheets') {
        return (
          <mark
            key={i}
            className="whitespace-nowrap rounded px-1.5 py-0 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
            style={{ backgroundColor: '#065F46', color: '#FFFFFF' }}
          >
            {part}
          </mark>
        );
      }
      if (lower === 'aplikasi berat yang penuh iklan' || lower === 'aplikasi berat penuh iklan' || lower === 'heavy, ad-filled apps') {
        return (
          <mark
            key={i}
            className="whitespace-nowrap rounded px-1.5 py-0 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
            style={{ backgroundColor: '#D50000', color: '#FFFFFF' }}
          >
            {part}
          </mark>
        );
      }
      if (lower === 'portal uang') {
        return (
          <mark
            key={i}
            className="whitespace-nowrap rounded px-1.5 py-0 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
            style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
          >
            {part}
          </mark>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  const renderItems = (hidden: boolean) => (
    <ul
      aria-hidden={hidden || undefined}
      className="flex shrink-0 items-center"
    >
      {items.map((item) => (
        <li
          key={item}
          className="flex items-center whitespace-nowrap text-[13px] font-medium text-slate-700"
        >
          <span className="px-4">{highlight(item)}</span>
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" />
        </li>
      ))}
    </ul>
  );

  return (
    <div
      role="region"
      aria-label={lang === 'en' ? 'Portal Uang highlights' : 'Sorotan Portal Uang'}
      className="running-text relative border-b border-blue-100 bg-[#EFF6FF]"
      tabIndex={0}
    >
      <div
        className="running-text-track flex w-max"
        style={paused ? { animationPlayState: 'paused' } : undefined}
      >
        {renderItems(false)}
        {renderItems(true)}
      </div>
      <button
        type="button"
        onClick={() => setPaused((value) => !value)}
        aria-pressed={paused}
        aria-label={paused
          ? (lang === 'en' ? 'Resume highlights' : 'Lanjutkan sorotan')
          : (lang === 'en' ? 'Pause highlights' : 'Jeda sorotan')}
        title={paused
          ? (lang === 'en' ? 'Resume' : 'Lanjutkan')
          : (lang === 'en' ? 'Pause' : 'Jeda')}
        className="absolute right-1.5 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-blue-100 bg-white/90 text-[#1D4ED8] shadow-sm transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
      >
        {paused
          ? <Play aria-hidden="true" className="h-4 w-4" />
          : <Pause aria-hidden="true" className="h-4 w-4" />}
      </button>
    </div>
  );
};
