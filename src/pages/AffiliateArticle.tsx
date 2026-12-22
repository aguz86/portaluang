import React from 'react';
import { Link } from 'react-router-dom';
import { LandingLayout } from '../components/LandingLayout';
import AffiliateFlowchart from '../components/AffiliateFlowchart';
import { saveSelectedPlan, SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from '../utils/subscription';

// Artikel program afiliasi: CTA daftar afiliator + skema komisi berulang 30%.
// Contoh hitungan jujur, bukan janji penghasilan. Harga dari satu sumber
// yang sama dengan pricing/checkout (admin/Supabase via syncSubscriptionPlans),
// bukan angka hardcoded yang basi saat admin mengubah harga.
const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID');

// Harga cadangan hanya bila /api/pricing belum terbaca; harga tampil utama
// realtime dari admin/Supabase (polling 15 detik tab terlihat + saat fokus),
// sama sumbernya dengan halaman Harga dan checkout.
const FALLBACK_PLANS = [
  { id: 'monthly', name: 'Bulanan', price: 49000, period: 'per bulan', available: true, remainingQuota: null as number | null },
  { id: 'semi_annual', name: '6 Bulan', price: 199000, period: 'per 6 bulan', available: true, remainingQuota: null as number | null },
  { id: 'annual', name: '1 Tahun', price: 349000, period: 'per tahun', available: true, remainingQuota: null as number | null },
];

export default function AffiliateArticle() {
  // Link17: re-render saat syncSubscriptionPlans selesai; harga awal dari
  // SUBSCRIPTION_PLANS tersinkron (bukan fallback hardcoded) bila sudah ada.
  useSubscriptionPlansVersion();
  const [plans, setPlans] = React.useState(() => FALLBACK_PLANS.map((fb) => {
    const synced = SUBSCRIPTION_PLANS.find((p) => p.id === fb.id);
    if (!synced || !(synced.price > 0)) return fb;
    const remainingQuota = synced.remainingQuota === null || synced.remainingQuota === undefined
      ? null : Math.max(0, Math.floor(Number(synced.remainingQuota) || 0));
    return {
      ...fb,
      name: synced.name.replace(/^Paket\s+/i, '').trim() || fb.name,
      period: synced.durationShort ? `per ${synced.durationShort.toLowerCase()}` : fb.period,
      price: synced.price,
      available: synced.available !== false && synced.isActive !== false && remainingQuota !== 0,
      remainingQuota,
    };
  }));
  const [updatedAt, setUpdatedAt] = React.useState('');
  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/api/pricing', { cache: 'no-store' });
        const d = await r.json().catch(() => ({}));
        const list = Array.isArray(d.plans) ? d.plans : Array.isArray(d.data) ? d.data : [];
        if (!alive || !r.ok || !list.length) return;
        setPlans(FALLBACK_PLANS.map((fb) => {
          const live = list.find((p: any) => p?.id === fb.id);
          if (!live || !(Number(live.price) > 0)) return { ...fb, available: false };
          const remainingQuota = live.remainingQuota === null || live.remainingQuota === undefined
            ? null : Math.max(0, Math.floor(Number(live.remainingQuota) || 0));
          // Nama dan durasi ikut admin realtime, bukan hanya harga.
          const liveName = String(live.name || '').replace(/^Paket\s+/i, '').trim();
          const liveDuration = String(live.durationShort || '').trim();
          return {
            ...fb,
            name: liveName || fb.name,
            period: liveDuration ? `per ${liveDuration.toLowerCase()}` : fb.period,
            price: Number(live.price),
            available: live.available !== false && live.isActive !== false && remainingQuota !== 0,
            remainingQuota,
          };
        }));
        setUpdatedAt(new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false }));
      } catch { /* tetap tampilkan harga terakhir/cadangan */ }
    };
    load();
    const timer = setInterval(load, 15000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  const annual = plans.find((p) => p.id === 'annual') || FALLBACK_PLANS[2];
  const monthly = plans.find((p) => p.id === 'monthly') || FALLBACK_PLANS[0];
  const annualCommission = Math.floor(annual.price * 0.3);
  const monthlyCommission = Math.floor(monthly.price * 0.3);
  return (
    <LandingLayout>
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <article className="max-w-3xl mx-auto space-y-8">
          <header className="space-y-3">
            <div className="text-[13px] font-bold uppercase tracking-wider text-[#1D4ED8]">Program Afiliasi Portal Uang</div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              Bantu orang mengelola uang dengan lebih tenang dan terima komisi 30% setiap kali mereka memperpanjang langganan
            </h1>
            <p className="text-slate-600 leading-relaxed">
              Portal Uang membantu orang mencatat transaksi, menjaga anggaran agar tidak
              melewati batas, dan menabung untuk tujuan. Jika kamu membagikan tautan atau QR referral dan ada yang berlangganan, kamu menerima komisi 30% satu tingkat saja, yaitu hanya dari orang yang langsung kamu ajak. Komisi ini <strong>berulang</strong>: masuk lagi setiap mereka memperpanjang langganan.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold">
                Daftar menjadi afiliator
              </Link>
              <Link to="/register?plan=free_trial" onClick={() => saveSelectedPlan('free_trial')} className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-slate-900 text-white font-bold">
                Coba Portal Uang terlebih dahulu
              </Link>
            </div>
            <p className="text-[13px] text-slate-500">
              Gabung afiliator memakai email dan kata sandi yang sama dengan akun member Portal Uang, tidak membuat akun baru. Sistem memberi ID afiliator PUxxxx sebagai kode referral. Nomor JargonPayment berawalan J hanya tujuan pencairan (WD).
            </p>
            <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm leading-relaxed text-slate-700">
              <strong className="text-[#1D4ED8]">Saldo afiliator adalah saldo real dan bisa dicairkan</strong> sesudah masa tahan, minimal pencairan, dan persetujuan admin, hanya ke akun JargonPayment yang diverifikasi sejak awal daftar. Sebaliknya, <strong>saldo di dashboard Portal Uang hanya saldo pencatatan keuangan saja dan tidak bisa dicairkan</strong> dari Portal Uang.
            </div>
          </header>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Skema komisi dalam bahasa sederhana</h2>
            <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-5">
              <li>Komisi <strong>30% satu tingkat saja</strong> dari pembayaran pertama dan setiap perpanjangan orang yang <strong>langsung</strong> kamu ajak.</li>
              <li>Jika orang yang kamu ajak mengajak orang lain, komisi dari orang lain itu milik mereka, bukan milikmu.</li>
              <li>Kode referralmu adalah <strong>ID afiliator PUxxxx</strong> dari sistem (afiliator pertama PU0001) dan hanya tampil di dashboard afiliator, bukan di dashboard user Portal Uang. Tautan dan QR referral memakai kode yang sama.</li>
              <li>Uji coba gratis tidak menghasilkan komisi. Komisi hanya dari pembayaran berbayar yang benar-benar masuk.</li>
              <li>Setiap akun hanya terhubung dengan satu afiliator, yaitu afiliator pertama yang mengajaknya, sehingga tidak ada perebutan pengguna.</li>
              <li>Komisi ditahan selama 14 hari untuk mengantisipasi pengembalian dana, kemudian tersedia untuk dicairkan.</li>
              <li>Minimal pencairan {rp(20000)}. WD hanya boleh ke akun JargonPayment berawalan J yang sudah diverifikasi sejak awal daftar dan disetujui admin, tidak bisa diganti ke tujuan lain. Komisi ditransfer manual sebagai saldo JargonPayment, yang bisa ditarik tunai ke e-wallet atau dipakai membayar tagihan (PPOB, misalnya listrik dan pulsa).</li>
              <li>Saldo afiliator adalah uang sungguhan yang bisa dicairkan. Saldo dashboard Portal Uang hanya catatan keuanganmu sendiri, uangnya tidak disimpan Portal Uang dan tidak bisa dicairkan dari Portal Uang.</li>
            </ul>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left bg-blue-50 text-[#1E3A8A] text-[13px] font-bold uppercase tracking-wide border-b-2 border-blue-200">
                    <th className="py-3 px-3">Paket pengguna yang kamu ajak</th>
                    <th className="py-3 px-3 bg-blue-100">Harga</th>
                    <th className="py-3 px-3 bg-blue-100 text-[#1D4ED8]">Komisimu (30%)</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.id} className="border-b last:border-0">
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{p.name}{!p.available && <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-bold text-red-700">sedang tidak tersedia</span>}{p.available && p.remainingQuota !== null && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[13px] font-bold text-amber-700">sisa kuota {p.remainingQuota}</span>}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{rp(p.price)} <span className="text-slate-400">{p.period}</span></td>
                      <td className="py-2.5 tabular-nums font-bold text-[#1D4ED8]">{rp(Math.floor(p.price * 0.3))} <span className="text-slate-400 font-normal">setiap perpanjangan</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-3">
            <h2 className="text-xl font-extrabold text-slate-900">Contoh hitungan jujur</h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Misalnya, 10 orang berlangganan paket 1 Tahun ({rp(annual.price)}) melalui tautanmu dan semuanya memperpanjang setiap tahun. Komisimu {rp(annualCommission)} per orang per tahun, dengan total{' '}
              {rp(annualCommission * 10)} per tahun selama mereka tetap berlangganan. Jika mereka memilih paket Bulanan ({rp(monthly.price)}), komisimu {rp(monthlyCommission)} per orang setiap bulan mereka memperpanjang langganan.
              {updatedAt ? ` Harga, ketersediaan, dan sisa kuota mengikuti data admin terbaru, diperbarui ${updatedAt} WIB.` : ' Menampilkan harga terakhir yang diketahui sambil memuat data admin terbaru.'}
            </p>
            <p className="text-sm text-slate-500 leading-relaxed">
              Ini contoh hitungan, bukan janji penghasilan. Hasil sebenarnya bergantung pada jumlah orang yang benar-benar berlangganan dan memperpanjang melalui tautanmu.
            </p>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Cara memulai dan alur pendaftarannya</h2>
            <ol className="space-y-2 text-sm text-slate-700 leading-relaxed list-decimal pl-5">
              <li>Login member Portal Uang. Pendaftaran afiliator memakai email terdaftar dan kata sandi yang sama, tidak membuat akun baru.</li>
              <li>Buka halaman afiliator lalu gabung. Sistem memberi ID afiliator PUxxxx sebagai kode referralmu; afiliator pertama mendapat PU0001.</li>
              <li>Isi nomor WD JargonPayment berawalan J (bebas jumlah digit sesudah J), lalu buat PIN afiliator 6 digit dan konfirmasinya.</li>
              <li><strong>Wajib upload bukti screenshot</strong> profil JargonPayment yang menampilkan nomor J tersebut dan email yang sama dengan email member Portal Uang. Tanpa bukti, pendaftaran tidak bisa lanjut.</li>
              <li>Status awal Pending. Admin memeriksa bukti dan menyetujui atau menolak secara manual. Komisi dan WD belum aktif sebelum disetujui.</li>
              <li>Sesudah disetujui, status menjadi Aktif dan nomor J terkunci sebagai satu-satunya tujuan WD.</li>
              <li>Bagikan tautan atau QR referral PUxxxx serta materi promosi siap salin. Pengguna yang kamu ajak juga dapat memasukkan kode referralmu secara manual saat mendaftar, tetapi kolom tersebut tidak wajib diisi.</li>
            </ol>
            <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold">
              Dapatkan tautan dan QR referral saya
            </Link>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8">
            <AffiliateFlowchart />
          </section>

          <section className="bg-amber-50 border border-amber-200 rounded-3xl p-5 sm:p-8 space-y-3">
            <h2 className="text-xl font-extrabold text-slate-900">Aturan main yang adil</h2>
            <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-5">
              <li>Dilarang mengirim spam, menjanjikan keuntungan, atau mengaku sebagai Portal Uang.</li>
              <li>Dilarang menggunakan kode referral sendiri atau membuat akun palsu. Komisi dari tindakan tersebut akan ditahan dan dapat dibatalkan.</li>
              <li>Pengembalian dana atau pembayaran gagal membatalkan komisi yang belum cair.</li>
              <li>Ceritakan manfaatnya apa adanya: pencatatan yang rapi, anggaran yang terjaga, dan tabungan untuk tujuan tertentu. Hal itulah yang membuat pengguna betah memperpanjang langganan, sehingga komisi berulangmu terus berjalan.</li>
            </ul>
          </section>

          <section className="text-center space-y-3 pb-4">
            <h2 className="text-2xl font-extrabold text-slate-900">Siap membantu sambil menerima komisi berulang?</h2>
            <p className="text-sm text-slate-600">Pendaftaran gratis, tanpa janji penghasilan. Komisi hanya dari orang yang langsung kamu ajak dan benar-benar membayar.</p>
            <Link to="/affiliate" className="min-h-[52px] inline-flex items-center px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-base">
              Daftar menjadi afiliator sekarang
            </Link>
          </section>
        </article>
      </main>
    </LandingLayout>
  );
}
