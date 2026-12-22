import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, ChevronDown, Search, X } from "lucide-react";
import type { FAQItem } from "./admin/AdminFAQs";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";

const FORMAT_CHARS = /[\u00AD\u200B\u200C\uFEFF\u2060\u202A-\u202E\u2066-\u2069]/g;

function cleanText(value: unknown, cap: number): string {
  if (typeof value !== "string") return "";
  const cleaned = value.normalize("NFKC").replace(/\r\n?/g, "\n").replace(FORMAT_CHARS, "");
  return [...cleaned].slice(0, cap).join("");
}

function foldDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹߀-߉०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯๐-๙໐-໙]/g, (ch) => {
    const code = ch.codePointAt(0) ?? 48;
    const starts = [0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0];
    const start = starts.find((s) => code >= s && code <= s + 9);
    return start === undefined ? ch : String(code - start);
  });
}

function parseOrder(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.max(-100000, Math.min(100000, value)) : Number.NaN;
  if (typeof value !== "string") return Number.NaN;
  const text = foldDigits(value.normalize("NFKC")).trim();
  if (/^[+-]?\d{1,3}([.,]\d{3})+$/.test(text)) return Number(text.replace(/[.,]/g, ""));
  if (/^[+-]?\d{1,6}([.,]\d{1,3})?$/.test(text)) return Number(text.replace(",", "."));
  return Number.NaN;
}

function safeId(value: unknown, index: number): string {
  const raw = typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
  const cleaned = raw.normalize("NFKC").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return cleaned || `faq-${index + 1}`;
}

