import React from 'react';
import {
  Briefcase, Home, Zap, ShoppingCart, Shield, Car, UtensilsCrossed, Coffee,
  Bus, Fuel, HeartPulse, GraduationCap, Gift, Plane, Wifi, Smartphone,
  ShoppingBag, Baby, PawPrint, Dumbbell, Film, Music, Wrench, Landmark,
  Wallet, CreditCard, PiggyBank, TrendingUp, Banknote, ReceiptText,
  HandCoins, Building2, CircleDollarSign,
} from 'lucide-react';

/* Teks data rusak/salin-tempel: hanya string, NFKC (fullwidth -> ASCII),
   karakter format/bidi/kontrol dibuang, cap per code point. Nama objek/angka
   dari payload korup tidak crash render alt/title. */
const FORMAT_RE = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]/g;
function cleanText(value: unknown, cap = 120): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFKC').replace(FORMAT_RE, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...cleaned].slice(0, cap).join('');
}

/* Logo merek bank/minimarket/e-wallet lokal (SVG di public/assets/brands,
   digambar menyerupai identitas perusahaan: nama, warna merek, bentuk khas).
   Tidak ada hotlink eksternal. */
const BANK_BADGES: Array<[RegExp, string]> = [
  [/\bbca\b/i, 'bca'], [/\bbri\b/i, 'bri'], [/\bbni\b/i, 'bni'],
  [/mandiri/i, 'mandiri'], [/cimb/i, 'cimb'], [/permata/i, 'permata'],
  [/danamon/i, 'danamon'], [/maybank/i, 'maybank'], [/\bbsi\b|bank syariah indonesia/i, 'bsi'],
  [/jenius/i, 'jenius'], [/\bdana\b/i, 'dana'], [/\bovo\b/i, 'ovo'],
  [/gopay|go-pay/i, 'gopay'], [/shopeepay|shopee/i, 'shopeepay'],
  [/linkaja|link aja/i, 'linkaja'], [/kredivo/i, 'kredivo'],
  [/indodana/i, 'indodana'], [/atome/i, 'atome'],
  [/alfamart/i, 'alfamart'], [/indomaret/i, 'indomaret'],
  [/\bbnc\b|neo commerce/i, 'bnc'], [/artha graha/i, 'artha'],
  [/sampoerna/i, 'sampoerna'], [/atm bersama/i, 'atmb'], [/\bjago\b/i, 'jago'],
  [/\bbtn\b|tabungan negara/i, 'btn'], [/ocbc|nisp/i, 'ocbc'],
  [/bank mega|\bmega\b/i, 'mega'], [/panin/i, 'panin'], [/\bbjb\b|jabar banten/i, 'bjb'],
  [/bank jatim|jatim/i, 'jatim'], [/btpn|smbc indonesia/i, 'btpn'], [/\bsmbc\b/i, 'smbc'],
  [/\buob\b/i, 'uob'], [/hsbc/i, 'hsbc'], [/\bdbs\b/i, 'dbs'], [/muamalat/i, 'muamalat'],
  [/seabank|sea bank/i, 'seabank'], [/\bblu\b/i, 'blu'], [/\ballo\b|allo bank/i, 'allo'],
  [/aladin/i, 'aladin'], [/\bamar\b/i, 'amar'], [/superbank/i, 'superbank'],
  [/\bkrom\b/i, 'krom'], [/line bank/i, 'linebank'], [/doku/i, 'doku'],
  [/\bflip\b/i, 'flip'], [/sakuku/i, 'sakuku'], [/i\.saku|isaku/i, 'isaku'],
  [/pospay|pos pay/i, 'pospay'], [/lawson/i, 'lawson'], [/circle k/i, 'circlek'],
  [/familymart|family mart/i, 'familymart'], [/super indo/i, 'superindo'],
  [/hypermart/i, 'hypermart'], [/transmart/i, 'transmart'], [/lotte/i, 'lottemart'],
  [/aeon/i, 'aeon'], [/matahari/i, 'matahari'], [/ramayana/i, 'ramayana'],
  [/adira/i, 'adira'], [/\bbfi\b/i, 'bfi'], [/mayapada/i, 'mayapada'],
  [/woori|saudara/i, 'woori'], [/ganesha/i, 'ganesha'], [/victoria/i, 'victoria'],
  [/maspion/i, 'maspion'], [/nobu/i, 'nobu'], [/bank raya|\bagro\b/i, 'bankraya'],
  [/kb bank|bukopin/i, 'kbbank'], [/mnc bank/i, 'mncbank'], [/j ?trust/i, 'jtrust'],
  [/shinhan/i, 'shinhan'], [/ctbc/i, 'ctbc'], [/\banz\b/i, 'anz'],
  [/standard chartered|stanchart/i, 'stanchart'], [/citibank|\bciti\b/i, 'citi'],
  [/commonwealth|commbank/i, 'commonwealth'], [/rabobank/i, 'rabobank'],
  [/resona/i, 'resona'], [/mizuho/i, 'mizuho'], [/pegadaian/i, 'pegadaian'],
  [/\btring\b/i, 'tring'], [/astrapay|astra pay/i, 'astrapay'], [/paytren/i, 'paytren'],
  [/alfamidi/i, 'alfamidi'],
];

