# Skala & Performa Portal Uang

## Sudah diterapkan
- Pagination admin opt-in `?page=1&limit=50` (maks 200) di
  `/api/admin/users` (+ pencarian `?q=`), `/api/admin/reviews`, dan
  `/api/admin/duitku/transactions`. Tanpa parameter, respons lama utuh
  agar konsumen lama tidak rusak. Halaman Admin Users memakai 50/halaman.
- Daftar user admin tidak lagi mengunduh blob sync keuangan semua user;
  hanya id + baris profil, dan field sensitif profil tidak dikirim.
- Jumlah pengguna homepage dihitung di SQL (COUNT DISTINCT), bukan
  mengunduh semua id.
- Sync kondisional: `GET /api/sync/:userId?since=<updatedAt>` membalas
  `{unchanged:true}` tanpa payload bila versi sama. POST sync melewati
  tulis bila isi identik dan membalas `updatedAt` dari database.
- Klien sync: debounce 700ms, hanya payload terbaru, tanpa POST
  bersamaan yang saling menimpa, flush saat tab disembunyikan.
- View dashboard berat, modal AI/Cadangan, dan kamus EN lazy-load
  (chunk splitting; markdown mengikuti import dinamis SafeMarkdown).
- Cron pengingat kedaluwarsa menyaring di SQL dan dibatasi 500/batch.

## Batas jujur / langkah berikutnya
- Semua data masih satu tabel JSONB `app_state`. Untuk ribuan user aktif
  bersamaan perlu tabel relasional per domain (user, transaksi, invoice)
  dengan indeks, bukan JSONB per user.
- `id LIKE '%@%'` tidak memakai indeks B-tree biasa; bila user sudah
  ribuan, tambah kolom terindeks (mis. `owner_email`) atau indeks trigram.
- Satu instance Altare: deploy = restart = downtime singkat. Nol-downtime
  butuh minimal 2 instance + load balancer (di luar kode aplikasi).
- `DATABASE_URL` sebaiknya transaction pooler Supabase port 6543 dan
  region app dekat region database untuk memangkas latensi.
- Delta sync per-field belum ada; yang ada sync kondisional + debounce.
  Delta penuh butuh versioning per koleksi di server.
