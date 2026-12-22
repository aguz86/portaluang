import React, { useState } from "react";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Mail, KeyRound, Lock, CheckCircle2, AlertCircle, Loader2, ArrowLeft } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";

export default function ForgotPassword() {
  const [step, setStep] = useState<"email" | "verify" | "done">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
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
        setStep("done");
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
            <div role="alert" className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5">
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
            <form className="space-y-4" onSubmit={handleSendOtp}>
              <div>
                <label htmlFor="forgot-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Email Terdaftar
                </label>
                <input
                  id="forgot-email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Kirim Kode verifikasi (OTP)</span>
              </button>
            </form>
          )}

          {step === "verify" && (
            <form className="space-y-4" onSubmit={handleResetPassword}>
              <div>
                <label htmlFor="forgot-otp" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Kode OTP (6 Digit)
                </label>
                <input
                  id="forgot-otp"
                  name="otp"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  autoFocus
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                  className="w-full min-h-[48px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3 text-slate-900 font-mono text-center tracking-[0.4em] text-lg outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="forgot-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  Kata Sandi Baru
                </label>
                <input
                  id="forgot-password"
                  name="newPassword"
                  autoComplete="new-password"
                  type="password"
                  required
                  minLength={8}
                  maxLength={64}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8-64 karakter, huruf besar/kecil, angka, spesial"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Simpan Password Baru</span>
              </button>

              <button
                type="button"
                onClick={() => setStep("email")}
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
                to="/login"
                className="inline-flex items-center justify-center w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-sm transition-colors"
              >
                Masuk ke Login
              </Link>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            Kembali ke{" "}
            <Link to="/login" className="text-[#2563EB] hover:text-[#1D4ED8] font-bold">
              Halaman Login
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
