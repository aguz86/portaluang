import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { ActiveTab, ThemeMode, formatRupiah, Bill, Transaction, BudgetCategory, NotificationSettings } from '../types';
import { getUserProfile, getUserSubscription, getRemainingTimeDisplay } from '../utils/subscription';
import { CURATED_THEMES, normalizeThemeMode } from '../utils/theme';
import { LanguageToggle, useLanguage } from '../i18n';
import { BrandLogo } from './BrandLogo';
import {
  LayoutDashboard,
  Calculator,
  ReceiptText,
  CalendarDays,
  Target,
  CreditCard,
  TrendingUp,
  DollarSign,
  PieChart,
  BookOpen,
  Plus,
  Sparkles,
  Download,
  RotateCcw,
  Settings,
  User,
  Bell,
  AlertTriangle,
  Calendar,
  Info,
  X,
  Clock,
  Zap,
  Crown,
  Wallet,
  ChevronRight,
  BarChart3,
  Palette,
  LayoutGrid,
  Check,
  Home,
} from 'lucide-react';

// Alias type-ahead tema: shortName yang terlihat di sheet ("Brutal",
// "Sand") + sinonim ID, agar bisa diketik selain nama utuh EN.
const THEME_TYPEAHEAD_NAMES: Record<string, string> = {
  clean: 'Bersih|Putih|Utama|Rekomendasi|Recommended|Default|Bawaan|Light|Terang|Siang|Cerah|Bright|Day|Daylight|Ruang Lega|Mudah Dibaca|Readable|Spacious',
  neobrutalism: 'Brutal|Berani|Neo|Tegas|Light|Terang|Siang|Cerah|Bright|Day|Garis Tepi|Lega|Mudah Dibaca|Bold',
  fintech_light: 'Kabut|Abu|Mist|Biru Keabuan|Light|Terang|Siang|Cerah|Bright|Day|Tidak Menyilaukan|Lembut|Soft',
  wealth_elite: 'Hangat|Krem|Cream|Pasir|Light|Terang|Siang|Cerah|Bright|Day|Nyaman|Cozy',
  fintech_dark: 'Gelap|Hitam|Black|Biru Tua|Dongker|Dark|Malam|Night|Redup|Kontras Jelas',
  aurora_finance: 'Zamrud|Hijau|Green|Aurora|Dark|Gelap|Hitam|Black|Malam|Night|Redup|Tenang|Calm|Mudah Dibaca',
};

