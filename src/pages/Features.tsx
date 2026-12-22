import React from "react";
import { Link } from "react-router-dom";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { useLanguage } from "../i18n";
import { SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from "../utils/subscription";
import {
  Wallet,
  PieChart,
  Bell,
  BrainCircuit,
  Camera,
  Calendar,
  TrendingUp,
  Coins,
  ArrowRight,
} from "lucide-react";

// CTA trial ikut pricing admin realtime, sama seperti Home/RunningText.
// Sebelumnya halaman ini mengunci janji "gratis 24 jam" walau admin
// mengubah durasi, memberi harga, menonaktifkan, atau kuota trial habis.
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const base = code >= 0x0e50 ? 0x0e50 : code >= 0x09e6 ? 0x09e6 : code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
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
const isExplicitFalse = (value: unknown): boolean => {
  if (value === false || value === 0) return true;
  if (typeof value !== "string") return false;
  return /^(?:false|0+|tidak(?:[-_ ]?aktif)?|non[-_ ]?aktif|disabled?|off|mati|habis|sold[-_ ]?out)$/i
    .test(value.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim());
};
const trialDurationLabel = (en: boolean): string | null => {
  const trial = SUBSCRIPTION_PLANS.find((plan) =>
    String(plan?.id || "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "")
      .trim().toLowerCase().replace(/[\s-]+/g, "_") === "free_trial");
  if (!trial || asFinite(trial.price) !== 0) return null;
  if (isExplicitFalse(trial.isActive) || isExplicitFalse(trial.available)) return null;
  const remaining = asFinite(trial.remainingQuota);
  if (remaining !== null && remaining < 1) return null;
  const hoursRaw = asFinite(trial.durationHours);
  const daysRaw = asFinite(trial.durationDays);
  const hours = hoursRaw !== null && hoursRaw > 0 ? hoursRaw
    : daysRaw !== null && daysRaw > 0 ? daysRaw * 24 : null;
  if (hours === null || hours > 3650 * 24) return null;
  if (hours < 1 || !Number.isInteger(hours)) {
    const minutes = Math.max(1, Math.round(hours * 60));
    return en ? `${minutes} minutes` : `${minutes} menit`;
  }
  if (hours !== 24 && hours % 24 === 0) {
    const days = hours / 24;
    return en ? `${days} days` : `${days} hari`;
  }
  return en ? `${hours} hours` : `${hours} jam`;
};

export default function Features() {
  const { settings } = useGlobalSettings();
  const { lang } = useLanguage();
  const en = lang === "en";
  useSubscriptionPlansVersion(); // CTA trial ikut pricing realtime admin
  const trialLabel = trialDurationLabel(en);

  const featureItems = [
    {
      num: "01",
      icon: Wallet,
      iconStyle: "bg-blue-50 text-[#2563EB] border-blue-100",
      title: en ? "Expense Tracker & Planned Monthly Budget" : "Pencatat Pengeluaran dan Anggaran Bulanan Terencana",
      desc: en ? "Every rupiah has a job. Allocate income to spending, bills, savings, and investments until nothing is left unplanned." : "Setiap rupiah punya tugas. Alokasikan pendapatan kamu ke pos pengeluaran, tagihan, tabungan, dan investasi hingga tersisa nol.",
    },
    {
      num: "02",
      icon: Camera,
      iconStyle: "bg-blue-50 text-[#1D4ED8] border-blue-100",
      title: en ? "Full Telegram Bot & Receipt Photos" : "Bot Telegram Lengkap dan Foto Struk",
      desc: en ? "Access summaries, budgets, bills, savings, and the AI Advisor from Telegram. Record a transaction just by sending a receipt photo." : "Akses ringkasan, anggaran, tagihan, tabungan, hingga Penasihat AI dari Telegram. Catat transaksi cukup dengan mengirim foto struk.",
    },
    {
      num: "03",
      icon: BrainCircuit,
      iconStyle: "bg-blue-50 text-[#2563EB] border-blue-200",
      title: en ? "AI Financial Advisor" : "Penasihat Keuangan AI",
      desc: en ? "Financial health score analysis, spending-leak detection, and debt payoff strategies: smallest balance first vs highest interest first." : "Analisis skor kesehatan keuangan, deteksi kebocoran pengeluaran, dan strategi pelunasan utang Lunasi Terkecil Dulu vs Lunasi Bunga Terbesar Dulu.",
    },
    {
      num: "04",
      icon: PieChart,
      iconStyle: "bg-blue-50 text-[#1D4ED8] border-blue-200",
      title: en ? "Cash Flow Reports & Visuals" : "Laporan Arus Kas & Visualisasi",
      desc: en ? "Track net worth growth, monthly cash flow, and savings-goal progress with clean charts and PDF/spreadsheet downloads." : "Pantau pertumbuhan Kekayaan Bersih, arus kas bulanan, dan progres tabungan untuk tujuanmu dengan grafik bersih dan unduh PDF/file tabel.",
    },
    {
      num: "05",
      icon: Calendar,
      iconStyle: "bg-blue-50 text-[#2563EB] border-blue-100",
      title: en ? "Bill Calendar & Mark-Paid" : "Kalender Tagihan dan Tandai Lunas",
      desc: en ? "See every recurring bill due date in one calendar, with a mark-paid button that updates your account balance." : "Lihat jatuh tempo semua tagihan rutin dalam satu kalender, lengkap dengan tombol tandai lunas yang langsung mengurangi saldo rekening.",
    },
    {
      num: "06",
      icon: TrendingUp,
      iconStyle: "bg-blue-50 text-[#1D4ED8] border-blue-100",
      title: en ? "Investment Portfolio & Net Worth" : "Portofolio Investasi & Kekayaan Bersih",
      desc: en ? "Record stocks, gold, mutual funds, and bonds with market price updates and monthly net-worth history." : "Catat aset saham, emas, reksadana, dan obligasi dengan pembaruan harga pasar serta histori kekayaan bersih bulanan.",
    },
    {
      num: "07",
      icon: Coins,
      iconStyle: "bg-blue-50 text-[#2563EB] border-blue-200",
      title: en ? "Payday Split Automation" : "Otomasi Pembagian Gajian",
      desc: en ? "Create automatic payday split rules by percentage or fixed amount and run them in one click." : "Buat aturan pembagian gaji otomatis berdasarkan persentase atau nominal tetap dan eksekusi hanya dalam satu klik.",
    },
    {
      num: "08",
      icon: Bell,
      iconStyle: "bg-blue-50 text-[#1D4ED8] border-blue-200",
      title: en ? "Daily & Due-Date Reminders" : "Pengingat Harian & Jatuh Tempo",
      desc: en ? "Get daily reminders and bill due-date notifications in Telegram on the Jakarta-time schedule you choose." : "Terima daftar pengingat harian dan notifikasi tagihan jatuh tempo langsung di Telegram sesuai jadwal WIB yang kamu pilih.",
    },
  ];

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center mb-12">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            {en ? "Complete Feature Ecosystem" : "Ekosistem Fitur Lengkap"}
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight mb-4 break-words [overflow-wrap:anywhere]">
            {en ? `${settings.appName} Features` : `Fitur Lengkap ${settings.appName}`}
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            {en ? "One platform to plan budgets, track receipt transactions, manage bills, and grow your net worth." : "Satu platform terpadu untuk merencanakan anggaran, melacak transaksi dari struk, mengelola tagihan, dan menumbuhkan kekayaan bersih."}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {featureItems.map((item) => {
            const IconComp = item.icon;
            return (
              <Link
                key={item.num}
                to="/register?plan=free_trial"
                aria-label={en ? `${item.title}: start the free trial` : `${item.title}: mulai uji coba gratis`}
                className="block bg-white border border-slate-200/80 p-6 sm:p-7 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 hover:shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <div className="flex items-center justify-between mb-5">
                  <div className={`w-12 h-12 rounded-xl border flex items-center justify-center ${item.iconStyle}`} aria-hidden="true">
                    <IconComp className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-500" aria-hidden="true">{item.num}.</span>
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 mb-2 break-words">{item.title}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
              </Link>
            );
          })}
        </div>

        <div className="mt-12 text-center">
          <Link
            to="/register?plan=free_trial"
            className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 px-7 py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 text-white text-center font-semibold rounded-xl text-sm sm:text-base transition-colors shadow-sm shadow-blue-600/20"
          >
            <span>{trialLabel
              ? (en ? `Try All Features Free for ${trialLabel}` : `Coba Semua Fitur Gratis ${trialLabel}`)
              : (en ? "Start Using All Features" : "Mulai Pakai Semua Fitur")}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </LandingLayout>
  );
}
