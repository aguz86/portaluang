# CMS Self-Hosted Terintegrasi Portal Uang

## Keputusan

Payload CMS asli tidak dipasang sebagai proses kedua di Altare. Payload
adalah aplikasi Next.js tersendiri: runtime, build, login admin, skema
database, dan penyimpanan media sendiri. Portal Uang saat ini satu aplikasi
Express + Vite dengan satu perintah start dan satu port di Altare. Menempel
Payload asli di path `/admin/cms` akan membutuhkan proses kedua plus reverse
proxy, aplikasi Altare kedua, atau migrasi framework. Itu menambah RAM,
risiko deploy, dan perawatan, tanpa kebutuhan produk yang sepadan.

Sebagai gantinya, menu **CMS Terintegrasi** di `/admin/cms` adalah CMS
self-hosted yang menyatu dengan dashboard admin dan domain Portal Uang yang
sama. Tidak perlu domain tambahan, subdomain CMS, atau biaya layanan baru.

## Fungsi

Koleksi yang tersedia:

- Artikel: diterbitkan ke `blog_posts`, tampil di blog.
- FAQ: diterbitkan ke `faqs`, tampil di halaman tanya jawab.
- Halaman: diterbitkan ke `content_<slug>`, misalnya `about`, `features`,
  `blog`, `faq`, `privacy`, dan `terms`.
- Banner: diterbitkan ke `home_banners`, tampil di banner geser beranda dan
  dashboard.
- Media teks: diterbitkan ke `cms_media_text` dan dibaca publik lewat
  `GET /api/cms/media`.

Setiap entri mendukung:

- Simpan draf tanpa mengubah konten publik.
- Terbitkan snapshot draf ke situs.
- Tarik dari publik kembali menjadi draf.
- Pratinjau Markdown aman di editor.
- Riwayat versi maksimal 20 dan pemulihan versi lama sebagai draf.
- Pencarian, slug unik per koleksi, urutan, kategori, SEO, warna dan
  penempatan banner, URL media, dan teks alternatif.

Data CMS tersimpan di Supabase `app_state` kunci `cms_studio`. Saat pertama
dibuka, CMS mengimpor artikel, FAQ, banner, dan halaman yang sudah ada agar
admin tidak mulai dari kosong. Item lama yang dibuat lewat menu terpisah dan
tidak dikelola CMS dipertahankan saat publish.

## Keamanan

- Semua rute `/api/admin/cms/studio/*` berada di belakang autentikasi admin
  global yang sama dengan dashboard admin.
- Konten melewati pemeriksaan konten berbahaya yang sudah dipakai server.
- Tautan hanya boleh internal `/...` atau `https://` tanpa kredensial.
- CMS tidak membaca saldo atau data keuangan pengguna.

## Batas jujur

- Ini bukan Payload CMS asli dan tidak kompatibel dengan plugin atau skema
  Payload.
- Media masih berupa URL, teks alternatif, dan keterangan. Belum ada unggah
  berkas biner, pemotongan gambar, atau penyimpanan objek.
- Editor memakai Markdown dan pratinjau, belum editor blok visual.
- Seluruh entri CMS disimpan dalam satu baris JSON `app_state`. Cocok untuk
  skala konten Portal Uang saat ini, tetapi edit bersamaan oleh banyak admin
  bisa saling menimpa. Bila tim editor membesar, pindahkan ke tabel relasional
  atau jalankan Payload asli sebagai aplikasi terpisah dengan reverse proxy.
- Integrasi Payload eksternal lama (`PAYLOAD_CMS_URL`, sinkronisasi, dan
  webhook) masih ada di server untuk kompatibilitas, tetapi menu admin tidak
  lagi bergantung padanya dan tidak menampilkan status Not Configured.
