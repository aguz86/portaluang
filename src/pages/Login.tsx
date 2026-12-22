import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { setUserAuthSession, getRememberedEmail } from "../utils/auth";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";
import { Check, Eye, EyeOff, Lock, Mail, ArrowRight } from "lucide-react";

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(input, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
}

// Pesan server hanya dipakai bila string non-kosong: payload parsial/rusak
// (objek/angka) tidak boleh masuk state lalu dirender sebagai child React.
function serverText(value: unknown, fallback: string) {
  // Pesan server dipotong 300 karakter: payload rusak/raksasa tidak boleh
  // membuat banner error memenuhi layar HP dan menenggelamkan form.
  // Karakter kontrol/bidi dari payload rusak dibuang: pesan tidak boleh
  // membalik urutan teks banner atau menyembunyikan sebagian kalimat.
  const clean = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim() : "";
  return clean ? Array.from(clean).slice(0, 300).join("") : fallback;
}

// Email hasil salin-tempel dari WhatsApp/email lain bisa membawa karakter
// fullwidth (nama＠email.com) dan zero-width tak terlihat: normalisasi
// NFKC + buang zero-width dulu agar alamat yang sebenarnya sah tidak
// ditolak, dan bentuk yang dikirim ke server sama dengan yang divalidasi.
function cleanEmail(value: string) {
  // Salin-tempel dari header email bisa berbentuk "Nama <nama@email.com>"
  // dan domain bisa membawa titik akar FQDN (nama@email.com.): keduanya
  // alamat yang sama, sebelumnya ditolak padahal OTP/server mengenalnya.
  // Titik akar hanya satu yang dibuang; ".." di akhir tetap tidak valid.
  const normalized = value.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
  // Bentuk angle hanya diterima bila seluruh isian memang header email
  // ("Nama <email>" / "<email>"): teks bebas yang memuat <email> di tengah
  // kalimat tidak boleh diam-diam memilih alamat itu. Tautan mailto:
  // hasil salin dari halaman kontak adalah alamat yang sama.
  // Display name berkutip boleh memuat @ ("Budi @ kantor" <email>),
  // tetapi alamat telanjang di depan kurung tetap ditolak agar dua
  // alamat tidak diam-diam memilih yang di kurung. Bentuk
  // <mailto:email> dan mailto:<email> hasil salin tautan juga alamat sama.
  // Display name berkutip boleh memuat kutip ter-escape ("Budi \"Boss\" @
  // kantor") dan bentuk kutip tunggal dari klien email lain ('Budi @
  // kantor'): keduanya header sah yang sebelumnya ditolak. Alamat
  // telanjang ber-@ di depan kurung tetap ditolak (dua alamat).
  const angle = normalized.match(/^(?:"(?:\\.|[^"\\])*"|'[^']*'|[^<>@"])*<([^<>]+)>$/);
  let raw = angle ? angle[1].trim() : normalized;
  const isMailto = /^mailto:/i.test(raw);
  if (isMailto) raw = raw.replace(/^mailto:/i, "").split(/[?#]/)[0].trim();
  if (/^<[^<>]+>$/.test(raw)) raw = raw.slice(1, -1).trim();
  let decoded = raw;
  if (isMailto) { try { decoded = decodeURIComponent(raw); } catch { /* bentuk rusak tetap divalidasi apa adanya */ } }
  // Salin dari kalimat/chat bisa terbungkus kurung "(nama@email.com)"
  // atau membawa tanda baca akhir kalimat "nama@email.com," / ");":
  // domain sah tidak pernah berakhir tanda baca itu, jadi buang agar
  // alamat yang sama tidak ditolak. Titik akar FQDN tetap ditangani
  // sesudahnya dan ".." di akhir tetap tidak valid.
  decoded = decoded.trim();
  if (/^\([^()\s]+\)$/.test(decoded) || /^\[[^\[\]\s]+\]$/.test(decoded)) decoded = decoded.slice(1, -1).trim();
  decoded = decoded.replace(/[,;:)\]}]+$/, "");
  return decoded.trim().toLowerCase().replace(/@([^@]+)\.$/, "@$1");
}

