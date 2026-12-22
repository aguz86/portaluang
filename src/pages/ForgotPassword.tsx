import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Mail, KeyRound, Lock, CheckCircle2, AlertCircle, Loader2, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";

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

// Digit non-Latin hasil tempel (Arab-Indic ١٢٣, Devanagari, Bengali, Thai)
// tidak diubah NFKC dan sebelumnya terstrip kosong dari kolom OTP.
function normalizeDigits(value: string) {
  return value.normalize("NFKC").replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const c = ch.codePointAt(0) || 48;
    const base = c >= 0x0E50 ? 0x0E50 : c >= 0x09E6 ? 0x09E6 : c >= 0x0966 ? 0x0966 : c >= 0x06F0 ? 0x06F0 : 0x0660;
    return String(c - base);
  });
}

// Tempel OTP dari SMS/email berformat ("Kode OTP Anda 123456, berlaku
// 5 menit") sebelumnya semua digit digabung lalu dipotong 6 pertama:
// digit tanggal/nomor di depan kode bisa menggeser kode yang terkirim.
// Ambil urutan 6 digit mandiri pertama; bentuk terpisah "123-456"
// tetap digabung seperti sebelumnya.
function cleanOtpInput(value: string) {
  const normalized = normalizeDigits(value);
  // Tempel SMS/email bisa memuat angka 6 digit lain sebelum kode
  // ("Transaksi Rp500000. Kode OTP Anda 123456"): kode yang mengikuti
  // kata kunci OTP/kode/verifikasi didahulukan, termasuk bentuk
  // terpisah "123 456"/"123-456" sesudah kata kunci. Tanpa kata kunci
  // (ketik manual / "123456 adalah kode OTP") perilaku lama tetap.
  // Kata kunci wajib berdiri sendiri: "barcode 123456" / "kodepos
  // 123456" sebelumnya ikut memicu dan memilih angka sesudahnya,
  // mengalahkan kode OTP asli di belakang. Bentuk "kodenya"/"OTP-nya"
  // dan "OTP123456" tetap dikenali.
  for (const kw of normalized.matchAll(/\b(?:otp|kode|verifikasi|verification|code)(?:nya|-nya|s)?(?![a-z])/gi)) {
    // "123456 adalah kode OTP, berlaku sampai 202612": kata kunci
    // sesudah kode tidak boleh membuat tanggal di belakangnya
    // dipilih; lewati kata kunci bentuk "adalah/is your ...".
    if (/(adalah|is your|is the)\b[^0-9]*$/i.test(normalized.slice(Math.max(0, kw.index - 24), kw.index)) || /your\s*$/i.test(normalized.slice(Math.max(0, kw.index - 16), kw.index))) continue;
    const window = normalized.slice(kw.index, kw.index + 80);
    // Bentuk terpisah sesudah kata kunci juga 123.456, 12 34 56, dan
    // 1 2 3 4 5 6 (format SMS umum): sebelumnya hanya 123456/123-456
    // yang dikenali sehingga tempelan berformat dengan angka lain di
    // depan memilih angka yang salah.
    // Yang dipilih kemunculan paling awal di jendela, bukan pola
    // pertama: "OTP 12 34 56 berlaku 202612" kodenya bentuk terpisah
    // di depan, bukan tanggal 6 digit di belakang.
    const near = [/(?:^|\D)(\d{6})(?!\d)/, /(?:^|\D)(\d{3}[\s.-]\d{3})(?!\d)/,
      /(?:^|\D)(\d{2}[\s-]\d{2}[\s-]\d{2})(?!\d)/, /(?:^|\D)(\d(?:[\s-]\d){5})(?!\d)/]
      .map((re) => window.match(re))
      .filter(Boolean)
      .sort((a, b) => (a!.index! + a![0].length - a![1].length) - (b!.index! + b![0].length - b![1].length))[0];
    if (near) return near[1].replace(/\D/g, "");
  }
  const standalone = normalized.match(/(?:^|\D)(\d{6})(?!\d)/);
  return (standalone ? standalone[1] : normalized.replace(/\D/g, "")).slice(0, 6);
}

