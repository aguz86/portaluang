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
        title="Alur Pendaftaran Afiliasi"
        steps={[
          'Daftar Portal Uang dulu, email kamu terdaftar di database Portal Uang.',
          'Validasi email di halaman afiliator.',
          'Email tervalidasi, tombol Daftar JargonPayment muncul.',
          'Daftar di jargonpayment.com/register, ambil ID pencairan kamu (J00001 sampai J10000).',
          'Gabung afiliasi dengan PIN afiliator 6 digit.',
          'Kamu dapat link dan QR referral untuk dibagikan.',
        ]}
      />
      <Flow
        title="Alur Pencairan Komisi"
        steps={[
          'Downline membayar atau memperpanjang langganan lewat link/QR kamu.',
          'Komisi 30% recurring masuk, melewati masa tahan 14 hari.',
          'Setelah masa tahan, komisi masuk saldo tersedia.',
          'Ajukan pencairan: isi form ID pencairan JargonPayment dan konfirmasi PIN. Minimal Rp20.000.',
          'Admin memeriksa dan memberi approval.',
          'Komisi masuk ke JargonPayment sebagai saldo e-wallet.',
        ]}
      />
    </div>
  );
}
