import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Megaphone } from 'lucide-react';
import { translateTextToEnglish, useLanguage } from '../i18n';
import { isValidInternalRoute } from '../utils/internalRoutes';

export type BannerColor = 'biru' | 'zamrud' | 'ungu' | 'kuning' | 'merah-muda' | 'toska' | 'slate';
export type BannerPlacement = 'both' | 'landing' | 'dashboard';

export interface HomeBanner {
  id: string;
  title: string;
  text: string;
  ctaLabel: string;
  titleEn?: string;
  textEn?: string;
  ctaLabelEn?: string;
  link: string;
  color: BannerColor;
  placement: BannerPlacement;
  active: boolean;
  order: number;
}

export const BANNER_COLOR_OPTIONS: { value: BannerColor; label: string; swatch: string }[] = [
  { value: 'biru', label: 'Biru', swatch: 'bg-blue-600' },
  { value: 'zamrud', label: 'Zamrud', swatch: 'bg-emerald-600' },
  { value: 'ungu', label: 'Ungu', swatch: 'bg-violet-600' },
  { value: 'kuning', label: 'Kuning Tua', swatch: 'bg-amber-600' },
  { value: 'merah-muda', label: 'Merah Muda', swatch: 'bg-pink-600' },
  { value: 'toska', label: 'Toska', swatch: 'bg-teal-600' },
  { value: 'slate', label: 'Hitam Slate', swatch: 'bg-slate-700' },
];

// Warna matching konsep clean: satu hue per banner, teks putih kontras,
// aksen lembut hanya dekorasi lingkaran CSS (tanpa gambar/hotlink).
const COLOR_CLASSES: Record<BannerColor, string> = {
  biru: 'from-blue-700 to-blue-500',
  zamrud: 'from-emerald-700 to-emerald-500',
  ungu: 'from-violet-700 to-violet-500',
  kuning: 'from-amber-700 to-amber-500',
  'merah-muda': 'from-pink-700 to-pink-500',
  toska: 'from-teal-700 to-teal-500',
  slate: 'from-slate-800 to-slate-600',
};

// Cadangan hanya bila server tidak terjangkau. Bila admin menonaktifkan
// semua banner, API mengembalikan daftar kosong dan slider disembunyikan.
const FALLBACK_BANNERS: HomeBanner[] = [
  {
    id: 'banner-afiliasi', title: 'Program Afiliasi Komisi Berulang 30%',
    text: 'Ajak teman menggunakan Portal Uang dan terima komisi setiap kali mereka memperpanjang langganan.',
    ctaLabel: 'Lihat Program', link: '/program-afiliasi', color: 'zamrud',
    placement: 'both', active: true, order: 1,
  },
  {
    id: 'banner-visi-misi', title: 'Uang Tenang, Keputusan Jelas',
    text: 'Kenali visi dan misi Portal Uang serta cara kami membantumu tetap berada dalam anggaran.',
    ctaLabel: 'Baca Visi dan Misi', link: '/visi-misi', color: 'biru',
    placement: 'both', active: true, order: 2,
  },
];

/** Bolehkan slider menangani tombol ini? Modifier/Shift (seleksi teks) dan
 *  komposisi IME tidak boleh dibajak. */
export function sliderKeyAllowed(e: {
  altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean;
  isComposing?: boolean; keyCode?: number; defaultPrevented?: boolean;
}): boolean {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  if (e.isComposing || e.keyCode === 229) return false;
  return true;
}

/** Press di luar section boleh melepas penanda fokus + pause
 *  fokus keyboard? Hanya press primer tombol utama: press itu
 *  yang memindahkan fokus keluar slider. Tombol kanan/tengah,
 *  penghapus pen, dan jari kedua (non-primer) di luar section
 *  tidak memindahkan fokus keyboard yang masih di dalam
 *  slider, jadi melepas penanda di situ (lapis 27) membuat
 *  autoplay jalan lagi di bawah fokus keyboard — slide
 *  berganti, link/dot fokus unmount, fokus jatuh ke body —
 *  dan penyelamat fokus kehilangan penandanya bila jumlah
 *  banner menyusut sesudahnya. Jalur pending/token sudah
 *  dijaga primer + tombol utama sejak lapis 25/26; pembersihan
 *  fokus kini memakai penjaga yang sama. */
export function sliderOutsidePressClearsFocus(
  isPrimary: boolean, button: number,
): boolean {
  return isPrimary && button === 0;
}

/** Keputusan swipe sentuh: +1 slide berikut, -1 sebelumnya, 0 bukan swipe.
 *  Geser dominan vertikal = scroll halaman. Flick pendek cepat (≥24px
 *  dalam ≤280ms) tetap ganti slide seperti e-wallet; geser lambat wajib
 *  ≥40px agar sentuhan ragu tidak mengganti slide. Banner tunggal tidak
 *  pernah swipe (klik link sesudahnya tidak boleh ditelan). */
export function sliderSwipeDecision(
  dx: number, dy: number, durationMs: number, count: number, releaseVelocityX = 0,
): number {
  if (count < 2) return 0;
  if (Math.abs(dy) >= Math.abs(dx)) return 0;
  /* User menyeret lalu menjentik balik berlawanan arah sebelum lepas
     (berubah pikiran): slide harus snap-back, bukan tetap maju hanya
     karena total geseran masih melewati ambang. */
  if (dx !== 0 && Math.sign(releaseVelocityX) === -Math.sign(dx) && Math.abs(releaseVelocityX) >= 0.4) return 0;
  /* Durasi negatif/NaN (timestamp mulai/lepas beda basis fallback)
     bukan flick: geseran 24px tidak boleh ganti slide karenanya. */
  const flick = Math.abs(dx) >= 24 && durationMs >= 0 && durationMs <= 280;
  /* Seret lambat lalu jentik di akhir: kecepatan lepas searah yang
     menentukan, walau total durasi sentuhan >280ms. */
  const endFlick = Math.abs(dx) >= 16 && Math.sign(releaseVelocityX) === Math.sign(dx)
    && Math.abs(releaseVelocityX) >= 0.5;
  if (Math.abs(dx) < 40 && !flick && !endFlick) return 0;
  return dx < 0 ? 1 : -1;
}

/** Click sesudah sentuhan harus ditelan bila user benar-benar menyeret,
 *  bukan mengetuk. Yang menentukan bukan hanya posisi lepas: seret ragu
 *  jauh lalu kembali ke dekat titik awal (berubah pikiran) posisi lepasnya
 *  kecil, tapi itu bukan tap — link/dot di bawah jari tidak boleh terbuka.
 *  Karena itu puncak geseran selama sentuhan (peak) ikut menentukan. */
export function sliderShouldSuppressClick(
  step: number, dx: number, dy: number, peakDx: number, peakDy: number,
  pathLength = 0, peakDistance = 0,
): boolean {
  /* Goyangan bolak-balik kecil (puncak tiap sumbu ≤16px, lepas dekat
     titik awal) tetap seretan, bukan tap: yang membuktikan adalah total
     panjang lintasan jari. Tap sungguhan lintasannya belasan px; ambang
     64px jauh di atas jitter/tremor tahan baca. Drag diagonal 12+12px
     juga seretan walau tiap sumbu ≤16px: jarak puncak Euclidean ikut
     menentukan. */
  return step !== 0 || Math.abs(dx) > 16 || Math.abs(dy) > 16
    || Math.abs(peakDx) > 16 || Math.abs(peakDy) > 16
    || peakDistance > 16 || pathLength > 64;
}

/** Penelan click basi: click sintetis sesudah touchend bisa tiba jauh
 *  lebih lambat dari 600ms (main thread sibuk, tap delay perangkat
 *  lama, momentum scroll), dan jendela 600ms kedaluwarsa duluan
 *  sehingga link tetap terbuka. Penelan karena itu berbentuk token
 *  berumur 5 detik: interaksi sah berikutnya selalu diawali
 *  pointerdown yang membersihkannya, jadi umur panjang tidak menelan
 *  tap/klik sah. Click keyboard/AT (detail 0) tidak pernah ditelan.
 *  armedAt/now wajib performance.now() (jam monotonik): Date.now()
 *  jam dinding bisa mundur/melompat (NTP, zona waktu, manual)
 *  sehingga token kedaluwarsa sebelum click sintetis tiba atau
 *  hidup selamanya. Umur negatif kecil (≥-1000ms) tetap ditelan:
 *  arm bisa jatuh ke waktu handler touchend sedangkan browser
 *  mencap click sintetis pada waktu touchend dibuat, jadi click
 *  tampak tiba sebelum token ter-arm padahal itu click susulan
 *  swipe yang sama; tap sah berikutnya selalu diawali pointerdown
 *  yang membersihkan token duluan. Umur negatif besar (token dari
 *  masa depan jauh) tetap fail-open click sah. */
export function sliderSuppressClickArmed(
  detail: number, armedAt: number, now: number, armedFallback = false,
  clickFallback = false,
): boolean {
  if (!Number.isFinite(detail) || detail <= 0 || !Number.isFinite(armedAt)
    || armedAt <= 0 || !Number.isFinite(now)) return false;
  const age = now - armedAt;
  /* Arm fallback (timeStamp touchend tidak sah, token dicap waktu
     handler): click sintetis dicap browser saat touchend dibuat,
     jadi umurnya negatif sebesar antrean handler — bisa jauh
     melewati -1000ms saat main thread macet >1 detik, dan jendela
     -1000 lapis 13 fail-open membuka link. Untuk arm fallback umur
     negatif berapa pun tetap click susulan swipe yang sama (tap sah
     berikutnya diawali pointerdown yang membersihkan token; risiko
     click AT detail>0 tanpa pointerdown sama seperti jendela 5
     detik yang sudah ada). Arm ber-timeStamp sah tetap ketat:
     click berumur negatif besar di situ bukan susulan swipe ini. */
  if (age < 0) return armedFallback || age >= -1000;
  if (age <= 5000) return true;
  /* Click fallback (timeStamp click tidak sah, clickAt dicap waktu
     handler click): handler click yang antre >5 detik di belakang
     long task membuat umur token >5000 padahal click sintetisnya
     dibuat sesaat sesudah touchend — fail-open membuka link, cermin
     arm fallback di atas. Tap/klik sah berikutnya selalu diawali
     pointerdown primer yang membersihkan token, jadi click detail>0
     yang sampai ke sini tanpa pointerdown adalah click susulan
     swipe ini (risiko click AT detail>0 sama seperti jendela token
     yang sudah ada). Dibatasi 30 detik: lewat itu token dianggap
     basi sungguhan (click sintetis tidak pernah tiba) agar click AT
     jauh sesudahnya tidak ikut tertelan. */
  return clickFallback && age <= 30000;
}

/** Waktu kejadian monotonik: performance.now() di handler adalah
 *  waktu handler DIEKSEKUSI, bukan waktu jari bergerak. Main thread
 *  sibuk (render dashboard, GC) menunda handler touchstart/touchend
 *  puluhan-ratusan ms: durasi flick membengkak melewati 280ms dan
 *  jentik sah batal, sampel kecepatan 120ms ikut terbuang, dan token
 *  penelan click ter-arm terlambat. e.timeStamp adalah
 *  DOMHighResTimeStamp seasal dengan performance.now() (monotonik,
 *  kebal jam dinding) tapi dicap saat kejadian dibuat browser.
 *  Fallback ke waktu handler bila timeStamp tidak sah: 0/kosong,
 *  atau basis epoch browser lama (jauh di masa depan dibanding
 *  performance.now()). Selisih masa depan kecil (granularitas jam)
 *  dijepit ke waktu handler agar umur token tidak negatif. */
export function sliderEventTimeOrNull(eventTimeStamp: number, handlerNow: number): number | null {
  if (!Number.isFinite(eventTimeStamp) || eventTimeStamp <= 0) return null;
  if (!Number.isFinite(handlerNow)) return null;
  /* Masa depan hanya sah sebatas granularitas jam (beberapa ms):
     timeStamp seasal performance.now() dicap sebelum handler jalan,
     jadi +1000ms lapis 11-13 yang dijepit ke waktu handler adalah
     basis rusak yang menyamar — touchstart-nya memampatkan durasi
     drag lambat jadi flick dan arm-nya menggeser umur token.
     Di atas 50ms dianggap tidak sah (fallback/null fail-safe). */
  if (eventTimeStamp > handlerNow + 50) return null;
  /* Basis rusak jauh di masa lalu (mis. timeStamp 1 pada halaman
     yang sudah hidup semenit): memakainya membuat token penelan
     click langsung kedaluwarsa dan durasi raksasa. Antrean handler
     sah >10 detik juga jatuh ke sini — aman: durasi jadi tidak
     diketahui (bukan flick) dan token ter-arm dari waktu handler. */
  if (handlerNow - eventTimeStamp > 10000) return null;
  return Math.min(eventTimeStamp, handlerNow);
}

