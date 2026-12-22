import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Check, Clock, Shield, ArrowRight } from "lucide-react";
import { SUBSCRIPTION_PLANS, getSavedSelectedPlan, saveSelectedPlan, syncSubscriptionPlans, pricingSummary, pricingUpdatedAt, useSubscriptionPlansVersion } from "../utils/subscription";
import { checkIsAuthenticated } from "../utils/auth";
import { useLanguage } from "../i18n";

export default function Pricing() {
  // Live admin/Supabase prices: re-render when the plan sync resolves so
  // pricing can never sit on hardcoded fallback prices while checkout
  // already shows the live ones.
  useSubscriptionPlansVersion();
  const { lang } = useLanguage();
  const en = lang === "en";
  // CTA ikut sesi terbaru: login/logout tab lain mengubah checkout vs
  // register tanpa reload (target60 v13).
  const [isAuth, setIsAuth] = useState(() => checkIsAuthenticated());
  useEffect(() => {
    const syncAuth = () => setIsAuth(checkIsAuthenticated());
    window.addEventListener("storage", syncAuth);
    window.addEventListener("focus", syncAuth);
    return () => {
      window.removeEventListener("storage", syncAuth);
      window.removeEventListener("focus", syncAuth);
    };
  }, []);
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
  const planHref = (planId: string) => isAuth ? `/checkout?plan=${encodeURIComponent(planId)}` : `/register?plan=${encodeURIComponent(planId)}`;
  // Kuota negatif/nol dan paket nonaktif = tidak tersedia (v13).
  const planUnavailable = (plan: (typeof SUBSCRIPTION_PLANS)[number]) =>
    plan.available === false || plan.isActive === false
    || (typeof plan.remainingQuota === "number" && Number.isFinite(plan.remainingQuota) && plan.remainingQuota <= 0);
  // Baris admin/Supabase parsial tidak boleh crash render (v13).
  const planText = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const trialPlan = SUBSCRIPTION_PLANS.find((plan) => plan.id === "free_trial");
  const trialAvailable = !!trialPlan && !planUnavailable(trialPlan);
  const trialIs24h = trialPlan?.durationHours === 24 || trialPlan?.durationDays === 1;
  const priceLocale = en ? "en-US" : "id-ID";
  const savedPlan = SUBSCRIPTION_PLANS.find((plan) => plan.id === getSavedSelectedPlan());
  const fallbackPlanId = (savedPlan && !planUnavailable(savedPlan) ? savedPlan.id : undefined)
    || SUBSCRIPTION_PLANS.find((plan) => !planUnavailable(plan) && plan.id !== "free_trial")?.id
    || SUBSCRIPTION_PLANS.find((plan) => !planUnavailable(plan))?.id;
  return (
    <LandingLayout>
      <div className="py-8 sm:py-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center mb-7 sm:mb-8">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            {en ? "Subscription Plans" : "Pilihan Paket Berlangganan"}
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 mb-4 tracking-tight">
            {en ? "Transparent, Flexible, No Hidden Fees" : "Transparan, Fleksibel, Tanpa Biaya Tersembunyi"}
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            {trialAvailable
              ? (en ? `Every plan unlocks the same features — only the duration differs. New users can try everything with the free ${trialIs24h ? "24-hour " : ""}trial.` : `Semua paket membuka fitur yang sama. Bedanya hanya lama masa aktifnya. Pengguna baru dapat menguji coba seluruh fitur dengan Uji Coba Gratis${trialIs24h ? " 24 jam" : ""}.`)
              : (en ? "Every plan unlocks the same features — only the duration differs. Prices and availability update in real time." : "Semua paket membuka fitur yang sama. Bedanya hanya lama masa aktifnya. Harga dan ketersediaan diperbarui realtime.")}
          </p>
          <p className="text-xs text-slate-500 mt-3" aria-live="polite">
            {en ? "Prices and quota update live from the database" : "Harga dan kuota diperbarui langsung dari database"}
            {pricingUpdatedAt ? ` · ${en ? "updated" : "terakhir"} ${new Date(pricingUpdatedAt).toLocaleTimeString(priceLocale)}` : ""}
            {pricingSummary ? ` · ${pricingSummary.activeCouponCount} ${en ? "active coupons" : "kupon aktif"}${pricingSummary.couponRemainingCount === null ? "" : `, ${en ? "coupon stock left" : "sisa"} ${pricingSummary.couponRemainingCount}${en ? "" : " kupon"}`}` : ""}
          </p>
        </div>

        {SUBSCRIPTION_PLANS.length === 0 && (
          <p role="status" className="text-center text-sm text-slate-600 bg-white border border-slate-200/80 rounded-3xl px-6 py-10 mb-3">
            {en ? "Plans are being updated. Please check back in a moment." : "Paket sedang diperbarui. Silakan cek lagi sebentar lagi."}
          </p>
        )}
        <div role="region" aria-label={en ? "Plan choices, swipe to see all" : "Pilihan paket, geser menyamping di layar kecil"} tabIndex={0} className="flex gap-4 items-stretch overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-3xl snap-x snap-mandatory pb-3 -mx-4 px-4 sm:mx-0 sm:px-0 lg:overflow-visible">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const soldOut = planUnavailable(plan);
            const isPopular = plan.popular && !soldOut;
            const isTrial = plan.id === "free_trial";
            const planName = planText(plan.name) || (en ? "Plan" : "Paket");
            const durationLabel = planText(plan.durationLabel) || planText(plan.durationShort);
            const tagline = planText(plan.tagline);
            const discountText = planText(plan.discountText);
            const badgeText = planText(plan.badge);
            const features = Array.isArray(plan.features)
              ? plan.features.filter((feature): feature is string => typeof feature === "string" && feature.trim().length > 0)
              : [];
            const quotaLeft = typeof plan.remainingQuota === "number" && Number.isFinite(plan.remainingQuota) && plan.remainingQuota > 0
              ? Math.floor(plan.remainingQuota) : null;

            return (
              <Link
                key={plan.id}
                to={soldOut ? "/pricing" : planHref(plan.id)}
                onClick={(e) => { if (soldOut) { e.preventDefault(); return; } saveSelectedPlan(plan.id); }}
                aria-label={soldOut ? `${planName}, ${en ? "unavailable" : "tidak tersedia"}` : isTrial && plan.price === 0 ? (en ? `Start the free ${trialIs24h ? "24-hour " : ""}trial` : `Mulai Uji Coba Gratis${trialIs24h ? " 24 Jam" : ""}`) : `${en ? "Choose" : "Pilih"} ${planName}`}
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
                    <span className={`${isPopular ? "text-[#2563EB]" : "text-slate-500"} min-w-0 break-words`}>
                      {soldOut ? (en ? "Unavailable" : "Tidak Tersedia") : isTrial ? (en ? "Free" : "Gratis") : discountText || badgeText || (en ? "Subscription Plan" : "Paket Berlangganan")}
                    </span>
                    {isPopular && <span className="font-mono text-slate-500 shrink-0">{en ? "Most Popular" : "Paling Populer"}</span>}
                  </div>

                  <h2 className="text-xl font-extrabold text-slate-900 mb-2 break-words [overflow-wrap:anywhere]">{planName}</h2>

                  <div className="mb-4">
                    {plan.originalPrice != null && plan.originalPrice > plan.price && (
                      <div className="text-xs text-slate-500 line-through tabular-nums">
                        Rp {plan.originalPrice.toLocaleString(priceLocale)}
                      </div>
                    )}
                    <div className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
                      {plan.price === 0 ? (
                        <span className="text-[#2563EB]">Rp 0</span>
                      ) : (
                        <span>Rp {plan.price.toLocaleString(priceLocale)}</span>
                      )}
                    </div>
                    {durationLabel && (
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Clock aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span className="break-words">{durationLabel}</span>
                    </div>
                    )}
                    {quotaLeft !== null && !soldOut && (
                      <div className="text-xs font-bold mt-2 text-[#1D4ED8] tabular-nums">
                        {en ? `Quota left: ${quotaLeft.toLocaleString(priceLocale)}${plan.quota != null ? ` of ${Number(plan.quota).toLocaleString(priceLocale)}` : ""}` : `Sisa kuota: ${quotaLeft.toLocaleString(priceLocale)}${plan.quota != null ? ` dari ${Number(plan.quota).toLocaleString(priceLocale)}` : ""}`}
                      </div>
                    )}
                  </div>

                  {tagline && (
                  <p className="text-xs text-slate-600 mb-5 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100 break-words [overflow-wrap:anywhere]">
                    {tagline}
                  </p>
                  )}

                  {features.length > 0 && (
                  <div className="space-y-2 mb-6">
                    {features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-700">
                        <Check aria-hidden="true" className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                        <span className="leading-snug break-words [overflow-wrap:anywhere]">{feature}</span>
                      </div>
                    ))}
                  </div>
                  )}
                </div>

                <div>
                  <span
                    className={`w-full min-h-[48px] px-3 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors text-center ${
                      isPopular
                        ? "bg-[#1D4ED8] group-hover:bg-[#1E40AF] text-white shadow-sm shadow-blue-600/20"
                        : isTrial
                        ? "bg-[#2563EB] group-hover:bg-[#1D4ED8] text-white"
                        : "bg-slate-200 group-hover:bg-slate-300 text-slate-950 border border-slate-300"
                    }`}
                  >
                    <span className="break-words">{soldOut ? (en ? "Unavailable" : "Tidak Tersedia") : isTrial && plan.price === 0 ? (en ? `Start the free ${trialIs24h ? "24-hour " : ""}trial` : `Mulai Uji Coba Gratis${trialIs24h ? " 24 Jam" : ""}`) : `${en ? "Choose" : "Pilih"} ${planName}`}</span>
                    <ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
                  </span>
                  <p className="text-xs text-center text-slate-500 mt-2 font-medium">
                    {soldOut ? (en ? "Quota full or disabled by admin" : "Kuota habis atau dinonaktifkan admin") : isTrial && plan.price === 0 ? (en ? "No credit card, no risk" : "Tanpa kartu kredit & tanpa risiko") : (en ? "Activates automatically after payment" : "Aktivasi otomatis setelah pembayaran")}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Info Box */}
        <div className="mt-6 bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_2px_12px_rgba(15,23,42,0.03)] flex flex-col md:flex-row md:items-center gap-5 text-center md:text-left">
          <div className="w-12 h-12 shrink-0 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center mx-auto md:mx-0">
            <Shield aria-hidden="true" className="w-6 h-6" />
          </div>
          <div className="md:flex-1 min-w-0">
          <h3 className="text-xl font-bold text-slate-900 mb-2">{en ? "Your remaining time never expires on renewal" : "Masa aktif tidak hangus saat memperpanjang"}</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            {en ? "Your period runs from the verified payment. Renew early and the remaining time is added on top — it never expires." : "Masa aktif dihitung sejak pembayaran terverifikasi. Jika memperpanjang sebelum habis, sisa masa aktifmu tetap ditambahkan, tidak hangus."}
            {trialAvailable ? (en ? ` New users can first try every feature with the free ${trialIs24h ? "24-hour " : ""}trial.` : ` Pengguna baru bisa mencoba seluruh fitur dulu dengan Uji Coba Gratis${trialIs24h ? " 24 Jam" : ""}.`) : ""}
          </p>
          </div>
          {fallbackPlanId ? (
          <Link
            to={planHref(fallbackPlanId)}
            onClick={() => saveSelectedPlan(fallbackPlanId)}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 px-6 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-xl text-sm transition-colors"
          >
            {isAuth ? (en ? "Continue to Payment" : "Lanjut ke Pembayaran") : (en ? "Sign Up & Start" : "Daftar Sekarang & Mulai")} <ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
          </Link>
          ) : (
          <span aria-disabled="true" className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 px-6 py-3 bg-slate-100 text-slate-400 font-semibold rounded-xl text-sm cursor-not-allowed">
            {en ? "Plans unavailable" : "Paket belum tersedia"}
          </span>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
