import React, { useState, useEffect, useRef } from 'react';
import { NotificationSettings, ThemeMode } from '../types';
import { ACCENT_COLORS, CURATED_THEMES, normalizeAccent, normalizeThemeMode } from '../utils/theme';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';
import {
  Settings,
  BellRing,
  Send,
  Info,
  Check,
  Save,
  Link2,
  Unlink,
  CheckCircle2,
  Sparkles,
  Smartphone,
  Loader2,
  ShieldCheck,
  Download,
  Laptop,
  CheckCircle,
  FileText,
  AlertCircle,
  Palette,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import { TelegramLinkModal } from './TelegramLinkModal';
import { UserFeedbackHost, userConfirm } from './UserFeedback';
import { LanguageToggle, useLanguage } from '../i18n';


// Alias type-ahead aksen: nama EN (kamus i18n) + sinonim umum, agar
// bisa diketik di mode ID maupun EN (mis. "pink"/"rose" -> Merah Muda,
// "teal" -> Toska, "amber" -> Kuning Tua). Nama ID dari aria-label.
const ACCENT_TYPEAHEAD_NAMES: Record<string, string> = {
  blue: 'Blue|Navy|Dongker|Sky|Langit|Laut|Samudra|Ocean|Sea|Royal',
  emerald: 'Emerald|Green|Hijau|Botol|Permata|Jade|Giok',
  violet: 'Purple|Violet|Lavender|Lilac|Nila|Anggur|Grape',
  rose: 'Rose|Pink|Magenta|Fuchsia|Merah|Red|Jambu|Blush|Sakura',
  amber: 'Dark Yellow|Amber|Yellow|Kuning|Orange|Oranye|Cokelat|Coklat|Brown|Gold|Emas|Kunyit|Tembaga|Copper|Mustard',
  teal: 'Teal|Cyan|Tosca|Turquoise|Pirus|Biru Kehijauan|Aquamarine|Aqua',
  slate: 'Slate Black|Slate|Black|Hitam|Abu|Gray|Grey|Dark|Gelap|Arang|Grafit|Graphite|Charcoal',
};

// Alias type-ahead tema: shortName + sinonim ID (lihat Navbar).
const THEME_TYPEAHEAD_NAMES: Record<string, string> = {
  clean: 'Bersih|Putih|Utama|Rekomendasi|Recommended|Default|Bawaan|Light|Terang|Siang|Cerah|Bright|Day|Daylight|Ruang Lega|Mudah Dibaca|Readable|Spacious',
  neobrutalism: 'Brutal|Berani|Neo|Tegas|Light|Terang|Siang|Cerah|Bright|Day|Garis Tepi|Lega|Mudah Dibaca|Bold',
  fintech_light: 'Kabut|Abu|Mist|Biru Keabuan|Light|Terang|Siang|Cerah|Bright|Day|Tidak Menyilaukan|Lembut|Soft',
  wealth_elite: 'Hangat|Krem|Cream|Pasir|Light|Terang|Siang|Cerah|Bright|Day|Nyaman|Cozy',
  fintech_dark: 'Gelap|Hitam|Black|Biru Tua|Dongker|Dark|Malam|Night|Redup|Kontras Jelas',
  aurora_finance: 'Zamrud|Hijau|Green|Aurora|Dark|Gelap|Hitam|Black|Malam|Night|Redup|Tenang|Calm|Mudah Dibaca',
};

// Roving tabindex radiogroup: panah/Home/End memilih + fokus mengikuti.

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
  const keys = ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'];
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
      && getComputedStyle(item).visibility !== 'hidden'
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
  // sync/event yang sama berulang kali.
  if (items[target].getAttribute('aria-checked') !== 'true') items[target].click();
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

// Setting notifikasi berasal dari storage/server dan bisa korup (boolean
// string "false", chat ID ber-spasi/fullwidth, hari objek, jam mustahil):
// toggle/isian tidak boleh crash atau menyala palsu.
const cleanText = (v: unknown, fallback = '', cap = 200): string => {
  if (typeof v !== 'string' && typeof v !== 'number') return fallback;
  const clean = String(v).normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim();
  return clean ? [...clean].slice(0, cap).join('') : fallback;
};
const foldDigits = (v: string): string => v.normalize('NFKC')
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
  .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
  .replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09E6))
  .replace(/[\u0E50-\u0E59]/g, (d) => String(d.charCodeAt(0) - 0x0E50));
