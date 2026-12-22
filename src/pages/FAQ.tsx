import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, ChevronDown } from "lucide-react";
import type { FAQItem } from "./admin/AdminFAQs";
import { safeParseJson } from "../utils/safeFetch";


const DEFAULT_FAQS: FAQItem[] = [
  { id: "bawaan-1", order: 1, question: "Apa itu Portal Uang?", answer: "Portal Uang adalah aplikasi pengatur uang pribadi untuk mencatat pemasukan dan pengeluaran, membuat anggaran terencana, memantau tagihan, tabungan untuk tujuanmu, investasi, dan kekayaan bersih dalam satu tempat." },
  { id: "bawaan-2", order: 2, question: "Apakah ada uji coba gratis?", answer: "Ada. Kamu bisa mencoba semua fitur selama 24 jam tanpa kartu kredit, lalu melanjutkan hanya jika terasa membantu." },
  { id: "bawaan-3", order: 3, question: "Bagaimana cara mencatat transaksi dari foto struk?", answer: "Hubungkan bot Telegram dari menu Pengaturan, kirim foto struk, periksa draf kategori dan nominalnya, lalu simpan setelah kamu setuju. Transaksi tidak tersimpan sebelum kamu konfirmasi." },
  { id: "bawaan-4", order: 4, question: "Metode pembayaran apa saja yang tersedia?", answer: "QRIS, e-wallet, virtual account bank, dan gerai retail/minimarket yang aktif akan tampil di halaman pembayaran beserta instruksi bayarnya." },
  { id: "bawaan-5", order: 5, question: "Bagaimana program afiliasi bekerja?", answer: "Komisi berulang 30% hanya level 1 (langsung) dari pembayaran dan perpanjangan pengguna yang langsung kamu ajak. Kode referral sama dengan user ID JargonPayment dan terkunci; komisi cair sebagai saldo JargonPayment setelah disetujui admin." },
  { id: "bawaan-6", order: 6, question: "Apakah data keuangan saya aman?", answer: "Data disimpan di database Supabase, akses admin dilindungi kata sandi dan kode Authenticator 2FA, dan kamu bisa mencadangkan data dari menu Cadangkan Data. Jangan pernah membagikan PIN, OTP, atau kata sandi kepada siapa pun." },
];

export default function FAQ() {
  const { settings } = useGlobalSettings();
  const [faqs, setFaqs] = useState<FAQItem[]>(DEFAULT_FAQS);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(DEFAULT_FAQS[0].id);

  useEffect(() => {
    fetch("/api/faqs")
      .then((res) => safeParseJson(res))
      .then((data) => {
        if (data.success && data.data) {
          const sorted = data.data.sort((a: FAQItem, b: FAQItem) => a.order - b.order);
          // Data admin menggantikan bawaan; bila server kosong,
          // FAQ bawaan tetap tampil (tidak ada halaman kosong).
          if (sorted.length > 0) { setFaqs(sorted); setOpenId(sorted[0].id); }
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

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
                    className="w-full min-h-[56px] p-5 sm:p-6 flex items-center justify-between gap-4 text-left"
                  >
                    <span
                      className={`font-bold text-base sm:text-lg ${
                        isOpen ? "text-[#2563EB]" : "text-slate-900"
                      }`}
                    >
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-[#2563EB]" : "text-slate-400"
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="px-5 sm:px-6 pb-6 pt-1 border-t border-slate-100">
                      <div className="prose prose-slate max-w-none text-sm sm:text-base text-slate-600">
                        <SafeMarkdown theme="light">{faq.answer}</SafeMarkdown>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </LandingLayout>
  );
}
