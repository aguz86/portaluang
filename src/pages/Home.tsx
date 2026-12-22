import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
const useMeasureEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { safeParseJson } from "../utils/safeFetch";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { BannerSlider } from "../components/BannerSlider";
import { RunningText } from "../components/RunningText";
import { RatingDistribution, RatingDistributionData } from "../components/RatingDistribution";
import { useSiteSettings, clampHeroTypingSpeed } from "../hooks/useSiteSettings";
import {
  ArrowRight,
  Zap,
  TrendingUp,
  Bot,
  Calendar,
  Smartphone,
  ShieldCheck,
  Target,
  Calculator,
  CheckCircle2,
  PieChart,
  ChevronRight,
  ChevronLeft,
  Star,
  Check,
  Camera,
} from "lucide-react";

type HeroWord = { text: string; tone: "plain" | "green" | "red" | "blue"; line: 1 | 2 };

export const HERO_TITLE_1 = "Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan,";
export const HERO_TITLE_2_PREFIX = "kuasai laporan keuanganmu dengan ";

function TypedHeroTitle({ title1, title2Prefix, appName, speedMs }: { title1: string; title2Prefix: string; appName: string; speedMs: number }) {
  // Mengetik teks per teks: frasa highlight tampil sebagai satu teks utuh,
  // kata lain satu per satu, kursor kedip mengikuti teks terakhir.
  // Frasa highlight ID + EN (judul custom EN dari admin tetap satu
  // kotak), tanda baca ekor ikut di dalam kotak — bukan token polos
  // terpisah yang menggantung di luar highlight.
  const tokenize = (text: string) =>
    text
      .trim()
      .match(
        /(?:spreadsheet rumit|complicated spreadsheets|aplikasi berat penuh iklan|heavy apps full of ads)[.,!?]*|\S+/gi,
      ) || [];
  const words: HeroWord[] = [
    ...tokenize(title1).map((text): HeroWord => ({
      text,
      tone: /^(?:spreadsheet rumit|complicated spreadsheets)[.,!?]*$/i.test(text)
        ? "green"
        : /^(?:aplikasi berat penuh iklan|heavy apps full of ads)[.,!?]*$/i.test(text)
          ? "red"
          : "plain",
      line: 1,
    })),
    ...tokenize(title2Prefix).map((text): HeroWord => ({ text, tone: "plain", line: 2 })),
    // Nama aplikasi satu teks utuh: satu kotak highlight, bukan per
    // kata. Titik ekor dari admin tidak digandakan ("Portal Uang..").
    ...(appName.trim()
      ? [{ text: `${appName.trim().replace(/[.\s]+$/, "")}.`, tone: "blue" as const, line: 2 as const }]
      : []),
  ];
  const [visibleCount, setVisibleCount] = useState(0);
  const speed = clampHeroTypingSpeed(speedMs);

  // Efek ketik kata demi kata mulai segera dan selalu jalan (kecepatan
  // diatur admin di Pengaturan Situs, berlaku live lewat polling).
  useEffect(() => {
    // Hormati prefers-reduced-motion: headline tampil utuh, tidak
    // mengetik berputar tanpa henti.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisibleCount(words.length);
      return;
    }
    let count = 0;
    let timer: number;
    const tick = () => {
      count += 1;
      setVisibleCount(count);
      if (count < words.length) {
        timer = window.setTimeout(tick, speed);
      } else {
        timer = window.setTimeout(() => {
          count = 0;
          setVisibleCount(0);
          timer = window.setTimeout(tick, Math.max(240, speed));
        }, 2600);
      }
    };
    timer = window.setTimeout(tick, 120);
    return () => window.clearTimeout(timer);
    // Restart only when the headline text or admin speed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title1, title2Prefix, appName, speed]);

  // Teks utuh untuk screen reader: appName dibersihkan sama seperti
  // kotak biru (titik ekor admin tidak digandakan, appName kosong
  // tidak menyisakan titik yatim).
  const cleanAppName = appName.trim().replace(/[\s.]+$/, "");
  // Lapis 25: rakit dari bagian non-kosong agar screen reader tidak
  // membaca jeda dobel / potongan yatim bila judul custom admin
  // sebagian kosong.
  const fullText = [
    title1.trim(),
    [title2Prefix.trim(), cleanAppName ? `${cleanAppName}.` : ""]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(" ");
  // Unit render: kata polos sebelum kotak biru ("dengan") + kotak biru
  // satu unit nowrap. nbsp saja tidak cukup: bukti v6 320px "dengan"
  // menutup baris dan "Portal Uang." yatim sebaris sendiri karena
  // break tetap bisa terjadi sebelum inline-block biru.
  const units: number[][] = [];
  words.forEach((word, index) => {
    const prev = units[units.length - 1];
    if (
      word.tone === "blue" &&
      prev &&
      prev.length === 1 &&
      words[prev[0]].tone === "plain" &&
      words[prev[0]].line === word.line
    ) {
      prev.push(index);
    } else {
      units.push([index]);
    }
  });
  return (
    <span>
      {/* Lapis 24: aria-label di span polos (tanpa role) diabaikan
          sebagian screen reader, sedangkan visual mengetik di bawah
          aria-hidden — h1 bisa terbaca kosong. Teks utuh sr-only
          dibaca sekali, visual tetap aria-hidden. */}
      <span className="sr-only">{fullText}</span>
      <span aria-hidden="true">
        {units.map((unit) => {
          const firstIndex = unit[0];
          const firstWord = words[firstIndex];
          const grouped = unit.length > 1;
          return (
            <React.Fragment key={`unit-${firstIndex}`}>
              {firstIndex > 0 && firstWord.line !== words[firstIndex - 1].line ? (
                <br />
              ) : firstIndex > 0 ? (
                firstWord.tone === "red" ? "\u00A0" : " "
              ) : null}
              <span className={grouped ? "inline-block max-w-full whitespace-nowrap align-baseline" : undefined}>
        {unit.map((index) => {
          const word = words[index];
          const visible = index < visibleCount;
          // Kursor hanya sesudah kata pertama terketik; saat reset
          // (visibleCount 0) kursor tidak menempel di kata ghost.
          const isCurrent = visibleCount > 0 && index === visibleCount - 1;
          // Ghost (belum terketik) tetap utuh terbaca: teks gelap di atas
          // tint terang untuk highlight, abu sedang untuk kata polos —
          // bukan putih pudar di atas tint (tidak terbaca) dan bukan
          // visibility:hidden (headline terlihat hilang sebagian).
          const highlight = visible
            ? word.tone === "green"
              ? { backgroundColor: "#065F46", color: "#FFFFFF" }
              : word.tone === "red"
                ? { backgroundColor: "#D50000", color: "#FFFFFF" }
                : word.tone === "blue"
                  ? { backgroundColor: "#1D4ED8", color: "#FFFFFF" }
                  : undefined
            : word.tone === "green"
              ? { backgroundColor: "#D1FAE5", color: "#065F46" }
              : word.tone === "red"
                ? { backgroundColor: "#FEE2E2", color: "#991B1B" }
                : word.tone === "blue"
                  ? { backgroundColor: "#DBEAFE", color: "#1E40AF" }
                  : { color: "#64748B" };
          const isHighlight = word.tone !== "plain";
          return (
            <React.Fragment key={`${word.line}-${index}-${word.text}`}>
              {index !== firstIndex ? "\u00A0" : null}
              <span
                className={
                  isHighlight
                    ? // Lapis 5 (ukur replika v4): span inline biasa
                      // membuat tinggi kotak highlight ≈ line-height
                      // h1 (24px kotak vs 24,65px leading di 360px) —
                      // celah antar-kotak cuma ±1px, itulah "berantakan,
                      // tau line spacing ga sih" yang Sam lihat.
                      // inline-block + leading 1.1 + padding vertikal
                      // 0.05em: tinggi kotak ≈1,20em, leading h1 1.7
                      // (600px+ 1.6) menyisakan celah bersih antar-kotak
                      // terukur min 7px di 360-390px (lapis 20/22).
                      // Atomik seperti nowrap (frasa pindah baris utuh),
                      // tapi max-w-full + overflow-wrap anywhere: frasa
                      // yang lebih lebar dari baris (280px, judul/appName
                      // custom panjang) wrap di dalam kotaknya sendiri,
                      // tidak overflow keluar layar (v4: 280px ID
                      // scrollWidth 288, kotak merah keluar 8px).
                      "inline-block max-w-full align-baseline rounded-[0.18em] px-[0.13em] py-[0.05em] leading-[1.1] [overflow-wrap:anywhere]"
                    : undefined
                }
                style={{
                  ...highlight,
                  transition: "background-color 180ms ease, color 180ms ease",
                  // Ghost tanpa opacity: teks belum terketik tetap terbaca
                  // penuh (kontras warna ghost sendiri yang membedakan),
                  // bukan pudar seperti keluhan screenshot Sam.
                  opacity: 1,
                }}
              >
                {word.text}
              </span>
              {isCurrent && (
                // Kursor di luar span kata sebagai inline-block: versi
                // absolute di dalam span highlight yang wrap menempel di
                // akhir fragmen baris pertama (terlihat di tengah frasa).
                <span
                  className="hero-type-cursor"
                  aria-hidden="true"
                  style={{
                    position: "static",
                    display: "inline-block",
                    marginLeft: "0.07em",
                    // Margin kanan negatif = lebar kursor: tidak
                    // menggeser kata berikut dan tidak wrap ke baris
                    // sendiri saat baris persis penuh (360px).
                    marginRight: "-0.16em",
                    verticalAlign: "-0.08em",
                  }}
                />
              )}
            </React.Fragment>
          );
        })}
              </span>
            </React.Fragment>
          );
        })}
      </span>
    </span>
  );
}

export default function Home() {
  const { settings } = useGlobalSettings();
  const [userCount, setUserCount] = useState<number | null>(() => {
    const cached = Number(sessionStorage.getItem('pu_user_count'));
    return Number.isFinite(cached) && cached > 0 ? cached : null;
  });
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewAverage, setReviewAverage] = useState<number>(0);
  const [reviewCount, setReviewCount] = useState<number>(0);
  const [reviewDistribution, setReviewDistribution] = useState<RatingDistributionData>({});

  useEffect(() => {
    const load = () => {
      fetch("/api/stats/user-count", { cache: "no-store" }).then((res) => safeParseJson(res)).then((data) => {
        const count = Number(data?.count);
        if (data?.success && Number.isFinite(count) && count >= 0) {
          setUserCount(count);
          sessionStorage.setItem('pu_user_count', String(count));
        }
      }).catch(() => {});
      fetch("/api/reviews", { cache: "no-store" }).then((res) => safeParseJson(res)).then((data) => {
        if (data?.success) { setReviews(data.reviews || []); setReviewAverage(Number(data.average || 0)); setReviewCount(Number(data.count || 0)); setReviewDistribution(data.distribution || {}); }
      }).catch(() => {});
    };
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, []);

  // Lapis 29: area geser tabel perbandingan wajib bisa difokus
  // keyboard saat benar-benar overflow (HP/zoom), supaya kolom
  // kanan terjangkau tombol panah tanpa mouse/sentuh. Di layar
  // lebar tabel muat utuh, jadi tidak menambah tab stop sia-sia.
  // Lapis 30: tebakan awal dari lebar jendela agar petunjuk geser
  // yang mengikuti state overflow tidak berkedip lalu hilang dan
  // menggeser layout di desktop pada paint pertama.
  // Lapis 32: tebakan dibuat persis, bukan ambang kasar 680px
  // yang menampilkan petunjuk sesaat di jendela 665-679px padahal
  // tabel muat (layout bergeser saat efek mengoreksi). Tabel
  // min 600px, padding kontainer 32px di bawah 640px dan 48px
  // mulai sm, lebar klien dokumen sudah bebas scrollbar klasik
  // maupun overlay dan sudah dalam px CSS sesudah zoom. Efek di
  // bawah tetap mengoreksi dengan pengukuran nyata (mis. appName
  // sangat panjang tanpa spasi melebarkan tabel melewati 600px);
  // tanpa window (prerender) tetap true fail-safe aksesibilitas.
  const comparisonScrollRef = useRef<HTMLDivElement | null>(null);
  const [comparisonScrollable, setComparisonScrollable] = useState(() => {
    if (typeof window === "undefined") return true;
    const clientWidth = document.documentElement.clientWidth;
    // Lapis 37: < 601, bukan < 599. Area geser punya border
    // 1px di kedua sisi, jadi clientWidth elemen = lebar luar
    // - 2 dan cek nyata scrollWidth(600) > clientWidth + 1
    // setara lebar luar < 601.
    // Lapis 38: breakpoint dan padding tidak boleh ditebak
    // dari clientWidth + px tetap. Media query sm/lg browser
    // menilai lebar viewport TERMASUK scrollbar klasik,
    // sedangkan clientWidth dokumen sudah dikurangi scrollbar
    // itu: jendela 650px dengan scrollbar 15px punya
    // clientWidth 635px tetapi padding sm 48px sudah berlaku,
    // tebakan lama (635 - 32 = 603) bilang tidak scrollable
    // padahal lebar luar nyata 587px, jadi petunjuk/tab stop
    // muncul terlambat sesudah paint pertama dan tabel
    // melompat. Padding kontainer juga rem (px-4/sm:px-6/
    // lg:px-8 = total 2/3/4rem) dan cap max-w-5xl 64rem,
    // jadi ukuran teks root pengguna (teks besar aksesibilitas)
    // mengubah lebar luar nyata; tebakan px tetap meleset di
    // sekitar ambang. Sekarang breakpoint dibaca matchMedia
    // (persis seperti CSS, termasuk lebar fraksional zoom)
    // dan padding/cap dihitung dari rem terukur.
    const rem =
      parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const paddingRem = window.matchMedia("(min-width: 1024px)").matches
      ? 4
      : window.matchMedia("(min-width: 640px)").matches
        ? 3
        : 2;
    const outerWidth = Math.min(clientWidth, 64 * rem) - paddingRem * rem;
    return outerWidth < 601;
  });
  // Lapis 32: posisi tepi geseran untuk petunjuk dan penanda
  // visual kolom tersembunyi. Petunjuk lama tetap menyuruh
  // "geser ke samping" walau pengguna sudah di ujung tabel dan
  // semua kolom sudah terlihat, dan tidak ada penanda visual
  // selain teks kecil di atas tabel. State hanya berubah saat
  // tepi benar-benar berganti agar scroll tidak me-render ulang
  // halaman tiap frame.
  const [comparisonEdges, setComparisonEdges] = useState({
    atStart: true,
    atEnd: false,
  });
  // Lapis 41: cermin ref keadaan tepi agar keputusan
  // "tepi berubah atau tidak" bisa diambil sinkron di
  // handler scroll (lihat onScroll di bawah), tanpa
  // menunggu updater setState jalan. Hanya
  // applyComparisonEdges yang mengubah keduanya, selalu
  // berpasangan, jadi ref tidak pernah basi terhadap state.
  const comparisonEdgesRef = useRef(comparisonEdges);
  // Lapis 33: histeresis tepi 16px. Tanpa ini, overscroll
  // bounce sentuh di ujung (scrollLeft memantul melewati lalu
  // kembali di bawah ambang 1px) membuat petunjuk dan chevron
  // berkedip, dan sejak petunjuk jadi aria-live (di bawah)
  // screen reader bisa mengumumkan ujung/tengah berulang.
  // Masuk tepi tetap di 1px, keluar tepi baru sesudah bergeser
  // >16px dari tepi itu; geser balik kecil dari ujung memang
  // membuat petunjuk "ujung" bertahan sesaat, pertukaran sadar
  // demi kestabilan.
  // Lapis 34: pita histeresis diskalakan ke overflow total.
  // Pita tetap 16px lengket di overflow kecil (jendela yang
  // tabelnya hanya kelebihan 2-32px): sesudah resize dari
  // muat utuh (atEnd lama dipaksa true) ke overflow 10px di
  // posisi awal, kedua tepi menyala bersamaan, petunjuk
  // bilang "sudah di ujung, geser ke kiri" dan chevron kanan
  // hilang padahal 10px kolom kanan masih tersembunyi; di
  // ujung overflow <=16px atStart ikut lengket sehingga
  // chevron kiri hilang. Sekarang pita keluar =
  // min(16, maxLeft/2 - 0,5) dan ambang masuk =
  // min(1, maxLeft/4), jadi di overflow berapa pun posisi
  // awal tidak pernah terbaca ujung (dan sebaliknya) dan
  // tengah tidak pernah kedua tepi sekaligus, sementara
  // overflow normal (>=33px, termasuk HP 360px) persis
  // lapis 33. atEnd tidak lagi dipaksa saat tabel muat
  // utuh agar state basi tidak terbawa saat menyempit lagi.
  // Lapis 35: pita keluar tidak boleh lebih kecil dari
  // ambang masuk. Di overflow subpiksel 1-2px (zoom/HiDPI,
  // tabel hanya kelebihan sehelai rambut) rumus lapis 34
  // memberi exitBand < enterBand (mis. overflow 1,2px:
  // keluar 0,1px, masuk 0,3px), sehingga posisi diam yang
  // sama berganti state tiap sinkronisasi ulang
  // (ResizeObserver/scroll): awal -> tengah -> awal ...,
  // petunjuk dan chevron berkedip tanpa pengguna bergerak.
  // Sekarang exitBand minimal sama dengan enterBand; di
  // overflow <2px kedua pita sama (tanpa histeresis, tapi
  // stabil dan idempoten), overflow >=2px persis lapis 34.
  // Lapis 41: hitung tepi berikutnya murni dari ref cermin;
  // null berarti tidak berubah. Caller yang memutuskan cara
  // commit-nya: plain di layout effect (lapis 39), di dalam
  // flushSync update RO/resize (lapis 40), atau flushSync
  // selektif di onScroll (lapis 41). Tepi tidak berubah =
  // tidak ada setState sama sekali, jadi mayoritas event
  // scroll tidak me-render ulang halaman (sebelumnya updater
  // yang mengembalikan prev tetap membuat React me-render
  // sekali sebelum bailout).
  const nextComparisonEdges = (el: HTMLDivElement) => {
    const prev = comparisonEdgesRef.current;
    const maxLeft = el.scrollWidth - el.clientWidth;
    const enterBand = Math.max(0, Math.min(1, maxLeft / 4));
    const exitBand = Math.max(
      enterBand,
      Math.min(16, maxLeft / 2 - 0.5),
    );
    const next = {
      atStart: prev.atStart
        ? el.scrollLeft <= exitBand
        : el.scrollLeft <= enterBand,
      atEnd:
        maxLeft > 1 &&
        (prev.atEnd
          ? el.scrollLeft >= maxLeft - exitBand
          : el.scrollLeft >= maxLeft - enterBand),
    };
    return prev.atStart === next.atStart && prev.atEnd === next.atEnd
      ? null
      : next;
  };
  const applyComparisonEdges = (next: {
    atStart: boolean;
    atEnd: boolean;
  }) => {
    comparisonEdgesRef.current = next;
    setComparisonEdges(next);
  };
  // Lapis 34: pengumuman screen reader di-debounce sampai
  // posisi menetap. Petunjuk visual lapis 33 langsung jadi
  // aria-live, jadi geser cepat/fling/End dari awal ke ujung
  // melewati tengah dan SR mengumumkan "tengah" lalu
  // "ujung" beruntun; resize yang mengubah keadaan tepi
  // sebelum pengguna menyentuh tabel juga mengumumkan
  // sendiri. Sekarang teks visual tetap berganti seketika
  // (dan tetap jadi aria-describedby saat tabel difokus),
  // sedangkan region live sr-only terpisah hanya diisi
  // 450ms sesudah keadaan tepi terakhir menetap dan hanya
  // bila pengguna sudah benar-benar menggeser tabel
  // (gestur pengguna menandai interaksinya, lapis 42;
  // pengumuman hanya untuk tepi hasil geser itu, lapis 43).
  const comparisonHintForEdges = (edges: {
    atStart: boolean;
    atEnd: boolean;
  }) =>
    edges.atEnd
      ? "Kamu sudah sampai di ujung tabel, geser kembali ke kiri atau tekan Home untuk ke kolom awal"
      : edges.atStart
        ? "Geser tabel ke samping, atau fokuskan tabel lalu gunakan tombol panah, untuk melihat perbandingan lengkap"
        : "Kamu di tengah tabel, geser ke kiri atau kanan, atau gunakan tombol panah, untuk kolom lainnya";
  const comparisonHintText = comparisonHintForEdges(comparisonEdges);
  const [comparisonAnnouncedHint, setComparisonAnnouncedHint] =
    useState("");
  const comparisonAnnouncedHintRef = useRef("");
  // Lapis 43: penanda interaksi permanen lapis 42 masih
  // bocor — sesudah pengguna sekali menggeser, resize/clamp
  // menit kemudian yang mengubah tepi ikut mengumumkan
  // sendiri. Sekarang yang disimpan hanya tepi terakhir
  // yang benar-benar dilewati scroll pengguna; efek di
  // bawah hanya mengumumkan bila tepi sekarang persis
  // tepi itu. Resize yang mengubah tepi sesudahnya tidak
  // cocok dan tidak mengumumkan apa pun.
  const comparisonPendingAnnounceRef = useRef<{
    atStart: boolean;
    atEnd: boolean;
    seq: number;
    at: number;
    // Lapis 49: asal fokus + awal rantai jadwal disimpan di
    // pending agar jadwal ulang (momentum smooth-scroll,
    // lepas pointer, tunda menahan) tidak menghapusnya.
    hadTableFocus: boolean;
    since: number;
  } | null>(null);
  // Lapis 45: jari/tombol yang masih menahan tabel (seret
  // scrollbar pelan, sentuh berhenti di tengah) berarti
  // gerakan belum menetap walau event scroll sudah diam
  // >450ms; pengumuman ditunda sampai lepas.
  // Lapis 47: penanda boolean lapis 45 runtuh di multi-
  // sentuh — dua jari menahan, satu lepas terbaca lepas
  // semua dan pengumuman menyela jari kedua. Sekarang
  // himpunan pointerId; menahan = himpunan tidak kosong.
  // Lapis 49: peta pointerId -> pointerType. Lepas mouse
  // di luar jendela browser tidak selalu mengirim
  // pointerup/blur, jadi penanda basi membuat pengumuman
  // ditunda selamanya (timer 450ms berputar tanpa akhir).
  // Gerakan mouse/pena tanpa tombol membuktikan pointer
  // tipe itu sudah lepas; hanya entri tipe itu dibersihkan
  // agar jari sentuh lain yang masih menahan tidak ikut.
  const comparisonPointerHeldRef = useRef<Map<number, string>>(
    new Map(),
  );
  // Lapis 44: pending lapis 43 tidak pernah dibersihkan saat
  // tepi berubah menjauh, jadi resize/clamp yang mengubah
  // tepi lalu mengembalikannya ke tepi pending lama
  // menghidupkan lagi pengumuman basi tanpa geser pengguna
  // baru. Debounce-nya juga hanya jalan saat tepi/hint
  // berubah: geser terus >450ms di tengah yang sama tetap
  // mengumumkan di tengah gerakan, bukan sesudah menetap.
  // Sekarang timer dimiliki handler scroll pengguna sendiri:
  // tiap event scroll pengguna menjadwal ulang 450ms (tanpa
  // render), perubahan tepi bukan dari pengguna yang tidak
  // cocok membatalkan pending + timer permanen, dan nomor
  // urut memastikan timer lama tidak mengumumkan sesudah
  // geseran yang lebih baru. Teks yang sama dengan
  // pengumuman sebelumnya dikosongkan sebentar lalu diisi
  // lagi agar region live benar-benar mengumumkan ulang
  // saat pengguna pergi lalu kembali ke tepi yang sama;
  // halaman tersembunyi membatalkan pengumuman basi.
  // Lapis 45: tiga celah sisa lapis 44. (1) Timer di tab
  // latar di-throttle browser (bisa semenit), jadi pending
  // tanpa kedaluwarsa mengumumkan posisi basi lama sesudah
  // pengguna kembali; sekarang pending >1600ms dan timer
  // umum-ulang 60ms yang molor >1200ms dibuang. (2) Tabel
  // yang sudah digeser keluar layar (pengguna lanjut scroll
  // halaman/anchor dalam jendela debounce) tidak lagi
  // mengumumkan tepi yang tidak sedang dilihat. (3) Pointer
  // masih menahan = belum menetap, pengumuman dijadwal ulang
  // sampai lepas (listener window di bawah). Pembatalan juga
  // menaikkan nomor urut agar callback yang sudah antre
  // tidak bisa menghidupkan pengumuman yang dibatalkan.
  const comparisonAnnounceTimerRef = useRef<number | null>(null);
  const comparisonAnnounceSeqRef = useRef(0);
  const cancelComparisonAnnounce = () => {
    comparisonAnnounceSeqRef.current++;
    comparisonPendingAnnounceRef.current = null;
    if (comparisonAnnounceTimerRef.current !== null) {
      window.clearTimeout(comparisonAnnounceTimerRef.current);
      comparisonAnnounceTimerRef.current = null;
    }
  };
  const scheduleComparisonAnnounce = (edges: {
    atStart: boolean;
    atEnd: boolean;
  }) => {
    const seq = ++comparisonAnnounceSeqRef.current;
    const scheduledAt = performance.now();
    // Lapis 47: bila geser berasal dari keyboard (tabel
    // terfokus) lalu fokus pindah sebelum debounce selesai,
    // pengumuman tidak boleh menyela konteks baru. Geser
    // sentuh/roda tanpa fokus tabel tetap mengumumkan.
    // Lapis 49: asal fokus rantai yang sama dipertahankan.
    // Animasi smooth-scroll keyboard terus mengirim event
    // scroll sesudah pengguna Tab pindah; jadwal ulang dari
    // event itu membaca fokus sekarang (sudah bukan tabel)
    // dan menghapus penjaga lapis 47, jadi pengumuman tetap
    // menyela konteks baru. Selama pending rantai ini masih
    // ada, hadTableFocus hanya bisa menyala, tidak padam;
    // rantai baru sesudah umum/batal mulai dari fokus nyata.
    const prevPending = comparisonPendingAnnounceRef.current;
    const hadTableFocus =
      document.activeElement === comparisonScrollRef.current ||
      prevPending?.hadTableFocus === true;
    comparisonPendingAnnounceRef.current = {
      ...edges,
      seq,
      at: scheduledAt,
      hadTableFocus,
      since: prevPending?.since ?? scheduledAt,
    };
    if (comparisonAnnounceTimerRef.current !== null)
      window.clearTimeout(comparisonAnnounceTimerRef.current);
    const stillCurrent = () => {
      const el = comparisonScrollRef.current;
      if (el === null) return false;
      // Lapis 45: tabel sepenuhnya di luar layar = pengguna
      // sudah pergi; jangan umumkan tepi yang tidak dilihat.
      const rect = el.getBoundingClientRect();
      return (
        comparisonAnnounceSeqRef.current === seq &&
        el.scrollWidth > el.clientWidth + 1 &&
        document.visibilityState === "visible" &&
        // Lapis 49: halaman terlihat di monitor kedua tetapi
        // jendela tidak terfokus (Alt-Tab, klik aplikasi
        // lain, fokus di bilah alamat) sama-sama konteks
        // yang sudah ditinggalkan; jangan umumkan ke sana.
        // Ini juga menutup jadwal ulang dari handler blur
        // lapis 45/47 yang tadinya mengumumkan 450ms
        // sesudah jendela kehilangan fokus.
        document.hasFocus() &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight &&
        // Lapis 47: irisan horizontal juga wajib — tabel
        // terdorong keluar layar samping (drawer/transform)
        // sama-sama tidak sedang dilihat.
        rect.right > 0 &&
        rect.left < window.innerWidth &&
        (!hadTableFocus || document.activeElement === el) &&
        comparisonEdgesRef.current.atStart === edges.atStart &&
        comparisonEdgesRef.current.atEnd === edges.atEnd
      );
    };
    comparisonAnnounceTimerRef.current = window.setTimeout(() => {
      comparisonAnnounceTimerRef.current = null;
      const pending = comparisonPendingAnnounceRef.current;
      if (!pending || pending.seq !== seq) return;
      // Lapis 45: pointer masih menahan tabel = gerakan
      // belum menetap; tunda, jangan umumkan di tengah seret.
      // Jadwal ulang menyegarkan cap kedaluwarsa di bawah.
      if (comparisonPointerHeldRef.current.size > 0) {
        // Lapis 49: tunda menahan dibatasi 12 detik dari
        // awal rantai. Menahan lebih lama dari itu (atau
        // penanda basi karena lepas di luar jendela tidak
        // terdeteksi) berarti posisi sudah basi dan timer
        // tidak boleh berputar 450ms selamanya; buang
        // pending, geser berikutnya mengumumkan normal.
        if (performance.now() - pending.since > 12000) {
          comparisonPendingAnnounceRef.current = null;
          return;
        }
        scheduleComparisonAnnounce(edges);
        return;
      }
      comparisonPendingAnnounceRef.current = null;
      // Lapis 45: timer molor jauh (tab latar di-throttle)
      // = posisi sudah basi, buang jangan umumkan.
      if (performance.now() - scheduledAt > 1600) return;
      if (!stillCurrent()) return;
      const text = comparisonHintForEdges(edges);
      if (comparisonAnnouncedHintRef.current === text) {
        comparisonAnnouncedHintRef.current = "";
        setComparisonAnnouncedHint("");
        const clearedAt = performance.now();
        comparisonAnnounceTimerRef.current = window.setTimeout(() => {
          comparisonAnnounceTimerRef.current = null;
          if (performance.now() - clearedAt > 1200) return;
          if (!stillCurrent()) return;
          comparisonAnnouncedHintRef.current = text;
          setComparisonAnnouncedHint(text);
        }, 60);
        return;
      }
      comparisonAnnouncedHintRef.current = text;
      setComparisonAnnouncedHint(text);
    }, 450);
  };
  const syncComparisonEdges = (el: HTMLDivElement) => {
    const next = nextComparisonEdges(el);
    if (!next) return;
    applyComparisonEdges(next);
    const pending = comparisonPendingAnnounceRef.current;
    if (
      pending &&
      (pending.atStart !== next.atStart || pending.atEnd !== next.atEnd)
    )
      cancelComparisonAnnounce();
  };
  // Lapis 42: interaksi tidak boleh ditandai dari onScroll
  // mentah. Scroll event juga menyala saat browser men-clamp
  // scrollLeft sendiri (resize/rotasi menyempitkan overflow,
  // appName/settings realtime mengubah lebar tabel, scroll
  // restoration), jadi penanda lama membuat region live
  // mengumumkan tepi padahal pengguna belum pernah
  // menggeser tabel — persis yang lapis 34 mau hindari.
  // Sekarang gestur nyata (pointerdown/pointermove bertekan,
  // wheel, tombol panah/Home/End yang benar-benar
  // menggeser) membuka jendela 2 detik; scroll event di
  // dalam jendela itu, atau yang meneruskan rangkaian
  // scroll pengguna dengan jeda <500ms (momentum fling dan
  // animasi smooth keyboard berjalan terus tanpa jeda
  // sebesar itu), baru menandai interaksi dan memperpanjang
  // rangkaiannya. Clamp tanpa gestur segar tidak menandai.
  // Lapis 43: waktu monotonik performance.now, bukan
  // Date.now — jam perangkat yang digeser/NTP bisa membuat
  // cap gestur berada di masa depan sehingga selisihnya
  // negatif dan selalu lolos jendela. Sentinel null agar
  // scroll clamp di awal umur halaman tidak terbaca gestur
  // pada t=0.
  const comparisonGestureAtRef = useRef<number | null>(null);
  const comparisonUserScrollAtRef = useRef<number | null>(null);
  const markComparisonGesture = () => {
    comparisonGestureAtRef.current = performance.now();
  };
  useEffect(() => {
    if (!comparisonScrollable) {
      cancelComparisonAnnounce();
      comparisonAnnouncedHintRef.current = "";
      setComparisonAnnouncedHint("");
    }
  }, [comparisonScrollable]);
  useEffect(
    () => () => {
      if (comparisonAnnounceTimerRef.current !== null)
        window.clearTimeout(comparisonAnnounceTimerRef.current);
    },
    [],
  );
  // Lapis 45: lepas pointer di mana pun (termasuk di luar
  // tabel sesudah seret scrollbar) / jendela kehilangan
  // fokus mengakhiri keadaan menahan; bila pengumuman
  // tertunda karena ditahan, jadwalkan dari titik lepas.
  useEffect(() => {
    const release = (e?: PointerEvent) => {
      if (comparisonPointerHeldRef.current.size === 0) return;
      // Lapis 47: lepas satu pointer hanya menghapus
      // pointer itu; blur (tanpa event pointer) mengosongkan
      // semua. Jadwal ulang hanya sesudah yang terakhir lepas.
      if (e) comparisonPointerHeldRef.current.delete(e.pointerId);
      else comparisonPointerHeldRef.current.clear();
      if (comparisonPointerHeldRef.current.size > 0) return;
      const pending = comparisonPendingAnnounceRef.current;
      if (pending)
        scheduleComparisonAnnounce({
          atStart: pending.atStart,
          atEnd: pending.atEnd,
        });
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    const releaseAll = () => release();
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", releaseAll);
    };
    // scheduleComparisonAnnounce stabil per render lewat ref;
    // listener sekali pasang cukup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Lapis 39: koreksi pengukuran nyata wajib SEBELUM paint.
  // useEffect berjalan sesudah paint, jadi setiap tebakan awal
  // yang meleset (appName sangat panjang melebarkan tabel,
  // lebar fraksional zoom di titik batas, safe-area) membuat
  // petunjuk/tab stop muncul atau hilang terlambat dan tabel
  // melompat setinggi petunjuk + marginnya di depan pengguna.
  // useLayoutEffect mengukur dan mengoreksi state sebelum
  // browser menggambar frame pertama sesudah mount, jadi
  // koreksi tidak pernah terlihat. Tanpa window (prerender)
  // jatuh ke useEffect agar tidak ada peringatan SSR.
  useMeasureEffect(() => {
    const el = comparisonScrollRef.current;
    if (!el) return;
    const update = () => {
      setComparisonScrollable(el.scrollWidth > el.clientWidth + 1);
      syncComparisonEdges(el);
    };
    // Koreksi awal di layout effect ini sudah sebelum paint
    // (lapis 39) dan tidak boleh flushSync (di dalam lifecycle).
    update();
    // Lapis 40: koreksi LANJUTAN juga wajib sebelum paint.
    // ResizeObserver/resize memberi tahu ukuran baru sebelum
    // paint frame itu, tetapi setState biasa dari callback
    // tersebut dijadwalkan React sebagai kerja async
    // (macrotask scheduler), jadi browser bisa menggambar
    // satu frame dengan ukuran tabel baru tetapi petunjuk/
    // tab stop/chevron basi, baru frame berikutnya terkoreksi
    // dan tabel melompat setinggi petunjuk. Pemicunya nyata:
    // rotasi/resize melewati ambang, font selesai dimuat,
    // appName/settings realtime berubah melebarkan tabel,
    // scrollbar vertikal muncul/hilang. flushSync memaksa
    // render + commit koreksi di dalam callback yang sama,
    // sebelum paint frame itu. Aman dari loop RO: koreksi
    // hanya mengubah tinggi petunjuk di atas tabel dan
    // chevron overlay absolut, bukan lebar el/tabel yang
    // diamati; kalaupun scrollbar vertikal ikut berubah,
    // arah koreksinya monoton dan konvergen satu langkah.
    const updateBeforePaint = () => {
      try {
        flushSync(update);
      } catch {
        update();
      }
    };
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateBeforePaint);
      observer.observe(el);
      if (el.firstElementChild) observer.observe(el.firstElementChild);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateBeforePaint);
    return () => window.removeEventListener("resize", updateBeforePaint);
  }, []);
  // Lapis 30: tujuan geser keyboard yang sedang dianimasikan.
  // scrollBy smooth beruntun (ketukan cepat / tombol ditahan)
  // mulai dari posisi animasi saat itu, jadi jarak ketukan
  // sebelumnya hilang dan tabel terasa macet di tengah. Simpan
  // tujuan terakhir dan jadikan basis ketukan berikutnya;
  // dibersihkan saat tujuan tercapai, saat pengguna menggeser
  // manual (sentuh/roda), atau 700ms sesudah ketukan terakhir.
  const comparisonScrollTargetRef = useRef<number | null>(null);
  const comparisonScrollTimerRef = useRef<number | null>(null);
  const clearComparisonScrollTarget = () => {
    comparisonScrollTargetRef.current = null;
    if (comparisonScrollTimerRef.current !== null) {
      window.clearTimeout(comparisonScrollTimerRef.current);
      comparisonScrollTimerRef.current = null;
    }
  };
  const handleComparisonKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Jangan bajak shortcut browser/OS (Ctrl/Meta/Alt + panah)
    // maupun Shift + panah (perluas seleksi teks).
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (
      e.key !== "ArrowRight" &&
      e.key !== "ArrowLeft" &&
      e.key !== "Home" &&
      e.key !== "End"
    )
      return;
    const el = comparisonScrollRef.current;
    if (!el) return;
    const maxLeft = el.scrollWidth - el.clientWidth;
    // Tabel muat utuh (mis. area terfokus klik di desktop):
    // jangan cegat tombol apa pun, Home/End/panah tetap milik
    // halaman.
    if (maxLeft <= 1) return;
    const base = comparisonScrollTargetRef.current ?? el.scrollLeft;
    const step = Math.max(160, Math.round(el.clientWidth * 0.8));
    const dest =
      e.key === "ArrowRight"
        ? Math.min(maxLeft, base + step)
        : e.key === "ArrowLeft"
          ? Math.max(0, base - step)
          : e.key === "Home"
            ? 0
            : maxLeft;
    // Sudah di ujung arah itu: lepas ke perilaku bawaan halaman
    // (Home di awal tabel = ke atas halaman, dst.), jangan
    // mengurung pengguna keyboard di dalam tabel.
    if (Math.abs(dest - base) < 1) return;
    e.preventDefault();
    // Lapis 42: tombol yang benar-benar menggeser adalah
    // gestur pengguna untuk pengumuman tepi.
    markComparisonGesture();
    comparisonScrollTargetRef.current = dest;
    if (comparisonScrollTimerRef.current !== null)
      window.clearTimeout(comparisonScrollTimerRef.current);
    comparisonScrollTimerRef.current = window.setTimeout(
      clearComparisonScrollTarget,
      700,
    );
    el.scrollTo({ left: dest });
  };

  // Custom Income State for interactive simulator
  const [monthlyIncome, setMonthlyIncome] = useState<number>(5000000);
  const [inputIncomeText, setInputIncomeText] = useState<string>("5.000.000");

  const handleCustomIncomeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/[^0-9]/g, "");
    if (!rawValue) {
      setInputIncomeText("");
      setMonthlyIncome(0);
      return;
    }
    const numValue = Math.min(Math.max(parseInt(rawValue, 10), 0), 1000000000);
    setMonthlyIncome(numValue);
    setInputIncomeText(numValue.toLocaleString("id-ID"));
  };

  const handlePresetIncome = (amount: number) => {
    setMonthlyIncome(amount);
    setInputIncomeText(amount.toLocaleString("id-ID"));
  };

  // Lapis 10: penggeser skala logaritmik. Skala linear lama
  // (1-100 Jt) menjejalkan gaji umum 3-10 Jt ke ±9% ujung kiri
  // track (±21px di 360px) sehingga sulit digeser jari. Posisi
  // 0-1000 dipetakan log ke Rp 1 Jt - Rp 100 Jt: 5 Jt di 35%
  // track, 10 Jt tepat tengah. Pembulatan adaptif agar tombol
  // panah keyboard tetap mengubah nilai di ujung bawah.
  const SIM_SLIDER_MIN = 1000000;
  const SIM_SLIDER_MAX = 100000000;
  const sliderPos =
    monthlyIncome <= SIM_SLIDER_MIN
      ? 0
      : monthlyIncome >= SIM_SLIDER_MAX
        ? 1000
        : Math.round(
            (1000 * Math.log(monthlyIncome / SIM_SLIDER_MIN)) /
              Math.log(SIM_SLIDER_MAX / SIM_SLIDER_MIN),
          );
  const simClampedIncome = Math.min(
    SIM_SLIDER_MAX,
    Math.max(SIM_SLIDER_MIN, monthlyIncome),
  );
  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pos = Math.min(1000, Math.max(0, Number(e.target.value) || 0));
    const raw =
      SIM_SLIDER_MIN *
      Math.exp((pos / 1000) * Math.log(SIM_SLIDER_MAX / SIM_SLIDER_MIN));
    const roundTo = raw < 10000000 ? 10000 : raw < 50000000 ? 50000 : 100000;
    let val = Math.min(
      SIM_SLIDER_MAX,
      Math.max(SIM_SLIDER_MIN, Math.round(raw / roundTo) * roundTo),
    );
    // Lapis 12: satu langkah posisi di ujung bawah hanya menggeser
    // nilai mentah ±Rp 4,6rb (< pembulatan 10rb), jadi nilai hasil
    // sama dengan sebelumnya dan thumb terkendali memantul balik —
    // panah keyboard macet selamanya di 23 nilai (kanan) / 29 nilai
    // (kiri) kisaran 1-2,2 Jt. Bila langkah tidak mengubah nilai,
    // dorong satu satuan pembulatan searah gerakan agar tiap
    // ketukan panah selalu terasa.
    if (val === monthlyIncome && pos !== sliderPos) {
      val = Math.min(
        SIM_SLIDER_MAX,
        Math.max(
          SIM_SLIDER_MIN,
          val + Math.sign(pos - sliderPos) * roundTo,
        ),
      );
    }
    setMonthlyIncome(val);
    setInputIncomeText(val.toLocaleString("id-ID"));
  };

  const estimatedSavingsMonth = Math.round(monthlyIncome * 0.18);
  const estimatedSavingsYear = estimatedSavingsMonth * 12;

  const needsAmount = Math.round(monthlyIncome * 0.5);
  const wantsAmount = Math.round(monthlyIncome * 0.3);
  const savingsAmount = Math.round(monthlyIncome * 0.2);

  const comparisonRows = [
    {
      feature: "Metode penganggaran",
      portalUang: "Setiap rupiah sudah punya tujuan sebelum dibelanjakan",
      sheets: "Rumus harus dibuat manual dan mudah salah, misalnya muncul #REF!",
      others: "Hanya mencatat pengeluaran, tanpa membantu mengendalikan anggaran",
    },
    {
      feature: "Catat transaksi dari foto struk",
      portalUang: "Kirim foto struk ke bot Telegram; AI membantu mencatatnya dan saldo langsung berkurang",
      sheets: "Harus diisi manual satu per satu dan kurang nyaman di layar ponsel",
      others: "Formulirnya rumit, banyak klik, dan penuh iklan yang mengganggu",
    },
    {
      feature: "Pengingat dan kalender tagihan",
      portalUang: "Kalender jatuh tempo yang jelas, lengkap dengan pengingat otomatis lewat Telegram",
      sheets: "Tidak ada pengingat otomatis, jadi harus diperiksa manual",
      others: "Notifikasi sering terlambat karena mode hemat baterai",
    },
    {
      feature: "Penasihat AI dan kekayaan bersih",
      portalUang: "Pemeriksaan anggaran oleh AI, portofolio investasi, dan pemantauan kekayaan bersih",
      sheets: "Hanya menampilkan angka mentah dan harga sering tidak terbarui",
      others: "Fitur aset dan utang hanya tersedia di paket mahal",
    },
  ];

  const capabilities = [
    {
      num: "01",
      icon: Target,
      accent: "bg-blue-50 text-[#2563EB] border-blue-100",
      title: "Anggaran yang terencana sampai rupiah terakhir",
      desc: "Tentukan tujuan setiap rupiah penghasilanmu untuk kebutuhan, tagihan, tabungan tujuan, dan investasi sebelum bulan dimulai.",
      span: "md:col-span-2",
    },
    {
      num: "02",
      icon: Camera,
      accent: "bg-emerald-50 text-emerald-600 border-emerald-100",
      title: "Bot Telegram dan pemindaian struk otomatis",
      desc: "Akses fitur akunmu langsung dari Telegram. Untuk mencatat transaksi, cukup kirim foto struk belanja atau bukti transfer.",
      span: "md:col-span-2",
    },
    {
      num: "03",
      icon: Calendar,
      accent: "bg-sky-50 text-sky-600 border-sky-100",
      title: "Kalender Tagihan Rutin",
      desc: "Pantau jatuh tempo listrik, internet, dan cicilan. Saat kamu menandai tagihan lunas, saldo rekeningmu langsung berkurang.",
      span: "md:col-span-1",
    },
    {
      num: "04",
      icon: PieChart,
      accent: "bg-indigo-50 text-indigo-600 border-indigo-100",
      title: "Perencana gajian 50/30/20",
      desc: "Bagi gajimu secara otomatis berdasarkan persentase atau nominal tetap setiap hari gajian.",
      span: "md:col-span-1",
    },
    {
      num: "05",
      icon: TrendingUp,
      accent: "bg-emerald-50 text-emerald-600 border-emerald-100",
      title: "Portofolio & Kekayaan Bersih",
      desc: "Pantau aset di bank, saham, emas, dan reksa dana, serta susun strategi melunasi utang dengan metode saldo terkecil atau bunga terbesar.",
      span: "md:col-span-1",
    },
    {
      num: "06",
      icon: Bot,
      accent: "bg-blue-50 text-[#2563EB] border-blue-100",
      title: "Penasihat keuangan AI 24/7",
      desc: "Periksa pola pengeluaranmu, temukan kebocoran kecil, lalu susun rencana hemat berdasarkan data keuanganmu yang sebenarnya.",
      span: "md:col-span-1",
    },
  ];

  const siteSettings = useSiteSettings();
  const heroTitle1 = settings.heroTitle1 || HERO_TITLE_1;
  const heroTitle2Prefix = settings.heroTitle2Prefix || HERO_TITLE_2_PREFIX;

  return (
    <LandingLayout>
      {/* Running text strip, directly below the header */}
      <RunningText />

      {/* 1. HERO SECTION */}
      {/* Lapis 27: section hero dinamai headline-nya agar landmark
          region terbaca bermakna di screen reader. */}
      <section aria-labelledby="hero-heading" className="pt-8 pb-12 md:pt-16 md:pb-20 border-b border-slate-200/80 bg-gradient-to-b from-white to-[#F4F7FC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          {/* Plain inline trust strip (no floating pill badge) */}
          {/* Lapis 9: di layar sempit strip kepercayaan bertumpuk
              rapi (bintang+rating satu grup, jumlah pengguna baris
              sendiri) — bullet tidak lagi yatim di ujung baris dan
              teks tidak pecah di tengah frasa. */}
          {/* Lapis 27: rating + jumlah pengguna dimuat async; live
              region polite mengumumkan hasil muatnya sekali, dan
              pemisah sr-only mencegah rating dan jumlah pengguna
              terbaca menyambung tanpa jeda (bullet visual
              aria-hidden). */}
          {/* Lapis 50: QC trust ekstrem overflow strip (celah
              sisa lapis 46/48, terukur replika Chromium
              scrollbar klasik 15px, bintang SVG asli
              5x14px+gap=78px). Grup bintang+rating
              inline-flex tanpa wrap: lebar min 78+6+57px
              (kata terpanjang rating) melewati konten di
              bawah 180px, bintang keluar kiri layar dan
              rating kanan, docSW mentok 117-158px =
              scroll horizontal 60-179px ID+EN. Span nowrap
              jumlah pengguna + microcopy CTA (135px)
              overflow 160-179px sesudah ambang wrap lama
              159px lepas. Sekarang <=189px grup rating
              flex-wrap rata tengah (bintang baris sendiri
              bila perlu), nowrap jadi wrap balance,
              <=129px bintang 10px agar muat konten,
              <=119px rating/jumlah/microcopy/subtitle
              overflow-wrap anywhere (kata terpanjang
              57-70px), <=90px ikon kartu 24px + px-1 agar
              tidak melintasi border kartu 1 kolom, CTA
              <=130px px-2/gap-1 dan <=110px ikon sembunyi
              agar tombol tidak overflow; lantai 60px:
              <=104px bintang flex-wrap, <=78px ikon kartu
              16px, <=74px h1 px-0 + CTA px-1. Bot kartu tetap
              13px semua lebar, ukuran hero dan warna biru
              bawaan tidak berubah. */}
          <div aria-live="polite" aria-atomic="true" className="flex flex-col min-[420px]:flex-row flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium text-slate-600 mb-4 sm:mb-5 px-1">
            {reviewCount > 0 ? (
              <span className="inline-flex items-center justify-center gap-1.5 max-w-full max-[189px]:flex-wrap">
                <span className="flex items-center gap-0.5 text-amber-500 shrink-0 max-[129px]:[&>svg]:w-2.5 max-[129px]:[&>svg]:h-2.5 max-[104px]:flex-wrap max-[104px]:justify-center max-[104px]:max-w-full" aria-hidden="true">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className={`w-3.5 h-3.5 ${i < Math.round(reviewAverage) ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
                  ))}
                </span>
                <span className="font-bold text-slate-900 leading-snug [text-wrap:balance] min-w-0 max-[189px]:text-center max-[119px]:[overflow-wrap:anywhere]"><span className="sr-only">Rating </span>{reviewAverage.toLocaleString("id-ID")}/5 dari {reviewCount} ulasan pengguna</span>
              </span>
            ) : <span className="leading-snug [text-wrap:balance] max-[119px]:[overflow-wrap:anywhere]">Ulasan asli pengguna akan tampil di sini setelah ditinjau admin</span>}
            <span className="sr-only">, </span>
            <span className="hidden min-[420px]:inline text-slate-300" aria-hidden="true">&bull;</span>
            <span className="whitespace-nowrap max-[189px]:whitespace-normal max-[189px]:text-center max-[189px]:[text-wrap:balance] max-[119px]:[overflow-wrap:anywhere]">{userCount === null ? (<><span aria-hidden="true">…</span><span className="sr-only">Memuat jumlah</span></>) : userCount.toLocaleString("id-ID")} pengguna terdaftar</span>
          </div>

          <h1
            id="hero-heading"
            className="font-display font-extrabold text-slate-900 tracking-[-0.01em] leading-[1.7] min-[600px]:leading-[1.6] [text-wrap:pretty] [overflow-wrap:break-word] px-[0.2em] max-[74px]:px-0 max-w-4xl mx-auto mb-4 sm:mb-5"
            style={{
              // Sam 14:14 WIB: "biarin segitu ukuran hero nya cukup
              // line spacing lagi" — ukuran font DIKEMBALIKAN seperti
              // live screenshot Sam (720px/DPR2: headline ~28px di
              // 360px CSS; clamp lantai 1.75rem/28px, 360px ~28,6px,
              // desktop mentok 3rem/48px), JANGAN dikecilkan lagi
              // (antrean 15px/24px dan clamp 20px/32px v19 DIBATALKAN).
              // Yang ditambah hanya line spacing: line-height 1.7
              // mobile / 1.6 mulai 600px (lapis 20/22 QC: 1.55
              // celah hijau-merah cuma 3-4px di 360-390px karena
              // kotak merah wrap 2 baris; 1.7 + kotak highlight
              // lebih ramping = celah min 7px, trust v21 utuh)
              // antar-kotak, descender g/p utuh. Yang membuat antarbaris benar-benar
              // bernapas adalah kotak highlight inline-block
              // leading 1.12 di TypedHeroTitle (celah antar-kotak
              // v4 terukur cuma ±1px). max-w-4xl + px 0.2em: desktop
              // tidak memenuhi tepi, kursor punya ruang utuh, layar
              // 280px tidak kehilangan lebar; text-wrap pretty (bukan
              // balance: balance + inline-block memutus sesudah nbsp
              // dan membuat "Portal Uang." yatim di 360px, terukur).
              fontSize: "clamp(1.75rem, 1.2rem + 2.6vw, 3rem)",
              fontFamily: settings.heroFont || undefined,
            }}
          >
            <TypedHeroTitle title1={heroTitle1} title2Prefix={heroTitle2Prefix} appName={settings.appName} speedMs={siteSettings.heroTypingSpeedMs} />
          </h1>

          {/* Subtitle 15/17px, tetap di bawah headline ~28px mobile. */}
          <p className="text-[15px] sm:text-[17px] text-slate-600 max-w-2xl mx-auto leading-relaxed mb-6 sm:mb-8 px-1 sm:px-0 max-[119px]:[overflow-wrap:anywhere]">
            Cegah anggaran bocor dengan <strong className="text-slate-900 font-semibold">Anggaran Semua Uang Ada Tugasnya</strong>, catat transaksi lewat <strong className="text-slate-900 font-semibold">Foto Struk Telegram</strong>, lalu pantau kekayaan bersihmu dari satu halaman yang ringan.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch justify-center gap-3 sm:gap-3.5 w-full max-w-md sm:max-w-xl mx-auto mb-5">
            <Link
              to="/register"
              className="w-full sm:flex-1 min-h-[52px] px-4 sm:px-5 max-[130px]:px-2 max-[74px]:px-1 max-[130px]:gap-1 max-[110px]:[&>svg]:hidden py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-sm min-[360px]:text-[15px] sm:text-base leading-snug text-center flex items-center justify-center gap-1.5 sm:gap-2 transition-colors shadow-md shadow-blue-600/20 touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Zap className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Uji Coba 24 Jam</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
            </Link>
            <a
              href="#calculator"
              className="w-full sm:flex-1 min-h-[52px] px-4 sm:px-5 max-[130px]:px-2 max-[74px]:px-1 max-[130px]:gap-1 max-[110px]:[&>svg]:hidden py-3 bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-200 text-slate-800 font-semibold rounded-xl text-sm min-[360px]:text-[15px] sm:text-base leading-snug text-center flex items-center justify-center gap-1.5 sm:gap-2 transition-colors touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Calculator className="w-4 h-4 shrink-0 text-[#2563EB]" aria-hidden="true" focusable="false" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Simulasi Penghematan</span>
            </a>
          </div>

          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs leading-snug text-slate-600 font-medium mb-7 sm:mb-10 px-1">
            <span className="whitespace-nowrap max-[189px]:whitespace-normal max-[189px]:text-center max-[189px]:[text-wrap:balance] max-[119px]:[overflow-wrap:anywhere]">Siap dalam 60 detik</span>
            <span className="hidden min-[420px]:inline" aria-hidden="true">&bull;</span>
            <span className="whitespace-nowrap max-[189px]:whitespace-normal max-[189px]:text-center max-[189px]:[text-wrap:balance] max-[119px]:[overflow-wrap:anywhere]">Uji coba gratis 24 jam</span>
            <span className="hidden min-[420px]:inline" aria-hidden="true">&bull;</span>
            <span className="whitespace-nowrap max-[189px]:whitespace-normal max-[189px]:text-center max-[189px]:[text-wrap:balance] max-[119px]:[overflow-wrap:anywhere]">Tanpa Kartu Kredit</span>
          </p>

          {/* 4-Card Trust Bar — lapis 26: QC bot EN, cadangan judul
              2 baris khusus lang=en di celah 390-409px (judul
              "Telegram Bot + Receipts" 151px > lebar teks ±150px
              di 390px, wrap 2 baris sedangkan judul lain 1 baris,
              bot timpang 30 vs 13px terukur replika) dan
              480-499px (ikon kembali sebaris, lebar teks menyusut
              ±151px di 480px, judul EN mepet wrap lagi); ID dan
              rentang lain tidak memanjang. Lapis 23: QC bot EN
              desktop xl+, cadangan
              judul 2 baris lama berhenti di max-xl padahal kartu
              mentok max-w-5xl (245px di 1279px dan 1280px sama),
              jadi tepat 1280px cadangan hilang dan judul EN yang
              wrap beda jumlah baris (font/teks asli) membuat sub
              mulai beda tinggi dan bot kartu timpang; cadangan
              judul EN kini lanjut xl+ (ID xl tetap ringkas tanpa
              cadangan), menyambung persis perilaku EN
              1024-1279px ke desktop lebar. Ukuran hero
              tidak disentuh. Lapis 20: QC bot EN 768px+, sub EN kartu 2
              ("Receipt photos recorded automatically") wrap 2 baris
              di 768-1280px+ (kartu mentok max-w-5xl) sedangkan sub
              lain 1 baris, bot timpang 31 vs 15px (768px) dan
              33 vs 17px (1024/1280px); cadangan sub 2 baris khusus
              lang=en mulai md menyamakan bot, total EN tidak
              berubah (memang sudah setinggi itu), ID tidak
              memanjang. Lapis 19: QC 640px, sub EN kartu 2
              wrap 2 baris di 390-569px membuat bot timpang
              29 vs 13px; cadangan sub 2 baris khusus lang=en
              390-569px (html lang diset i18n) menyamakan bot
              tanpa memanjangkan ID. Lapis 17: QC tablet kecil, 4 kolom
              mulai 640px (640-699px v16 masih 2 kolom kartu
              288-318px isi mepet kiri kosong kanan ±100px, total
              154px dua baris; sekarang satu baris kartu 139-153px
              total 139px, judul 13px + px-2.5/gap-2 ringkas agar
              EN tidak 3 baris, cadangan judul/sub 2 baris
              diperluas ke sm), 600-639px isi 2 kolom rata tengah
              (kartu 277-297px tidak kosong kanan). Lapis 16: QC tablet, 4 kolom mulai
              700px (700-767px v15 masih 2 kolom kartu 318px isi
              mepet kiri kosong kanan; sekarang satu baris 152px
              total 146px vs 154px), padding/gap tablet ringkas
              px-3 py-3.5 gap-2 (768px ID sub muat 1 baris, total
              154->130px; EN 154->146px), sub dicadangkan 2 baris
              khusus 700-767px agar bot sejajar tanpa memanjangkan
              tablet besar. Lapis 15: tablet md (768-1023px)
              4 kolom satu baris isi kolom rata tengah ala e-wallet
              (v14 2 kolom kartu 352-480px, isi mepet kiri, kosong
              kanan besar, total 154px); judul dicadangkan 2 baris
              md-xl agar sub sejajar antar kartu (1024px judul
              1 vs 2 baris membuat sub beda 20px). lg+ ikon kiri
              teks kiri seperti v14. Lapis 14: tinggi kartu sudah sama
              (auto-rows-fr lapis 13) tapi isi yang dipusatkan membuat
              ikon/judul antar kartu tidak sejajar (terukur 360px
              icoTop 13 vs 30, 280px EN 13 vs 37). Sekarang isi
              rata atas: ikon dan judul sejajar di semua kartu,
              ruang sisa jatuh di bawah kartu berteks pendek.
              Judul/sub dicadangkan 2 baris di bawah 390px agar
              sub juga sejajar tanpa menambah tinggi (kartu
              tertinggi memang 2+2 baris di lebar itu); 390px+
              tanpa cadangan agar kartu ID 1+1 baris tidak
              memanjang. 480px+ items-start, ikon/judul sejajar
              walau sub EN 2 baris. Lapis 13: auto-rows-fr menyamakan
              tinggi kedua baris dan justify-center memusatkan isi
              vertikal di mobile (lapis 11 isi nempel atas, ruang
              kosong bawah timpang antar kartu sebaris); teks w-full
              agar balance benar rata tengah; judul 12,5px di bawah
              360px. Lapis 11: di bawah 480px isi kartu
              rata tengah ala e-wallet (ikon di tengah, judul/sub
              text-wrap balance) — lapis 9 ikon+teks mepet kiri
              menyisakan ruang kosong kanan dan wrap judul ragged
              ("Penasihat Keuangan / AI" yatim). 480px+ tetap ikon
              kiri teks kiri. Lapis 9: grid 2 kolom ala e-wallet
              sejak layar terkecil (1 kolom v7/v8 membuat hero
              mobile sangat panjang, 4 kartu bertumpuk); di bawah
              480px ikon di atas teks agar lebar teks penuh kartu,
              bukan sisa ±82px di samping ikon. 480px+ kembali
              ikon di kiri. Tinggi baris sama (grid stretch). */}
          {/* Lapis 27: EN sangat sempit <=319px sub kartu 2
              "Receipt photos recorded automatically" wrap 3 baris
              (sH 47) sedangkan cadangan lama 2 baris, bot timpang
              13 vs 29px terukur replika 280-315px; cadangan sub
              EN 3 baris khusus <=319px, ID tidak memanjang. */}
          {/* Lapis 30: EN sangat sempit. Di 240px judul kartu 2
              "Telegram Bot + Receipts" wrap 3 baris (tH 52 vs 34)
              bot timpang 13 vs 30px terukur replika; padding kartu
              px-2 + gap 1.5 khusus <=259px memberi lebar teks +5px
              sehingga judul kembali 2 baris dan total turun
              338->302px tanpa cadangan baru. Di bawahnya judul
              EN 3 baris <=234px dan sub EN 4 baris <=229px
              dicadangkan bertingkat agar bot tetap sejajar
              200-234px; ID tidak memanjang. */}
          {/* Lapis 32: ID sangat sempit (sisa jujur lapis 31).
              Sub ID kartu 2/4 wrap 3 baris sampai 290px
              (sH 47 vs cadangan 2 baris 32) dan judul ID
              kartu 2 wrap 3 baris sampai 245px (tH 52 vs 34),
              bot timpang 13 vs 29-46px terukur replika
              200-290px; cadangan judul ID 3 baris khusus
              lang=id <=249px dan sub ID 3 baris <=294px
              menyamakan bot tanpa menambah tinggi (kartu
              tertinggi memang segitu) dan tanpa memanjangkan
              EN/ID >=295px. Ukuran hero tidak disentuh. */}
          {/* Lapis 33: ID di bawah 200px (celah sisa lapis 32,
              replika dibetulkan ke minmax(0,1fr) sesuai
              grid-cols-2 Tailwind asli). Judul ID wrap 4 baris
              <=192px dan 5 baris <=150px, sub ID 4 baris
              <=177px, 5 baris <=160px, 6 baris <=150px; bot
              timpang 13 vs 30-62px di 160-190px. Cadangan
              bertingkat khusus lang=id dengan margin wrap
              YaHei: judul 4 baris <=197px, 5 baris <=154px;
              sub 4 baris <=182px, 5 baris <=165px, 6 baris
              <=154px. Tinggi total tidak naik di rentang itu
              (kartu tertinggi memang segitu), ID >=198px dan
              EN tidak berubah. Ukuran hero tidak disentuh. */}
          {/* Lapis 36: ID ekstrem <=139px (celah sisa lapis 33).
              Cadangan lapis 33 berhenti di judul 5/sub 6 baris
              <=154px; di 140px bot sudah sejajar 13px, tapi
              135px bot 13 vs 30px, 125px 13 vs 46px, 120px
              13 vs 62px, 100px 13 vs 145px dan kartu 2 kolom
              hanya 29-47px lebar (teks 13-31px, judul sampai
              16 baris) terukur replika Chromium. Menambah
              cadangan 7-16 baris hanya membuat kartu raksasa
              tetap tidak terbaca. Sekarang khusus lang=id
              <=139px grid jadi 1 kolom + auto-rows-auto dan
              cadangan judul/sub dimatikan: kartu selebar
              konten, tinggi alami per kartu, bot 13px semua
              kartu di 80/100/120/139px, total 562-976px vs
              600-1099px versi 2 kolom timpang. ID >=140px
              dan EN tidak berubah. Ukuran hero tidak
              disentuh. */}
          {/* Lapis 38: trust ekstrem EN + strip nowrap (celah
              sisa lapis 36/37; lapis 37 lane tabel). EN belum
              ikut 1 kolom: bot timpang 13 vs 29px di 200px,
              13 vs 79px di 160px, 13 vs 126px di 139px dan
              kartu 2 kolom hanya 19px di 80px (total 1901px)
              terukur replika Chromium, sedangkan EN rata
              bot 13px mulai 210px. Sekarang EN 1 kolom +
              auto-rows-auto + cadangan mati khusus lang=en
              <=154px (kartu selebar konten, tinggi alami,
              bot 13px semua), dan 155-214px cadangan
              bertingkat khusus lang=en: judul 4 baris
              <=199px, 5 baris <=169px; sub 5 baris <=214px,
              6 baris <=169px (margin wrap YaHei ~5px dari
              titik terukur 190/205/160px), tinggi total
              tidak naik di rentang cadangan karena kartu
              tertinggi memang segitu. Padding kartu px-1.5
              <=154px memberi teks +4px di 1 kolom. Strip
              rating jumlah pengguna dan microcopy CTA
              whitespace-nowrap membuat docSW mentok 155px
              (overflow horizontal) di bawah 155px; <=159px
              boleh wrap rata tengah balance. ID >=140px,
              EN >=215px, dan ukuran hero tidak berubah. */}
          {/* Lapis 42: trust ekstrem EN lanjutan (celah sisa
              lapis 38). 1 kolom EN lapis 38 hanya <=154px,
              padahal 155-249px bot masih timpang terukur
              replika Chromium: 13 vs 60px di 155px, 29px di
              160px, 30px di 180/200px, 29px di 215-240px
              (sub "Receipt photos recorded automatically"
              wrap 5-9 baris melewati cadangan bertingkat,
              judul 3 baris di 240px sesudah cadangan judul
              lepas >234px); EN baru sejajar bot 13px mulai
              250px. Menambah cadangan 6-9 baris hanya
              membuat kartu 2 kolom 49-92px raksasa tetap
              tidak terbaca. Sekarang EN 1 kolom +
              auto-rows-auto <=249px dan cadangan judul/sub
              dimatikan <=249px dengan !min-h-0 (wajib
              important: urutan media Tailwind menurun
              membuat cadangan max-234/214/199/169px
              menimpa min-h-0 max-249px biasa di bawah
              234px). Kartu selebar konten, tinggi alami,
              bot 13px semua kartu, total tidak lebih panjang
              dari versi 2 kolom timpang di 180-200px.
              Berlaku juga bila kamus EN judul kartu 3/4
              diperbaiki ("Planned Budget"/"AI Financial
              Advisor", terukur sama). ID >=140px, EN
              >=250px, dan ukuran hero tidak berubah. */}
          {/* Lapis 46: QC trust ekstrem pita cadangan (celah
              sisa lapis 42/45, terukur replika Chromium
              scrollbar klasik 15px). Cadangan lama berhenti
              sebelum wrap nyata selesai: ID 140-165px judul
              wrap 5-6 baris dan sub 5-6 baris melewati
              cadangan judul 5/sub 6 baris <=154px, ID
              170-205px judul 4/sub 4-5 baris melewati
              cadangan yang sudah lepas, EN 320-340px sub
              kartu 2 masih 3 baris sesudah cadangan 3 baris
              lepas >319px; bot timpang 13 vs 29-46px.
              Sekarang cadangan diperpanjang mengikuti titik
              wrap terukur + margin: judul ID 4 baris
              <=209px, 5 baris <=169px, 6 baris <=154px;
              sub ID 4 baris <=194px, 5 baris <=184px,
              6 baris <=169px; sub EN 3 baris <=344px.
              Bot sejajar 13px semua kartu ID 140-360px dan
              EN 250-360px terukur replika; tinggi total
              naik maks satu baris cadangan di pita sempit
              itu (harga bot sejajar), ID <=139px 1 kolom,
              EN <=249px 1 kolom, >=390px, ukuran hero, dan
              warna biru bawaan tidak berubah. */}
          {/* Lapis 25: list-none membuat Safari/VoiceOver membuang
              semantik daftar; role list/listitem memulihkannya
              tanpa mengubah tampilan. */}
          <ul role="list" aria-label="Fitur utama Portal Uang" className="grid grid-cols-2 max-[139px]:[:lang(id)_&]:grid-cols-1 max-[249px]:[:lang(en)_&]:grid-cols-1 sm:grid-cols-4 auto-rows-fr max-[139px]:[:lang(id)_&]:auto-rows-auto max-[249px]:[:lang(en)_&]:auto-rows-auto gap-2 max-[259px]:gap-1.5 min-[360px]:gap-2.5 min-[700px]:gap-3 text-center min-[480px]:text-left sm:max-lg:text-center max-w-5xl mx-auto list-none p-0 m-0">
            {[
              { icon: ShieldCheck, color: "bg-emerald-50 text-emerald-600", title: "100% Bebas Iklan", sub: "Privasi terenkripsi", to: "/features" },
              { icon: Smartphone, color: "bg-blue-50 text-[#2563EB]", title: "Bot Telegram + Struk", sub: "Foto struk tercatat otomatis", to: "/features" },
              { icon: Target, color: "bg-indigo-50 text-indigo-600", title: "Anggaran Terencana", sub: "Alokasi terencana", to: "/features" },
              { icon: Bot, color: "bg-sky-50 text-sky-600", title: "Penasihat Keuangan AI", sub: "Deteksi pengeluaran bocor", to: "/features" },
            ].map((item, idx) => {
              const IconComp = item.icon;
              return (
                <li role="listitem" key={idx} className="h-full min-w-0">
                  <Link
                    to={item.to}
                    aria-label={`${item.title}: lihat fitur`}
                    className="h-full px-2.5 max-[259px]:px-2 max-[154px]:px-1.5 max-[90px]:px-1 max-[78px]:px-0.5 py-3 min-[360px]:p-3 sm:max-[699px]:px-2.5 lg:p-4 min-[700px]:max-lg:px-3 min-[700px]:max-lg:py-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col items-center justify-start gap-1.5 min-[480px]:flex-row min-[480px]:items-start min-[480px]:justify-start min-[600px]:max-sm:justify-center min-[480px]:gap-2.5 sm:max-[699px]:gap-2 lg:gap-3 sm:max-lg:flex-col sm:max-lg:items-center min-[700px]:max-lg:gap-2 transition hover:border-blue-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                  <div className={`w-8 h-8 max-[90px]:w-6 max-[90px]:h-6 max-[78px]:w-4 max-[78px]:h-4 sm:w-9 sm:h-9 rounded-[10px] min-[480px]:rounded-xl ${item.color} flex items-center justify-center shrink-0`} aria-hidden="true">
                    <IconComp className="w-4 h-4" aria-hidden="true" focusable="false" />
                  </div>
                  <div className="min-w-0 w-full min-[480px]:w-auto sm:max-lg:w-full">
                    <div className="landing-card-text text-[12.5px] min-[360px]:text-[13px] min-[700px]:text-sm font-bold text-slate-900 leading-snug [overflow-wrap:break-word] [text-wrap:balance] max-[389px]:min-h-[2.75em] max-[249px]:[:lang(id)_&]:min-h-[4.125em] max-[209px]:[:lang(id)_&]:min-h-[5.5em] max-[169px]:[:lang(id)_&]:min-h-[6.875em] max-[154px]:[:lang(id)_&]:min-h-[8.25em] max-[139px]:[:lang(id)_&]:min-h-0 max-[234px]:[:lang(en)_&]:min-h-[4.125em] max-[199px]:[:lang(en)_&]:min-h-[5.5em] max-[169px]:[:lang(en)_&]:min-h-[6.875em] max-[249px]:[:lang(en)_&]:!min-h-0 min-[390px]:max-[409px]:[:lang(en)_&]:min-h-[2.75em] min-[480px]:max-[499px]:[:lang(en)_&]:min-h-[2.75em] sm:max-xl:min-h-[2.75em] xl:[:lang(en)_&]:min-h-[2.75em]">{item.title}<span className="sr-only">: </span></div>
                    <div className="landing-card-text text-[11.5px] min-[360px]:text-xs text-slate-600 leading-snug [overflow-wrap:break-word] [text-wrap:balance] mt-0.5 max-[389px]:min-h-[2.75em] max-[294px]:[:lang(id)_&]:min-h-[4.125em] max-[194px]:[:lang(id)_&]:min-h-[5.5em] max-[184px]:[:lang(id)_&]:min-h-[6.875em] max-[169px]:[:lang(id)_&]:min-h-[8.25em] max-[139px]:[:lang(id)_&]:min-h-0 max-[344px]:[:lang(en)_&]:min-h-[4.125em] max-[229px]:[:lang(en)_&]:min-h-[5.5em] max-[214px]:[:lang(en)_&]:min-h-[6.875em] max-[169px]:[:lang(en)_&]:min-h-[8.25em] max-[249px]:[:lang(en)_&]:!min-h-0 min-[390px]:max-[569px]:[:lang(en)_&]:min-h-[2.75em] sm:max-md:min-h-[2.75em] md:[:lang(en)_&]:min-h-[2.75em]">{item.sub}</div>
                  </div>
                                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="bg-[#F4F7FC] px-4 pt-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <BannerSlider placement="landing" />
        </div>
      </section>

      {/* 2. INTERACTIVE SAVINGS & PAYDAY SIMULATOR */}
      {/* Lapis 27: target anchor CTA hero "Simulasi Penghematan"
          bisa menerima fokus (tabIndex -1) dan dinamai judulnya,
          agar screen reader/keyboard benar-benar mendarat di
          simulator, bukan hanya scroll visual. */}
      <section id="calculator" tabIndex={-1} aria-labelledby="calculator-heading" className="py-8 md:py-10 border-b border-slate-200/80 bg-[#F4F7FC] focus:outline-none">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="p-4 sm:p-6 rounded-3xl bg-white border border-slate-200/80 shadow-[0_6px_28px_rgba(15,23,42,0.05)]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-5 border-b border-slate-100">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] flex items-center gap-1.5 mb-1">
                  <Calculator className="w-3.5 h-3.5" aria-hidden="true" focusable="false" /> Simulasi Keuangan
                </div>
                <h2 id="calculator-heading" className="text-lg leading-snug sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Hitung potensi hemat dan pembagian gajimu
                </h2>
              </div>
              <Link
                to="/register"
                className="inline-flex w-full md:w-auto min-h-[52px] items-center justify-center gap-2 px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-[15px] leading-snug text-center self-stretch md:self-center shrink-0 transition-colors touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Atur Sekarang</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
              </Link>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Controls */}
              <div className="lg:col-span-5 bg-slate-50/80 p-4 sm:p-5 rounded-2xl border border-slate-200/80 space-y-4">
                <div>
                  <label htmlFor="simulator-income" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Pemasukan bulananmu
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#2563EB] font-bold text-sm sm:text-base">
                      Rp
                    </div>
                    <input
                      id="simulator-income"
                      type="text"
                      inputMode="numeric"
                      onFocus={(e) => e.target.select()}
                      enterKeyHint="done"
                      autoComplete="off"
                      aria-label="Pemasukan bulanan dalam rupiah"
                      value={inputIncomeText}
                      onChange={handleCustomIncomeChange}
                      placeholder="Contoh: 10.000.000"
                      className="w-full min-h-[52px] pl-11 pr-3 py-3 bg-white border border-slate-200 focus:border-[#2563EB] rounded-xl text-base sm:text-lg font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <span className="text-[11px] text-slate-500 font-semibold block mb-1.5">Pilihan Cepat:</span>
                  <div className="grid grid-cols-2 min-[400px]:grid-cols-3 gap-2">
                    {[
                      { label: "5 Jt", val: 5000000 },
                      { label: "10 Jt", val: 10000000 },
                      { label: "15 Jt", val: 15000000 },
                      { label: "25 Jt", val: 25000000 },
                      { label: "50 Jt", val: 50000000 },
                      { label: "100 Jt", val: 100000000 },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        aria-pressed={monthlyIncome === preset.val}
                        aria-label={`Pemasukan Rp ${preset.val.toLocaleString("id-ID")} per bulan`}
                        onClick={() => handlePresetIncome(preset.val)}
                        className={`py-2.5 px-1 rounded-xl text-[13px] font-bold text-center leading-snug whitespace-nowrap transition-colors min-h-[48px] touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                          monthlyIncome === preset.val
                            ? "bg-[#2563EB] active:bg-[#1E40AF] text-white shadow-sm"
                            : "bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-700 border border-slate-200"
                        }`}
                      >
                        Rp {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-baseline gap-2 text-[11px] text-slate-500 mb-0.5">
                    <span className="shrink-0">Penggeser cepat</span>
                    <span className="text-[#2563EB] font-bold tabular-nums text-right">
                      Rp {(monthlyIncome === 0 ? 0 : simClampedIncome).toLocaleString("id-ID")}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    step={1}
                    value={sliderPos}
                    onChange={handleSliderChange}
                    aria-label="Penggeser pemasukan bulanan"
                    aria-valuemin={SIM_SLIDER_MIN}
                    aria-valuemax={SIM_SLIDER_MAX}
                    aria-valuenow={simClampedIncome}
                    aria-valuetext={
                      monthlyIncome === 0
                        ? "Rp 0 per bulan"
                        : monthlyIncome !== simClampedIncome
                          ? `Rp ${simClampedIncome.toLocaleString("id-ID")} per bulan, di luar jangkauan penggeser, hasil dihitung dari Rp ${monthlyIncome.toLocaleString("id-ID")}`
                          : `Rp ${monthlyIncome.toLocaleString("id-ID")} per bulan`
                    }
                    style={{ "--sim-fill": `calc(14px + (100% - 28px) * ${sliderPos / 1000})` } as React.CSSProperties}
                    className="w-full h-11 bg-transparent appearance-none cursor-pointer touch-pan-y focus-visible:outline-none [&::-webkit-slider-runnable-track]:h-2 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:linear-gradient(to_right,#2563EB_var(--sim-fill),#E2E8F0_var(--sim-fill))] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#2563EB] [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:-mt-2.5 [&::-webkit-slider-thumb]:active:scale-110 [&::-moz-range-track]:h-2 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-slate-200 [&::-moz-range-progress]:h-2 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-[#2563EB] [&::-moz-range-thumb]:h-7 [&::-moz-range-thumb]:w-7 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#2563EB] [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:shadow-md [&::-moz-range-thumb]:active:scale-110"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400 tabular-nums -mt-0.5">
                    <span>Rp 1 Jt</span>
                    <span>Maks Rp 100 Jt</span>
                  </div>
                  {(monthlyIncome > SIM_SLIDER_MAX || (monthlyIncome > 0 && monthlyIncome < SIM_SLIDER_MIN)) && (
                    <p className="text-[11px] leading-snug text-slate-500 mt-1.5">
                      Angka ketikanmu di luar jangkauan penggeser — hasil tetap dihitung dari angka itu, penggeser berhenti di ujungnya.
                    </p>
                  )}
                </div>
              </div>

              {/* Right Outputs */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                    <div className="text-xs text-emerald-700 font-semibold">Potensi hemat per bulan (sekitar 18%)</div>
                    <div className="text-[17px] leading-tight sm:text-2xl font-extrabold text-emerald-600 tabular-nums mt-1 [overflow-wrap:anywhere]">
                      + Rp {estimatedSavingsMonth.toLocaleString("id-ID")}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200">
                    <div className="text-xs text-[#1D4ED8] font-semibold">Tabungan tambahan per tahun</div>
                    <div className="text-[17px] leading-tight sm:text-2xl font-extrabold text-[#2563EB] tabular-nums mt-1 [overflow-wrap:anywhere]">
                      + Rp {estimatedSavingsYear.toLocaleString("id-ID")}
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200/80">
                  <div className="text-xs font-bold text-slate-800 mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <PieChart className="w-4 h-4 text-[#2563EB]" aria-hidden="true" focusable="false" />
                      Simulasi pembagian gaji (metode 50/30/20)
                    </span>
                    <span className="text-xs text-slate-600 tabular-nums">
                      Total: Rp {monthlyIncome.toLocaleString("id-ID")}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <div className="text-xs text-slate-600 font-semibold">50% Kebutuhan Pokok</div>
                      <div className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                        Rp {needsAmount.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <div className="text-xs text-slate-600 font-semibold">30% Keinginan</div>
                      <div className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                        Rp {wantsAmount.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-xs text-emerald-700 font-semibold">20% Tabungan &amp; Aset</div>
                      <div className="text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                        Rp {savingsAmount.toLocaleString("id-ID")}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. ASYMMETRIC BENTO CAPABILITIES */}
      <section id="features" aria-labelledby="features-heading" className="py-8 md:py-10 bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">
                Fitur utama
              </div>
              <h2 id="features-heading" className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Semua kebutuhan keuanganmu dalam satu tempat
              </h2>
            </div>
            <Link
              to="/features"
              className="inline-flex min-h-[48px] items-center gap-1 -ml-2 px-3 text-sm font-semibold text-[#2563EB] hover:text-[#1D4ED8] active:text-[#1E40AF] self-start sm:self-auto touch-manipulation select-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <span>Lihat semua fitur</span>
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {capabilities.map((feat) => {
              const IconComp = feat.icon;
              return (
                <Link
                  key={feat.title}
                  to="/features"
                  aria-label={`${feat.title}: lihat semua fitur`}
                  className={`${feat.span} min-w-0 h-full p-5 sm:p-6 rounded-2xl bg-[#F4F7FC]/60 border border-slate-200/80 hover:border-blue-300 hover:bg-white transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${feat.accent}`}>
                        <IconComp className="w-5 h-5" aria-hidden="true" focusable="false" />
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-500">{feat.num}.</span>
                    </div>
                    <h3 className="landing-card-text text-base sm:text-lg font-bold text-slate-900 mb-1.5 leading-snug break-words [text-wrap:pretty]">{feat.title}</h3>
                    <p className="landing-card-text text-slate-700 text-sm leading-relaxed break-words [text-wrap:pretty]">{feat.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. COMPARISON TABLE */}
      <section id="comparison" aria-labelledby="comparison-heading" className="py-8 md:py-10 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">
              Perbandingan Transparan
            </div>
            <h2 id="comparison-heading" className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Mengapa Beralih ke {settings.appName}?
            </h2>
          </div>

          {/* Lapis 30: petunjuk mengikuti overflow nyata, bukan
              breakpoint sm. Di jendela 640-663px / scrollbar
              klasik / zoom tabel masih overflow tetapi petunjuk
              lama sm:hidden hilang dan aria-describedby menunjuk
              elemen display:none. Saat tabel muat utuh petunjuk
              disembunyikan agar tidak menyesatkan. */}
          {/* Lapis 32: teks petunjuk mengikuti posisi tepi; di
              ujung tabel petunjuk lama basi. */}
          {/* Lapis 33: tiga keadaan (awal/tengah/ujung) — di
              tengah tabel petunjuk lama tidak menyebut bisa
              geser dua arah. Lapis 34: petunjuk visual ini
              bukan lagi aria-live langsung (geser cepat
              mengumumkan tengah lalu ujung beruntun);
              pengumuman SR lewat region sr-only ter-debounce
              di bawah, teks ini tetap aria-describedby tabel.
              Cadangan tinggi per rentang lebar:
              terukur replika Chromium teks awal membungkus
              4 baris di <242px dan 3 baris di 294-341px
              sedangkan teks tengah/ujung lebih pendek, jadi
              cadangan dua baris lapis 32 tetap membuat tabel
              melompat 20px saat sampai ujung di lebar itu.
              Rentang diberi margin dari titik ukur karena
              YaHei perangkat bisa menggeser titik wrap;
              di bawah 164px teks awal bisa 6-7 baris dan
              lompatan sisa diterima (split ekstrem). */}
          <p id="comparison-scroll-hint" className={`${comparisonScrollable ? "" : "hidden "}text-xs leading-5 min-h-[2.5rem] min-[260px]:max-[349px]:min-h-[3.75rem] min-[190px]:max-[259px]:min-h-[5rem] max-[189px]:min-h-[6.25rem] font-medium text-slate-500 mb-2`}>
            {comparisonHintText}
          </p>
          {/* Lapis 34: region live terpisah, diisi ter-debounce
              sesudah posisi menetap (lihat efek di atas) agar
              fling/End tidak mengumumkan tengah lalu ujung. */}
          <span aria-live="polite" aria-atomic="true" className="sr-only">
            {comparisonAnnouncedHint}
          </span>
          <div className="relative mb-8">
          <div
            ref={comparisonScrollRef}
            tabIndex={comparisonScrollable ? 0 : -1}
            role={comparisonScrollable ? "region" : undefined}
            aria-label={
              comparisonScrollable
                ? `Tabel perbandingan ${settings.appName}, Google Sheets / Excel, dan Aplikasi Lain. Gunakan tombol panah kiri dan kanan untuk menggeser tabel, Home untuk ke awal, End untuk ke ujung.`
                : undefined
            }
            aria-describedby={comparisonScrollable ? "comparison-scroll-hint" : undefined}
            onKeyDown={handleComparisonKeyDown}
            onScroll={() => {
              const el = comparisonScrollRef.current;
              if (!el) return;
              // Lapis 42: hanya scroll yang mengikuti gestur
              // segar (atau meneruskan rangkaian scroll
              // pengguna, mis. momentum fling sesudah jari
              // lepas) yang menandai interaksi; clamp
              // scrollLeft oleh resize/settings/restoration
              // tanpa gestur tidak mengumumkan apa pun.
              const now = performance.now();
              const gestureAt = comparisonGestureAtRef.current;
              const userScrollAt = comparisonUserScrollAtRef.current;
              const isUserScroll =
                (gestureAt !== null && now - gestureAt < 2000) ||
                (userScrollAt !== null && now - userScrollAt < 500);
              if (isUserScroll) comparisonUserScrollAtRef.current = now;
              // Lapis 41: ganti tepi saat geser juga sebelum
              // paint. Scroll adalah event kontinu di React,
              // jadi setState biasa dari handler ini
              // dijadwalkan async dan chevron/petunjuk basi
              // satu frame sesudah posisi tabel sampai tepi
              // baru (paling terasa di fling dan tombol
              // End/Home: tabel sudah di ujung, chevron kanan
              // masih tampil seframe). flushSync hanya bila
              // tepi benar-benar berubah — paling banyak dua
              // kali per lintasan geser — sedangkan event
              // scroll lain tidak setState sama sekali, jadi
              // tidak ada biaya render per frame geser.
              // Handler scroll berjalan di luar render/commit
              // React, jadi flushSync sah; fallback plain
              // bila gagal, idempoten karena next yang sama.
              const nextEdges = nextComparisonEdges(el);
              // Lapis 43: catat tepi hasil scroll pengguna
              // SEBELUM commit tepi baru. Lapis 44: jadwalkan
              // ulang debounce pada TIAP event scroll pengguna
              // (termasuk tepi yang sama) agar pengumuman hanya
              // sesudah gerakan benar-benar menetap; clamp
              // tanpa gestur yang mengubah tepi menjauh dari
              // pending membatalkannya permanen.
              if (isUserScroll)
                scheduleComparisonAnnounce(
                  nextEdges ?? comparisonEdgesRef.current,
                );
              else if (nextEdges) {
                const pending = comparisonPendingAnnounceRef.current;
                if (
                  pending &&
                  (pending.atStart !== nextEdges.atStart ||
                    pending.atEnd !== nextEdges.atEnd)
                )
                  cancelComparisonAnnounce();
              }
              if (nextEdges) {
                try {
                  flushSync(() => applyComparisonEdges(nextEdges));
                } catch {
                  applyComparisonEdges(nextEdges);
                }
              }
              const target = comparisonScrollTargetRef.current;
              if (target !== null && Math.abs(el.scrollLeft - target) < 1)
                clearComparisonScrollTarget();
            }}
            onPointerDown={(e) => {
              clearComparisonScrollTarget();
              // Lapis 43: klik kanan bukan gestur geser;
              // tombol utama/tengah/sentuh/pena saja.
              // Lapis 45: tandai menahan sampai pointer lepas
              // (window) agar pengumuman tidak menyela seret.
              if (e.button === 0 || e.button === 1) {
                comparisonPointerHeldRef.current.set(e.pointerId, e.pointerType);
                markComparisonGesture();
              }
            }}
            onPointerMove={(e) => {
              // Lapis 49: mouse/pena bergerak di atas tabel
              // tanpa tombol = lepasnya di luar jendela tidak
              // terdeteksi; bersihkan penanda basi tipe itu
              // saja (jari sentuh lain tetap menahan), lalu
              // jadwalkan pending dari titik bersih ini.
              if (e.buttons === 0 && e.pointerType !== "touch") {
                let clearedStale = false;
                for (const [id, type] of comparisonPointerHeldRef.current)
                  if (type === e.pointerType) {
                    comparisonPointerHeldRef.current.delete(id);
                    clearedStale = true;
                  }
                if (
                  clearedStale &&
                  comparisonPointerHeldRef.current.size === 0
                ) {
                  const pending = comparisonPendingAnnounceRef.current;
                  if (pending)
                    scheduleComparisonAnnounce({
                      atStart: pending.atStart,
                      atEnd: pending.atEnd,
                    });
                }
              }
              // Seret scrollbar pelan dengan jeda: selama
              // tombol utama/tengah/jari masih menekan,
              // jendela gestur tetap segar. Bitmask 1|4;
              // klik kanan (2) tidak ikut.
              if (e.buttons & 5) markComparisonGesture();
            }}
            onWheel={(e) => {
              clearComparisonScrollTarget();
              // Lapis 43: roda vertikal di atas tabel adalah
              // scroll halaman, bukan gestur tabel; hanya
              // roda horizontal / Shift+roda yang menandai.
              if (e.deltaX !== 0 || e.shiftKey)
                markComparisonGesture();
            }}
            className="overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch] motion-safe:scroll-smooth rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_16px_rgba(15,23,42,0.04)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            <table className="w-full text-left border-collapse min-w-[600px]">
              <caption className="sr-only">
                Perbandingan {settings.appName}, Google Sheets / Excel, dan Aplikasi Lain
              </caption>
              <thead>
                <tr className="text-[13px] sm:text-sm">
                  <th scope="col" className="py-3.5 px-4 font-bold text-slate-700 bg-slate-100 w-1/4">Aspek</th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#1D4ED8] w-1/3">
                    {settings.appName}
                  </th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#065F46] w-1/4">Google Sheets / Excel</th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#D50000] w-1/4">Aplikasi Lain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {comparisonRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                    <th scope="row" className="py-3.5 px-4 font-semibold text-slate-900">{row.feature}</th>
                    <td className="py-3.5 px-4 bg-blue-50/40 border-x border-blue-100 text-slate-800 font-medium">
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" focusable="false" />
                        <span>{row.portalUang}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 bg-green-50/50 text-slate-600">{row.sheets}</td>
                    <td className="py-3.5 px-4 bg-red-50/50 text-slate-600">{row.others}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Lapis 32: penanda visual kolom tersembunyi — bayangan
              tepi + chip chevron di sisi yang masih bisa digeser,
              hilang di tepi itu. Murni dekoratif (aria-hidden,
              pointer-events-none) agar tidak menelan ketukan dan
              tidak dibaca screen reader; petunjuk teks di atas
              tetap sumber instruksi aksesibelnya. */}
          {comparisonScrollable && !comparisonEdges.atEnd && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-2xl bg-gradient-to-l from-slate-900/20 via-slate-900/5 to-transparent">
              <span className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-white/95 p-1 text-slate-600 shadow-md ring-1 ring-slate-900/10 motion-safe:animate-pulse">
                <ChevronRight className="h-4 w-4" focusable="false" />
              </span>
            </div>
          )}
          {comparisonScrollable && !comparisonEdges.atStart && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-10 rounded-l-2xl bg-gradient-to-r from-slate-900/20 via-slate-900/5 to-transparent">
              <span className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-full bg-white/95 p-1 text-slate-600 shadow-md ring-1 ring-slate-900/10">
                <ChevronLeft className="h-4 w-4" focusable="false" />
              </span>
            </div>
          )}
          </div>

          <div className="text-center">
            <Link
              to="/register"
              className="inline-flex w-full sm:w-auto max-w-md min-h-[52px] items-center justify-center gap-2 px-5 sm:px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-[15px] leading-snug text-center transition-colors shadow-sm shadow-blue-600/20 touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">Coba gratis sekarang selama 24 jam</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. REAL USER REVIEWS (admin-moderated, realtime) */}
      {/* Lapis 28: semua section konten bernama landmark
          (aria-labelledby judulnya) agar rotor landmark
          screen reader bisa melompat antar-bagian; section
          banner sengaja tanpa nama karena BannerSlider di
          dalamnya sudah region carousel bernama sendiri,
          landmark dobel hanya membingungkan. */}
      <section aria-labelledby="reviews-heading" className="py-8 md:py-10 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">Ulasan Pengguna</div>
            <h2 id="reviews-heading" className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Kata Pengguna Portal Uang</h2>
            <p className="text-sm text-slate-500 mt-2">Hanya ulasan asli dari pengguna terdaftar yang sudah ditinjau admin yang ditampilkan.</p>
          </div>
          {reviewCount > 0 && (
            <div className="max-w-xl mx-auto mb-6">
              <RatingDistribution distribution={reviewDistribution} count={reviewCount} average={reviewAverage} />
            </div>
          )}
          {reviews.length === 0 ? (
            <div className="p-5 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-600">Belum ada ulasan yang disetujui. Pengguna terdaftar dapat mengirim ulasan melalui halaman Profil.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {reviews.map((r: any) => (
                <article key={r.id} className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-2">
                  <div className="flex gap-0.5 text-amber-400" aria-hidden="true">{[...Array(5)].map((_, i) => <Star key={i} className={`w-4 h-4 ${i < Math.min(5, Math.max(0, Number(r.rating) || 0)) ? "fill-amber-400" : "text-slate-300"}`} />)}</div>
                <span className="sr-only">Rating {Math.min(5, Math.max(0, Number(r.rating) || 0))} dari 5: </span>
                  <p className="text-sm text-slate-700 leading-relaxed break-words">{r.text}</p>
                  <div className="text-xs font-bold text-slate-900">{r.name}</div>
                  {Number.isFinite(new Date(r.createdAt).getTime()) && <div className="text-xs text-slate-600">{new Date(r.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</div>}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6. FINAL CONVERSION BANNER (COBALT GRADIENT) */}
      <section aria-labelledby="final-cta-heading" className="py-8 md:py-10 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-gradient-to-br from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] p-6 sm:p-12 text-center text-white shadow-xl shadow-blue-900/15">
            <h2 id="final-cta-heading" className="text-2xl sm:text-4xl font-extrabold tracking-tight mb-3">
              Siap memegang kendali atas keuanganmu?
            </h2>
            <p className="text-blue-100 text-sm sm:text-base mb-7 max-w-xl mx-auto">
              Daftar dalam 60 detik, hubungkan bot Telegram, lalu kelola anggaranmu dengan lebih rapi dan otomatis.
            </p>

            <div className="flex justify-center mb-6">
              <Link
                to="/register"
                className="w-full sm:w-auto max-w-md min-h-[52px] px-5 sm:px-8 py-3 bg-white hover:bg-blue-50 active:bg-blue-100 text-[#1E3A8A] font-bold rounded-xl text-[15px] sm:text-base leading-snug text-center inline-flex items-center justify-center gap-2 transition-colors shadow-lg touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#1D4ED8]"
              >
                <Zap className="w-4 h-4 shrink-0 text-[#2563EB]" aria-hidden="true" focusable="false" />
                <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Uji Coba 24 Jam</span>
                <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-xs font-medium text-blue-100">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-hidden="true" focusable="false" /> Uji Coba Gratis 24 Jam
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-hidden="true" focusable="false" /> Tanpa Kartu Kredit
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-hidden="true" focusable="false" /> Unduh datamu kapan saja
              </span>
            </div>
          </div>
        </div>
      </section>
    </LandingLayout>
  );
}
