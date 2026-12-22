# Keamanan Admin Portal Uang

## Enrollment 2FA instalasi baru

1. Buka `/admin/login` pada instalasi yang belum punya admin dan belum
   menyetel `ADMIN_PASSWORD` di Environment Variable.
2. Buat email dan password admin pertama.
3. Server belum memberikan token dashboard. Halaman menampilkan QR code
   enrollment Authenticator (Google/Microsoft Authenticator, Authy, atau
   aplikasi TOTP lain) plus kunci manual bila QR tidak bisa dipindai.
4. Masukkan kode 6 digit dari aplikasi Authenticator.
5. Setelah terverifikasi, server menampilkan 8 kode pemulihan sekali pakai.
   Kode hanya tampil sekali itu; server hanya menyimpan hash-nya. Simpan di
   password manager, lalu masuk dashboard.
6. Bila enrollment ditinggalkan di tengah jalan, login berikutnya dengan
   password yang benar akan melanjutkan enrollment dan tetap belum memberi
   token dashboard sampai 2FA aktif.

Admin yang sudah ada sebelum fitur ini tidak dikunci. Bila 2FA belum aktif,
dashboard menampilkan banner enrollment yang mengarah ke menu
**Keamanan & Whitelist IP** (`/admin/security`).

Secret 2FA disimpan terenkripsi (AES-256-GCM) di database. Setelah
enrollment selesai, QR code dan secret tidak ditampilkan lagi di dashboard.
`ADMIN_TOTP_SECRET` di Environment Variable yang valid (base32: A-Z dan 2-7)
tetap dihormati; nilai tidak valid diabaikan agar login tidak error dan
admin bisa enrollment dari dashboard.

Login menerima kode TOTP 6 digit atau satu kode pemulihan. Kode pemulihan
yang sudah dipakai tidak bisa dipakai lagi.

## Whitelist IP

Menu **Keamanan & Whitelist IP** (`/admin/security`) menyediakan:

- IP Anda saat ini dan status diizinkan/tidak.
- Tambah dan hapus entri IPv4, IPv6, atau CIDR
  (contoh `203.0.113.10`, `203.0.113.0/24`, `2001:db8::1`, `2001:db8::/32`).
- Aktif/nonaktif keseluruhan fitur dan aktif/nonaktif per entri.
- Entri dari `ADMIN_IP_WHITELIST` di Environment Variable tampil sebagai
  entri ENV dan hanya bisa diubah lewat Environment Variable.

Daftar kosong atau fitur nonaktif berarti semua IP boleh mencoba login
(entri ENV yang spesifik tetap berlaku). Bila pengaturan baru akan
mengecualikan IP admin saat ini, server menolak simpan dan dashboard
meminta konfirmasi kuat dengan mengetik `KUNCI`, agar admin tidak mengunci
diri sendiri tanpa sadar. IP lokal (`127.0.0.1`, `::1`) selalu diizinkan
untuk pemulihan lokal.

Data whitelist lama dari Pengaturan Sistem diwarisi otomatis. Maksimal 20
entri dashboard.