// Boolean ketat: "false"/"0"/"nonaktif" tidak boleh truthy menyalakan
// Telegram/push/pengingat yang sebenarnya dimatikan admin/user.
const strictBool = (v: unknown): boolean => {
  if (v === true || v === 1) return true;
  if (typeof v !== 'string') return false;
  return ['true', '1', 'aktif', 'ya', 'on', 'yes'].includes(foldDigits(v).trim().toLowerCase());
};
// Chat ID Telegram: angka (grup bisa negatif). Tempelan ber-spasi/strip/
// fullwidth dibersihkan; huruf lain = tidak sah (''), bukan disimpan mentah
// lalu pengingat diam-diam gagal selamanya.
const cleanChatId = (v: unknown): string => {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const t = foldDigits(String(v)).replace(/[\s.-]/g, (m, off) => (m === '-' && off === 0 ? '-' : ''));
  return /^-?\d{1,20}$/.test(t) ? t : '';
};
const cleanDays = (v: unknown): number => {
  const raw = typeof v === 'number' ? v
    : typeof v === 'string' && /^\d+$/.test(foldDigits(v).trim()) ? Number(foldDigits(v).trim())
    : NaN;
  if (!Number.isFinite(raw)) return 3;
  return Math.min(30, Math.max(1, Math.round(raw)));
};
const cleanTime = (v: unknown): string => {
  const t = foldDigits(cleanText(v, '', 10));
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '08:00';
  const [h, min] = [Number(m[1]), Number(m[2])];
  return h <= 23 && min <= 59 ? `${String(h).padStart(2, '0')}:${m[2]}` : '08:00';
};
const DEFAULT_DAILY_NOTE = 'Jangan impulsif buying, jangan lapar mata, ingat goals';
const normalizeSettings = (raw: any): NotificationSettings => ({
  telegramChatId: cleanChatId(raw?.telegramChatId),
  telegramUsername: cleanText(raw?.telegramUsername, '', 64).replace(/^@+/, ''),
  telegramFirstName: cleanText(raw?.telegramFirstName, '', 80),
  telegramLinkedAt: cleanText(raw?.telegramLinkedAt, '', 64),
  telegramEnabled: strictBool(raw?.telegramEnabled) && !!cleanChatId(raw?.telegramChatId),
  pushEnabled: strictBool(raw?.pushEnabled),
  dueReminderDays: cleanDays(raw?.dueReminderDays),
  dailyReminderNote: typeof raw?.dailyReminderNote === 'string'
    ? [...raw.dailyReminderNote.normalize('NFKC')].slice(0, 1000).join('')
    : DEFAULT_DAILY_NOTE,
  dailyReminderTime: cleanTime(raw?.dailyReminderTime),
  dailyReminderEnabled: strictBool(raw?.dailyReminderEnabled),
});
const serverErrorText = (data: any, fallback: string): string =>
  cleanText(data?.error, fallback, 300) || fallback;
const fetchJsonTimeout = async (url: string, init: RequestInit = {}, ms = 15000): Promise<{ res: Response; data: any }> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    return { res, data };
  } finally { clearTimeout(timer); }
};
const escapeTelegramHtml = (v: string): string =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pushPermission = (): NotificationPermission | 'unsupported' =>
  typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';

