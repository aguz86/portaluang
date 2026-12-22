import React from "react";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Check, Clock, Shield, ArrowRight } from "lucide-react";
import { SUBSCRIPTION_PLANS } from "../utils/subscription";

export default function Pricing() {
  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center mb-12 sm:mb-14">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            Pilihan Paket Berlangganan
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 mb-4 tracking-tight">
            Transparan, Fleksibel, Tanpa Biaya Tersembunyi
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            Pilih paket langganan yang paling tepat untuk Anda. Pengguna baru dapat menguji coba seluruh fitur lengkap dengan Uji Coba Gratis 24 jam.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isPopular = plan.popular;
            const isTrial = plan.id === "free_trial";

            return (
              <div
                key={plan.id}
                className={`p-6 sm:p-7 rounded-3xl flex flex-col justify-between transition-all ${
                  isPopular
                    ? "bg-white border-2 border-[#2563EB] shadow-[0_12px_32px_rgba(37,99,235,0.12)]"
                    : "bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider mb-3">
                    <span className={isPopular ? "text-[#2563EB]" : "text-slate-500"}>
                      {isPopular ? "Paling Populer" : plan.discountText || (isTrial ? "Uji Coba 24 Jam" : plan.durationShort)}
                    </span>
                    <span className="font-mono text-slate-400">{plan.durationShort}</span>
                  </div>

                  <h2 className="text-xl font-extrabold text-slate-900 mb-2">{plan.name}</h2>

                  <div className="mb-4">
                    {plan.originalPrice && (
                      <div className="text-xs text-slate-400 line-through tabular-nums">
                        Rp {plan.originalPrice.toLocaleString("id-ID")}
                      </div>
                    )}
                    <div className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
                      {plan.price === 0 ? (
                        <span className="text-emerald-600">Rp 0</span>
                      ) : (
                        <span>Rp {plan.price.toLocaleString("id-ID")}</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>{plan.durationLabel}</span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 mb-5 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                    {plan.tagline}
                  </p>

                  <div className="space-y-2.5 mb-8">
                    <div className="text-[11px] font-bold uppercase text-slate-400 tracking-wider">Fitur Utama:</div>
                    {plan.features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-700">
                        <Check className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                        <span className="leading-snug">{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <Link
                    to={`/register?plan=${plan.id}`}
                    className={`w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                      isPopular
                        ? "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20"
                        : isTrial
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-900"
                    }`}
                  >
                    <span>{isTrial ? "Mulai Free Trial 24 Jam" : `Pilih ${plan.name}`}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <p className="text-[11px] text-center text-slate-500 mt-2 font-medium">
                    {isTrial ? "Tanpa kartu kredit & tanpa risiko" : "Aktivasi otomatis setelah pembayaran"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Info Box */}
        <div className="mt-14 max-w-3xl mx-auto bg-white border border-slate-200/80 rounded-3xl p-7 sm:p-8 text-center shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center mx-auto mb-3">
            <Shield className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 mb-2">Bagaimana Cara Kerja Masa Aktif Langganan?</h3>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Setiap paket memiliki durasi aktif yang dihitung presisi sejak pendaftaran atau perpanjangan. Untuk paket{" "}
            <strong className="text-slate-900">Uji Coba Gratis 24 Jam</strong>, Anda memiliki waktu 24 jam penuh mencoba seluruh fitur sebelum memutuskan naik paket ke paket Bulanan, 6 Bulan, atau 1 Tahun.
          </p>
          <Link
            to="/register"
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-xl text-sm transition-colors"
          >
            Daftar Sekarang &amp; Mulai <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </LandingLayout>
  );
}