// Pola radio standar untuk grup pilihan tunggal (tema): satu Tab-stop
// (pilihan terpilih), panah/Home/End berpindah melingkar. Grup dengan
// data-manual-activation (popover tema yang menutup saat klik) hanya
// memindahkan fokus; Enter/Space yang memilih + menutup.
const handleRadioGroupKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  // Type-ahead huruf: lompat ke opsi berikutnya yang namanya diawali
  // huruf itu (mis. "m" -> Midnight/Merah Muda), melingkar. Space tetap
  // aktivasi tombol native, modifier tetap pintasan browser/OS.
  const altGraph = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
  // Komposisi IME (mis. memilih kandidat) tidak boleh dibajak panah/
  // Home/End: handler pulang utuh, buffer type-ahead tidak disentuh.
  // Safari/Android lama: komposisi IME dilaporkan sebagai key
  // 'Process'/keyCode 229 tanpa isComposing. Enter/Space konfirmasi
  // kandidat IME tidak boleh mengklik tombol native (return saja tidak
  // cukup: aktivasi Enter terjadi di keydown), dan Enter yang ditahan
  // (auto-repeat) tidak boleh mengklik berulang/membuka-tutup popover.
  const composing = e.nativeEvent.isComposing || e.key === 'Process' || e.nativeEvent.keyCode === 229;
  if (composing || (e.repeat && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'))) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') e.preventDefault();
    return;
  }
  // Tahan huruf = auto-repeat: satu lompatan saja, bukan siklus tema
  // berkedip + klik/persist berulang sampai tombol dilepas. Panah
  // yang ditahan tetap navigasi berulang seperti radio native.
  const key = ({ Spacebar: ' ', Esc: 'Escape', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown' } as Record<string, string>)[e.key] || e.key;
  const typeAhead = key.length === 1 && key !== ' ' && !e.repeat && (altGraph || (!e.altKey && !e.ctrlKey && !e.metaKey));
  if (!keys.includes(key) && !typeAhead) {
    // Aktivasi/keluar grup/Backspace membatalkan buffer: buka lagi popover tema
    // lalu ketik huruf tidak boleh menyambung buffer sebelum Enter.
    if (key === 'Enter' || key === ' ' || key === 'Escape' || key === 'Tab' || key === 'Backspace' || key === 'Delete') {
      const g = e.currentTarget.closest('[role="radiogroup"]') as HTMLElement | null;
      if (g) { delete g.dataset.typeAheadBuffer; delete g.dataset.typeAheadAt; delete g.dataset.typeAheadTarget; delete g.dataset.typeAheadTargetKey; }
    }
    return;
  }
  // Jangan bajak pintasan browser/OS: modifier+panah/Home/End bukan
  // navigasi radio (Shift+huruf tetap type-ahead huruf kapital;
  // AltGr yang menghasilkan huruf tercetak juga type-ahead, bukan pintasan).
  if (((e.altKey || e.ctrlKey || e.metaKey) && !(altGraph && typeAhead)) || (e.shiftKey && !typeAhead)) return;
  const group = e.currentTarget.closest('[role="radiogroup"]');
  if (!group) return;
  // Lewati opsi nonaktif/tersembunyi: fokus tidak boleh mendarat di
  // tombol yang tidak terlihat (mis. varian responsif yang disembunyikan).
  const items = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
    .filter((item) => !item.disabled && item.getClientRects().length > 0);
  const idx = items.indexOf(e.currentTarget);
  if (idx < 0 || items.length === 0) return;
  // Grid sadar baris + posisi visual: Atas/Bawah pindah ke baris
  // atas/bawah pada kolom yang pusat X-nya paling dekat (aksen
  // flex-wrap lebarnya beda-beda, indeks kolom saja bisa miring),
  // Kiri/Kanan urutan melingkar, Home/End ujung.
  const rectOf = new Map(items.map((item) => [item, item.getBoundingClientRect()]));
  const rows: HTMLButtonElement[][] = [];
  for (const item of items) {
    const r = rectOf.get(item)!;
    // Satu baris visual = rentang vertikal bertumpang-tindih >50% tinggi
    // terkecil (toleransi top saja pecah bila tinggi/align antar opsi beda).
    const row = rows.find((rw) => {
      const a = rectOf.get(rw[0])!;
      const overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
      return overlap > Math.min(a.height, r.height) / 2;
    });
    if (row) row.push(item); else rows.push([item]);
  }
  rows.sort((a, b) => rectOf.get(a[0])!.top - rectOf.get(b[0])!.top);
  let target: number;
  if (typeAhead) {
    // Buffer multi-huruf 800ms: "wa" -> Warm Sand, "em" -> Emerald.
    // Huruf sama berulang ("m","m") melingkar antar opsi berawalan m.
    const g = group as HTMLElement;
    const now = Date.now();
    // Normalisasi: huruf beraksen jadi huruf dasar, spasi/tanda baca
    // dibuang — nama dua kata bisa diketik tanpa spasi ("warmsand",
    // "darkyellow", "slateblack") karena Space adalah aktivasi tombol.
    const normalize = (s: string) => s.normalize('NFKC').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l')
      .replace(/þ/g, 'th').replace(/ð/g, 'd').replace(/[^a-z0-9]/g, '');
    const typed = normalize(key);
    if (!typed) return; // tanda baca: bukan type-ahead, jangan racuni buffer
    // Buffer hanya sah bila fokus masih di opsi tujuan ketikan terakhir.
    // Pindah fokus via panah/klik mouse lalu ketik huruf = ketikan baru,
    // bukan sambungan buffer lama ("e" Emerald, klik Clean, "m" harus
    // ke Midnight, bukan tetap "em" di Emerald).
    // Awalan label ID+EN dibuang: mode EN aria-label Pengaturan menjadi
    // "Theme Clean..."/"Accent color Blue", tanpa ini semua opsi cocok
    // huruf t/a dan type-ahead EN selalu lompat ke opsi berikutnya.
    // Deskripsi sesudah titik pertama tidak ikut dicocokkan. Alias
    // data-typeahead-names (dipisah |) membuat nama EN/ID sama-sama
    // bisa diketik di mode bahasa mana pun (Pink/Rose, Indonesia).
    const namesOf = (item: HTMLButtonElement) => {
      const label = (item.getAttribute('aria-label') || item.textContent || '')
        .replace(/^[^:]*:\s*/, '').replace(/^(Tema|Theme|Warna aksen|Accent color)\s+/i, '').split('.')[0];
      // Kata kedua ikut bisa diketik: "sand"/"navy"/"mist"/"yellow"/
      // "black"/"muda" harus ketemu, bukan hanya awalan nama utuh
      // ("Warm Sand" hanya cocok "warm..." sebelum ini).
      const full = [label, ...(item.dataset.typeaheadNames || '').split('|')];
      return [...full, ...full.flatMap((n) => n.split(/\s+/))]
        .map(normalize).filter(Boolean);
    };
    // Indeks saja tidak cukup: opsi terlihat bisa berubah karena resize/
    // breakpoint <800ms, indeks sama lalu menunjuk opsi lain. Buffer hanya
    // sah bila identitas nama opsi saat ini sama dengan tujuan terakhir.
    const prev = now - Number(g.dataset.typeAheadAt || 0) < 800
      && Number(g.dataset.typeAheadTarget) === idx
      && (!g.dataset.typeAheadTargetKey || namesOf(e.currentTarget).includes(g.dataset.typeAheadTargetKey))
      ? (g.dataset.typeAheadBuffer || '') : '';
    let buffer = prev + typed;
    const findTarget = (needle: string, start: number) => {
      for (let step = start; step < start + items.length; step++) {
        const cand = (idx + step) % items.length;
        if (namesOf(items[cand]).some((n) => n.startsWith(needle))) return cand;
      }
      return -1;
    };
    const repeated = buffer.split('').every((c) => c === buffer[0]);
    // Multi-huruf mulai dari opsi saat ini (tetap di Warm saat "wa"
    // selesai diketik), satu huruf/repeat mulai dari opsi berikutnya.
    target = findTarget(repeated ? buffer[0] : buffer, repeated ? 1 : 0);
    if (target < 0 && buffer.length > 1 && !repeated) {
      // Salah ketik / awalan basi tidak boleh meracuni buffer: "x" lalu
      // "w" harus tetap sampai Warm, bukan buntu di "xw" sampai timeout.
      // Coba ulang sebagai ketikan baru dari huruf terakhir saja.
      target = findTarget(typed, 1);
      if (target >= 0) buffer = typed;
    }
    if (target < 0) {
      // Huruf tanpa padanan: buffer dibersihkan dan jangan
      // preventDefault, biar pintasan browser (quick-find) tetap jalan.
      delete g.dataset.typeAheadBuffer;
      delete g.dataset.typeAheadAt;
      delete g.dataset.typeAheadTarget;
      delete g.dataset.typeAheadTargetKey;
      return;
    }
    g.dataset.typeAheadBuffer = buffer;
    g.dataset.typeAheadAt = String(now);
    g.dataset.typeAheadTarget = String(target);
    g.dataset.typeAheadTargetKey = namesOf(items[target])[0] || '';
  } else if ((key === 'ArrowDown' || key === 'ArrowUp') && rows.length > 1) {
    const rowIdx = rows.findIndex((r) => r.includes(e.currentTarget));
    const src = rectOf.get(e.currentTarget)!;
    const centerX = src.left + src.width / 2;
    const nextRow = rows[(rowIdx + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length];
    // Target paling lurus di bawah/atas: celah horizontal antar rentang
    // opsi dulu (0 bila bertumpang-tindih), pusat X hanya penentu seri —
    // kartu lebar tidak kalah dari tombol sempit yang pusatnya kebetulan dekat.
    const score = (item: HTMLButtonElement) => {
      const r = rectOf.get(item)!;
      const gap = Math.max(0, Math.max(src.left, r.left) - Math.min(src.right, r.right));
      return gap * 10000 + Math.abs(r.left + r.width / 2 - centerX);
    };
    const nearest = nextRow.reduce((best, item) => (score(item) < score(best) ? item : best), nextRow[0]);
    target = items.indexOf(nearest);
  } else {
    target = key === 'Home' ? 0
      : key === 'End' ? items.length - 1
      : (key === 'ArrowRight' || key === 'ArrowDown')
        ? (idx + 1) % items.length
        : (idx - 1 + items.length) % items.length;
  }
  if (!typeAhead) {
    // Navigasi panah/Home/End membatalkan buffer: panah pergi lalu
    // kembali ke opsi sama <800ms tidak boleh menyambung buffer lama.
    const g = group as HTMLElement;
    delete g.dataset.typeAheadBuffer;
    delete g.dataset.typeAheadAt;
    delete g.dataset.typeAheadTarget;
    delete g.dataset.typeAheadTargetKey;
  }
  e.preventDefault();
  items[target].focus({ preventScroll: true });
  items[target].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
  // Opsi tujuan sudah terpilih (multi-huruf tetap di tempat/Home di
  // opsi aktif): fokus saja, jangan klik ulang yang memicu persist/
  // sync/event tema yang sama berulang kali.
  if (!(group as HTMLElement).dataset.manualActivation && items[target].getAttribute('aria-checked') !== 'true') items[target].click();
};

// Space mengaktifkan tombol native di keyup: bila komposisi IME masih
// berjalan saat Space dilepas, cegah klik tema/bahasa yang tidak disengaja.
const handleRadioGroupKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
  if ((e.key === ' ' || e.key === 'Spacebar') && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)) e.preventDefault();
};