export function sliderEventTime(eventTimeStamp: number, handlerNow: number): number {
  const valid = sliderEventTimeOrNull(eventTimeStamp, handlerNow);
  if (valid != null) return valid;
  /* handlerNow rusak (NaN) tidak boleh meracuni arm/clickAt jadi
     NaN: timeStamp kejadian yang finite masih lebih baik daripada
     NaN, terakhir 0 (token tidak ter-arm, fail-open tap sah). */
  if (Number.isFinite(handlerNow)) return handlerNow;
  return Number.isFinite(eventTimeStamp) && eventTimeStamp > 0 ? eventTimeStamp : 0;
}

/** Waktu click khusus penelan token: beda dari touchstart/arm, di
 *  sini timeStamp lama yang seasal token justru bukti terbaik.
 *  Handler click yang antre >10 detik di belakang long task membuat
 *  sliderEventTimeOrNull menolak timeStamp click yang sah (selisih
 *  >10 detik = tidak sah), lalu click jatuh ke fallback waktu
 *  handler: umur token dihitung dari handler, antre >30 detik
 *  fail-open membuka link padahal click sintetisnya dibuat sesaat
 *  sesudah touchend; sebaliknya click AT yang dibuat >5 detik
 *  sesudah swipe ikut tertelan karena umur fallback-nya ≤30 detik.
 *  Sekarang timeStamp click lama tetap dipercaya bila tidak jauh
 *  sebelum token ter-arm (≥ armedAt−1000ms, jendela umur negatif
 *  yang sama): umur dihitung dari waktu click dibuat, jadi click
 *  sintetis antre berapa pun tetap tertelan dan click AT sesudah
 *  jendela 5 detik tetap lolos. timeStamp jauh sebelum token
 *  (basis rusak, mis. 1 pada halaman yang sudah hidup semenit)
 *  tetap null → fallback waktu handler lapis 15. Tanpa token
 *  ter-arm timeStamp lama tidak berpengaruh apa pun. */
export function sliderClickEventTimeOrNull(
  eventTimeStamp: number, handlerNow: number, armedAt: number,
  armedFallback = false,
): number | null {
  const valid = sliderEventTimeOrNull(eventTimeStamp, handlerNow);
  if (valid != null) return valid;
  if (!Number.isFinite(eventTimeStamp) || eventTimeStamp <= 0) return null;
  if (!Number.isFinite(handlerNow) || eventTimeStamp > handlerNow + 50) return null;
  /* Satu-satunya alasan penolakan tersisa: antre handler >10 detik.
     Percaya timeStamp-nya hanya bila seasal token (atau tidak ada
     token); jauh sebelum token = basis rusak, fallback saja.
     Pengecualian arm fallback: token dicap waktu handler touchend
     yang antre lama, sedangkan click sintetis dicap browser saat
     touchend dibuat — jauh sebelum token memang asal-usulnya.
     Tanpa pengecualian ini click jatuh ke fallback waktu handler
     dan handler click yang antre >30 detik sesudah arm fail-open
     membuka link (celah sisa lapis 16). Umur negatif berapa pun
     untuk arm fallback sudah ditelan sliderSuppressClickArmed. */
  if (!Number.isFinite(armedAt) || armedAt <= 0) return Math.min(eventTimeStamp, handlerNow);
  return armedFallback || eventTimeStamp >= armedAt - 1000
    ? Math.min(eventTimeStamp, handlerNow) : null;
}

/** Aksi token penelan untuk satu click yang tiba. Selain telan/lepas
 *  biasa ada kasus click antre lama dari swipe SEBELUMNYA: click
 *  sintetis swipe pertama handler-nya antre di belakang long task,
 *  user sudah swipe lagi dan token ter-arm ulang, baru click lama
 *  itu tiba. Umurnya terhadap token baru negatif besar (<-1000ms,
 *  timeStamp sah): lapis 16 melepasnya (link swipe pertama terbuka)
 *  sekaligus membersihkan token baru sebagai kedaluwarsa, sehingga
 *  click susulan swipe kedua ikut membuka link. Click seperti itu
 *  sekarang ditelan tapi token baru DIPERTAHANKAN untuk click
 *  susulannya sendiri. Click AT yang dibuat >1 detik sebelum swipe
 *  dan handler-nya antre melewati arm ikut tertelan sekali dengan
 *  cara yang sama — pertukaran sadar, token tidak ikut hilang.
 *  Click fallback (timeStamp rusak) tidak masuk jalur ini: umurnya
 *  waktu handler, tidak membuktikan click dibuat sebelum arm.
 *  Keyboard/AT detail 0 selalu lepas; token hanya dibersihkan bila
 *  sudah kedaluwarsa terhadap waktu click itu. */
export function sliderSuppressClickAction(
  detail: number, armedAt: number, clickAt: number,
  armedFallback = false, clickFallback = false,
): 'suppress' | 'suppress-keep' | 'pass-clear' | 'pass' {
  if (!Number.isFinite(armedAt) || armedAt <= 0 || !Number.isFinite(clickAt)) return 'pass';
  const age = clickAt - armedAt;
  if (!Number.isFinite(detail) || detail <= 0) {
    return age > 5000 && !(clickFallback && age <= 30000) ? 'pass-clear' : 'pass';
  }
  if (age < -1000 && !armedFallback && !clickFallback) return 'suppress-keep';
  if (sliderSuppressClickArmed(detail, armedAt, clickAt, armedFallback, clickFallback)) {
    return 'suppress';
  }
  return 'pass-clear';
}

export interface SliderPendingLegitPointer {
  downAt: number;
  upAt: number | null;
  upFallback?: boolean;
  cancelled?: boolean;
  x: number;
  y: number;
  upX?: number;
  upY?: number;
  targetMatches: boolean;
  /* Lapis 27: pending press luar section (lihat
     sliderPendingLegitClickMatches). */
  outside?: boolean;
}

/** Click ini click tap/klik sah yang pointerdown-nya sedang
 *  ditunggu, bukan click lama swipe sebelumnya yang menyela di
 *  antara pointerdown dan click tap itu? Click pointer sah hanya
 *  dibuat sesudah pointerup pointer yang sama, pada kontrol yang
 *  sama, dan dekat titik lepasnya. Click yang tiba selagi pointer
 *  masih menempel, sesudah pointer dibatalkan, pada kontrol lain
 *  (mis. link kartu padahal tap sah di dot/chevron), jauh dari
 *  titik lepas, atau jauh sebelum/sesudah pointerup bukan click
 *  pending itu. TimeStamp click tidak sah tetap boleh cocok dari
 *  target+koordinat bila handler-nya jalan sesudah pointerup:
 *  click tap basis rusak tidak boleh ikut tertelan hanya karena
 *  jamnya rusak.
 *
 *  Lapis 23, click tap sah yang PEMBUATANNYA tertunda >1 detik
 *  sesudah pointerup (renderer macet, tap-delay perangkat lama):
 *  jendela cocok lapis 22 hanya pointerup+1000ms, jadi click tap
 *  itu terbaca penyela dan tertelan riwayat token lama. Padahal
 *  koordinat click pointer sah adalah titik lepasnya sendiri
 *  (scroll/layout shift sesudah pointerup tidak mengubah
 *  koordinat kejadian), jadi click yang persis di titik lepas
 *  (≤2px, sebatas pembulatan koordinat) diberi jendela cocok
 *  sampai pointerup+5000ms, sejajar kedaluwarsa pending. Click
 *  lama pada kontrol sama tapi titik berbeda tetap penyela;
 *  click lama yang persis di titik lepas tap dan dibuat dalam
 *  jendela itu tetap tidak terbedakan (batas jujur lapis 22,
 *  jendelanya kini lebih panjang hanya untuk titik persis).
 *  Perpanjangan hanya bila waktu pointerup sah: pointerup
 *  fallback sudah dicap waktu handler yang telat, jadi jendela
 *  1 detiknya sudah longgar dari lepas sebenarnya.
 *
 *  Lapis 27, pending press luar yatim: press di luar section
 *  tidak selalu menghasilkan click — seret seleksi teks dari
 *  luar masuk banner lalu lepas, seret scrollbar, drag
 *  link/gambar dari luar dan drop di banner, atau chord tombol
 *  kanan di tengah press semuanya berakhir pointerup tanpa
 *  click. Pending outside-nya tertinggal yatim, dan karena
 *  lapis 26 membuatnya cocok ke target section mana pun
 *  ≤32px dari titik lepas, click lama swipe yang mendarat
 *  dekat titik lepas itu cocok pending yatim (jendela 1 detik,
 *  perpanjangan titik persis 5 detik, bahkan fallback
 *  timeStamp rusak 30 detik) sehingga lolos membuka link
 *  tanpa pernah ditelan riwayat. Click press luar yang asli
 *  tidak butuh kelonggaran itu: click seret-masuk/klik luar
 *  dibuat browser segera sesudah pointerup pada koordinat
 *  titik lepasnya sendiri (mouse/pen tanpa tap-delay; sentuh
 *  punya implicit pointer capture sehingga click-nya selesai
 *  di target pointerdown luar section). Pending outside
 *  karena itu hanya cocok ≤2px dari titik lepas, dibuat
 *  ≤1 detik sesudah pointerup, tanpa perpanjangan 5 detik,
 *  dan fallback timeStamp rusak dibatasi handler ≤1 detik
 *  sesudah pointerup — bukan 30 detik. Pending yatim di luar
 *  jendela sempit itu tetap outstanding untuk jalur penyela
 *  lapis 22, jadi click lama tetap ditelan riwayat. */
export function sliderPendingLegitClickMatches(
  detail: number, eventTimeStamp: number, handlerNow: number,
  clickX: number, clickY: number,
  pending: SliderPendingLegitPointer | null,
): boolean {
  if (!pending || pending.cancelled || pending.upAt == null) return false;
  if (!Number.isFinite(detail) || detail <= 0) return false;
  if (!Number.isFinite(pending.downAt) || !Number.isFinite(pending.upAt)) return false;
  if (!pending.targetMatches) return false;
  const expectedX = Number.isFinite(pending.upX) ? pending.upX as number : pending.x;
  const expectedY = Number.isFinite(pending.upY) ? pending.upY as number : pending.y;
  if (!Number.isFinite(clickX) || !Number.isFinite(clickY)
    || !Number.isFinite(expectedX) || !Number.isFinite(expectedY)) return false;
  const distance = Math.hypot(clickX - expectedX, clickY - expectedY);
  /* Lapis 27: pending press luar yatim (press luar tanpa click)
     tidak boleh jadi tiket lolos click lama — click press luar
     asli persis di titik lepas dan dibuat segera sesudah
     pointerup, jadi pending outside hanya cocok ≤2px. */
  if (distance > (pending.outside ? 2 : 32)) return false;
  if (Number.isFinite(eventTimeStamp) && eventTimeStamp > 0
    && Number.isFinite(handlerNow) && eventTimeStamp <= handlerNow + 50) {
    const earliest = pending.upFallback ? pending.downAt - 50 : pending.upAt - 50;
    if (eventTimeStamp < earliest) return false;
    if (eventTimeStamp <= pending.upAt + 1000) return true;
    /* Perpanjangan titik persis 5 detik tidak berlaku pending
       outside: click seret-masuk mouse/pen tidak kena
       tap-delay, dan pending yatim tidak boleh menampung
       click lama sampai 5 detik. */
    return !pending.outside && !pending.upFallback && distance <= 2
      && eventTimeStamp <= pending.upAt + 5000;
  }
  /* Fallback timeStamp rusak pending outside dibatasi 1 detik
     sesudah pointerup, bukan 30 detik: handler click press
     luar asli jalan segera sesudah lepas. */
  return Number.isFinite(handlerNow) && handlerNow >= pending.upAt - 50
    && handlerNow <= pending.upAt + (pending.outside ? 1000 : 30000);
}

