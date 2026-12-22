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

// Angka admin bisa datang sebagai string JSON ("0", "49.000", "Rp 0,00",
// fullwidth hasil salin-tempel); boolean/null/""/array/objek bukan angka
// sah (Number(null) dan Number("") sama-sama 0, jangan dianggap gratis),
// dan hex/notasi ilmiah data rusak ("0x18", "1e3") tidak boleh jadi
// harga/durasi nyata. Selaras parser lane pricing.
const stripInvisible = (value: string): string =>
  value.normalize('NFKC').replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '');

const asFiniteNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let text = stripInvisible(value).trim().toLowerCase();
  text = text.replace(/^(?:rp\.?|idr)\s*/, '').replace(/\s*rupiah\.?$/, '').trim();
  if (!text) return null;
  const sign = text.startsWith('-') ? -1 : 1;
  if (text.startsWith('-') || text.startsWith('+')) text = text.slice(1).trim();
  let num: number | null = null;
  if (/^\d{1,3}(?:[. ]\d{3})+(?:,\d+)?$/.test(text)) {
    // Tergrup Indonesia: "49.000", "349.000,00", "49 000".
    num = Number(text.replace(/[. ]/g, '').replace(',', '.'));
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) {
    // Tergrup Inggris: "49,000", "349,000.00".
    num = Number(text.replace(/,/g, ''));
  } else if (/^\d+(?:[.,]\d+)?$/.test(text)) {
    // Desimal polos, koma Indonesia diterima: "1,5" hari, "0,5" jam.
    num = Number(text.replace(',', '.'));
  }
  return num !== null && Number.isFinite(num) ? sign * num : null;
};

// Boolean admin bentuk string/angka ("false"/0/"nonaktif") sebelumnya
// truthy di cek `=== false`, jadi trial yang dimatikan admin tetap
// dijanjikan strip. Nilai tak dikenal = null (fail-closed: tanpa klaim),
// selaras normalisasi lane pricing.
const asPlanBool = (value: unknown): boolean | null => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : null;
  if (typeof value !== 'string') return null;
  const text = stripInvisible(value).trim().toLowerCase().replace(/[-_]+/g, ' ');
  if (!text) return null;
  if (/^0+$/.test(text)) return false;
  if (/^0*1$/.test(text)) return true;
  if (['true', 'yes', 'on', 'ya', 'aktif', 'active', 'enabled', 'published', 'live', 'terbit', 'tersedia'].includes(text)) return true;
  if (['false', 'no', 'off', 'tidak', 'nonaktif', 'tidak aktif', 'inactive', 'disabled', 'suspended', 'draft', 'archived', 'pending', 'hidden', 'habis', 'sold out', 'tidak tersedia'].includes(text)) return false;
  return null;
};

// Id bawaan berkapital/zero-width/fullwidth ("Free_Trial\u200b") adalah
// paket yang sama, selaras findPlanById lane pricing; tanpa ini klaim
// trial hilang diam-diam dari strip walau Pricing menampilkannya.
const isFreeTrialId = (value: unknown): boolean =>
  typeof value === 'string' && stripInvisible(value).trim().toLowerCase() === 'free_trial';

/**
 * Klaim uji coba di strip publik harus ikut data admin/Supabase realtime
 * (sumber yang sama dengan Pricing/Register/Checkout), bukan hardcode
 * "gratis 24 jam": admin menonaktifkan trial, mengubah durasi, memberi
 * harga, atau kuota habis -> strip tidak lagi menjanjikan yang tidak ada.
 * Mengembalikan null bila trial tidak boleh dijanjikan.
 */
const trialClaim = (lang: string): string | null => {
  const trial = SUBSCRIPTION_PLANS.find((plan) => isFreeTrialId(plan.id));
  if (!trial) return null;
  if (asFiniteNumber(trial.price) !== 0) return null;
  // Absen = bawaan aktif; bentuk string/angka nonaktif dan nilai tak
  // dikenal tidak boleh dijanjikan (fail-closed).
  for (const flag of [trial.isActive, trial.available]) {
    if (flag === undefined || flag === null || flag === '') continue;
    if (asPlanBool(flag) !== true) return null;
  }
  // Sisa kuota: remainingQuota eksplisit menang; baris fallback sebelum
  // sync bisa hanya membawa quota/sold/reserved, jadi hitung turunannya
  // agar kuota habis tidak tetap dijanjikan. Kuota null = tanpa batas.
  let remaining = asFiniteNumber(trial.remainingQuota);
  if (remaining === null && trial.quota !== null && trial.quota !== undefined) {
    const quota = asFiniteNumber(trial.quota);
    if (quota === null) return null;
    const sold = asFiniteNumber(trial.soldCount) ?? 0;
    const reserved = asFiniteNumber(trial.reservedCount) ?? 0;
    remaining = quota - Math.max(0, sold) - Math.max(0, reserved);
  }
  if (remaining !== null && remaining < 1) return null;

  const hoursRaw = asFiniteNumber(trial.durationHours);
  const daysRaw = asFiniteNumber(trial.durationDays);
  const hours = hoursRaw !== null && hoursRaw > 0
    ? hoursRaw
    : daysRaw !== null && daysRaw > 0
      ? daysRaw * 24
      : null;
  // Durasi mustahil (>366 hari) data rusak, jangan dijanjikan.
  if (hours === null || hours > 366 * 24) return null;

  // Jangan membulatkan naik: trial 1,5 jam sebelumnya dijanjikan "2 jam"
  // dan 47,6 jam jadi "2 hari". Potong ke menit penuh, lalu format
  // presisi selaras label Pricing (pecahan <2 jam = menit).
  const totalMinutes = Math.floor(hours * 60);
  if (totalMinutes < 1) return null;
  const trimDecimal = (value: number, separator: string): string =>
    (Math.floor(value * 100) / 100).toFixed(2).replace(/\.?0+$/, '').replace('.', separator);
  if (lang === 'en') {
    const duration = totalMinutes % (24 * 60) === 0 && totalMinutes !== 24 * 60
      ? `${totalMinutes / (24 * 60)}-day`
      : totalMinutes < 120
        ? `${totalMinutes}-minute`
        : `${trimDecimal(totalMinutes / 60, '.')}-hour`;
    return `Free ${duration} trial, no credit card needed`;
  }
  const duration = totalMinutes % (24 * 60) === 0 && totalMinutes !== 24 * 60
    ? `${totalMinutes / (24 * 60)} hari`
    : totalMinutes < 120
      ? `${totalMinutes} menit`
      : `${trimDecimal(totalMinutes / 60, ',')} jam`;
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
      className="running-text relative border-b border-blue-100 bg-[#EFF6FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]"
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
