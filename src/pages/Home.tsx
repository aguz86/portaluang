import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { safeParseJson } from "../utils/safeFetch";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { BannerSlider } from "../components/BannerSlider";
import { RunningText } from "../components/RunningText";
import { RatingDistribution, RatingDistributionData } from "../components/RatingDistribution";
import { useSiteSettings, clampHeroTypingSpeed } from "../hooks/useSiteSettings";
import { saveSelectedPlan } from "../utils/subscription";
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
        }, 4200);
      }
    };
    timer = window.setTimeout(tick, 120);
    return () => window.clearTimeout(timer);
    // Restart only when the headline text or admin speed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title1, title2Prefix, appName, speed]);

  const fullText = `${title1} ${title2Prefix}${appName.trim() || "Portal Uang"}.`;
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
    <span aria-label={fullText}>
      <span aria-hidden="true">
        {visibleCount === 0 && <span className="hero-type-cursor" aria-hidden="true" />}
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
          // tint terang untuk highlight, abu sedang untuk kata polos.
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
                      // inline-block + leading 1.12 + padding vertikal
                      // 0.09em: tinggi kotak ≈1,30em, leading h1 1.5
                      // menyisakan celah bersih ≈0,20em antar-kotak.
                      // Atomik seperti nowrap (frasa pindah baris utuh),
                      // tapi max-w-full + overflow-wrap anywhere: frasa
                      // yang lebih lebar dari baris (280px, judul/appName
                      // custom panjang) wrap di dalam kotaknya sendiri,
                      // tidak overflow keluar layar (v4: 280px ID
                      // scrollWidth 288, kotak merah keluar 8px).
                      "inline-block max-w-full align-baseline rounded-[0.18em] px-[0.13em] py-[0.09em] leading-[1.12] [overflow-wrap:anywhere]"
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
      desc: "Tentukan tujuan setiap rupiah penghasilanmu untuk kebutuhan, tagihan, tabungan untuk tujuanmu, dan investasi sebelum bulan dimulai.",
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
      title: "Kalender tagihan rutin",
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
      title: "Portofolio dan kekayaan bersih",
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
      <section className="pt-8 pb-12 md:pt-16 md:pb-20 border-b border-slate-200/80 bg-gradient-to-b from-white to-[#F4F7FC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          {/* Plain inline trust strip (no floating pill badge) */}
          {/* Lapis 9: di layar sempit strip kepercayaan bertumpuk
              rapi (bintang+rating satu grup, jumlah pengguna baris
              sendiri) — bullet tidak lagi yatim di ujung baris dan
              teks tidak pecah di tengah frasa. */}
          <div className="flex flex-col min-[420px]:flex-row flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium text-slate-600 mb-4 sm:mb-5 px-1">
            {reviewCount > 0 ? (
              <span className="inline-flex items-center justify-center gap-1.5 max-w-full">
                <span className="flex items-center gap-0.5 text-amber-500 shrink-0" aria-hidden="true">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className={`w-3.5 h-3.5 ${i < Math.round(reviewAverage) ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
                  ))}
                </span>
                <span className="font-bold text-slate-900 leading-snug [text-wrap:balance]">{reviewAverage.toLocaleString("id-ID")}/5 dari {reviewCount} ulasan pengguna</span>
              </span>
            ) : null}
            {reviewCount > 0 && <span className="hidden min-[420px]:inline text-slate-300" aria-hidden="true">&bull;</span>}
            <span className="whitespace-nowrap">{userCount === null ? "…" : userCount.toLocaleString("id-ID")} pengguna terdaftar</span>
          </div>

          <h1
            className="font-display font-extrabold text-slate-900 tracking-[-0.01em] leading-[1.5] [text-wrap:pretty] [overflow-wrap:break-word] px-[0.2em] max-w-4xl mx-auto mb-4 sm:mb-5"
            style={{
              // Sam 13:49 WIB: "kok makin gede & berantakan, tau line
              // spacing ga sih"; 13:56 WIB: "font ini kecilin dikit
              // tombolnya ga mobile friendly". Lapis 6: font
              // diturunkan sedikit lagi dari v5 (360px 16 -> 15px,
              // 768px 23 -> 21,2px, desktop mentok 26 -> 24px;
              // lantai 0.9375rem/15px agar tidak kekecilan) dan
              // line-height 1.5; yang membuat antarbaris benar-benar
              // bernapas adalah kotak highlight inline-block
              // leading 1.12 di TypedHeroTitle (celah antar-kotak
              // v4 terukur cuma ±1px). max-w-4xl + px 0.2em: desktop
              // tidak memenuhi tepi, kursor punya ruang utuh, layar
              // 280px tidak kehilangan lebar; text-wrap pretty (bukan
              // balance: balance + inline-block memutus sesudah nbsp
              // dan membuat "Portal Uang." yatim di 360px, terukur).
              fontSize: "clamp(0.9375rem, 0.58rem + 1.55vw, 1.5rem)",
              fontFamily: settings.heroFont || undefined,
            }}
          >
            <TypedHeroTitle title1={heroTitle1} title2Prefix={heroTitle2Prefix} appName={settings.appName} speedMs={siteSettings.heroTypingSpeedMs} />
          </h1>

          {/* Subtitle tetap di bawah ukuran headline di semua lebar
              sesudah h1 lapis 6 turun (15px mobile). */}
          <p className="text-[13px] sm:text-[15px] text-slate-600 max-w-2xl mx-auto leading-relaxed mb-6 sm:mb-8 px-1 sm:px-0">
            Cegah anggaran bocor dengan <strong className="text-slate-900 font-semibold">Anggaran Semua Uang Ada Tugasnya</strong>, catat transaksi lewat <strong className="text-slate-900 font-semibold">Foto Struk Telegram</strong>, lalu pantau kekayaan bersihmu dari satu halaman yang ringan.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch justify-center gap-3 sm:gap-3.5 w-full max-w-md sm:max-w-xl mx-auto mb-5">
            <Link
              to="/register"
              className="w-full sm:flex-1 min-h-[52px] px-4 sm:px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-sm min-[360px]:text-[15px] sm:text-base leading-snug text-center flex items-center justify-center gap-1.5 sm:gap-2 transition-colors shadow-md shadow-blue-600/20 touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Uji Coba 24 Jam</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            <a
              href="#calculator"
              className="w-full sm:flex-1 min-h-[52px] px-4 sm:px-5 py-3 bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-200 text-slate-800 font-semibold rounded-xl text-sm min-[360px]:text-[15px] sm:text-base leading-snug text-center flex items-center justify-center gap-1.5 sm:gap-2 transition-colors touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <Calculator className="w-4 h-4 shrink-0 text-[#2563EB]" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Simulasi Penghematan</span>
            </a>
          </div>

          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs leading-snug text-slate-600 font-medium mb-7 sm:mb-10 px-1">
            <span className="whitespace-nowrap">Siap dalam 60 detik</span>
            <span className="hidden min-[420px]:inline" aria-hidden="true">&bull;</span>
            <span className="whitespace-nowrap">Uji coba gratis 24 jam</span>
            <span className="hidden min-[420px]:inline" aria-hidden="true">&bull;</span>
            <span className="whitespace-nowrap">Tanpa kartu kredit</span>
          </p>

          {/* 4-Card Trust Bar — lapis 13: auto-rows-fr menyamakan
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
          <ul className="grid grid-cols-2 lg:grid-cols-4 auto-rows-fr gap-2 min-[360px]:gap-2.5 sm:gap-3 text-center min-[480px]:text-left max-w-5xl mx-auto list-none p-0 m-0">
            {[
              { icon: ShieldCheck, color: "bg-emerald-50 text-emerald-600", title: "100% bebas iklan", sub: "Privasi terenkripsi", to: "/features" },
              { icon: Smartphone, color: "bg-blue-50 text-[#2563EB]", title: "Bot Telegram dan struk", sub: "Foto struk tercatat otomatis", to: "/features" },
              { icon: Target, color: "bg-indigo-50 text-indigo-600", title: "Anggaran terencana", sub: "Alokasi terencana", to: "/features" },
              { icon: Bot, color: "bg-sky-50 text-sky-600", title: "Penasihat keuangan AI", sub: "Deteksi pengeluaran bocor", to: "/features" },
            ].map((item, idx) => {
              const IconComp = item.icon;
              return (
                <li key={idx} className="h-full min-w-0">
                <Link
                  to={item.to}
                  aria-label={`${item.title}: lihat fitur`}
                  className="h-full px-2.5 py-3 min-[360px]:p-3 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col items-center justify-center gap-1.5 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-start min-[480px]:gap-2.5 sm:gap-3 transition hover:border-blue-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] min-[480px]:rounded-xl ${item.color} flex items-center justify-center shrink-0`} aria-hidden="true">
                    <IconComp className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 w-full min-[480px]:w-auto">
                    <div className="landing-card-text text-[12.5px] min-[360px]:text-[13px] sm:text-sm font-bold text-slate-900 leading-snug [overflow-wrap:break-word] [text-wrap:balance]">{item.title}</div>
                    <div className="landing-card-text text-[11.5px] min-[360px]:text-xs text-slate-600 leading-snug [overflow-wrap:break-word] [text-wrap:balance] mt-0.5">{item.sub}</div>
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
      <section id="calculator" className="py-8 md:py-10 border-b border-slate-200/80 bg-[#F4F7FC]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="p-4 sm:p-6 rounded-3xl bg-white border border-slate-200/80 shadow-[0_6px_28px_rgba(15,23,42,0.05)]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-5 border-b border-slate-100">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] flex items-center gap-1.5 mb-1">
                  <Calculator className="w-3.5 h-3.5" /> Simulasi Keuangan
                </div>
                <h2 className="text-lg leading-snug sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Hitung potensi hemat dan pembagian gajimu
                </h2>
              </div>
              <Link
                to="/register"
                className="inline-flex w-full md:w-auto min-h-[52px] items-center justify-center gap-2 px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-[15px] leading-snug text-center self-stretch md:self-center shrink-0 transition-colors touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Atur Sekarang</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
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
                      <PieChart className="w-4 h-4 text-[#2563EB]" />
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
      <section id="features" className="py-8 md:py-10 bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">
                Fitur utama
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Semua kebutuhan keuanganmu dalam satu tempat
              </h2>
            </div>
            <Link
              to="/features"
              className="inline-flex min-h-[48px] items-center gap-1 -ml-2 px-3 text-sm font-semibold text-[#2563EB] hover:text-[#1D4ED8] active:text-[#1E40AF] self-start sm:self-auto touch-manipulation select-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <span>Lihat semua fitur</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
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
                        <IconComp className="w-5 h-5" />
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
      <section id="comparison" className="py-8 md:py-10 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">
              Perbandingan transparan
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Mengapa Beralih ke {settings.appName}?
            </h2>
          </div>

          <p className="sm:hidden text-xs font-medium text-slate-500 mb-2">Geser tabel ke samping untuk melihat perbandingan lengkap</p>
          <div className="overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch] rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_16px_rgba(15,23,42,0.04)] mb-8">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="text-[13px] sm:text-sm">
                  <th scope="col" className="py-3.5 px-4 font-bold text-slate-700 bg-slate-100 w-1/4">Aspek</th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#2563EB] w-1/3">
                    {settings.appName}
                  </th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#15803D] w-1/4">Google Sheets / Excel</th>
                  <th scope="col" className="py-3.5 px-4 font-extrabold text-white bg-[#DC2626] w-1/4">Aplikasi Lain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {comparisonRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{row.feature}</td>
                    <td className="py-3.5 px-4 bg-blue-50/40 border-x border-blue-100 text-slate-800 font-medium">
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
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

          <div className="text-center">
            <Link
              to="/register"
              className="inline-flex w-full sm:w-auto max-w-md min-h-[52px] items-center justify-center gap-2 px-5 sm:px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] text-white font-semibold rounded-xl text-[15px] leading-snug text-center transition-colors shadow-sm shadow-blue-600/20 touch-manipulation select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">Coba gratis sekarang selama 24 jam</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. REAL USER REVIEWS (admin-moderated, realtime) */}
      <section className="py-8 md:py-10 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">Ulasan pengguna</div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Kata pengguna Portal Uang</h2>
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
                  <div className="flex gap-0.5 text-amber-400">{[...Array(5)].map((_, i) => <Star key={i} className={`w-4 h-4 ${i < Math.min(5, Math.max(0, Number(r.rating) || 0)) ? "fill-amber-400" : "text-slate-300"}`} />)}</div>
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
      <section className="py-8 md:py-10 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-gradient-to-br from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] p-6 sm:p-12 text-center text-white shadow-xl shadow-blue-900/15">
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight mb-3">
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
                <Zap className="w-4 h-4 shrink-0 text-[#2563EB]" />
                <span className="min-w-0 [overflow-wrap:anywhere]">Mulai Uji Coba 24 Jam</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-xs font-medium text-white">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" /> Uji Coba Gratis 24 Jam
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" /> Tanpa kartu kredit
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" /> Unduh datamu kapan saja
              </span>
            </div>
          </div>
        </div>
      </section>
    </LandingLayout>
  );
}