/** Pending mana pemilik click ini bila beberapa tap sah click-nya
 *  tertunda bersamaan? Memilih pending pertama yang cocok (lapis
 *  22) bisa mengonsumsi pending tap lain: dua tap di dot sama
 *  20px berjauhan, click tap kedua tiba duluan dan cocok juga ke
 *  pending pertama (≤32px, jendela waktu tumpang tindih), lalu
 *  click tap pertama tidak cocok lagi ke pending kedua yang
 *  tersisa (jendela pointerup-nya lewat) dan tertelan riwayat.
 *  Pemilik dipilih dari jarak terdekat ke titik lepas (click
 *  pointer sah persis di titik lepasnya sendiri), seri dipecah
 *  kedekatan waktu click ke pointerup. Click yang tidak cocok
 *  pending mana pun tetap penyela seperti lapis 22. */
export function sliderPendingLegitClickIndex(
  detail: number, eventTimeStamp: number, handlerNow: number,
  clickX: number, clickY: number,
  pendings: (SliderPendingLegitPointer | null)[],
): number {
  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestAge = Number.POSITIVE_INFINITY;
  for (let index = 0; index < pendings.length; index += 1) {
    const pending = pendings[index];
    if (!sliderPendingLegitClickMatches(
      detail, eventTimeStamp, handlerNow, clickX, clickY, pending)) continue;
    const expectedX = Number.isFinite(pending?.upX) ? pending?.upX as number : pending?.x as number;
    const expectedY = Number.isFinite(pending?.upY) ? pending?.upY as number : pending?.y as number;
    const distance = Math.hypot(clickX - expectedX, clickY - expectedY);
    const age = Number.isFinite(eventTimeStamp) && eventTimeStamp > 0
      && pending?.upAt != null
      ? Math.abs(eventTimeStamp - pending.upAt)
      : 0;
    if (distance < bestDistance
      || (distance === bestDistance && age < bestAge)) {
      bestIndex = index;
      bestDistance = distance;
      bestAge = age;
    }
  }
  return bestIndex;
}

export interface SliderPendingLegitQueueItem {
  pointerId: number;
  upAt: number | null;
  cancelled?: boolean;
  /* Lapis 26: pending press di luar section. Prioritasnya di
     bawah pending tap di dalam section saat cap antrean
     terlampaui, agar press luar beruntun tidak mengusir
     pending tap sah yang click-nya masih tertunda. */
  outside?: boolean;
}

/** Antrean pending tap sah lapis 24–25. Dua celah lapis 23:
 *
 *  1. Pointerup terlewat membajak pointerup berikutnya. Mouse
 *     memakai pointerId yang sama terus (umumnya 1): tekan di
 *     banner, seret keluar jendela, lepas di luar — pointerup
 *     tidak pernah sampai ke halaman dan pending lama tertinggal
 *     upAt null. Tap sah berikutnya pointerdown dengan pointerId
 *     sama, lalu pointerup-nya dicatat ke pending LAMA (pencarian
 *     pertama yang upAt-nya null), pending tap baru tetap terbaca
 *     masih menempel, click tap baru tidak cocok pending mana pun
 *     (target pending lama beda / pending baru belum lepas) dan
 *     tertelan riwayat token lama sebagai penyela. Pointer yang
 *     sama tidak bisa pointerdown dua kali tanpa lepas/batal di
 *     antaranya, jadi pending se-pointerId yang upAt-nya masih
 *     null saat pointerdown baru tiba pasti sudah berakhir tanpa
 *     click di section (lepas di luar jendela tidak menghasilkan
 *     click di halaman) dan dibuang sebelum pending baru masuk.
 *     Pending se-pointerId yang upAt-nya sudah tercatat TIDAK
 *     dibuang: click-nya bisa saja masih tertunda.
 *
 *  2. Pending cancel mengusir pending sah dari cap antrean.
 *     Mulai scroll dari atas banner menghasilkan pointerdown +
 *     pointercancel beruntun; pending cancel memang sengaja
 *     dipertahankan sebagai penanda outstanding (click lama
 *     sesudah cancel tetap harus tertelan), tapi cap lapis 23
 *     membuang yang tertua tanpa pandang bulu, jadi 32 cancel
 *     scroll bisa mengusir pending sah tertua yang click-nya
 *     masih tertunda, lalu click tap itu terbaca penyela.
 *     Pending cancel tidak akan pernah menghasilkan click,
 *     jadi saat cap terlampaui yang dibuang duluan adalah
 *     pending cancel tertua; pending sah hanya terbuang bila
 *     tidak ada pending cancel tersisa. */
/** Buang pending se-pointerId yang belum lepas: pointer yang sama
 *  tidak bisa pointerdown primer tombol utama dua kali tanpa
 *  lepas/batal di antaranya, jadi pending itu pasti sisa
 *  pointerup terlewat (lepas di luar jendela) dan tidak akan
 *  menghasilkan click di section. Lapis 24 hanya membuangnya
 *  saat pointerdown baru tiba DI DALAM section lewat antrean
 *  pending. Lapis 25 juga membuangnya saat pointerdown sah
 *  tiba di luar section atau selagi sentuhan aktif (jalur yang
 *  tidak mengantre pending baru): tanpa itu pointerup press
 *  luar/mouse itu membajak pending lama, dan click seret-masuk
 *  sesudahnya terbaca penyela yang mengonsumsi token riwayat,
 *  sehingga click lama swipe berikutnya lolos membuka link.
 *  Pending yang upAt-nya sudah tercatat tidak dibuang: click
 *  tertundanya masih ditunggu. */
export function sliderPendingLegitDropMissedPointerUp<T extends SliderPendingLegitQueueItem>(
  pendings: T[], pointerId: number,
): T[] {
  return pendings.filter(
    (item) => !(item.pointerId === pointerId && item.upAt == null),
  );
}

/* Lapis 26: press sah di luar section / selagi sentuhan aktif
 *  kini ikut mengantre pending (targetKind 'outside' untuk press
 *  luar), jadi cap antrean tidak boleh membiarkan press luar
 *  beruntun mengusir pending tap di dalam section yang click-nya
 *  masih tertunda. Urutan buang saat cap terlampaui: pending
 *  cancel tertua (tidak akan menghasilkan click), lalu pending
 *  press luar tertua, baru pending tertua apa pun. Pending press
 *  luar yang baru masuk bisa terbuang oleh cap-nya sendiri bila
 *  antrean penuh pending dalam section — itu pilihan sadar:
 *  tap dalam section yang sudah menunggu lebih penting. */
export function sliderPendingLegitEnqueue<T extends SliderPendingLegitQueueItem>(
  pendings: T[], pending: T, cap = 32,
): T[] {
  const next = sliderPendingLegitDropMissedPointerUp(pendings, pending.pointerId);
  next.push(pending);
  while (next.length > cap) {
    const cancelledIndex = next.findIndex((item) => item.cancelled);
    const outsideIndex = next.findIndex((item) => item.outside);
    next.splice(
      cancelledIndex >= 0 ? cancelledIndex : outsideIndex >= 0 ? outsideIndex : 0,
      1,
    );
  }
  return next;
}

/** Pending mana pemilik pointerup/pointercancel ini? Yang
 *  terakhir masuk dengan pointerId sama dan belum lepas:
 *  pending lama se-pointerId yang upAt-nya null adalah sisa
 *  pointerup terlewat (lihat sliderPendingLegitEnqueue) dan
 *  tidak boleh membajak pointerup tap berikutnya.
 *
 *  Lapis 25: pending hanya dibuat pointerdown primer tombol
 *  utama, jadi hanya pointerup tombol utama yang boleh
 *  menyelesaikannya. Lepas tombol kanan/tengah/penghapus pen
 *  (button bukan 0, pointerId mouse/pen sama) sesudah
 *  pointerup tombol utama terlewat dulu tercatat ke pending
 *  lama itu dan membuatnya tampak sudah lepas, sehingga
 *  pointerdown sah berikutnya tidak lagi membuangnya.
 *  Pointercancel tetap diterima berapa pun button-nya:
 *  cancel mengakhiri pointer itu sendiri. */
export function sliderPendingLegitPointerEndIndex(
  pendings: SliderPendingLegitQueueItem[], pointerId: number,
  endButton = 0, cancelled = false,
): number {
  if (!cancelled && endButton !== 0) return -1;
  for (let index = pendings.length - 1; index >= 0; index -= 1) {
    const pending = pendings[index];
    if (pending && pending.pointerId === pointerId && pending.upAt == null) {
      return index;
    }
  }
  return -1;
}

export interface SliderPreviousSuppressToken {
  armedAt: number;
  retiredAt: number;
  armedFallback?: boolean;
}