// Email divalidasi setegas email akun: regex longgar lama menerima titik
// tepi/dobel di bagian lokal dan label domain berhubung di tepi
// (a..b@c.com, .a@c.com, a@-c.com) yang kemudian ditolak server/OTP
// membingungkan. Domain IDN wajib bentuk punycode (xn--...).
function isValidEmail(value: string) {
  const email = cleanEmail(value);
  if (!email || email.length > 254) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+$/.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  // TLD IDN bentuk punycode (xn--p1ai) sah; "xn--" kosong/berakhir hubung tidak.
  return /^[a-z]{2,}$/.test(tld) || /^xn--[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(tld);
}

// Tujuan sesudah auth hanya rute internal yang benar-benar di bawah prefix
// sah: segmen "." / ".." (termasuk %2e), segmen kosong "//", spasi, dan
// backslash ter-encode tidak boleh lolos lalu dinormalisasi browser/router
// menjadi halaman lain (mis. /app/../admin).
function safeNextPath(value: string, prefixes: string) {
  // Param next raksasa dari tautan luar tidak boleh jadi href/navigate
  // ribuan karakter: rute internal sah jauh di bawah batas ini.
  // Tautan hasil salin-tempel bisa fullwidth (／ａｐｐ) / ber-zero-width:
  // normalisasi dulu, lalu semua cek keamanan di bawah tetap berlaku
  // pada bentuk ternormalisasi (／app/%２ｅ%２ｅ/admin tetap ditolak).
  value = value.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "");
  if (value.length > 512) return "";
  // Tautan salin-tempel bisa relatif tanpa garis miring awal
  // ("app/dashboard") atau berkapital di segmen pertama
  // ("/APP/dashboard", router tidak peka kapital): kanonikkan hanya
  // segmen prefix sah, sisa path/query/fragment tidak diubah.
  const rel = value.match(new RegExp(`^(${prefixes})(/|\\?|#|$)`, "i"));
  if (rel) value = "/" + value;
  const cap = value.match(new RegExp(`^/(${prefixes})(?=/|\\?|#|$)`, "i"));
  if (cap) value = "/" + cap[1].toLowerCase() + value.slice(1 + cap[1].length);
  if (!new RegExp(`^/(${prefixes})(/|\\?|#|$)`).test(value)) return "";
  // Karakter kontrol (mentah/ter-encode) ditolak di mana pun, tetapi
  // %2e/%2f/%5c dan backslash hanya berbahaya di pathname: di query/
  // fragment itu nilai data sah (mis. ?plan=a%2Fb) yang sebelumnya
  // membuang tujuan affiliate/checkout ke dashboard.
  if (/[\s\u0000-\u001f\u007f]/.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) return "";
  const pathname = value.split(/[?#]/)[0];
  if (/\\/.test(pathname) || /%(?:2e|2f|5c)/i.test(pathname)) return "";
  if (pathname.split("/").some((seg) => seg === "." || seg === "..")) return "";
  if (pathname.includes("//")) return "";
  return value;
}

// Token sesi/claim dari payload rusak tidak boleh tersimpan apa adanya:
// spasi tepi membuat header Authorization beda dari token asli, spasi/
// kontrol di tengah dan token raksasa adalah payload korup, bukan sesi sah.
function cleanAuthToken(value: unknown) {
  if (typeof value !== "string") return "";
  const token = value.trim();
  return token && token.length <= 8192 && !/[\s\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/.test(token) ? token : "";
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { settings } = useGlobalSettings();
  const { lang } = useLanguage();
  const en = lang === "en";
  const nextParam = searchParams.get("next") || "";
  const safeNext = safeNextPath(nextParam, "checkout|app|affiliate");
  const nextPlan = safeNext ? new URLSearchParams((safeNext.split("?")[1] || "").split("#")[0]).get("plan") : null;

  // Email dari alur lupa kata sandi (?email=) didahulukan bila valid agar
  // pengguna tidak mengetik ulang; param rusak diabaikan, pakai email teringat.
  // Email teringat dari storage juga diguard seperti param ?email=:
  // nilai rusak/berkapital/ber-spasi di storage tidak boleh langsung
  // terisi lalu ditolak saat Masuk ditekan.
  const [email, setEmail] = useState(() => { const v = cleanEmail(searchParams.get("email") || ""); if (isValidEmail(v)) return v; const remembered = cleanEmail(getRememberedEmail() || ""); return isValidEmail(remembered) ? remembered : ""; });
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  // Durasi "Ingat Saya" diatur admin (userRememberDays 1–90 hari di
  // /api/session-settings, sama seperti yang dipakai setUserAuthSession):
  // label tidak boleh hardcode 30 hari bila admin mengubahnya.
  const [rememberDays, setRememberDays] = useState(30);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithTimeout("/api/session-settings", {}, 8000);
        const data = await safeParseJson(res);
        // Angka hasil salin-tempel admin (fullwidth/zero-width) tetap
        // terbaca; hex/notasi ilmiah data rusak tetap ditolak.
        const daysText = typeof data?.userRememberDays === "string" ? data.userRememberDays.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim() : "";
        const days = typeof data?.userRememberDays === "number" ? data.userRememberDays : /^\d+(\.\d+)?$/.test(daysText) ? Number(daysText) : NaN;
        if (!cancelled && res.ok && data?.success === true && Number.isFinite(days)) {
          setRememberDays(Math.min(90, Math.max(1, Math.floor(days))));
        }
      } catch { /* tetap label bawaan 30 hari */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  // Error yang sama persis berulang (klik lagi tanpa mengubah isian)
  // sebelumnya tidak memicu efek scroll dan role=alert tidak mengumumkan
  // ulang karena state/node tidak berubah: seq memaksa keduanya jalan lagi.
  const showError = (msg: string) => { setError(msg); setErrorSeq((s) => s + 1); };
  const [claimRequired, setClaimRequired] = useState(false);
  // Guard ref sinkron: state loading belum tentu ter-render saat Enter/klik
  // kedua datang di tick yang sama, dua request login bisa terkirim.
  const loginInFlightRef = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [error, errorSeq]);
  // appName admin hanya berisi karakter format/bidi tidak boleh tampil
  // kosong/membalik teks judul: bersihkan seperti pesan server, lalu
  // jatuh ke nama bawaan bila tidak ada huruf yang tersisa.
  const appNameClean = typeof settings?.appName === "string" ? settings.appName.replace(/[\u0000-\u001f\u007f\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, " ").replace(/\s+/g, " ").trim() : "";
  const appName = appNameClean ? Array.from(appNameClean).slice(0, 80).join("") : "Portal Uang";
  // Email valid yang sudah diketik dibawa ke Register (sama seperti ke
  // lupa kata sandi) agar pengguna tidak mengetik ulang; email rusak tidak.
  const registerHref = (() => { const params = new URLSearchParams(); if (nextPlan) params.set("plan", nextPlan); if (safeNext) params.set("next", safeNext); if (isValidEmail(email)) params.set("email", cleanEmail(email)); const qs = params.toString(); return qs ? `/register?${qs}` : "/register"; })();
  // Email belum valid jangan dibawa ke lupa kata sandi: form di sana
  // langsung terisi alamat yang pasti ditolak OTP.
  const forgotHref = `/forgot-password${isValidEmail(email) ? `?email=${encodeURIComponent(cleanEmail(email))}` : ""}${safeNext ? `${isValidEmail(email) ? "&" : "?"}next=${encodeURIComponent(safeNext)}` : ""}`;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || loginInFlightRef.current) return;
    setError("");
    if (!isValidEmail(email)) {
      showError(en ? "Enter a valid email address, e.g. name@email.com" : "Masukkan alamat email yang valid, misalnya nama@email.com");
      return;
    }
    if (!password) {
      showError(en ? "Enter your password" : "Masukkan kata sandi kamu");
      return;
    }

    // Snapshot isian yang dikirim: sesi harus tercatat untuk email yang
    // benar-benar diautentikasi server, bukan isian yang diganti di tengah jalan.
    const submittedEmail = cleanEmail(email);
    const submittedRememberMe = rememberMe;
    loginInFlightRef.current = true;
    setLoading(true);
    setClaimRequired(false);

    try {
      const res = await fetchWithTimeout("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: submittedEmail, password, rememberMe: submittedRememberMe }),
      });
      const data = await safeParseJson(res);
      const authToken = cleanAuthToken(data?.token);
      if (res.ok && data?.success === true && authToken) {
        await setUserAuthSession(submittedEmail, submittedRememberMe, authToken, data.expiresAt);
        navigate(safeNext || "/app/dashboard");
        return;
      }
      if (data?.code === "legacy_claim_required") {
        // Jangan buat sesi palsu tanpa token: checkout/affiliate/WD akan
        // menolak 401 padahal header tampil login. Klaim via OTP email.
        setClaimRequired(true);
        showError(serverText(data?.error, en ? "This legacy account must be claimed first via email OTP." : "Akun lama ini perlu diklaim dulu lewat kode OTP email."));
        return;
      }
      showError(data?.success === true ? (en ? "Your sign-in session was not created. Try again; if it keeps happening, claim the account via email OTP." : "Sesi login belum terbentuk. Coba masuk lagi; bila berulang, klaim akun lewat OTP email.") : serverText(data?.error, en ? "Incorrect email or password." : "Email atau kata sandi salah."));
      return;
    } catch {
      showError(en ? "Could not connect to the server. Check your connection and try again." : "Gagal terhubung ke server. Periksa koneksi lalu coba lagi.");
      return;
    } finally {
      loginInFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="text-center mb-7">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center mb-3.5">
              <Lock aria-hidden="true" className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-1.5">
              {en ? "Welcome Back" : "Selamat Datang Kembali"}
            </h1>
            <p className="text-slate-500 text-sm">
              {en ? "Sign in to your " : "Masuk ke akun "}<span className="font-semibold text-slate-700 break-words [overflow-wrap:anywhere]">{appName}</span>{en ? " account." : " kamu."}
            </p>
          </div>

          {error && (
            <div key={errorSeq} ref={errorRef} role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm mb-5 font-medium scroll-mt-24 break-words [overflow-wrap:anywhere]">
              {error}
              {claimRequired && (
                <Link to={forgotHref} aria-disabled={loading} onClick={(e) => { if (loading) e.preventDefault(); }} className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
                  {en ? "Claim account via email OTP" : "Klaim akun lewat OTP email"}
                </Link>
              )}
            </div>
          )}

          <form noValidate className="space-y-4" onSubmit={handleLogin}>
            <div>
              <label htmlFor="login-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Mail aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                {en ? "Account Email" : "Email Akun"}
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
                required
                disabled={loading}
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(""); setClaimRequired(false); }}
                placeholder={en ? "name@email.com" : "nama@email.com"}
                className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Lock aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                  {en ? "Password" : "Kata Sandi"}
                </label>
                <Link
                  to={forgotHref}
                  aria-disabled={loading}
                  onClick={(e) => { if (loading) e.preventDefault(); }}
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
                  disabled={loading}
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
                  disabled={loading}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-600 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  title={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-label={showPassword ? (en ? "Hide password" : "Sembunyikan kata sandi") : (en ? "Show password" : "Tampilkan kata sandi")}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}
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
                    disabled={loading}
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
                    {rememberMe && <Check aria-hidden="true" className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </div>
                </div>

                <div className="flex-1 text-left">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>{en ? `Remember Me (Stay Signed In ${rememberDays} Days)` : `Ingat Saya (Tetap Login ${rememberDays} Hari)`}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-[#2563EB] font-bold border border-blue-200/80">
                      {rememberDays} {en ? "Days" : "Hari"}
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
              <span>{loading ? (en ? "Processing..." : "Memproses...") : (en ? "Go to Dashboard" : "Masuk ke Dashboard")}</span>
              <ArrowRight aria-hidden="true" className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            {en ? "No account yet?" : "Belum punya akun?"}{" "}
            <Link to={registerHref} aria-disabled={loading} onClick={(e) => { if (loading) e.preventDefault(); }} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 rounded-lg">
              {en ? "Register now" : "Daftar sekarang"}
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
