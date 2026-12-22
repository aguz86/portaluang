import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { safeParseJson } from "../utils/safeFetch";
import { checkIsAuthenticated } from "../utils/auth";
import { saveSelectedPlan, useSubscriptionPlansVersion } from "../utils/subscription";
import { useLanguage } from "../i18n";
import { CheckCircle2, Shield, Zap, Lock, Timer, ArrowRight } from "lucide-react";


const foldDigits = (v: string) => v.normalize("NFKC").replace(/[٠-٩۰-۹०-९০-৯০-৯௦-௯౦-౯೦-೯൦-൯๐-๙໐-໙]/g, (c) => String(c.codePointAt(0)! % 10));
const cleanText = (v: unknown, cap: number): string => {
  if (typeof v !== "string") return "";
  const t = v.normalize("NFKC").replace(/[\u200B-\u200C\u200E-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "").replace(/\s+/g, " ").trim();
  return Array.from(t).slice(0, cap).join("");
};
const boolValue = (v: unknown): boolean => {
  if (v === true || v === 1) return true;
  if (typeof v !== "string") return false;
  return ["1", "001", "true", "aktif", "active", "enabled", "ya", "yes", "on"].includes(foldDigits(v).trim().toLowerCase());
};
const isExplicitFalse = (v: unknown): boolean => {
  if (v === false || v === 0) return true;
  if (typeof v !== "string") return false;
  return ["0", "000", "false", "nonaktif", "inactive", "disabled", "tidak", "no", "off", "habis", "sold out"].includes(foldDigits(v).trim().toLowerCase());
};
const parseMoney = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 && v <= 1e12 ? Math.round(v) : null;
  if (typeof v !== "string") return null;
  let t = foldDigits(v).trim().toLowerCase().replace(/^(rp\.?|idr)\s*/, "").replace(/\s+/g, "");
  let mult = 1;
  const suf = t.match(/(rb|ribu|k|jt|juta)$/);
  if (suf) { mult = /^(jt|juta)$/.test(suf[1]) ? 1e6 : 1e3; t = t.slice(0, -suf[1].length); }
  let n: number;
  if (/^\d{1,3}([.,]\d{3})+([.,]00)?$/.test(t)) n = Number(t.replace(/[.,]\d{2}$/, (m) => t.includes(m) && /[.,]\d{3}/.test(t.slice(0, -3)) ? "" : m).replace(/[.,]/g, ""));
  else if (/^\d+([.,]\d{1,2})?$/.test(t)) n = Number(t.replace(",", "."));
  else return null;
  const out = Math.round(n * mult);
  return Number.isFinite(out) && out >= 0 && out <= 1e12 ? out : null;
};
const parseMinutes = (v: unknown): number => {
  let n: number | null = null;
  if (typeof v === "number" && Number.isFinite(v)) n = v;
  else if (typeof v === "string") { const m = foldDigits(v).trim().match(/^(\d+(?:[.,]\d+)?)\s*(menit|min|m)?$/i); if (m) n = Number(m[1].replace(",", ".")); }
  if (n === null || n <= 0) return 15;
  return Math.min(1440, Math.max(1, Math.round(n)));
};
const unwrapData = (data: any): any => {
  if (!data || data.success !== true) return null;
  let d = data.data;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch { return null; } }
  return d ?? null;
};
const pickProPlanPrice = (rows: unknown): number | null => {
  if (!Array.isArray(rows)) return null;
  const cands = rows.filter((r: any) => r && typeof r === "object" && !Array.isArray(r))
    .map((r: any) => ({ r, price: parseMoney(r.price), id: foldDigits(String(r.id ?? "")).trim().toLowerCase(), name: foldDigits(String(r.name ?? "")).trim().toLowerCase(), days: parseMoney(r.durationDays) }))
    .filter((c) => c.price !== null && c.price > 0 && !isExplicitFalse(c.r.isActive) && !isExplicitFalse(c.r.active) && !isExplicitFalse(c.r.available))
    .filter((c) => !/\b(trial|free|gratis|promo|produk)\b/.test(c.name) && c.id !== "free_trial" && c.id !== "trial");
  const score = (c: any) => (c.id === "monthly" || c.id === "pro" ? 4 : 0) + (/\b(pro|monthly|bulanan)\b/.test(c.name) ? 2 : 0) + (c.days !== null && c.days >= 28 && c.days <= 31 ? 1 : 0);
  const best = cands.map((c) => ({ c, s: score(c) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0];
  return best ? best.c.price : null;
};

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
  const [basePrice, setBasePrice] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchJson = async (url: string) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try { return await safeParseJson(await fetch(url, { cache: "no-store", signal: ctrl.signal })); }
      finally { clearTimeout(timer); }
    };
    (async () => {
      try {
        const d = unwrapData(await fetchJson("/api/public-marketing"));
        if (!cancelled && d && typeof d === "object" && !Array.isArray(d)) {
          const h = cleanText(d.headline, 200); if (h) setHeadline(h);
          const sh = cleanText(d.subHeadline, 500); if (sh) setSubHeadline(sh);
          if (boolValue(d.scarcityEnabled)) {
            const mins = parseMinutes(d.countdownMinutes);
            setScarcityEnabled(true);
            setScarcityText(cleanText(d.scarcityText, 200));
            setCountdownMinutes(mins);
            setTimeLeft(mins * 60);
          }
          const bp = parseMoney(d.bumpPrice);
          const bt = cleanText(d.bumpTitle, 200);
          if (boolValue(d.bumpEnabled) && bt && bp !== null) {
            setBumpEnabled(true);
            setBumpTitle(bt);
            setBumpDescription(cleanText(d.bumpDescription, 500));
            setBumpPrice(bp);
          }
        }
      } catch { /* harga/teks bawaan jujur tetap tampil */ }
      try {
        // Harga monthly live dari /api/pricing head (sumber sama Pricing),
        // dipilih/diparse ketat ala v54; gagal = tetap null, bukan basi.
        const rows = unwrapData(await fetchJson("/api/pricing"));
        const price = pickProPlanPrice(rows);
        if (!cancelled && price !== null) setBasePrice(price);
      } catch { /* basePrice tetap null: tampil strip, bukan harga basi */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!scarcityEnabled || timeLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [scarcityEnabled, countdownMinutes, timeLeft > 0]);

  const formatTime = (seconds: number) => {
    const t = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    const mm = m.toString().padStart(2, "0");
    const ss = s.toString().padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  };
  const money = (v: number | null) => (v === null ? "—" : `Rp ${v.toLocaleString(en ? "en-US" : "id-ID")}`);
  const total = basePrice === null ? null : basePrice + (bumpSelected ? bumpPrice : 0);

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
                <span>{scarcityText || (en ? "Limited-time offer" : "Penawaran terbatas")}</span>
              </div>
              <div role="timer" aria-label={en ? "Offer countdown" : "Hitung mundur penawaran"} className="text-3xl font-extrabold font-mono tabular-nums tracking-wider">{formatTime(timeLeft)}</div>
            </div>
          )}

          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_8px_28px_rgba(15,23,42,0.06)]">
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-100">
              <span className="text-xl font-extrabold text-slate-900">{settings.appName} Pro</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-[#2563EB] tabular-nums">
                {money(basePrice)}
                <span className="text-sm text-slate-500 font-medium">{en ? "/mo" : "/bln"}</span>
              </span>
            </div>

            {bumpEnabled && (
              <button
                type="button"
                aria-pressed={bumpSelected}
                aria-label={bumpTitle}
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
                      + {money(bumpPrice)}
                    </p>
                  </div>
                </div>
              </button>
            )}

            <div className="bg-slate-50 border border-slate-200/80 p-4 rounded-2xl mb-6">
              <h4 className="text-xs font-bold text-slate-500 mb-3 uppercase tracking-wider">{en ? "Order Summary" : "Ringkasan Order"}</h4>
              <div className="flex justify-between mb-2 text-sm text-slate-700">
                <span>{en ? "Pro Subscription (1 Month)" : "Langganan Pro (1 Bulan)"}</span>
                <span className="tabular-nums font-medium">{money(basePrice)}</span>
              </div>
              {bumpSelected && (
                <div className="flex justify-between mb-2 text-sm text-slate-700">
                  <span>{en ? "1-on-1 Consultation" : "Konsultasi 1-on-1"}</span>
                  <span className="tabular-nums font-medium">{money(bumpPrice)}</span>
                </div>
              )}
              <div className="border-t border-slate-200 my-3 pt-3 flex justify-between font-extrabold text-slate-900 text-base sm:text-lg">
                <span>Total</span>
                <span className="tabular-nums text-[#2563EB]">{money(total)}</span>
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