// Cooldown kirim ulang mengikuti tenggat server bila ada (429/retryAfter):
// tombol yang aktif lagi sebelum server mengizinkan hanya menghasilkan
// error rate-limit berulang yang membingungkan.
function retryAfterSeconds(data: any, res: Response) {
  // Server memakai field retryAfterSec; bentuk lain tetap diterima.
  // Kandidat dicoba berurutan: nilai body 0/rusak tidak boleh menutupi
  // header Retry-After yang sah.
  const candidates = [data?.retryAfterSeconds, data?.retryAfterSec, data?.retryAfter, res.headers.get("retry-after")];
  for (const raw of candidates) {
    let n = NaN;
    if (typeof raw === "number") n = raw;
    else if (typeof raw === "string") {
      const t = raw.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim();
      if (/^\d+(\.\d+)?$/.test(t)) n = Number(t);
      // Tanggal hanya bentuk HTTP-date/ISO datetime yang jelas: string
      // sampah seperti "2027-01-01" sebelumnya terparse Date.parse
      // jadi tanggal masa depan dan mengunci tombol kirim ulang 600 detik.
      else if (/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(t)
        || /^[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/.test(t)
        || /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/.test(t)
        || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(t)) {
        const dateMs = Date.parse(t);
        if (Number.isFinite(dateMs)) n = (dateMs - Date.now()) / 1000;
      }
    }
    if (Number.isFinite(n) && n > 0) return Math.min(600, Math.max(5, Math.ceil(n)));
  }
  return 0;
}

export default function ForgotPassword() {
  const [searchParams] = useSearchParams();
  const nextParam = searchParams.get("next") || "";
  const safeNext = safeNextPath(nextParam, "checkout|app|affiliate");
  const [step, setStep] = useState<"email" | "verify" | "done">("email");
  // Param email dari tautan luar hanya diisi bila valid: alamat rusak
  // tidak boleh langsung terisi lalu pasti ditolak OTP.
  const [email, setEmail] = useState(() => { const v = cleanEmail(searchParams.get("email") || ""); return isValidEmail(v) ? v : ""; });
  // Tautan kembali ke Login memakai email yang sedang diisi/selesai
  // direset, bukan param awal: pengguna yang mengetik email manual (tanpa
  // ?email=) sebelumnya kembali ke login kosong dan mengetik ulang.
  const loginHref = (() => { const params = new URLSearchParams(); const current = cleanEmail(email); if (isValidEmail(current)) params.set("email", current); if (safeNext) params.set("next", safeNext); const qs = params.toString(); return qs ? `/login?${qs}` : "/login"; })();
  const [resendCooldown, setResendCooldown] = useState(0);
  // Cooldown hanya berlaku untuk email tujuan OTP terakhir: mengoreksi
  // email salah ketik boleh langsung kirim, tetapi mengedit bolak-balik
  // kembali ke email yang sama tidak boleh menghapus cooldown-nya.
  const lastOtpEmailRef = useRef("");
  const otpCooldownApplies = resendCooldown > 0 && cleanEmail(email) === lastOtpEmailRef.current;
  // Cooldown dihitung dari tenggat waktu nyata, bukan kurangi-1 tiap detik:
  // timer tab latar diperlambat browser (bisa 1x/menit) sehingga hitungan
  // lama membuat tombol kirim ulang terkunci jauh melewati 30 detik.
  const cooldownUntilRef = useRef(0);
  const startResendCooldown = (seconds: number) => { cooldownUntilRef.current = Date.now() + seconds * 1000; setResendCooldown(seconds); };
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const tick = () => setResendCooldown(Math.max(0, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000)));
    const t = setInterval(tick, 500);
    tick();
    return () => clearInterval(t);
  }, [resendCooldown > 0]);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Guard ref sinkron anti dobel-kirim: state loading belum tentu
  // ter-render saat klik/Enter kedua datang di tick yang sama.
  const authInFlightRef = useRef(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  // Error yang sama persis berulang (klik lagi tanpa mengubah isian)
  // sebelumnya tidak memicu efek scroll dan role=alert tidak mengumumkan
  // ulang karena state/node tidak berubah: seq memaksa keduanya jalan lagi.
  const showError = (msg: string) => { setError(msg); setErrorSeq((s) => s + 1); };
  const [info, setInfo] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [error, errorSeq]);
  // Panjang per code point, bukan unit UTF-16: emoji terhitung 1 karakter
  // seperti bunyi kriterianya, selaras Register.
  const passwordValid = Array.from(newPassword).length >= 8 && Array.from(newPassword).length <= 64 && /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword) && /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(newPassword);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loading || authInFlightRef.current || (resendCooldown > 0 && cleanEmail(email) === lastOtpEmailRef.current)) return;
    if (!isValidEmail(email)) { showError("Masukkan alamat email yang valid, misalnya nama@email.com"); return; }
    setError("");
    setInfo("");
    authInFlightRef.current = true;
    setLoading(true);
    try {
      const res = await fetchWithTimeout("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail(email), purpose: "reset_password" }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || data?.success !== true) {
        const wait = retryAfterSeconds(data, res);
        if (res.status === 429 || wait > 0) { lastOtpEmailRef.current = cleanEmail(email); startResendCooldown(wait || 30); }
        showError(serverText(data?.error, "Gagal mengirim kode OTP. Pastikan layanan email sudah aktif."));
      } else {
        setInfo(serverText(data?.message, "Kode OTP 6 digit telah dikirim ke email kamu."));
        lastOtpEmailRef.current = cleanEmail(email);
        // Kiriman terbaru menggantikan kode sebelumnya: kosongkan isian OTP
        // lama agar tidak terkirim kode yang sudah tidak berlaku.
        setOtp("");
        startResendCooldown(Math.max(30, retryAfterSeconds(data, res)));
        setStep("verify");
        // Tombol kirim ulang menjadi disabled selama cooldown: tanpa ini
        // fokus keyboard jatuh ke body. Arahkan ke kolom OTP yang baru
        // dikosongkan (autoFocus hanya jalan saat langkah verify pertama
        // kali mount, bukan saat kirim ulang).
        requestAnimationFrame(() => otpInputRef.current?.focus({ preventScroll: true }));
      }
    } catch {
      showError("Gagal terhubung ke server.");
    } finally {
      authInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || authInFlightRef.current) return;
    if (!/^\d{6}$/.test(otp.trim())) { showError("Masukkan kode OTP 6 digit dari email kamu."); return; }
    if (!passwordValid) { showError("Kata sandi baru harus 8–64 karakter dan memuat huruf besar, huruf kecil, angka, serta karakter spesial."); return; }
    setError("");
    authInFlightRef.current = true;
    setLoading(true);
    try {
      const res = await fetchWithTimeout("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail(email),
          otp: otp.trim(),
          newPassword,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || data?.success !== true) {
        showError(serverText(data?.error, "Gagal mereset kata sandi."));
      } else {
        setNewPassword(""); setOtp(""); setShowPassword(false); setStep("done");
      }
    } catch {
      showError("Gagal terhubung ke server.");
    } finally {
      authInFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
          <div className="text-center mb-6">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] mx-auto flex items-center justify-center mb-3.5">
              <KeyRound aria-hidden="true" className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-1.5">Lupa Password</h1>
            <p className="text-slate-500 text-sm">
              {step === "email" && "Masukkan email kamu untuk menerima kode OTP 6 digit."}
              {step === "verify" && <>Masukkan kode OTP yang dikirim ke <span className="font-semibold text-slate-700 break-all">{cleanEmail(email)}</span> dan kata sandi baru kamu.</>}
              {step === "done" && "Kata sandi kamu telah berhasil diperbarui."}
            </p>
          </div>

          {error && (
            <div key={errorSeq} ref={errorRef} role="alert" className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 scroll-mt-24 break-words [overflow-wrap:anywhere]">
              <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {info && step === "verify" && (
            <div role="status" className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-700 p-3.5 rounded-xl text-xs font-medium break-words [overflow-wrap:anywhere]">
              {info}
            </div>
          )}

          {step === "email" && (
            <form noValidate className="space-y-4" onSubmit={handleSendOtp}>
              <div>
                <label htmlFor="forgot-email" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Mail aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                  Email Terdaftar
                </label>
                <input
                  type="email"
                  id="forgot-email"
                  name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} enterKeyHint="send"
                  required
                  disabled={loading}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  placeholder="nama@gmail.com"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base sm:text-sm outline-none transition-all"
                />
              </div>
              <button
                type="submit"
                disabled={loading || otpCooldownApplies} aria-busy={loading}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                {loading && <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin motion-reduce:animate-none" />}
                <span>{otpCooldownApplies ? `Kirim ulang dalam ${resendCooldown} detik` : "Kirim Kode verifikasi (OTP)"}</span>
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
                  ref={otpInputRef}
                  type="text"
                  id="forgot-otp"
                  name="otp"
                  autoFocus
                  inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" aria-label="Kode OTP 6 digit" enterKeyHint="next"
                  required
                  disabled={loading}
                  value={otp}
                  onChange={(e) => { setOtp(cleanOtpInput(e.target.value)); setError(""); }}
                  placeholder="123456"
                  className="w-full min-h-[48px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3 text-slate-900 font-mono text-center tracking-[0.4em] text-lg outline-none tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="forgot-new-password" className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <Lock aria-hidden="true" className="w-3.5 h-3.5 text-slate-400" />
                  Kata Sandi Baru
                </label>
                <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  id="forgot-new-password"
                  name="new-password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} enterKeyHint="done" aria-describedby="forgot-password-hint"
                  required
                  minLength={8}
                  disabled={loading}
                  value={newPassword}
                  onChange={(e) => { setNewPassword(e.target.value); setError(""); }}
                  onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onKeyDown={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                  onBlur={() => setCapsLock(false)}
                  placeholder="8–64 karakter, huruf besar, kecil, angka, spesial"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 pr-14 text-slate-900 text-base sm:text-sm outline-none"
                />
                <button type="button" disabled={loading} onClick={() => setShowPassword(!showPassword)} className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 min-w-[44px] min-h-[44px] grid place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2" aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={showPassword}>{showPassword ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}</button>
                </div>
                {capsLock && <p role="status" aria-live="polite" className="mt-1.5 text-xs font-semibold text-amber-700">Caps Lock menyala — huruf kata sandi jadi besar semua, kata sandi bisa tidak cocok.</p>}
                <p id="forgot-password-hint" role="status" aria-live="polite" className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  8–64 karakter, ada huruf besar, huruf kecil, angka, dan karakter spesial. Tombol simpan aktif setelah OTP 6 digit dan kriteria ini terpenuhi{passwordValid ? " — kriteria kata sandi sudah terpenuhi." : "."}
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6 || !passwordValid} aria-busy={loading}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                {loading && <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin motion-reduce:animate-none" />}
                <span>Simpan Password Baru</span>
              </button>

              <button type="button" disabled={loading || resendCooldown > 0} onClick={() => void handleSendOtp()} className="w-full min-h-[44px] py-2 text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] disabled:opacity-60 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{resendCooldown > 0 ? `Kirim ulang OTP dalam ${resendCooldown} detik` : "Kirim ulang OTP"}</button>
              <button
                type="button"
                disabled={loading}
                onClick={() => { setStep("email"); setOtp(""); setNewPassword(""); setShowPassword(false); setError(""); setInfo(""); }}
                className="w-full min-h-[44px] py-2 text-xs text-slate-500 hover:text-slate-800 disabled:opacity-60 flex items-center justify-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" /> Ganti email atau kirim ulang OTP
              </button>
            </form>
          )}

          {step === "done" && (
            <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-5 rounded-2xl text-center space-y-4">
              <CheckCircle2 aria-hidden="true" className="w-12 h-12 text-emerald-600 mx-auto" />
              <p className="text-sm font-medium">
                Password kamu berhasil direset. Silakan masuk kembali menggunakan password baru kamu.
              </p>
              <Link
                to={loginHref}
                aria-disabled={loading}
                onClick={(e) => { if (loading) e.preventDefault(); }}
                className="inline-flex items-center justify-center w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Masuk ke Login
              </Link>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            Kembali ke{" "}
            <Link to={loginHref} aria-disabled={loading} onClick={(e) => { if (loading) e.preventDefault(); }} className="inline-flex min-h-[44px] items-center text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
              Halaman Login
            </Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
