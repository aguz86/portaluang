import React from 'react';
import { useLanguage } from '../i18n';

const ITEMS_ID = [
  'Tinggalkan spreadsheet yang rumit dan aplikasi berat yang penuh iklan. Beralihlah ke Portal Uang yang ringan dan rapi',
  'Uji coba gratis 24 jam, tanpa kartu kredit',
  'Catat pemasukan, pengeluaran, dan anggaran dengan bahasa awam',
  'Kirim foto struk lewat bot Telegram, lalu konfirmasi dulu sebelum transaksi tersimpan',
  'Peringatan anggaran agar belanjamu tidak melewati rencana',
  'Program afiliasi: komisi berulang 30% selama pengguna yang kamu ajak masih memperpanjang langganan',
  'Uang tenang, keputusan jelas',
];

const ITEMS_EN = [
  'Leave complicated spreadsheets and heavy, ad-filled apps behind. Switch to Portal Uang, a light and tidy alternative',
  'Free 24-hour trial, no credit card needed',
  'Track income, spending, and budgets in plain language',
  'Send a receipt photo through the Telegram bot and confirm it before the transaction is saved',
  'Budget warnings so spending stays within plan',
  'Affiliate program: earn a recurring 30% commission whenever someone you invite renews',
  'Calm money, clear decisions',
];

/**
 * Running text strip for the front page, directly below the header.
 * Pauses on hover, focus, and touch; static for reduced-motion users.
 */
export const RunningText: React.FC = () => {
  const { lang } = useLanguage();
  const items = lang === 'en' ? ITEMS_EN : ITEMS_ID;

  const highlight = (item: string) => {
    const parts = item.split(/(spreadsheet yang rumit|spreadsheet rumit|aplikasi berat yang penuh iklan|aplikasi berat penuh iklan|Portal Uang|complicated spreadsheets|heavy, ad-filled apps)/gi);
    return parts.map((part, i) => {
      const lower = part.toLowerCase();
      if (lower === 'spreadsheet yang rumit' || lower === 'spreadsheet rumit' || lower === 'complicated spreadsheets') {
        return (
          <mark
            key={i}
            className="whitespace-nowrap rounded-md px-2 py-0.5 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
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
            className="whitespace-nowrap rounded-md px-2 py-0.5 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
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
            className="whitespace-nowrap rounded-md px-2 py-0.5 font-semibold [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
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
      className="running-text border-b border-blue-100 bg-[#EFF6FF]"
      tabIndex={0}
    >
      <div className="running-text-track flex w-max">
        {renderItems(false)}
        {renderItems(true)}
      </div>
    </div>
  );
};
