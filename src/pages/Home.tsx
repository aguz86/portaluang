import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { safeParseJson } from "../utils/safeFetch";
import { parseRpInput } from "../utils/format";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { BannerSlider } from "../components/BannerSlider";
import { RunningText } from "../components/RunningText";
import { RatingDistribution, RatingDistributionData } from "../components/RatingDistribution";
import { useSiteSettings, clampHeroTypingSpeed } from "../hooks/useSiteSettings";
import { SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from "../utils/subscription";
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
  const tokenize = (text: string) =>
    text.trim().match(/spreadsheet rumit|aplikasi berat penuh iklan|laporan keuanganmu|\S+/gi) || [];
  const words: HeroWord[] = [
    ...tokenize(title1).map((text): HeroWord => ({
      text,
      tone: /^spreadsheet rumit[.,!?]*$/i.test(text)
        ? "green"
        : /^aplikasi berat penuh iklan[.,!?]*$/i.test(text)
          ? "red"
          : "plain",
      line: 1,
    })),
    ...tokenize(title2Prefix).map((text): HeroWord => ({ text, tone: "plain", line: 2 })),
    // Nama aplikasi satu teks utuh: satu kotak highlight, bukan per kata.
    ...(appName.trim() ? [{ text: `${appName.trim()}.`, tone: "blue" as const, line: 2 as const }] : []),
  ];
  const [visibleCount, setVisibleCount] = useState(0);
  const speed = clampHeroTypingSpeed(speedMs);

  // Efek ketik kata demi kata mulai segera dan selalu jalan (kecepatan
  // diatur admin di Pengaturan Situs, berlaku live lewat polling).
  useEffect(() => {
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

  const fullText = `${title1} ${title2Prefix}${appName}.`;
  return (
    <span aria-label={fullText}>
      <span aria-hidden="true">
        {words.map((word, index) => {
          const visible = index < visibleCount;
          const isCurrent = index === Math.max(0, visibleCount - 1);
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
              {index > 0 && word.line !== words[index - 1].line ? <br /> : index > 0 ? " " : null}
              <span
                className={
                  isHighlight
                    ? // Padding vertikal sangat tipis (0.02em) + line-height
                      // 1.38 di h1: celah antarbaris 0.38em, jadi latar
                      // highlight punya napas jelas dan tidak bertumpuk;
                      // clone agar potongan highlight yang wrap tetap
                      // berpadding di tiap baris.
                      "rounded-[0.18em] px-[0.14em] py-[0.02em] [box-decoration-break:clone] [-webkit-box-decoration-break:clone]" +
                      // Nama aplikasi satu kotak utuh: jangan terbelah
                      // "Portal / Uang." antarbaris di lebar tablet.
                      (word.tone === "blue" ? " whitespace-nowrap" : "")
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
    </span>
  );
}

// Payload publik parsial/rusak tidak boleh meng-crash landing: angka hanya
// finite, teks hanya string, boolean sukses hanya true persis.
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const base = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
// Number() mentah menerima hex ("0x10"=16), array ([5]=5), notasi
// ilmiah raksasa, dan membaca grup "49.000" sebagai 49; fullwidth
// jadi NaN. Hanya angka finite / string desimal-grup sah yang lolos.
const asFinite = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const t = foldDigits(value.normalize("NFKC")).replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) {
    const n = Number(t.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) {
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(t)) return null;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
// Boolean admin bentuk kata/angka: "false"/"0"/"nonaktif" dulu lolos
// cek === false sehingga klaim trial tetap tampil walau dimatikan.
const isExplicitFalse = (value: unknown): boolean => {
  if (value === false || value === 0) return true;
  if (typeof value !== "string") return false;
  return /^(?:false|0+|tidak(?:[-_ ]?aktif)?|non[-_ ]?aktif|disabled?|off|mati|habis|sold[-_ ]?out)$/i
    .test(value.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim());
};
const cleanText = (value: unknown, max: number): string =>
  typeof value === "string"
    ? [...value.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF\u202A-\u202E\u2066-\u2069]/g, "").trim()].slice(0, max).join("")
    : "";
// Tanggal mustahil (2026-02-31) dulu rollover Date.parse jadi 3 Mar.
const validReviewDate = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!m) return Number.isNaN(Date.parse(value)) ? "" : value;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? value : "";
};
const storageGet = (key: string): string | null => {
  try { return sessionStorage.getItem(key); } catch { return null; }
};
const storageSet = (key: string, value: string) => {
  try { sessionStorage.setItem(key, value); } catch { /* mode privat: abaikan */ }
};
const fetchJsonTimeout = async (url: string): Promise<any> => {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) return null;
    return await safeParseJson(res);
  } finally {
    window.clearTimeout(timer);
  }
};
// Klaim uji coba di bawah hero ikut data admin realtime (sama seperti strip
// berjalan v13): trial nonaktif/berharga/kuota habis -> CTA netral, tidak
// menjanjikan "gratis 24 jam" yang tidak ada. Hero sendiri dikunci Sam,
// tidak disentuh lane ini.
const trialDurationLabel = (): string | null => {
  const trial = SUBSCRIPTION_PLANS.find((plan) => plan.id === "free_trial");
  if (!trial || asFinite(trial.price) !== 0) return null;
  if (isExplicitFalse(trial.isActive) || isExplicitFalse(trial.available)) return null;
  const remaining = asFinite(trial.remainingQuota);
  if (remaining !== null && remaining < 1) return null;
  const hoursRaw = asFinite(trial.durationHours);
  const daysRaw = asFinite(trial.durationDays);
  const hours = hoursRaw !== null && hoursRaw > 0 ? hoursRaw
    : daysRaw !== null && daysRaw > 0 ? daysRaw * 24 : null;
  if (hours === null) return null;
  // Durasi <1 jam dulu dibulatkan jadi "0 jam"/"1 jam" yang salah.
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} menit`;
  const rounded = Math.round(hours);
  return rounded !== 24 && rounded % 24 === 0 ? `${rounded / 24} hari` : `${rounded} jam`;
};

export default function Home() {
  const { settings } = useGlobalSettings();
  const [userCount, setUserCount] = useState<number | null>(() => {
    const cached = asFinite(storageGet('pu_user_count'));
    return cached !== null && cached > 0 ? Math.floor(cached) : null;
  });
  useSubscriptionPlansVersion(); // CTA bawah hero ikut pricing realtime admin
  const trialLabel = trialDurationLabel();
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewAverage, setReviewAverage] = useState<number>(0);
  const [reviewCount, setReviewCount] = useState<number>(0);
  const [reviewDistribution, setReviewDistribution] = useState<RatingDistributionData>({});

  useEffect(() => {
    let seq = 0;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      const mySeq = ++seq;
      fetchJsonTimeout("/api/stats/user-count").then((data) => {
        if (mySeq !== seq) return;
        const count = asFinite(data?.count);
        if (data?.success === true && count !== null && count >= 0) {
          setUserCount(Math.floor(count));
          storageSet('pu_user_count', String(Math.floor(count)));
        }
      }).catch(() => {});
      fetchJsonTimeout("/api/reviews").then((data) => {
        if (mySeq !== seq || data?.success !== true) return;
        const rows = Array.isArray(data.reviews) ? data.reviews : [];
        const seenIds = new Set<string>();
        setReviews(rows.filter((r: any) => r && typeof r === "object" && !Array.isArray(r)
          && cleanText(r.text, 1000) && cleanText(r.name, 100)).slice(0, 60).map((r: any, i: number) => {
          // Id dobel dari payload korup = key React bentrok; teks/nama
          // raksasa + bidi dibersihkan sebelum render.
          let id = cleanText(typeof r.id === "number" ? String(r.id) : r.id, 100) || `review-${i}`;
          if (seenIds.has(id)) id = `${id}-${i}`;
          seenIds.add(id);
          return {
            id,
            text: cleanText(r.text, 1000),
            name: cleanText(r.name, 100),
            rating: Math.min(5, Math.max(0, Math.round(asFinite(r.rating) ?? 0))),
            createdAt: validReviewDate(r.createdAt),
          };
        }));
        const average = asFinite(data.average);
        setReviewAverage(average !== null ? Math.min(5, Math.max(0, average)) : 0);
        const count = asFinite(data.count);
        setReviewCount(count !== null && count > 0 ? Math.floor(count) : 0);
        setReviewDistribution(data.distribution && typeof data.distribution === "object" && !Array.isArray(data.distribution) ? data.distribution : {});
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
    // Tempelan "5,5jt"/"50rb"/"Rp5.000.000,00"/digit fullwidth dulu
    // digitnya digabung mentah (55 / 500.000.000 / kosong). Parser
    // nominal bersama (format v46) membaca satuan + sen dengan benar.
    if (!e.target.value.trim()) {
      setInputIncomeText("");
      setMonthlyIncome(0);
      return;
    }
    const numValue = Math.min(Math.max(parseRpInput(e.target.value), 0), 1000000000);
    setMonthlyIncome(numValue);
    setInputIncomeText(numValue ? numValue.toLocaleString("id-ID") : "");
  };

  const handlePresetIncome = (amount: number) => {
    setMonthlyIncome(amount);
    setInputIncomeText(amount.toLocaleString("id-ID"));
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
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
      <section className="pt-10 pb-14 md:pt-16 md:pb-20 border-b border-slate-200/80 bg-gradient-to-b from-white to-[#F4F7FC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          {/* Plain inline trust strip (no floating pill badge) */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm font-medium text-slate-600 mb-5">
            {reviewCount > 0 ? (<>
              <div className="flex items-center gap-0.5 text-amber-500">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className={`w-3.5 h-3.5 ${i < Math.round(reviewAverage) ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
                ))}
              </div>
              <span className="font-bold text-slate-900">{reviewAverage.toLocaleString("id-ID")}/5 dari {reviewCount} ulasan pengguna</span>
            </>) : <span>Ulasan asli pengguna akan tampil di sini setelah ditinjau admin</span>}
            <span className="text-slate-300">&bull;</span>
            <span>{userCount === null ? "…" : userCount.toLocaleString("id-ID")} pengguna terdaftar</span>
          </div>

          <h1
            className="font-display font-extrabold text-slate-900 tracking-[-0.01em] leading-[1.38] max-w-5xl mx-auto mb-5"
            style={{
              // Sam 13:49 WIB: "kok makin gede & berantakan, tau line
              // spacing ga sih". Font diturunkan lagi (360px ≈ 20px,
              // desktop mentok 2rem/32px) dan line-height dinaikkan
              // ke 1.38 agar antarbaris bernapas; max-w-5xl membuat
              // desktop dua baris seimbang, bukan "Portal Uang." yatim
              // di baris ketiga. Tracking dilonggarkan dari -0.025em.
              fontSize: "clamp(1.25rem, 0.78rem + 1.9vw, 2rem)",
              fontFamily: settings.heroFont || undefined,
            }}
          >
            <TypedHeroTitle title1={heroTitle1} title2Prefix={heroTitle2Prefix} appName={settings.appName} speedMs={siteSettings.heroTypingSpeedMs} />
          </h1>

          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed mb-8">
            Cegah anggaran bocor dengan <strong className="text-slate-900 font-semibold">Anggaran Semua Uang Ada Tugasnya</strong>, catat transaksi lewat <strong className="text-slate-900 font-semibold">Foto Struk Telegram</strong>, lalu pantau kekayaan bersihmu dari satu halaman yang ringan.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-md mx-auto mb-5">
            <Link
              to="/register"
              className="w-full sm:w-auto flex-1 px-6 py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-md shadow-blue-600/20 whitespace-nowrap"
            >
              <Zap className="w-4 h-4" />
              <span>Mulai Uji Coba 24 Jam</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#calculator"
              className="w-full sm:w-auto px-5 py-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Calculator className="w-4 h-4 text-[#2563EB]" />
              <span>Simulasi Penghematan</span>
            </a>
          </div>

          <p className="text-xs text-slate-500 font-medium mb-10">
            Siap dalam 60 detik &bull; Uji coba gratis 24 jam &bull; Tanpa Kartu Kredit
          </p>

          {/* 4-Card Trust Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-left max-w-5xl mx-auto">
            {[
              { icon: ShieldCheck, color: "bg-emerald-50 text-emerald-600", title: "100% Bebas Iklan", sub: "Privasi terenkripsi" },
              { icon: Smartphone, color: "bg-blue-50 text-[#2563EB]", title: "Bot Telegram + Struk", sub: "Foto struk tercatat otomatis" },
              { icon: Target, color: "bg-indigo-50 text-indigo-600", title: "Anggaran Terencana", sub: "Alokasi terencana" },
              { icon: Bot, color: "bg-sky-50 text-sky-600", title: "Penasihat Keuangan AI", sub: "Deteksi pengeluaran bocor" },
            ].map((item, idx) => {
              const IconComp = item.icon;
              return (
                <div
                  key={idx}
                  className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex items-center gap-3"
                >
                  <div className={`w-9 h-9 rounded-xl ${item.color} flex items-center justify-center shrink-0`}>
                    <IconComp className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{item.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="bg-[#F4F7FC] px-4 pt-5 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <BannerSlider placement="landing" />
        </div>
      </section>

      {/* 2. INTERACTIVE SAVINGS & PAYDAY SIMULATOR */}
      <section id="calculator" className="py-12 md:py-16 border-b border-slate-200/80 bg-[#F4F7FC]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="p-5 sm:p-8 rounded-3xl bg-white border border-slate-200/80 shadow-[0_6px_28px_rgba(15,23,42,0.05)]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-5 border-b border-slate-100">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] flex items-center gap-1.5 mb-1">
                  <Calculator className="w-3.5 h-3.5" /> Simulasi Keuangan
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Hitung potensi hemat dan pembagian gajimu
                </h2>
              </div>
              <Link
                to="/register"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-xs sm:text-sm self-start md:self-center shrink-0 transition-colors whitespace-nowrap"
              >
                <span>Mulai Atur Sekarang</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Controls */}
              <div className="lg:col-span-5 bg-slate-50/80 p-4 sm:p-5 rounded-2xl border border-slate-200/80 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Pemasukan bulananmu
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#2563EB] font-bold text-sm sm:text-base">
                      Rp
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={inputIncomeText}
                      onChange={handleCustomIncomeChange}
                      placeholder="Contoh: 10.000.000"
                      maxLength={32}
                      autoComplete="off"
                      className="w-full pl-11 pr-3 py-2.5 bg-white border border-slate-200 focus:border-[#2563EB] rounded-xl text-base sm:text-lg font-extrabold text-slate-900 tabular-nums focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <span className="text-[11px] text-slate-500 font-semibold block mb-1.5">Pilihan Cepat:</span>
                  <div className="grid grid-cols-3 gap-1.5">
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
                        onClick={() => handlePresetIncome(preset.val)}
                        className={`py-2 px-2 rounded-xl text-xs font-bold text-center transition-colors min-h-[36px] ${
                          monthlyIncome === preset.val
                            ? "bg-[#2563EB] text-white shadow-sm"
                            : "bg-white hover:bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        Rp {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 mb-1.5">
                    <span>Penggeser cepat</span>
                    <span className="text-[#2563EB] font-semibold">Maks Rp 100 Jt</span>
                  </div>
                  <input
                    type="range"
                    min={1000000}
                    max={100000000}
                    step={500000}
                    value={Math.min(Math.max(monthlyIncome, 1000000), 100000000)}
                    onChange={handleSliderChange}
                    className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#2563EB]"
                  />
                </div>
              </div>

              {/* Right Outputs */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                    <div className="text-xs text-emerald-700 font-semibold">Potensi hemat per bulan (sekitar 18%)</div>
                    <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 tabular-nums mt-1">
                      + Rp {estimatedSavingsMonth.toLocaleString("id-ID")}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200">
                    <div className="text-xs text-[#1D4ED8] font-semibold">Tabungan tambahan per tahun</div>
                    <div className="text-xl sm:text-2xl font-extrabold text-[#2563EB] tabular-nums mt-1">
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
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Total: Rp {monthlyIncome.toLocaleString("id-ID")}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <div className="text-[11px] text-slate-500 font-semibold">50% Kebutuhan Pokok</div>
                      <div className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                        Rp {needsAmount.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <div className="text-[11px] text-slate-500 font-semibold">30% Keinginan</div>
                      <div className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                        Rp {wantsAmount.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[11px] text-emerald-700 font-semibold">20% Tabungan &amp; Aset</div>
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
      <section id="features" className="py-12 md:py-16 bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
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
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#2563EB] hover:text-[#1D4ED8] self-start sm:self-auto"
            >
              <span>Lihat semua fitur</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {capabilities.map((feat) => {
              const IconComp = feat.icon;
              return (
                <div
                  key={feat.num}
                  className={`${feat.span} p-5 sm:p-6 rounded-2xl bg-[#F4F7FC]/60 border border-slate-200/80 hover:border-blue-300 transition-colors flex flex-col justify-between`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${feat.accent}`}>
                        <IconComp className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-400">{feat.num}.</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 mb-1.5">{feat.title}</h3>
                    <p className="text-slate-600 text-xs sm:text-sm leading-relaxed">{feat.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. COMPARISON TABLE */}
      <section id="comparison" className="py-12 md:py-16 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-8">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">
              Perbandingan Transparan
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Mengapa Beralih ke {settings.appName}?
            </h2>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_16px_rgba(15,23,42,0.04)] mb-8">
            <table className="w-full text-left border-collapse min-w-[600px]">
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
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-sm transition-colors shadow-sm shadow-blue-600/20"
            >
              <span>{trialLabel ? `Coba gratis sekarang selama ${trialLabel}` : "Mulai sekarang"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. REAL USER REVIEWS (admin-moderated, realtime) */}
      <section className="py-12 md:py-16 bg-[#F4F7FC] border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-8">
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5">Ulasan Pengguna</div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Kata Pengguna Portal Uang</h2>
            <p className="text-sm text-slate-500 mt-2">Hanya ulasan asli dari pengguna terdaftar yang sudah ditinjau admin yang ditampilkan.</p>
          </div>
          <div className="max-w-xl mx-auto mb-6">
            <RatingDistribution distribution={reviewDistribution} count={reviewCount} average={reviewAverage} />
          </div>
          {reviews.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-500">Belum ada ulasan yang disetujui. Pengguna terdaftar dapat mengirim ulasan melalui halaman Profil.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {reviews.map((r: any) => (
                <article key={r.id} className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-2">
                  <div className="flex gap-0.5 text-amber-400">{[...Array(5)].map((_, i) => <Star key={i} className={`w-4 h-4 ${i < r.rating ? "fill-amber-400" : "text-slate-300"}`} />)}</div>
                  <p className="text-sm text-slate-700 leading-relaxed break-words">{r.text}</p>
                  <div className="text-xs font-bold text-slate-900">{r.name}</div>
                  <div className="text-[11px] text-slate-400">{new Date(r.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6. FINAL CONVERSION BANNER (COBALT GRADIENT) */}
      <section className="py-12 md:py-16 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-gradient-to-br from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] p-8 sm:p-12 text-center text-white shadow-xl shadow-blue-900/15">
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight mb-3">
              Siap memegang kendali atas keuanganmu?
            </h2>
            <p className="text-blue-100 text-sm sm:text-base mb-7 max-w-xl mx-auto">
              Daftar dalam 60 detik, hubungkan bot Telegram, lalu kelola anggaranmu dengan lebih rapi dan otomatis.
            </p>

            <div className="flex justify-center mb-6">
              <Link
                to="/register"
                className="px-8 py-3.5 bg-white hover:bg-blue-50 text-[#1E3A8A] font-bold rounded-xl text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors shadow-lg whitespace-nowrap"
              >
                <Zap className="w-4 h-4 text-[#2563EB]" />
                <span>{trialLabel ? `Mulai Uji Coba ${trialLabel}` : "Mulai Sekarang"}</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-blue-100">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" /> {trialLabel ? `Uji Coba Gratis ${trialLabel}` : "Daftar tanpa kartu kredit"}
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" /> Tanpa Kartu Kredit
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
