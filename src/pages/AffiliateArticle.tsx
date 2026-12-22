import React from 'react';
import { Link } from 'react-router-dom';
import { LandingLayout } from '../components/LandingLayout';
import AffiliateFlowchart from '../components/AffiliateFlowchart';

// Artikel program afiliasi: CTA daftar afiliator + skema komisi 30% recurring.
// Contoh hitungan jujur, bukan janji penghasilan.
const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID');

const PLANS = [
  { name: 'Bulanan', price: 29000, period: 'per bulan' },
  { name: '6 Bulan', price: 149000, period: 'per 6 bulan' },
  { name: '1 Tahun', price: 249000, period: 'per tahun' },
];

export default function AffiliateArticle() {
  return (
    <LandingLayout>
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <article className="max-w-3xl mx-auto space-y-8">
          <header className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Program Afiliasi Portal Uang</div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              Bantu orang mengelola uang lebih tenang, dapat komisi 30% setiap mereka memperpanjang
            </h1>
            <p className="text-slate-600 leading-relaxed">
              Portal Uang membantu orang mencatat transaksi, menjaga anggaran agar tidak
              melewati batas, dan menabung untuk tujuan. Kalau kamu membagikan link atau QR
              referral kamu dan ada yang berlangganan, kamu menerima komisi 30% — bukan
              hanya sekali, tapi <strong>recurring</strong>: setiap kali downline kamu
              memperpanjang langganan selama ia masih bersedia berlangganan, komisi 30%
              masuk lagi ke saldo afiliator kamu.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-emerald-600 text-white font-bold">
                Daftar Jadi Afiliator
              </Link>
              <Link to="/register" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-slate-900 text-white font-bold">
                Coba Portal Uang Dulu
              </Link>
            </div>
            <p className="text-xs text-slate-500">
              Syaratnya: daftar Portal Uang dan validasi email terdaftar dulu, setelah
              tervalidasi tombol Daftar JargonPayment muncul. Daftar di jargonpayment.com/register
              untuk mengambil ID pencairan (J00001 sampai J10000), karena komisi dicairkan
              ke JargonPayment sebagai saldo e-wallet. Login afiliator memakai email member
              yang sama ditambah PIN afiliator 6 digit.
            </p>
          </header>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Skema komisinya, bahasa awam</h2>
            <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-5">
              <li>Komisi <strong>30%</strong> dari pembayaran langganan yang terverifikasi, di pembayaran pertama <strong>dan setiap perpanjangan</strong> downline kamu.</li>
              <li>Uji coba gratis tidak menghasilkan komisi. Komisi hanya dari pembayaran berbayar yang benar-benar masuk.</li>
              <li>Satu akun hanya terhubung ke satu afiliator (yang pertama), jadi tidak ada perebutan downline.</li>
              <li>Komisi melewati masa tahan 14 hari untuk antisipasi pengembalian dana, lalu tersedia untuk dicairkan.</li>
              <li>Minimal pencairan {rp(20000)}, diajukan dari dashboard afiliator memakai ID pencairan JargonPayment kamu (J00001 sampai J10000). Komisi hanya bisa dicairkan ke JargonPayment sebagai saldo e-wallet setelah approval admin. Saat ini tidak ada tujuan pencairan lain.</li>
              <li>Saldo komisi afiliator terpisah dari saldo dompet member kamu.</li>
            </ul>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-500 border-b">
                    <th className="py-2 pr-3">Paket downline</th>
                    <th className="py-2 pr-3">Harga</th>
                    <th className="py-2">Komisi kamu 30%</th>
                  </tr>
                </thead>
                <tbody>
                  {PLANS.map((p) => (
                    <tr key={p.name} className="border-b last:border-0">
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{p.name}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{rp(p.price)} <span className="text-slate-400">{p.period}</span></td>
                      <td className="py-2.5 tabular-nums font-bold text-emerald-700">{rp(Math.floor(p.price * 0.3))} <span className="text-slate-400 font-normal">tiap perpanjangan</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-3">
            <h2 className="text-xl font-extrabold text-slate-900">Contoh hitungan jujur</h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Misalnya 10 orang berlangganan paket 1 Tahun lewat link kamu dan semuanya
              memperpanjang tiap tahun. Komisi kamu {rp(74700)} per orang per tahun, total{' '}
              {rp(747000)} per tahun selama mereka tetap berlangganan. Kalau yang
              berlangganan paket Bulanan, komisinya {rp(8700)} per orang setiap bulan mereka
              memperpanjang.
            </p>
            <p className="text-sm text-slate-500 leading-relaxed">
              Ini contoh hitungan, bukan janji penghasilan. Hasil nyata tergantung berapa
              orang yang benar-benar berlangganan dan memperpanjang lewat link kamu.
            </p>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">Cara mulai, alur pendaftaran</h2>
            <ol className="space-y-2 text-sm text-slate-700 leading-relaxed list-decimal pl-5">
              <li>Daftar Portal Uang dulu. Email kamu harus terdaftar di database Portal Uang.</li>
              <li>Validasi email terdaftar di halaman afiliator.</li>
              <li>Email tervalidasi, tombol Daftar JargonPayment muncul.</li>
              <li>Daftar <a className="font-semibold text-emerald-700 underline underline-offset-2" href="https://jargonpayment.com/register" target="_blank" rel="noreferrer">JargonPayment di jargonpayment.com/register</a>.</li>
              <li>Ambil ID pencairan kamu, format J00001 sampai J10000. Komisi nanti masuk ke sana sebagai saldo e-wallet.</li>
              <li>Gabung afiliasi dengan PIN afiliator 6 digit.</li>
              <li>Kamu dapat link dan QR referral untuk dibagikan, plus materi promosi siap salin. Downline bisa juga mengisi kode referral kamu manual di kolom referral saat pendaftaran, kolom itu tidak wajib.</li>
            </ol>
            <Link to="/affiliate" className="min-h-[48px] inline-flex items-center px-5 rounded-xl bg-emerald-600 text-white font-bold">
              Ambil Link dan QR Referral Saya
            </Link>
          </section>

          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8">
            <AffiliateFlowchart />
          </section>

          <section className="bg-amber-50 border border-amber-200 rounded-3xl p-5 sm:p-8 space-y-3">
            <h2 className="text-xl font-extrabold text-slate-900">Aturan main yang adil</h2>
            <ul className="space-y-2 text-sm text-slate-700 leading-relaxed list-disc pl-5">
              <li>Dilarang spam, janji keuntungan, atau mengaku-ngaku sebagai Portal Uang.</li>
              <li>Dilarang memakai kode referral sendiri dan membuat akun palsu. Komisi dari pola seperti itu ditahan dan bisa dibatalkan.</li>
              <li>Pengembalian dana atau pembayaran gagal membatalkan komisi yang belum cair.</li>
              <li>Ceritakan manfaatnya apa adanya: pencatatan rapi, anggaran terjaga, tabungan tujuan. Itu yang membuat downline betah memperpanjang, dan komisi recurring kamu jalan terus.</li>
            </ul>
          </section>

          <section className="text-center space-y-3 pb-4">
            <h2 className="text-2xl font-extrabold text-slate-900">Siap membantu sambil dapat komisi recurring?</h2>
            <p className="text-sm text-slate-600">Daftar afiliator gratis. Komisi 30% tiap pembayaran dan perpanjangan downline kamu.</p>
            <Link to="/affiliate" className="min-h-[52px] inline-flex items-center px-6 rounded-xl bg-emerald-600 text-white font-bold text-base">
              Daftar Jadi Afiliator Sekarang
            </Link>
          </section>
        </article>
      </main>
    </LandingLayout>
  );
}
