import React from "react";
import { Link } from "react-router-dom";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { useLanguage } from "../i18n";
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

export default function Features() {
  const { settings } = useGlobalSettings();
  const { lang } = useLanguage();
  const en = lang === "en";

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
      iconStyle: "bg-emerald-50 text-emerald-600 border-emerald-100",
      title: en ? "Full Telegram Bot & Receipt Photos" : "Bot Telegram Lengkap dan Foto Struk",
      desc: en ? "Access summaries, budgets, bills, savings, and the AI Advisor from Telegram. Record a transaction just by sending a receipt photo." : "Akses ringkasan, anggaran, tagihan, tabungan, hingga Penasihat AI dari Telegram. Catat transaksi cukup dengan mengirim foto struk.",
    },
    {
      num: "03",
      icon: BrainCircuit,
      iconStyle: "bg-indigo-50 text-indigo-600 border-indigo-100",
      title: en ? "AI Financial Advisor" : "Penasihat Keuangan AI",
      desc: en ? "Financial health score analysis, spending-leak detection, and debt payoff strategies: smallest balance first vs highest interest first." : "Analisis skor kesehatan keuangan, deteksi kebocoran pengeluaran, dan strategi pelunasan utang Lunasi Terkecil Dulu vs Lunasi Bunga Terbesar Dulu.",
    },
    {
      num: "04",
      icon: PieChart,
      iconStyle: "bg-sky-50 text-sky-600 border-sky-100",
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
      iconStyle: "bg-emerald-50 text-emerald-600 border-emerald-100",
      title: en ? "Investment Portfolio & Net Worth" : "Portofolio Investasi & Kekayaan Bersih",
      desc: en ? "Record stocks, gold, mutual funds, and bonds with market price updates and monthly net-worth history." : "Catat aset saham, emas, reksadana, dan obligasi dengan pembaruan harga pasar serta histori kekayaan bersih bulanan.",
    },
    {
      num: "07",
      icon: Coins,
      iconStyle: "bg-indigo-50 text-indigo-600 border-indigo-100",
      title: en ? "Payday Split Automation" : "Otomasi Pembagian Gajian",
      desc: en ? "Create automatic payday split rules by percentage or fixed amount and run them in one click." : "Buat aturan pembagian gaji otomatis berdasarkan persentase atau nominal tetap dan eksekusi hanya dalam satu klik.",
    },
    {
      num: "08",
      icon: Bell,
      iconStyle: "bg-sky-50 text-sky-600 border-sky-100",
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
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight mb-4">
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
                  <div className={`w-12 h-12 rounded-xl border flex items-center justify-center ${item.iconStyle}`}>
                    <IconComp className="w-6 h-6" />
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-400">{item.num}.</span>
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-slate-900 mb-2">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
              </Link>
            );
          })}
        </div>

        <div className="mt-12 text-center">
          <Link
            to="/register?plan=free_trial"
            className="inline-flex min-h-11 items-center gap-2 px-7 py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-sm sm:text-base transition-colors shadow-sm shadow-blue-600/20"
          >
            <span>{en ? "Try All Features Free for 24 Hours" : "Coba Semua Fitur Gratis 24 Jam"}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </LandingLayout>
  );
}
