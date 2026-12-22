# Keamanan: backup offsite, snapshot restore, TLS, CSP, revocation

- Backup tetap terenkripsi AES-256-GCM di Supabase dan bisa diunduh
  admin sebagai berkas terenkripsi untuk disimpan di luar Supabase.
- Bila `BACKUP_OFFSITE_URL` diisi (HTTPS publik), setiap backup juga
  di-PUT ke endpoint itu sebagai JSON `{id, createdAt, checksum,
  envelope}` dengan header `X-Backup-Id`/`X-Backup-Checksum` dan Bearer
  `BACKUP_OFFSITE_TOKEN` bila ada. Restore offsite mengambil GET dari
  URL yang sama, memverifikasi checksum, lalu snapshot restore penuh.
- Snapshot restore menghapus baris cakupan backup yang dibuat sesudah
  backup, menulis kembali baris backup, satu pernyataan atomik, sesudah
  backup pengaman. Kredensial/OTP/blob CMS tidak disentuh.
- TLS database terverifikasi penuh bila `DATABASE_SSL_CA` diisi CA
  Supabase, atau `sslmode=verify-ca/verify-full`, atau
  `DATABASE_SSL_REJECT_UNAUTHORIZED=true`. Tanpa itu koneksi terenkripsi
  tanpa verifikasi sertifikat dan log server mengatakannya jujur.
- CSP membatasi script/style/connect/frame; `unsafe-inline` script masih
  untuk skrip PWA inline, style inline untuk React.
- Token admin punya versi sesi di Supabase: logout/cabut semua/kode
  pemulihan membatalkan token lama. Kode TOTP tidak bisa dipakai ulang.
- Reset kata sandi memakai kebijakan kuat yang sama dengan registrasi;
  attempts OTP naik atomik. Limiter tidak percaya identitas klaim klien.
