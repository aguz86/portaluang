# Afiliasi Portal Uang — affiliate.portaluang.id

Komisi 30% dari pembayaran langganan yang terverifikasi callback Duitku.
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
- Link referral `https://portaluang.id/register?ref=KODE`, atribusi first-touch,
  satu akun pembeli satu afiliator, self-referral ditolak.
- Pembeli membayar langganan → callback Duitku terverifikasi → komisi 30%
  status masa tahan 14 hari → tersedia.
- Sinyal IP/device sama antara afiliator dan pembeli → komisi flagged,
  admin melepas atau membatalkan di Manajemen Afiliasi.
- Refund/chargeback/gagal → komisi belum cair dibatalkan.
- Pencairan: form ID `J` + 6 digit (contoh J203900), minimal Rp50.000,
  konfirmasi ulang PIN + centang persetujuan → approval admin → dibayar manual
  oleh admin di luar sistem (tidak ada transfer otomatis).
- Admin hanya melihat statistik agregat dan saldo komisi afiliator;
  saldo dompet member per user tidak ditampilkan.
