import React from 'react';
import {
  Briefcase, Home, Zap, ShoppingCart, Shield, Car, UtensilsCrossed, Coffee,
  Bus, Fuel, HeartPulse, GraduationCap, Gift, Plane, Wifi, Smartphone,
  ShoppingBag, Baby, PawPrint, Dumbbell, Film, Music, Wrench, Landmark,
  Wallet, CreditCard, PiggyBank, TrendingUp, Banknote, ReceiptText,
  HandCoins, Building2, CircleDollarSign,
} from 'lucide-react';

/* Badge bank/e-wallet lokal dari aset PNG pembayaran yang sudah ada di repo.
   Tidak ada hotlink eksternal. */
const BANK_BADGES: Array<[RegExp, string]> = [
  [/\bbca\b/i, 'bca'], [/\bbri\b/i, 'bri'], [/\bbni\b/i, 'bni'],
  [/mandiri/i, 'mandiri'], [/cimb/i, 'cimb'], [/permata/i, 'permata'],
  [/danamon/i, 'danamon'], [/maybank/i, 'maybank'], [/\bbsi\b|syariah/i, 'bsi'],
  [/jenius/i, 'jenius'], [/\bdana\b/i, 'dana'], [/\bovo\b/i, 'ovo'],
  [/gopay|go-pay/i, 'gopay'], [/shopeepay|shopee/i, 'shopeepay'],
  [/linkaja|link aja/i, 'linkaja'], [/kredivo/i, 'kredivo'],
  [/indodana/i, 'indodana'], [/atome/i, 'atome'],
  [/alfamart/i, 'alfamart'], [/indomaret/i, 'indomaret'],
  [/\bbnc\b|neo commerce/i, 'bnc'], [/artha graha/i, 'artha'],
  [/sampoerna/i, 'sampoerna'], [/atm bersama/i, 'atmb'],
];

export function bankBadgeSrc(name?: string): string | null {
  if (!name) return null;
  const hit = BANK_BADGES.find(([re]) => re.test(name));
  return hit ? `/assets/payment/${hit[1]}.png` : null;
}

export const BankBadge: React.FC<{ name?: string; className?: string }> = ({ name, className = 'h-6 w-auto' }) => {
  const src = bankBadgeSrc(name);
  if (!src) return null;
  return <img src={src} alt={name || 'Bank'} className={`${className} rounded-md object-contain bg-white`} loading="lazy" />;
};

/* Icon kategori/subkategori relevan dari kata kunci nama kategori. */
const CATEGORY_ICONS: Array<[RegExp, React.ElementType, string]> = [
  [/gaji|pemasukan|pendapatan|bonus|thr|usaha|bisnis|freelance/i, Briefcase, 'bg-emerald-50 text-emerald-600'],
  [/sewa|kontrakan|tempat tinggal|rumah|kpr/i, Home, 'bg-amber-50 text-amber-600'],
  [/listrik|air|pln|pdam|gas/i, Zap, 'bg-yellow-50 text-yellow-600'],
  [/belanja|dapur|sembako|supermarket|minimarket|grocer/i, ShoppingCart, 'bg-sky-50 text-sky-600'],
  [/makan|kuliner|resto|warteg|jajan/i, UtensilsCrossed, 'bg-orange-50 text-orange-600'],
  [/kopi|kafe|cafe/i, Coffee, 'bg-amber-50 text-amber-700'],
  [/transport|ojek|grab|gojek|kereta|bus|tol|parkir/i, Bus, 'bg-indigo-50 text-indigo-600'],
  [/bensin|bbm|spbu|pertamina/i, Fuel, 'bg-rose-50 text-rose-600'],
  [/kesehatan|obat|dokter|rs|bpjs|klinik/i, HeartPulse, 'bg-rose-50 text-rose-600'],
  [/pendidikan|sekolah|kuliah|kursus|buku/i, GraduationCap, 'bg-violet-50 text-violet-600'],
  [/hadiah|kado|donasi|zakat|sedekah|amal/i, Gift, 'bg-pink-50 text-pink-600'],
  [/liburan|travel|tiket|hotel|pesawat/i, Plane, 'bg-cyan-50 text-cyan-600'],
  [/internet|wifi|indihome/i, Wifi, 'bg-blue-50 text-blue-600'],
  [/pulsa|paket data|telepon|hp|handphone/i, Smartphone, 'bg-blue-50 text-blue-600'],
  [/pakaian|fashion|baju|sepatu/i, ShoppingBag, 'bg-fuchsia-50 text-fuchsia-600'],
  [/anak|bayi|susu|popok/i, Baby, 'bg-pink-50 text-pink-600'],
  [/hewan|kucing|anjing|pet/i, PawPrint, 'bg-amber-50 text-amber-600'],
  [/olahraga|gym|fitness/i, Dumbbell, 'bg-lime-50 text-lime-700'],
  [/hiburan|film|bioskop|netflix|game/i, Film, 'bg-purple-50 text-purple-600'],
  [/musik|spotify|konser/i, Music, 'bg-purple-50 text-purple-600'],
  [/servis|perbaikan|bengkel|renovasi/i, Wrench, 'bg-slate-100 text-slate-600'],
  [/kendaraan|motor|mobil|cicilan/i, Car, 'bg-slate-100 text-slate-700'],
  [/darurat|asuransi|proteksi/i, Shield, 'bg-teal-50 text-teal-600'],
  [/tabungan|sinking|investasi|saham|reksadana|emas/i, PiggyBank, 'bg-emerald-50 text-emerald-600'],
  [/hutang|pinjaman|kredit|paylater|tagihan/i, HandCoins, 'bg-rose-50 text-rose-600'],
  [/pajak/i, Landmark, 'bg-slate-100 text-slate-700'],
];