function foldSearch(text: string): string {
  return foldDigits(text.normalize("NFKC"))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeFaqs(value: unknown): FAQItem[] {
  let rows: unknown = value;
  if (typeof rows === "string") {
    try { rows = JSON.parse(rows); } catch { return []; }
  }
  if (!Array.isArray(rows)) return [];
  const usedIds = new Set<string>();
  const seenContent = new Set<string>();
  const normalized: Array<FAQItem & { sourceIndex: number }> = [];
  rows.forEach((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return;
    const item = row as Record<string, unknown>;
    const question = cleanText(item.question, 300).replace(/\s+/g, " ").trim();
    const answer = cleanText(item.answer, 20000).trim();
    if (!question || !answer) return;
    const contentKey = `${foldSearch(question)}|${foldSearch(answer)}`;
    if (seenContent.has(contentKey)) return;
    seenContent.add(contentKey);
    let id = safeId(item.id, index);
    if (usedIds.has(id)) id = `${id}-${index + 1}`;
    while (usedIds.has(id)) id = `${id}-x`;
    usedIds.add(id);
    const rawOrder = parseOrder(item.order);
    const questionEn = cleanText(item.questionEn, 300).replace(/\s+/g, " ").trim();
    const answerEn = cleanText(item.answerEn, 20000).trim();
    normalized.push({ id, question, answer, ...(questionEn ? { questionEn } : {}), ...(answerEn ? { answerEn } : {}), order: Number.isFinite(rawOrder) ? rawOrder : index, sourceIndex: index });
  });
  return normalized.sort((a, b) => a.order - b.order || a.sourceIndex - b.sourceIndex).slice(0, 200).map(({ sourceIndex: _sourceIndex, ...faq }) => faq);
}

const DEFAULT_FAQS: FAQItem[] = [
  { id: "bawaan-1", questionEn: "What is Portal Uang?", answerEn: "Portal Uang is a personal money app for recording income and expenses, planning budgets, and tracking bills, savings goals, investments, and net worth in one place.", order: 1, question: "Apa itu Portal Uang?", answer: "Portal Uang adalah aplikasi pengatur uang pribadi untuk mencatat pemasukan dan pengeluaran, membuat anggaran terencana, memantau tagihan, tabungan untuk tujuanmu, investasi, dan kekayaan bersih dalam satu tempat." },
  { id: "bawaan-2", questionEn: "Is there a free trial?", answerEn: "Yes. You can try every feature for 24 hours without a credit card, then continue only if it truly helps.", order: 2, question: "Apakah ada uji coba gratis?", answer: "Ada. Kamu bisa mencoba semua fitur selama 24 jam tanpa kartu kredit, lalu melanjutkan hanya jika terasa membantu." },
  { id: "bawaan-3", questionEn: "How do I record a transaction from a receipt photo?", answerEn: "Connect the Telegram bot from Settings, send a receipt photo, check the draft category and amount, then save after you agree. Nothing is saved before you confirm.", order: 3, question: "Bagaimana cara mencatat transaksi dari foto struk?", answer: "Hubungkan bot Telegram dari menu Pengaturan, kirim foto struk, periksa draf kategori dan nominalnya, lalu simpan setelah kamu setuju. Transaksi tidak tersimpan sebelum kamu konfirmasi." },
  { id: "bawaan-4", questionEn: "Which payment methods are available?", answerEn: "QRIS, e-wallets, bank virtual accounts, and retail/minimarket outlets that are active will appear on the payment page with payment instructions.", order: 4, question: "Metode pembayaran apa saja yang tersedia?", answer: "QRIS, dompet digital, virtual account bank, dan gerai retail atau minimarket yang aktif akan tampil di halaman pembayaran beserta instruksi bayarnya." },
  { id: "bawaan-5", questionEn: "How does the affiliate program work?", answerEn: "A 30% recurring commission, level 1 (direct) only, from payments and renewals by people you invite directly. Your affiliate ID is only shown in the affiliate dashboard. Registration requires uploading a screenshot proof of your JargonPayment profile (Jxxxx number and the same email as your member email) and manual admin approval. Affiliate balance is real, withdrawable balance, only to the Jxxxx account verified from initial registration. The balance on the portaluang.id dashboard is only a financial record, not money held by Portal Uang, and cannot be withdrawn.", order: 5, question: "Bagaimana program afiliasi bekerja?", answer: "Komisi berulang 30% hanya level 1 (langsung) dari pembayaran dan perpanjangan pengguna yang langsung kamu ajak. ID afiliator hanya tampil di dashboard afiliator. Pendaftaran wajib upload bukti screenshot profil JargonPayment (nomor Jxxxx dan email yang sama dengan email member) dan disetujui manual oleh admin. Saldo afiliator adalah saldo real yang bisa dicairkan (withdrawable) hanya ke akun Jxxxx yang sudah diverifikasi sejak awal daftar. Saldo di dashboard portaluang.id hanya saldo pencatatan keuangan, bukan uang yang disimpan Portal Uang dan tidak bisa dicairkan." },
  { id: "bawaan-6", questionEn: "Is my financial data safe?", answerEn: "Data is stored in a Supabase database, admin access is protected by password and Authenticator 2FA, and you can back up your data from the Back Up Data menu. Never share your PIN, OTP, or password with anyone.", order: 6, question: "Apakah data keuangan saya aman?", answer: "Data disimpan di database Supabase, akses admin dilindungi kata sandi dan kode Authenticator 2FA, dan kamu bisa mencadangkan data dari menu Cadangkan Data. Jangan pernah membagikan PIN, OTP, atau kata sandi kepada siapa pun." },
];

export default function FAQ() {
  const { lang } = useLanguage();
  const en = lang === "en";
  const pick = (idText?: string, enText?: string) =>
    en && enText?.trim() ? enText : idText || "";
  const { settings } = useGlobalSettings();
  const appName = cleanText(settings.appName, 80).replace(/\s+/g, " ").trim() || "Portal Uang";
  const [faqs, setFaqs] = useState<FAQItem[]>(DEFAULT_FAQS);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(DEFAULT_FAQS[0].id);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    let cancelled = false;
    let firstLoad = true;
    const load = async () => {
      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        let data: any;
        try {
          const res = await fetch("/api/faqs", { cache: "no-store", signal: controller.signal });
          data = await safeParseJson(res);
          if (!res.ok || data?.success !== true || !(Array.isArray(data.data) || typeof data.data === "string")) { if (!cancelled) setLoadError(true); return; }
        } finally { window.clearTimeout(timeout); }
        if (cancelled) return;
        setLoadError(false);
        const sorted = normalizeFaqs(data.data);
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

  const hasSearch = foldSearch(searchTerm).length > 0;
  const visibleFaqs = faqs.filter((faq) => {
    const q = foldSearch(searchTerm);
    return !q ||
      foldSearch(faq.question).includes(q) ||
      foldSearch(faq.answer).includes(q) ||
      foldSearch(faq.questionEn || "").includes(q) ||
      foldSearch(faq.answerEn || "").includes(q);
  });

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-3xl mx-auto px-4 w-full">
        <div className="text-center mb-12">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            {en ? "Help Center" : "Pusat Bantuan"}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
            {en ? "Frequently Asked Questions" : "Pertanyaan Umum"}
          </h1>
          <p className="text-base sm:text-lg text-slate-600">
            {en ? `Find answers to frequently asked questions about ${appName}.` : `Temukan jawaban atas pertanyaan yang sering diajukan mengenai ${appName}.`}
          </p>
        </div>

        <div className="relative mb-6">
          <Search aria-hidden="true" className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && searchTerm) { e.preventDefault(); setSearchTerm(""); } }} placeholder={en ? "Search questions..." : "Cari pertanyaan..."} aria-label={en ? "Search FAQs" : "Cari FAQ"} autoComplete="off" className={`w-full min-h-[44px] pl-10 ${hasSearch ? "pr-12" : "pr-4"} py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 shadow-xs`} />
          {hasSearch && (
            <button type="button" onClick={() => setSearchTerm("")} aria-label={en ? "Clear search" : "Hapus pencarian"} className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 transition-colors hover:text-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] motion-reduce:transition-none">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        {loadError && (
          <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800" role="alert">
            <span>{en ? "FAQs could not be refreshed. Showing the last available FAQs." : "FAQ belum bisa diperbarui. Menampilkan FAQ terakhir yang tersedia."}</span>
            <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="min-h-[44px] rounded-xl bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{en ? "Try again" : "Coba Lagi"}</button>
          </div>
        )}
        {loading ? (
          <div className="flex justify-center items-center h-64" role="status" aria-label={en ? "Loading FAQs" : "Memuat FAQ"}>
            <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
          </div>
        ) : visibleFaqs.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-slate-200/90 shadow-sm">
            <h3 className="text-xl font-bold text-slate-800 mb-2">{searchTerm ? (en ? "No matching FAQs" : "Tidak ada FAQ yang cocok") : (en ? "No FAQs yet" : "Belum ada FAQ")}</h3>
            <p className="text-slate-500 text-sm">
              {searchTerm ? (en ? "Try another keyword." : "Coba kata kunci lain.") : (en ? "Contact our support team if you have a question." : "Hubungi tim bantuan kami jika kamu memiliki pertanyaan.")}
            </p>
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm("")} className="mt-5 min-h-[44px] px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{en ? "Show all FAQs" : "Tampilkan semua FAQ"}</button>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleFaqs.map((faq) => {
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
          <h2 className="text-lg font-extrabold text-slate-900">{en ? "Still have questions?" : "Masih ada pertanyaan?"}</h2>
          <p className="mt-1 text-sm text-slate-600">{en ? "Contact the Portal Uang team or start a free 24-hour trial." : "Hubungi tim Portal Uang atau mulai uji coba gratis 24 jam."}</p>
          <div className="mt-4 flex flex-col sm:flex-row justify-center gap-3">
            <Link to="/contact" className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-300 px-6 text-sm font-bold text-slate-900 hover:border-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">{en ? "Contact Us" : "Hubungi Kami"}</Link>
            <Link to="/register?plan=free_trial" className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#1D4ED8] px-6 text-sm font-bold text-white hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{en ? "Start Free Trial" : "Mulai Uji Coba Gratis"}</Link>
          </div>
        </div>
      </div>
    </LandingLayout>
  );
}