/** Click sintetis swipe lama yang handler-nya antre dan tiba
 *  sesudah token ter-arm ulang oleh swipe berikutnya. Riwayat token
 *  sebelumnya membedakannya: click lama cocok jendela token lama
 *  (armedAt-1000..armedAt+5000, arm fallback umur negatif berapa
 *  pun) dan dibuat SEBELUM token lama pensiun (re-arm/pointerdown
 *  swipe berikutnya). Syarat sebelum-pensiun menjaga tap sah:
 *  click tap dibuat sesudah pointerdown-nya sendiri, jadi tidak
 *  pernah cocok. Click yang cocok ditelan tanpa mengonsumsi token
 *  sekarang; entri riwayatnya dibuang pemanggil agar hanya sekali.
 *
 *  Lapis 18 hanya mengenali click lama bila timeStamp-nya lebih
 *  dari 1 detik sebelum token sekarang. Swipe kedua yang sangat
 *  cepat (re-arm <1 detik sesudah click swipe pertama dibuat)
 *  membuat click lama itu tampak seasal token baru: umurnya
 *  negatif kecil, jalur biasa menelannya sekaligus MENGONSUMSI
 *  token baru, lalu click susulan swipe sekarang membuka link.
 *  Batas yang benar adalah waktu arm token sekarang, bukan
 *  armedAt-1000: click yang dibuat sebelum token sekarang ter-arm
 *  dan cocok riwayat adalah click lama, berapa pun dekatnya.
 *  Click token sekarang yang timeStamp-nya sedikit sebelum arm
 *  (granularitas/fallback handler) tidak cocok riwayat karena
 *  dibuat sesudah pointerdown/re-arm yang memensiunkan token lama;
 *  kalaupun cocok, yang terbuang entri riwayat dan token sekarang
 *  tetap utuh untuk click susulannya.
 *
 *  Jendela riwayat bisa tumpang tindih (armedAt-1000 token berikut
 *  menjangkau click token sebelumnya), jadi memilih entri terbaru
 *  seperti lapis 18 bisa membuang token yang salah dan menyisakan
 *  click berikutnya mengonsumsi token sekarang. Pemilik dipilih
 *  dari kedekatan arm: token yang sudah ter-arm saat click dibuat
 *  didahulukan (arm terakhir di antaranya), selain itu arm
 *  terdekat sesudah click. Basis rusak (timeStamp 1) tidak cocok
 *  token non-fallback yang ter-arm jauh sesudahnya.
 *
 *  Lapis 20, re-arm lebih cepat lagi: browser bisa menunda
 *  PEMBUATAN click sintetis swipe pertama (tap-delay) sampai user
 *  sudah pointerdown swipe kedua, bahkan sampai token kedua
 *  ter-arm. Click lama itu dibuat sesudah token lama pensiun
 *  (retiredAt = pointerdown swipe kedua) dan bisa sesudah arm
 *  sekarang, jadi syarat event < retiredAt lapis 19 menolaknya:
 *  jalur biasa menelannya sebagai click token sekarang sekaligus
 *  mengonsumsi token itu, lalu click susulan swipe sekarang
 *  membuka link. Click dalam jendela token lama yang dibuat
 *  sesudah pensiunnya sekarang tetap click lama (relaksasi)
 *  selama token sekarang masih ter-arm — tap/klik sah selalu
 *  diawali pointerdown primer yang memensiunkan token sekarang
 *  duluan, jadi click sah tidak pernah tiba selagi token
 *  sekarang ter-arm tanpa pointerdown. Bila token sekarang sudah
 *  pensiun oleh pointerdown sah berikutnya, relaksasi hanya
 *  untuk click yang dibuat SEBELUM pointerdown sah itu
 *  (lastPointerDownAt): click tap sah dibuat sesudah
 *  pointerdown-nya sendiri dan tetap lolos, sedangkan click
 *  lama yang handler-nya antre melewati tap itu tetap ditelan.
 *  Pemilik ketat (dibuat sebelum pensiun) didahulukan; pemilik
 *  relaksasi dipilih yang ter-arm paling awal agar token yang
 *  lebih baru tersisa untuk click berikutnya. Arm fallback
 *  dibatasi 30 detik ke belakang (cap yang sama dengan click
 *  fallback lapis 15) agar basis rusak timeStamp 1 pada halaman
 *  yang sudah hidup lama tidak membuang entri riwayat fallback.
 *
 *  Lapis 21, urutan click terbalik: click swipe sekarang bisa
 *  tiba DULUAN dan memensiunkan tokennya sendiri (suppress),
 *  baru click lama tap-delay tiba sesudahnya. Token sekarang
 *  sudah tidak ter-arm dan click lama dibuat sesudah
 *  pointerdown swipe sekarang, jadi relaksasi lapis 20 mati
 *  dan link swipe lama terbuka. Hal yang sama bila click lama
 *  baru dibuat/tiba sesudah tap sah berikutnya lolos.
 *  Pemanggil karena itu menandai relaxedStaleWithoutCurrent
 *  begitu click yang terhitung sudah lewat tanpa pointerdown
 *  sah baru: token pensiun oleh click-nya sendiri/kedaluwarsa,
 *  atau satu click sudah lolos sesudah pointerdown sah
 *  terakhir (click tap/keyboard itu sendiri sudah terhitung).
 *  Click detail>0 berikutnya dalam jendela token lama tanpa
 *  pointerdown sah baru adalah click lama, bukan tap sah —
 *  tap/klik sah selalu diawali pointerdown primer yang
 *  mematikan tanda ini duluan. Risiko click AT detail>0 tanpa
 *  pointerdown tertelan sekali sama seperti relaksasi
 *  lapis 20.
 *
 *  Lapis 22, click lama menyela SEBELUM click tap sah: urutannya
 *  pointerdown tap sah (token lama pensiun, tanda lapis 21 mati),
 *  click lama tap-delay dibuat/tiba, baru click tap sah. Lapis 21
 *  meloloskan click lama itu (dibuat sesudah pointerdown sah,
 *  tanda mati) lalu click tap sahnya sendiri tertelan riwayat
 *  karena click lama yang lolos menyalakan tanda. Pemanggil
 *  karena itu menandai pendingLegitClickOutstanding selama
 *  pointerdown sah belum menghasilkan click-nya dan click yang
 *  tiba bukan click pending itu (lihat
 *  sliderPendingLegitClickMatches: masih menempel/dibatalkan,
 *  kontrol lain, jauh dari titik lepas, atau waktu tidak cocok).
 *  Click penyela dalam jendela token lama adalah click lama dan
 *  ditelan tanpa mengonsumsi pending; click tap sah yang cocok
 *  tidak pernah masuk jalur ini.
 *
 *  Lapis 23: click tap sah yang pembuatannya tertunda >1 detik
 *  sesudah pointerup dulu terbaca penyela di jalur ini dan
 *  tertelan; sekarang koordinat persis titik lepas (≤2px)
 *  memperpanjang jendela cocok pending sampai 5 detik (lihat
 *  sliderPendingLegitClickMatches), pemilik pending dipilih
 *  dari jarak terdekat agar dua tap tertunda tidak saling
 *  mengonsumsi (sliderPendingLegitClickIndex), dan antrean
 *  pending dinaikkan 8 → 32 sejajar riwayat token agar tap
 *  cepat beruntun yang click-nya tertunda tidak membuang
 *  pending tertua yang click-nya belum tiba.
 *
 *  Lapis 24: pending sisa pointerup terlewat (lepas di luar
 *  jendela, pointerId mouse dipakai ulang) dulu membajak
 *  pointerup tap sah berikutnya sehingga click tap itu tidak
 *  cocok pending mana pun dan tertelan di jalur ini; sekarang
 *  pending se-pointerId yang belum lepas dibuang saat
 *  pointerdown baru tiba dan pointerup dicatat ke pending
 *  terakhir yang cocok. Pending cancel scroll juga tidak lagi
 *  mengusir pending sah dari cap antrean (lihat
 *  sliderPendingLegitEnqueue).
 *
 *  Lapis 25: pembuangan lapis 24 hanya jalan pada pointerdown
 *  di dalam section. Press sah berikutnya di luar section
 *  (seret masuk banner lalu lepas) atau klik mouse selagi
 *  sentuhan aktif tidak mengantre pending, jadi pointerup-nya
 *  tetap membajak pending lama dan click-nya mengonsumsi
 *  token riwayat di jalur ini; click lama swipe sesudahnya
 *  lalu lolos. Sekarang pointerdown primer tombol utama di
 *  mana pun yang tidak mengantre pending ikut membuang sisa
 *  se-pointerId yang belum lepas, dan lepas tombol bukan
 *  utama tidak lagi menyelesaikan pending tombol utama.
 *
 *  Lapis 26: pembuangan lapis 25 hanya menolong bila ada sisa
 *  pointerup terlewat yang dibuang. Tanpa sisa itu, press sah
 *  di luar section lalu seret masuk banner dan lepas di kartu
 *  (atau klik mouse selagi sentuhan aktif) tetap tidak punya
 *  pending: click-nya terbaca penyela di jalur ini, tertelan
 *  mengonsumsi token riwayat, dan click lama swipe yang tiba
 *  sesudahnya lolos membuka link. Sekarang press primer tombol
 *  utama yang tidak mengantre pending di section ikut
 *  mengantre pending global (press luar ditandai outside dan
 *  targetKind 'outside', cocok ke target section mana pun
 *  sebatas jarak titik lepas + jendela waktu pending biasa)
 *  sekaligus memensiunkan token sekarang ke riwayat seperti
 *  pointerdown sah di dalam section. Click seret-masuk cocok
 *  pending-nya dan lolos tanpa mengonsumsi token; click lama
 *  yang menyela selagi pending itu belum menghasilkan click
 *  tetap penyela dan ditelan. Click press luar yang selesai
 *  di luar section dikonsumsi listener click global dan
 *  menyalakan tanda lapis 21, agar click lama yang tiba
 *  sesudahnya tetap tertelan.
 *
 *  Lapis 27: press luar tidak selalu menghasilkan click
 *  (seret seleksi/scrollbar/drag-drop dari luar, chord tombol
 *  kanan); pending outside yatimnya dulu cocok ≤32px/5 detik/
 *  fallback 30 detik sehingga click lama yang mendarat dekat
 *  titik lepas lolos lewat pending yatim itu. Pencocokan
 *  pending outside dipersempit ≤2px + ≤1 detik tanpa
 *  perpanjangan (sliderPendingLegitClickMatches); pending
 *  yatim selebihnya tetap outstanding di jalur ini, jadi
 *  click lama tetap ditelan riwayat.
 *
 *  Lapis 28: press luar tombol bukan utama / non-primer
 *  (kanan/tengah, penghapus pen, jari kedua) tidak lagi
 *  melepas penanda fokus + pause fokus keyboard; press itu
 *  tidak memindahkan fokus di dalam slider, jadi autoplay
 *  tidak boleh jalan lagi di bawah fokus keyboard dan
 *  penyelamat fokus tetap punya penandanya
 *  (sliderOutsidePressClearsFocus). */
export function sliderStaleSuppressClickIndex(
  detail: number, eventTimeStamp: number, handlerNow: number,
  previousTokens: SliderPreviousSuppressToken[], currentArmedAt: number,
  lastPointerDownAt = 0, relaxedStaleWithoutCurrent = false,
  pendingLegitClickOutstanding = false,
): number {
  if (!Number.isFinite(detail) || detail <= 0) return -1;
  if (!Number.isFinite(handlerNow)) return -1;
  /* Click lama ber-timeStamp rusak (0/NaN/basis epoch masa depan)
     sesudah tap sah atau selagi click tap sah ditunggu dulu lolos
     hanya karena jamnya tidak bisa dibuktikan. Pada dua keadaan
     itu click detail>0 tanpa pointerdown sah baru memang bukan
     click tap yang ditunggu (pemanggil sudah menyaring click
     pending yang cocok), jadi waktu handler dipakai sebagai
     waktu efektif dan tetap dibatasi jendela token lama. Di luar
     dua keadaan itu timeStamp rusak tetap fail-open. */
  let effectiveEventTimeStamp = eventTimeStamp;
  if (!Number.isFinite(eventTimeStamp) || eventTimeStamp <= 0
    || eventTimeStamp > handlerNow + 50) {
    if (!relaxedStaleWithoutCurrent && !pendingLegitClickOutstanding) return -1;
    effectiveEventTimeStamp = handlerNow;
  }
  const hasCurrent = Number.isFinite(currentArmedAt) && currentArmedAt > 0;
  let bestIndex = -1;
  let bestToken: SliderPreviousSuppressToken | null = null;
  let relaxedIndex = -1;
  let relaxedToken: SliderPreviousSuppressToken | null = null;
  for (let i = 0; i < previousTokens.length; i += 1) {
    const token = previousTokens[i];
    if (!token || !Number.isFinite(token.armedAt) || token.armedAt <= 0) continue;
    if (!Number.isFinite(token.retiredAt)) continue;
    if (effectiveEventTimeStamp > token.armedAt + 5000) continue;
    if (effectiveEventTimeStamp < token.armedAt - (token.armedFallback ? 30000 : 1000)) continue;
    if (effectiveEventTimeStamp >= token.retiredAt) {
      /* Relaksasi lapis 20: click lama dibuat sesudah token lama
         pensiun. Hanya bila token sekarang masih ter-arm (click
         sah diawali pointerdown yang memensiunkannya duluan)
         atau click dibuat sebelum pointerdown sah terakhir.
         Lapis 21: atau click terhitung sudah lewat tanpa
         pointerdown sah baru (token pensiun oleh click-nya
         sendiri, atau click tap sah sudah lolos), sehingga
         click lama yang tiba paling akhir tetap tertelan. */
      const beforeLegitPointerDown = Number.isFinite(lastPointerDownAt)
        && lastPointerDownAt > 0 && effectiveEventTimeStamp < lastPointerDownAt;
      if (!hasCurrent && !beforeLegitPointerDown
        && !relaxedStaleWithoutCurrent
        && !pendingLegitClickOutstanding) continue;
      if (!relaxedToken || token.armedAt < relaxedToken.armedAt
        || (token.armedAt === relaxedToken.armedAt
          && token.retiredAt < relaxedToken.retiredAt)) {
        relaxedIndex = i;
        relaxedToken = token;
      }
      continue;
    }
    /* Ketat lapis 19: click pada/sesudah token sekarang ter-arm
       bukan click lama jalur ini; jalur biasa yang menangani. */
    if (hasCurrent && effectiveEventTimeStamp >= currentArmedAt) continue;
    if (!bestToken) {
      bestIndex = i;
      bestToken = token;
      continue;
    }
    const tokenArmedAfterClick = token.armedAt > effectiveEventTimeStamp;
    const bestArmedAfterClick = bestToken.armedAt > effectiveEventTimeStamp;
    if (tokenArmedAfterClick !== bestArmedAfterClick) {
      if (!tokenArmedAfterClick) {
        bestIndex = i;
        bestToken = token;
      }
      continue;
    }
    if ((!tokenArmedAfterClick && token.armedAt > bestToken.armedAt)
      || (tokenArmedAfterClick && token.armedAt < bestToken.armedAt)
      || (token.armedAt === bestToken.armedAt
        && token.retiredAt < bestToken.retiredAt)) {
      bestIndex = i;
      bestToken = token;
    }
  }
  return bestIndex >= 0 ? bestIndex : relaxedIndex;
}

/** Kecepatan lepas dari sampel sentuhan ≤120ms terakhir. Sampel
 *  tidak dijamin urut (timeStamp bisa tidak monoton antar-touchmove
 *  karena granularitas/basis jitter): yang dipakai sampel bertime
 *  paling awal di jendela, bukan yang pertama di array. Interval
 *  <16ms tidak dipercaya: pembagian dx/dt dengan dt 1-2ms
 *  menggelembungkan kecepatan jadi endFlick/veto-balik palsu;
 *  flick durasi ≤280ms tetap menutup jentik sah secepat itu. */
export function sliderReleaseVelocity(
  samples: { x: number; t: number }[], endX: number, endT: number | null,
): number {
  if (endT == null || !Number.isFinite(endT)) return 0;
  let oldest: { x: number; t: number } | undefined;
  for (const s of samples) {
    const age = endT - s.t;
    if (age >= 0 && age <= 120 && (!oldest || s.t < oldest.t)) oldest = s;
  }
  if (!oldest) return 0;
  const dt = endT - oldest.t;
  if (dt < 16) return 0;
  return (endX - oldest.x) / dt;
}

