# Database Supabase & Autobackup 30 Menit

Perintah Sam 2026-12-22: semua database tersimpan di Supabase,
autobackup setiap 30 menit.

## Di mana data persisten tinggal

Satu tabel Supabase `app_state(id, data jsonb, updated_at)`, diakses
server lewat `DATABASE_URL` (Environment Variables Altare). Semua data
server persisten ada di sana, antara lain:

- Data sync per user (id = email) dan profil (`user_profile_<email>`):
  dompet, transaksi, anggaran, tagihan, tabungan, investasi, kekayaan,
  tema/bahasa per user, tautan Telegram.
- `subscriptions`, `duitku_transactions`, `coupons`,
  `compensation_logs`: langganan, pembayaran, kupon, kompensasi.
- `affiliate_system`, `contact_tickets`, `user_reviews`: afiliasi,
  tiket kontak, ulasan.
- `blog_posts`, `faqs`, `cms_studio`, `cms_media_blob_*` (gambar CMS
  biner, maks 2 MB/berkas dan 24 MB total), `cms_guides`, `cms_settings`,
  `content_*`, `home_banners`, `site_settings`, `global_settings`,
  `marketing_settings`, `email_templates`: konten dan pengaturan.
- `admin_auth_credentials`, `admin_2fa`, `admin_ip_whitelist`,
  `otp_*`: keamanan admin dan kode OTP (hash).
- `system_error_logs`, `error_monitor_config`, `error_report_history`,
  `email_broadcast_logs`: log dan monitoring.
- `db_backup_settings`, `db_backup_index`, `db_backup_<id>`: jadwal,
  riwayat, dan isi backup.

## Autobackup setiap 30 menit

- Bawaan aktif setiap 30 menit (batas :00/:30), tanpa perlu dinyalakan
  admin. Pengaturan lama harian/mingguan dimigrasi sekali ke 30 menit;
  sesudah itu pilihan admin di menu **Backup Database**
  (`/admin/db-backup`) dihormati, termasuk mematikan.
- Penjadwal cek tiap 60 detik; giliran dilewati bila backup/restore
  sebelumnya masih berjalan, jadi tidak pernah bertumpuk/antre.
- Backup pertama jalan segera sesudah server naik bila belum pernah ada.
- Cakupan: seluruh baris `app_state` kecuali `admin_auth_credentials`,
  `admin_2fa`, `otp_*`, backup itu sendiri, kunci lease CMS, dan blob
  gambar CMS `cms_media_blob_*` (agar biner tidak disalin tiap 30 menit
  sampai kuota gratis habis; restore upsert tidak menghapus blob yang
  masih ada). Field secret di baris pengaturan dibuang dari salinan.
- Retensi bawaan 12 backup (6 jam riwayat), maks 14, ukuran maks 25 MB
  per backup agar tetap Rp0 di Supabase free. Backup lama dihapus
  otomatis.
- Restore tidak pernah otomatis: admin wajib ketik `PULIHKAN`, dan
  sistem membuat backup pengaman kondisi saat ini sebelum restore.

## Bila DATABASE_URL kosong (fail-closed)

- `/api/health` jujur: `database: "not_configured"`,
  `persistent: false`. Bila terpasang: `database: "supabase"`.
- Tulis API penting ditolak **503** (sync user, daftar/OTP, checkout,
  callback Duitku, webhook Telegram, tiket kontak, afiliasi, tulis
  admin) agar tidak ada data yang diam-diam hanya tinggal di memori
  proses lalu hilang saat restart. Pengirim callback/webhook akan
  mengulang. Yang tetap boleh: baca (GET), login admin untuk melihat
  status, dan tanya AI (tidak menyimpan data).
- Menu admin Backup Database menampilkan peringatan yang sama.

## Batas data lokal (client-side)

- Aplikasi user menyimpan salinan kerja di localStorage browser
  (termasuk sesi login user dan pilihan tema/bahasa) agar cepat dan
  bisa dibuka sebelum sync. Salinan itu bukan database utama: setiap
  perubahan disync ke server dan tersimpan di Supabase per user.
  Menghapus localStorage tidak menghapus data di Supabase, tetapi
  perubahan yang belum sempat tersync bisa hilang.
- Data sesaat yang memang tidak persisten: kode tautan Telegram,
  draft foto struk menunggu konfirmasi (10 menit), jadwal hapus pesan
  bot, dan penghitung rate limit. Server restart membatalkannya dan
  user cukup mengulang; tidak ada data keuangan yang tinggal di sana.

## Skema relasional bertahap (owner_email + tabel mirror)

`app_state` tetap sumber utama baca/tulis. Server menambah secara
aditif dan idempoten (`server/relationalSchema.ts`, jalan 20 detik
sesudah naik lalu tiap 30 menit, non-blocking):

- `app_state.owner_email`: kolom generated dari id
  (`<email>`, `user_profile_<email>`, `user_auth_<email>` menjadi
  email huruf kecil; kunci sistem lain NULL), dengan indeks
  `app_state_owner_email_idx` dan `app_state_owner_updated_idx`.
  Jumlah pengguna terdaftar memakai kolom ini lebih dulu, lalu
  kembali ke hitung lama bila kolom belum ada.
- Tabel mirror: `portal_users`, `portal_user_workspaces`,
  `portal_payments`, `portal_contact_tickets`, `portal_reviews`,
  plus `portal_schema_migrations` dan penanda
  `portal_mirror_sync_state`. Isinya di-backfill dari `app_state`
  (profil, sync, `duitku_transactions`, `contact_tickets`,
  `user_reviews`), disegarkan berkala, dan baris yang terhapus dari
  sumber ikut terhapus dari mirror (prune). Koleksi array hanya
  di-prune bila baris sumbernya ada dan berbentuk array sah; sumber
  hilang/rusak melewati prune, bukan mengosongkan mirror. Profil
  terhapus dengan sync tersisa mengosongkan field profil mirror.
  Penanda segar hanya maju bila backfill + prune tuntas semua.
- RLS aktif tanpa policy pada tabel mirror, jadi akses
  anon/authenticated lewat PostgREST Supabase tertutup; koneksi
  server `DATABASE_URL` tetap bisa. Kredensial (`user_auth_*`,
  admin, OTP) tidak dimirror, dan field sensitif tingkat atas
  (hash kata sandi, token, nomor ponsel, QR/VA pembayaran) dibuang
  dari salinan.
- Kegagalan skema/backfill hanya dicatat di log; `app_state` dan
  request aplikasi tidak terpengaruh. Matikan dengan
  `RELATIONAL_SCHEMA=off`.

Satu fitur baca sudah memakai mirror: jumlah pengguna terdaftar
(`server/userCount.ts`) membaca `portal_users` hanya bila penanda
sinkron segar (<= 45 menit) dan jumlah mirror sama persis dengan
hitung sumber `app_state` terindeks; selain itu kembali ke hitung
`app_state`. Fitur lain belum membaca mirror, dan mirror bisa
tertinggal sampai 30 menit dari `app_state` di antara jadwal
sinkron. Perpindahan baca berikutnya tetap satu fitur sekali jalan
dengan pengaman paritas yang sama.
