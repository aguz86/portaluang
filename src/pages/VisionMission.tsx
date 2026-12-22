import React from 'react';
import { Link } from 'react-router-dom';
import { LandingLayout } from '../components/LandingLayout';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { Compass, HeartHandshake, ShieldCheck, Sparkles, Target, Users, Wallet } from 'lucide-react';
import { useLanguage } from '../i18n';

export default function VisionMission() {
  const { settings } = useGlobalSettings();
  const { t, lang } = useLanguage();
  const appName = settings.appName || 'Portal Uang';

  const missions = lang === 'en' ? [
    'Help you record money in and out quickly, without hassle and without judgment.',
    'Make budgeting feel like clear envelopes: every rupiah has a job, and your daily safe amount is visible before you spend.',
    'Gently remind you when spending approaches or passes your budget, so impulse buying can pause first.',
    'Keep savings goals visible, however small the progress, so good habits feel real.',
    'Explain money in plain language with your own real data, not sweet promises or made-up numbers.',
  ] : [
    'Membantu kamu mencatat uang masuk dan keluar dengan cepat, tanpa ribet dan tanpa menghakimi.',
    'Membuat anggaran terasa seperti amplop yang jelas: tiap rupiah punya tugas, sisa harian terlihat sebelum belanja.',
    'Mengingatkan dengan lembut saat pengeluaran mendekati atau melewati anggaran, supaya keinginan belanja impulsif bisa ditahan dulu.',
    'Menjaga target tabungan tetap terlihat, sekecil apa pun progresnya, agar kebiasaan baik terasa nyata.',
    'Menjelaskan keuangan dengan bahasa awam dan data asli milikmu, bukan janji manis atau angka karangan.',
  ];

  const values = [
    { icon: HeartHandshake, title: 'Tidak menghakimi', text: 'Melewati anggaran bukan berarti gagal. Kami membantumu melihat angkanya, lalu memilih langkah berikutnya dengan tenang.' },
    { icon: ShieldCheck, title: 'Jujur dan aman', text: 'Data keuanganmu milikmu. Kami tidak menjanjikan hasil investasi dan tidak mengarang statistik.' },
    { icon: Sparkles, title: 'Sederhana dulu', text: 'Fitur dirancang untuk mempermudah keputusan harian, bukan menambah kebingungan atau membuat layar terasa ramai.' },
  ];

  return (
    <LandingLayout>
      <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:py-14">
        <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:p-10">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            <Compass className="h-4 w-4" /> {t('vision.title')}
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            {t('vision.headline')}.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            <strong className="text-slate-900">Visi {appName}:</strong> membantu setiap orang Indonesia
            merasa memegang kendali atas uangnya sendiri, tahu sisa yang aman dibelanjakan hari ini,
            dan tetap bisa menabung tanpa merasa tersiksa.
          </p>

          <h2 className="mt-10 flex items-center gap-2 text-xl font-bold text-slate-900">
            <Target className="h-5 w-5 text-[#2563EB]" /> Misi kami
          </h2>
          <ul className="mt-4 space-y-3">
            {missions.map((item) => (
              <li key={item} className="flex gap-3 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
                <span aria-hidden="true">✅</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <h2 className="mt-10 flex items-center gap-2 text-xl font-bold text-slate-900">
            <Users className="h-5 w-5 text-[#2563EB]" /> Untuk siapa?
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Untuk karyawan, freelancer, pemilik usaha kecil, pasangan, dan siapa pun yang gajinya terasa
            cepat habis, sering lapar mata saat promo, atau ingin mulai menabung tetapi bingung mulai dari mana.
            Kamu tidak perlu jago akuntansi. Cukup catat, lihat sisa anggaran, lalu putuskan.
          </p>

          <h2 className="mt-10 flex items-center gap-2 text-xl font-bold text-slate-900">
            <Wallet className="h-5 w-5 text-[#2563EB]" /> Cara kami membantu kamu tidak melewati anggaran
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ['Sisa anggaran harian', 'Sisa anggaran bulan ini dibagi jumlah hari yang tersisa, sehingga kamu tahu batas belanja yang aman hari ini.'],
              ['Peringatan lembut', 'Saat anggaran terpakai 80% atau sudah melewati batas, dashboard menampilkan peringatan yang jelas.'],
              ['Jeda pikir', 'Sebelum pengeluaran besar tersimpan, kamu diminta berhenti sejenak: apakah ini kebutuhan, atau keinginan yang bisa menunggu?'],
              ['Kebutuhan vs keinginan', 'Ringkasan bulan ini memisahkan kebutuhan dan keinginan agar pola belanja impulsif terlihat jelas, tanpa membuatmu merasa bersalah.'],
              ['Target terlihat', 'Kemajuan tabungan tampil di dashboard, sehingga tujuanmu ikut mengingatkanmu sebelum kamu membayar.'],
              ['Mencatat semudah berkirim pesan', 'Transaksi dan foto struk dibantu dicatat oleh AI, lalu kamu mengonfirmasi kategori sebelum menyimpannya.'],
            ].map(([title, text]) => (
              <article key={title} className="rounded-2xl border border-slate-200 p-4">
                <h3 className="text-sm font-bold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{text}</p>
              </article>
            ))}
          </div>

          <h2 className="mt-10 text-xl font-bold text-slate-900">Nilai kami</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {values.map(({ icon: Icon, title, text }) => (
              <article key={title} className="rounded-2xl bg-blue-50/70 p-4">
                <Icon className="h-6 w-6 text-[#2563EB]" />
                <h3 className="mt-2 text-sm font-bold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{text}</p>
              </article>
            ))}
          </div>

          <p className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
            Catatan jujur: {appName} adalah alat pencatatan dan perencanaan. Kami tidak menjanjikan
            keuntungan investasi, tidak memberi rekomendasi beli atau jual aset, dan keputusan keuangan
            tetap milikmu. Investasi selalu mengandung risiko, jadi pahami risikonya sebelum berinvestasi.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/register" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#2563EB] px-5 text-sm font-bold text-white hover:bg-[#1D4ED8]">
              Mulai mencatat dengan tenang
            </Link>
            <Link to="/features" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-100 px-5 text-sm font-bold text-slate-700 hover:bg-slate-200">
              Lihat fitur
            </Link>
          </div>
        </section>
      </main>
    </LandingLayout>
  );
}
