# Afiliasi Portal Uang — affiliate.portaluang.id

Komisi 30% RECURRING, HANYA LEVEL 1 (langsung), dari pembayaran langganan yang
terverifikasi: pembayaran pertama dan setiap perpanjangan pengguna yang langsung
diajak afiliator itu selama ia masih berlangganan, ke afiliator first-touch yang
sama (atribusi tidak bisa diganti/dibajak kode lain). Tidak ada level 2 dst:
pengguna yang diajak downline tidak memberi komisi ke afiliator di atasnya.
Kode referral afiliator = user ID JargonPayment miliknya (J00001-J10000),
autolock: sekali terikat tidak bisa diubah user maupun admin. Link dan QR
referral memakai kode yang sama, pencairan juga masuk ke ID yang sama.
Trial, kupon gratis, dan kompensasi tidak menghasilkan komisi.
Saldo komisi afiliator terpisah total dari saldo/dompet member.

## Langkah subdomain (dilakukan Sam, tidak diubah otomatis)

1. Altare → app Portaluang → Network/Domains → Add domain `affiliate.portaluang.id`.
2. Altare menampilkan record DNS yang diminta (TXT verifikasi + CNAME).
3. Cloudflare → zona portaluang.id → tambahkan record persis seperti diminta Altare,
   proxy DNS-only (awan abu-abu) seperti apex.
4. Kembali ke Altare → Check now sampai status Active/HTTPS.
5. Buka https://affiliate.portaluang.id — app otomatis menampilkan dashboard
   afiliator di root subdomain itu. Sebelum DNS aktif, uji lewat
   https://portaluang.id/affiliate.

## Flow

- Afiliator login email member yang sama + PIN afiliator 6 digit, sesi terpisah 12 jam.
- Link referral `https://portaluang.id/register?ref=J00002` (kode = user ID
  JargonPayment afiliator, terkunci), atribusi first-touch level 1 saja,
  satu akun pembeli satu afiliator, self-referral ditolak.
- Pembeli membayar langganan → callback Duitku terverifikasi → komisi 30%
  status masa tahan 14 hari → tersedia.
- Sinyal IP/device sama antara afiliator dan pembeli → komisi flagged,
  admin melepas atau membatalkan di Manajemen Afiliasi.
- Refund/chargeback/gagal → komisi belum cair dibatalkan.
- Flow gabung: daftar Portal Uang → validasi email terdaftar di database Portal Uang
  (`POST /api/affiliate/validate-email`, rate limit 10/15 menit per IP, jawaban hanya
  ya/tidak tanpa membocorkan daftar email; login afiliator tetap memeriksa ulang di
  server) → daftar JargonPayment di https://jargonpayment.com/register untuk mengambil ID
  JargonPayment (format J00001 sampai J10000) → gabung afiliasi dengan ID itu
  (langsung jadi kode referral dan terkunci; afiliator lama kode acak mengikat
  ID-nya sekali saat masuk lagi, atribusi lama ikut pindah) → komisi recurring
  30% hanya level 1
  → pencairan ditransfer sebagai saldo JargonPayment setelah approval admin.
- Pencairan: ID otomatis sama dengan kode referral/user ID JargonPayment
  terkunci afiliator (tidak diisi bebas, tidak bisa diganti, dipakai ulang di
  setiap pencairan), minimal Rp20.000,
  konfirmasi ulang PIN + centang persetujuan → approval admin → komisi
  ditransfer sebagai saldo JargonPayment (ditransfer manual oleh admin, tidak
  ada transfer otomatis dari sistem ini). Saldo JargonPayment tersebut bisa
  ditarik tunai (cash) ke e-wallet atau dipakai untuk kebutuhan PPOB lain di
  JargonPayment.
- Simulasi di dashboard afiliator (`POST /api/affiliate/simulate`, login
  afiliator): hitungan komisi 30% level 1 saja (level 2 dst selalu Rp0 untuk
  afiliator di atasnya) + cek pencairan ke ID terkunci yang sama. Aman:
  hanya membaca saldo komisi sendiri, tidak menulis DB, tidak membuat
  payout, tanpa PIN, ID lain ditolak 409 sama seperti pencairan asli.
- Admin hanya melihat statistik agregat dan saldo komisi afiliator;
  saldo dompet member per user tidak ditampilkan.

## QR, kolom referral, artikel

- Dashboard afiliator: QR link referral dibuat otomatis dari link unik,
  bisa diunduh PNG dan linknya disalin.
- Form pendaftaran punya kolom Kode Referral opsional (tidak wajib),
  terisi otomatis dari link/QR `?ref=KODE`, divalidasi server
  (`GET /api/affiliate/validate`), self-referral ditolak.
- Artikel publik: https://portaluang.id/program-afiliasi — CTA daftar
  afiliator, skema komisi 30% recurring, contoh hitungan jujur, aturan anti spam.
- Komisi dicatat per invoice (idempotent), ditandai `recurringCount` dan
  `isRenewal` untuk pembayaran perpanjangan.
- Skema lama (15% pembayaran pertama, bonus Rp25.000 per 5 referral) BUKAN
  skema resmi dan tidak berlaku. Artikel/panduan lama di DB/CMS yang masih
  menyebutnya dibersihkan server saat `/api/posts` dan `/api/guides` dibaca,
  diganti skema resmi 30% recurring di atas.
