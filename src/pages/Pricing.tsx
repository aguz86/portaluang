import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Check, Clock, Shield, ArrowRight } from "lucide-react";
import { SUBSCRIPTION_PLANS, getSavedSelectedPlan, saveSelectedPlan, syncSubscriptionPlans, pricingSummary, pricingUpdatedAt, useSubscriptionPlansVersion } from "../utils/subscription";
import { checkIsAuthenticated } from "../utils/auth";

export default function Pricing() {
  // Live admin/Supabase prices: re-render when the plan sync resolves so
  // pricing can never sit on hardcoded fallback prices while checkout
  // already shows the live ones.
  useSubscriptionPlansVersion();
  const isAuth = checkIsAuthenticated();
  const [, setTick] = useState(0);
  useEffect(() => {
    void syncSubscriptionPlans();
    const on = () => setTick((x) => x + 1);
    window.addEventListener('plans-updated', on);
    return () => window.removeEventListener('plans-updated', on);
  }, []);
  // Preload the next step so choosing a plan does not stall on this page
  // while the checkout/register chunk downloads.
  useEffect(() => {
    const preload = () => { void import("./Checkout"); void import("./Register"); };
    const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void) => number);
    if (ric) { const id = ric(preload); return () => (window as any).cancelIdleCallback?.(id); }
    const id = window.setTimeout(preload, 300);
    return () => window.clearTimeout(id);
  }, []);
  const planHref = (planId: string) => isAuth ? `/checkout?plan=${planId}` : `/register?plan=${planId}`;
  return (
    <LandingLayout>
      <div className="py-8 sm:py-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center mb-7 sm:mb-8">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            Pilihan Paket Berlangganan
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 mb-4 tracking-tight">
            Transparan, Fleksibel, Tanpa Biaya Tersembunyi
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            Semua paket membuka fitur yang sama. Bedanya hanya lama masa aktifnya.
          </p>
          <p className="text-xs text-slate-500 mt-3" aria-live="polite">
            Harga dan kuota diperbarui langsung dari database
            {pricingUpdatedAt ? ` · terakhir ${new Date(pricingUpdatedAt).toLocaleTimeString("id-ID")}` : ""}
            {pricingSummary ? ` · ${pricingSummary.activeCouponCount} kupon aktif${pricingSummary.couponRemainingCount === null ? "" : `, sisa ${pricingSummary.couponRemainingCount} kupon`}` : ""}
          </p>
        </div>

        <div role="region" aria-label="Pilihan paket, geser menyamping di layar kecil" tabIndex={0} className="flex gap-4 items-stretch overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-3xl snap-x snap-mandatory pb-3 -mx-4 px-4 sm:mx-0 sm:px-0 lg:overflow-visible">
          {SUBSCRIPTION_PLANS.filter((plan) => plan.isActive !== false).map((plan) => {
            const isPopular = plan.popular;
            const isTrial = plan.id === "free_trial";
            const soldOut = plan.available === false || plan.remainingQuota === 0;

            return (
              <Link
                key={plan.id}
                to={soldOut ? "/pricing" : planHref(plan.id)}
                onClick={(e) => { if (soldOut) { e.preventDefault(); return; } saveSelectedPlan(plan.id); }}
                aria-label={soldOut ? `${plan.name}, kuota habis` : isTrial ? "Mulai Uji Coba Gratis 24 Jam" : `Pilih ${plan.name}`}
                aria-disabled={soldOut || undefined}
                tabIndex={soldOut ? -1 : undefined}
                className={`group snap-start shrink-0 w-[84vw] max-w-[330px] lg:w-auto lg:max-w-none lg:flex-1 lg:min-w-0 p-5 sm:p-6 rounded-3xl flex flex-col justify-between transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  isPopular
                    ? "bg-white border-2 border-[#2563EB] shadow-[0_12px_32px_rgba(37,99,235,0.12)]"
                    : "bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider mb-3">
                    <span className={isPopular ? "text-[#2563EB]" : "text-slate-500"}>
                      {isTrial ? "Gratis" : plan.discountText || plan.badge || "Paket Berlangganan"}
                    </span>
                    {isPopular && <span className="font-mono text-slate-500">Paling Populer</span>}
                  </div>

                  <h2 className="text-xl font-extrabold text-slate-900 mb-2">{plan.name}</h2>

                  <div className="mb-4">
                    {plan.originalPrice && (
                      <div className="text-xs text-slate-500 line-through tabular-nums">
                        Rp {plan.originalPrice.toLocaleString("id-ID")}
                      </div>
                    )}
                    <div className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
                      {plan.price === 0 ? (
                        <span className="text-emerald-700">Rp 0</span>
                      ) : (
                        <span>Rp {plan.price.toLocaleString("id-ID")}</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>{plan.durationLabel}</span>
                    </div>
                    {plan.remainingQuota !== null && plan.remainingQuota !== undefined && (
                      <div className={`text-xs font-bold mt-2 ${soldOut ? "text-red-600" : "text-emerald-700"}`}>
                        {soldOut ? "Kuota habis" : `Sisa kuota ${plan.remainingQuota} dari ${plan.quota}`}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 mb-5 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                    {plan.tagline}
                  </p>

                  <div className="space-y-2 mb-6">
                    {plan.features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-700">
                        <Check className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                        <span className="leading-snug">{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <span
                    className={`w-full min-h-[48px] px-3 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors text-center ${
                      isPopular
                        ? "bg-[#1D4ED8] group-hover:bg-[#1E40AF] text-white shadow-sm shadow-blue-600/20"
                        : isTrial
                        ? "bg-emerald-700 group-hover:bg-emerald-800 text-white"
                        : "bg-slate-200 group-hover:bg-slate-300 text-slate-950 border border-slate-300"
                    }`}
                  >
                    <span>{soldOut ? "Kuota Habis" : isTrial ? "Mulai Uji Coba Gratis 24 Jam" : `Pilih ${plan.name}`}</span>
                    <ArrowRight className="w-4 h-4" />
                  </span>
                  <p className="text-xs text-center text-slate-500 mt-2 font-medium">
                    {isTrial ? "Tanpa kartu kredit & tanpa risiko" : "Aktivasi otomatis setelah pembayaran"}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Info Box */}
        <div className="mt-6 bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_2px_12px_rgba(15,23,42,0.03)] flex flex-col md:flex-row md:items-center gap-5 text-center md:text-left">
          <div className="w-12 h-12 shrink-0 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center mx-auto md:mx-0">
            <Shield className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 mb-2">Masa aktif tidak hangus saat memperpanjang</h3>
          <p className="text-sm text-slate-600 leading-relaxed md:flex-1">
Masa aktif dihitung sejak pembayaran terverifikasi. Jika memperpanjang sebelum habis, sisa masa aktifmu tetap ditambahkan, tidak hangus.
          </p>
          <Link
            to={planHref(getSavedSelectedPlan() || "monthly")}
            onClick={() => saveSelectedPlan(getSavedSelectedPlan() || "monthly")}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 px-6 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-xl text-sm transition-colors"
          >
            {isAuth ? "Lanjut ke Pembayaran" : "Daftar Sekarang & Mulai"} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </LandingLayout>
  );
}
