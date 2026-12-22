import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { setUserAuthSession, getRememberedEmail } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";
import { Check, Eye, EyeOff, Lock, Mail, ArrowRight } from "lucide-react";

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();
  const { lang } = useLanguage();
  const en = lang === "en";
  const nextParam = searchParams.get("next") || "";
  const safeNext = /^\/(checkout|app|affiliate)(\/|\?|$)/.test(nextParam) && !/[\\\u0000-\u001f]/.test(nextParam) ? nextParam : "";
  const nextPlan = safeNext ? new URLSearchParams(safeNext.split("?")[1] || "").get("plan") : null;

  const [email, setEmail] = useState(() => getRememberedEmail() || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [capsLock, setCapsLock] = useState(false);
  const [claimRequired, setClaimRequired] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  const registerHref = `/register${nextPlan||safeNext ? `?${[nextPlan?`plan=${encodeURIComponent(nextPlan)}`:"",safeNext?`next=${encodeURIComponent(safeNext)}`:""].filter(Boolean).join("&")}` : ""}`;
  const forgotHref = `/forgot-password?email=${encodeURIComponent(email.trim().toLowerCase())}${safeNext ? `&next=${encodeURIComponent(safeNext)}` : ""}`;

  useEffect(() => {
    const remembered = getRememberedEmail();
    if (remembered) {
      setEmail(remembered);
      setRememberMe(true);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError(en ? "Enter a valid email address, e.g. name@email.com" : "Masukkan alamat email yang valid, misalnya nama@email.com");
      return;
    }
    if (!password) {
      setError(en ? "Enter your password" : "Masukkan kata sandi kamu");
      return;
    }
    setLoading(true);
    setClaimRequired(false);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password, rememberMe }),
      });
      const data = await safeParseJson(res);
      if (data?.success && data.token) {
        await setUserAuthSession(email.trim().toLowerCase(), rememberMe, data.token, data.expiresAt);
        navigate(safeNext || "/app/dashboard");
        return;
      }
      if (data?.code === "legacy_claim_required") {
        // Jangan buat sesi palsu tanpa token: checkout/affiliate/WD akan
        // menolak 401 padahal header tampil login. Klaim via OTP email.
        setClaimRequired(true);
        setError(data?.error || (en ? "This legacy account must be claimed first via email OTP." : "Akun lama ini perlu diklaim dulu lewat kode OTP email."));
        return;
      }
      setError(data?.success ? (en ? "Your sign-in session was not created. Try again; if it keeps happening, claim the account via email OTP." : "Sesi login belum terbentuk. Coba masuk lagi; bila berulang, klaim akun lewat OTP email.") : (data?.error || (en ? "Incorrect email or password." : "Email atau kata sandi salah.")));
      return;
    } catch {
      setError(en ? "Could not connect to the server. Check your connection and try again." : "Gagal terhubung ke server. Periksa koneksi lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="text-center mb-7">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center mb-3.5">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-1.5">
              {en ? "Welcome Back" : "Selamat Datang Kembali"}
            </h1>
            <p className="text-slate-500 text-sm">
              {en ? "Sign in to your " : "Masuk ke akun "}<span className="font-semibold text-slate-700">{settings.appName}</span>{en ? " account." : " Kamu."}
            </p>
          </div>

          {error && (
            <div ref={errorRef} role="alert" className="scroll-mt-24 bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm mb-5 font-medium">
              {error}
              {claimRequired && (<Link to={forgotHref} className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{en ? "Claim account via email OTP" : "Klaim akun lewat OTP email"}</Link>)}
            </div>
          )}

          <form noValidate className="space-y-4" onSubmit={handleLogin}>
            <div>
              <label htmlFor="login-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                {en ? "Account Email" : "Email Akun"}
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
                required
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(""); setClaimRequired(false); }}
                placeholder={en ? "name@email.com" : "nama@email.com"}
                className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  {en ? "Password" : "Kata Sandi"}
                </label>
                <Link
                  to={forgotHref}
                  className="inline-flex min-h-[44px] items-center text-xs text-[#2563EB] hover:text-[#1D4ED8] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg"
                >
                  {en ? "Forgot password?" : "Lupa kata sandi?"}
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  autoComplete="current-password" autoCapitalize="none" spellCheck={false} enterKeyHint="go"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(""); setClaimRequired(false); }}
                  onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onBlur={() => setCapsLock(false)}
                  aria-describedby={capsLock ? "login-capslock" : undefined}
                  placeholder={en ? "Enter your password" : "Masukkan kata sandi"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-600 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  title={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-label={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {capsLock && (
              <p id="login-capslock" role="status" className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {en ? "Caps Lock is on. Passwords are case-sensitive." : "Caps Lock menyala. Kata sandi peka huruf besar/kecil."}
              </p>
            )}

            <div className="pt-1">
              <label
                htmlFor="remember-me"
                className="flex items-start gap-3 cursor-pointer select-none group p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70"
              >
                <div className="relative flex items-center justify-center mt-0.5">
                  <input
                    id="remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div
                    aria-hidden="true"
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-[#2563EB] peer-focus-visible:ring-offset-2 ${
                      rememberMe
                        ? "bg-[#2563EB] border-[#2563EB] shadow-sm shadow-blue-600/20"
                        : "bg-white border-slate-300 group-hover:border-slate-400"
                    }`}
                  >
                    {rememberMe && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </div>
                </div>

                <div className="flex-1 text-left">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>{en ? "Remember Me (Stay Signed In 30 Days)" : "Ingat Saya (Tetap Login 30 Hari)"}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-[#2563EB] font-bold border border-blue-200/80">
                      {en ? "30 Days" : "30 Hari"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    {en ? "Your sign-in session stays saved securely so you do not need to re-enter your password." : "Sesi login kamu akan tersimpan aman sehingga tidak perlu memasukkan password berulang kali."}
                  </p>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full min-h-[46px] disabled:opacity-60 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-all shadow-sm shadow-blue-600/20 flex items-center justify-center gap-2 mt-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span>{loading ? (en ? "Processing..." : "Memproses...") : (en ? "Go to Dashboard" : "Masuk ke Halaman Utama")}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            {en ? "No account yet?" : "Belum punya akun?"}{" "}
            <Link to={registerHref} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg">
              {en ? "Register now" : "Daftar sekarang"}
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
