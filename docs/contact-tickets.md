# Tiket Kontak Portal Uang

Form kontak (`/contact`) membuat case di Supabase `app_state` kunci
`contact_tickets`, nomor berurutan `PU-000001`, `PU-000002`, dan seterusnya.
Nomor diterbitkan dan terkunci sejak halaman kontak dibuka (reservasi
2 jam), lalu nomor yang sama dipakai saat form dikirim. Daftar subjek
dwibahasa (ID/EN) bisa dicustom admin di menu Tiket Kontak; pilihan
Lainnya/Other selalu ada dengan isian bebas. Pengguna cek status dengan
nomor tiket + email pengirim di halaman kontak.

## Notifikasi email

- **Tiket baru** — email konfirmasi ke pengirim berisi nomor tiket, subjek,
  status, dan tautan cek status (bahasa mengikuti mode ID/EN pengirim), plus
  email pemberitahuan ke admin berisi data pengirim dan isi pesan.
- **Status diubah admin** (Approve/Pending/Selesai/Ditolak) — email update
  status ke pengirim, hanya bila status benar berubah.
- Penerima admin: email kontak dari Pengaturan Situs dan email developer
  dari Monitor Error, bila terisi. Tidak ada alamat karangan.
- Isi pesan tidak diulang ke email pengirim dan catatan admin bersifat
  internal, tidak pernah dikirim ke pengguna.
- Kegagalan email tidak menggagalkan tiket. Hasil tiap pengiriman dicatat
  di tiket (`notifications`, maks 20 entri) dan tampil di detail tiket
  admin: terkirim, belum dikonfigurasi, atau gagal.
- Bila layanan email (FreeResend/SMTP) belum dikonfigurasi, notifikasi
  dicatat jujur sebagai belum dikonfigurasi dan halaman kontak memberi tahu
  pengguna untuk menyimpan nomor tiketnya.

Implementasi: `server/contactTickets.ts` (alur tiket) dan
`server/contactTicketNotifications.ts` (email user/admin).
