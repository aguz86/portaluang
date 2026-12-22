import React from 'react';

// Flowchart afiliasi: langkah bernomor + panah, clean dan mobile friendly.
function Flow({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="space-y-0">
      <h3 className="font-bold text-slate-900 mb-3">{title}</h3>
      {steps.map((step, i) => (
        <React.Fragment key={i}>
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="shrink-0 w-7 h-7 rounded-full bg-emerald-600 text-white text-sm font-bold flex items-center justify-center tabular-nums">
              {i + 1}
            </span>
            <span className="text-sm text-slate-700 leading-relaxed pt-0.5">{step}</span>
          </div>
          {i < steps.length - 1 && (
            <div className="flex justify-center py-1 text-emerald-600 font-bold" aria-hidden="true">↓</div>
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
          'Daftar Portal Uang terlebih dahulu hingga emailmu terdaftar.',
          'Verifikasi emailmu di halaman afiliator.',
          'Setelah email terverifikasi, tombol Daftar JargonPayment akan muncul.',
          'Daftar di jargonpayment.com/register dan dapatkan nomor akun JargonPayment milikmu (J00001 sampai J10000).',
          'Bergabunglah sebagai afiliator dengan PIN 6 digit dan nomor akun JargonPayment itu. Nomor tersebut langsung menjadi kode ajakanmu dan terkunci, tidak bisa diubah.',
          'Kamu akan mendapatkan tautan dan QR ajakan berkode sama dengan nomor akun JargonPayment milikmu untuk dibagikan. Komisi 30% hanya satu tingkat: hanya dari pengguna yang langsung kamu ajak, tidak ada tingkat kedua dan seterusnya.',
        ]}
      />
      <Flow
        title="Alur pencairan komisi"
        steps={[
          'Pengguna yang langsung kamu ajak membayar atau memperpanjang langganan melalui tautan atau QR ajakanmu. Pengguna yang diajak oleh orang yang kamu ajak tidak memberi komisi kepadamu.',
          'Komisi berulang 30% masuk, lalu ditahan selama 14 hari.',
          'Setelah masa tahan berakhir, komisi masuk ke saldo yang siap dicairkan.',
          'Ajukan pencairan dan konfirmasi PIN. Tujuan pencairan otomatis sama dengan kode ajakan/nomor akun JargonPayment terkunci milikmu. Pencairan minimum Rp20.000.',
          'Admin memeriksa pengajuan dan memberikan persetujuan.',
          'Admin mentransfer komisi secara manual sebagai saldo JargonPayment.',
          'Saldo JargonPayment bisa ditarik tunai ke dompet digital atau dipakai membayar tagihan (PPOB, misalnya listrik dan pulsa) di JargonPayment.',
        ]}
      />
    </div>
  );
}
