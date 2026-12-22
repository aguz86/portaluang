import React, { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";

type VerifyResult = { ok: boolean; retryable: boolean; errorText: string };

// Token verifikasi sekali pakai: mount ganda (StrictMode dev, remount,
// navigasi balik) tidak boleh mengirim token yang sama dua kali — kiriman
// pertama bisa sudah mengonsumsi token di server walau responsnya belum
// sampai, lalu kiriman kedua tampil "Verifikasi Gagal" padahal email
// sebenarnya terverifikasi. Hasil sukses/gagal permanen diingat per token
// selama sesi halaman; hasil retryable (5xx/429/jaringan) tidak diingat
// agar tombol Coba Lagi benar-benar mencoba lagi.
const verifyCache = new Map<string, Promise<VerifyResult>>();

function verifyTokenOnce(cleanToken: string): Promise<VerifyResult> {
  const cached = verifyCache.get(cleanToken);
  if (cached) return cached;
  const promise = (async (): Promise<VerifyResult> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: cleanToken }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success === true) return { ok: true, retryable: false, errorText: "" };
      const canRetry = res.status >= 500 || res.status === 429 || res.status === 408;
      return {
        ok: false,
        retryable: canRetry,
        errorText: typeof data?.error === "string" && data.error.trim() ? Array.from(data.error.trim()).slice(0, 300).join("") : "Tautan tidak valid atau sudah kadaluarsa.",
      };
    } catch {
      return { ok: false, retryable: true, errorText: "Gagal terhubung ke server. Periksa koneksi lalu coba lagi." };
    } finally {
      clearTimeout(timer);
    }
  })();
  verifyCache.set(cleanToken, promise);
  void promise.then((r) => { if (r.retryable) verifyCache.delete(cleanToken); });
  return promise;
}

// Tujuan sesudah verifikasi hanya rute internal prefix sah yang sama
// seperti halaman auth lain; next dari tautan email tidak boleh hilang
// saat token dibersihkan dari alamat browser.
function safeNextPath(value: string) {
  if (!value || value.length > 512) return "";
  if (!/^\/(checkout|app|affiliate)(\/|\?|$)/.test(value)) return "";
  if (/[\\\s\u0000-\u001f]/.test(value) || /%(2e|2f|5c)/i.test(value)) return "";
  const pathname = value.split(/[?#]/)[0];
  if (pathname.split("/").some((seg) => seg === "." || seg === "..")) return "";
  if (pathname.includes("//")) return "";
  return value;
}

export default function VerifyEmail() {
  const { token } = useParams();
  const [searchParams] = useSearchParams();
  const safeNext = safeNextPath(searchParams.get("next") || "");
  const loginHref = safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login";
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  // Coba Lagi hanya masuk akal untuk gangguan jaringan/server (5xx/timeout);
  // token tidak valid/kadaluarsa (4xx) tidak akan berubah dengan retry.
  const [retryable, setRetryable] = useState(false);
  const [errorText, setErrorText] = useState("Tautan tidak valid atau sudah kadaluarsa.");

  useEffect(() => {
    let cancelled = false;
    // Token/attempt berganti: jangan tampilkan hasil/teks error token
    // sebelumnya selagi verifikasi baru berjalan.
    setStatus("loading"); setRetryable(false);
    setErrorText("Tautan tidak valid atau sudah kadaluarsa.");
    (async () => {
      // Token hasil salin-tempel bisa membawa fullwidth/zero-width/bidi:
      // normalisasi dulu agar token yang sebenarnya sah tidak ditolak.
      const cleanToken = typeof token === "string" ? token.normalize("NFKC").replace(/[\u00AD\u200B-\u200D\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "").trim() : "";
      // Token raksasa/ber-spasi/berkarakter kontrol dari tautan rusak
      // tidak perlu dikirim ke server: langsung gagal jujur dan token
      // dibersihkan dari alamat browser seperti token tidak valid lain.
      if (!cleanToken || cleanToken.length > 512 || /[\s\u0000-\u001f\u007f]/.test(cleanToken)) {
        try { window.history.replaceState(null, "", "/verify-email"); } catch { /* abaikan */ }
        if (!cancelled) { setRetryable(false); setStatus("error"); }
        return;
      }
      const result = await verifyTokenOnce(cleanToken);
      if (cancelled) return;
      // Token sekali pakai jangan tinggal di riwayat/alamat browser;
      // saat retryable token dipertahankan agar Coba Lagi tetap bisa jalan.
      if (result.ok || !result.retryable) {
        try { window.history.replaceState(null, "", "/verify-email"); } catch { /* abaikan */ }
      }
      setRetryable(result.retryable);
      if (!result.ok) setErrorText(result.errorText);
      setStatus(result.ok ? "success" : "error");
    })();
    return () => { cancelled = true; };
  }, [token, attempt]);

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div className="bg-white border border-slate-200/90 p-7 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)] text-center">
          {status === "loading" && (
            <div role="status" aria-live="polite" className="flex flex-col items-center">
              <Loader2 aria-hidden="true" className="w-12 h-12 text-[#2563EB] animate-spin motion-reduce:animate-none mb-4" />
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Memverifikasi Email...</h1>
              <p className="text-slate-500 text-sm">Mohon tunggu sebentar.</p>
            </div>
          )}

          {status === "success" && (
            <div role="status" aria-live="polite" className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mb-4">
                <CheckCircle2 aria-hidden="true" className="w-9 h-9" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Email Terverifikasi</h1>
              <p className="text-slate-500 text-sm mb-6">Akun kamu sekarang telah aktif dan siap digunakan.</p>
              <Link
                to={loginHref}
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors flex items-center justify-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Lanjut ke Login
              </Link>
            </div>
          )}

          {status === "error" && (
            <div role="alert" className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mb-4">
                <XCircle aria-hidden="true" className="w-9 h-9" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Verifikasi Gagal</h1>
              <p className="text-slate-500 text-sm mb-6 break-words [overflow-wrap:anywhere]">{errorText}</p>
              {retryable && <button type="button" onClick={() => { setStatus("loading"); setAttempt((a) => a + 1); }} className="w-full min-h-[44px] py-3 mb-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors flex items-center justify-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Coba Lagi</button>}
              {/* Tautan kadaluarsa tidak boleh jadi jalan buntu yang hanya
                  menawarkan bantuan: pengguna yang sudah punya akun bisa
                  langsung masuk, yang belum bisa daftar ulang. */}
              <Link
                to={loginHref}
                className="w-full min-h-[44px] py-3 mb-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors flex items-center justify-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Masuk ke Login
              </Link>
              <div className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-slate-500">
                <Link to="/register" className="inline-flex min-h-[44px] items-center px-2 text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Daftar akun baru</Link>
                <span aria-hidden="true">&bull;</span>
                <Link to="/contact" className="inline-flex min-h-[44px] items-center px-2 text-[#2563EB] hover:text-[#1D4ED8] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Hubungi Bantuan</Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
