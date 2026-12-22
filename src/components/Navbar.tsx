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

const normalizeRadioTypeAhead = (s: string) => s.normalize('NFKC').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
  .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l')
  .replace(/þ/g, 'th').replace(/ð/g, 'd').replace(/[^a-z0-9]/g, '');
const isRadioImeComposing = (e: React.KeyboardEvent<HTMLButtonElement>) =>
  e.nativeEvent.isComposing || e.key === 'Process' || e.nativeEvent.keyCode === 229;
// Safari bisa mengirim compositionend sebelum keydown Enter/Escape
// konfirmasi kandidat, sehingga isComposing sudah false. Aktivasi
// dalam 50ms sesudah compositionend masih bagian konfirmasi IME.
// Timestamp compositionend dibagi lewat <html>: fokus bisa pindah elemen
// (klik/panah) di antara compositionend Safari dan keydown Enter/Escape
// konfirmasi kandidat, dan handler ini terduplikasi di 3 file — cap
// per-elemen saja lolos di elemen/file tujuan. Umur negatif (jam sistem
// mundur) tidak boleh mengunci aktivasi selamanya.
const radioCompositionJustEnded = (el: HTMLButtonElement) => {
  const endedAt = Math.max(
    Number(el.dataset.compositionEndedAt || 0),
    Number(document.documentElement.dataset.radioCompositionEndedAt || 0),
  );
  const age = Date.now() - endedAt;
  return age >= 0 && age < 50;
};
const handleRadioCompositionEnd = (e: React.CompositionEvent<HTMLButtonElement>) => {
  const now = String(Date.now());
  e.currentTarget.dataset.compositionEndedAt = now;
  document.documentElement.dataset.radioCompositionEndedAt = now;
  delete e.currentTarget.dataset.spaceKeyDownAt;
};
const handleRadioCompositionStart = (e: React.CompositionEvent<HTMLButtonElement>) => {
  // Komposisi mulai di tengah chord Space/buffer type-ahead: Space yang
  // dilepas sesudah compositionend (>50ms) tidak boleh mengklik, dan
  // huruf sesudah kandidat tidak boleh menyambung buffer sebelum IME.
  delete e.currentTarget.dataset.spaceKeyDownAt;
  const g = e.currentTarget.closest('[role="radiogroup"]') as HTMLElement | null;
  if (g) { delete g.dataset.typeAheadBuffer; delete g.dataset.typeAheadAt; delete g.dataset.typeAheadTarget; delete g.dataset.typeAheadTargetKey; }
};
const handleRadioBlur = (e: React.FocusEvent<HTMLButtonElement>) => {
  delete e.currentTarget.dataset.spaceKeyDownAt;
};
const handleRadioPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
  delete e.currentTarget.dataset.spaceKeyDownAt;
};

const handleRadioGroupKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  // Type-ahead huruf: lompat ke opsi berikutnya yang namanya diawali
  // huruf itu (mis. "m" -> Midnight/Merah Muda), melingkar. Space tetap
  // aktivasi tombol native, modifier tetap pintasan browser/OS.
  const altGraph = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
  const key = ({ Spacebar: ' ', Esc: 'Escape', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown' } as Record<string, string>)[e.key] || e.key;
  const activation = key === 'Enter' || key === ' ';
  // Komposisi IME tidak boleh dibajak. Enter/Space konfirmasi kandidat,
  // pintasan Ctrl/Alt/Meta+Enter/Space, dan aktivasi sesaat sesudah
  // compositionend (urutan Safari) tidak boleh mengklik tombol native.
  // Enter/Space ditahan juga tidak mengklik berulang; tanda Space awal
  // tetap disimpan agar satu aktivasi keyup yang sah tetap terjadi.
  const composing = isRadioImeComposing(e);
  const blockedActivation = activation && (composing || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget));
  if (composing || blockedActivation || (activation && e.repeat)) {
    if (activation) e.preventDefault();
    if (blockedActivation) delete e.currentTarget.dataset.spaceKeyDownAt;
    return;
  }
  if (key === ' ') e.currentTarget.dataset.spaceKeyDownAt = String(Date.now());
  else delete e.currentTarget.dataset.spaceKeyDownAt;
  // Huruf satu code point (termasuk astral) dan rangkaian huruf+combining
  // mark (mis. e + aksen) adalah type-ahead; nama tombol seperti Dead
  // bukan. Tahan huruf tetap satu lompatan, bukan siklus berkedip.
  const printableKey = [...key].length === 1 || (/^[\p{L}\p{M}]+$/u.test(key) && /\p{M}/u.test(key));
  const typedKey = printableKey ? normalizeRadioTypeAhead(key) : '';
  const typeAhead = !!typedKey && !e.repeat && (altGraph || (!e.altKey && !e.ctrlKey && !e.metaKey));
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
    .filter((item) => item.closest('[role="radiogroup"]') === group && !item.disabled
      && item.getClientRects().length > 0 && !item.closest('[hidden],[aria-hidden="true"],[inert]')
      && getComputedStyle(item).visibility === 'visible'
      // Opsi opacity:0/content-visibility:hidden masih punya rect dan
      // visibility visible: fokus keyboard tidak boleh mendarat di
      // pilihan yang tidak terlihat user.
      && (typeof item.checkVisibility !== 'function'
        || item.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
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
    const typed = typedKey;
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
        .map(normalizeRadioTypeAhead).filter(Boolean);
    };
    // Indeks saja tidak cukup: opsi terlihat bisa berubah karena resize/
    // breakpoint <800ms, indeks sama lalu menunjuk opsi lain. Buffer hanya
    // sah bila identitas nama opsi saat ini sama dengan tujuan terakhir.
    const bufferAge = now - Number(g.dataset.typeAheadAt || 0);
    const prev = bufferAge >= 0 && bufferAge < 800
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
    const rtl = getComputedStyle(group as HTMLElement).direction === 'rtl';
    const forward = key === 'ArrowDown' || (rtl ? key === 'ArrowLeft' : key === 'ArrowRight');
    target = key === 'Home' ? 0
      : key === 'End' ? items.length - 1
      : forward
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
  items.forEach((item) => delete item.dataset.spaceKeyDownAt);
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
  if (e.key === 'Process') { e.preventDefault(); delete e.currentTarget.dataset.spaceKeyDownAt; return; }
  const key = e.key === 'Spacebar' ? ' ' : e.key;
  if (key !== ' ') return;
  const startedHere = Number(e.currentTarget.dataset.spaceKeyDownAt || 0);
  const group = e.currentTarget.closest('[role="radiogroup"]');
  if (group) group.querySelectorAll<HTMLButtonElement>('[role="radio"]').forEach((item) => delete item.dataset.spaceKeyDownAt);
  delete e.currentTarget.dataset.spaceKeyDownAt;
  // Space hanya mengaktifkan bila keydown-nya mulai di opsi ini dan
  // dilepas tanpa komposisi IME/modifier pintasan. Ini menutup chord
  // tahan Space lalu panah/klik pindah fokus: keyup di opsi baru
  // tidak boleh ikut memilih/menutup popover.
  if (!startedHere || isRadioImeComposing(e) || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget)) e.preventDefault();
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
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetDragRef = useRef<{ pointerId: number; startX: number; startY: number; baseDy: number; dy: number; peakY: number; peakWindow: { y: number; t: number }; minX: number; maxX: number; samples: { x: number; y: number; t: number; peakY: number; isStart?: boolean }[] } | null>(null);
  const sheetBackdropRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const themeButtonRef = useRef<HTMLButtonElement>(null);
  const compositionEndedAtRef = useRef(0);
  const dropdownOpenRef = useRef(false);
  useEffect(() => { dropdownOpenRef.current = isThemeMenuOpen || isNotificationsOpen; }, [isThemeMenuOpen, isNotificationsOpen]);

  const snapSheetBack = () => {
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (sheetRef.current) {
      sheetRef.current.style.transition = reduced ? 'none' : 'transform 180ms ease-out';
      sheetRef.current.style.transform = '';
    }
    if (sheetBackdropRef.current) {
      sheetBackdropRef.current.style.transition = reduced ? 'none' : 'opacity 180ms ease-out';
      sheetBackdropRef.current.style.opacity = '';
    }
  };

  const closeMobileSheet = (returnFocus = true) => {
    // Drag yang terputus (Escape/resize di tengah geser) tidak boleh
    // meninggalkan ref basi: pointerup di handle yang unmount bisa
    // tidak pernah sampai dan swipe berikutnya mati selamanya.
    sheetDragRef.current = null;
    setIsMobileSheetOpen(false);
    if (returnFocus) requestAnimationFrame(() => {
      // Jangan tarik balik fokus yang sudah pindah (Tab/klik cepat
      // sesudah Escape): hanya kembalikan bila fokus masih di sheet
      // yang unmount (body) atau sudah di tombol Lainnya.
      const active = document.activeElement;
      if (!active || active === document.body || active === moreButtonRef.current
        || document.getElementById('mobile-more-sheet')?.contains(active)) {
        moreButtonRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const normalizedTheme = normalizeThemeMode(themeMode);
  const currentTheme = CURATED_THEMES.find((theme) => theme.id === normalizedTheme) || CURATED_THEMES[0];
  const { t } = useLanguage();

  const [sub, setSub] = useState(() => getUserSubscription());
  const [profile, setProfile] = useState(() => getUserProfile());

  useEffect(() => {
    setSub(getUserSubscription());
    setProfile(getUserProfile());
    sheetDragRef.current = null;
    setIsMobileSheetOpen(false);
    setIsThemeMenuOpen(false);
    setIsNotificationsOpen(false);
    dropdownOpenRef.current = false;
  }, [location.pathname]);

  const remaining = getRemainingTimeDisplay(sub.expiresAt);
  const firstName = (profile?.name || 'Member').trim().split(' ')[0] || 'Member';
  const initials = (profile?.name || 'PU').trim().slice(0, 2).toUpperCase();

  // Bottom sheet "Lainnya": Escape menutup, scroll latar terkunci,
  // fokus awal ke tombol tutup, dan sheet tertutup saat layar melebar ke desktop.
  useEffect(() => {
    if (!isMobileSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    // Sebagian browser mobile menggulir <html>, bukan <body>: kunci
    // keduanya agar latar benar-benar diam di belakang sheet.
    document.documentElement.style.overflow = 'hidden';
    sheetCloseRef.current?.focus({ preventScroll: true });
    const trapRoots = () => {
      const sheet = document.getElementById('mobile-more-sheet');
      if (!sheet) return null;
      // Panel dropdown tema/notifikasi hidup di dalam header (z-30),
      // jadi secara visual di BAWAH backdrop sheet (z-50): memasukkan
      // elemennya ke trap = fokus ke elemen tak terlihat di balik
      // backdrop. Dropdown ditutup saat sheet dibuka (tombol Lainnya),
      // trap cukup sheet saja.
      return { sheet, roots: [sheet] };
    };
    const onCompositionEnd = () => {
      compositionEndedAtRef.current = Date.now();
      // Tab saat komposisi IME dibiarkan (siklus kandidat), tetapi
      // bila fokus terlanjur bocor keluar sheet modal, tarik kembali
      // begitu komposisi selesai.
      requestAnimationFrame(() => {
        const found = trapRoots();
        if (!found) return;
        const active = document.activeElement;
        if (!active || active === document.body
          || !found.roots.some((root) => root.contains(active))) {
          sheetCloseRef.current?.focus({ preventScroll: true });
        }
      });
    };
    const onKey = (e: KeyboardEvent) => {
      const composing = e.isComposing || e.key === 'Process' || e.keyCode === 229
        || (Date.now() - compositionEndedAtRef.current >= 0 && Date.now() - compositionEndedAtRef.current < 50);
      // Escape saat komposisi IME = batalkan kandidat, bukan tutup
      // sheet. Ctrl/Alt/Meta+Escape pintasan OS, bukan tutup sheet.
      // Satu Escape menutup satu lapis teratas: dropdown yang terbuka
      // di atas sheet ditutup handler-nya sendiri.
      // e.repeat: Escape ditahan hanya menutup satu lapis; repeat
      // berikutnya tidak boleh ikut menutup sheet di bawahnya.
      // Ref dropdown bisa basi (panel ter-unmount/resize): hanya panel
      // yang benar-benar terlihat yang boleh menahan Escape sheet.
      const dropdownVisible = ['theme-menu-panel', 'notifications-panel'].some((id) => {
        const panel = document.getElementById(id);
        return !!panel && panel.getClientRects().length > 0
          && getComputedStyle(panel).visibility === 'visible';
      });
      if ((e.key === 'Escape' || e.key === 'Esc') && !composing && !e.repeat
        && !e.ctrlKey && !e.altKey && !e.metaKey && !(dropdownOpenRef.current && dropdownVisible)) {
        e.preventDefault(); closeMobileSheet(); return;
      }
      // Sheet aria-modal: Tab/Shift+Tab melingkar di dalam sheet
      // (+ panel dropdown di atasnya), tidak bocor ke belakang
      // backdrop. Saat komposisi IME Tab dibiarkan untuk siklus
      // kandidat; kebocoran fokus ditarik kembali di compositionend.
      // Ctrl/Alt/Meta+Tab pintasan browser/OS, bukan trap sheet.
      if (e.key !== 'Tab' || composing || e.ctrlKey || e.altKey || e.metaKey) return;
      const found = trapRoots();
      if (!found) return;
      const focusable = found.roots.flatMap((root) => Array.from(root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, audio[controls], video[controls], iframe, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])',
      ))).filter((item) => item.getClientRects().length > 0
        // tabindex negatif selain -1 dan kontrol nonaktif lewat
        // fieldset[disabled] (properti disabled ikut true) bukan
        // tabbable walau cocok selektor.
        && item.tabIndex >= 0
        && !(item as HTMLButtonElement).disabled
        && !item.closest('[hidden],[aria-hidden="true"],[inert]')
        && getComputedStyle(item).visibility === 'visible'
        && (typeof (item as HTMLButtonElement).checkVisibility !== 'function'
          || (item as HTMLButtonElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })))
        // Urutan Tab asli: tabindex positif dulu menaik, lalu urutan
        // DOM (sort stabil). Tanpa ini wrap di ujung DOM bisa bocor
        // bila ada tabindex positif di dalam sheet.
        .sort((a, b) => (a.tabIndex > 0 && b.tabIndex > 0 ? a.tabIndex - b.tabIndex
          : a.tabIndex > 0 ? -1 : b.tabIndex > 0 ? 1 : 0));
      if (focusable.length === 0) { e.preventDefault(); found.sheet.focus({ preventScroll: true }); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      // Fokus di elemen non-tabbable di dalam sheet (opsi radio
      // tabindex=-1 yang diklik, kontainer sheet) juga harus
      // melingkar: Tab alami dari sana bisa mendarat di header.
      const activeIdx = active ? focusable.indexOf(active) : -1;
      if (activeIdx === -1 && active && found.roots.some((root) => root.contains(active))) {
        // Non-tabbable di tengah sheet: lanjut ke tetangga terdekat
        // menurut urutan DOM, melingkar bila tidak ada.
        e.preventDefault();
        // Tetangga menurut urutan DOM, bukan urutan hasil sort tabindex
        // positif: posisi aktif non-tabbable adalah posisi DOM-nya.
        const domOrder = [...focusable].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
        const following = domOrder.find((item) => !!(active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING));
        const preceding = [...domOrder].reverse().find((item) => !!(active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_PRECEDING));
        (e.shiftKey ? (preceding || last) : (following || first)).focus({ preventScroll: true });
      }
      else if (e.shiftKey && activeIdx <= 0) { e.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!e.shiftKey && (activeIdx === -1 || activeIdx === focusable.length - 1)) { e.preventDefault(); first.focus({ preventScroll: true }); }
    };
    const mq = window.matchMedia('(min-width: 1024px)');
    const onMq = () => {
      if (!mq.matches) return;
      // Melebar ke desktop: sheet unmount, tombol Lainnya ikut
      // tersembunyi (lg:hidden). Fokus di dalam sheet jangan hilang
      // ke body — pindahkan ke tombol tema yang terlihat di desktop.
      const sheet = document.getElementById('mobile-more-sheet');
      const focusWasInSheet = !!sheet?.contains(document.activeElement);
      setIsMobileSheetOpen(false);
      if (focusWasInSheet) requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) {
          themeButtonRef.current?.focus({ preventScroll: true });
        }
      });
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('compositionend', onCompositionEnd);
    mq.addEventListener('change', onMq);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('compositionend', onCompositionEnd);
      mq.removeEventListener('change', onMq);
    };
  }, [isMobileSheetOpen]);

  // Dropdown tema/notifikasi: Escape menutup (backdrop-nya bukan modal,
  // jadi tidak boleh membajak Escape ModalBehavior).
  useEffect(() => {
    if (!isThemeMenuOpen && !isNotificationsOpen) return;
    const onCompositionEnd = () => { compositionEndedAtRef.current = Date.now(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229 || (Date.now() - compositionEndedAtRef.current >= 0 && Date.now() - compositionEndedAtRef.current < 50)) return;
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      // Escape ditahan: repeat tidak menutup lapis berikutnya.
      if (e.repeat) return;
      // Ctrl/Alt/Meta+Escape pintasan OS/browser, bukan tutup panel.
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      // Ref diperbarui sinkron: Escape kedua yang sangat cepat harus
      // langsung menutup sheet di bawahnya, bukan menunggu effect.
      // Bila dua dropdown somehow terbuka, ref tetap true untuk lapis
      // lain yang belum ditutup Escape ini.
      dropdownOpenRef.current = isThemeMenuOpen && isNotificationsOpen;
      const active = document.activeElement;
      if (isNotificationsOpen) {
        setIsNotificationsOpen(false);
        // Fokus hanya dikembalikan bila masih di panel/tombolnya/body:
        // Escape dari input lain tidak boleh menarik fokus user.
        const panel = document.getElementById('notifications-panel');
        if (!active || active === document.body || active === notificationsButtonRef.current || panel?.contains(active)) {
          notificationsButtonRef.current?.focus({ preventScroll: true });
        }
      } else if (isThemeMenuOpen) {
        setIsThemeMenuOpen(false);
        const panel = document.getElementById('theme-menu-panel');
        if (!active || active === document.body || active === themeButtonRef.current || panel?.contains(active)) {
          themeButtonRef.current?.focus({ preventScroll: true });
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('compositionend', onCompositionEnd);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('compositionend', onCompositionEnd);
    };
  }, [isThemeMenuOpen, isNotificationsOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const outsideNotifications = !!notificationsRef.current && !notificationsRef.current.contains(event.target as Node);
      const outsideTheme = !!themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node);
      if (outsideNotifications) setIsNotificationsOpen(false);
      if (outsideTheme) setIsThemeMenuOpen(false);
      // Ref hanya false bila klik di luar keduanya: klik di dalam panel
      // tema juga "di luar" notifikasi, padahal tema masih terbuka.
      if (outsideNotifications && outsideTheme) dropdownOpenRef.current = false;
      else dropdownOpenRef.current = (isThemeMenuOpen && !outsideTheme)
        || (isNotificationsOpen && !outsideNotifications);
    };
    // Fokus pindah programatik/keyboard ke luar panel (modal lain,
    // sheet, input halaman) menutup dropdown yang ditinggalkan; blur
    // relatedTarget null saja tidak cukup membedakan klik di dalam
    // panel non-fokusabel vs fokus benar-benar pergi.
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const insideNotifications = !!notificationsRef.current?.contains(target);
      const insideTheme = !!themeMenuRef.current?.contains(target);
      if (!insideNotifications) setIsNotificationsOpen(false);
      if (!insideTheme) setIsThemeMenuOpen(false);
      dropdownOpenRef.current = (isThemeMenuOpen && insideTheme)
        || (isNotificationsOpen && insideNotifications);
    };
    // Alt+Tab / klik chrome browser: dropdown tidak boleh tetap
    // terbuka menggantung saat user kembali.
    const handleWindowBlur = () => {
      setIsThemeMenuOpen(false);
      setIsNotificationsOpen(false);
      dropdownOpenRef.current = false;
    };
    // Trigger+panel tema hidden di bawah sm: resize ke mobile saat
    // menu terbuka tidak boleh meninggalkan lapis tak terlihat yang
    // memakan Escape pertama.
    const mq = window.matchMedia('(max-width: 639px)');
    const handleMq = () => {
      if (!mq.matches) return;
      setIsThemeMenuOpen(false);
      dropdownOpenRef.current = isNotificationsOpen;
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('blur', handleWindowBlur);
    mq.addEventListener('change', handleMq);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('blur', handleWindowBlur);
      mq.removeEventListener('change', handleMq);
    };
  }, [isThemeMenuOpen, isNotificationsOpen]);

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
                    onKeyDown={handleRadioGroupKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown}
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
            <div className="relative hidden sm:block" ref={themeMenuRef} onBlur={(e) => { const next = e.relatedTarget as Node | null; if (next && !e.currentTarget.contains(next)) { setIsThemeMenuOpen(false); dropdownOpenRef.current = isNotificationsOpen; } }}>
              <button
                ref={themeButtonRef}
                type="button"
                onClick={() => { setIsNotificationsOpen(false); dropdownOpenRef.current = !isThemeMenuOpen; setIsThemeMenuOpen((prev) => !prev); }}
                onKeyDown={(e) => {
                  const key = e.key === 'Down' ? 'ArrowDown' : e.key === 'Up' ? 'ArrowUp' : e.key === 'Spacebar' ? ' ' : e.key;
                  const activation = key === 'Enter' || key === ' ';
                  const composing = isRadioImeComposing(e);
                  const blockedActivation = activation && (composing || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget));
                  // Enter/Space konfirmasi IME, pintasan modifier, dan
                  // Enter ditahan: jangan toggle popover berulang.
                  if (composing || blockedActivation || (activation && e.repeat)) {
                    if (activation) e.preventDefault();
                    if (blockedActivation) delete e.currentTarget.dataset.spaceKeyDownAt;
                    return;
                  }
                  if (key === ' ') { e.currentTarget.dataset.spaceKeyDownAt = String(Date.now()); return; }
                  delete e.currentTarget.dataset.spaceKeyDownAt;
                  if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
                  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
                  delete e.currentTarget.dataset.spaceKeyDownAt;
                  e.preventDefault();
                  setIsNotificationsOpen(false);
                  dropdownOpenRef.current = true;
                  setIsThemeMenuOpen(true);
                  const trigger = e.currentTarget;
                  const wantLast = key === 'ArrowUp';
                  window.setTimeout(() => {
                    // Fokus hanya bila user masih di trigger/panel: Tab/
                    // klik/Escape dalam jeda timeout tidak boleh ditarik
                    // balik masuk panel. Opsi terpilih/terakhir yang
                    // tersembunyi/nonaktif dilewati seperti handler radio.
                    const panel = document.getElementById('theme-menu-panel');
                    if (!panel || !(document.activeElement === trigger || panel.contains(document.activeElement))) return;
                    const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
                      .filter((item) => !item.disabled && item.getClientRects().length > 0
                        && !item.closest('[hidden],[aria-hidden="true"],[inert]')
                        && getComputedStyle(item).visibility === 'visible'
                        && (typeof item.checkVisibility !== 'function'
                          || item.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
                    const target = (wantLast ? options[options.length - 1]
                      : options.find((item) => item.getAttribute('aria-checked') === 'true')) || options[0];
                    target?.focus({ preventScroll: true });
                    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
                  }, 0);
                }}
                onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd}
                onBlur={handleRadioBlur}
                onPointerDown={handleRadioPointerDown}
                onKeyUp={(e) => {
                  if (e.key === 'Process') { e.preventDefault(); delete e.currentTarget.dataset.spaceKeyDownAt; return; }
                  const key = e.key === 'Spacebar' ? ' ' : e.key;
                  if (key !== ' ') return;
                  const startedHere = Number(e.currentTarget.dataset.spaceKeyDownAt || 0);
                  delete e.currentTarget.dataset.spaceKeyDownAt;
                  if (!startedHere || isRadioImeComposing(e) || e.ctrlKey || e.altKey || e.metaKey || radioCompositionJustEnded(e.currentTarget)) e.preventDefault();
                }}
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
                        onClick={() => { setIsThemeMenuOpen(false); dropdownOpenRef.current = isNotificationsOpen; themeButtonRef.current?.focus({ preventScroll: true }); }}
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
                            onKeyDown={handleRadioGroupKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown}
                            onKeyUp={handleRadioGroupKeyUp}
                            aria-label={`${t('menu.themeMode')}: ${theme.name}. ${theme.description}`}
                    data-typeahead-names={THEME_TYPEAHEAD_NAMES[theme.id]}
                            onClick={() => {
                              setThemeMode(theme.id);
                              setIsThemeMenuOpen(false);
                              dropdownOpenRef.current = isNotificationsOpen;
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
            <div className="relative" ref={notificationsRef} onBlur={(e) => { const next = e.relatedTarget as Node | null; if (next && !e.currentTarget.contains(next)) { setIsNotificationsOpen(false); dropdownOpenRef.current = isThemeMenuOpen; } }}>
              <button
                ref={notificationsButtonRef}
                type="button"
                onClick={() => { setIsThemeMenuOpen(false); dropdownOpenRef.current = !isNotificationsOpen; setIsNotificationsOpen(!isNotificationsOpen); }}
                aria-haspopup="dialog"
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
                    onClick={() => { setIsNotificationsOpen(false); dropdownOpenRef.current = isThemeMenuOpen; }}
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
                          onClick={() => { setIsNotificationsOpen(false); dropdownOpenRef.current = isThemeMenuOpen; }}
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
                              dropdownOpenRef.current = isThemeMenuOpen;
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
          {/* Backdrop murni pointer: tombol tutup aksesibel ada di dalam
              dialog; backdrop sebagai button di luar aria-modal bisa
              ditemukan browse mode screen reader di belakang modal. */}
          <div
            ref={sheetBackdropRef}
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm cursor-default touch-none"
            onClick={() => closeMobileSheet()}
          />
          <div ref={sheetRef} id="mobile-more-sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby="mobile-more-sheet-title" className="relative bg-white border-t border-slate-200 rounded-t-[1.75rem] px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[88dvh] overflow-y-auto overscroll-contain shadow-2xl animate-fadeIn custom-scrollbar">
            {/* Top Grab Handle: geser turun untuk menutup seperti
                bottom sheet e-wallet; area sentuh diperbesar, drag
                hanya dari handle agar scroll isi sheet tidak konflik. */}
            <div
              className="sticky top-0 z-10 bg-white flex justify-center -mt-1 mb-2 py-2 touch-none cursor-grab active:cursor-grabbing select-none [-webkit-touch-callout:none]"
              aria-hidden="true"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                if (sheetDragRef.current) return;
                if (!e.isPrimary) return;
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                // Re-grab di tengah snap-back: posisi visual sheet masih
                // bergeser walau transform inline sudah dikosongkan.
                // Ambil ty terhitung sebagai basis agar sheet tidak
                // melompat ke 0 saat disentuh lagi.
                let baseDy = 0;
                if (sheetRef.current) {
                  // Animasi fadeIn 200ms menimpa transform inline:
                  // drag yang mulai sesaat sesudah sheet dibuka tidak
                  // mengikuti jari lalu melompat saat animasi selesai.
                  sheetRef.current.style.animation = 'none';
                  const matrix = getComputedStyle(sheetRef.current).transform;
                  const match = matrix.match(/matrix\(([^)]+)\)/);
                  if (match) {
                    const ty = Number(match[1].split(',')[5]);
                    if (Number.isFinite(ty)) baseDy = Math.max(0, ty);
                  }
                  sheetRef.current.style.transition = 'none';
                  sheetRef.current.style.transform = `translateY(${baseDy}px)`;
                }
                sheetDragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, baseDy, dy: baseDy, peakY: e.clientY, peakWindow: { y: e.clientY, t: e.timeStamp }, minX: e.clientX, maxX: e.clientX, samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp, peakY: e.clientY, isStart: true }] };
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture opsional */ }
                if (sheetBackdropRef.current) sheetBackdropRef.current.style.transition = 'none';
              }}
              onPointerMove={(e) => {
                const drag = sheetDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                // Sampel posisi jendela 120ms terakhir untuk velocity
                // flick: EMA lama menghaluskan flick pertama jadi
                // separuh kecepatan aslinya (velocity awal 0) dan
                // segmen akhir saja membatalkan flick yang melambat
                // wajar sebelum lepas. Coalesced events memberi
                // posisi antara yang dibuang throttling rAF browser.
                const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [];
                const points = coalesced.length ? coalesced : [e.nativeEvent];
                for (const point of points) {
                  if (point.pointerId !== e.pointerId) continue;
                  const last = drag.samples[drag.samples.length - 1];
                  // Coalesced sub-frame bisa datang <4ms sekali dan
                  // menghabiskan cap sampel sebelum jendela 120ms
                  // penuh: velocity lalu dihitung dari potongan ekor
                  // yang terlalu pendek. Tipiskan sampel <4ms dengan
                  // mengganti sampel terakhir (sampel pointerdown
                  // dipertahankan), dan abaikan titik duplikat /
                  // timestamp mundur. Pengecualian: sampel terakhir
                  // yang merupakan puncak/lembah lokal (arah x atau y
                  // berbalik di titik itu) tidak boleh ditimpa —
                  // puncak itu bukti guard reversal dan lembah itu
                  // anchor flick naik-lalu-turun; menimpanya membuat
                  // keduanya hilang hanya karena event berikutnya
                  // datang <4ms kemudian.
                  if (last && point.timeStamp < last.t) continue;
                  // Puncak/rentang horizontal dilacak di luar sampel:
                  // cap 64 bisa membuang sampel puncak yang masih di
                  // dalam jendela 120ms (guard reversal lalu buta),
                  // dan zigzag horizontal yang kembali ke x awal
                  // terbaca dx neto ~0 di jalur geser lambat.
                  drag.peakY = Math.max(drag.peakY, point.clientY);
                  if (point.clientY >= drag.peakWindow.y || point.timeStamp - drag.peakWindow.t > 120) {
                    drag.peakWindow = { y: point.clientY, t: point.timeStamp };
                  }
                  drag.minX = Math.min(drag.minX, point.clientX);
                  drag.maxX = Math.max(drag.maxX, point.clientX);
                  const prev = drag.samples[drag.samples.length - 2];
                  // Ekstrem hanya dipertahankan bila salah satu kakinya
                  // >=3px: jitter sub-piksel/±1px pada coalesced
                  // frekuensi tinggi berbalik arah di hampir setiap
                  // sampel, dan mempertahankan semuanya menghabiskan
                  // cap 64 lalu membuang anchor/puncak tertua yang
                  // masih di dalam jendela. Puncak/lembah bermakna
                  // (bukti reversal >16px, anchor dy >24px) selalu
                  // punya kaki jauh di atas 3px; kehilangan <3px di
                  // titik balik lambat tidak mengubah keputusan.
                  const lastIsExtremum = !!last && !!prev && (
                    ((last.y - prev.y) * (point.clientY - last.y) < 0
                      && Math.max(Math.abs(last.y - prev.y), Math.abs(point.clientY - last.y)) >= 3)
                    || ((last.x - prev.x) * (point.clientX - last.x) < 0
                      && Math.max(Math.abs(last.x - prev.x), Math.abs(point.clientX - last.x)) >= 3)
                  );
                  // Titik belok akselerasi monoton bukan ekstrem:
                  // gerak pelan lalu burst cepat searah tidak
                  // berbalik arah, jadi thinning <4ms menimpa sampel
                  // titik beloknya berulang kali dan hanya menyisakan
                  // sampel awal + terbaru. Segmen burst akhir lalu
                  // tidak punya anchor dan rata-rata seluruh grab
                  // yang terencerkan fase pelan menentukan. Sampel
                  // yang sudah >=16ms sesudah sampel sebelumnya
                  // dipertahankan sebagai anchor periodik; dalam
                  // jendela 120ms itu hanya sekitar 8 anchor, jauh
                  // di bawah cap 64.
                  const lastIsPeriodicAnchor = !!last && !!prev && last.t - prev.t >= 16;
                  if (last && drag.samples.length > 1 && point.timeStamp - last.t < 4 && !lastIsExtremum && !lastIsPeriodicAnchor) {
                    drag.samples[drag.samples.length - 1] = { x: point.clientX, y: point.clientY, t: point.timeStamp, peakY: drag.peakY };
                  } else if (!last || point.timeStamp !== last.t || point.clientX !== last.x || point.clientY !== last.y) {
                    drag.samples.push({ x: point.clientX, y: point.clientY, t: point.timeStamp, peakY: drag.peakY });
                  }
                }
                const cutoff = e.timeStamp - 120;
                while (drag.samples.length > 1 && drag.samples[0].t < cutoff) drag.samples.shift();
                // Cap 64 (bukan 32): ekstrem lokal yang dipertahankan
                // di atas dan coalesced 240Hz+ bisa melewati 32 titik
                // dalam jendela 120ms; memotong dari depan membuang
                // anchor/puncak tertua yang masih di dalam jendela.
                if (drag.samples.length > 64) drag.samples.splice(0, drag.samples.length - 64);
                const maxDy = sheetRef.current?.offsetHeight || Number.POSITIVE_INFINITY;
                drag.dy = Math.min(maxDy, Math.max(0, drag.baseDy + e.clientY - drag.startY));
                if (sheetRef.current) sheetRef.current.style.transform = `translateY(${drag.dy}px)`;
                if (sheetBackdropRef.current) sheetBackdropRef.current.style.opacity = String(Math.max(0.25, 1 - drag.dy / 320));
              }}
              onPointerUp={(e) => {
                const drag = sheetDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                sheetDragRef.current = null;
                // dy dari posisi lepas, bukan move terakhir: flick cepat
                // bisa melepas jauh sesudah event move terakhir.
                const maxDy = sheetRef.current?.offsetHeight || Number.POSITIVE_INFINITY;
                const dy = Math.min(maxDy, Math.max(0, drag.baseDy + e.clientY - drag.startY));
                // Velocity dari sampel tertua di jendela 120ms ke
                // posisi lepas: flick yang ditahan diam dulu sampelnya
                // kedaluwarsa keluar jendela (velocity 0, snap-back),
                // flick sparse-event tanpa move tetap terbaca dari
                // sampel pointerdown, dan flick yang melambat wajar
                // sebelum lepas tidak dibatalkan segmen akhir saja.
                // Jarak flick dihitung dari perjalanan jari, bukan dy
                // total: re-grab di tengah snap-back mewarisi baseDy
                // besar, dan jitter turun kecil saat user menangkap
                // sheet untuk menahannya tidak boleh terbaca flick.
                // Dihitung sebelum pindai segmen karena gerbang
                // kelayakan segmen pendek di bawah membutuhkannya.
                const fingerDy = e.clientY - drag.startY;
                const windowSamples = drag.samples.filter((sample) => sample.t >= e.timeStamp - 120 && sample.t <= e.timeStamp);
                let velocity = 0;
                let flickDx = Math.abs(e.clientX - drag.startX);
                let flickDy = e.clientY - drag.startY;
                if (windowSamples.length) {
                  // Segmen tercepat yang *layak* di jendela yang
                  // menentukan, bukan hanya rata-rata dari sampel
                  // tertua atau dari titik terendah (trough): flick
                  // dua tahap (turun, jeda sebentar, lalu jentik lagi)
                  // dan flick yang diawali gerakan naik sama-sama
                  // terencerkan rata-rata jendela, padahal segmen
                  // akhirnya jelas flick tutup. Pindai semua sampel
                  // sebagai anchor segmen ke posisi lepas, asal
                  // perjalanan segmen itu sendiri >24px agar jitter
                  // penyesuaian tidak menutup, dan span segmen
                  // umumnya >=16ms agar satu sampel noise yang
                  // menyimpang sesaat sebelum lepas tidak terbaca
                  // velocity raksasa. Burst akselerasi 8–15ms dari
                  // anchor non-tertua tetap sah bila terkorroborasi
                  // sampel sebelumnya (lihat pengecualian di loop):
                  // fase pelan 4px/40ms lalu burst 17px/12ms adalah
                  // flick tutup yang jelas, tetapi rata-rata segmen
                  // utuh 21px/52ms di bawah threshold dan segmen
                  // burst-nya dulu dibuang hanya karena span-nya
                  // 12ms, bukan 16ms.
                  // Anchor tertua tetap memakai lantai span 8ms
                  // (flick sparse tanpa move) dan tanpa syarat >24px
                  // (tahap kedua pendek sesudah sheet sudah bergeser
                  // jauh pada tahap pertama tetap flick).
                  //
                  // Kelayakan dinilai per segmen sebelum memilih yang
                  // tercepat: sebelumnya segmen diagonal tercepat
                  // dipilih dulu lalu gagal uji dominansi vertikal,
                  // sehingga segmen vertikal bersih yang sedikit
                  // lebih lambat ikut terblokir dan sheet snap-back
                  // padahal ada flick tutup yang sah. Dominansi juga
                  // diukur dari rentang horizontal penuh selama
                  // segmen (maxX−minX termasuk posisi lepas), bukan
                  // dx neto anchor→lepas dan bukan ekskursi dari
                  // anchor: zigzag menyamping yang kembali ke x awal
                  // tidak boleh terbaca vertikal bersih karena dx
                  // neto ~0, dan anchor di tengah zigzag (x=50,
                  // osilasi 0..100) tidak boleh mengecilkan perjalanan
                  // horizontal 100px menjadi ekskursi 50px saja.
                  //
                  // Pengecualian anchor tertua dibatasi span: segmen
                  // tertua <16ms hanya sah bila dy >24px dan anchor
                  // itu titik pointerdown sendiri (flick sparse
                  // sungguhan). Tanpa batas ini, sheet yang ditahan
                  // diam (sampel lama kedaluwarsa) lalu jitter naik
                  // 5px dan lepas 2ms kemudian terbaca velocity
                  // 5/8=0,63 dari anchor noise tertua dan menutup
                  // sheet yang sedang ditahan user.
                  //
                  // Segmen pendek (dy <=24px) dari anchor mana pun
                  // kini sah asal posisi lepas melewati puncak
                  // perjalanan jari grab ini >=4px: flick tahap
                  // kedua 20px/20ms sesudah sheet ditahan dulu
                  // terblokir hanya karena ada sampel lama di
                  // jendela (anchor flick bukan yang tertua dan
                  // dy-nya tidak >24px), sedangkan jitter yang
                  // hanya kembali ke puncak lama tidak melewati
                  // puncak itu dan tetap snap-back. Puncak pada
                  // saat anchor (anchor.peakY, dilacak di luar
                  // sampel) yang dibandingkan, bukan puncak akhir
                  // grab: sampel move flick itu sendiri sudah
                  // menaikkan puncak akhir mendekati posisi lepas,
                  // dan puncak lama tetap terbaca walau sampelnya
                  // sudah kedaluwarsa dari jendela atau terbuang cap. Burst
                  // pendek <16ms dari anchor tertua butuh korroborasi
                  // puncak yang lebih kuat (lihat di loop); velocity
                  // tetap memakai lantai span 8ms di bawah.
                  for (let i = 0; i < windowSamples.length; i++) {
                    const anchor = windowSamples[i];
                    const segmentDy = e.clientY - anchor.y;
                    const segmentSpan = e.timeStamp - anchor.t;
                    if (segmentDy <= 0) continue;
                    if (segmentDy <= 24 && e.clientY - anchor.peakY < 4) continue;
                    // Korroborasi lembah tidak boleh hilang hanya
                    // karena span segmen mencapai 16ms: burst
                    // 8–15ms dari anchor lembah tak terkorroborasi
                    // (tertua tanpa sampel sebelumnya, atau lompatan
                    // naik besar dari sampel sebelumnya yang basi/
                    // segar) wajib lepas melewati puncak separuh
                    // segmen (lapis 38–41), tetapi sampel noise yang
                    // sama persis — menyimpang naik 20px dari posisi
                    // tahan lalu lepas hanya 4px melewati puncak —
                    // dulu menutup sheet bila lepasnya 16ms sesudah
                    // sampel noise, bukan 15ms (segmen 24px,
                    // velocity 1,5px/ms). Satu sampel menyimpang
                    // tidak menjadi lembah asli hanya karena
                    // ditunggu 1ms lebih lama. Segmen span >=16ms
                    // dari lembah tak terkorroborasi wajib melewati
                    // puncak minimal seperempat segmen (dan >=8px)
                    // — lebih ringan dari separuh segmen jalur burst
                    // karena posisi lembah itu bertahan >=16ms
                    // sebelum lepas, tetapi lepas yang hanya kembali
                    // beberapa px melewati puncak tetap snap-back.
                    //
                    // Anchor di bawah puncak yang terbentuk saat
                    // posisi kembali dari lembah noise yang lebih
                    // dalam juga wajib terkorroborasi: sheet ditahan
                    // di puncak, satu sampel menyimpang naik 20px,
                    // sampel berikutnya kembali ke 8px di bawah
                    // puncak, lalu lepas hanya 4px melewati puncak.
                    // Anchor lembah noise-nya sendiri terblokir di
                    // atas, tetapi anchor kembali itu dulu lolos
                    // karena sampel sebelumnya berada di bawahnya
                    // (lompatan naiknya negatif), terbaca segmen
                    // 12px dan menutup sheet yang sedang ditahan —
                    // bypass persis untuk pola yang ditolak lapis
                    // 38–42, hanya bergeser satu sampel. Anchor di
                    // bawah puncak >4px yang lepasnya belum melewati
                    // ambang puncak (separuh segmen untuk burst
                    // <16ms, seperempat segmen untuk span >=16ms)
                    // kini hanya sah bila sampel sebelumnya dekat
                    // posisi anchor: lembah yang dicapai bertahap
                    // dari sisi puncak atau posisi lembah yang
                    // bertahan. Sampel sebelumnya yang jauh di
                    // bawah anchor adalah perjalanan kembali dari
                    // lembah yang lebih dalam, bukan bukti anchor
                    // ini lembah yang bertahan; lembah dalam yang
                    // asli tetap bisa menutup lewat anchor lembahnya
                    // sendiri bila dicapai bertahap, dan posisi
                    // kembali yang benar-benar ditahan menghasilkan
                    // sampel berikutnya yang dekat anchor itu.
                    // Anchor di puncak dan flick dari pointerdown
                    // tidak berubah.
                    //
                    // Kedekatan sampel sebelumnya saja belum cukup
                    // bila sampel itu berada di bawah anchor:
                    // perjalanan kembali dari lembah noise bisa
                    // berhenti di dalam allowance umum (4px basi,
                    // sampai 8px segar 16ms) atau kembali dalam
                    // dua langkah kecil, lalu lepas hanya 4px
                    // melewati puncak terbaca segmen 16px dan
                    // menutup sheet yang ditahan — bypass lapis 43
                    // yang hanya bergeser jarak kembalinya.
                    // Sampel sebelumnya di bawah anchor adalah
                    // arah kembali, bukan arah masuk lembah:
                    // allowance-nya dicap 2px (jitter posisi yang
                    // benar-benar ditahan), sedangkan sampel
                    // sebelumnya di atas anchor (lembah dicapai
                    // bertahap dari sisi puncak) memakai allowance
                    // umum yang sama. Posisi kembali yang ditahan
                    // tetap sah lewat sampel berikutnya yang
                    // posisinya sama dengan anchor itu.
                    //
                    // Allowance umum itu sendiri tidak boleh punya
                    // lantai 4px untuk sampel yang sangat segar:
                    // allowance adalah cap kecepatan masuk lembah
                    // 0,5px/ms, tetapi lantai 4px memberi jarak
                    // teleport yang sama untuk selang 0–2ms.
                    // Sheet ditahan di puncak, dua sampel
                    // menyimpang bertangga naik 16px lalu 4px lagi
                    // dalam 1ms, lalu lepas hanya 4px melewati
                    // puncak 16ms sesudah anchor terbaca segmen
                    // 24px velocity 1,5px/ms dan menutup sheet
                    // yang ditahan — sampel menyimpang pertama
                    // mengkorroborasi sampel menyimpang kedua
                    // hanya karena lantai allowance, padahal
                    // langkah 4px/1ms bukan lembah yang dicapai
                    // bertahap. Bentuk burst-nya sama lolosnya
                    // lewat lantai allowance lompatan naik di
                    // jalur burst di bawah, dan arah kembali
                    // 2px dalam 0ms ikut lolos lewat cap 2px.
                    // Sekarang allowance segar murni 0,5px/ms
                    // dengan lantai jitter 1px: selang 16ms
                    // tetap 8px dan selang 8ms tetap 4px
                    // (60/120Hz tidak berubah), hanya langkah
                    // sub-8ms yang diketatkan. Sampel basi
                    // >16ms tetap lantai 4px sebagai penyesuaian
                    // posisi yang benar-benar ditahan.
                    const valleyDepth = anchor.peakY - anchor.y;
                    const releasePastPeak = e.clientY - anchor.peakY;
                    const valleyPeakThreshold = segmentSpan >= 16
                      ? Math.max(8, segmentDy / 4)
                      : Math.max(segmentDy > 24 ? 12 : 8, segmentDy / 2);
                    if (valleyDepth > 4 && releasePastPeak < valleyPeakThreshold) {
                      if (i === 0) {
                        if (anchor.isStart !== true) continue;
                      } else {
                        const prevSample = windowSamples[i - 1];
                        const prevDistance = Math.abs(prevSample.y - anchor.y);
                        const prevSpan = anchor.t - prevSample.t;
                        const prevAllowance = prevSpan <= 16 ? Math.max(1, prevSpan / 2) : 4;
                        if (prevDistance > (prevSample.y < anchor.y
                          ? Math.min(prevAllowance, 2) : prevAllowance)) continue;
                        // Sampel tepat sebelumnya yang dekat belum
                        // cukup bila sampel itu sendiri terbentuk
                        // dari lompatan noise: sheet ditahan di
                        // puncak, satu sampel menyimpang naik 16px,
                        // sampel berikutnya naik 1px lagi dalam
                        // 1ms, lalu lepas hanya 4px melewati puncak
                        // terbaca segmen 21px dan menutup sheet yang
                        // ditahan — tangga cepat 1px lolos lantai
                        // jitter 1px lapis 45, dan bentuk kembalinya
                        // sama (lembah noise 20px, kembali 1px,
                        // anchor di 19px bawah puncak). Korroborasi
                        // wajib berantai: mundur lewat langkah yang
                        // masing-masing di dalam allowance sadar
                        // arah yang sama sampai sampel dekat puncak
                        // (lembah dicapai bertahap dari sisi puncak),
                        // atau rantai sampel lembah itu sendiri
                        // membentang >=32ms (posisi lembah benar-
                        // benar ditahan, bukan tangga sesaat).
                        // Rantai yang putus di sampel lembah dalam
                        // berumur <32ms adalah lembah yang terbentuk
                        // dari lompatan tak terkorroborasi, seberapa
                        // kecil langkah terakhirnya.
                        // Lantai jitter 1px per langkah juga tidak
                        // boleh dijumlahkan jadi tangga cepat:
                        // sampel coalesced frekuensi tinggi yang
                        // naik 1px tiap 1ms (atau 0ms, dipertahankan
                        // thinning sebagai ekstrem x) masing-masing
                        // lolos allowance langkah, dan rantainya
                        // mencapai puncak dalam 20ms untuk lembah
                        // 20px — kecepatan masuk lembah kumulatif
                        // 1px/ms, dua kali cap 0,5px/ms yang jadi
                        // dasar allowance, lalu lepas hanya 4px
                        // melewati puncak menutup sheet yang
                        // ditahan. Bentuk >=32ms-nya sama: tangga
                        // 1px/ms selama 32ms memenuhi syarat umur
                        // rantai lapis 46 padahal lembahnya tidak
                        // pernah ditahan, hanya terus naik cepat.
                        // Perjalanan naik kumulatif rantai wajib
                        // di dalam cap yang sama (0,5px/ms plus
                        // satu lantai jitter 1px untuk seluruh
                        // rantai, bukan per langkah). Lembah
                        // bertahap 60/120Hz dan lembah yang ditahan
                        // sesudah terbentuk (waktu tahan ikut
                        // dihitung) tidak berubah.
                        // Lantai jitter 1px arah kembali per
                        // langkah juga tidak boleh dijumlahkan
                        // jadi tangga kembali cepat: sheet
                        // ditahan di puncak, satu sampel noise
                        // menyimpang naik 48px, lalu sampel
                        // kembali bertangga turun 1px tiap 1ms
                        // (atau 0ms plus satu sampel tahan)
                        // ke anchor 16px di bawah puncak dalam
                        // 32ms — tiap langkah 1px lolos lantai
                        // jitter, umur rantai memenuhi syarat
                        // >=32ms, dan perjalanan naik
                        // kumulatifnya nol karena rantainya hanya
                        // berisi arah kembali, padahal kecepatan
                        // kembali kumulatifnya 1px/ms, dua kali
                        // cap 0,5px/ms, dan posisi anchor tidak
                        // pernah ditahan.
                        // Lepas hanya 4px melewati puncak lalu
                        // terbaca segmen 20px dan menutup sheet
                        // yang ditahan, bypass persis tangga naik
                        // lapis 47 hanya dibalik arahnya.
                        // Perjalanan kembali kumulatif rantai
                        // wajib di dalam cap yang sama, dihitung
                        // terpisah dari perjalanan naik agar
                        // wobble bertahap tidak dihukum dua kali:
                        // kembali bertahap 0,5px/ms, kembali lalu
                        // ditahan (waktu tahan ikut dihitung),
                        // dan jitter posisi tahan tidak berubah.
                        // Jeda basi panjang di awal rantai tidak
                        // boleh mensubsidi tangga cepat sesudahnya:
                        // sampel lembah noise 46px di bawah puncak,
                        // jeda 59ms tanpa sampel, langkah kembali
                        // 2px (allowance basi), lalu tangga kembali
                        // 1px/1ms sebanyak 28 langkah ke anchor
                        // 16px di bawah puncak — umur rantai dan
                        // cap perjalanan kumulatif lapis 47–48
                        // dihitung dari seluruh rentang termasuk
                        // jeda diamnya, jadi kecepatan kembali
                        // aktif 1px/ms lolos cap 0,5px/ms dan
                        // syarat umur >=32ms, padahal posisi
                        // anchor tidak pernah ditahan. Bentuk
                        // tangga naiknya sama. Cap perjalanan kini
                        // memakai rentang efektif: tiap langkah
                        // menyumbang maksimal 16ms (satu frame
                        // lambat), sehingga waktu diam sebelum
                        // tangga mulai tidak menjadi jatah gerak
                        // cepat. Umur rantai untuk syarat ditahan
                        // >=32ms tetap memakai waktu nyata, jadi
                        // lembah yang benar-benar ditahan diam
                        // tetap terkorroborasi, dan tangga
                        // bertahap 0,5px/ms dengan jeda tahan di
                        // tengah tidak berubah.
                        // Cap 16ms per langkah basi itu sendiri
                        // masih mensubsidi tangga yang lebih
                        // pendek: lembah noise 28px di bawah
                        // puncak, jeda 59ms, langkah kembali 2px,
                        // lalu tangga kembali 1px/1ms sebanyak
                        // 10 langkah ke anchor 16px di bawah
                        // puncak — perjalanan kembali 12px di
                        // dalam cap seluruh rantai (rentang
                        // efektif 26ms), padahal 10px terakhirnya
                        // bergerak 1px/ms dan posisi anchor tidak
                        // pernah ditahan. Jeda basi di tengah
                        // rantai memberi subsidi yang sama ke
                        // tangga sesudahnya, termasuk bentuk
                        // naiknya (turun bertahap ke lembah,
                        // jeda basi, lalu tangga naik 1px/1ms).
                        // Cap kumulatif
                        // kini wajib lolos untuk setiap suffix
                        // rantai yang berakhir di anchor, bukan
                        // hanya seluruh rantai: akumulasi mundur
                        // dari anchor memeriksa cap pada tiap
                        // langkah, jadi waktu diam sebelum tangga
                        // mulai tidak masuk hitungan suffix
                        // tangga itu sendiri. Waktu tahan sesudah
                        // tangga (di dekat anchor) tetap ikut
                        // suffix dan tetap mengkorroborasi, sama
                        // seperti lembah/kembali bertahap dan
                        // jeda tahan di tengah gerakan bertahap.
                        let chainStart = i;
                        let chainReachesPeak = false;
                        let chainUpwardTravel = 0;
                        let chainReturnTravel = 0;
                        let chainEffectiveSpan = 0;
                        let chainSuffixTooFast = false;
                        for (let j = i - 1; j >= 0; j--) {
                          const earlier = windowSamples[j];
                          const later = windowSamples[j + 1];
                          const stepSpan = later.t - earlier.t;
                          const stepAllowance = stepSpan <= 16 ? Math.max(1, stepSpan / 2) : 4;
                          if (Math.abs(earlier.y - later.y) > (earlier.y < later.y
                            ? Math.min(stepAllowance, 2) : stepAllowance)) break;
                          chainStart = j;
                          chainEffectiveSpan += Math.min(stepSpan, 16);
                          chainUpwardTravel += Math.max(0, earlier.y - later.y);
                          chainReturnTravel += Math.max(0, later.y - earlier.y);
                          if (chainUpwardTravel > 1 + chainEffectiveSpan / 2
                            || chainReturnTravel > 1 + chainEffectiveSpan / 2) {
                            chainSuffixTooFast = true;
                            break;
                          }
                          if (anchor.peakY - earlier.y <= 4) {
                            chainReachesPeak = true;
                            break;
                          }
                        }
                        if (chainSuffixTooFast) continue;
                        if (!chainReachesPeak
                          && anchor.t - windowSamples[chainStart].t < 32) continue;
                      }
                    }
                    if (i === 0) {
                      // Identitas pointerdown dari penanda sampel,
                      // bukan kesamaan koordinat: sampel lama yang
                      // kebetulan kembali persis ke titik sentuh
                      // sesudah sheet ditarik jauh lalu ditahan bisa
                      // menjadi anchor tertua (sampel sebelumnya
                      // kedaluwarsa dari jendela atau terbuang cap)
                      // dan dulu menyamar sebagai pointerdown,
                      // melewati korroborasi puncak di bawah —
                      // lepas yang hanya beberapa px melewati puncak
                      // terbaca flick sparse >24px dan menutup sheet
                      // yang sedang ditahan. Sampel move tidak pernah
                      // membawa penanda ini.
                      const anchorIsStart = anchor.isStart === true;
                      // Burst 8–15ms dari anchor tertua non-pointerdown
                      // dengan dy >24px dulu ditolak mutlak, padahal
                      // burst yang sama sah bila ada satu sampel lama
                      // lagi di jendela (anchor bukan tertua, jalur
                      // terkorroborasi di bawah). Sheet yang ditahan
                      // >120ms membuat sampel lama kedaluwarsa, jadi
                      // anchor awal burst menjadi yang tertua: tahan
                      // di dy 30 lalu jentik 32px dalam 12ms snap-back,
                      // sedangkan jentik 24px tertutup dan jentik
                      // 32px ber-span 16ms juga tertutup — flick yang
                      // lebih besar justru gagal. Cap 64 yang membuang
                      // sampel lama memberi lubang yang sama. Tanpa
                      // sampel sebelumnya, korroborasinya dari puncak
                      // perjalanan jari: posisi lepas wajib melewati
                      // anchor.peakY sejauh minimal separuh segmen
                      // (dan >=12px), artinya sebagian besar segmen
                      // adalah wilayah baru di bawah puncak, bukan
                      // sekadar kembali ke posisi normal sesudah satu
                      // sampel noise menyimpang naik. Sampel noise
                      // yang lepasnya hanya beberapa px melewati
                      // puncak tetap ditolak; burst lembah dalam yang
                      // lepasnya belum separuh segmen melewati puncak
                      // juga tetap snap-back pada jalur tertua ini
                      // (satu sampel tertua tidak bisa membedakan
                      // lembah asli dari noise), sedangkan jalur
                      // anchor non-tertua dan span >=16ms tidak berubah.
                      const corroboratedOldestBurst = segmentSpan >= 8
                        && segmentDy > 24
                        && e.clientY - anchor.peakY >= Math.max(12, segmentDy / 2);
                      // Burst pendek 12–24px dari anchor tertua dulu
                      // lolos tanpa korroborasi apa pun, termasuk
                      // span <8ms: sheet yang ditahan >120ms (sampel
                      // lama kedaluwarsa, anchor noise jadi tertua)
                      // lalu satu sampel menyimpang naik 20px dan
                      // lepas kembali hanya 4px melewati puncak
                      // dalam 10ms terbaca segmen 24px velocity
                      // 2,4px/ms dan menutup sheet yang sedang
                      // ditahan, padahal hampir seluruh segmennya
                      // hanya kembali ke posisi normal. Jalur
                      // non-tertua menolaknya lewat cek lompatan
                      // naik dari sampel sebelumnya, tetapi anchor
                      // tertua tidak punya sampel sebelumnya, jadi
                      // korroborasinya sama seperti burst >24px di
                      // atas: span >=8ms dan posisi lepas melewati
                      // anchor.peakY sejauh minimal separuh segmen
                      // (dan >=8px). Flick tahap kedua sungguhan
                      // dari posisi tahan melewati puncak sejauh
                      // seluruh segmennya dan tetap tertutup;
                      // flick dari lembah yang lepasnya separuh
                      // segmen melewati puncak juga tetap sah.
                      const corroboratedOldestShortBurst = segmentSpan >= 8
                        && segmentDy >= 12 && segmentDy <= 24
                        && e.clientY - anchor.peakY >= Math.max(8, segmentDy / 2);
                      if (segmentSpan < 16 && !(segmentDy > 24 && anchorIsStart)
                        && !corroboratedOldestShortBurst
                        && !corroboratedOldestBurst) continue;
                    } else if (segmentSpan < 16) {
                      // Pengecualian burst akselerasi terkorroborasi:
                      // span 8–15ms sah asal segmennya cukup panjang
                      // (>=16px, atau >=12px pada jalur tahap kedua
                      // fingerDy >24px), posisi lepas melewati
                      // puncak perjalanan jari >=4px, dan anchor-nya
                      // bukan lompatan naik sesaat dari sampel
                      // sebelumnya. Sampel noise yang menyimpang
                      // naik jauh dalam satu langkah lalu kembali ke
                      // posisi normal tetap ditolak: lompatan naiknya
                      // melebihi gerak naik wajar selama selang
                      // sampel sebelumnya (0,5px/ms, lantai jitter
                      // 1px; sampel basi tetap 4px). Anchor lembah
                      // hasil gerakan naik
                      // bertahap tetap sah karena sampel tepat
                      // sebelumnya sudah dekat dengan anchor.
                      const prevSample = windowSamples[i - 1];
                      const upwardJump = prevSample.y - anchor.y;
                      const upwardSpan = anchor.t - prevSample.t;
                      // Allowance lompatan naik tidak boleh membesar
                      // tanpa batas mengikuti umur sampel sebelumnya:
                      // sheet yang ditahan diam ~100ms (tidak ada
                      // sampel move, sampel lama masih di jendela)
                      // lalu satu sampel noise menyimpang naik 20px
                      // dan lepas kembali hanya 4px melewati puncak
                      // dalam 10ms dulu lolos karena allowance-nya
                      // 100/2=50px, terbaca segmen 24px velocity
                      // 2,4px/ms dan menutup sheet yang sedang
                      // ditahan — pola yang sama persis dengan noise
                      // anchor tertua yang ditolak lapis 38/39, hanya
                      // beda ada satu sampel basi di jendela. Sampel
                      // sebelumnya yang basi bukan bukti anchor itu
                      // lembah hasil gerakan naik bertahap: gerakan
                      // bertahap sungguhan menghasilkan sampel move
                      // antara, jadi sampel tepat sebelumnya dekat
                      // waktu dan posisinya. Allowance 0,5px/ms
                      // (maks 8px) hanya untuk sampel sebelumnya
                      // yang segar (selang <=16ms): membatasi
                      // allowance basi di 8px saja masih menyisakan
                      // noise naik 8px sesudah tahan ~100ms yang
                      // lepasnya hanya 4px melewati puncak terbaca
                      // segmen 12px dan menutup, padahal anchor yang
                      // sama tanpa sampel basi (tertua, lapis 39)
                      // wajib melewati puncak >=8px. Sampel basi
                      // hanya memberi lantai 4px; lompatan naik
                      // lebih besar dari allowance hanya sah bila
                      // posisi lepas melewati puncak sejauh minimal
                      // separuh segmen (dan >=8px, >=12px untuk
                      // segmen >24px), korroborasi yang sama dengan
                      // burst anchor tertua lapis 38/39 — sebagian
                      // besar segmen wilayah baru di bawah puncak,
                      // bukan sekadar kembali ke posisi normal.
                      const corroboratedBurst = segmentSpan >= 8
                        && segmentDy >= (fingerDy > 24 ? 12 : 16)
                        && e.clientY - anchor.peakY >= 4
                        && (upwardJump <= (upwardSpan <= 16 ? Math.max(1, upwardSpan / 2) : 4)
                          || e.clientY - anchor.peakY >= Math.max(segmentDy > 24 ? 12 : 8, segmentDy / 2));
                      if (!corroboratedBurst) continue;
                    }
                    let segmentMinX = Math.min(anchor.x, e.clientX);
                    let segmentMaxX = Math.max(anchor.x, e.clientX);
                    for (let j = i + 1; j < windowSamples.length; j++) {
                      segmentMinX = Math.min(segmentMinX, windowSamples[j].x);
                      segmentMaxX = Math.max(segmentMaxX, windowSamples[j].x);
                    }
                    const segmentDx = segmentMaxX - segmentMinX;
                    if (segmentDy < segmentDx) continue;
                    // Segmen yang tidak memenuhi gerbang flick pendek
                    // di bawah (perjalanan jari total <=24px tetapi
                    // segmennya <16px) tidak boleh memenangkan
                    // pemilihan segmen tercepat: flick yang
                    // berakselerasi di akhir (mis. 6px dalam 20ms
                    // lalu 15px dalam 16ms, total 21px) segmen
                    // akhirnya tercepat tetapi dy-nya 15px, sehingga
                    // flickDy terpilih 15px dan gerbang >=16px
                    // menolaknya, padahal segmen utuh dari titik
                    // sentuh (21px/36ms) sah sebagai flick pendek.
                    // Kelayakan gerbang dinilai per segmen sebelum
                    // memilih yang tercepat, sama seperti dominansi
                    // vertikal di atas. Jalur fingerDy >24px (tahap
                    // kedua pendek sesudah sheet bergeser jauh)
                    // tidak berubah: segmen pendek tetap boleh
                    // memenangkan pemilihan di jalur itu.
                    if (fingerDy <= 24 && segmentDy < 16) continue;
                    const segmentVelocity = segmentDy / (i === 0 ? Math.max(segmentSpan, 8) : segmentSpan);
                    if (segmentVelocity > velocity) {
                      velocity = segmentVelocity;
                      flickDx = segmentDx;
                      flickDy = segmentDy;
                    }
                  }
                  // Jari sudah berbalik naik jauh dari puncak jendela:
                  // user menarik sheet kembali, bukan flick menutup,
                  // walau rata-rata jendela masih positif.
                  // Puncak jendela dari sampel atau pelacak di luar
                  // sampel: cap 64 pada coalesced zigzag frekuensi
                  // tinggi bisa membuang sampel puncak yang masih
                  // di dalam jendela, dan guard reversal tidak
                  // boleh buta karenanya.
                  const peakY = Math.max(
                    ...windowSamples.map((sample) => sample.y),
                    drag.peakWindow.t >= e.timeStamp - 120 && drag.peakWindow.t <= e.timeStamp
                      ? drag.peakWindow.y : Number.NEGATIVE_INFINITY,
                  );
                  if (peakY - e.clientY > 16) velocity = Math.min(velocity, 0);
                }
                // Geser dominan horizontal bukan swipe tutup: flick
                // wajib vertikal dominan di jendela velocity-nya
                // sendiri (geseran horizontal lama di awal drag tidak
                // memblokir flick turun bersih di akhir, dan sebaliknya
                // gerakan menyamping di akhir tidak lolos hanya karena
                // total dx kecil), geser lambat wajib dy setidaknya
                // separuh jarak horizontal total.
                // Rentang horizontal penuh grab ini, bukan dx neto:
                // zigzag menyamping lebar yang kembali ke x awal
                // terbaca dx neto ~0 dan geser lambatnya menutup
                // sheet walau perjalanan horizontalnya jauh lebih
                // besar dari dy, tidak konsisten dengan dominansi
                // rentang di jalur flick.
                const dx = Math.max(drag.maxX, e.clientX) - Math.min(drag.minX, e.clientX);
                // Flick turun cepat menutup walau jarak pendek, seperti
                // bottom sheet e-wallet; geser lambat tetap threshold 80px.
                // Dominansi vertikal flick diukur pada segmen
                // velocity-nya sendiri (flickDy vs flickDx dari anchor
                // yang sama), bukan perjalanan jari total: segmen
                // akhir diagonal dominan menyamping tidak lolos hanya
                // karena total perjalanan jari vertikalnya besar.
                // Jalur lambat juga wajib ada gerakan turun pada
                // grab ini: re-grab di tengah snap-back mewarisi
                // baseDy >80 dari animasi yang sudah diputuskan
                // snap-back, dan melepasnya diam/bergerak naik
                // tidak boleh membalik keputusan itu jadi tutup
                // hanya karena dy total warisan melewati threshold.
                // Melintasi threshold dari bawah pada grab ini
                // tetap menutup; warisan di atas threshold butuh
                // gerakan turun lanjutan >8px sebagai niat tutup.
                const slowClose = dy > 80 && dy > dx / 2 && fingerDy > 0 && (drag.baseDy <= 80 || fingerDy > 8);
                // Flick pendek sah tidak boleh terblokir gerbang
                // perjalanan jari total >24px: jentik 16–24px dari
                // diam, flick sesudah gerakan naik (perjalanan
                // segmen dari lembah >24px tetapi posisi lepas
                // hanya belasan px di bawah titik sentuh), dan
                // re-grab snap-back yang dijentik turun lagi
                // semuanya segmen flick yang sudah lolos uji
                // puncak/span/dominansi di atas, tetapi snap-back
                // hanya karena fingerDy totalnya <=24px. Segmen
                // pendek tetap wajib >=16px dan posisi lepas
                // >=12px di bawah titik sentuh grab ini: jitter
                // tangkap-sheet <16px tidak menutup, dan flick
                // naik-jauh-lalu-turun yang posisi lepasnya masih
                // di atas titik sentuh (sheet belum bergeser
                // turun) juga tidak menutup. Jalur lama
                // fingerDy >24px (termasuk tahap kedua pendek
                // sesudah sheet bergeser jauh) tidak berubah.
                const flickClose = velocity > 0.5 && flickDy >= flickDx
                  && (fingerDy > 24 || (fingerDy >= 12 && flickDy >= 16));
                if (slowClose || flickClose) { closeMobileSheet(); return; }
                snapSheetBack();
              }}
              onPointerCancel={(e) => {
                // Cancel pointer kedua (multi-touch) tidak boleh mereset
                // drag aktif pointer pertama di tengah geser.
                if (!sheetDragRef.current || sheetDragRef.current.pointerId !== e.pointerId) return;
                sheetDragRef.current = null;
                snapSheetBack();
              }}
              onLostPointerCapture={(e) => {
                if (!sheetDragRef.current || sheetDragRef.current.pointerId !== e.pointerId) return;
                sheetDragRef.current = null;
                snapSheetBack();
              }}
            >
              <div className="w-10 h-1.5 rounded-full bg-slate-300/80" />
            </div>

            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 id="mobile-more-sheet-title" className="font-display font-bold text-base text-slate-900">{t('menu.allMenus')}</h3>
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
                      onKeyDown={handleRadioGroupKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown}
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
            onClick={() => {
              // Sheet modal di atas header: dropdown yang masih terbuka
              // akan tertutup backdrop tetapi tetap bisa menerima fokus
              // trap — tutup dulu, ref sinkron untuk Escape berikutnya.
              if (!isMobileSheetOpen) {
                setIsThemeMenuOpen(false);
                setIsNotificationsOpen(false);
                dropdownOpenRef.current = false;
              }
              setIsMobileSheetOpen((v) => !v);
            }}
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