export const CategoryIcon: React.FC<{ category?: string; group?: string; size?: 'sm' | 'md' }> = ({ category, group, size = 'md' }) => {
  const text = `${group || ''} ${category || ''}`;
  const hit = CATEGORY_ICONS.find(([re]) => re.test(text));
  const Icon = hit ? hit[1] : ReceiptText;
  const tone = hit ? hit[2] : 'bg-slate-100 text-slate-600';
  const box = size === 'sm' ? 'w-8 h-8 rounded-xl' : 'w-10 h-10 rounded-2xl';
  return (
    <span className={`${box} ${tone} flex items-center justify-center shrink-0`} aria-hidden="true">
      <Icon className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
    </span>
  );
};

/* Icon rekening/hutang: badge bank bila nama cocok, selain itu icon jenisnya. */
export const AccountIcon: React.FC<{ name?: string; type?: string; category?: string }> = ({ name, type, category }) => {
  const src = bankBadgeSrc(name);
  if (src) {
    return (
      <span className="h-10 min-w-10 px-1.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
        <img src={src} alt={name || 'Bank'} className="h-6 w-auto max-w-[64px] object-contain" loading="lazy" />
      </span>
    );
  }
  const isDebt = category === 'liability';
  const Icon = isDebt
    ? type === 'mortgage' ? Building2 : type === 'auto_loan' ? Car : type === 'student_loan' ? GraduationCap : CreditCard
    : type === 'cash' ? Banknote : type === 'investment' ? TrendingUp : type === 'savings' ? PiggyBank : Wallet;
  const tone = isDebt ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-[#2563EB]';
  return (
    <span className={`w-10 h-10 rounded-2xl ${tone} flex items-center justify-center shrink-0`} aria-hidden="true">
      <Icon className="w-5 h-5" />
    </span>
  );
};

export const DebtIcon: React.FC<{ name?: string; type?: string }> = ({ name, type }) => (
  <AccountIcon name={name} type={type} category="liability" />
);

export { CircleDollarSign };

/* Badge ticker saham buatan sendiri (bukan logo resmi emiten): inisial ticker
   modern gaya fintech, warna konsisten per ticker, terbaca di ukuran kecil. */
const TICKER_TONES = [
  'from-blue-600 to-indigo-700', 'from-emerald-600 to-teal-700',
  'from-rose-600 to-red-700', 'from-amber-500 to-orange-600',
  'from-violet-600 to-purple-700', 'from-sky-600 to-cyan-700',
  'from-fuchsia-600 to-pink-700', 'from-slate-700 to-slate-900',
];
export const TickerBadge: React.FC<{ ticker?: string; name?: string; size?: 'sm' | 'md' }> = ({ ticker, name, size = 'md' }) => {
  const code = String(ticker || '').replace(/\.JK$/i, '').trim().toUpperCase();
  const initials = code
    ? code.slice(0, 4)
    : String(name || '?').replace(/^(PT|Beli|Jual)\s+/i, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  let hash = 0;
  for (const ch of initials) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const tone = TICKER_TONES[hash % TICKER_TONES.length];
  const box = size === 'sm' ? 'h-8 min-w-8 px-1.5 rounded-xl text-[10px]' : 'h-11 min-w-11 px-2 rounded-2xl text-xs';
  return (
    <span
      className={`${box} bg-gradient-to-br ${tone} text-white font-extrabold tracking-wide flex items-center justify-center shrink-0 shadow-sm ring-1 ring-white/40`}
      aria-label={code ? `Ticker ${code}` : name}
      title={code || name}
    >
      {initials}
    </span>
  );
};
