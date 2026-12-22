import React from 'react';

// Flowchart afiliasi: langkah bernomor + panah, clean dan mobile friendly.
function Flow({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="space-y-0">
      <h3 className="font-bold text-slate-900 mb-3">{title}</h3>
      {steps.map((step, i) => (
        <React.Fragment key={i}>
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="shrink-0 w-7 h-7 rounded-full bg-[#2563EB] text-white text-sm font-bold flex items-center justify-center tabular-nums">
              {i + 1}
            </span>
            <span className="text-sm text-slate-700 leading-relaxed pt-0.5">{step}</span>
          </div>
          {i < steps.length - 1 && (
            <div className="flex justify-center py-1 text-[#2563EB] font-bold" aria-hidden="true">↓</div>
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

export default function AffiliateFlowchart() {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Flow
        title="Alur pendaftaran afiliator"
        steps={[
          'Login member Portal Uang; gabung afiliator memakai email dan kata sandi yang sama.',
          'Sistem memberi ID afiliator PUxxxx sebagai kode referral; afiliator pertama PU0001.',
          'Isi nomor WD JargonPayment berawalan J dan buat PIN afiliator 6 digit.',
          'Wajib upload bukti screenshot profil JargonPayment: nomor J dan email yang sama dengan member.',
          'Status Pending sampai admin menyetujui bukti secara manual.',
          'Sesudah disetujui, bagikan tautan atau QR referral PUxxxx; nomor J terkunci untuk WD.',
        ]}
      />
      <Flow
        title="Alur pencairan komisi"
        steps={[
          'Pengguna yang kamu ajak membayar atau memperpanjang langganan melalui tautan atau QR referralmu.',
          'Komisi berulang 30% masuk, lalu ditahan selama 14 hari.',
          'Setelah masa tahan berakhir, komisi masuk ke saldo yang siap dicairkan.',
          'Ajukan pencairan minimum Rp20.000 dengan konfirmasi PIN. WD hanya ke akun JargonPayment yang diverifikasi sejak awal daftar.',
          'Admin memeriksa pengajuan dan memberikan persetujuan.',
          'Admin mentransfer komisi secara manual sebagai saldo JargonPayment.',
          'Saldo JargonPayment bisa ditarik tunai ke e-wallet atau dipakai untuk kebutuhan PPOB lain di JargonPayment.',
        ]}
      />
    </div>
  );
}
