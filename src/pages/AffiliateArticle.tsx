import React from 'react';
import { Link } from 'react-router-dom';
import { LandingLayout } from '../components/LandingLayout';
import AffiliateFlowchart from '../components/AffiliateFlowchart';

// Artikel program afiliasi: CTA daftar afiliator + skema komisi berulang 30%.
// Contoh hitungan jujur, bukan janji penghasilan.
const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID');

const PLANS = [
  { name: 'Bulanan', price: 49000, period: 'per bulan' },
  { name: '6 Bulan', price: 199000, period: 'per 6 bulan' },
  { name: '1 Tahun', price: 349000, period: 'per tahun' },
];

export default function AffiliateArticle() {
  return (
    <LandingLayout>
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <article className="max-w-3xl mx-auto space-y-8">
          <header className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Program Afiliasi Portal Uang</div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              Bantu orang mengelola uang dengan lebih tenang dan terima komisi 30% setiap kali mereka memperpanjang langganan
            </h1>
            <p className="text-slate-600 leading-relaxed">
              Portal Uang membantu orang mencatat transaksi, menjaga anggaran agar tidak
              melewati batas, dan menabung untuk tujuan. Jika kamu membagikan tautan atau QR referral dan ada yang berlangganan, kamu menerima komisi 30% hanya level 1 (langsung). Komisi ini tidak hanya diberikan sekali, tetapi <strong>berulang</strong>: setiap kali pengguna yang langsung kamu ajak memperpanjang langganannya, komisi 30% akan masuk lagi ke saldo afiliatormu. Tidak ada level 2 dan seterusnya.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-emerald-600 text-white font-bold">
                Daftar menjadi afiliator
              </Link>
              <Link to="/register" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-slate-900 text-white font-bold">
                Coba Portal Uang terlebih dahulu
              </Link>
            </div>
            <p className="text-xs text-slate-500">
              Syaratnya, daftar Portal Uang dan verifikasi emailmu terlebih dahulu. Setelah terverifikasi, tombol Daftar JargonPayment akan muncul. Daftarlah di jargonpayment.com/register untuk mendapatkan user ID JargonPayment (J00001 sampai J10000). ID itu menjadi kode referralmu dan terkunci, karena komisi ditransfer sebagai saldo JargonPayment, yang bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment. Untuk masuk sebagai afiliator, gunakan email akun Portal Uang yang sama dan PIN afiliator 6 digit.
            </p>
          </header>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Skema komisi dalam bahasa sederhana</h2>
            <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-5">
              <li>Komisi <strong>30% hanya level 1 (langsung)</strong> dari pembayaran langganan yang terverifikasi, pada pembayaran pertama <strong>dan setiap perpanjangan</strong> langganan pengguna yang <strong>langsung</strong> kamu ajak.</li>
              <li><strong>Tidak ada level 2 dan seterusnya.</strong> Jika pengguna yang kamu ajak mengajak orang lain, komisi dari orang lain itu milik pengguna tersebut, bukan milikmu.</li>
              <li>Kode referralmu <strong>sama persis dengan user ID JargonPayment</strong> milikmu dan <strong>terkunci otomatis</strong>, tidak bisa diubah olehmu maupun admin. Tautan dan QR referral memakai kode yang sama.</li>
              <li>Uji coba gratis tidak menghasilkan komisi. Komisi hanya dari pembayaran berbayar yang benar-benar masuk.</li>
              <li>Setiap akun hanya terhubung dengan satu afiliator, yaitu afiliator pertama yang mengajaknya, sehingga tidak ada perebutan pengguna.</li>
              <li>Komisi ditahan selama 14 hari untuk mengantisipasi pengembalian dana, kemudian tersedia untuk dicairkan.</li>
              <li>Minimal pencairan {rp(20000)}. Pencairan diajukan dari dashboard afiliator dan otomatis masuk ke user ID JargonPayment terkunci milikmu (J00001 sampai J10000), sama dengan kode referralmu. Setelah disetujui admin, komisi ditransfer secara manual sebagai saldo JargonPayment (bukan transfer otomatis dari Portal Uang). Saldo tersebut bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.</li>
              <li>Saldo komisi afiliator terpisah dari saldo dompet akun Portal Uangmu.</li>
            </ul>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left bg-blue-50 text-[#1E3A8A] text-[13px] font-bold uppercase tracking-wide border-b-2 border-blue-200">
                    <th className="py-3 px-3">Paket pengguna yang kamu ajak</th>
                    <th className="py-3 px-3 bg-blue-100">Harga</th>
                    <th className="py-3 px-3 bg-emerald-50 text-emerald-700">Komisimu (30%)</th>
                  </tr>
                </thead>
                <tbody>
                  {PLANS.map((p) => (
                    <tr key={p.name} className="border-b last:border-0">
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{p.name}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{rp(p.price)} <span className="text-slate-400">{p.period}</span></td>
                      <td className="py-2.5 tabular-nums font-bold text-emerald-700">{rp(Math.floor(p.price * 0.3))} <span className="text-slate-400 font-normal">setiap perpanjangan</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-3">
            <h2 className="text-xl font-extrabold text-slate-900">Contoh hitungan jujur</h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Misalnya, 10 orang berlangganan paket 1 Tahun melalui tautanmu dan semuanya memperpanjang setiap tahun. Komisimu {rp(104700)} per orang per tahun, dengan total{' '}
              {rp(1047000)} per tahun selama mereka tetap berlangganan. Jika mereka memilih paket Bulanan, komisimu {rp(14700)} per orang setiap bulan mereka memperpanjang langganan.
            </p>
            <p className="text-sm text-slate-500 leading-relaxed">
              Ini contoh hitungan, bukan janji penghasilan. Hasil sebenarnya bergantung pada jumlah orang yang benar-benar berlangganan dan memperpanjang melalui tautanmu.
            </p>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Cara memulai dan alur pendaftarannya</h2>
            <ol className="space-y-2 text-sm text-slate-700 leading-relaxed list-decimal pl-5">
              <li>Daftar Portal Uang terlebih dahulu. Emailmu harus sudah terdaftar di Portal Uang.</li>
              <li>Verifikasi emailmu di halaman afiliator.</li>
              <li>Setelah email terverifikasi, tombol Daftar JargonPayment akan muncul.</li>
              <li>Daftar <a className="font-semibold text-emerald-700 underline underline-offset-2" href="https://jargonpayment.com/register" target="_blank" rel="noreferrer">JargonPayment di jargonpayment.com/register</a>.</li>
              <li>Dapatkan user ID JargonPayment milikmu dengan format J00001 sampai J10000. ID itu menjadi kode referralmu dan terkunci. Komisi akan ditransfer ke akun tersebut sebagai saldo JargonPayment, yang bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.</li>
              <li>Bergabunglah sebagai afiliator dengan membuat PIN afiliator 6 digit dan mengisi user ID JargonPayment milikmu sekali untuk mengunci kode referralmu.</li>
              <li>Kamu akan mendapatkan tautan dan QR referral untuk dibagikan, serta materi promosi yang siap disalin. Pengguna yang kamu ajak juga dapat memasukkan kode referralmu secara manual saat mendaftar, tetapi kolom tersebut tidak wajib diisi.</li>
            </ol>
            <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-emerald-600 text-white font-bold">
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
            <p className="text-sm text-slate-600">Pendaftaran afiliator gratis. Kamu menerima komisi 30% hanya level 1 dari setiap pembayaran dan perpanjangan langganan pengguna yang langsung kamu ajak. Tidak ada level 2 dan seterusnya.</p>
            <Link to="/affiliate" className="min-h-[52px] inline-flex items-center px-6 rounded-xl bg-emerald-600 text-white font-bold text-base">
              Daftar menjadi afiliator sekarang
            </Link>
          </section>
        </article>
      </main>
    </LandingLayout>
  );
}
