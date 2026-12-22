import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Mail, KeyRound, Lock, CheckCircle2, AlertCircle, Loader2, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";

export default function ForgotPassword() {
  const [searchParams] = useSearchParams();
  const nextParam = searchParams.get("next") || "";
  const safeNext = /^\/(checkout|app|affiliate)(\/|\?|$)/.test(nextParam) && !/[\\\u0000-\u001f]/.test(nextParam) ? nextParam : "";
  const loginHref = safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login";
  const [step, setStep] = useState<"email" | "verify" | "done">("email");
  const [email, setEmail] = useState(() => (searchParams.get("email") || "").trim().toLowerCase());
  const [resendCooldown, setResendCooldown] = useState(0);
  useEffect(() => { if (resendCooldown <= 0) return; const t = setTimeout(() => setResendCooldown((v) => v - 1), 1000); return () => clearTimeout(t); }, [resendCooldown]);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  const passwordValid = newPassword.length >= 8 && newPassword.length <= 64 && /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword) && /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(newPassword);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loading || resendCooldown > 0) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setError("Masukkan alamat email yang valid, misalnya nama@email.com"); return; }
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), purpose: "reset_password" }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setError(data.error || "Gagal mengirim kode OTP. Pastikan layanan email sudah aktif.");
      } else {
        setInfo(data.message || "Kode OTP 6 digit telah dikirim ke email kamu.");
        setResendCooldown(30);
        setStep("verify");
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!/^\d{6}$/.test(otp.trim())) { setError("Masukkan kode OTP 6 digit dari email kamu."); return; }
    if (!passwordValid) { setError("Kata sandi baru minimal 8 karakter dan memuat huruf besar, huruf kecil, angka, serta karakter spesial."); return; }
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          newPassword,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setError(data.error || "Gagal mereset kata sandi.");
      } else {
        setNewPassword(""); setOtp(""); setShowPassword(false); setStep("done");
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="text-center mb-6">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center mb-3.5">
              <KeyRound className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-1.5">Lupa Password</h1>
            <p className="text-slate-500 text-sm">
              {step === "email" && "Masukkan email kamu untuk menerima kode OTP 6 digit."}
              {step === "verify" && "Masukkan kode OTP dari email dan kata sandi baru kamu."}
              {step === "done" && "Kata sandi kamu telah berhasil diperbarui."}
            </p>
          </div>

          {error && (
            <div ref={errorRef} role="alert" className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 scroll-mt-24">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {info && step === "verify" && (
            <div role="status" className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-700 p-3.5 rounded-xl text-xs font-medium">
              {info}
            </div>
          )}

          {step === "email" && (
            <form noValidate className="space-y-4" onSubmit={handleSendOtp}>
              <div>
                <label htmlFor="forgot-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Email Terdaftar
                </label>
                <input
                  type="email"
                  id="forgot-email"
                  name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="send"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  placeholder="nama@gmail.com"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
              </div>
              <button
                type="submit"
                disabled={loading || resendCooldown > 0} aria-busy={loading}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{resendCooldown > 0 ? `Kirim ulang dalam ${resendCooldown} detik` : "Kirim Kode verifikasi (OTP)"}</span>
              </button>
            </form>
          )}

          {step === "verify" && (
            <form noValidate className="space-y-4" onSubmit={handleResetPassword}>
              <div>
                <label htmlFor="forgot-otp" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Kode OTP (6 Digit)
                </label>
                <input
                  type="text"
                  id="forgot-otp"
                  name="otp"
                  autoFocus
                  inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" aria-label="Kode OTP 6 digit" enterKeyHint="next"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => { setOtp(e.target.value.replace(/\D/g, "")); setError(""); }}
                  placeholder="123456"
                  className="w-full min-h-[48px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3 text-slate-900 font-mono text-center tracking-[0.4em] text-lg outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="forgot-new-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  Kata Sandi Baru
                </label>
                <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  id="forgot-new-password"
                  name="new-password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} enterKeyHint="done" aria-describedby="forgot-password-hint"
                  required
                  minLength={8}
                  maxLength={64}
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); setError(""); }}
                  onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onBlur={() => setCapsLock(false)}
                  placeholder="Minimal 8 karakter, huruf besar, kecil, angka, spesial"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 min-w-[44px] min-h-[44px] grid place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2" aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={showPassword}>{showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                </div>
                {capsLock && <p role="status" aria-live="polite" className="mt-1.5 text-xs font-semibold text-amber-700">Caps Lock menyala — huruf kata sandi jadi besar semua, kata sandi bisa tidak cocok.</p>}
                <p id="forgot-password-hint" role="status" aria-live="polite" className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Minimal 8 karakter, ada huruf besar, huruf kecil, angka, dan karakter spesial. Tombol simpan aktif setelah OTP 6 digit dan kriteria ini terpenuhi{passwordValid ? " — kriteria kata sandi sudah terpenuhi." : "."}
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6 || !passwordValid} aria-busy={loading}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Simpan Password Baru</span>
              </button>

              <button type="button" disabled={loading || resendCooldown > 0} onClick={() => void handleSendOtp()} className="w-full min-h-[44px] py-2 text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] disabled:opacity-60 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{resendCooldown > 0 ? `Kirim ulang OTP dalam ${resendCooldown} detik` : "Kirim ulang OTP"}</button>
              <button
                type="button"
                onClick={() => { setStep("email"); setOtp(""); setNewPassword(""); setShowPassword(false); setError(""); setInfo(""); }}
                className="w-full min-h-[44px] py-2 text-xs text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Ganti email atau kirim ulang OTP
              </button>
            </form>
          )}

          {step === "done" && (
            <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-5 rounded-2xl text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <p className="text-sm font-medium">
                Password kamu berhasil direset. Silakan masuk kembali menggunakan password baru kamu.
              </p>
              <Link
                to={loginHref}
                className="inline-flex items-center justify-center w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Masuk ke Login
              </Link>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            Kembali ke{" "}
            <Link to={loginHref} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
              Halaman Login
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
