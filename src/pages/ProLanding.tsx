import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { safeParseJson } from "../utils/safeFetch";
import { checkIsAuthenticated } from "../utils/auth";
import { saveSelectedPlan, useSubscriptionPlansVersion } from "../utils/subscription";
import { useLanguage } from "../i18n";
import { CheckCircle2, Shield, Zap, Lock, Timer, ArrowRight } from "lucide-react";

export default function ProLanding() {
  useSubscriptionPlansVersion(); // rerender saat harga admin tersinkron
  const { lang } = useLanguage();
  const en = lang === "en";
  const { settings } = useGlobalSettings();
  const [headline, setHeadline] = useState("Otomatiskan Keuangan kamu Sepenuhnya");
  const [subHeadline, setSubHeadline] = useState(
    "Dapatkan akses tak terbatas ke semua fitur premium, penyimpanan otomatis online, Bot Telegram lengkap, dan wawasan AI."
  );
  const [scarcityEnabled, setScarcityEnabled] = useState(false);
  const [scarcityText, setScarcityText] = useState("");
  const [countdownMinutes, setCountdownMinutes] = useState(15);

  const [bumpEnabled, setBumpEnabled] = useState(false);
  const [bumpTitle, setBumpTitle] = useState("");
  const [bumpDescription, setBumpDescription] = useState("");
  const [bumpPrice, setBumpPrice] = useState(0);

  const [bumpSelected, setBumpSelected] = useState(false);
  const [timeLeft, setTimeLeft] = useState(15 * 60);
  const [basePrice, setBasePrice] = useState(49000);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch("/api/public-marketing");
        const data = await safeParseJson(res);
        if (data?.success && data.data) {
          const d = data.data;
          if (d.headline) setHeadline(d.headline);
          if (d.subHeadline) setSubHeadline(d.subHeadline);
          if (d.scarcityEnabled) {
            setScarcityEnabled(true);
            setScarcityText(d.scarcityText);
            setCountdownMinutes(d.countdownMinutes || 15);
            setTimeLeft((d.countdownMinutes || 15) * 60);
          }
          if (d.bumpEnabled) {
            setBumpEnabled(true);
            setBumpTitle(d.bumpTitle);
            setBumpDescription(d.bumpDescription);
            setBumpPrice(d.bumpPrice);
          }
        }
      } catch (err) {
        console.error("Failed to fetch marketing settings", err);
      }
    };

    const fetchPlans = async () => {
      try {
        const res = await fetch("/api/pricing", { cache: "no-store" });
        const data = await safeParseJson(res);
        const list = Array.isArray(data?.plans) ? data.plans : data?.data;
        if (data?.success && Array.isArray(list) && list.length > 0) {
          // Harga monthly live dari /api/pricing (sumber sama Pricing/artikel).
          const proPlan = list.find((p: any) => p.id === "monthly") || list.find((p: any) => Number(p.price) > 0);
          if (proPlan) {
            setBasePrice(proPlan.price);
          }
        }
      } catch (err) {
        console.error("Failed to fetch plans", err);
      }
    };

    fetchSettings();
    fetchPlans();
  }, []);

  useEffect(() => {
    if (!scarcityEnabled) return;
    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [scarcityEnabled, countdownMinutes]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const total = basePrice + (bumpSelected ? bumpPrice : 0);

  return (
    <LandingLayout>
      <div className="py-10 sm:py-16 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 w-full grid grid-cols-1 md:grid-cols-2 gap-10 items-start">
        {/* Value Proposition */}
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-3">
            {en ? "Upgrade to the Pro Plan" : "Naik Paket ke Paket Pro"}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 mb-4 leading-tight tracking-tight">
            {en && headline === "Otomatiskan Keuangan kamu Sepenuhnya" ? "Fully Automate Your Finances" : headline}
          </h1>
          <p className="text-slate-600 text-base sm:text-lg mb-8 leading-relaxed">{en && subHeadline.startsWith("Dapatkan akses") ? "Get unlimited access to all premium features, automatic online storage, the full Telegram Bot, and AI insights." : subHeadline}</p>

          <ul className="space-y-4">
            {(en ? [
              "Unlimited Accounts & Budget Types with Cloud Sync",
              "AI Financial Advisor & Automatic Receipt Photo Scanner",
              "Full Access via Telegram Bot (Bills, Savings, Reports, ZBB)",
              "Comprehensive Financial Reports (PDF / Excel)",
            ] : [
              "Akun & Jenis Anggaran Tak Terbatas dengan Sinkronisasi Cloud",
              "Penasihat Keuangan AI & Pemindai Foto Struk Otomatis",
              "Akses Penuh via Bot Telegram (Tagihan, Tabungan, Laporan, ZBB)",
              "Laporan Keuangan Komprehensif (PDF / Excel)",
            ]).map((text, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5" />
                <span className="text-slate-700 text-sm sm:text-base">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Order Card */}
        <div>
          {scarcityEnabled && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-2xl mb-5 flex flex-col items-center justify-center text-center">
              <div className="flex items-center gap-2 mb-1 font-bold text-xs uppercase tracking-wider">
                <Timer className="w-4 h-4" />
                <span>{scarcityText}</span>
              </div>
              <div className="text-3xl font-extrabold font-mono tabular-nums tracking-wider">{formatTime(timeLeft)}</div>
            </div>
          )}

          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_8px_28px_rgba(15,23,42,0.06)]">
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-100">
              <span className="text-xl font-extrabold text-slate-900">{settings.appName} Pro</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-[#2563EB] tabular-nums">
                Rp {Math.floor(basePrice / 1000)}k
                <span className="text-sm text-slate-500 font-medium">{en ? "/mo" : "/bln"}</span>
              </span>
            </div>

            {bumpEnabled && (
              <button
                type="button"
                aria-pressed={bumpSelected}
                className={`mb-6 w-full min-h-[44px] p-4 rounded-2xl border-2 cursor-pointer text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  bumpSelected ? "bg-blue-50 border-[#2563EB]" : "bg-slate-50 border-slate-200 hover:border-slate-300"
                }`}
                onClick={() => setBumpSelected(!bumpSelected)}
              >
                <div className="flex gap-3 items-start">
                  <div
                    className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      bumpSelected ? "bg-[#2563EB] border-[#2563EB] text-white" : "border-slate-300 bg-white"
                    }`}
                  >
                    {bumpSelected && <CheckCircle2 className="w-4 h-4" />}
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
                      <Zap className="w-4 h-4 text-[#2563EB]" />
                      {bumpTitle}
                    </h4>
                    <p className="text-xs text-slate-600 mt-1">{bumpDescription}</p>
                    <p className="text-xs font-bold text-[#1D4ED8] mt-1.5 tabular-nums">
                      + Rp {bumpPrice.toLocaleString("id-ID")}
                    </p>
                  </div>
                </div>
              </button>
            )}

            <div className="bg-slate-50 border border-slate-200/80 p-4 rounded-2xl mb-6">
              <h4 className="text-xs font-bold text-slate-500 mb-3 uppercase tracking-wider">{en ? "Order Summary" : "Ringkasan Order"}</h4>
              <div className="flex justify-between mb-2 text-sm text-slate-700">
                <span>{en ? "Pro Subscription (1 Month)" : "Langganan Pro (1 Bulan)"}</span>
                <span className="tabular-nums font-medium">Rp {basePrice.toLocaleString("id-ID")}</span>
              </div>
              {bumpSelected && (
                <div className="flex justify-between mb-2 text-sm text-slate-700">
                  <span>{en ? "1-on-1 Consultation" : "Konsultasi 1-on-1"}</span>
                  <span className="tabular-nums font-medium">Rp {bumpPrice.toLocaleString("id-ID")}</span>
                </div>
              )}
              <div className="border-t border-slate-200 my-3 pt-3 flex justify-between font-extrabold text-slate-900 text-base sm:text-lg">
                <span>Total</span>
                <span className="tabular-nums text-[#2563EB]">Rp {total.toLocaleString("id-ID")}</span>
              </div>
            </div>

            <Link
              to={checkIsAuthenticated() ? "/checkout?plan=monthly" : "/register?plan=monthly"}
              onClick={() => saveSelectedPlan("monthly")}
              className="w-full min-h-[44px] py-3.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-base flex items-center justify-center gap-2 mb-3 transition-colors shadow-sm shadow-blue-600/20"
            >
              <Lock className="w-4 h-4" />
              <span>{en ? "Continue to Payment" : "Lanjut Pembayaran"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#2563EB]" /> {en ? "Secure & Encrypted Payment" : "Pembayaran Aman & Terenkripsi"}
            </p>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
