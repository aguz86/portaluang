import React, { useState, useEffect } from "react";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2 } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";

export default function Terms() {
  const { lang } = useLanguage();
  const [content, setContent] = useState(`## **1. Penerimaan Syarat & Sifat Layanan**

Dengan mengakses atau menggunakan layanan Portal Uang, kamu memahami bahwa platform ini adalah **perangkat lunak pencatatan keuangan pribadi dan pengelolaan anggaran bulanan yang terencana**. Portal Uang **bukanlah** bank, manajer investasi, penasihat keuangan bersertifikat, atau lembaga keuangan yang diatur.

## **2. Sanggahan (Disclaimer) Asisten AI Penasihat Portal Uang**

Layanan kami mencakup asisten kecerdasan buatan (Penasihat Portal Uang) yang memberikan saran finansial dan ekstraksi struk otomatis. Segala rekomendasi yang dihasilkan oleh AI bersifat **informasional dan algoritmik**. Kamu setuju bahwa keputusan finansial tetap menjadi tanggung jawab kamu sepenuhnya, dan kamu diwajibkan untuk memverifikasi secara manual setiap hasil analisis sebelum mengambil tindakan keuangan.

## **3. Akurasi Data Pasar (Live Market)**

Fitur *Investments & Kekayaan Bersih* dapat menampilkan harga aset (saham, reksa dana, emas) yang ditarik dari penyedia API publik. Kami tidak menjamin bahwa data ini instan (tanpa *delay*) atau akurat 100%. Pengguna sangat dilarang menggunakan data ini sebagai panduan utama untuk aktivitas *trading*.

## **4. Langganan, Pembayaran & Integrasi Pihak Ketiga**

Akses ke beberapa fitur canggih (contoh: Penasihat Portal Uang AI level pro, Bot Telegram) ditawarkan melalui paket **Pro**. Semua pembayaran diproses oleh gerbang pembayaran resmi melalui website. Biaya yang ditagihkan bersifat final dan tidak dapat dikembalikan *(non-refundable)*. Perubahan email, kata sandi, dan perpanjangan paket hanya dapat dilakukan melalui website resmi.

## **5. Tanggung Jawab Pengguna**

kamu bertanggung jawab penuh untuk menjaga keamanan kata sandi akun kamu serta memasukkan metrik (seperti saldo, utang, dan tagihan) secara akurat agar proyeksi *budgeting* dan pelunasan (Lunasi Terkecil Dulu/Lunasi Bunga Terbesar Dulu) kamu berjalan lancar.`);
  const [title, setTitle] = useState("Syarat & Ketentuan");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/content/terms")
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
