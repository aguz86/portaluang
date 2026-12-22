import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";

export default function VerifyEmail() {
  const { token } = useParams();
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token) { setStatus("error"); return; }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => null);
        if (!cancelled) setStatus(res.ok && data?.success ? "success" : "error");
      } catch {
        if (!cancelled) setStatus("error");
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => { cancelled = true; };
  }, [token, attempt]);

  return (
    <LandingLayout>
      <div className="flex-1 flex items-center justify-center py-12 sm:py-16 px-4">
        <div role="status" aria-live="polite" className="bg-white border border-slate-200/90 p-7 sm:p-8 rounded-3xl w-full max-w-md shadow-[0_8px_30px_rgba(15,23,42,0.06)] text-center">
          {status === "loading" && (
            <div className="flex flex-col items-center">
              <Loader2 aria-hidden="true" className="w-12 h-12 text-[#2563EB] animate-spin mb-4" />
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Memverifikasi Email...</h1>
              <p className="text-slate-500 text-sm">Mohon tunggu sebentar.</p>
            </div>
          )}

          {status === "success" && (
            <div className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mb-4">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Email Terverifikasi</h1>
              <p className="text-slate-500 text-sm mb-6">Akun kamu sekarang telah aktif dan siap digunakan.</p>
              <Link
                to="/login"
                className="w-full min-h-[44px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors flex items-center justify-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Lanjut ke Login
              </Link>
            </div>
          )}

          {status === "error" && (
            <div className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mb-4">
                <XCircle className="w-9 h-9" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Verifikasi Gagal</h1>
              <p className="text-slate-500 text-sm mb-6">Tautan tidak valid atau sudah kadaluarsa.</p>
              <button type="button" onClick={() => { setStatus("loading"); setAttempt((a) => a + 1); }} className="w-full min-h-[44px] py-3 mb-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors flex items-center justify-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Coba Lagi</button>
              <Link
                to="/contact"
                className="inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm transition-colors"
              >
                Hubungi Bantuan
              </Link>
            </div>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