/** Batas slide mengikuti jari sebanding lebar kartu: cap tetap 160px
 *  membuat jari di tablet/pc lepas dari slide (jari jalan 300px, slide
 *  berhenti di 160px), dan di hp sempit 160px lebih dari separuh kartu. */
export function sliderDragCap(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 160;
  return Math.max(96, Math.min(360, width * 0.45));
}

export type SliderDragLock = 'horizontal' | 'vertical' | null;

/** Kunci arah seretan dengan histeresis: sekali horizontal terkunci,
 *  goyangan vertikal kecil di tengah seretan tidak membuat offset
 *  snap ke 0 lalu balik (jitter); hanya belokan vertikal kuat yang
 *  mengambil alih jadi scroll. Berlaku sebaliknya untuk vertikal. */
export function sliderDirectionLock(dx: number, dy: number, current: SliderDragLock): SliderDragLock {
  const ax = Math.abs(dx); const ay = Math.abs(dy);
  if (current === 'horizontal') return ay > 48 && ay > ax * 2 ? 'vertical' : 'horizontal';
  if (current === 'vertical') return ax > 48 && ax > ay * 2 ? 'horizontal' : 'vertical';
  if (ax > 12 && ax > ay * 1.2) return 'horizontal';
  if (ay > 12 && ay > ax * 1.2) return 'vertical';
  return null;
}

/** Offset track mengikuti jari sesuai kunci arah dan lebar kartu. */
export function sliderDragOffset(dx: number, dy: number, width: number, lock: SliderDragLock): number {
  if (lock === 'vertical') return 0;
  if (lock !== 'horizontal' && !(Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy))) return 0;
  const cap = sliderDragCap(width);
  return Math.max(-cap, Math.min(cap, dx));
}