export function bankBadgeSrc(name?: string): string | null {
  const clean = cleanText(name);
  if (!clean) return null;
  const hit = BANK_BADGES.find(([re]) => re.test(clean));
  return hit ? `/assets/brands/${hit[1]}.svg` : null;
}

export const BankBadge: React.FC<{ name?: string; className?: string }> = ({ name, className = 'h-6 w-auto' }) => {
  const src = bankBadgeSrc(name);
  const [errorSrc, setErrorSrc] = React.useState<string | null>(null);
  if (!src || errorSrc === src) return null;
  return <img src={src} alt={cleanText(name) || 'Bank'} className={`${className} rounded-md object-contain bg-white`} loading="lazy" onError={() => setErrorSrc(src)} />;
};

/* Icon kategori/subkategori relevan dari kata kunci nama kategori. */
const CATEGORY_ICONS: Array<[RegExp, React.ElementType, string]> = [
  [/gaji|pemasukan|pendapatan|bonus|\bthr\b|usaha|bisnis|freelance/i, Briefcase, 'bg-emerald-50 text-emerald-600'],
  [/makan|kuliner|resto|warteg|jajan/i, UtensilsCrossed, 'bg-orange-50 text-orange-600'],
  [/kopi|kafe|cafe/i, Coffee, 'bg-amber-50 text-amber-700'],
  [/sewa|kontrakan|tempat tinggal|rumah|kpr/i, Home, 'bg-amber-50 text-amber-600'],
  [/listrik|\bair\b|\bpln\b|\bpdam\b|\bgas\b/i, Zap, 'bg-yellow-50 text-yellow-600'],
  [/belanja|dapur|sembako|supermarket|minimarket|grocer/i, ShoppingCart, 'bg-sky-50 text-sky-600'],
  [/transport|ojek|grab|gojek|kereta|\bbus\b|\btol\b|parkir/i, Bus, 'bg-indigo-50 text-indigo-600'],
  [/bensin|bbm|spbu|pertamina/i, Fuel, 'bg-rose-50 text-rose-600'],
  [/kesehatan|obat|dokter|rumah sakit|\brs\b|\bbpjs\b|klinik/i, HeartPulse, 'bg-rose-50 text-rose-600'],
  [/pendidikan|sekolah|kuliah|kursus|buku/i, GraduationCap, 'bg-violet-50 text-violet-600'],
  [/hadiah|kado|donasi|zakat|sedekah|amal/i, Gift, 'bg-pink-50 text-pink-600'],
  [/liburan|travel|tiket|hotel|pesawat/i, Plane, 'bg-blue-50 text-[#2563EB]'],
  [/internet|wifi|indihome/i, Wifi, 'bg-blue-50 text-blue-600'],
  [/pulsa|paket data|telepon|\bhp\b|ponsel/i, Smartphone, 'bg-blue-50 text-blue-600'],
  [/pakaian|fashion|baju|sepatu/i, ShoppingBag, 'bg-fuchsia-50 text-fuchsia-600'],
  [/anak|bayi|susu|popok/i, Baby, 'bg-pink-50 text-pink-600'],
  [/hewan|kucing|anjing|\bpet\b/i, PawPrint, 'bg-amber-50 text-amber-600'],
  [/olahraga|gym|fitness/i, Dumbbell, 'bg-lime-50 text-lime-700'],
  [/hiburan|film|bioskop|netflix|game/i, Film, 'bg-purple-50 text-purple-600'],
  [/musik|spotify|konser/i, Music, 'bg-purple-50 text-purple-600'],
  [/servis|perbaikan|bengkel|renovasi/i, Wrench, 'bg-slate-100 text-slate-600'],
  [/kendaraan|motor|mobil|cicilan/i, Car, 'bg-slate-100 text-slate-700'],
  [/darurat|asuransi|proteksi/i, Shield, 'bg-teal-50 text-teal-600'],
  [/tabungan|sinking|investasi|saham|reksadana|emas/i, PiggyBank, 'bg-emerald-50 text-emerald-600'],
  [/utang|hutang|pinjaman|kredit|paylater|tagihan/i, HandCoins, 'bg-rose-50 text-rose-600'],
  [/pajak/i, Landmark, 'bg-slate-100 text-slate-700'],
];

