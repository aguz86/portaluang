import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, ChevronDown } from "lucide-react";
import type { FAQItem } from "./admin/AdminFAQs";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";


const DEFAULT_FAQS: FAQItem[] = [
  { id: "bawaan-1", questionEn: "What is Portal Uang?", answerEn: "Portal Uang is a personal money app for recording income and expenses, planning budgets, and tracking bills, savings goals, investments, and net worth in one place.", order: 1, question: "Apa itu Portal Uang?", answer: "Portal Uang adalah aplikasi pengatur uang pribadi untuk mencatat pemasukan dan pengeluaran, membuat anggaran terencana, memantau tagihan, tabungan untuk tujuanmu, investasi, dan kekayaan bersih dalam satu tempat." },
  { id: "bawaan-2", questionEn: "Is there a free trial?", answerEn: "Yes. You can try every feature for 24 hours without a credit card, then continue only if it truly helps.", order: 2, question: "Apakah ada uji coba gratis?", answer: "Ada. Kamu bisa mencoba semua fitur selama 24 jam tanpa kartu kredit, lalu melanjutkan hanya jika terasa membantu." },
  { id: "bawaan-3", questionEn: "How do I record a transaction from a receipt photo?", answerEn: "Connect the Telegram bot from Settings, send a receipt photo, check the draft category and amount, then save after you agree. Nothing is saved before you confirm.", order: 3, question: "Bagaimana cara mencatat transaksi dari foto struk?", answer: "Hubungkan bot Telegram dari menu Pengaturan, kirim foto struk, periksa draf kategori dan nominalnya, lalu simpan setelah kamu setuju. Transaksi tidak tersimpan sebelum kamu konfirmasi." },
  { id: "bawaan-4", questionEn: "Which payment methods are available?", answerEn: "QRIS, e-wallets, bank virtual accounts, and retail/minimarket outlets that are active will appear on the payment page with payment instructions.", order: 4, question: "Metode pembayaran apa saja yang tersedia?", answer: "QRIS, dompet digital, virtual account bank, dan gerai retail atau minimarket yang aktif akan tampil di halaman pembayaran beserta instruksi bayarnya." },
  { id: "bawaan-5", questionEn: "How does the affiliate program work?", answerEn: "A 30% recurring commission, one level only, from payments and renewals by people you invite directly. Your referral code matches your JargonPayment account number and is locked; commission is paid as JargonPayment balance after admin approval.", order: 5, question: "Bagaimana program afiliasi bekerja?", answer: "Komisi berulang 30% satu tingkat saja, hanya dari pembayaran dan perpanjangan orang yang langsung kamu ajak. Kode ajakan sama dengan nomor akun JargonPayment dan terkunci; komisi cair sebagai saldo JargonPayment setelah disetujui admin." },
  { id: "bawaan-6", questionEn: "Is my financial data safe?", answerEn: "Data is stored in a Supabase database, admin access is protected by password and Authenticator 2FA, and you can back up your data from the Back Up Data menu. Never share your PIN, OTP, or password with anyone.", order: 6, question: "Apakah data keuangan saya aman?", answer: "Data disimpan di database Supabase, akses admin dilindungi kata sandi dan kode Authenticator 2FA, dan kamu bisa mencadangkan data dari menu Cadangkan Data. Jangan pernah membagikan PIN, OTP, atau kata sandi kepada siapa pun." },
];

export default function FAQ() {
  const { lang } = useLanguage();
  const pick = (idText?: string, enText?: string) =>
    lang === "en" && enText?.trim() ? enText : idText || "";
  const { settings } = useGlobalSettings();
  const [faqs, setFaqs] = useState<FAQItem[]>(DEFAULT_FAQS);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(DEFAULT_FAQS[0].id);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let firstLoad = true;
    const load = async () => {
      try {
        const data = await safeParseJson(await fetch("/api/faqs", { cache: "no-store" }));
        if (cancelled) return;
        if (!data.success || !Array.isArray(data.data)) { setLoadError(true); return; }
        setLoadError(false);
        const sorted = [...data.data].sort((a: FAQItem, b: FAQItem) => a.order - b.order);
        if (sorted.length > 0) {
          setFaqs((prev) => JSON.stringify(prev) === JSON.stringify(sorted) ? prev : sorted);
          // Polling realtime tidak menutup FAQ yang sedang dibaca user.
          setOpenId((prev) => firstLoad || !prev || !sorted.some((faq) => faq.id === prev) ? sorted[0].id : prev);
        }
      } catch { if (!cancelled) setLoadError(true); /* pertahankan FAQ terakhir/bawaan */ }
      finally { firstLoad = false; if (!cancelled) setLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    const onFocus = () => { void load(); };
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisible); };
  }, [reloadKey]);

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-3xl mx-auto px-4 w-full">
        <div className="text-center mb-12">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            Pusat Bantuan
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
            Pertanyaan Umum
          </h1>
          <p className="text-base sm:text-lg text-slate-600">
            Temukan jawaban atas pertanyaan yang sering diajukan mengenai {settings.appName}.
          </p>
        </div>

        {loadError && !loading && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-900">
            <span>FAQ terbaru gagal dimuat; menampilkan FAQ terakhir yang diketahui.</span>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] text-white font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Coba Lagi</button>
          </div>
        )}
        {loading ? (
          <div className="flex justify-center items-center h-64">
            <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
          </div>
        ) : faqs.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-slate-200/90 shadow-sm">
            <h3 className="text-xl font-bold text-slate-800 mb-2">Belum ada FAQ</h3>
            <p className="text-slate-500 text-sm">
              Hubungi tim bantuan kami jika kamu memiliki pertanyaan.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {faqs.map((faq) => {
              const isOpen = openId === faq.id;
              return (
                <div
                  key={faq.id}
                  className={`bg-white border ${
                    isOpen
                      ? "border-[#2563EB]/40 shadow-[0_6px_24px_rgba(37,99,235,0.08)]"
                      : "border-slate-200/90 hover:border-slate-300 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
                  } rounded-2xl overflow-hidden transition-all duration-200`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenId(isOpen ? null : faq.id)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${faq.id}`}
                    id={`faq-button-${faq.id}`}
                    className="w-full min-h-[56px] p-5 sm:p-6 flex items-center justify-between gap-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]"
                  >
                    <span
                      className={`font-bold text-base sm:text-lg ${
                        isOpen ? "text-[#2563EB]" : "text-slate-900"
                      }`}
                    >
                      {pick(faq.question, faq.questionEn)}
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-[#2563EB]" : "text-slate-400"
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div id={`faq-panel-${faq.id}`} role="region" aria-labelledby={`faq-button-${faq.id}`} className="px-5 sm:px-6 pb-6 pt-1 border-t border-slate-100">
                      <div className="prose prose-slate max-w-none text-sm sm:text-base text-slate-600">
                        <SafeMarkdown theme="light">{pick(faq.answer, faq.answerEn)}</SafeMarkdown>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-8 rounded-3xl border border-slate-200/90 bg-white p-6 text-center shadow-sm">
          <h2 className="text-lg font-extrabold text-slate-900">Masih ada pertanyaan?</h2>
          <p className="mt-1 text-sm text-slate-600">Hubungi tim Portal Uang atau mulai uji coba gratis 24 jam.</p>
          <div className="mt-4 flex flex-col sm:flex-row justify-center gap-3">
            <Link to="/contact" className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-300 px-6 text-sm font-bold text-slate-900 hover:border-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">Hubungi Kami</Link>
            <Link to="/register?plan=free_trial" className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#1D4ED8] px-6 text-sm font-bold text-white hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">Mulai Uji Coba Gratis</Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
