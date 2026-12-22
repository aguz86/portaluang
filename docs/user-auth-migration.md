# Auth User Server-Side Bertahap

## Yang sudah jalan
- `POST /api/auth/register` membuat kredensial di Supabase `app_state`
  kunci `user_auth_<email>`: hash kata sandi scrypt, status verifikasi
  email, `tokenVersion`. Kata sandi asli tidak disimpan.
- `POST /api/auth/login` memeriksa hash di server dan menerbitkan token
  sesi bertanda tangan HMAC. Masa berlaku mengikuti pengaturan sesi admin.
- `GET /api/auth/me` dan `POST /api/auth/logout` (opsi `allDevices`
  menaikkan `tokenVersion`, token lama langsung tidak berlaku).
- Reset kata sandi lewat OTP menulis hash ke `user_auth_*`, menaikkan
  `tokenVersion`, dan menghapus hash lama dari profil.
- Endpoint data user wajib token yang cocok untuk akun yang sudah punya
  kredensial server: `GET/POST /api/sync/:userId`,
  `GET /api/user/subscription-status`, `GET /api/user/invoice-pdf/:id`.
- Secret tanda tangan memakai `USER_AUTH_SECRET`, atau bila kosong
  `ADMIN_SESSION_SECRET`, atau `ENCRYPTION_KEY` yang sudah terpasang.

## Migrasi akun lama (tidak memutus user)
Akun lama hanya punya profil/data sync, belum punya kata sandi server.
Akun itu tidak boleh diklaim tanpa bukti kepemilikan email, karena data
keuangannya sudah ada. Jalur klaim:
1. OTP email register/reset benar -> server menerbitkan `claimToken`
   15 menit -> register/reset membuat `user_auth_*` dan mengunci data.
2. Reset lama yang pernah menyimpan hash di profil dimigrasi otomatis
   saat login dengan kata sandi yang benar.

Selama email/OTP belum aktif, akun lama belum bisa diklaim dengan aman.
Karena itu login akun lama tetap memakai alur lama untuk sementara agar
user tidak terputus. Batasnya jujur: akun legacy yang belum diklaim
masih punya sisa IDOR sync/status/tagihan bagi yang tahu emailnya.
Begitu email aktif dan user klaim/reset, sisa itu tertutup per akun.
Langkah penutup berikutnya: setelah email jalan dan masa klaim cukup,
matikan fallback legacy.

## Trial/langganan
Perbaikan ini tidak mengubah aturan trial/langganan. Penegakan trial
sekali per email dan aktivasi paket berbayar hanya dari callback Duitku
terverifikasi adalah pekerjaan server terpisah berikutnya.