export const CategoryIcon: React.FC<{ category?: string; group?: string; size?: 'sm' | 'md' }> = ({ category, group, size = 'md' }) => {
  const text = `${cleanText(group)} ${cleanText(category)}`;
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

/* Icon rekening/utang: badge bank bila nama cocok, selain itu icon jenisnya. */
export const AccountIcon: React.FC<{ name?: string; type?: string; category?: string }> = ({ name, type, category }) => {
  const src = bankBadgeSrc(name);
  const [errorSrc, setErrorSrc] = React.useState<string | null>(null);
  if (src && errorSrc !== src) {
    return (
      <span className="h-10 min-w-10 px-1.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
        <img src={src} alt={cleanText(name) || 'Bank'} className="h-6 w-auto max-w-[64px] object-contain" loading="lazy" onError={() => setErrorSrc(src)} />
      </span>
    );
  }
  const kind = cleanText(type, 40).toLowerCase().replace(/[\s-]+/g, '_');
  const isDebt = cleanText(category, 40).toLowerCase() === 'liability';
  const Icon = isDebt
    ? kind === 'mortgage' ? Building2 : kind === 'auto_loan' ? Car : kind === 'student_loan' ? GraduationCap : CreditCard
    : kind === 'cash' ? Banknote : kind === 'investment' ? TrendingUp : kind === 'savings' ? PiggyBank : Wallet;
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

/* Logo perusahaan emiten saham lokal (SVG public/assets/brands) untuk ticker
   yang dikenal; ticker lain memakai badge kode ticker warna netral. */
const TICKER_BRANDS: Record<string, string> = {
  BBCA: 'bca', BBRI: 'bri', BMRI: 'mandiri', BBNI: 'bni', BRIS: 'bsi',
  TLKM: 'telkom', ASII: 'astra', GOTO: 'goto', BUKA: 'bukalapak',
  UNVR: 'unilever', ICBP: 'indofood', INDF: 'indofood', MYOR: 'mayora',
  ANTM: 'antam', ARTO: 'jago', AMRT: 'alfamart', MIDI: 'alfamidi',
  HMSP: 'sampoerna-hm', GGRM: 'gudanggaram', KLBF: 'kalbe', CPIN: 'charoen',
  JPFA: 'jpfa', SMGR: 'sig', INTP: 'indocement', ADRO: 'adaro',
  PTBA: 'bukitasam', PGAS: 'pgn', JSMR: 'jasamarga', WIKA: 'wika',
  PTPP: 'ptpp', EXCL: 'xl', ISAT: 'indosat', FREN: 'smartfren',
  ACES: 'ace', MAPI: 'mapi', ERAA: 'erajaya', UNTR: 'unitedtractors',
  AUTO: 'astra', BRPT: 'barito', TPIA: 'chandraasri', MDKA: 'merdeka',
  INCO: 'vale', DANA: 'dana',
  BNGA: 'cimb', BNLI: 'permata', BDMN: 'danamon', BBYB: 'bnc', BBTN: 'btn',
  NISP: 'ocbc', MEGA: 'mega', PNBN: 'panin', BJBR: 'bjb', BJTM: 'jatim',
  BTPN: 'btpn', MAYA: 'mayapada', SDRA: 'woori', BGTG: 'ganesha', BVIC: 'victoria',
  BMAS: 'maspion', DNAR: 'nobu', AGRO: 'bankraya', BBKP: 'kbbank', BABP: 'mncbank',
  BCIC: 'jtrust', BBHI: 'allo', BANK: 'aladin', AMAR: 'amar', INPC: 'artha',
  EMTK: 'emtek', SCMA: 'scma', MNCN: 'mnc', BMTR: 'mnc', BELI: 'blibli',
  HRUM: 'harum', ITMG: 'itmg', MEDC: 'medco', AKRA: 'akra', AMMN: 'amman',
  BUMI: 'bumi', BYAN: 'bayan', DSSA: 'dssa', DCII: 'dci', MLPT: 'metrodata',
  MTDL: 'metrodata', CMRY: 'cimory', ULTJ: 'ultrajaya', SIDO: 'sido',
  KAEF: 'kimiafarma', TSPC: 'tempo', SILO: 'siloam', MIKA: 'mitrakeluarga',
  PWON: 'pakuwon', BSDE: 'bsdcity', CTRA: 'ciputra', SMRA: 'summarecon',
  ASRI: 'alamsutera', LPKR: 'lippo', ADHI: 'adhikarya', TINS: 'timah',
  HRTA: 'hartadinata', NCKL: 'trimegah', MBMA: 'mbma', BREN: 'baritorenewables',
  AALI: 'astraagro', SSMS: 'ssms', DSNG: 'dsng', SIMP: 'simp', TAPG: 'tapg',
  SMMA: 'sinarmas', GOOD: 'garudafood', ROTI: 'sariroti', CLEO: 'cleo',
  ADMF: 'adira', BFIN: 'bfi', LPPF: 'matahari', RALS: 'ramayana',
  AADI: 'adaro', CUAN: 'barito', ESSA: 'medco', ELSA: 'medco',
  LSIP: 'simp', ANJT: 'astraagro', SGRO: 'ssms', TBLA: 'simp',
  WTON: 'wika', SSIA: 'ciputra', KIJA: 'lippo', BKSL: 'sinarmas',
  DILD: 'ciputra', PPRO: 'ptpp', WSKT: 'wika', TOTL: 'ptpp',
  FILM: 'mnc', NFCX: 'doku', MCAS: 'mnc', ARKA: 'emtek',
  HEAL: 'siloam', SAME: 'siloam', PRDA: 'mitrakeluarga',
  INAF: 'kimiafarma', DVLA: 'tempo', PEHA: 'kimiafarma',
  GEMS: 'sinarmas', KKGI: 'harum', DOID: 'bumi', DEWA: 'bumi',
  ENRG: 'medco', RAJA: 'medco', SGER: 'barito', WIFI: 'dci',
  ARCI: 'hartadinata', PSAB: 'hartadinata', MDKA2: 'merdeka',
};
export const TickerBadge: React.FC<{ ticker?: string; name?: string; size?: 'sm' | 'md' }> = ({ ticker, name, size = 'md' }) => {
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const code = cleanText(ticker, 20).replace(/\s+/g, '').replace(/\.JK$/i, '').toUpperCase();
  const cleanName = cleanText(name);
  const brand = TICKER_BRANDS[code];
  const box = size === 'sm' ? 'h-8 w-14' : 'h-11 w-[72px]';
  if (brand && errorCode !== code) {
    return (
      <span className={`${box} rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden`} title={code || cleanName}>
        <img src={`/assets/brands/${brand}.svg`} alt={cleanName || code} className="h-full w-full object-contain" loading="lazy" onError={() => setErrorCode(code)} />
      </span>
    );
  }
  const initials = code
    ? [...code].slice(0, 4).join('')
    : cleanName.replace(/^(PT|Beli|Jual)\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';
  const textSize = initials.length > 3 ? (size === 'sm' ? 'text-[10px]' : 'text-[11px]') : (size === 'sm' ? 'text-xs' : 'text-sm');
  return (
    <span
      className={`${box} ${textSize} rounded-xl bg-gradient-to-br from-slate-700 to-slate-900 text-white font-extrabold tracking-widest flex items-center justify-center shrink-0 ring-1 ring-slate-300/60 shadow-sm`}
      aria-label={code ? `Ticker ${code}` : cleanName || undefined}
      title={code || cleanName}
    >
      {initials}
    </span>
  );
};
