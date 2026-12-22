import React, { useState, useEffect } from "react";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2 } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";

export default function Privacy() {
  const { lang } = useLanguage();
  const [content, setContent] = useState(`## **1. Informasi yang Kami Kumpulkan**

Dalam menyediakan layanan manajemen keuangan komprehensif, Portal Uang mengumpulkan beberapa jenis informasi:

* **Data Akun & Profil:** Nama, alamat email, dan kredensial login.
* **Data Finansial (anggaran bulanan yang terencana):** Saldo rekening, catatan utang, tagihan rutin, alokasi anggaran, dan target tabungan (tabungan untuk tujuanmu) yang kamu masukkan.
* **Data Integrasi & Perangkat:** ID Telegram (jika kamu mengaktifkan bot pengingat tagihan & pencatatan struk), alamat IP, dan data pelacakan analitik untuk mengoptimalkan pengalaman pengguna.

## **2. Pemrosesan Data & Kecerdasan Buatan (AI)**

Aplikasi kami dilengkapi dengan asisten cerdas **Penasihat Portal Uang (Penasihat Keuangan AI)** serta pemindai struk otomatis:

* Data transaksi, foto struk, dan metrik keuangan kamu dapat diproses melalui layanan API pihak ketiga (Google Gemini API).
* Data dikirimkan secara aman dan terenkripsi. Data finansial pribadi kamu tidak digunakan untuk melatih model AI publik mereka.

## **3. Penggunaan Informasi**

Data yang dikumpulkan digunakan semata-mata untuk: 
(a) Menyediakan fungsionalitas aplikasi seperti kalkulasi *Kekayaan Bersih* dan strategi pelunasan utang (Lunasi Terkecil Dulu/Lunasi Bunga Terbesar Dulu); 
(b) Mengirimkan notifikasi tagihan & penyimpanan otomatis transaksi struk via Telegram/Email; 
(c) Memproses pembayaran; dan 
(d) Menganalisis metrik UI/UX.

## **4. Keamanan & Pihak Ketiga**

Portal Uang terhubung dengan penyedia data publik (contoh: Yahoo Finance, Antam) untuk pembaruan *Live Market Data*. Kami menggunakan perlindungan enkripsi standar industri dan **tidak menjual data finansial kamu** kepada pialang data pihak ketiga.`);
  const [title, setTitle] = useState("Kebijakan Privasi");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/content/privacy")
      .then((res) => safeParseJson(res))
      .then((data) => {
        if (data.success && data.data) {
          if (data.data.content) setContent(data.data.content);
          if (data.data.title) setTitle(data.data.title);
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-4xl mx-auto px-4 w-full">
        {loading ? (
          <div className="flex justify-center items-center h-64" role="status" aria-label={lang === 'en' ? 'Loading' : 'Memuat'}>
            <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
          </div>
        ) : (
          <article className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-10 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="mb-8 pb-5 border-b border-slate-100">
              <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                {lang === 'en' ? 'Legal Document' : 'Dokumen Legal'}
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                {title}
              </h1>
            </div>
            <div className="prose prose-slate lg:prose-lg max-w-none prose-headings:text-slate-900 prose-a:text-[#2563EB] prose-strong:text-slate-900">
              <SafeMarkdown theme="light">{content}</SafeMarkdown>
            </div>
          </article>
        )}
      </div>
    </LandingLayout>
  );
}
