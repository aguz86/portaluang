import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Eye,
  EyeOff,
  Check,
  X,
  Clock,
  Calendar,
  Crown,
  ShieldCheck,
  ArrowRight,
  Zap,
  CheckCircle2,
  ChevronDown,
  Mail,
  Loader2,
  KeyRound,
} from "lucide-react";
import { LandingLayout } from "../components/LandingLayout";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import {
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  saveUserRegistration,
  claimTrialFromServer,
  hasUserUsedTrial,
  getSavedSelectedPlan,
  saveSelectedPlan,
} from "../utils/subscription";
import { checkIsAuthenticated, setUserAuthSession } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";

export default function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();

  const formSectionRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);

  const initialPlanParam = searchParams.get("plan") as SubscriptionPlanId;
  const validPlanIds: SubscriptionPlanId[] = ["free_trial", "monthly", "semi_annual", "annual"];
  const defaultPlan: SubscriptionPlanId = validPlanIds.includes(initialPlanParam) ? initialPlanParam : (getSavedSelectedPlan() || "free_trial");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [referralCode, setReferralCode] = useState(() =>
    (searchParams.get("ref") || localStorage.getItem("pu_affiliate_ref") || "").trim().toUpperCase());
  const [referralMsg, setReferralMsg] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(defaultPlan);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // OTP Verification State
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [otpError, setOtpError] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (checkIsAuthenticated()) {
      saveSelectedPlan(defaultPlan);
      navigate(`/checkout?plan=${defaultPlan}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { saveSelectedPlan(selectedPlanId); }, [selectedPlanId]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Halaman registrasi harus selalu bisa di-scroll mouse/touch. Kunci
  // scroll latar dari sheet/modal halaman sebelumnya (body overflow
  // hidden yang tertinggal sesudah pindah route) dibersihkan saat masuk;
  // modal OTP di bawah memasang kuncinya sendiri dan memulihkannya.
  useEffect(() => {
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }, []);

  // Modal OTP: latar terkunci, modalnya sendiri yang scroll (wheel di
  // backdrop maupun di kartu), fokus tanpa melompatkan halaman belakang.
  useEffect(() => {
    if (!otpModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    otpInputRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [otpModalOpen]);

  const isTrialUsedForEmail = email.trim().length > 5 && hasUserUsedTrial(email);

  const scrollToForm = () => {
    if (formSectionRef.current) {
      formSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => {
        if (nameInputRef.current) {
          nameInputRef.current.focus({ preventScroll: true });
        }
      }, 400);
    }
  };

  const handleSelectPlan = (planId: SubscriptionPlanId) => {
    if (planId === "free_trial" && isTrialUsedForEmail) {
      setError("Email ini sudah pernah menggunakan uji coba gratis 24 jam. Silakan pilih paket Bulanan, 6 Bulan, atau 1 Tahun.");
      return;
    }
    setSelectedPlanId(planId);
    setError("");

    setTimeout(() => {
      scrollToForm();
    }, 120);
  };

  useEffect(() => {
    const planParam = searchParams.get("plan") as SubscriptionPlanId;
    if (validPlanIds.includes(planParam)) {
      if (planParam === "free_trial" && isTrialUsedForEmail) {
        setSelectedPlanId("annual");
      } else {
        setSelectedPlanId(planParam);
      }
      setTimeout(() => {
        scrollToForm();
      }, 300);
    }
  }, [searchParams, isTrialUsedForEmail]);

  useEffect(() => {
    if (isTrialUsedForEmail && selectedPlanId === "free_trial") {
      setSelectedPlanId("annual");
    }
  }, [isTrialUsedForEmail, selectedPlanId]);

  const criteria = {
    length: password.length >= 8 && password.length <= 64,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
    special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  };

  const isPasswordValid = Object.values(criteria).every(Boolean);
  const selectedPlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId) || SUBSCRIPTION_PLANS[0];

  const completeRegistration = async (claimToken?: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password, name: cleanName, city: city.trim(), claimToken, planId: selectedPlanId, website: honeypot }),
      });
      const data = await safeParseJson(res);
      if (data?.success && data.token) {
        await setUserAuthSession(cleanEmail, true, data.token, data.expiresAt);
        if (data.subscription) serverSubscription = data.subscription;
        if (data.trialError) {
          setError(data.trialError + " Silakan pilih paket berbayar.");
          setSelectedPlanId("annual");
          saveUserRegistration(cleanName, cleanEmail, "annual", city.trim(), null);
          return;
        }
      } else if (data?.code === "account_exists") {
        setError(data.error || "Email ini sudah terdaftar. Masuk dengan kata sandi kamu.");
        return;
      }
    } catch { /* server tidak terjangkau: pendaftaran lokal tetap jalan */ }
    saveUserRegistration(cleanName, cleanEmail, selectedPlanId, city.trim(), serverSubscription);
    // Alur legacy (belum ada token server): trial tetap diklaim ke
    // server agar sekali per email, bukan dari localStorage.
    if (selectedPlanId === "free_trial" && !serverSubscription) {
      const claim = await claimTrialFromServer(cleanEmail, cleanName, city.trim());
      if (!claim.ok) {
        setError(claim.error || "Uji coba gratis sudah pernah dipakai untuk email ini.");
        setSelectedPlanId("annual");
        return;
      }
    }

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      localStorage.setItem("pu_affiliate_ref", cleanRef);
      let deviceId = localStorage.getItem("pu_device_id");
      if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("pu_device_id", deviceId); }
      fetch("/api/affiliate/attribute", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(localStorage.getItem("auraledger_auth_token") ? { Authorization: `Bearer ${localStorage.getItem("auraledger_auth_token")}` } : {}) },
        body: JSON.stringify({ code: cleanRef, email: cleanEmail, deviceId }),
      }).catch(() => {});
    }

    fetch("/api/notify/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cleanEmail,
        name: cleanName,
        planName: selectedPlan.name,
      }),
    }).catch(() => {});

    saveSelectedPlan(selectedPlanId);
    navigate(`/checkout?plan=${selectedPlanId}`);
  };

  const requestRegisterOtp = async () => {
    setOtpLoading(true);
    setOtpError("");
    setOtpInfo("");
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          name: name.trim(),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        if (data.notConfigured) {
          completeRegistration();
          return;
        }
        setOtpError(data.error || "Gagal mengirim kode OTP ke email.");
        setOtpModalOpen(true);
      } else {
        setOtpInfo(data.message || `Kode OTP 6 digit telah dikirim ke ${email.trim().toLowerCase()}`);
        setResendCooldown(30);
        setOtpModalOpen(true);
      }
    } catch {
      setOtpError("Gagal terhubung ke server untuk mengirim OTP.");
      setOtpModalOpen(true);
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.trim().length !== 6) {
      setOtpError("Masukkan 6 digit kode OTP.");
      return;
    }
    setOtpLoading(true);
    setOtpError("");
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otpCode.trim(),
          purpose: "register",
          website: honeypot,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setOtpError(data.error || "Kode OTP salah atau sudah kadaluarsa.");
      } else {
        setOtpModalOpen(false);
        await completeRegistration(data.claimToken);
      }
    } catch {
      setOtpError("Gagal memverifikasi kode OTP.");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      setError("Mohon masukkan nama lengkap kamu");
      return;
    }

    if (!isPasswordValid) {
      setError("Kata sandi belum memenuhi semua kriteria keamanan");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Masukkan alamat email yang valid.");
      return;
    }

    if (selectedPlanId === "free_trial" && hasUserUsedTrial(email)) {
      setError("Email ini sudah pernah menggunakan uji coba gratis 24 jam. Silakan pilih paket Bulanan, 6 Bulan, atau 1 Tahun.");
      setSelectedPlanId("annual");
      return;
    }

    if (!city.trim()) {
      setError("Mohon masukkan kota domisili kamu");
      return;
    }

    if (!selectedPlanId) {
      setError("Wajib memilih salah satu paket berlangganan untuk melanjutkan");
      return;
    }

    const cleanRef = referralCode.trim().toUpperCase();
    if (cleanRef) {
      if (!/^J\d{5}$/.test(cleanRef)) {
        setError("Kode referral adalah ID JargonPayment afiliator, format J diikuti 5 digit, contoh J00002. Kosongkan saja bila tidak punya kode, kolom ini tidak wajib.");
        return;
      }
      try {
        const vr = await fetch(`/api/affiliate/validate?code=${encodeURIComponent(cleanRef)}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
        const vd = await safeParseJson(vr);
        if (vd && vd.valid === false) {
          setError(`${vd.error || "Kode referral tidak valid."} Perbaiki kodenya atau kosongkan, kolom ini tidak wajib.`);
          return;
        }
      } catch { /* server tidak terjangkau: pendaftaran tetap jalan, atribusi dicoba lagi setelah daftar */ }
    }

    setError("");
    if (settings.emailConfigured && settings.emailOtpEnabled !== false) {
      await requestRegisterOtp();
      return;
    }

    completeRegistration();
  };

  return (
    <LandingLayout>
      <div className="flex-1 py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto w-full">
        <div className="text-center mb-10">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            Pendaftaran Akun {settings.appName}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            Buat Akun &amp; Mulai Kendalikan Keuangan
          </h1>
          <p className="text-slate-600 text-sm sm:text-base mt-2.5 max-w-xl mx-auto">
            Lengkapi data diri kamu dan pilih paket langganan yang sesuai untuk memulai.
          </p>
        </div>

        {error && (
          <div role="alert" className="max-w-3xl mx-auto mb-6 bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-2xl text-sm font-medium flex items-center gap-3">
            <X className="w-5 h-5 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-8">
          <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          {/* STEP 1: PILIH PAKET BERLANGGANAN */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 pb-4 border-b border-slate-100">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 1</span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Crown className="w-5 h-5 text-[#2563EB]" />
                  Pilih Paket Berlangganan
                </h2>
              </div>
              <div className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 self-start sm:self-auto font-medium">
                Wajib memilih salah satu opsi
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                const isTrial = plan.id === "free_trial";
                const isTrialDisabled = isTrial && isTrialUsedForEmail;

                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${plan.name}, ${plan.durationLabel}${isTrialDisabled ? ", uji coba sudah diklaim" : ""}`}
                    onClick={() => handleSelectPlan(plan.id)}
                    disabled={isTrialDisabled}
                    className={`relative p-5 rounded-2xl transition-all flex flex-col justify-between text-left border ${
                      isTrialDisabled
                        ? "bg-slate-50 border-slate-200 opacity-55 cursor-not-allowed"
                        : isSelected
                        ? "bg-blue-50/40 border-[#2563EB] ring-2 ring-blue-500/20 shadow-sm cursor-pointer"
                        : "bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50/70 cursor-pointer"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center border-2 transition-all ${
                            isTrialDisabled
                              ? "border-slate-300 bg-slate-100 text-slate-400"
                              : isSelected
                              ? "border-[#2563EB] bg-[#2563EB] text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          {isTrialDisabled && <X className="w-3 h-3" />}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                          {isTrial ? (
                            <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                          ) : (
                            <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                          )}
                          <span>{plan.durationShort}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-extrabold text-slate-900">{plan.name}</h3>
                        {plan.popular && (
                          <span className="text-[10px] font-bold uppercase text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                            {plan.badge}
                          </span>
                        )}
                      </div>

                      <div
                        className={`mt-2.5 p-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                          isTrialDisabled
                            ? "bg-slate-100 text-slate-400"
                            : isTrial
                            ? "bg-blue-50 text-[#1D4ED8]"
                            : "bg-slate-50 text-slate-600"
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span>{isTrialDisabled ? "Trial 1x Sudah Diklaim" : plan.durationLabel}</span>
                      </div>

                      <div className="mt-4 mb-2 tabular-nums">
                        {plan.originalPrice && (
                          <div className="text-xs text-slate-400 line-through font-medium">
                            Rp {plan.originalPrice.toLocaleString("id-ID")}
                          </div>
                        )}
                        <div className="text-2xl font-extrabold text-slate-900">
                          {plan.price === 0 ? (
                            <span className={isTrialDisabled ? "text-slate-400" : "text-emerald-600"}>
                              Gratis (Rp 0)
                            </span>
                          ) : (
                            <span>Rp {plan.price.toLocaleString("id-ID")}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {isTrialDisabled
                            ? "Hanya bisa 1x per email"
                            : isTrial
                            ? "Mulai uji coba instan"
                            : plan.tagline}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5">
                      {plan.features.slice(0, 3).map((feat, i) => (
                        <div key={i} className="text-[11px] text-slate-600 flex items-start gap-1.5">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isSelected ? "text-[#2563EB]" : "text-emerald-600"
                            }`}
                          />
                          <span className="leading-tight">{feat}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-slate-500 font-medium">Paket yang kamu Pilih:</div>
                  <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                    <span className="text-[#2563EB]">{selectedPlan.name}</span> &bull; {selectedPlan.durationLabel}{" "}
                    {selectedPlan.price > 0 ? `(Rp ${selectedPlan.price.toLocaleString("id-ID")})` : "(Rp 0 / Trial)"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={scrollToForm}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs transition-colors shadow-sm self-start sm:self-auto"
              >
                <span>Isi Nama &amp; Email</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* STEP 2: DATA AKUN PENGGUNA */}
          <div
            ref={formSectionRef}
            id="account-info-section"
            className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 scroll-mt-24"
          >
            <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-5">
              <div className="border-b border-slate-100 pb-4 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">Langkah 2</span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                    Informasi Akun kamu
                  </h2>
                </div>
                <span className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 font-medium">
                  Lengkapi Data Diri
                </span>
              </div>

              <div>
                <label htmlFor="register-name" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="register-name"
                  name="name"
                  autoComplete="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm sm:text-base outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="register-email" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Email Akun <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm sm:text-base outline-none transition-all"
                  placeholder="nama.kamu@email.com"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Gunakan email aktif yang bisa menerima kode verifikasi (OTP).
                </div>
              </div>

              <div>
                <label htmlFor="register-city" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kota Domisili <span className="text-rose-500">*</span>
                </label>
                <input
                  id="register-city"
                  name="city"
                  autoComplete="address-level2"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm sm:text-base outline-none transition-all"
                  placeholder="Contoh: Jakarta"
                />
              </div>

              <div>
                <label htmlFor="register-referral" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kode Referral <span className="text-slate-400 font-medium">(tidak wajib)</span>
                </label>
                <input
                  id="register-referral"
                  name="referralCode"
                  type="text"
                  value={referralCode}
                  onChange={(e) => { setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")); setReferralMsg(""); }}
                  onBlur={async () => {
                    const code = referralCode.trim().toUpperCase();
                    if (!code) return;
                    try {
                      const r = await fetch(`/api/affiliate/validate?code=${encodeURIComponent(code)}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
                      const d = await safeParseJson(r);
                      setReferralMsg(d?.valid ? "Kode referral valid, terima kasih sudah mendukung afiliator kamu." : (d?.error || "Kode referral tidak ditemukan."));
                    } catch { setReferralMsg(""); }
                  }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm sm:text-base outline-none transition-all uppercase"
                  placeholder="Contoh: J00002 (boleh dikosongkan)"
                  autoComplete="off"
                />
                <div className="text-xs text-slate-500 mt-1.5">
                  Punya kode dari afiliator? Kode referral sama dengan ID JargonPayment afiliator itu, contoh J00002. Tidak punya? Kosongkan saja, pendaftaran tetap jalan.
                </div>
                {referralMsg && (
                  <div role="status" className={`text-xs mt-1.5 font-medium ${referralMsg.includes("valid,") ? "text-emerald-600" : "text-rose-600"}`}>{referralMsg}</div>
                )}
              </div>

              <div>
                <label htmlFor="register-password" className="block text-sm font-bold text-slate-700 mb-1.5">
                  Kata Sandi <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    name="password"
                    autoComplete="new-password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    maxLength={64}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-11 text-slate-900 text-sm sm:text-base outline-none transition-all"
                    placeholder="8-64 karakter, huruf besar/kecil, angka, spesial"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!isPasswordValid || !name.trim() || !email.trim() || otpLoading}
                  className={`w-full min-h-[48px] py-3.5 px-5 font-bold rounded-xl text-sm sm:text-base flex items-center justify-center gap-2 transition-all ${
                    !isPasswordValid || !name.trim() || !email.trim() || otpLoading
                      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20"
                  }`}
                >
                  {otpLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Mengirim Kode verifikasi (OTP) ke Email...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {selectedPlan.id === "free_trial"
                          ? "Daftar dan lanjut ke pembayaran (uji coba gratis Rp0)"
                          : `Daftar & Lanjut ke Pembayaran (${selectedPlan.name})`}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                  Kriteria Keamanan Password
                </h3>
                <div className="space-y-2 text-xs">
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.length ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.length ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>8-64 karakter</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.uppercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.uppercase ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Huruf kapital (A-Z)</span>
                  </div>
<div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.lowercase ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.lowercase ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Huruf kecil (a-z)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.number ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.number ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Mengandung angka (0-9)</span>
                  </div>
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${
                      criteria.special ? "bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/80" : "bg-slate-50 text-slate-500 border border-slate-100"
                    }`}
                  >
                    {criteria.special ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>Karakter spesial (!@#$%^&amp;*)</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#2563EB]" />
                  Jaminan Privasi &amp; Layanan
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Data keuangan kamu dienkripsi secara aman dan privasi kamu terlindungi. Kamu dapat mengupgrade, mengubah, atau memperpanjang paket kapan saja melalui menu Profil di web.
                </p>
                <div className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
                  Sudah punya akun sebelumnya?{" "}
                  <Link to="/login" className="text-[#2563EB] hover:text-[#1D4ED8] font-bold">
                    Masuk di sini
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Email OTP Verification Modal */}
      {otpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-otp-title"
          className="fixed inset-0 z-50 flex overflow-y-auto overscroll-contain touch-pan-y p-4 bg-slate-900/50 backdrop-blur-sm"
          onKeyDown={(e) => { if (e.key === "Escape") setOtpModalOpen(false); }}
        >
          <div className="mx-auto mt-auto sm:m-auto bg-white border border-slate-200 rounded-3xl w-full max-w-md [max-height:none!important] touch-pan-y p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="register-otp-title" className="text-lg font-extrabold text-slate-900">Verifikasi Email OTP</h3>
                  <p className="text-xs text-slate-500">Keamanan pendaftaran akun</p>
                </div>
              </div>
              <button
                type="button"
                data-modal-close
                aria-label="Tutup verifikasi OTP"
                onClick={() => setOtpModalOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {otpInfo && (
              <div role="status" className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-start gap-2">
                <Mail className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{otpInfo}</span>
              </div>
            )}

            {otpError && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <X className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{otpError}</span>
              </div>
            )}

            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <label htmlFor="register-otp" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Masukkan 6 Digit Kode verifikasi (OTP)
                </label>
                <input
                  ref={otpInputRef}
                  id="register-otp"
                  name="otp"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="••••••"
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3.5 text-slate-900 font-mono text-2xl text-center tracking-[0.45em] outline-none tabular-nums"
                />
              </div>

              <button
                type="submit"
                disabled={otpLoading || otpCode.length !== 6}
                className="w-full min-h-[46px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {otpLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Verifikasi &amp; Lanjutkan</span>
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
              <span>Tidak menerima email? Cek folder Spam.</span>
              <button
                type="button"
                disabled={resendCooldown > 0 || otpLoading}
                onClick={requestRegisterOtp}
                className="min-h-[44px] px-2 text-[#2563EB] hover:text-[#1D4ED8] font-bold disabled:text-slate-400"
              >
                {resendCooldown > 0 ? `Kirim Ulang (${resendCooldown}s)` : "Kirim Ulang OTP"}
              </button>
            </div>
          </div>
        </div>
      )}
    </LandingLayout>
  );
}