/** Target slide untuk tombol panah/Home/End; null = tombol bukan navigasi slider. */
export function sliderKeyTarget(key: string, current: number, count: number): number | null {
  if (count < 2) return null;
  switch (key) {
    case 'ArrowRight': return (current + 1) % count;
    case 'ArrowLeft': return ((current - 1) % count + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

interface BannerSliderProps {
  placement: 'landing' | 'dashboard';
  /** Pratinjau admin: pakai daftar ini, tanpa mengambil dari server. */
  previewBanners?: HomeBanner[];
  className?: string;
}

export const BannerSlider: React.FC<BannerSliderProps> = ({ placement, previewBanners, className = '' }) => {
  const { lang } = useLanguage();
  const location = useLocation();
  /* Banner dimuat async dari server; terjemahkan langsung saat render mode EN
     agar tidak bergantung pada MutationObserver. Pratinjau admin tetap ID. */
  const tr = (text: string) =>
    lang === 'en' && !location.pathname.startsWith('/admin') ? translateTextToEnglish(text) : text;
  /* Teks Inggris dari admin didahulukan; kosong = kamus otomatis. */
  const trField = (idText: string, enText?: string) =>
    lang === 'en' && !location.pathname.startsWith('/admin') && enText?.trim() ? enText : tr(idText);
  const [banners, setBanners] = useState<HomeBanner[]>(previewBanners ?? []);
  const [, setDictTick] = useState(0);
  useEffect(() => {
    const onDict = () => setDictTick((v) => v + 1);
    window.addEventListener('portaluang-dict-loaded', onDict);
    return () => window.removeEventListener('portaluang-dict-loaded', onDict);
  }, []);
  const [index, setIndex] = useState(0);
  /* Pause hover dan fokus dipisah: mouse keluar tidak boleh menjalankan
     autoplay lagi selagi fokus keyboard masih di dalam slider (link kartu
     slide aktif akan unmount dan fokus hilang ke body). */
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  /* Sentuhan menahan banner (baca/swipe lambat): autoplay tidak boleh
     mengganti slide di bawah jari, swipe lambat >5 detik dulu lompat
     dobel karena indeks sudah berganti autoplay sebelum touchend. */
  const [touchPaused, setTouchPaused] = useState(false);
  const paused = hoverPaused || focusPaused || touchPaused;
  const [announce, setAnnounce] = useState('');
  /* t null = timeStamp touchstart tidak sah; durasi flick tidak
     boleh dihitung dari basis campur (fallback handler yang telat
     memampatkan durasi drag lambat jadi flick palsu). */
  const touchStart = useRef<{ x: number; y: number; t: number | null } | null>(null);
  /* Slide mengikuti jari saat swipe agar terasa responsif di hp/tablet.
     Offset ditulis langsung ke DOM track (bukan state): setState tiap
     touchmove me-render ulang seluruh slider dan terasa patah di hp
     kelas bawah. State hanya boolean menyeret untuk mematikan transisi. */
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragLock = useRef<SliderDragLock>(null);
  /* Sampel posisi terakhir untuk kecepatan lepas (jentik akhir / jentik
     balik berubah pikiran). */
  const touchSamples = useRef<{ x: number; t: number }[]>([]);
  /* Puncak geseran selama sentuhan: seret ragu jauh lalu kembali ke titik
     awal posisi lepasnya kecil, tapi bukan tap — click-nya tetap ditelan. */
  const touchPeak = useRef({ dx: 0, dy: 0 });
  /* Lintasan total + jarak puncak Euclidean + posisi move terakhir:
     goyangan bolak-balik kecil dan drag diagonal tetap seretan walau
     puncak per sumbu ≤16px dan lepas kembali ke titik awal. */
  const touchPath = useRef({ length: 0, peakDistance: 0, lastX: 0, lastY: 0 });
  /* Seretan dibatalkan jari kedua: click susulan baru mungkin muncul
     sesudah SEMUA jari lepas, bisa lama sesudah jari kedua menyentuh,
     jadi penelan click di-arm ulang di touchend terakhir. */
  const touchCancelledDrag = useRef(false);
  const resetTouchPath = useCallback((x = 0, y = 0) => {
    touchPath.current = { length: 0, peakDistance: 0, lastX: x, lastY: y };
  }, []);
  const applyDragOffset = useCallback((offset: number, index: number) => {
    if (trackRef.current) {
      trackRef.current.style.transform = `translateX(calc(-${index * 100}% + ${offset}px))`;
    }
  }, []);
  /* Snap-back beranimasi: offset imperatif direset sesudah transisi aktif
     lagi (frame berikutnya), bukan sebelum render — dulu offset di-nol-kan
     selagi transition-none masih terpasang sehingga slide melompat kasar
     kembali, dan swipe sukses melompat dulu ke slide lama baru bergeser. */
  const snapRaf = useRef(0);
  const latestIndex = useRef(0);
  const snapBack = useCallback(() => {
    cancelAnimationFrame(snapRaf.current);
    snapRaf.current = requestAnimationFrame(() => applyDragOffset(0, latestIndex.current));
  }, [applyDragOffset]);
  /* Klik sesudah swipe harus ditelan: tanpa ini sentuh-geser di atas link
     kartu mengganti slide lalu click-nya tetap membuka link banner. */
  const suppressClickArmedAt = useRef(0);
  /* Arm fallback = timeStamp kejadian tidak sah, token dicap waktu
     handler; click sintetisnya berumur negatif sebesar antrean
     handler dan tetap harus ditelan (lihat sliderSuppressClickArmed). */
  const suppressClickArmedFallback = useRef(false);
  /* Riwayat token pensiun (maks 32 entri kecil): click sintetis
     swipe lama yang handler-nya antre dan tiba sesudah token
     ter-arm ulang dikenali dari jendela token lamanya, ditelan
     tanpa mengonsumsi token sekarang (lihat
     sliderStaleSuppressClickIndex). Cap 8 lapis 18 mudah terlampaui
     swipe cepat beruntun selagi handler click macet; 32 tetap
     sepele untuk RAM dan pemindaian click. */
  const suppressClickPreviousTokens = useRef<SliderPreviousSuppressToken[]>([]);
  /* Waktu pointerdown sah terakhir (primer, tombol utama, tanpa
     sentuhan aktif): batas relaksasi click lama lapis 20 sesudah
     token sekarang pensiun. NaN bila timeStamp pointerdown tidak
     sah: waktu pembuatannya tidak diketahui, relaksasi tanpa
     token sekarang dimatikan agar tap sah tidak ikut tertelan. */
  const suppressClickLastPointerDownAt = useRef(0);
  /* Lapis 21: click terhitung sudah lewat tanpa pointerdown sah
     baru (token pensiun oleh click-nya sendiri/kedaluwarsa, atau
     click tap sah sudah lolos). Click lama tap-delay yang tiba
     paling akhir, sesudah token sekarang pensiun, tetap dikenali
     riwayat; pointerdown sah berikutnya mematikan tanda ini
     duluan agar tap sah tidak ikut tertelan. */
  const suppressClickRelaxedStaleArmed = useRef(false);
  /* Lapis 22: pointerdown sah terakhir yang click-nya belum tiba.
     Click lama tap-delay bisa menyela di antara pointerdown tap
     sah dan click tap itu; pending ini membedakan click tap yang
     ditunggu (pointerup + kontrol + titik lepas cocok) dari click
     penyela, agar click lama ditelan tanpa menelan click tap.
     Lapis 23: cap antrean 32 sejajar riwayat token; cap 8 mudah
     terlampaui tap cepat beruntun selagi click tertunda, dan
     pending tertua yang terbuang membuat click tap-nya terbaca
     penyela lalu tertelan. 32 entri kecil tetap sepele.
     Lapis 24: pending sisa pointerup terlewat se-pointerId
     dibuang saat pointerdown baru, dan cap membuang pending
     cancel duluan (sliderPendingLegitEnqueue).
     Lapis 25: pembuangan itu juga jalan pada pointerdown sah
     di luar section / selagi sentuhan aktif, dan lepas tombol
     bukan utama tidak menyelesaikan pending.
     Lapis 26: press sah yang tidak mengantre pending di
     section (di luar section / selagi sentuhan aktif) ikut
     mengantre pending global; press luar ditandai outside
     agar cap antrean membuangnya sebelum pending tap dalam
     section (sliderPendingLegitEnqueue). */
  const suppressClickPendingLegit = useRef<{
    pointerId: number;
    downAt: number;
    upAt: number | null;
    upFallback: boolean;
    cancelled: boolean;
    x: number;
    y: number;
    upX: number;
    upY: number;
    targetKind: string;
    targetKey: string;
    outside?: boolean;
  }[]>([]);
  const bannerControlIdentity = useCallback((target: EventTarget | null) => {
    const el = target instanceof Element ? target : null;
    const dot = el?.closest('[data-banner-dot]');
    if (dot) return { kind: 'dot', key: dot.getAttribute('data-banner-dot-index') || '' };
    const chevron = el?.closest('[data-banner-chevron]');
    if (chevron) return { kind: 'chevron', key: chevron.getAttribute('data-banner-chevron-index') || '' };
    if (el?.closest('[data-banner-cardlink]')) return { kind: 'card', key: '' };
    return { kind: 'section', key: '' };
  }, []);
  const retireSuppressClick = useCallback((retiredAt: number, relaxedStaleAfter = false) => {
    suppressClickRelaxedStaleArmed.current = relaxedStaleAfter;
    if (suppressClickArmedAt.current > 0) {
      suppressClickPreviousTokens.current.push({
        armedAt: suppressClickArmedAt.current,
        retiredAt: Number.isFinite(retiredAt) ? retiredAt : performance.now(),
        armedFallback: suppressClickArmedFallback.current,
      });
      if (suppressClickPreviousTokens.current.length > 32) {
        suppressClickPreviousTokens.current.splice(
          0, suppressClickPreviousTokens.current.length - 32);
      }
    }
    suppressClickArmedAt.current = 0;
    suppressClickArmedFallback.current = false;
  }, []);
  /* performance.now() bisa tepat 0 di awal umur halaman; 0 adalah
     penanda "tidak ter-arm", jadi paksa minimal 1 agar token yang
     di-arm di milidetik pertama tetap terbaca ter-arm. */
  const armSuppressClick = useCallback((at = performance.now(), fallback = false) => {
    const armedAt = Number.isFinite(at) ? Math.max(at, 1) : Math.max(performance.now(), 1);
    /* Re-arm menggantikan token lama: pensiunkan dulu agar click
       antre lama swipe sebelumnya tidak mengonsumsi token baru. */
    if (suppressClickArmedAt.current > 0
      && suppressClickArmedAt.current !== armedAt) retireSuppressClick(armedAt);
    suppressClickArmedAt.current = armedAt;
    suppressClickArmedFallback.current = fallback || !Number.isFinite(at);
  }, [retireSuppressClick]);
  const armSuppressClickEvent = useCallback((eventTimeStamp: number) => {
    const handlerNow = performance.now();
    const valid = sliderEventTimeOrNull(eventTimeStamp, handlerNow);
    armSuppressClick(valid ?? handlerNow, valid == null);
  }, [armSuppressClick]);
  const dotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cardLinkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const chevronRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /* Jenis elemen fokus terakhir, agar penyelamat fokus mengembalikan user
     ke jenis kontrol yang sama (link kartu tetap link, bukan jadi dot). */
  const focusKind = useRef<'dot' | 'card' | 'chevron' | 'section'>('section');
  const sectionRef = useRef<HTMLElement | null>(null);
  const hintId = useId();
  /* Fokus keyboard pernah di dalam slider; dipakai menyelamatkan fokus bila
     elemen fokus unmount karena jumlah banner menyusut (realtime admin). */
  const hadFocusInside = useRef(false);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (announceTimer.current) clearTimeout(announceTimer.current); cancelAnimationFrame(snapRaf.current); }, []);
  /* Klik di luar slider melepas penanda fokus. Blur dengan relatedTarget
     null TIDAK melepasnya: blur yang sama persis terjadi saat elemen fokus
     di-unmount (banner menyusut), dan penanda itu yang menyelamatkan fokus. */
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const section = sectionRef.current;
      const outside = !section || !section.contains(e.target as Node);
      /* Lapis 28: hanya press primer tombol utama di luar
         section yang melepas penanda fokus + pause fokus.
         Tombol kanan/tengah, penghapus pen, atau jari kedua
         di luar section tidak memindahkan fokus keyboard di
         dalam slider; melepas penanda di situ menjalankan
         autoplay di bawah fokus dan menghilangkan penyelamat
         fokus (lihat sliderOutsidePressClearsFocus). */
      if (section && outside
        && sliderOutsidePressClearsFocus(e.isPrimary, e.button)) {
        hadFocusInside.current = false;
        setFocusPaused(false);
      }
      /* Lapis 25: pointerdown primer tombol utama membuktikan
         press sebelumnya pointer yang sama sudah berakhir.
         Di dalam section tanpa sentuhan aktif, antrean pending
         section yang membuang sisa pointerup terlewat
         se-pointerId (lapis 24) dan mengantre pending tap ini.
         Pointerdown tombol bukan utama tidak membuktikan apa
         pun: tombol kanan bisa ditekan selagi tombol utama
         masih ditahan.
         Lapis 26: jalur yang tidak mengantre pending di section
         — press di luar section, atau press di dalam selagi
         sentuhan aktif/dibatalkan (klik mouse perangkat hybrid,
         sentuhan baru sesudah seretan dibatalkan) — kini ikut
         mengantre pending global dan memensiunkan token
         sekarang ke riwayat seperti pointerdown sah di dalam
         section. Tanpa itu click seret-masuk / klik mouse sah
         terbaca penyela, tertelan mengonsumsi token riwayat,
         dan click lama swipe sesudahnya lolos membuka link
         (lapis 25 hanya menolong bila ada sisa pointerup
         terlewat yang dibuang). Press luar ditandai outside +
         targetKind 'outside': click-nya bisa mendarat di target
         section mana pun (seret masuk, layout bergeser),
         dibatasi jarak titik lepas + jendela waktu pending
         biasa, dan cap antrean membuangnya sebelum pending tap
         dalam section. Section belum ada (banner habis) tidak
         mengantre apa pun: tidak ada banner yang dilindungi,
         cukup buang sisa pointerup terlewat seperti lapis 25. */
      if (e.isPrimary && e.button === 0
        && (outside || touchStart.current || touchCancelledDrag.current)) {
        if (!section) {
          suppressClickPendingLegit.current = sliderPendingLegitDropMissedPointerUp(
            suppressClickPendingLegit.current, e.pointerId);
          return;
        }
        const pointerDownHandlerNow = performance.now();
        const pointerDownValid = sliderEventTimeOrNull(
          e.timeStamp, pointerDownHandlerNow);
        suppressClickLastPointerDownAt.current = pointerDownValid ?? Number.NaN;
        const identity = outside
          ? { kind: 'outside', key: '' }
          : bannerControlIdentity(e.target);
        suppressClickPendingLegit.current = sliderPendingLegitEnqueue(
          suppressClickPendingLegit.current, {
            pointerId: e.pointerId,
            downAt: pointerDownValid ?? pointerDownHandlerNow,
            upAt: null,
            upFallback: false,
            cancelled: false,
            x: e.clientX,
            y: e.clientY,
            upX: e.clientX,
            upY: e.clientY,
            targetKind: identity.kind,
            targetKey: identity.key,
            outside,
          });
        retireSuppressClick(pointerDownValid ?? pointerDownHandlerNow);
      }
    };
    /* Lapis 26: click press luar yang selesai di luar section
       tidak pernah sampai onClickCapture section, jadi pending
       outside-nya dikonsumsi di sini. Click itu click terhitung
       yang lolos tanpa pointerdown sah baru di section: tanda
       lapis 21 dinyalakan agar click lama swipe yang tiba
       sesudahnya tetap tertelan riwayat, bukan membuka link.
       Click di dalam section dibiarkan untuk handler section
       (pending outside yang cocok di sana lolos tanpa
       mengonsumsi token). Click keyboard detail 0 di luar
       section bukan click press ini dan tidak mengonsumsi
       pending pointer. */
    const onClickOutside = (e: MouseEvent) => {
      const section = sectionRef.current;
      if (!section || section.contains(e.target as Node)) return;
      if (!Number.isFinite(e.detail) || e.detail <= 0) return;
      const handlerNow = performance.now();
      const pendingIndex = sliderPendingLegitClickIndex(
        e.detail, e.timeStamp, handlerNow, e.clientX, e.clientY,
        suppressClickPendingLegit.current.map((pending) => ({
          ...pending,
          targetMatches: pending.targetKind === 'outside',
        })));
      if (pendingIndex < 0) return;
      suppressClickPendingLegit.current.splice(pendingIndex, 1);
      suppressClickRelaxedStaleArmed.current = true;
    };
    /* Pointerup/cancel pending lapis 22 dicatat global capture:
       lepas di luar section tetap pointerup pointer yang sama,
       dan urutan event menjaminnya tercatat sebelum click
       pending tiba di handler React. */
    const onPointerEnd = (e: PointerEvent) => {
      /* Lapis 24: pending terakhir yang cocok, bukan pertama —
         pending lama se-pointerId yang upAt-nya null adalah sisa
         pointerup terlewat dan tidak boleh membajak lepas ini.
         Lapis 25: lepas tombol bukan utama (kanan/tengah/
         penghapus pen) tidak menyelesaikan pending tombol
         utama; pointercancel tetap diterima. */
      const pendingIndex = sliderPendingLegitPointerEndIndex(
        suppressClickPendingLegit.current, e.pointerId,
        e.button, e.type === 'pointercancel');
      const pending = pendingIndex >= 0
        ? suppressClickPendingLegit.current[pendingIndex] : undefined;
      if (!pending) return;
      const handlerNow = performance.now();
      const valid = sliderEventTimeOrNull(e.timeStamp, handlerNow);
      pending.upAt = valid ?? handlerNow;
      pending.upFallback = valid == null;
      pending.cancelled = e.type === 'pointercancel';
      pending.upX = e.clientX;
      pending.upY = e.clientY;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('click', onClickOutside, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('click', onClickOutside, true);
    };
  }, [bannerControlIdentity, retireSuppressClick]);

  const load = useCallback(async () => {
    if (previewBanners) return;
    try {
      const res = await fetch(`/api/banners?placement=${placement}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success || !Array.isArray(data.banners)) throw new Error('banner');
      setBanners((prev) => JSON.stringify(prev) === JSON.stringify(data.banners) ? prev : data.banners);
    } catch {
      setBanners((prev) => (prev.length ? prev : FALLBACK_BANNERS));
    }
  }, [placement, previewBanners]);

  useEffect(() => {
    if (previewBanners) { setBanners(previewBanners); return; }
    load();
    // Realtime ringan 30 detik + fokus/tab aktif: perubahan admin tampil tanpa reload.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    const onFocus = () => load();
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisible); };
  }, [load, previewBanners]);

  const visible = banners
    .filter((b) => b.active && (b.placement === 'both' || b.placement === placement))
    .sort((a, b) => a.order - b.order);
  const count = visible.length;
  const safeIndex = count ? Math.min(index, count - 1) : 0;
  latestIndex.current = safeIndex;

  useEffect(() => { if (index !== safeIndex) setIndex(safeIndex); }, [index, safeIndex]);

  /* Penyelamat fokus: dot/link yang sedang fokus unmount saat banner
     menyusut jadi 1 atau slide aktif berganti tanpa link (realtime admin),
     fokus jatuh ke body dan Tab mulai lagi dari atas halaman. Kembalikan
     fokus ke dot/link slide aktif, atau section bila tidak ada keduanya.
     Hanya bila fokus memang hilang ke body — tidak mencuri fokus user yang
     sudah pindah ke elemen lain. */
  const visibleKey = visible.map((b) => `${b.id}|${b.link}`).join(',');
  useEffect(() => {
    /* Banner habis: section unmount, mouseleave/blur tidak pernah jalan,
       pause hover/fokus bisa nyangkut dan autoplay mati selamanya saat
       banner kembali. Bersihkan di sini. */
    if (!count) { setHoverPaused(false); setFocusPaused(false); setTouchPaused(false); setDragging(false); dragLock.current = null; touchSamples.current = []; touchStart.current = null; touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath(); touchCancelledDrag.current = false; retireSuppressClick(performance.now(), true); cancelAnimationFrame(snapRaf.current); return; }
    if (!hadFocusInside.current) return;
    const rescue = () => {
      const active = document.activeElement as HTMLElement | null;
      const section = sectionRef.current;
      if (!section) return;
      if (active && active !== document.body) {
        if (!section.contains(active)) return; // fokus sudah pindah keluar
        /* Swipe saat fokus keyboard di dot: dot lama tetap di DOM tapi
           jadi tidak aktif (tabIndex -1). Pindahkan ke dot slide aktif
           agar roving tabindex dan posisi Tab tetap masuk akal. Fokus
           mouse tidak diganggu. */
        const dotIndex = active.getAttribute('data-banner-dot-index');
        if (dotIndex !== null && Number(dotIndex) !== safeIndex && focusPaused) {
          dotRefs.current[safeIndex]?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        }
        /* Chevron fokus lalu viewport menyusut ke mobile (hidden):
           elemen fokus tersembunyi, fokus efektif hilang. */
        if (active === section || active.offsetParent !== null) return;
      }
      const byKind = focusKind.current === 'card'
        ? [cardLinkRefs.current[safeIndex], dotRefs.current[safeIndex]]
        : focusKind.current === 'chevron'
          ? [chevronRefs.current[0], chevronRefs.current[1], cardLinkRefs.current[safeIndex], dotRefs.current[safeIndex]]
          : [dotRefs.current[safeIndex], cardLinkRefs.current[safeIndex]];
      /* Kandidat tersembunyi (chevron di mobile) dilewati: focus() ke
         display:none tidak melakukan apa-apa dan fokus tetap hilang. */
      const target = byKind.find((el) => el && el.offsetParent !== null) ?? section;
      target?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      // Fokus hasil penyelamatan adalah fokus keyboard: autoplay berhenti.
      setFocusPaused(true);
    };
    rescue();
    /* Resize/rotasi device bisa menyembunyikan chevron yang sedang fokus
       tanpa perubahan count/index; cek ulang sesudah resize. */
    window.addEventListener('resize', rescue);
    return () => window.removeEventListener('resize', rescue);
    // visibleKey: banner diganti realtime (jumlah sama) juga bisa
    // meng-unmount link kartu yang sedang fokus.
  }, [count, safeIndex, visibleKey, focusPaused]);

  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      // Tab tersembunyi: jangan ganti slide yang tidak dilihat user.
      if (document.visibilityState !== 'visible') return;
      setIndex((i) => (i + 1) % count);
    }, 5000);
    return () => clearInterval(timer);
    // index ikut dependensi: navigasi manual (panah/klik/swipe) mereset
    // hitungan 5 detik, slide tidak langsung loncat sesudah user memilih.
  }, [count, paused, index]);

  if (!count) return null;

  const go = (next: number) => {
    const target = ((next % count) + count) % count;
    setIndex(target);
    // Umumkan hanya navigasi manual; autoplay tidak mengganggu screen reader.
    const banner = visible[target];
    if (banner) {
      const of = lang === 'en' && !location.pathname.startsWith('/admin') ? 'of' : 'dari';
      const text = `Banner ${target + 1} ${of} ${count}: ${trField(banner.title, banner.titleEn)}`;
      /* Kosongkan dulu lalu isi lagi: teks yang sama persis (Home di slide
         pertama, klik dot aktif) tetap diumumkan ulang, dan panah ditahan
         (key repeat) hanya mengumumkan slide terakhir, bukan spam. */
      if (announceTimer.current) clearTimeout(announceTimer.current);
      setAnnounce('');
      announceTimer.current = setTimeout(() => setAnnounce(text), 40);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!sliderKeyAllowed({
      altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey,
      isComposing: (e.nativeEvent as KeyboardEvent).isComposing,
      keyCode: e.keyCode, defaultPrevented: e.defaultPrevented,
    })) return;
    const target = sliderKeyTarget(e.key, safeIndex, count);
    if (target === null) return;
    const el = e.target as HTMLElement;
    // Jangan bajak panah dari isian teks/editor bila kelak ada di dalam slider
    // (contenteditable kosong/plaintext-only juga editor).
    if (el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    e.preventDefault();
    // Navigasi keyboard = fokus keyboard: autoplay wajib berhenti.
    hadFocusInside.current = true;
    setFocusPaused(true);
    const fromDot = el.closest('[data-banner-dot]');
    const fromCard = el.closest('[data-banner-cardlink]');
    go(target);
    // Fokus mengikuti slide baru: dot lama/link kartu lama unmount atau
    // jadi tidak aktif, tanpa ini fokus jatuh ke body dan Tab mulai dari atas.
    if (fromDot || fromCard) {
      requestAnimationFrame(() => {
        /* Jangan curi fokus balik bila user sudah Tab/click keluar slider
           sebelum frame ini jalan. */
        const active = document.activeElement;
        const section = sectionRef.current;
        if (active && active !== document.body && section && !section.contains(active)) return;
        const focusOpts = { preventScroll: true, focusVisible: true } as FocusOptions;
        if (fromDot) { dotRefs.current[target]?.focus(focusOpts); return; }
        const link = cardLinkRefs.current[target];
        if (link) link.focus(focusOpts);
        else if (dotRefs.current[target]) dotRefs.current[target]?.focus(focusOpts);
        else sectionRef.current?.focus(focusOpts);
      });
    }
  };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-roledescription="carousel"
      aria-label={tr('Info Portal Uang')}
      aria-describedby={count > 1 ? hintId : undefined}
      className={`relative touch-pan-y select-none rounded-3xl outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${className}`}
      onKeyDown={onKeyDown}
      onPointerDownCapture={(e) => {
        /* Hanya pointerdown primer tombol utama yang berarti interaksi
           sah berikutnya. Klik kanan/tengah, penghapus pen, atau jari
           non-primer di tengah jeda sebelum click sintetis tiba tidak
           boleh membersihkan token: click sintetis sesudahnya lalu
           membuka link yang baru saja di-swipe. */
        if (!e.isPrimary || e.button !== 0) return;
        /* Pointerdown baru = interaksi sah berikutnya. Click sintetis
           sentuhan sebelumnya selalu tiba sebelum pointerdown baru,
           jadi penelan click yang masih tersisa adalah basi (mis.
           seret kembali ke awal lalu lepas di luar section sehingga
           click sintetis tidak pernah sampai sini) dan tidak boleh
           menelan tap/klik sah ini. */
        /* Tapi pointerdown jari kedua di tengah seretan / sesudah
           seretan dibatalkan BUKAN interaksi sah baru: membersihkan
           penelan di situ membuat click susulan membuka link. Hanya
           bersihkan bila tidak ada sentuhan aktif/dibatalkan. */
        if (!touchStart.current && !touchCancelledDrag.current) {
          /* Pensiunkan dengan waktu pointerdown ini: click lama yang
             dibuat sebelum pointerdown masih dikenali riwayat token,
             click tap ini sendiri dibuat sesudahnya jadi tidak cocok.
             Waktu pointerdown sah ini juga batas relaksasi lapis 20;
             timeStamp tidak sah dicatat NaN (relaksasi tanpa token
             sekarang mati, tap sah tetap lolos). */
          const pointerDownHandlerNow = performance.now();
          const pointerDownValid = sliderEventTimeOrNull(
            e.timeStamp, pointerDownHandlerNow);
          suppressClickLastPointerDownAt.current = pointerDownValid ?? Number.NaN;
          const identity = bannerControlIdentity(e.target);
          /* Lapis 24: buang pending sisa pointerup terlewat
             se-pointerId dan pending cancel duluan saat cap
             terlampaui (sliderPendingLegitEnqueue). */
          suppressClickPendingLegit.current = sliderPendingLegitEnqueue(
            suppressClickPendingLegit.current, {
              pointerId: e.pointerId,
              downAt: pointerDownValid ?? pointerDownHandlerNow,
              upAt: null,
              upFallback: false,
              cancelled: false,
              x: e.clientX,
              y: e.clientY,
              upX: e.clientX,
              upY: e.clientY,
              targetKind: identity.kind,
              targetKey: identity.key,
            });
          retireSuppressClick(pointerDownValid ?? pointerDownHandlerNow);
        }
      }}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onClickCapture={(e) => {
        /* Click bawaan sesudah swipe ditelan agar tidak membuka link.
           Hanya click pertama: tap sah user berikutnya (mis. langsung
           mengetuk CTA/dot sesudah swipe) tidak ikut tertelan:
           pointerdown tap itu membersihkan token basi duluan. */
        /* Click keyboard (Enter/Space, detail 0) bukan click sintetis
           sesudah sentuhan dan tidak boleh ikut tertelan. */
        /* Click fallback ditandai eksplisit: timeStamp click tidak sah
           membuat clickAt = waktu handler, dan handler yang antre
           >5 detik tidak boleh mengedaluwarsakan token (lihat
           sliderSuppressClickArmed). TimeStamp click sah yang antre
           >10 detik tetap dipercaya bila seasal token (lihat
           sliderClickEventTimeOrNull), jadi umur dihitung dari
           click dibuat, bukan handler jalan. */
        const clickHandlerNow = performance.now();
        const clickValid = sliderClickEventTimeOrNull(
          e.timeStamp, clickHandlerNow, suppressClickArmedAt.current,
          suppressClickArmedFallback.current);
        const clickAt = clickValid ?? clickHandlerNow;
        const clickFallback = clickValid == null;
        /* Click lama swipe sebelumnya yang handler-nya antre:
           cocok jendela token lama di riwayat, termasuk yang baru
           dibuat sesudah token lama pensiun/sesudah re-arm cepat
           karena tap-delay browser (lapis 20). Telan tanpa
           mengonsumsi token sekarang, dan buang entri riwayatnya
           agar hanya tertelan sekali. */
        /* Lapis 22: click tap sah yang ditunggu tidak boleh masuk
           jalur riwayat sama sekali (timeStamp jitter sedikit
           sebelum pointerdown pun tidak menelannya). Click lain
           selagi pending belum menghasilkan click adalah penyela:
           bila cocok jendela token lama, itu click lama dan
           ditelan tanpa mengonsumsi pending. Pending kedaluwarsa
           5 detik sesudah down/up menurut waktu click dibuat
           (bukan handler jalan, antrean handler tidak membasikannya)
           agar click AT jauh sesudahnya tidak selamanya dianggap
           penyela. Lapis 23: pemilik pending dipilih jarak
           terdekat ke titik lepas, bukan pending pertama yang
           cocok, agar dua tap tertunda tidak saling mengonsumsi;
           click persis di titik lepas tetap cocok walau dibuat
           >1 detik sesudah pointerup. */
        const pendingLegit = suppressClickPendingLegit.current;
        const pendingIdentity = bannerControlIdentity(e.target);
        const pendingMatchIndex = sliderPendingLegitClickIndex(
          e.detail, e.timeStamp, clickHandlerNow, e.clientX, e.clientY,
          pendingLegit.map((pending) => ({
            ...pending,
            /* Lapis 26: pending press luar cocok ke target section
             mana pun (seret masuk mendarat di section, layout
             bergeser bisa mendarat di kartu/dot/chevron);
             bukan jenis target yang membatasi. Lapis 27:
             pencocokannya dipersempit ≤2px + ≤1 detik agar
             pending press luar yatim (tanpa click) tidak
             menampung click lama. */
          targetMatches: pending.targetKind === 'outside'
              || (pending.targetKind === pendingIdentity.kind
                && (pending.targetKind === 'card'
                  || pending.targetKind === 'section'
                  || pending.targetKey === pendingIdentity.key)),
          })));
        const pendingMatches = pendingMatchIndex >= 0;
        const pendingOutstanding = pendingLegit.some((pending, index) => (
          index !== pendingMatchIndex
          && clickAt - (pending.upAt ?? pending.downAt) <= 5000
        ));
        const staleIndex = pendingMatches ? -1 : sliderStaleSuppressClickIndex(
          e.detail, e.timeStamp, clickHandlerNow,
          suppressClickPreviousTokens.current, suppressClickArmedAt.current,
          suppressClickLastPointerDownAt.current,
          suppressClickRelaxedStaleArmed.current,
          pendingOutstanding);
        if (staleIndex >= 0) {
          suppressClickPreviousTokens.current.splice(staleIndex, 1);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        /* Click antre lama dari swipe sebelumnya (dibuat jauh sebelum
           token ini ter-arm ulang) ditelan tanpa mengonsumsi token:
           click susulan swipe sekarang masih harus ditelan juga.
           Token kedaluwarsa dibersihkan saat click lewat agar tidak
           ada token basi tertinggal terpasang. */
        const clickAction = sliderSuppressClickAction(
          e.detail, suppressClickArmedAt.current, clickAt,
          suppressClickArmedFallback.current, clickFallback);
        if (clickAction === 'suppress' || clickAction === 'suppress-keep') {
          if (clickAction === 'suppress') {
            retireSuppressClick(clickAt, true);
            /* Click pointer pending sendiri sudah terhitung sebagai
               click swipe yang ditelan; pending itu selesai. Click
               lama suppress-keep tidak mengonsumsi pending. */
            if (pendingMatches) {
              suppressClickPendingLegit.current.splice(pendingMatchIndex, 1);
            }
          }
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (clickAction === 'pass-clear') retireSuppressClick(clickAt, true);
        if (pendingMatches) {
          suppressClickPendingLegit.current.splice(pendingMatchIndex, 1);
        }
        if (e.detail > 0) {
          suppressClickPendingLegit.current = suppressClickPendingLegit.current
            .filter((pending) => clickAt - (pending.upAt ?? pending.downAt) <= 5000);
        }
        /* Lapis 21: click yang lolos (tap sah, atau keyboard
           detail 0 yang tidak pernah ditelan) adalah click
           terhitung. Click lama tap-delay detail>0 yang tiba
           sesudahnya tanpa pointerdown sah baru tetap harus
           tertelan riwayat, bukan membuka link. */
        suppressClickRelaxedStaleArmed.current = true;
        /* Klik mouse/sentuh sungguhan (detail > 0) pada dot/chevron:
           fokusnya fokus pointer, autoplay tidak boleh berhenti
           selamanya sesudah pointer pergi. Enter/Space keyboard
           menghasilkan click detail 0 dan tidak melepas pause.
           Pointerdown saja tidak cukup: swipe sentuh yang dimulai saat
           fokus keyboard di dalam tidak boleh menjalankan autoplay. */
        if (e.detail > 0) setFocusPaused(false);
      }}
      onFocus={(e) => {
        hadFocusInside.current = true;
        const el = e.target as HTMLElement;
        focusKind.current = el.closest('[data-banner-dot]') ? 'dot'
          : el.closest('[data-banner-cardlink]') ? 'card'
          : el.closest('[data-banner-chevron]') ? 'chevron' : 'section';
        let keyboardFocus = false;
        try { keyboardFocus = el.matches(':focus-visible'); } catch { keyboardFocus = true; }
        if (keyboardFocus) setFocusPaused(true);
      }}
      onBlur={(e) => {
        const related = e.relatedTarget as Node | null;
        if (!e.currentTarget.contains(related)) {
          setFocusPaused(false);
          // relatedTarget null bisa berarti elemen fokus baru di-unmount;
          // penanda fokus dibiarkan untuk penyelamat fokus di atas.
          if (related) hadFocusInside.current = false;
        }
      }}
      onTouchStart={(e) => {
        cancelAnimationFrame(snapRaf.current);
        if (e.touches.length !== 1) {
          /* Jari kedua di tengah seretan (percobaan pinch di atas link):
             batalkan swipe, dan click sesudah lepas tidak boleh membuka
             link bila jari pertama sudah menyeret >16px. */
          if (sliderShouldSuppressClick(0, 0, 0, touchPeak.current.dx, touchPeak.current.dy,
            touchPath.current.length, touchPath.current.peakDistance)) {
            armSuppressClickEvent(e.timeStamp);
            touchCancelledDrag.current = true;
          }
          touchStart.current = null; dragLock.current = null; touchSamples.current = [];
          touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath();
          setDragging(false); snapBack();
        } else {
          const startT = sliderEventTimeOrNull(e.timeStamp, performance.now());
          touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: startT };
          dragLock.current = null;
          touchSamples.current = startT == null ? [] : [{ x: e.touches[0].clientX, t: startT }];
          touchPeak.current = { dx: 0, dy: 0 };
          resetTouchPath(e.touches[0].clientX, e.touches[0].clientY);
          touchCancelledDrag.current = false;
        }
        setTouchPaused(true);
      }}
      onTouchMove={(e) => {
        const start = touchStart.current;
        if (!start || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - start.x;
        const dy = e.touches[0].clientY - start.y;
        if (Math.abs(dx) > Math.abs(touchPeak.current.dx)) touchPeak.current.dx = dx;
        if (Math.abs(dy) > Math.abs(touchPeak.current.dy)) touchPeak.current.dy = dy;
        touchPath.current.length += Math.hypot(
          e.touches[0].clientX - touchPath.current.lastX,
          e.touches[0].clientY - touchPath.current.lastY,
        );
        touchPath.current.lastX = e.touches[0].clientX;
        touchPath.current.lastY = e.touches[0].clientY;
        touchPath.current.peakDistance = Math.max(
          touchPath.current.peakDistance, Math.hypot(dx, dy),
        );
        /* Banner tunggal tidak bergeser, tapi puncak geseran tetap dicatat:
           seret ragu di atas link banner tunggal lalu lepas bukan tap dan
           tidak boleh membuka link (tap sungguhan tetap membuka). */
        if (count < 2) return;
        /* Sampel kecepatan hanya dari timeStamp kejadian yang sah:
           sampel fallback waktu handler yang telat memampatkan
           interval terhadap touchend ber-timeStamp sah sehingga
           kecepatan lepas menggelembung (endFlick/veto palsu). */
        const moveT = sliderEventTimeOrNull(e.timeStamp, performance.now());
        if (moveT != null) {
          touchSamples.current = [...touchSamples.current.filter((s) => moveT - s.t >= 0 && moveT - s.t <= 120),
            { x: e.touches[0].clientX, t: moveT }];
        }
        const prevLock = dragLock.current;
        dragLock.current = sliderDirectionLock(dx, dy, dragLock.current);
        /* Kunci vertikal = scroll halaman (touch-pan-y menyerahkannya
           ke browser): slide tidak ikut bergeser. Kunci horizontal:
           slide mengikuti jari sebanding lebar kartu, tanpa jitter
           saat goyangan vertikal kecil di tengah seretan. */
        const width = sectionRef.current?.clientWidth ?? 0;
        const offset = sliderDragOffset(dx, dy, width, dragLock.current);
        if (offset !== 0) { cancelAnimationFrame(snapRaf.current); setDragging(true); applyDragOffset(offset, safeIndex); }
        else if (prevLock === 'horizontal' && dragLock.current === 'vertical') {
          /* Belokan kuat jadi scroll di tengah seretan: slide kembali
             beranimasi, bukan melompat kasar ke posisi semula. */
          setDragging(false); snapBack();
        }
      }}
      onTouchCancel={(e) => {
        /* Gesture dibatalkan browser sesudah menyeret: click susulan
           (bila ada) tidak boleh membuka link di bawah jari. */
        if (sliderShouldSuppressClick(0, 0, 0, touchPeak.current.dx, touchPeak.current.dy,
          touchPath.current.length, touchPath.current.peakDistance)) {
          armSuppressClickEvent(e.timeStamp);
        }
        touchStart.current = null; dragLock.current = null; touchSamples.current = [];
        touchPeak.current = { dx: 0, dy: 0 }; resetTouchPath(); touchCancelledDrag.current = false;
        setDragging(false); snapBack(); setTouchPaused(false);
      }}
      onTouchEnd={(e) => {
        const start = touchStart.current;
        const end = e.changedTouches[0];
        const peak = touchPeak.current;
        const path = { ...touchPath.current };
        touchStart.current = null;
        dragLock.current = null;
        touchPeak.current = { dx: 0, dy: 0 };
        resetTouchPath();
        setDragging(false);
        // Jari lain masih menempel: tetap tahan autoplay sampai lepas semua.
        if (e.touches.length === 0) setTouchPaused(false);
        if (!start || !end) {
          touchSamples.current = [];
          /* Semua jari lepas sesudah seretan dibatalkan jari kedua:
             arm ulang penelan click dari touchend terakhir agar umur
             token dihitung dari lepasnya jari terakhir. */
          if (e.touches.length === 0 && touchCancelledDrag.current) {
            armSuppressClickEvent(e.timeStamp);
            touchCancelledDrag.current = false;
          }
          snapBack(); return;
        }
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        /* Kecepatan lepas dari sampel ≤120ms terakhir. Durasi dan
           kecepatan hanya dihitung bila kedua ujungnya ber-timeStamp
           kejadian sah: basis campur (satu ujung fallback waktu
           handler yang telat) memampatkan durasi drag lambat 900ms
           jadi ≤280ms dan interval kecepatan jadi sempit, keduanya
           flick palsu — bukan hanya durasi negatif lapis 12.
           `now` untuk arm token tetap selalu terisi. */
        const handlerNow = performance.now();
        const endT = sliderEventTimeOrNull(e.timeStamp, handlerNow);
        const now = endT ?? handlerNow;
        const releaseVelocityX = sliderReleaseVelocity(touchSamples.current, end.clientX, endT);
        touchSamples.current = [];
        const durationMs = start.t != null && endT != null ? endT - start.t : Number.NaN;
        const step = sliderSwipeDecision(dx, dy, durationMs, count, releaseVelocityX);
        /* Geser >16px yang tidak jadi swipe (ragu/berubah pikiran) juga
           tidak boleh membuka link/dot di bawah jari saat lepas — termasuk
           seret jauh lalu kembali ke dekat titik awal: posisi lepasnya
           kecil, tapi puncak geserannya membuktikan itu bukan tap. */
        if (sliderShouldSuppressClick(step, dx, dy, peak.dx, peak.dy,
          path.length + Math.hypot(end.clientX - path.lastX, end.clientY - path.lastY),
          Math.max(path.peakDistance, Math.hypot(dx, dy)))) {
          /* Arm dengan `now` yang sama: menghitung ulang waktu event
             saat timeStamp tidak sah memakai performance.now() yang
             lebih akhir dari click sintetis, umur token negatif dan
             click lolos membuka link (fail-open). */
          armSuppressClick(now, endT == null);
        }
        if (step) {
          /* Jangan nol-kan offset dulu: render go() memasang transform
             slide tujuan + transisi dalam commit yang sama, jadi slide
             beranimasi mulus dari posisi jari, bukan melompat balik dulu. */
          go(safeIndex + step);
        } else {
          snapBack();
        }
      }}
    >
      {count > 1 && (
        <span id={hintId} className="sr-only">
          {lang === 'en' && !location.pathname.startsWith('/admin')
            ? 'Use the left and right arrow keys to change banner.'
            : 'Gunakan tombol panah kiri dan kanan untuk mengganti banner.'}
        </span>
      )}
      <span aria-live="polite" className="sr-only">{announce}</span>
      {/* Wrapper relatif khusus kartu: chevron top-1/2 selalu di tengah
          kartu berapa pun tingginya di hp/tablet/pc, bukan top tetap
          52px yang meleset saat teks membungkus lebih tinggi. */}
      <div className="relative">
      <div className="overflow-hidden rounded-3xl shadow-[0_6px_24px_rgba(15,23,42,0.10)]">
        <div
          ref={trackRef}
          className={`flex ease-out motion-reduce:transition-none ${dragging ? 'transition-none' : 'transition-transform duration-500'}`}
          style={{ transform: `translateX(calc(-${safeIndex * 100}% + 0px))` }}
        >
          {visible.map((banner, i) => {
            const isExternal = /^https:\/\//i.test(banner.link);
            // Link internal banner dari admin yang route-nya tidak ada
            // tidak ditampilkan, agar user tidak kena link rusak.
            const linkOk = isExternal || isValidInternalRoute(banner.link);
            const cta = banner.link && linkOk && banner.ctaLabel ? (
              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-slate-900 shadow-sm">
                {trField(banner.ctaLabel, banner.ctaLabelEn)} <ArrowRight className="h-3.5 w-3.5" />
              </span>
            ) : null;
            const cardLink = banner.link && linkOk && !previewBanners && i === safeIndex ? (
              isExternal ? (
                <a
                  ref={(el) => { cardLinkRefs.current[i] = el; }}
                  data-banner-cardlink
                  draggable={false}
                  aria-describedby={count > 1 ? hintId : undefined}
                  href={banner.link} target="_blank" rel="noopener noreferrer"
                  aria-label={`${trField(banner.title, banner.titleEn)}: ${trField(banner.ctaLabel || 'Buka', banner.ctaLabelEn)}`}
                  className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                />
              ) : (
                <Link
                  ref={(el) => { cardLinkRefs.current[i] = el; }}
                  data-banner-cardlink
                  draggable={false}
                  aria-describedby={count > 1 ? hintId : undefined}
                  to={banner.link}
                  aria-label={`${trField(banner.title, banner.titleEn)}: ${trField(banner.ctaLabel || 'Buka', banner.ctaLabelEn)}`}
                  className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                />
              )
            ) : null;
            return (
              <article
                key={banner.id}
                aria-hidden={i !== safeIndex}
                className={`relative min-h-[112px] w-full shrink-0 overflow-hidden bg-gradient-to-br px-4 py-4 text-white sm:min-h-[120px] ${count > 1 ? 'sm:px-16' : 'sm:px-6'} ${COLOR_CLASSES[banner.color] || COLOR_CLASSES.biru}`}
              >
                {cardLink}
                <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
                <div aria-hidden className="pointer-events-none absolute -bottom-12 right-16 h-24 w-24 rounded-full bg-white/10" />
                <div className="relative flex items-center gap-3 sm:gap-4">
                  <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 min-[380px]:flex">
                    <Megaphone className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-sm font-extrabold tracking-tight sm:text-base">{trField(banner.title, banner.titleEn)}</h2>
                    {banner.text && (
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-white/90 sm:text-sm">{trField(banner.text, banner.textEn)}</p>
                    )}
                  </div>
                  {cta && <div className="shrink-0">{cta}</div>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
      {count > 1 && (
        <>
          <button
            ref={(el) => { chevronRefs.current[0] = el; }}
            data-banner-chevron
            data-banner-chevron-index={0}
            type="button" aria-label={tr('Banner sebelumnya')} aria-describedby={hintId} onClick={() => go(safeIndex - 1)}
            className="absolute left-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white shadow backdrop-blur transition hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            ref={(el) => { chevronRefs.current[1] = el; }}
            data-banner-chevron
            data-banner-chevron-index={1}
            type="button" aria-label={tr('Banner berikutnya')} aria-describedby={hintId} onClick={() => go(safeIndex + 1)}
            className="absolute right-2 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white shadow backdrop-blur transition hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}
      </div>

      {count > 1 && (
        <>
          <div className="mt-1.5 flex items-center justify-center gap-1">
            {visible.map((banner, i) => (
              <button
                key={banner.id}
                ref={(el) => { dotRefs.current[i] = el; }}
                data-banner-dot
                data-banner-dot-index={i}
                type="button"
                tabIndex={i === safeIndex ? 0 : -1}
                aria-label={`Banner ${i + 1}: ${trField(banner.title, banner.titleEn)}`}
                aria-current={i === safeIndex}
                aria-describedby={hintId}
                onClick={() => go(i)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <span className={`h-2 rounded-full transition-all ${i === safeIndex ? 'w-7 bg-[#1D4ED8]' : 'w-2 bg-slate-400'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
};
