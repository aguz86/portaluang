# Pricing, Kupon, dan Afiliasi Realtime (Supabase)

Sumber data tunggal di Supabase `app_state`: `subscriptions` (paket, harga,
durasi, fitur, status aktif, kuota, terjual, reservasi), `coupons` (kode,
diskon/bonus hari, masa berlaku, stok, batas per email, paket berlaku,
terpakai, reservasi, riwayat), dan `affiliate_system` (afiliasi, referral,
komisi, pencairan, audit).

- `GET /api/pricing`, `GET /api/subscriptions`: paket + sisa kuota + ringkasan
  kupon aktif/sisa, no-store. `POST /api/pricing/quote`: validasi server.
- Pricing/checkout/admin polling 10 detik saat tab terlihat dan saat fokus.
- Admin CRUD per item; simpan admin tidak menimpa terjual/terpakai/reservasi DB.
- Checkout reservasi atomik kuota + stok kupon (transaksi Postgres FOR UPDATE).
  Lunas menjadi terjual/terpakai; gagal/kedaluwarsa melepas reservasi.
  Kupon Rp0 memakai alur yang sama.
- Afiliasi: komisi, atribusi, gabung/kunci ID, pencairan, keputusan admin
  dalam transaksi terkunci. Dashboard/admin polling 10 detik dan menampilkan
  jumlah referral/komisi/pencairan serta saldo masa tahan/tersedia/pending
  cair/sudah cair. Harga simulasi dari paket Supabase.
- Komisi 30% level 1, masa tahan 14 hari, minimal pencairan Rp20.000,
  ID pencairan terkunci sama user ID JargonPayment.
- Reservasi checkout yatim kedaluwarsa sesudah 25 jam, kuota kembali.
- Kupon hanya dibuat admin; tidak ada seed kode promo hardcoded. Sisa seed
  legacy yang belum disentuh admin dibersihkan/dinonaktifkan otomatis saat
  dibaca, riwayat pemakaian tetap terlihat di admin.
- Simpan kupon/paket menolak stok/kuota di bawah jumlah terpakai+tereservasi
  dan harga paket berbayar Rp0; jalur simpan array lama merge per item,
  tidak menimpa kupon/reservasi yang dibuat setelah layar admin dimuat.
