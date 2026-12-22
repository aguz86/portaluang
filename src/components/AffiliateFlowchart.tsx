import React from 'react';
import { useLanguage } from '../i18n';

// Flowchart afiliasi: langkah bernomor + panah, clean dan mobile friendly.
// Alur mengikuti keputusan final: email+password member yang sama, ID
// referral PUxxxx (afiliator pertama PU0001, hanya di dashboard affiliate),
// bukti screenshot JargonPayment wajib, approval manual admin wajib, dan
// pencairan hanya ke nomor J terverifikasi sejak awal daftar.
function Flow({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="space-y-0">
      <h3 className="font-bold text-slate-900 mb-3">{title}</h3>
      <ol className="space-y-0">
        {steps.map((step, i) => (
          <React.Fragment key={i}>
            <li className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <span
                aria-hidden="true"
                className="shrink-0 w-7 h-7 rounded-full bg-[#2563EB] text-white text-sm font-bold flex items-center justify-center tabular-nums"
              >
                {i + 1}
              </span>
              <span className="text-sm text-slate-700 leading-relaxed pt-0.5 break-words">{step}</span>
            </li>
            {i < steps.length - 1 && (
              <li className="flex justify-center py-1 text-[#1D4ED8] font-bold" aria-hidden="true">↓</li>
            )}
          </React.Fragment>
        ))}
      </ol>
    </div>
  );
}

export default function AffiliateFlowchart() {
  const { lang } = useLanguage();
  const en = lang === 'en';

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Flow
        title={en ? 'Affiliate sign-up flow' : 'Alur pendaftaran afiliator'}
        steps={en ? [
          'Sign in to Portal Uang with the same member email and password — no new account is created.',
          'Open Affiliate → Join. While you are signed in, validation uses your registered Portal Uang email.',
          'The system creates your PUxxxx affiliate/referral ID automatically (the first affiliate is PU0001). This ID only appears in the affiliate dashboard, never in your Portal Uang user dashboard.',
          'Enter your payout number — any Jxxxx number as long as it starts with J — plus a separate 6-digit affiliate PIN and its confirmation.',
          'Uploading proof is mandatory: a screenshot of your JargonPayment profile showing that J number and the same email as your member account. It cannot be skipped.',
          'Your status becomes Pending. Commission and withdrawals are not active yet.',
          'An admin reviews the proof manually and approves or rejects it. Manual admin approval is mandatory.',
          'Once approved, your status becomes Active and the verified J number is locked from the start of sign-up.',
        ] : [
          'Masuk Portal Uang dengan email dan password member yang sama — tidak ada akun baru yang dibuat.',
          'Buka Afiliasi → Gabung. Selama kamu masih login, validasi memakai email terdaftar Portal Uang milikmu.',
          'Sistem membuat ID affiliate/referral PUxxxx otomatis (afiliator pertama PU0001). ID ini hanya muncul di dashboard affiliate, tidak pernah di dashboard user Portal Uang.',
          'Isi nomor pencairanmu — nomor Jxxxx bebas asal diawali huruf J — plus PIN afiliator 6 digit terpisah dan konfirmasinya.',
          'Upload bukti wajib: screenshot profil JargonPayment yang menampilkan nomor J itu dan email yang sama dengan email membermu. Tidak bisa dilewati.',
          'Statusmu menjadi Pending. Komisi dan pencairan belum aktif.',
          'Admin memeriksa bukti secara manual lalu menyetujui atau menolak. Approval manual admin wajib.',
          'Setelah disetujui, statusmu Aktif dan nomor J terverifikasi terkunci sejak awal daftar.',
        ]}
      />
      <Flow
        title={en ? 'Commission withdrawal flow' : 'Alur pencairan komisi'}
        steps={en ? [
          'Share your PUxxxx referral link or QR. Someone you invite pays or renews through it.',
          'A recurring 30% commission is recorded, then held for 14 days.',
          'After the hold ends, the commission moves to your available balance. Affiliate balance is real, withdrawable money — unlike the balance in the portaluang.id dashboard, which is financial record-keeping only and cannot be withdrawn.',
          'Request a withdrawal of at least Rp20,000 and confirm with your affiliate PIN. Withdrawals can only go to the J account verified since sign-up; the destination cannot be changed to another number.',
          'An admin reviews the request in realtime monitoring and approves it.',
          'The admin transfers the commission manually to your verified J number and records the transfer reference.',
          'Only after the real transfer is done is the withdrawal marked as transferred and your paid balance updated.',
        ] : [
          'Bagikan tautan atau QR referral PUxxxx milikmu. Pengguna yang kamu ajak membayar atau memperpanjang lewat tautan itu.',
          'Komisi berulang 30% tercatat, lalu ditahan selama 14 hari.',
          'Setelah masa tahan berakhir, komisi masuk ke saldo siap cair. Saldo affiliate adalah saldo real yang bisa ditarik — berbeda dengan saldo di dashboard portaluang.id yang hanya pencatatan keuangan dan tidak bisa ditarik.',
          'Ajukan pencairan minimal Rp20.000 dan konfirmasi dengan PIN afiliator. Pencairan hanya boleh ke akun J yang sudah diverifikasi sejak awal daftar; tujuannya tidak bisa diganti ke nomor lain.',
          'Admin memeriksa pengajuan lewat monitoring realtime lalu menyetujuinya.',
          'Admin mentransfer komisi secara manual ke nomor J terverifikasimu dan mencatat referensi transfernya.',
          'Hanya setelah transfer nyata selesai pencairan ditandai sudah ditransfer dan saldo terbayar diperbarui.',
        ]}
      />
    </div>
  );
}
