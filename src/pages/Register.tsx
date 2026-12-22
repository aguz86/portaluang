import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Eye,
  EyeOff,
  Check,
  X,
  Clock,
  Calendar,
  Crown,
  ShieldCheck,
  ArrowRight,
  Zap,
  CheckCircle2,
  ChevronDown,
  Mail,
  Loader2,
  KeyRound,
} from "lucide-react";
import { LandingLayout } from "../components/LandingLayout";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import {
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  saveUserRegistration,
  claimTrialFromServer,
  hasUserUsedTrial,
  getSavedSelectedPlan,
  saveSelectedPlan,
} from "../utils/subscription";
import { checkIsAuthenticated, setUserAuthSession } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";

export default function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();

  const formSectionRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const otpOverlayRef = useRef<HTMLDivElement>(null);
  const otpLoadingRef = useRef(false);
  // v7: penjaga sinkron anti dobel-submit. Tombol verifikasi
  // disabled saat loading tidak cukup: Enter di input tetap
  // men-submit form, dan klik ganda cepat lolos sebelum state
  // loading ter-render. Ref yang sama menjaga kirim-ulang agar
  // verifikasi dan kirim kode baru tidak balapan.
  const otpBusyRef = useRef(false);
  const otpFocusScrollTimer = useRef<number | undefined>(undefined);
  const otpRefocusTimer = useRef<number | undefined>(undefined);

  const nextParam = searchParams.get("next") || "";
  const safeNext = /^\/(affiliate|app)(\/|\?|$)/.test(nextParam) && !/[\\\u0000-\u001f]/.test(nextParam) ? nextParam : "";
  const initialPlanParam = searchParams.get("plan") as SubscriptionPlanId;
  const validPlanIds: SubscriptionPlanId[] = ["free_trial", "monthly", "semi_annual", "annual"];
  const defaultPlan: SubscriptionPlanId = validPlanIds.includes(initialPlanParam) ? initialPlanParam : (getSavedSelectedPlan() || "free_trial");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [referralCode, setReferralCode] = useState(() => {
    const v = (searchParams.get("ref") || localStorage.getItem("pu_affiliate_ref") || "").trim().toUpperCase();
    return /^J\d{5}$/.test(v) ? v : "";
  });
  const [referralMsg, setReferralMsg] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(defaultPlan);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  // OTP Verification State
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [otpError, setOtpError] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  // v8: nonce agar error/info yang sama persis (salah OTP dua kali)
  // tetap diumumkan ulang role=alert/status — tanpa remount,
  // teks identik tidak memicu pengumuman screen reader kedua.
  const [otpNoticeNonce, setOtpNoticeNonce] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (checkIsAuthenticated()) {
      saveSelectedPlan(defaultPlan);
      navigate(safeNext || `/checkout?plan=${defaultPlan}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { saveSelectedPlan(selectedPlanId); }, [selectedPlanId]);

  // Scroll-lock bocor dari sheet/modal halaman sebelumnya (body inline
  // overflow:hidden tertinggal) membuat halaman registrasi tidak bisa
  // di-scroll mouse/touch. Bersihkan saat masuk, kecuali memang ada
  // overlay yang sedang terbuka.
  useEffect(() => {
    if (!document.querySelector('div.fixed.inset-0')) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
  }, []);

  // Modal OTP: kunci scroll halaman belakang selama terbuka (wheel/
  // touch/keyboard tidak menggeser form di belakang), pulihkan persis
  // nilai sebelumnya saat tutup/unmount agar tidak bocor mengunci
  // halaman berikutnya. Escape menutup, fokus OTP tanpa lompat scroll.
  // v4: fokus terperangkap di dalam modal (Tab tidak lari ke form
  // belakang) dan dikembalikan ke elemen pemicu saat tutup; overlay
  // mengikuti visualViewport agar di iOS (100dvh tidak menyusut saat
  // keyboard terbuka) sheet + tombol sticky tidak tertutup keyboard.
  useEffect(() => {
    if (!otpModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const openPath = window.location.pathname;
    document.body.style.overflow = 'hidden';
    // v6: kunci html juga — di Safari rubber-band/geser halaman
    // belakang bisa lewat elemen html walau body sudah fixed/hidden.
    document.documentElement.style.overflow = 'hidden';
    // v5 iOS: overflow:hidden di body tidak mempan di Safari (halaman
    // belakang tetap bisa digeser/rubber-band dan visualViewport
    // offsetTop ikut meloncat saat keyboard membuka). Kunci body
    // position:fixed di posisi scroll sekarang, pulihkan persis saat
    // tutup. Desktop (pointer halus) cukup overflow agar tidak ada
    // lompatan lebar scrollbar.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const lockY = window.scrollY;
    const prevBody = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
    };
    if (coarse) {
      document.body.style.position = 'fixed';
      document.body.style.top = `-${lockY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
    }
    const prevFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Sama seperti tap backdrop: jangan tutup di tengah
        // verifikasi/kirim ulang, error hasil request bisa hilang
        // di modal tertutup dan user terdampar.
        if (!otpLoadingRef.current) setOtpModalOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !otpOverlayRef.current) return;
      const focusables = Array.from(otpOverlayRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      )).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // v6: fokus bisa berada di luar modal (tap backdrop di iOS
      // memindahkan fokus ke body); Tab berikutnya jangan lari ke
      // form registrasi di belakang — tarik kembali ke modal.
      if (!focusables.includes(document.activeElement as HTMLElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const vv = window.visualViewport;
    let syncRaf = 0;
    // v10 histeresis ambang mode: URL bar Android landscape
    // muncul/hilang menggeser vv.height puluhan px melewati
    // ambang 360/520 berulang, layout modal meloncat-loncat di
    // bawah jari. Mode masuk di ambang, keluar 28px di atasnya.
    let compactOn = false;
    let shortOn = false;
    // v11: histeresis juga untuk tiny/micro/nano/short-tight.
    // Menggeser divider split-screen portrait melewati ambang
    // 430/250/195/170 berulang membuat label/info/header
    // muncul-hilang dan layout meloncat di bawah jari (v10
    // hanya compact/short yang ber-histeresis). Masuk di
    // ambang, keluar 16-28px di atasnya.
    let tinyOn = false;
    let microOn = false;
    let nanoOn = false;
    let shortTightOn = false;
    // v16: latch info+error sama-sama tinggi (email sangat
    // panjang / pesan server panjang, masing-masing mendekati
    // cap 7rem). Sekali terukur tinggi tetap dianggap tinggi
    // selama keduanya tampil — sesudah mode short menyala
    // tingginya terpotong 3.5rem/info tersembunyi, ukur ulang
    // akan mematikan short lalu menyalakannya lagi flip-flop.
    let tallNoticesOn = false;
    // v19: canvas dipakai ulang untuk mengukur wrap kata info
    // tersembunyi; cache per teks/font/lebar agar scroll vv
    // beruntun tidak mengukur ulang teks yang sama.
    const noticeMeasureCtx = document.createElement('canvas')
      .getContext('2d');
    let noticeMeasureCache = { key: '', lines: 1 };
    const applyViewport = () => {
      syncRaf = 0;
      const overlay = otpOverlayRef.current;
      if (!overlay || !vv) return;
      overlay.style.height = `${vv.height}px`;
      overlay.style.top = `${vv.offsetTop}px`;
      overlay.style.bottom = 'auto';
      // Pinch-zoom/landscape: lebar + offset kiri ikut visualViewport
      // agar sheet tidak melebar keluar area terlihat.
      overlay.style.width = `${vv.width}px`;
      overlay.style.left = `${vv.offsetLeft}px`;
      overlay.style.right = 'auto';
      // Keyboard terbuka: safe-area bawah sudah tertutup keyboard,
      // padding safe-area aksi sticky jadi celah dobel di atas
      // keyboard (env() tetap 34px di iPhone). Tandai untuk CSS.
      // v6: pinch-zoom juga menyusutkan vv.height — tanpa guard
      // scale, zoom dianggap keyboard (padding safe-area hilang)
      // dan mode ringkas menyala padahal user sedang memperbesar.
      const zoomed = (vv.scale ?? 1) > 1.01;
      const kbOpen = !zoomed && window.innerHeight - vv.height > 120;
      overlay.dataset.kb = kbOpen ? '1' : '0';
      // Landscape/area terlihat sangat pendek (<360px; portrait
      // keyboard ~420px tetap normal): mode ringkas (CSS) agar
      // header+input+aksi muat tanpa scroll mentok.
      compactOn = !zoomed && (compactOn ? vv.height < 388 : vv.height < 360);
      overlay.dataset.compact = compactOn ? '1' : '0';
      // v7: landscape+keyboard vv ~200px dengan error tampil
      // membuat form terdesak 0px di v6 (header+error+aksi saja
      // memenuhi sheet, input tertutup tombol ter-pin). Mode
      // tiny (<250px) dan micro (<195px) memadatkan header/
      // error/aksi di CSS agar input 44px + tombol tetap muat.
      tinyOn = !zoomed && (tinyOn ? vv.height < 266 : vv.height < 250);
      overlay.dataset.tiny = tinyOn ? '1' : '0';
      microOn = !zoomed && (microOn ? vv.height < 211 : vv.height < 195);
      overlay.dataset.micro = microOn ? '1' : '0';
      // v8 nano (<170px): header+error+input+aksi tidak muat
      // walau micro; CSS menyembunyikan judul visual (tombol
      // tutup tetap 44px melayang) agar input tidak terpotong.
      nanoOn = !zoomed && (nanoOn ? vv.height < 186 : vv.height < 170);
      overlay.dataset.nano = nanoOn ? '1' : '0';
      // v9 landscape lebar tapi pendek (tablet/fold + keyboard,
      // vv 360-519px): compact mati, tapi padding sm + header +
      // info + error memakan form sampai input/resend terdesak
      // scroll. Mode short khusus landscape (portrait keyboard
      // ~420px tetap normal) memadatkan di CSS.
      // v10: short juga untuk portrait pendek tanpa keyboard
      // (split-screen/fold vv 360-519px, kb=0 karena innerHeight
      // ikut menyusut) — di v9 info+error memakan form sampai
      // input terpotong.
      // v15: portrait + keyboard vv 360-469px ternyata sama
      // terdesaknya (terukur replika v14 info+error EN tampil:
      // 360x380 form 40px input 52px terpotong, 320x360 form
      // 4px, 430x440 kirim ulang terdorong keluar form) karena
      // compact mati di >=360px dan short mati khusus bentuk
      // ini. Short kini menyala juga portrait keyboard di
      // bawah 470px (di atasnya form cukup: 430x470 kirim
      // ulang ikut terlihat tanpa mode ringkas); histeresis
      // keluar 28px di atas ambang masuk masing-masing bentuk
      // agar animasi keyboard/URL bar tidak flip-flop.
      const kbPortrait = kbOpen && vv.width <= vv.height;
      // v16: ambang v15 (470/520px) diukur dengan teks EN
      // standar (info+error ±152px). Email sangat panjang /
      // pesan server panjang membuat keduanya mendekati cap
      // 7rem (terukur replika info+error 203-220px): portrait
      // + keyboard vv 470-539px form tinggal 61-91px, input
      // terpotong dan kirim ulang terdorong keluar walau
      // short mati. Bila keduanya terukur tinggi (>160px,
      // standar 152px tidak ikut), ambang masuk short naik
      // ke 570px; latch di atas menjaga tidak flip-flop dan
      // lepas begitu salah satu notice hilang. Ambang juga
      // diskalakan root font (teks besar 125% = konten rem
      // 1,25x lebih tinggi di vv px yang sama).
      const rootScaleRaw = Math.min(3, Math.max(1,
        (parseFloat(getComputedStyle(document.documentElement)
          .fontSize) || 16) / 16));
      const rootScale = Math.min(1.5, rootScaleRaw);
      const infoEl = overlay.querySelector<HTMLElement>('#otp-info');
      const errorEl = overlay.querySelector<HTMLElement>('#otp-error');
      // v17: ukur tinggi alami notice, bukan hanya offsetHeight.
      // Notice yang muncul saat short sudah menyala terpotong
      // 3.5rem (info portrait bahkan tersembunyi visual 1px),
      // jadi offsetHeight v16 tidak pernah melewati 160px dan
      // latch tidak terpasang: keyboard ditutup ke vv 470-569px
      // short mati satu frame, form terdesak, lalu resize
      // berikutnya menyalakannya lagi (flip yang dicatat v16).
      // scrollHeight memberi tinggi konten penuh walau terpotong
      // cap; info tersembunyi nowrap diestimasi dari scrollWidth
      // (lebar teks satu baris) dibagi lebar sheet.
      // v18: normalisasi ukuran ke mode normal. Di mode
      // short/compact padding notice dipadatkan (8px vs
      // 10/12px) dan di tiny font/line-height error dikecilkan,
      // jadi scrollHeight mentah mengecil 8-16px untuk dua
      // notice: notice borderline (alami normal 161-176px)
      // terukur <=160px saat short menyala, latch gagal, lalu
      // flip lagi saat keyboard ditutup. Estimasi info
      // tersembunyi v17 juga membagi scrollWidth dengan
      // vv.width-48, padahal sheet maks 448px (max-w-md) —
      // di tablet portrait 640-768px lebar teks sebenarnya
      // ~334px, bukan ~600-720px, jadi jumlah baris
      // terestimasi separuhnya dan latch gagal. Sekarang:
      // tinggi konten diskalakan ke line-height normal +
      // padding normal, dan lebar teks dari lebar notice
      // saudaranya yang terlihat (error) / konten sheet.
      // v19: normalisasi ke satuan dasar (root 16px) dari
      // jumlah baris, bukan tinggi px terukur. v18 mengalikan
      // line-height/padding dan ambang latch dengan rootScale
      // yang sama sehingga klasifikasinya sebenarnya berbasis
      // baris, tetapi lebar teks info tersembunyi dikurangi
      // ikon+gap tetap 24px dan padding ter-cap 1,5x: di root
      // font 200% ikon w-4 + gap-2 sebenarnya 48px dan padding
      // normal sm 48px, jadi textW v18 terlalu lebar 36px dan
      // baris terhitung kurang. Estimasi ceil(total/lebar) v18
      // juga mengabaikan sisa ruang wrap kata: tiga kata 150px
      // di teks 262px terhitung 2 baris padahal tampil 3 baris.
      // Sekarang baris terlihat dibaca dari span teks (bebas
      // ikon/padding/border/scrollHeight), baris tersembunyi
      // dihitung greedy per kata/segmen dengan canvas (kata
      // panjang dipecah per karakter seperti break-words), dan
      // lebar teks memakai padding/ikon/gap skala root asli.
      // v20: titik putus baris disamakan dengan browser
      // (terukur Chromium headless, monospace 10 char/baris).
      // v19 me-collapse semua \s jadi spasi, padahal NBSP
      // tidak bisa putus dan U+3000 lebar penuh: teks
      // "aaaaaaaaaa NBSP bbbbbbbbbb cccccccccc" tampil 4
      // baris, v19 menghitung 3, latch bisa gagal. Peluang
      // putus sesudah ? – … 。、！？；： dan sesudah ZWSP/
      // soft-hyphen juga belum dimodelkan v19 (token
      // "bbbbb?ccccc?ddddd" sesudah kata pendek tampil 4
      // baris, v19 char-fill menghitung 3; sebaliknya ZWSP
      // mengisi sisa baris, v19 menghitung kelebihan 1).
      // Em dash putus di depannya. Sekarang hanya whitespace
      // collapsible yang di-collapse, segmen dipotong di
      // titik putus tersebut, dan segmen panjang dipecah per
      // grapheme cluster (emoji ZWJ/tanda gabung tidak
      // dihitung per code point).
      // v22 (union dua varian v21, jangan gabung terpisah):
      // U+202F narrow NBSP itu glue seperti NBSP, bukan
      // titik putus (terukur "aa<U+202F>b10 cc" 2 baris,
      // model lama 3); dan chunk diawali NBSP yang lebih
      // lebar dari baris sesudah segmen break-after
      // (soft-hyphen/ZWSP/hyphen) pindah baris dulu sebelum
      // char-fill (terukur "b10<SHY><NBSP>c10" 4 baris,
      // model lama 3; sesudah ?/slash chunk tetap mengisi
      // sisa baris, terukur 2 baris).
      // v23: chunk em dash+glue (—NBSP/—U+202F...) yang
      // lebih lebar dari baris pindah baris dulu sebelum
      // char-fill (peluang putus di depan em dash diambil
      // browser; terukur "b5—NBSPc10" 3 baris, model v22 2,
      // latch bisa gagal; tanpa glue "b5—c10" tetap mengisi
      // sisa baris, terukur 2). Dan segmen shy solo penuh
      // yang diikuti chunk U+202F muat sebaris tidak dipecah
      // di dalam segmennya (browser putus di shy, chunk
      // glue pindah baris utuh; terukur "b10<SHY>U+202Fc10"
      // 2 baris, model v22 3; chunk 202F lebih lebar dari
      // baris tetap dipecah, terukur c11 3 baris).
      // v24: chunk diawali U+202F yang lebih lebar dari
      // baris sesudah segmen break-after (soft-hyphen/ZWSP/
      // en dash/hyphen) atau U+3000 juga pindah baris dulu
      // seperti NBSP v22 (terukur "b5<ZWSP>U+202Fc11",
      // "b5<U+3000>NBSPc11" nyata 3 baris, model v23 2,
      // latch bisa gagal; sesudah ?/slash/ellipsis/JP
      // chunk tetap mengisi sisa baris, terukur 2). Glue
      // word-joiner/ZWNBSP sesudah em dash ("b5—<WJ>c10"
      // nyata 3, v23 2) dan sesudah ZWSP ("b5<ZWSP><WJ>c11"
      // nyata 3) ikut pindah dulu; sesudah shy/hyphen/
      // en dash/U+3000 glue itu tetap mengisi (terukur 2).
      // v21: soft-hyphen yang mendarat persis di ujung baris
      // penuh (sisa jujur v20) kini dimodelkan: segmen shy
      // sendirian di baris tetapi hyphen tampilannya tidak
      // muat dipecah browser di dalam segmen, termasuk ekor
      // char-fill segmen shy yang lebih lebar dari baris.
      const smUp = window.matchMedia('(min-width: 640px)').matches;
      const basePad = smUp ? 24 : 20;
      const baseLineH = smUp ? 19.5 : 17.875;
      const actualPad = basePad * rootScaleRaw;
      const iconGap = 24 * rootScaleRaw;
      const wrapLines = (text: string, font: string,
        letterSpacing: string, textW: number) => {
        // v20: hanya whitespace collapsible yang di-collapse.
        // NBSP (U+00A0) tidak memberi peluang putus, U+202F/
        // U+3000 lebarnya bukan spasi biasa; ketiganya tetap
        // di dalam kata dan diukur apa adanya.
        const clean = text.replace(/[ \t\n\r\f\v]+/g, ' ')
          .replace(/^ +| +$/g, '');
        if (!clean || !noticeMeasureCtx) return 0;
        const key = `${font}|${letterSpacing}|${textW.toFixed(2)}|${clean}`;
        if (noticeMeasureCache.key === key) {
          return noticeMeasureCache.lines;
        }
        const ctx = noticeMeasureCtx;
        ctx.font = font;
        try {
          (ctx as CanvasRenderingContext2D & {
            letterSpacing?: string;
          }).letterSpacing = letterSpacing || '0px';
        } catch { /* browser lama: abaikan */ }
        const spaceW = ctx.measureText(' ').width;
        const hyphenW = ctx.measureText('-').width;
        let lines = 1;
        let lineW = 0;
        // fitExtra: lebar yang harus muat saat segmen ditaruh
        // tapi tidak menempati baris bila segmen berikutnya
        // ikut sebaris (hyphen soft-hyphen hanya tampil bila
        // baris benar-benar putus di situ; terukur Chromium
        // segmen shy pindah baris bila hyphen-nya tidak muat).
        const put = (w: number, spaceBefore: boolean,
          fitExtra = 0) => {
          const add = (lineW > 0 && spaceBefore ? spaceW : 0) + w;
          if (lineW > 0 && lineW + add + fitExtra > textW) {
            lines += 1;
            lineW = w;
          } else {
            lineW += add;
          }
        };
        // v20: segmen panjang dipecah per grapheme cluster
        // bila Intl.Segmenter tersedia (emoji ZWJ dan tanda
        // gabung lebarnya satu glyph, bukan jumlah code
        // point); fallback per code point.
        const graphemes = (s: string): string[] => {
          try {
            const Seg = (Intl as unknown as {
              Segmenter?: new (l: string, o: object) => {
                segment: (t: string) => Iterable<{
                  segment: string;
                }>;
              };
            }).Segmenter;
            if (Seg) {
              return [...new Seg('id', { granularity: 'grapheme' })
                .segment(s)].map((p) => p.segment);
            }
          } catch { /* fallback di bawah */ }
          return [...s];
        };
        for (const word of clean.split(' ')) {
          // Peluang putus sesudah - / ? – … 。、！？；：,
          // ZWSP, soft-hyphen, U+3000 (terukur
          // Chromium); em dash putus di depannya. Selain itu
          // kata utuh (titik/underscore/@/kolon email tidak
          // memberi peluang putus); segmen lebih lebar dari
          // baris dipecah per grapheme seperti break-word.
          const segments = word.match(
            /[^/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000-]+[-/?\u2013\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000]?|\u2014[^/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000-]*(?:[-/?\u2013\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000])?|[-/?\u2013\u2014\u2026\u3001\u3002\uff01\uff1f\uff1b\uff1a\u200b\u00ad\u3000]/g,
          ) || [word];
          let firstSegment = true;
          let prevBreakAfter = false;
          let prevZwsp = false;
          for (let si = 0; si < segments.length; si++) {
            const segment = segments[si];
            const nextSegment = segments[si + 1] || '';
            const segW = ctx.measureText(segment).width;
            const shy = segment.endsWith('\u00ad');
            if (segW <= textW) {
              put(segW, firstSegment, shy ? hyphenW : 0);
              // v21: segmen soft-hyphen sendirian di baris
              // tetapi hyphen tampilannya tidak muat
              // (segW <= textW < segW + hyphenW) dipecah
              // browser di dalam segmennya sendiri: prefix
              // terbesar yang muat bersama hyphen tinggal,
              // sisanya baris berikutnya. Terukur Chromium
              // (monospace 10 char/baris): "b10<SHY>" solo
              // 2 baris dan "a10 b10<SHY> c10" 4 baris,
              // v20 menghitung 1/3 karena put() hanya wrap
              // bila lineW > 0 sehingga hyphen yang meluber
              // di baris segmen sendiri tidak terlihat.
              if (shy && segW + hyphenW > textW
                && lineW === segW
                && !(nextSegment.startsWith('\u202f')
                  && ctx.measureText(nextSegment).width
                    <= textW)) {
                let prefixW = 0;
                for (const ch of graphemes(segment)) {
                  const chW = ctx.measureText(ch).width;
                  if (prefixW + chW + hyphenW > textW) break;
                  prefixW += chW;
                }
                if (prefixW > 0 && prefixW < segW) {
                  lines += 1;
                  lineW = segW - prefixW;
                }
              }
            } else {
              // Kata lebih lebar dari satu baris pindah baris
              // dulu (break-word), tidak mengisi sisa baris ini.
              // v22: chunk diawali NBSP sesudah segmen
              // break-after juga pindah dulu (peluang putus
              // nyata sebelum chunk glue itu).
              if ((firstSegment
                || (prevBreakAfter
                  && (segment.startsWith('\u00a0')
                    || segment.startsWith('\u202f')))
                || (prevZwsp
                  && (segment.startsWith('\u2060')
                    || segment.startsWith('\ufeff')))
                || (segment.startsWith('\u2014')
                  && (segment[1] === '\u00a0'
                    || segment[1] === '\u202f'
                    || segment[1] === '\u2060'
                    || segment[1] === '\ufeff')))
                && lineW > 0) {
                lines += 1;
                lineW = 0;
              }
              let firstChar = true;
              const widths: number[] = [];
              for (const ch of graphemes(segment)) {
                const chW = ctx.measureText(ch).width;
                widths.push(chW);
                put(chW, firstSegment && firstChar);
                firstChar = false;
              }
              // v21: baris terakhir char-fill segmen
              // soft-hyphen penuh sampai hyphen tampilannya
              // tidak muat: ekor segmen pindah baris
              // (terukur "b20<SHY>" solo 3 baris, v20
              // menghitung 2).
              if (shy && lineW + hyphenW > textW) {
                let movedW = 0;
                for (let i = widths.length - 1; i >= 0; i--) {
                  if (lineW - movedW + hyphenW <= textW) break;
                  movedW += widths[i];
                }
                if (movedW > 0 && movedW < lineW) {
                  lines += 1;
                  lineW = movedW;
                }
              }
            }
            firstSegment = false;
            prevBreakAfter = /[\u00ad\u200b\u2013\u3000-]$/
              .test(segment);
            prevZwsp = segment.endsWith('\u200b');
          }
        }
        noticeMeasureCache = { key, lines };
        return lines;
      };
      const noticeNaturalH = (el: HTMLElement,
        sibling: HTMLElement | null) => {
        const cap = 112;
        const span = el.querySelector<HTMLElement>('span');
        if (el.offsetHeight > 4) {
          const cs = getComputedStyle(span || el);
          const lineH = parseFloat(cs.lineHeight)
            || (smUp ? 19.5 * rootScaleRaw : 17.875);
          const spanH = span
            ? span.getBoundingClientRect().height : 0;
          let lines: number;
          if (spanH > 0) {
            lines = Math.max(1, Math.round(spanH / lineH));
          } else {
            const elCs = getComputedStyle(el);
            const padY = (parseFloat(elCs.paddingTop) || 0)
              + (parseFloat(elCs.paddingBottom) || 0);
            const borderY = (parseFloat(elCs.borderTopWidth) || 0)
              + (parseFloat(elCs.borderBottomWidth) || 0);
            const contentH = Math.max(el.offsetHeight,
              el.scrollHeight) - padY - borderY;
            lines = Math.max(1, Math.round(contentH / lineH));
          }
          return Math.min(cap, lines * baseLineH + basePad + 2);
        }
        // Info tersembunyi visual (1px nowrap): lebar notice
        // sebenarnya = lebar error yang terlihat, atau lebar
        // konten sheet bila error ikut tersembunyi.
        const sheet = el.parentElement;
        const sheetCs = sheet ? getComputedStyle(sheet) : null;
        const sheetContentW = sheet && sheetCs
          ? sheet.clientWidth
            - (parseFloat(sheetCs.paddingLeft) || 0)
            - (parseFloat(sheetCs.paddingRight) || 0)
          : 0;
        const noticeW = (sibling && sibling.offsetWidth > 4
          ? sibling.offsetWidth : sheetContentW) || vv.width - 48;
        const textW = Math.max(80,
          noticeW - actualPad - 2 - iconGap);
        const spanCs = getComputedStyle(span || el);
        const font = spanCs.font || `${spanCs.fontStyle} `
          + `${spanCs.fontWeight} ${spanCs.fontSize} `
          + spanCs.fontFamily;
        const measured = wrapLines(span?.textContent || '',
          font, spanCs.letterSpacing, textW);
        const lines = measured || Math.max(1, Math.ceil(
          Math.max(0, el.scrollWidth - iconGap) / textW));
        return Math.min(cap, lines * baseLineH + basePad + 2);
      };
      if (!infoEl || !errorEl) {
        tallNoticesOn = false;
      } else if (!zoomed) {
        // v18: latch ber-histeresis dua arah. Masuk >160px,
        // lepas <=152px (standar 144-150px): rotasi/split
        // diperlebar membuat notice menyusut, latch lama v17
        // tidak pernah lepas selama kedua notice tampil,
        // sehingga ambang short tetap 570px dan info tetap
        // tersembunyi walau form sudah cukup. Pita 153-160px
        // mempertahankan keadaan sebelumnya anti flip-flop.
        // Saat pinch-zoom lebar vv terdistorsi, pengukuran
        // tidak sah: latch dipertahankan apa adanya.
        const naturalSum = noticeNaturalH(infoEl, errorEl)
          + noticeNaturalH(errorEl, infoEl);
        if (naturalSum > 160) tallNoticesOn = true;
        else if (naturalSum <= 152) {
          tallNoticesOn = false;
        }
      }
      const shortEnter = (tallNoticesOn ? 570
        : kbPortrait ? 470 : 520) * rootScale;
      shortOn = !zoomed
        && (shortOn ? vv.height < shortEnter + 28
          : vv.height < shortEnter);
      overlay.dataset.short = shortOn ? '1' : '0';
      // v10 short-tight (vv <430px): label + info/error
      // dipadatkan di CSS agar baris kirim ulang (teks EN
      // panjang) ikut terlihat, bukan terdorong scroll form.
      shortTightOn = shortOn
        && (shortTightOn ? vv.height < 458 * rootScale
          : vv.height < 430 * rootScale);
      overlay.dataset.shortTight = shortTightOn ? '1' : '0';
      // v11 portrait pendek split (lebar <= tinggi, mode short):
      // CSS memadatkan khusus portrait sempit — judul tidak
      // membungkus dua baris di 280px, info disembunyikan
      // visual bila error tampil, petunjuk spam disembunyikan
      // di lebar sangat sempit agar kirim ulang tidak terdorong.
      overlay.dataset.portraitShort = shortOn && vv.width <= vv.height
        ? '1' : '0';
      // v10: keyboard landscape masih beranimasi sesudah timer
      // fokus 320ms; vv resize berikutnya menyusutkan form dan
      // input terfokus bisa tertutup aksi ter-pin. Setiap
      // sinkronisasi vv, pastikan input terfokus tetap di dalam
      // area form (scroll minimal, hanya bila di luar batas).
      const input = otpInputRef.current;
      if (input && document.activeElement === input) {
        const scroller = input.closest<HTMLElement>('form');
        if (scroller) {
          const ir = input.getBoundingClientRect();
          const sr = scroller.getBoundingClientRect();
          if (ir.bottom > sr.bottom - 8) {
            scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
          } else if (ir.top < sr.top + 8) {
            scroller.scrollBy({ top: ir.top - (sr.top + 8) });
          }
        }
      }
    };
    const syncViewport = () => {
      if (!syncRaf) syncRaf = requestAnimationFrame(applyViewport);
    };
    applyViewport();
    // v16: notice info/error muncul/hilang tanpa vv berubah
    // (salah OTP saat keyboard diam) — tanpa pemicu ini mode
    // short untuk notice tinggi baru menyala saat resize
    // berikutnya. Amati mount/unmount di overlay; perubahan
    // dataset mode adalah atribut, tidak memicu observer ini.
    // v17: teks notice yang berubah di tempat (characterData,
    // tanpa remount) juga harus memicu sinkronisasi dan melepas
    // latch lama agar teks yang memendek tidak menahan mode
    // ringkas; mutasi lain di overlay (spinner tombol dll)
    // tidak melepas latch.
    const noticeObserver = otpOverlayRef.current
      ? new MutationObserver((records) => {
        const noticeTouched = records.some((rec) => {
          const t = rec.target as Node;
          const inNotice = t instanceof Element
            ? t.closest('#otp-info, #otp-error')
            : t.parentElement?.closest('#otp-info, #otp-error');
          if (inNotice) return true;
          return [...rec.addedNodes, ...rec.removedNodes].some(
            (n) => n instanceof Element
              && (n.id === 'otp-info' || n.id === 'otp-error'
                || n.querySelector?.('#otp-info, #otp-error')));
        });
        if (noticeTouched) tallNoticesOn = false;
        syncViewport();
      }) : null;
    if (noticeObserver && otpOverlayRef.current) {
      noticeObserver.observe(otpOverlayRef.current,
        { childList: true, subtree: true, characterData: true });
    }
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    // v19: font selesai dimuat mengubah lebar teks/wrap notice
    // tanpa resize/mutasi teks; ukur ulang latch sesudahnya.
    const onFontsLoaded = () => {
      noticeMeasureCache = { key: '', lines: 1 };
      syncViewport();
    };
    document.fonts?.addEventListener?.('loadingdone',
      onFontsLoaded);
    window.addEventListener('orientationchange', syncViewport);
    // Autofokus hanya pointer halus: di iOS fokus dari setTimeout
    // sesudah fetch (gestur user sudah lewat) tidak membuka keyboard,
    // dan input terfokus-tanpa-keyboard membingungkan. Di sentuh,
    // tap user sendiri yang membuka keyboard secara andal.
    const focusTimer = coarse ? undefined : setTimeout(() => {
      otpInputRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => {
      if (focusTimer) clearTimeout(focusTimer);
      if (syncRaf) cancelAnimationFrame(syncRaf);
      window.clearTimeout(otpFocusScrollTimer.current);
      window.clearTimeout(otpRefocusTimer.current);
      document.removeEventListener('keydown', onKey);
      noticeObserver?.disconnect();
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      document.fonts?.removeEventListener?.('loadingdone',
        onFontsLoaded);
      window.removeEventListener('orientationchange', syncViewport);
      // v6: hanya lepas kunci fixed bila masih kunci kita (overlay
      // lain yang terbuka sesudahnya jangan ikut terlepas), dan
      // hanya pulihkan posisi scroll/fokus bila masih di halaman
      // yang sama — unmount karena pindah halaman (tombol back /
      // navigasi sukses) tidak boleh menggeser halaman baru ke
      // posisi scroll registrasi lama.
      const samePage = window.location.pathname === openPath;
      if (coarse && document.body.style.position === 'fixed'
          && document.body.style.top === `-${lockY}px`) {
        document.body.style.position = prevBody.position;
        document.body.style.top = prevBody.top;
        document.body.style.left = prevBody.left;
        document.body.style.right = prevBody.right;
        document.body.style.width = prevBody.width;
        if (samePage) window.scrollTo(0, lockY);
      }
      // Hanya pulihkan bila kunci kita masih berlaku; jangan menimpa
      // kunci overlay lain yang terbuka sesudahnya.
      if (document.body.style.overflow === 'hidden') {
        document.body.style.overflow = prevOverflow === 'hidden' ? '' : prevOverflow;
      }
      if (document.documentElement.style.overflow === 'hidden') {
        document.documentElement.style.overflow =
          prevHtmlOverflow === 'hidden' ? '' : prevHtmlOverflow;
      }
      if (samePage && prevFocus && document.contains(prevFocus)) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [otpModalOpen]);

  useEffect(() => { otpLoadingRef.current = otpLoading; }, [otpLoading]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const isTrialUsedForEmail = email.trim().length > 5 && hasUserUsedTrial(email);

  const scrollToForm = () => {
    if (formSectionRef.current) {
      formSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => {
        if (nameInputRef.current) {
          nameInputRef.current.focus();
        }
      }, 400);
    }
  };

  const handleSelectPlan = (planId: SubscriptionPlanId) => {
    if (planId === "free_trial" && isTrialUsedForEmail) {
      setError("Email ini sudah pernah menggunakan uji coba gratis 24 jam. Silakan pilih paket Bulanan, 6 Bulan, atau 1 Tahun.");
      return;
    }
    setSelectedPlanId(planId);
    setError("");

    setTimeout(() => {
      scrollToForm();
    }, 120);
  };

  useEffect(() => {
    const planParam = searchParams.get("plan") as SubscriptionPlanId;
    if (validPlanIds.includes(planParam)) {
      if (planParam === "free_trial" && isTrialUsedForEmail) {
        setSelectedPlanId("annual");
      } else {
        setSelectedPlanId(planParam);
      }
      setTimeout(() => {
        scrollToForm();
      }, 300);
    }
  }, [searchParams, isTrialUsedForEmail]);

  useEffect(() => {
    if (isTrialUsedForEmail && selectedPlanId === "free_trial") {
      setSelectedPlanId("annual");
    }
  }, [isTrialUsedForEmail, selectedPlanId]);

  const criteria = {
    length: password.length >= 8 && password.length <= 64,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  };

  const isPasswordValid = Object.values(criteria).every(Boolean);
  const missingFields = [
    !name.trim() ? "nama lengkap" : "",
    !email.trim() ? "email" : "",
    !isPasswordValid ? "kata sandi yang memenuhi semua kriteria keamanan" : "",
  ].filter(Boolean);
  const selectedPlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId) || SUBSCRIPTION_PLANS[0];

  const completeRegistration = async (claimToken?: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    let serverSubscription: any = null;
    // Kredensial server dibuat lebih dulu. Akun lama tanpa bukti OTP
    // (email belum aktif) tetap jalan alur lama agar tidak terputus;
    // akun yang sudah terdaftar server tidak boleh ditimpa.
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password, name: cleanName, city: city.trim(), claimToken, planId: selectedPlanId, website: honeypot }),
      });
      const data = await safeParseJson(res);
      if (data?.success && data.token) {
        await setUserAuthSession(cleanEmail, true, data.token, data.expiresAt);
        if (data.subscription) serverSubscription = data.subscription;
        if (data.trialError) {
          setError(data.trialError + " Silakan pilih paket berbayar.");
          setSelectedPlanId("annual");
          saveUserRegistration(cleanName, cleanEmail, "annual", city.trim(), null);
          return;
        }
      } else if (data?.code === "account_exists") {
        setError(data.error || "Email ini sudah terdaftar. Masuk dengan kata sandi kamu.");
        return;
      } else if (data?.code === "legacy_claim_required") {
        // Jangan buat sesi lokal palsu tanpa token server: checkout/
        // affiliate/WD akan menolak 401 padahal header tampil login.
        setError(data.error || "Akun lama ini perlu diklaim dulu lewat kode OTP email. Masuk lalu ikuti arahan klaimnya.");
        return;
      }
      // Server belum siap (tanpa kode di atas): lanjut alur lama.
    } catch { /* server tidak terjangkau: pendaftaran lokal tetap jalan */ }
    saveUserRegistration(cleanName, cleanEmail, selectedPlanId, city.trim(), serverSubscription);
    // Alur legacy (belum ada token server): trial tetap diklaim ke
    // server agar sekali per email, bukan dari localStorage.
    if (selectedPlanId === "free_trial" && !serverSubscription) {
      const claim = await claimTrialFromServer(cleanEmail, cleanName, city.trim());
      if (!claim.ok) {
        setError(claim.error || "Uji coba gratis sudah pernah dipakai untuk email ini.");
        setSelectedPlanId("annual");
        return;
      }
    }

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      localStorage.setItem("pu_affiliate_ref", cleanRef);
      let deviceId = localStorage.getItem("pu_device_id");
      if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("pu_device_id", deviceId); }
      fetch("/api/affiliate/attribute", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(localStorage.getItem("auraledger_auth_token") ? { Authorization: `Bearer ${localStorage.getItem("auraledger_auth_token")}` } : {}) },
        body: JSON.stringify({ code: cleanRef, email: cleanEmail, deviceId }),
      }).catch(() => {});
    }

    fetch("/api/notify/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cleanEmail,
        name: cleanName,
        planName: selectedPlan.name,
      }),
    }).catch(() => {});

    saveSelectedPlan(selectedPlanId);
    navigate(safeNext || `/checkout?plan=${selectedPlanId}`);
  };

  // v7: sesudah error tampil, form menyusut (error flex-none di
  // atas form) dan input bisa terdorong keluar area form yang
  // terlihat. Gulir input kembali ke dalam form dan fokuskan
  // lagi bila fokus masih di dalam modal, agar user langsung
  // bisa mengetik ulang tanpa mencari input.
  const showOtpError = (message: string) => {
    setOtpError(message);
    setOtpNoticeNonce((n) => n + 1);
  };
  const showOtpInfo = (message: string) => {
    setOtpInfo(message);
    setOtpNoticeNonce((n) => n + 1);
  };
  const refocusOtpInput = (selectAll = false) => {
    requestAnimationFrame(() => {
      const input = otpInputRef.current;
      const scroller = input?.closest<HTMLElement>('form');
      if (!input || !scroller) return;
      const ir = input.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      if (ir.bottom > sr.bottom - 8) {
        scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
      } else if (ir.top < sr.top + 8) {
        scroller.scrollBy({ top: ir.top - (sr.top + 8) });
      }
      if (otpOverlayRef.current?.contains(document.activeElement)) {
        input.focus({ preventScroll: true });
        // v8: kode salah terpilih semua agar ketikan berikutnya
        // langsung mengganti (maxLength 6 menolak ketikan baru
        // bila tidak dipilih); kode belum lengkap kursor di akhir.
        if (selectAll) input.select();
        else input.setSelectionRange(input.value.length, input.value.length);
      }
    });
  };

  const requestRegisterOtp = async () => {
    if (otpBusyRef.current) return;
    otpBusyRef.current = true;
    const wasOpen = otpModalOpen;
    setOtpLoading(true);
    setOtpError("");
    setOtpInfo("");
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          name: name.trim(),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        if (data.notConfigured) {
          completeRegistration();
          return;
        }
        showOtpError(data.error || "Gagal mengirim kode OTP ke email.");
        // v8: error kirim-ulang juga menyusutkan form di
        // landscape; gulir+fokus input seperti error verifikasi.
        if (wasOpen) refocusOtpInput();
        setOtpModalOpen(true);
      } else {
        showOtpInfo(data.message || `Kode OTP 6 digit telah dikirim ke ${email.trim().toLowerCase()}`);
        setResendCooldown(30);
        setOtpModalOpen(true);
      }
    } catch {
      showOtpError("Gagal terhubung ke server untuk mengirim OTP.");
      if (wasOpen) refocusOtpInput();
      setOtpModalOpen(true);
    } finally {
      otpBusyRef.current = false;
      setOtpLoading(false);
      // Kirim ulang dari dalam modal: tap tombol mencabut fokus input
      // dan keyboard iOS menutup, sheet meloncat turun. Fokuskan lagi
      // (masih dalam rantai tap yang sama secara praktis sesudah
      // request singkat; bila iOS menolak, user tap input sekali).
      if (wasOpen) {
        window.clearTimeout(otpRefocusTimer.current);
        otpRefocusTimer.current = window.setTimeout(
          () => otpInputRef.current?.focus({ preventScroll: true }), 60);
      }
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    // v7: Enter/klik ganda saat request berjalan (atau kirim
    // ulang sedang jalan) diabaikan — satu request OTP saja.
    if (otpBusyRef.current) return;
    if (otpCode.trim().length !== 6) {
      // Tombol verifikasi tidak lagi disabled (aria-disabled
      // saja) agar tap saat kode belum lengkap memberi petunjuk
      // ini, bukan diam tanpa respons.
      showOtpError("Masukkan 6 digit kode OTP.");
      refocusOtpInput();
      return;
    }
    otpBusyRef.current = true;
    setOtpLoading(true);
    setOtpError("");
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otpCode.trim(),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        showOtpError(data.error || "Kode OTP salah atau sudah kadaluarsa.");
        refocusOtpInput(true);
      } else {
        setOtpModalOpen(false);
        await completeRegistration(data.claimToken);
      }
    } catch {
      showOtpError("Gagal memverifikasi kode OTP.");
      refocusOtpInput(true);
    } finally {
      otpBusyRef.current = false;
      setOtpLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || otpLoading) return;
    setSubmitting(true);
    try { await handleRegisterInner(); } finally { setSubmitting(false); }
  };
  const handleRegisterInner = async () => {

    if (!name.trim()) {
      setError("Mohon masukkan nama lengkap kamu");
      return;
    }

    if (!isPasswordValid) {
      setError("Kata sandi belum memenuhi semua kriteria keamanan");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Masukkan alamat email yang valid, misalnya nama@email.com");
      return;
    }

    if (selectedPlanId === "free_trial" && hasUserUsedTrial(email)) {
      setError("Email ini sudah pernah menggunakan uji coba gratis 24 jam. Silakan pilih paket Bulanan, 6 Bulan, atau 1 Tahun.");
      setSelectedPlanId("annual");
      return;
    }

    if (!city.trim()) {
      setError("Mohon masukkan kota domisili kamu");
      return;
    }

    if (!selectedPlanId) {
      setError("Wajib memilih salah satu paket berlangganan untuk melanjutkan");
      return;
    }

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      if (!/^J\d{5}$/.test(cleanRef)) {
        setError("Kode referral adalah ID JargonPayment afiliator, format J diikuti 5 digit, contoh J00002. Kosongkan saja bila tidak punya kode, kolom ini tidak wajib.");
        return;
      }
      try {
        const vr = await fetch(`/api/affiliate/validate?code=${encodeURIComponent(cleanRef)}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
        const vd = await safeParseJson(vr);
        if (vd && vd.valid === false) {
          setError(`${vd.error || "Kode referral tidak valid."} Perbaiki kodenya atau kosongkan, kolom ini tidak wajib.`);
          return;
        }
      } catch { /* server tidak terjangkau: pendaftaran tetap jalan, atribusi dicoba lagi setelah daftar */ }
    }

    setError("");
    if (settings.emailConfigured && settings.emailOtpEnabled !== false) {
      await requestRegisterOtp();
      return;
    }

    await completeRegistration();
  };

  return (
    <LandingLayout>
      <div className="flex-1 pt-10 pb-24 sm:pt-14 sm:pb-24 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto w-full touch-pan-y">
        <div className="text-center mb-10">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            Pendaftaran Akun {settings.appName}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            Buat Akun &amp; Mulai Kendalikan Keuangan
          </h1>
          <p className="text-slate-600 text-sm sm:text-base mt-2.5 max-w-xl mx-auto">
            Lengkapi data diri kamu dan pilih paket langganan yang sesuai untuk memulai.
          </p>
        </div>

        {error && (
          <div ref={errorRef} role="alert" className="max-w-3xl mx-auto mb-6 bg-rose-50 scroll-mt-24 border border-rose-200 text-rose-700 p-4 rounded-2xl text-sm font-medium flex items-center gap-3">
            <X className="w-5 h-5 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form noValidate onSubmit={handleRegister} className="space-y-8">
          <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          {/* STEP 1: PILIH PAKET BERLANGGANAN */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 pb-4 border-b border-slate-100">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 1</span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Crown className="w-5 h-5 text-[#2563EB]" />
                  Pilih Paket Berlangganan
                </h2>
              </div>
              <div className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 self-start sm:self-auto font-medium">
                Wajib memilih salah satu opsi
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                const isTrial = plan.id === "free_trial";
                const isTrialDisabled = isTrial && isTrialUsedForEmail;

                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${plan.name}, ${plan.durationLabel}${isTrialDisabled ? ", uji coba sudah diklaim" : ""}`}
                    onClick={() => handleSelectPlan(plan.id)}
                    disabled={isTrialDisabled}
                    className={`relative p-5 rounded-2xl transition-all flex flex-col justify-between text-left border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                      isTrialDisabled
                        ? "bg-slate-50 border-slate-200 opacity-55 cursor-not-allowed"
                        : isSelected
                        ? "bg-blue-50/40 border-[#2563EB] ring-2 ring-blue-500/20 shadow-sm cursor-pointer"
                        : "bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50/70 cursor-pointer"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center border-2 transition-all ${
                            isTrialDisabled
                              ? "border-slate-300 bg-slate-100 text-slate-400"
                              : isSelected
                              ? "border-[#2563EB] bg-[#2563EB] text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          {isTrialDisabled && <X className="w-3 h-3" />}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                          {isTrial ? (
                            <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                          ) : (
                            <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                          )}
                          <span>{plan.durationShort}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-extrabold text-slate-900">{plan.name}</h3>
                        {plan.popular && (
                          <span className="text-[10px] font-bold uppercase text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                            {plan.badge}
                          </span>
                        )}
                      </div>

                      <div
                        className={`mt-2.5 p-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                          isTrialDisabled
                            ? "bg-slate-100 text-slate-400"
                            : isTrial
                            ? "bg-blue-50 text-[#1D4ED8]"
                            : "bg-slate-50 text-slate-600"
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span>{isTrialDisabled ? "Trial 1x Sudah Diklaim" : plan.durationLabel}</span>
                      </div>

                      <div className="mt-4 mb-2 tabular-nums">
                        {plan.originalPrice && (
                          <div className="text-xs text-slate-400 line-through font-medium">
                            Rp {plan.originalPrice.toLocaleString("id-ID")}
                          </div>
                        )}
                        <div className="text-2xl font-extrabold text-slate-900">
                          {plan.price === 0 ? (
                            <span className={isTrialDisabled ? "text-slate-400" : "text-emerald-600"}>
                              Gratis (Rp 0)
                            </span>
                          ) : (
                            <span>Rp {plan.price.toLocaleString("id-ID")}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {isTrialDisabled
                            ? "Hanya bisa 1x per email"
                            : isTrial
                            ? "Mulai uji coba instan"
                            : plan.tagline}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5">
                      {plan.features.slice(0, 3).map((feat, i) => (
                        <div key={i} className="text-[11px] text-slate-600 flex items-start gap-1.5">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isSelected ? "text-[#2563EB]" : "text-emerald-600"
                            }`}
                          />
                          <span className="leading-tight">{feat}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-slate-500 font-medium">Paket yang kamu Pilih:</div>
                  <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                    <span className="text-[#2563EB]">{selectedPlan.name}</span> &bull; {selectedPlan.durationLabel}{" "}
                    {selectedPlan.price > 0 ? `(Rp ${selectedPlan.price.toLocaleString("id-ID")})` : "(Rp 0 / Trial)"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={scrollToForm}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs transition-colors shadow-sm self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Isi Nama &amp; Email</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* STEP 2: DATA AKUN PENGGUNA */}
          <div
            ref={formSectionRef}
            id="account-info-section"
            className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 scroll-mt-36 sm:scroll-mt-24"
          >
            <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-5">
              <div className="border-b border-slate-100 pb-4 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 2</span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                    Informasi Akun kamu
                  </h2>
                </div>
                <span className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 font-medium">
                  Lengkapi Data Diri
                </span>
              </div>

              <div>
                <label htmlFor="register-name" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="register-name"
                  name="name"
                  autoComplete="name" autoCapitalize="words" enterKeyHint="next"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => { setName(e.target.value); setError(""); }}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="register-email" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Email Akun <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-email"
                  name="email"
                  autoComplete="email"
                  inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                  placeholder="nama.kamu@email.com"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Gunakan email aktif yang bisa menerima kode verifikasi (OTP).
                </div>
              </div>

              <div>
                <label htmlFor="register-city" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kota Domisili <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-city"
                  name="city"
                  autoComplete="address-level2" autoCapitalize="words" enterKeyHint="next"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => { setCity(e.target.value); setError(""); }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                  placeholder="Contoh: Jakarta"
                />
              </div>

              <div>
                <label htmlFor="register-referral" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kode Referral <span className="text-slate-400 font-medium">(tidak wajib)</span>
                </label>
                <input
                  id="register-referral"
                  name="referralCode"
                  type="text"
                  value={referralCode}
                  onChange={(e) => { setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")); setReferralMsg(""); }}
                  onBlur={async () => {
                    const code = referralCode.trim().toUpperCase();
                    if (!code) return;
                    if (!/^J\d{5}$/.test(code)) { setReferralMsg("Kode referral adalah ID JargonPayment afiliator, format J diikuti 5 digit, contoh J00002."); return; }
                    try {
                      const r = await fetch(`/api/affiliate/validate?code=${encodeURIComponent(code)}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
                      const d = await safeParseJson(r);
                      setReferralMsg(d?.valid ? "Kode referral valid, terima kasih sudah mendukung afiliator kamu." : (d?.error || "Kode referral tidak ditemukan."));
                    } catch { setReferralMsg(""); }
                  }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all uppercase"
                  placeholder="Contoh: J00002 (boleh dikosongkan)"
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="next"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Punya kode dari afiliator? Kode referral sama dengan ID JargonPayment afiliator itu, contoh J00002. Tidak punya? Kosongkan saja, pendaftaran tetap jalan.
                </div>
                {referralMsg && (
                  <div role={referralMsg.includes("valid,") ? "status" : "alert"} aria-live="polite" className={`text-xs mt-1.5 font-medium ${referralMsg.includes("valid,") ? "text-emerald-600" : "text-rose-600"}`}>{referralMsg}</div>
                )}
              </div>

              <div>
                <label htmlFor="register-password" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kata Sandi <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    name="password"
                    autoComplete="new-password" autoCapitalize="none" spellCheck={false} enterKeyHint="go"
                    type={showPassword ? "text" : "password"}
                    required
                    maxLength={64}
                    minLength={8}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                    onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                    onBlur={() => setCapsLock(false)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none transition-all"
                    placeholder="8-64 karakter, huruf besar/kecil, angka, spesial"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-600 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {capsLock && <p role="status" aria-live="polite" className="mt-1.5 text-xs font-semibold text-amber-700">Caps Lock menyala — huruf kata sandi jadi besar semua, kata sandi bisa tidak cocok.</p>}
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!isPasswordValid || !name.trim() || !email.trim() || otpLoading || submitting}
                  aria-describedby={missingFields.length ? "register-submit-hint" : undefined}
                  className={`w-full min-h-[48px] py-3.5 px-5 font-bold rounded-xl text-sm sm:text-base flex items-center justify-center gap-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                    !isPasswordValid || !name.trim() || !email.trim() || otpLoading || submitting
                      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20"
                  }`}
                >
                  {otpLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Mengirim Kode verifikasi (OTP) ke Email...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {selectedPlan.id === "free_trial"
                          ? "Daftar dan lanjut ke pembayaran (uji coba gratis Rp0)"
                          : `Daftar & Lanjut ke Pembayaran (${selectedPlan.name})`}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  )}
                </button>
                {missingFields.length > 0 && !otpLoading && !submitting && (
                  <p id="register-submit-hint" role="status" aria-live="polite" className="mt-2 text-xs leading-relaxed text-slate-500">
                    Tombol daftar aktif setelah kamu mengisi {missingFields.join(", ")}.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                  Kriteria Keamanan Password
                </h3>
                <div className="space-y-2 text-xs">
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.length ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.length ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>8-64 karakter</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.uppercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.uppercase ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Huruf kapital (A-Z)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.lowercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.lowercase ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Huruf kecil (a-z)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.number ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.number ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Mengandung angka (0-9)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.special ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.special ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Karakter spesial (!@#$%^&amp;*)</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#2563EB]" />
                  Jaminan Privasi &amp; Layanan
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Data keuangan kamu dienkripsi secara aman dan privasi kamu terlindungi. Kamu dapat mengupgrade, mengubah, atau memperpanjang paket kapan saja melalui menu Profil di web.
                </p>
                <div className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
                  Sudah punya akun sebelumnya?{" "}
                  <Link to={safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg">
                    Masuk di sini
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Email OTP Verification Modal */}
      {otpModalOpen && (
        <div
          ref={otpOverlayRef}
          onMouseDown={(e) => {
            // Tap backdrop menutup sheet (pola bottom-sheet mobile),
            // kecuali saat verifikasi/kirim ulang sedang berjalan.
            if (e.target === e.currentTarget && !otpLoading) setOtpModalOpen(false);
          }}
          className="otp-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-none touch-none bg-slate-900/50 backdrop-blur-sm"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="register-otp-title"
            className="otp-sheet bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[calc(100dvh-0.75rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain touch-pan-y sm:my-auto p-6 sm:p-8 shadow-2xl"
          >
            <div className="sticky -top-4 sm:-top-6 z-10 -mx-6 sm:-mx-8 -mt-6 sm:-mt-8 px-6 sm:px-8 pt-4 sm:pt-6 pb-2.5 mb-3 bg-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
                  <KeyRound className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </div>
                <div>
                  <h3 id="register-otp-title" className="text-base sm:text-lg leading-tight font-extrabold text-slate-900">Verifikasi Email OTP</h3>
                  <p className="text-[11px] sm:text-xs leading-tight mt-0.5 text-slate-500">Keamanan pendaftaran akun</p>
                </div>
              </div>
              <button
                type="button"
                data-modal-close
                onClick={() => { if (!otpLoading) setOtpModalOpen(false); }}
                aria-label="Tutup verifikasi OTP"
                aria-disabled={otpLoading || undefined}
                className={`min-w-[44px] min-h-[44px] -mr-2 shrink-0 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${otpLoading ? "opacity-40" : ""}`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {otpInfo && (
              <div key={`info-${otpNoticeNonce}`} id="otp-info" role="status" className="mb-3 p-2.5 sm:p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] sm:text-xs leading-relaxed flex items-start gap-2">
                <Mail className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span className="min-w-0 break-words">{otpInfo}</span>
              </div>
            )}

            {otpError && (
              <div key={`error-${otpNoticeNonce}`} id="otp-error" role="alert" className="mb-3 p-2.5 sm:p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] sm:text-xs leading-relaxed flex items-start gap-2">
                <X className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span className="min-w-0 break-words">{otpError}</span>
              </div>
            )}

            <form noValidate id="otp-verify-form" onSubmit={handleVerifyOtp} className="space-y-3 pb-1">
              <div>
                <label htmlFor="otp-code" className="block text-[11px] sm:text-xs font-bold uppercase tracking-wide text-slate-600 mb-1.5">
                  Masukkan 6 digit kode OTP
                </label>
                <input
                  ref={otpInputRef}
                  id="otp-code"
                  name="otp"
                  aria-invalid={otpError ? true : undefined}
                  aria-describedby={[otpInfo && "otp-info", otpError && "otp-error"].filter(Boolean).join(" ") || undefined}
                  onFocus={() => {
                    // Keyboard mobile membuka sesudah fokus. v5: scroll
                    // hanya di dalam sheet (scrollIntoView bisa ikut
                    // menggeser halaman/overlay di iOS dan melawan
                    // sinkronisasi visualViewport -> sheet meloncat),
                    // hanya sejauh perlu agar input tidak tertutup
                    // header/aksi sticky, tanpa smooth yang bertabrakan
                    // animasi keyboard. Timer dibatalkan saat blur/tutup.
                    window.clearTimeout(otpFocusScrollTimer.current);
                    otpFocusScrollTimer.current = window.setTimeout(() => {
                      const input = otpInputRef.current;
                      // v6: area scroll adalah form (header/info/aksi
                      // ter-pin di luar form), jadi ukur terhadap form.
                      const scroller = input?.closest<HTMLElement>('form');
                      if (!input || !scroller) return;
                      const ir = input.getBoundingClientRect();
                      const sr = scroller.getBoundingClientRect();
                      if (ir.bottom > sr.bottom - 8) {
                        scroller.scrollBy({ top: ir.bottom - (sr.bottom - 8) });
                      } else if (ir.top < sr.top + 8) {
                        scroller.scrollBy({ top: ir.top - (sr.top + 8) });
                      }
                    }, 320);
                  }}
                  onBlur={() => window.clearTimeout(otpFocusScrollTimer.current)}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  enterKeyHint="done"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => { setOtpCode(e.target.value.replace(/\D/g, "")); setOtpError(""); }}
                  placeholder="••••••"
                  className="w-full min-h-[52px] scroll-mb-28 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-3 py-2.5 text-slate-900 font-mono text-lg sm:text-2xl text-center tracking-[0.3em] [text-indent:0.3em] outline-none tabular-nums"
                />
              </div>

              <div className="otp-resend-row flex items-center justify-between gap-x-2 text-[11px] sm:text-xs text-slate-500">
                  <span className="min-w-0 py-1">Tidak menerima email? Cek folder Spam.</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || otpLoading}
                    onClick={requestRegisterOtp}
                    className="min-h-[44px] px-3 -mr-3 shrink-0 inline-flex items-center whitespace-nowrap text-[13px] text-[#2563EB] hover:text-[#1D4ED8] font-bold disabled:text-slate-400 touch-manipulation rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {resendCooldown > 0 ? `Kirim Ulang (${resendCooldown}s)` : "Kirim Ulang OTP"}
                </button>
              </div>
              {/* Aksi sticky: tombol verifikasi selalu terlihat di
                  layar pendek/keyboard terbuka tanpa menutupi input.
                  Kirim ulang di atasnya agar tidak tertutup aksi sticky
                  saat sheet di-scroll. Sheet .otp-sheet padding-bottom 0
                  (lihat index.css) agar tidak ada celah dobel di bawah
                  aksi; offset -bottom-* lama mati kalah .sheet-actions. */}
            </form>
            {/* v6: aksi di luar form (terhubung via atribut form)
                dan sheet flex-column: tombol verifikasi benar-benar
                ter-pin di bawah sheet. Sticky bottom saja tidak
                mem-pin saat konten lebih tinggi dari sheet
                (landscape+keyboard: tombol di bawah fold). */}
            <div className="sheet-actions -mx-6 sm:-mx-8 px-6 sm:px-8">
                {/* v7: aria-disabled, bukan disabled — tap saat kode
                    belum 6 digit menampilkan petunjuk error dan
                    fokus kembali ke input (disabled diam saja dan
                    mencabut fokus keyboard saat loading mulai).
                    Submit ganda dijaga otpBusyRef di handler. */}
                <button
                  type="submit"
                  form="otp-verify-form"
                  aria-disabled={otpLoading || otpCode.length !== 6 || undefined}
                  className={`w-full min-h-[48px] py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white font-bold rounded-2xl text-[13px] sm:text-sm flex items-center justify-center gap-2 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${otpLoading || otpCode.length !== 6 ? "opacity-50" : ""}`}
                >
                  {otpLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Verifikasi &amp; Lanjutkan</span>
                </button>
            </div>
          </div>
        </div>
      )}
    </LandingLayout>
  );
}