interface SettingsViewProps {
  isStandalone?: boolean;
  settings: NotificationSettings;
  setSettings: React.Dispatch<React.SetStateAction<NotificationSettings>>;
  showToast: (msg: string) => void;
  userId?: string;
  onOpenInstallModal?: () => void;
  themeMode?: ThemeMode;
  setThemeMode?: (theme: ThemeMode) => void;
  accentColor?: string;
  setAccentColor?: (accent: string) => void;
  onResetData?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  setSettings,
  showToast,
  userId: propUserId,
  onOpenInstallModal,
  isStandalone = false,
  themeMode = 'clean',
  setThemeMode,
  accentColor = 'blue',
  setAccentColor,
  onResetData,
}) => {
  const normalizedTheme = normalizeThemeMode(themeMode);
  const { t, lang } = useLanguage();
  const [localSettings, setLocalSettings] = useState<NotificationSettings>(() => normalizeSettings(settings));
  const [daysText, setDaysText] = useState<string>(() => String(normalizeSettings(settings).dueReminderDays));
  // Field yang sedang diedit user tidak boleh tertimpa salinan settings
  // dari polling/parent (dulu useEffect menimpa semua: ketikan chat ID
  // manual + hari pengingat hilang sendiri sebelum sempat disimpan).
  const dirtyRef = useRef<Set<string>>(new Set());
  const localRef = useRef(localSettings);
  localRef.current = localSettings;
  const busyRef = useRef<Set<string>>(new Set());
  const markDirty = (...fields: string[]) => fields.forEach((f) => dirtyRef.current.add(f));
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [testingTelegram, setTestingTelegram] = useState<boolean>(false);
  const [disconnecting, setDisconnecting] = useState<boolean>(false);
  const [showManualInput, setShowManualInput] = useState<boolean>(false);

  // Identitas Telegram/pengingat hanya akun yang sedang masuk. Fallback
  // user_id mentah/email karangan lama bisa memutuskan/mengirim atas nama
  // akun lain di browser bersama; prop yang tidak se-inbox diabaikan.
  const authIdentity = getCurrentAuthIdentity();
  const effectiveUserId = authIdentity.key &&
    (!propUserId || canonicalEmailKey(propUserId) === authIdentity.key)
    ? authIdentity.email
    : '';

  useEffect(() => {
    const incoming = normalizeSettings(settings);
    setLocalSettings((prev) => {
      const merged = { ...incoming };
      dirtyRef.current.forEach((field) => {
        (merged as any)[field] = (prev as any)[field];
      });
      return merged;
    });
    if (!dirtyRef.current.has('dueReminderDays')) setDaysText(String(incoming.dueReminderDays));
  }, [settings]);

  const handleSave = () => {
    const rawChatId = cleanText(localRef.current.telegramChatId, '', 40);
    const chatId = cleanChatId(rawChatId);
    if (rawChatId && !chatId) {
      showToast('Chat ID Telegram harus berupa angka. Periksa lagi sebelum menyimpan.');
      return;
    }
    const days = cleanDays(daysText);
    const pushOn = strictBool(localRef.current.pushEnabled) && pushPermission() === 'granted';
    const saved: NotificationSettings = {
      ...normalizeSettings(localRef.current),
      telegramChatId: chatId,
      telegramEnabled: !!chatId && strictBool(localRef.current.telegramEnabled),
      pushEnabled: pushOn,
      dueReminderDays: days,
    };
    dirtyRef.current.clear();
    setDaysText(String(days));
    setLocalSettings(saved);
    setSettings(saved);
    showToast(strictBool(localRef.current.pushEnabled) && !pushOn
      ? 'Pengaturan disimpan. Push belum aktif karena izin notifikasi browser belum diberikan.'
      : 'Pengaturan notifikasi berhasil disimpan');
  };

  const handleModalLinked = (newSettings: Partial<NotificationSettings>) => {
    // Basis salinan terakhir (ref), bukan closure saat modal dibuka:
    // editan selama modal terbuka tidak boleh hilang tertimpa.
    const updated = normalizeSettings({
      ...localRef.current,
      ...newSettings,
      telegramEnabled: true,
    });
    dirtyRef.current.delete('telegramChatId');
    setLocalSettings(updated);
    setSettings(updated);
  };

  const handleDisconnectTelegram = async () => {
    if (busyRef.current.has('disconnect')) return;
    if (!effectiveUserId) { showToast('Masuk dulu sebelum memutuskan Telegram.'); return; }
    busyRef.current.add('disconnect');
    const disconnectConfirmed = await userConfirm(
      'Apakah kamu yakin ingin memutuskan koneksi bot Telegram? Kamu bisa menghubungkannya lagi kapan saja.',
      { title: 'Putuskan Koneksi Telegram', confirmLabel: 'Ya, putuskan', danger: true },
    );
    if (!disconnectConfirmed) { busyRef.current.delete('disconnect'); return; }
    setDisconnecting(true);
    try {
      const { res, data } = await fetchJsonTimeout('/api/telegram/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: effectiveUserId }),
      });
      if (res.ok && data?.success === true) {
        const cleared: NotificationSettings = {
          ...localRef.current,
          telegramChatId: '',
          telegramUsername: '',
          telegramFirstName: '',
          telegramLinkedAt: '',
          telegramEnabled: false,
        };
        setLocalSettings(cleared);
        setSettings(cleared);
        dirtyRef.current.delete('telegramChatId');
        showToast('Koneksi Telegram berhasil diputuskan');
      } else {
        showToast(serverErrorText(data, 'Gagal memutuskan koneksi'));
      }
    } catch {
      showToast('Terjadi kesalahan jaringan');
    } finally {
      busyRef.current.delete('disconnect');
      setDisconnecting(false);
    }
  };

  const requestPushPermission = async () => {
    if (pushPermission() === 'unsupported') {
      showToast('Browser ini tidak mendukung desktop notification');
      return;
    }
    if (busyRef.current.has('push-permission')) return;
    busyRef.current.add('push-permission');
    try {
      let permission: NotificationPermission;
      try {
        permission = await Notification.requestPermission();
      } catch {
        showToast('Permintaan izin notifikasi gagal di browser ini.');
        return;
      }
      if (permission === 'granted') {
        const updated = { ...localRef.current, pushEnabled: true };
        setLocalSettings(updated);
        setSettings(updated);
        // Konstruktor Notification melempar di Android Chrome (wajib lewat
        // service worker): izin tetap sah, jangan crash/jangan klaim tampil.
        try {
          new Notification('Notifikasi Berhasil Diaktifkan!', {
            body: 'Kamu akan menerima pengingat tagihan melalui notifikasi browser.',
          });
          showToast('Izin notifikasi browser diberikan');
        } catch {
          showToast('Izin notifikasi diberikan. Notifikasi tampil lewat aplikasi terpasang di perangkat ini.');
        }
      } else {
        const updated = { ...localRef.current, pushEnabled: false };
        setLocalSettings(updated);
        setSettings(updated);
        showToast('Izin notifikasi ditolak');
      }
    } finally {
      busyRef.current.delete('push-permission');
    }
  };

  const testTelegram = async () => {
    const chatId = cleanChatId(localRef.current.telegramChatId);
    if (!chatId) {
      showToast('Silakan hubungkan bot Telegram terlebih dahulu');
      return;
    }
    if (busyRef.current.has('test-telegram')) return;
    busyRef.current.add('test-telegram');
    setTestingTelegram(true);
    try {
      const username = cleanText(localRef.current.telegramUsername, '', 64).replace(/^@+/, '');
      const userTag = username ? `@${escapeTelegramHtml(username)}` : 'Pengguna';
      const { res, data } = await fetchJsonTimeout('/api/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId,
          message: `✅ <b>Portal Uang Notifikasi Uji Coba</b>\n\nHalo ${userTag}! Notifikasi Telegram kamu berfungsi dengan sempurna.`,
        }),
      });
      if (res.ok && data?.success === true) {
        showToast('✅ Pesan uji coba berhasil dikirim ke Telegram kamu!');
      } else {
        showToast('Gagal mengirim pesan: ' + serverErrorText(data, 'Terjadi kesalahan'));
      }
    } catch {
      showToast('Terjadi kesalahan saat menghubungi server');
    } finally {
      busyRef.current.delete('test-telegram');
      setTestingTelegram(false);
    }
  };

  const testPush = () => {
    if (strictBool(localSettings.pushEnabled) && pushPermission() === 'granted') {
      try {
        new Notification('Portal Uang Reminder', {
          body: 'Ini adalah uji coba notifikasi desktop/push browser.',
        });
        showToast('Notifikasi push berhasil diuji coba');
      } catch {
        showToast('Izin push aktif, tetapi browser ini menampilkan notifikasi lewat aplikasi terpasang.');
      }
    } else {
      showToast('Push notifikasi belum aktif atau belum diizinkan');
    }
  };

  const isTelegramConnected = !!cleanChatId(localSettings.telegramChatId);
  const pushActuallyOn = strictBool(localSettings.pushEnabled) && pushPermission() === 'granted';

  return (
    <div className="space-y-6 max-w-5xl animate-fadeIn">
      <UserFeedbackHost />
      {/* Top Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">Pengaturan &amp; Tampilan</h2>
          </div>
          <p className="text-slate-500 text-xs sm:text-sm">
            Pilih mode warna favorit kamu, atur integrasi Bot Telegram, dan notifikasi pengingat.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-5 min-h-[44px] rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm shadow-blue-600/20"
        >
          <Save className="w-4 h-4" />
          <span>Simpan Pengaturan</span>
        </button>
      </div>

            {/* Language Picker Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base">{t('settings.language')}</h3>
          <p className="text-xs text-slate-500">{t('settings.languageDesc')}</p>
          <p className="text-xs text-slate-400 mt-1">{t('settings.indonesian')} / {t('settings.english')}</p>
        </div>
        <LanguageToggle />
      </div>

      {/* Color Theme Mode Picker Card */}
      {setThemeMode && (
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
                <Palette className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Tema &amp; Warna Aksen</h3>
                <p className="text-xs text-slate-500">
                  Pilih tema total, lalu warna aksen. Rekomendasi kami Clean: paling bersih dan mudah dibaca.
                </p>
              </div>
            </div>
          </div>

          <div role="radiogroup" aria-label="Pilihan tema" className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {CURATED_THEMES.map((theme, themeIdx) => {
              const selected = normalizedTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={selected} aria-posinset={themeIdx + 1} aria-setsize={CURATED_THEMES.length}
                  tabIndex={selected ? 0 : -1}
                  onKeyDown={handleRadioGroupKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown} onKeyUp={handleRadioGroupKeyUp}
                  aria-label={`Tema ${theme.name}. ${theme.description}${theme.recommended ? '. Rekomendasi' : ''}`}
                  data-typeahead-names={THEME_TYPEAHEAD_NAMES[theme.id]}
                  onClick={(e) => {
                    setThemeMode(theme.id);
                    if (e.detail > 0) showToast(`Tema diubah ke ${theme.name}`);
                  }}
                  className={`scroll-mt-28 p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                    selected
                      ? 'bg-[#EFF6FF] border-blue-300 ring-2 ring-[#2563EB]/25'
                      : 'bg-slate-50 border-slate-200/80 hover:border-blue-300'
                  }`}
                >
                  {/* Mini App Preview */}
                  <div
                    className="w-full h-16 rounded-xl p-2 flex flex-col justify-between border border-slate-300/40"
                    style={{ backgroundColor: theme.swatches.canvas }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="w-6 h-1.5 rounded-full" style={{ backgroundColor: theme.swatches.accent }} />
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: theme.swatches.ink, opacity: 0.65 }} />
                    </div>
                    <div
                      className="w-full h-7 rounded-lg px-2 flex items-center justify-between"
                      style={{ backgroundColor: theme.swatches.card }}
                    >
                      <span className="w-8 h-1.5 rounded-full" style={{ backgroundColor: theme.swatches.ink, opacity: 0.7 }} />
                      <span className="w-4 h-2.5 rounded" style={{ backgroundColor: theme.swatches.accent }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        {theme.name}
                        {theme.recommended && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">Rekomendasi</span>
                        )}
                      </div>
                      <div className="text-[11px] leading-snug text-slate-500">{theme.description}</div>
                    </div>
                    {selected && (
                      <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {setAccentColor && (
            <div className="pt-1">
              <div className="text-xs font-bold text-slate-900 mb-1">Warna Aksen</div>
              <p className="text-[11px] text-slate-500 mb-3">Berlaku untuk tombol, menu aktif, dan kartu saldo. Semua pilihan kontrasnya aman dan tetap terbaca.</p>
              <div role="radiogroup" aria-label="Pilihan warna aksen" className="flex flex-wrap gap-2.5">
                {ACCENT_COLORS.map((a, accentIdx) => {
                  const selected = normalizeAccent(accentColor).id === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={(e) => { setAccentColor(a.id); if (e.detail > 0) showToast(`Warna aksen diubah ke ${a.name}`); }}
                      aria-label={`Warna aksen ${a.name}`}
                      data-typeahead-names={ACCENT_TYPEAHEAD_NAMES[a.id]}
                      role="radio"
                      aria-checked={selected} aria-posinset={accentIdx + 1} aria-setsize={ACCENT_COLORS.length}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={handleRadioGroupKeyDown} onCompositionStart={handleRadioCompositionStart} onCompositionEnd={handleRadioCompositionEnd} onBlur={handleRadioBlur} onPointerDown={handleRadioPointerDown} onKeyUp={handleRadioGroupKeyUp}
                      className={`scroll-mt-28 min-h-[52px] flex items-center gap-2 pl-2 pr-3 py-2 rounded-2xl border text-xs font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${selected ? 'border-slate-900 ring-2 ring-slate-900/20 bg-white' : 'border-slate-200 bg-slate-50 hover:border-slate-400'}`}
                    >
                      <span className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: a.value }}>
                        {selected && <Check className="w-4 h-4 stroke-[3]" />}
                      </span>
                      {a.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Telegram Config Card */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Bot Telegram Notifikasi</h3>
                  <span className="text-xs text-slate-500">Pengingat instan langsung ke HP</span>
                </div>
              </div>

              {isTelegramConnected && (
                <label className="relative inline-flex items-center justify-center cursor-pointer min-w-[44px] min-h-[44px]">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={strictBool(localSettings.telegramEnabled)}
                    aria-label="Aktifkan notifikasi Bot Telegram"
                    onChange={(e) => {
                      const updated = { ...localRef.current, telegramEnabled: e.target.checked };
                      setLocalSettings(updated);
                      setSettings(updated);
                    }}
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB] peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2563EB]" />
                </label>
              )}
            </div>

            {isTelegramConnected ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      <span className="text-xs font-bold text-emerald-700 uppercase tracking-wide">
                        Terhubung &amp; Aktif
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-mono">
                      ID: {cleanChatId(localSettings.telegramChatId)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <div className="w-11 h-11 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center font-bold text-lg">
                      <Send className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <span className="break-all">@{cleanText(localSettings.telegramUsername, 'Telegram User', 64).replace(/^@+/, '')}</span>
                        <ShieldCheck className="w-4 h-4 text-emerald-600 inline" />
                      </div>
                      <div className="text-xs text-slate-500">
                        {cleanText(localSettings.telegramFirstName, '', 80) ? `${cleanText(localSettings.telegramFirstName, '', 80)} · ` : ''}
                        {(() => {
                          const linked = new Date(cleanText(localSettings.telegramLinkedAt, '', 64));
                          return cleanText(localSettings.telegramLinkedAt, '', 64) && !Number.isNaN(linked.getTime())
                            ? `Terkoneksi ${linked.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}`
                            : 'Tersinkronisasi';
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={testTelegram}
                    disabled={testingTelegram}
                    className="min-h-[44px] px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#2563EB] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {testingTelegram ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>Uji Coba Kirim</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>Hubungkan Ulang</span>
                  </button>
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowManualInput(!showManualInput)}
                    className="text-[11px] text-slate-500 hover:text-slate-800 underline min-h-[44px] px-2 inline-flex items-center"
                  >
                    {showManualInput ? 'Sembunyikan Pengaturan Lanjutan' : 'Edit Chat ID Manual'}
                  </button>

                  <button
                    type="button"
                    onClick={handleDisconnectTelegram}
                    disabled={disconnecting}
                    className="text-[11px] text-rose-600 hover:text-rose-700 flex items-center gap-1 transition-colors disabled:opacity-50 min-h-[44px] px-2"
                  >
                    <Unlink className="w-3 h-3" />
                    <span>Putuskan Koneksi</span>
                  </button>
                </div>

                {showManualInput && (
                  <div className="pt-2 animate-fadeIn">
                    <label htmlFor="settingsview-field-1" className="block text-[11px] text-slate-500 mb-1">Telegram Chat ID (Manual)</label>
                    <input id="settingsview-field-1"
                      type="text"
                      value={localSettings.telegramChatId}
                      inputMode="numeric"
                      autoComplete="off"
                      onChange={(e) => { markDirty('telegramChatId'); setLocalSettings((prev) => ({ ...prev, telegramChatId: e.target.value })); }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 min-h-[44px] text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 space-y-3">
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Hubungkan akun kamu dengan Bot Telegram Portal Uang untuk mendapatkan notifikasi instan:
                  </p>
                  <ul className="text-xs text-slate-600 space-y-1.5">
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>Pengingat tagihan H-{cleanDays(localSettings.dueReminderDays)} sebelum jatuh tempo</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>Peringatan over-budgeting &amp; target tabungan</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>100% Gratis tanpa instalasi tambahan</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setIsModalOpen(true)}
                  className="w-full min-h-[44px] py-3.5 px-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-600/20"
                >
                  <Send className="w-4 h-4" />
                  <span>Hubungkan Telegram (Auto-Link)</span>
                </button>

                <div className="flex justify-between items-center text-[11px] text-slate-500 pt-1">
                  <span>Proses 1-Klik / Scan QR Code</span>
                  <button
                    type="button"
                    onClick={() => setShowManualInput(!showManualInput)}
                    className="hover:text-slate-800 underline min-h-[44px] px-2 inline-flex items-center"
                  >
                    {showManualInput ? 'Tutup Input Manual' : 'Gunakan Chat ID Manual'}
                  </button>
                </div>

                {showManualInput && (
                  <div className="pt-2 animate-fadeIn space-y-2">
                    <label htmlFor="settingsview-field-2" className="block text-[11px] text-slate-500">Telegram Chat ID</label>
                    <div className="flex gap-2">
                      <input id="settingsview-field-2"
                        type="text"
                        placeholder="123456789"
                        value={localSettings.telegramChatId}
                        inputMode="numeric"
                        autoComplete="off"
                        onChange={(e) => { markDirty('telegramChatId'); setLocalSettings((prev) => ({ ...prev, telegramChatId: e.target.value })); }}
                        className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 min-h-[44px] text-base text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleSave}
                        className="px-3.5 min-h-[44px] bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold shrink-0"
                      >
                        Simpan
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-500 pt-3 border-t border-slate-100 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Pesan verifikasi &amp; pengingat dikirim melalui bot terenkripsi.</span>
          </div>
        </div>

        {/* Push Notification Config Card */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Notifikasi Perangkat (Push)</h3>
                  <span className="text-xs text-slate-500">Notifikasi browser &amp; desktop</span>
                </div>
              </div>

              <label className="relative inline-flex items-center justify-center cursor-pointer min-w-[44px] min-h-[44px]">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={pushActuallyOn}
                    aria-label="Aktifkan notifikasi perangkat"
                  onChange={(e) => {
                    if (e.target.checked && pushPermission() !== 'granted') {
                      requestPushPermission();
                    } else {
                      const updated = { ...localRef.current, pushEnabled: e.target.checked };
                      setLocalSettings(updated);
                      setSettings(updated);
                    }
                  }}
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB] peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2563EB]" />
              </label>
            </div>

            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl text-xs text-slate-600 leading-relaxed">
                Menerima pop-up notifikasi langsung di layar komputer atau smartphone saat membuka aplikasi jika terdapat tagihan mendekati jatuh tempo.
              </div>

              {pushActuallyOn ? (
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold bg-emerald-50 border border-emerald-200 p-3.5 rounded-2xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Izin push notification browser telah aktif</span>
                </div>
              ) : strictBool(localSettings.pushEnabled) ? (
                <div className="flex items-center gap-2 text-amber-700 text-xs font-semibold bg-amber-50 border border-amber-200 p-3.5 rounded-2xl">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Push tercatat aktif, tetapi izin browser belum diberikan di perangkat ini.</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={requestPushPermission}
                  className="w-full min-h-[44px] py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Smartphone className="w-4 h-4 text-[#2563EB]" />
                  <span>Izinkan Notifikasi Browser</span>
                </button>
              )}

              <button
                type="button"
                onClick={testPush}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-semibold transition-colors"
              >
                Uji Coba Push Notifikasi
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 pt-3 border-t border-slate-100 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-slate-400" />
            <span>Memerlukan izin 'Allow Notifications' dari browser kamu.</span>
          </div>
        </div>
      </div>

      {/* Auto Checklist & Daily Note Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">Note &amp; Auto Checklist</h3>
              <span className="text-xs text-slate-500">Pengingat harian otomatis via Bot Telegram</span>
            </div>
          </div>

          <label className="relative inline-flex items-center justify-center cursor-pointer min-w-[44px] min-h-[44px]">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={strictBool(localSettings.dailyReminderEnabled)}
                    aria-label="Aktifkan pengingat harian dan auto checklist"
              onChange={(e) => {
                const updated = { ...localRef.current, dailyReminderEnabled: e.target.checked };
                setLocalSettings(updated);
                setSettings(updated);
              }}
              disabled={!isTelegramConnected}
            />
            <div
              className={`w-11 h-6 bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB] peer-focus-visible:ring-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all ${
                isTelegramConnected ? 'peer-checked:bg-[#2563EB]' : 'opacity-50'
              }`}
            />
          </label>
        </div>

        <div className="space-y-4">
          {!isTelegramConnected && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Hubungkan akun Telegram terlebih dahulu untuk menggunakan fitur ini.</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="settingsview-field-3" className="text-xs font-semibold text-slate-700">Waktu Pengingat (Setiap Hari)</label>
            <input id="settingsview-field-3"
              type="time"
              className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-base rounded-xl px-4 min-h-[44px] focus:outline-none focus:bg-white focus:border-[#2563EB]"
              value={cleanTime(localSettings.dailyReminderTime)}
              onChange={(e) => {
                markDirty('dailyReminderTime');
                const updated = { ...localRef.current, dailyReminderTime: cleanTime(e.target.value) };
                setLocalSettings(updated);
                setSettings(updated);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settingsview-field-4" className="text-xs font-semibold text-slate-700">Pesan / Checklist Khusus</label>
            <textarea id="settingsview-field-4"
              className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-base rounded-xl px-4 py-3 focus:outline-none focus:bg-white focus:border-[#2563EB] min-h-[100px] resize-none"
              placeholder="Jangan impulsif buying, jangan lapar mata, ingat goals"
              maxLength={1000}
              value={typeof localSettings.dailyReminderNote === 'string' ? localSettings.dailyReminderNote : DEFAULT_DAILY_NOTE}
              onChange={(e) => {
                markDirty('dailyReminderNote');
                const updated = { ...localRef.current, dailyReminderNote: e.target.value };
                setLocalSettings(updated);
                setSettings(updated);
              }}
            />
          </div>

          <button
            type="button"
            onClick={async () => {
              if (!effectiveUserId) {
                showToast('Masuk dulu sebelum menguji pengingat.');
                return;
              }
              if (!isTelegramConnected) {
                showToast('Hubungkan Telegram terlebih dahulu');
                return;
              }
              // Isi yang dikirim persis isi kolom: kolom dikosongkan user
              // dulu tetap mengirim catatan bawaan yang tidak dia tulis.
              const note = (typeof localRef.current.dailyReminderNote === 'string'
                ? localRef.current.dailyReminderNote : DEFAULT_DAILY_NOTE).trim();
              if (!note) { showToast('Isi pesan pengingat dulu sebelum menguji.'); return; }
              const time = cleanTime(localRef.current.dailyReminderTime);
              if (busyRef.current.has('test-push')) return;
              busyRef.current.add('test-push');
              showToast('Menguji pengiriman daftar pengingat...');
              try {
                const { res, data } = await fetchJsonTimeout('/api/telegram/test-push', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    userId: effectiveUserId,
                    message: `📋 *DAILY CHECKLIST PENGINGAT*\n\n${note}`,
                  }),
                });
                if (res.ok && data?.success === true) {
                  showToast(`Daftar pengingat berhasil dikirim dan akan diulang setiap pukul ${time}`);
                } else {
                  showToast(serverErrorText(data, 'Gagal mengirim daftar pengingat uji coba.'));
                }
              } catch {
                showToast('Terjadi kesalahan koneksi saat menguji daftar pengingat.');
              } finally {
                busyRef.current.delete('test-push');
              }
            }}
            className="w-full min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#2563EB] text-xs font-bold transition-colors disabled:opacity-50"
            disabled={!isTelegramConnected}
          >
            Simpan &amp; Uji Coba Kirim Sekarang
          </button>
        </div>
      </div>

      {/* PWA Installation Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-slate-900 text-base">Instalasi Aplikasi di Perangkat (PWA)</h3>
                {isStandalone ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <CheckCircle className="w-3 h-3" /> Berjalan sebagai Aplikasi Native
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#2563EB] border border-blue-200">
                    Siap Dipasang
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Jalankan Portal Uang di layar penuh tanpa bar browser di Android, iOS, macOS, atau Windows.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenInstallModal?.()}
            className="px-4 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-2 transition-all shadow-sm shadow-blue-600/20"
          >
            <Download className="w-4 h-4" />
            <span>{isStandalone ? 'Buka Info PWA' : 'Pasang / Panduan Instal'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-start gap-2.5">
            <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-slate-800">Dukungan Android &amp; iOS</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Add to Home Screen instan di semua smartphone</div>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-start gap-2.5">
            <Laptop className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-slate-800">Desktop &amp; Laptop</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Jendela standalone di Windows, Mac, dan Linux</div>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-slate-800">Aset Cepat &amp; Offline</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Service Worker meng-cache antarmuka seketika</div>
            </div>
          </div>
        </div>
      </div>

      {/* Reminder Days Range Config */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <h3 className="font-bold text-slate-900 flex items-center gap-2 mb-4">
          <BellRing className="w-5 h-5 text-[#2563EB]" />
          <span>Pengaturan Waktu Pengingat Tagihan</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div>
            <label htmlFor="settingsview-field-5" className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 block">
              Kirim Notifikasi H- Berapa Hari
            </label>
            <div className="flex items-center gap-3">
              <input id="settingsview-field-5"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={daysText}
                onChange={(e) => {
                  // Boleh dikosongkan saat mengetik; dulu kosong langsung
                  // jadi 1 dan nilai >30 lolos tanpa jepit atas.
                  const t = foldDigits(e.target.value).replace(/\D/g, '').slice(0, 2);
                  markDirty('dueReminderDays');
                  setDaysText(t);
                  if (t) setLocalSettings((prev) => ({ ...prev, dueReminderDays: cleanDays(t) }));
                }}
                onBlur={() => {
                  const days = cleanDays(daysText);
                  setDaysText(String(days));
                  setLocalSettings((prev) => ({ ...prev, dueReminderDays: days }));
                }}
                className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-4 min-h-[44px] text-base font-bold text-[#2563EB] font-mono focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
              <span className="text-sm text-slate-700 font-medium">Hari sebelum jatuh tempo</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              Contoh: Jika disetel 3 hari, sistem akan mengirim notifikasi pada H-3, H-2, dan H-1.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl text-xs text-slate-600 flex gap-3">
            <Info className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Pemeriksaan tagihan berjalan otomatis saat kamu mengakses aplikasi. Pengingat hanya dikirim 1x per hari agar tetap nyaman.
            </p>
          </div>
        </div>
      </div>

      {/* Zona Berbahaya: Reset Data dipindah dari top bar Beranda */}
      {onResetData && (
        <div className="bg-rose-50/60 border border-rose-200 rounded-3xl p-6">
          <h3 className="font-bold text-rose-800 flex items-center gap-2 mb-2">
            <TriangleAlert className="w-5 h-5 text-rose-600" />
            <span>{t('settings.dangerZone')}</span>
          </h3>
          <p className="text-sm text-rose-900/80 leading-relaxed max-w-2xl">
{t('settings.dangerZoneDesc')} {lang === 'en' ? 'This balance is your own record only and cannot be withdrawn.' : 'Saldo ini hanya pencatatanmu sendiri dan tidak bisa dicairkan.'}
          </p>
          <button
            type="button"
            onClick={onResetData}
            className="mt-4 min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-rose-300 text-rose-700 text-sm font-bold inline-flex items-center gap-2 hover:bg-rose-100 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2"
          >
            <RotateCcw className="w-4 h-4" /> {t('settings.resetData')}
          </button>
        </div>
      )}

      {/* Interactive Telegram Linking Modal */}
      <TelegramLinkModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        userId={effectiveUserId}
        onLinked={handleModalLinked}
        showToast={showToast}
      />
    </div>
  );
};