interface NavbarProps {
  isStandalone?: boolean;
  themeMode: ThemeMode;
  setThemeMode: (theme: ThemeMode) => void;
  onOpenQuickAdd: () => void;
  onOpenAiAdvisor: () => void;
  onOpenBackupModal: () => void;
  onResetData: () => void;
  unassignedCash: number;
  hasDueBills?: boolean;
  isCloudSyncing?: boolean;
  bills?: Bill[];
  transactions?: Transaction[];
  budgetCategories?: BudgetCategory[];
  notificationSettings?: NotificationSettings;
  onOpenInstallModal?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  themeMode,
  setThemeMode,
  onOpenQuickAdd,
  onOpenAiAdvisor,
  onOpenBackupModal,
  onResetData,
  unassignedCash,
  hasDueBills = false,
  bills = [],
  transactions = [],
  budgetCategories = [],
  notificationSettings,
  onOpenInstallModal,
  isStandalone = false,
}) => {
  const location = useLocation();
  const { settings } = useGlobalSettings();
  const navigate = useNavigate();
  const currentPath = location.pathname;
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const notificationsButtonRef = useRef<HTMLButtonElement>(null);
  const sheetCloseRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const themeButtonRef = useRef<HTMLButtonElement>(null);

  const closeMobileSheet = (returnFocus = true) => {
    setIsMobileSheetOpen(false);
    if (returnFocus) requestAnimationFrame(() => moreButtonRef.current?.focus({ preventScroll: true }));
  };

  const normalizedTheme = normalizeThemeMode(themeMode);
  const currentTheme = CURATED_THEMES.find((theme) => theme.id === normalizedTheme) || CURATED_THEMES[0];
  const { t } = useLanguage();

  const [sub, setSub] = useState(() => getUserSubscription());
  const [profile, setProfile] = useState(() => getUserProfile());

  useEffect(() => {
    setSub(getUserSubscription());
    setProfile(getUserProfile());
    setIsMobileSheetOpen(false);
  }, [location.pathname]);

  const remaining = getRemainingTimeDisplay(sub.expiresAt);
  const firstName = (profile?.name || 'Member').trim().split(' ')[0] || 'Member';
  const initials = (profile?.name || 'PU').trim().slice(0, 2).toUpperCase();

  // Bottom sheet "Lainnya": Escape menutup, scroll latar terkunci,
  // fokus awal ke tombol tutup, dan sheet tertutup saat layar melebar ke desktop.
  useEffect(() => {
    if (!isMobileSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheetCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Escape saat komposisi IME = batalkan kandidat, bukan tutup sheet.
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' || e.key === 'Esc') closeMobileSheet();
    };
    const mq = window.matchMedia('(min-width: 1024px)');
    const onMq = () => { if (mq.matches) setIsMobileSheetOpen(false); };
    document.addEventListener('keydown', onKey);
    mq.addEventListener('change', onMq);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      mq.removeEventListener('change', onMq);
    };
  }, [isMobileSheetOpen]);

  // Dropdown tema/notifikasi: Escape menutup (backdrop-nya bukan modal,
  // jadi tidak boleh membajak Escape ModalBehavior).
  useEffect(() => {
    if (!isThemeMenuOpen && !isNotificationsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      e.preventDefault();
      if (isNotificationsOpen) {
        setIsNotificationsOpen(false);
        notificationsButtonRef.current?.focus({ preventScroll: true });
      } else if (isThemeMenuOpen) {
        setIsThemeMenuOpen(false);
        themeButtonRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isThemeMenuOpen, isNotificationsOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const notifications = React.useMemo(() => {
    const notifs: {
      id: number;
      title: string;
      desc: string;
      type: 'danger' | 'warning' | 'info';
      icon: React.ReactNode;
      time: string;
      path: string;
    }[] = [];
    const today = new Date();
    const reminderDays = notificationSettings?.dueReminderDays || 3;
    let notifId = 1;

    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    bills.forEach((bill) => {
      if (bill.isPaid) return;

      const due = new Date(today.getFullYear(), today.getMonth(), bill.dueDate);
      const diffTime = due.getTime() - todayMidnight.getTime();
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays <= reminderDays && diffDays >= 0) {
        notifs.push({
          id: notifId++,
          title: diffDays === 0 ? 'Jatuh Tempo Hari Ini' : 'Waktunya Bayar',
          desc: `Tagihan ${bill.name} sebesar Rp ${bill.amount.toLocaleString('id-ID')} jatuh tempo ${diffDays === 0 ? 'hari ini' : `dalam ${diffDays} hari`}.`,
          type: diffDays === 0 ? 'danger' : 'warning',
          icon: diffDays === 0 ? <AlertTriangle className="w-4 h-4 text-rose-600" /> : <Calendar className="w-4 h-4 text-amber-600" />,
          time: diffDays === 0 ? 'Hari ini' : `${diffDays} hari lagi`,
          path: '/app/bills',
        });
      } else if (diffDays < 0) {
        const lateDays = Math.abs(diffDays);
        notifs.push({
          id: notifId++,
          title: 'Tagihan Terlewat',
          desc: `Tagihan ${bill.name} sebesar Rp ${bill.amount.toLocaleString('id-ID')} telah lewat jatuh tempo (Telat ${lateDays} hari).`,
          type: 'danger',
          icon: <AlertTriangle className="w-4 h-4 text-rose-600" />,
          time: `Telat ${lateDays} hari`,
          path: '/app/bills',
        });
      }
    });

    budgetCategories.forEach((cat) => {
      if (cat.group === 'Pemasukan') return;
      const spent = transactions
        .filter((t) => (t.category === cat.name || t.category === cat.id) && t.type === 'expense')
        .reduce((sum, t) => sum + t.amount, 0);

      if (spent > cat.planned && cat.planned > 0) {
        notifs.push({
          id: notifId++,
          title: 'Anggaran Melebihi Batas',
          desc: `Kategori ${cat.name} telah mencapai ${Math.round((spent / cat.planned) * 100)}% dari rencana.`,
          type: 'danger',
          icon: <AlertTriangle className="w-4 h-4 text-rose-600" />,
          time: 'Bulan ini',
          path: '/app/budget',
        });
      }
    });

    if (remaining.isUrgent) {
      notifs.push({
        id: notifId++,
        title: 'Masa Aktif Paket',
        desc: `Paket ${sub.planName} tersisa ${remaining.text}. Perpanjang agar akses tetap lancar.`,
        type: 'info',
        icon: <Info className="w-4 h-4 text-blue-600" />,
        time: remaining.text,
        path: '/app/profile',
      });
    }

    return notifs;
  }, [bills, transactions, budgetCategories, notificationSettings, remaining.isUrgent, remaining.text, sub.planName]);

  const navSections: {
    title: string;
    items: { id: ActiveTab; path: string; label: string; icon: React.ReactNode }[];
  }[] = [
    {
      title: t('menu.main'),
      items: [
        { id: 'dashboard', path: '/app/dashboard', label: t('menu.home'), icon: <LayoutDashboard className="w-[18px] h-[18px]" /> },
        { id: 'transactions', path: '/app/transactions', label: t('menu.transactions'), icon: <ReceiptText className="w-[18px] h-[18px]" /> },
        { id: 'zero_based', path: '/app/budget', label: t('menu.budgetZero'), icon: <Calculator className="w-[18px] h-[18px]" /> },
        { id: 'accounts_debt', path: '/app/accounts', label: t('menu.walletDebt'), icon: <CreditCard className="w-[18px] h-[18px]" /> },
      ],
    },
    {
      title: t('menu.planning'),
      items: [
        { id: 'bills', path: '/app/bills', label: t('menu.billsCalendar'), icon: <CalendarDays className="w-[18px] h-[18px]" /> },
        { id: 'sinking_funds', path: '/app/goals', label: t('menu.savingsGoals'), icon: <Target className="w-[18px] h-[18px]" /> },
        { id: 'investments', path: '/app/investments', label: t('menu.investments'), icon: <TrendingUp className="w-[18px] h-[18px]" /> },
        { id: 'payday', path: '/app/payday', label: t('menu.paydayPlanner'), icon: <DollarSign className="w-[18px] h-[18px]" /> },
      ],
    },
    {
      title: t('menu.analytics'),
      items: [
        { id: 'net_worth', path: '/app/net-worth', label: t('menu.netWorth'), icon: <Wallet className="w-[18px] h-[18px]" /> },
        { id: 'reports', path: '/app/reports', label: t('menu.reportsFull'), icon: <PieChart className="w-[18px] h-[18px]" /> },
        { id: 'guide', path: '/app/guide', label: t('menu.guide'), icon: <BookOpen className="w-[18px] h-[18px]" /> },
        { id: 'settings', path: '/app/settings', label: t('menu.settings'), icon: <Settings className="w-[18px] h-[18px]" /> },
        { id: 'profile', path: '/app/profile', label: t('menu.profile'), icon: <User className="w-[18px] h-[18px]" /> },
      ],
    },
  ];

  const mobileSheetModules = [
    { path: '/app/reports', label: t('menu.reports'), icon: BarChart3, badge: false },
    { path: '/app/accounts', label: t('menu.wallet'), icon: CreditCard, badge: false },
    { path: '/app/bills', label: t('menu.bills'), icon: CalendarDays, badge: hasDueBills },
    { path: '/app/goals', label: t('menu.savings'), icon: Target, badge: false },
    { path: '/app/investments', label: t('menu.investments'), icon: TrendingUp, badge: false },
    { path: '/app/payday', label: t('menu.payday'), icon: DollarSign, badge: false },
    { path: '/app/net-worth', label: t('menu.netWorthShort'), icon: Wallet, badge: false },
    { path: '/app/guide', label: t('menu.guide'), icon: BookOpen, badge: false },
    { path: '/app/settings', label: t('menu.settings'), icon: Settings, badge: false },
    { path: '/app/profile', label: t('menu.profile'), icon: User, badge: false },
  ];

  const pageTitleMap: { prefix: string; title: string; subtitle: string }[] = [
    { prefix: '/app/dashboard', title: `${t('common.hello')}, ${firstName}`, subtitle: t('page.dashboardSub') },
    { prefix: '/app/transactions', title: t('page.transactions'), subtitle: t('page.transactionsSub') },
    { prefix: '/app/budget', title: t('page.budget'), subtitle: t('page.budgetSub') },
    { prefix: '/app/accounts', title: t('page.accounts'), subtitle: t('page.accountsSub') },
    { prefix: '/app/bills', title: t('menu.billsCalendar'), subtitle: t('page.billsSub') },
    { prefix: '/app/goals', title: t('page.goals'), subtitle: t('page.goalsSub') },
    { prefix: '/app/investments', title: t('page.investments'), subtitle: t('page.investmentsSub') },
    { prefix: '/app/payday', title: t('menu.paydayPlanner'), subtitle: t('page.paydaySub') },
    { prefix: '/app/net-worth', title: t('menu.netWorth'), subtitle: t('page.netWorthSub') },
    { prefix: '/app/reports', title: t('page.reports'), subtitle: t('page.reportsSub') },
    { prefix: '/app/guide', title: t('page.guide'), subtitle: t('page.guideSub') },
    { prefix: '/app/settings', title: t('page.settings'), subtitle: t('page.settingsSub') },
    { prefix: '/app/profile', title: t('page.profile'), subtitle: t('page.profileSub') },
  ];

  const activePageMeta = pageTitleMap.find((p) => currentPath.startsWith(p.prefix)) || pageTitleMap[0];

  const isBalancedZero = Math.abs(unassignedCash) < 1;
  const isPathActive = (path: string) => currentPath === path || currentPath.startsWith(`${path}/`);
  const isSheetModuleActive = mobileSheetModules.some((m) => isPathActive(m.path));

  return (
    <>
      {/* DESKTOP FIXED LEFT SIDEBAR */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white border-r border-slate-200/80 z-30 no-print">
        {/* Brand Header */}
        <div className="min-h-16 px-4 py-2 flex items-center justify-between border-b border-slate-100 shrink-0">
          <BrandLogo to="/app/dashboard" appName={settings.appName} />
        </div>

        {/* Navigation Links */}
        <nav aria-label={t('menu.allMenus')} className="flex-1 overflow-y-auto px-3 py-4 space-y-5 custom-scrollbar">
          {navSections.map((section) => (
            <div key={section.title}>
              <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {section.title}
              </div>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const isActive = isPathActive(item.path);
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                        isActive
                          ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                          : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={isActive ? 'text-[#2563EB]' : 'text-slate-400'}>{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'bills' && hasDueBills && (
                        <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" title={t('menu.dueBills')}><span className="sr-only">{t('menu.dueBills')}</span></span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Theme Quick-Select + Plan Card & Quick Add */}
        <div className="p-3.5 border-t border-slate-100 space-y-2.5 shrink-0 bg-slate-50/60">
          <Link
            to="/"
            className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200/80 text-slate-700 text-[13px] font-semibold hover:border-blue-300 hover:text-[#2563EB] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            <Home className="w-[18px] h-[18px] text-[#2563EB]" />
            <span>{t('menu.landing')}</span>
          </Link>
          {/* Quick 4-Mode Color Bar */}
          <div className="px-2.5 py-2 rounded-xl bg-white border border-slate-200/80 space-y-2">
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{t('menu.themeMode')}</span>
            </span>
            <div role="radiogroup" aria-label={t('menu.themeMode')} className="grid grid-cols-3 gap-1.5 w-full justify-items-center">
              {CURATED_THEMES.map((theme, themeIdx) => {
                const selected = normalizedTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setThemeMode(theme.id)}
                    title={`${theme.name} — ${theme.description}`}
                    aria-label={`${t('menu.themeMode')}: ${theme.name}. ${theme.description}`}
                    data-typeahead-names={THEME_TYPEAHEAD_NAMES[theme.id]}
                    role="radio"
                    aria-checked={selected} aria-posinset={themeIdx + 1} aria-setsize={CURATED_THEMES.length}
                    tabIndex={selected ? 0 : -1}
                    onKeyDown={handleRadioGroupKeyDown}
                            onKeyUp={handleRadioGroupKeyUp}
                    className={`w-11 h-11 shrink-0 rounded-full border transition-transform flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                      selected ? 'scale-110 ring-2 ring-[#2563EB] ring-offset-1' : 'hover:scale-105 border-slate-300'
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${theme.swatches.canvas} 50%, ${theme.swatches.accent} 50%)`,
                    }}
                  >
                    {selected && <span className="w-2 h-2 rounded-full bg-white border border-slate-900/50 shadow" />}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/app/profile')}
            aria-current={isPathActive('/app/profile') ? 'page' : undefined}
            className="w-full text-left p-3 rounded-2xl bg-white border border-slate-200/80 hover:border-blue-300 transition-colors flex items-center justify-between gap-2 group outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#2563EB]">
                {sub.planId === 'free_trial' ? (
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                ) : sub.planId === 'annual' ? (
                  <Crown className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{sub.planName}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                {t('menu.remaining')}: {remaining.text}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#2563EB] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 hover:bg-[#1D4ED8] text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-blue-600/20 transition-all active:scale-[0.98] whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>{t('menu.record')} {t('menu.transactions')}</span>
          </button>
        </div>
      </aside>

      {/* STICKY TOP BAR (Mobile + Desktop) */}
      <header className="sticky top-0 z-30 min-h-14 sm:min-h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 lg:pl-64 no-print">
        <div className="max-w-7xl mx-auto min-h-14 sm:min-h-16 py-2 px-3.5 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* Left: logo + nama + jargon (mobile/tablet), judul halaman di layar lebih lebar */}
          <div className="flex flex-1 basis-56 items-center gap-3 min-w-[min(100%,14rem)]">
            <BrandLogo to="/app/dashboard" appName={settings.appName} className="lg:hidden" hideTagline />
            <div className="min-w-0 flex-1 hidden sm:block">
              <h1 className="font-display font-bold text-base sm:text-lg text-slate-900 leading-tight [overflow-wrap:normal]">
                {activePageMeta.title}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-snug [overflow-wrap:normal]">
                {activePageMeta.subtitle}
              </p>
            </div>
          </div>

          {/* Right Controls */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {/* Ubah bahasa selalu tampil di header, termasuk mobile */}
            <LanguageToggle />
            {/* Zero-Based Pool Status */}
            <button
              onClick={() => navigate('/app/budget')}
              className={`hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums ${
                isBalancedZero
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100/70'
                  : unassignedCash > 0
                  ? 'bg-blue-50 border-blue-200 text-[#2563EB] hover:bg-blue-100/70'
                  : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100/70'
              }`}
              title="Status Anggaran Berbasis Nol"
            >
              <span className="font-mono font-bold">
                {unassignedCash > 0 ? `+${formatRupiah(unassignedCash)}` : formatRupiah(unassignedCash)}
              </span>
              <span className="hidden xl:inline font-medium opacity-80">
                {isBalancedZero ? '· Terbagi Habis' : unassignedCash > 0 ? '· Siap Alokasi' : '· Overbudget'}
              </span>
            </button>

            {/* AI Advisor Trigger */}
            <button
              onClick={onOpenAiAdvisor}
              className="min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#EFF6FF] hover:bg-blue-100/80 border border-blue-200/80 text-[#2563EB] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              title={`Tanya ${settings.aiName || 'Asisten AI'}`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Tanya AI</span>
            </button>

            {/* Theme Color Mode Switcher Dropdown */}
            <div className="relative hidden sm:block" ref={themeMenuRef} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsThemeMenuOpen(false); }}>
              <button
                ref={themeButtonRef}
                type="button"
                onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                onKeyDown={(e) => {
                  // Enter/Space konfirmasi IME / Enter ditahan: jangan
                  // toggle popover berulang (klik native di keydown).
                  if ((e.nativeEvent.isComposing || e.key === 'Process' || e.nativeEvent.keyCode === 229 || e.repeat)
                    && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) { e.preventDefault(); return; }
                  const key = e.key === 'Down' ? 'ArrowDown' : e.key === 'Up' ? 'ArrowUp' : e.key;
                  if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
                  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  if (e.nativeEvent.isComposing || e.key === 'Process' || e.nativeEvent.keyCode === 229 || e.repeat) return;
                  e.preventDefault();
                  setIsThemeMenuOpen(true);
                  const selector = key === 'ArrowUp'
                    ? '#theme-menu-panel [role="radio"]:last-of-type'
                    : '#theme-menu-panel [role="radio"][aria-checked="true"]';
                  window.setTimeout(() => {
                    document.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
                  }, 0);
                }}
                onKeyUp={(e) => { if ((e.key === ' ' || e.key === 'Spacebar') && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)) e.preventDefault(); }}
                aria-haspopup="dialog"
                aria-expanded={isThemeMenuOpen}
                aria-controls="theme-menu-panel" 
                className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 flex items-center justify-center gap-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
                title="Ganti Mode Warna"
                aria-label={`Ganti Mode Warna: ${currentTheme.name}`}
              >
                <Palette className="w-[18px] h-[18px] text-[#2563EB]" />
                <span className="hidden xl:inline text-xs font-semibold text-slate-700">
                  {currentTheme.shortName}
                </span>
              </button>

              {isThemeMenuOpen && (
                <>
                  <div id="theme-menu-panel" role="dialog" aria-modal="false" aria-label={t('menu.themeMode')} className="fixed sm:absolute top-16 sm:top-full left-4 right-4 sm:left-auto sm:right-0 sm:mt-2 sm:w-72 bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 z-50 p-3 space-y-2 animate-fadeIn">
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5 text-[#2563EB]" />
                        Pilih Mode Warna
                      </span>
                      <button
                        type="button"
                        onClick={() => { setIsThemeMenuOpen(false); themeButtonRef.current?.focus({ preventScroll: true }); }}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
                        aria-label="Tutup"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div role="radiogroup" aria-orientation="vertical" data-manual-activation="true" aria-label={t('menu.themeMode')} className="space-y-1.5">
                      {CURATED_THEMES.map((theme, themeIdx) => {
                        const selected = normalizedTheme === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            role="radio"
                            aria-checked={selected} aria-posinset={themeIdx + 1} aria-setsize={CURATED_THEMES.length}
                            tabIndex={selected ? 0 : -1}
                            onKeyDown={handleRadioGroupKeyDown}
                            onKeyUp={handleRadioGroupKeyUp}
                            aria-label={`${t('menu.themeMode')}: ${theme.name}. ${theme.description}`}
                    data-typeahead-names={THEME_TYPEAHEAD_NAMES[theme.id]}
                            onClick={() => {
                              setThemeMode(theme.id);
                              setIsThemeMenuOpen(false);
                              themeButtonRef.current?.focus({ preventScroll: true });
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                              selected
                                ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB]'
                                : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-8 h-8 rounded-lg border border-slate-300/60 shrink-0 shadow-inner flex items-center justify-center"
                                style={{
                                  background: `linear-gradient(135deg, ${theme.swatches.canvas} 0%, ${theme.swatches.card} 58%, ${theme.swatches.accent} 58%)`,
                                }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate text-slate-900">{theme.name}</div>
                                <div className="text-[11px] text-slate-500 truncate">{theme.description}</div>
                              </div>
                            </div>
                            {selected && <Check className="w-4 h-4 text-[#2563EB] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Notifications Dropdown */}
            <div className="relative" ref={notificationsRef} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsNotificationsOpen(false); }}>
              <button
                ref={notificationsButtonRef}
                type="button"
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                aria-haspopup="true"
                aria-expanded={isNotificationsOpen}
                aria-controls="notifications-panel" 
                className="relative min-w-[44px] min-h-[44px] rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 flex items-center justify-center transition-colors"
                title="Notifikasi"
                aria-label="Notifikasi"
              >
                <Bell className="w-[18px] h-[18px]" />
                {notifications.length > 0 && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
                )}
              </button>

              {isNotificationsOpen && (
                <>
                  <div
                    data-no-modal-dismiss
                    className="fixed inset-0 bg-slate-900/20 backdrop-blur-[1px] z-40 sm:hidden"
                    onClick={() => setIsNotificationsOpen(false)}
                  />
                  <div id="notifications-panel" role="region" aria-label="Notifikasi" className="fixed sm:absolute top-16 sm:top-full left-4 right-4 sm:left-auto sm:right-0 sm:mt-2 sm:w-80 max-h-[70vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/10 z-50 animate-fadeIn custom-scrollbar">
                    <div className="sticky top-0 bg-white/95 backdrop-blur-sm border-b border-slate-100 px-4 py-3 flex items-center justify-between">
                      <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                        <Bell className="w-4 h-4 text-[#2563EB]" />
                        Notifikasi
                      </h3>
                      <div className="flex items-center gap-2">
                        {notifications.length > 0 && (
                          <span className="text-[11px] font-semibold text-rose-600">
                            {notifications.length} perlu dicek
                          </span>
                        )}
                        <button
                          onClick={() => setIsNotificationsOpen(false)}
                          className="sm:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                          aria-label="Tutup"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="p-2 space-y-1">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs">
                          Semua aman. Tidak ada pengingat mendesak saat ini.
                        </div>
                      ) : (
                        notifications.map((notif) => (
                          <button
                            type="button"
                            key={notif.id}
                            className="w-full text-left p-3 rounded-xl hover:bg-slate-50 transition-colors flex gap-3 cursor-pointer"
                            onClick={() => {
                              setIsNotificationsOpen(false);
                              if (notif.path) navigate(notif.path);
                            }}
                          >
                            <div className="shrink-0 mt-0.5 w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                              {notif.icon}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">{notif.title}</div>
                              <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">{notif.desc}</p>
                              <div className="text-[10px] font-semibold text-slate-400 mt-1">{notif.time}</div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Backup & Reset (Desktop quick tools) */}
            <button
              onClick={onOpenBackupModal}
              className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 items-center justify-center transition-colors"
              title="Cadangkan & Pulihkan Data"
              aria-label="Cadangkan Data"
            >
              <Download className="w-[18px] h-[18px]" />
            </button>

            <button
              onClick={onResetData}
              className="hidden md:flex min-w-[40px] min-h-[40px] rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 items-center justify-center transition-colors"
              title="Reset Data"
              aria-label="Reset Data"
            >
              <RotateCcw className="w-[17px] h-[17px]" />
            </button>

            {/* Install PWA */}
            {onOpenInstallModal && !isStandalone && (
              <button
                onClick={onOpenInstallModal}
                className="hidden xl:inline-flex min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/60 text-white text-xs font-semibold items-center gap-1.5 transition-colors whitespace-nowrap"
                title="Pasang Portal Uang di Perangkat (PWA)"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Pasang App</span>
              </button>
            )}

            {/* Desktop Profile Trigger */}
            <Link
              to="/app/profile"
              aria-label="Buka Profil"
              className="hidden lg:flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-full bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition-colors"
              title="Profil & Langganan"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white font-display font-bold text-xs flex items-center justify-center">
                {initials}
              </div>
              <span className="text-xs font-semibold text-slate-700 max-w-[96px] truncate">{firstName}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* MOBILE SLIDE-UP APP LAUNCHER BOTTOM SHEET */}
      {isMobileSheetOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end no-print">
          <button
            type="button"
            aria-label={t('menu.closeMenu')}
            className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm cursor-default"
            onClick={() => closeMobileSheet()}
          />
          <div id="mobile-more-sheet" role="dialog" aria-modal="true" aria-label={t('menu.allMenus')} className="relative bg-white border-t border-slate-200 rounded-t-[1.75rem] px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[88dvh] overflow-y-auto shadow-2xl animate-fadeIn custom-scrollbar">
            {/* Top Grab Handle */}
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1.5 rounded-full bg-slate-300/80" />
            </div>

            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">{t('menu.allMenus')}</h3>
                <p className="text-xs text-slate-500">
                  {sub.planName} · {t('menu.remaining')} {remaining.text}
                </p>
              </div>
              <button
                ref={sheetCloseRef}
                type="button"
                onClick={() => closeMobileSheet()}
                className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0"
                aria-label={t('menu.closeMenu')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* One-Thumb Theme Picker inside Sheet */}
            <div className="mb-5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{t('menu.themeMode')}</span>
              </div>
              <div role="radiogroup" aria-label={t('menu.themeMode')} className="grid grid-cols-3 gap-2">
                {CURATED_THEMES.map((theme, themeIdx) => {
                  const selected = normalizedTheme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      role="radio"
                      aria-checked={selected} aria-posinset={themeIdx + 1} aria-setsize={CURATED_THEMES.length}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={handleRadioGroupKeyDown}
                            onKeyUp={handleRadioGroupKeyUp}
                      aria-label={`${t('menu.themeMode')}: ${theme.name}. ${theme.description}`}
                    data-typeahead-names={THEME_TYPEAHEAD_NAMES[theme.id]}
                      onClick={() => setThemeMode(theme.id)}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-center transition-all flex flex-col items-center gap-1 outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                        selected
                          ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB] font-bold'
                          : 'bg-white border-slate-200 text-slate-600 font-medium'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full border border-slate-300/70"
                        style={{
                          background: `linear-gradient(135deg, ${theme.swatches.canvas} 50%, ${theme.swatches.accent} 50%)`,
                        }}
                      />
                      <span className="text-[11px] truncate max-w-full">{theme.shortName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* All Modules Grid */}
            <div className="grid grid-cols-4 gap-x-1.5 gap-y-2.5 mb-4">
              {mobileSheetModules.map((mod) => {
                const IconComp = mod.icon;
                const active = isPathActive(mod.path);
                return (
                  <button
                    key={mod.path}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setIsMobileSheetOpen(false);
                      navigate(mod.path);
                    }}
                    className={`relative min-h-[68px] p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all ${
                      active
                        ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB]'
                        : 'bg-slate-50 border-slate-200/70 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <IconComp className="w-5 h-5" />
                    <span className="text-[11px] leading-tight font-semibold text-center break-words max-w-full">{mod.label}</span>
                    {mod.badge && (
                      <>
                        <span aria-hidden="true" className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500" />
                        <span className="sr-only">{t('menu.dueBills')}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Utility Actions Row */}
            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
              <Link
                to="/"
                onClick={() => setIsMobileSheetOpen(false)}
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2"
                aria-label={t('menu.landing')}
              >
                <Home className="w-4 h-4 text-[#2563EB]" />
                <span>{t('menu.landing')}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setIsMobileSheetOpen(false);
                  onOpenBackupModal();
                }}
                className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4 text-[#2563EB]" />
                <span>{t('menu.backup')}</span>
              </button>
              {onOpenInstallModal && !isStandalone ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSheetOpen(false);
                    onOpenInstallModal();
                  }}
                  className="col-span-2 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Zap className="w-4 h-4" />
                  <span>{t('menu.installApp')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSheetOpen(false);
                    onOpenAiAdvisor();
                  }}
                  className="col-span-2 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{t('menu.aiAdvisor')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MOBILE FIXED BOTTOM NAVIGATION BAR (With Elevated Center Quick-Add FAB) */}
      <nav
        aria-label={t('menu.mobileNav')}
        className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 backdrop-blur-xl border-t border-slate-200/80 shadow-[0_-8px_30px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)] no-print"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center h-[68px] px-1.5">
          <Link
            to="/app/dashboard"
            aria-current={isPathActive('/app/dashboard') ? 'page' : undefined}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isPathActive('/app/dashboard') ? 'text-[#2563EB] bg-blue-50 rounded-2xl' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span>{t('menu.home')}</span>
          </Link>

          <Link
            to="/app/transactions"
            aria-current={isPathActive('/app/transactions') ? 'page' : undefined}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isPathActive('/app/transactions') ? 'text-[#2563EB] bg-blue-50 rounded-2xl' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <ReceiptText className="w-5 h-5" />
            <span>{t('menu.history')}</span>
          </Link>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="-mt-7 w-14 h-14 rounded-full bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] text-white shadow-[0_8px_20px_rgba(37,99,235,0.38)] ring-4 ring-[#F4F7FC] flex items-center justify-center transition-transform active:scale-95"
              title={t('menu.quickRecord')}
              aria-label={t('menu.quickRecord')}
            >
              <Plus className="w-6 h-6 stroke-[2.5]" />
            </button>
          </div>

          <Link
            to="/app/budget"
            aria-current={isPathActive('/app/budget') ? 'page' : undefined}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isPathActive('/app/budget') ? 'text-[#2563EB] bg-blue-50 rounded-2xl' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <Calculator className="w-5 h-5" />
            <span>{t('menu.budget')}</span>
          </Link>

          <button
            ref={moreButtonRef}
            type="button"
            onClick={() => setIsMobileSheetOpen((v) => !v)}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isMobileSheetOpen || isSheetModuleActive ? 'text-[#2563EB] bg-blue-50 rounded-2xl' : 'text-slate-400 hover:text-slate-700'
            }`}
            aria-label={t('menu.moreMenu')}
            aria-haspopup="dialog"
            aria-expanded={isMobileSheetOpen}
            aria-controls="mobile-more-sheet"
          >
            <LayoutGrid className="w-5 h-5" />
            <span>{t('menu.more')}</span>
          </button>
        </div>
      </nav>
    </>
  );
};
