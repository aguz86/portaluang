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
- Media: unggahan gambar biner PNG/JPEG/WebP/GIF (maks 2 MB per berkas,
  maks 100 berkas/24 MB total) disimpan per berkas di baris Supabase
  `cms_media_blob_<id>`, atau URL media eksternal/internal. Media terbit
  diterbitkan ke `cms_media_text` dan dibaca publik lewat
  `GET /api/cms/media`; berkasnya disajikan di
  `GET /api/cms/media/<id>/file` hanya bila snapshot terbit merujuknya,
  jadi gambar draf tidak bisa dibuka publik. Pratinjau draf admin lewat
  rute admin terautentikasi.

Setiap entri mendukung:

- Simpan draf tanpa mengubah konten publik.
- Terbitkan snapshot draf ke situs.
- Tarik dari publik kembali menjadi draf.
- Editor blok sederhana (paragraf, judul, subjudul, kutipan, daftar,
  gambar, garis pemisah, kode; naik/turun/duplikat/hapus) plus mode
  Markdown mentah. Urutan blok bisa diubah dengan menyeret pegangan
  drag-and-drop per blok (indikator garis sebelum/sesudah blok tujuan;
  tombol naik/turun tetap ada untuk layar sentuh). Blok diserialkan ke
  Markdown yang sama di field `content`, jadi pratinjau SafeMarkdown dan
  publish tidak berubah format.
- Unggah gambar langsung dari blok gambar: klik area unggah di blok,
  jatuhkan berkas gambar ke blok/editor, atau tombol "Unggah Gambar ke
  Blok" (banyak berkas sekaligus, tiap gambar jadi blok gambar baru).
  Jalur unggahnya sama dengan kolom media: resize aman di browser,
  validasi server, tersimpan di Supabase, dan hanya tampil publik sesudah
  konten diterbitkan. Pratinjau blok gambar draf lewat rute admin.
- Pratinjau Markdown aman di editor.
- Riwayat versi maksimal 20 dan pemulihan versi lama sebagai draf.
- Pencarian, slug unik per koleksi, urutan, kategori, SEO, warna dan
  penempatan banner, unggahan/URL media, dan teks alternatif.
- Konkurensi antar-admin: semua tulis CMS diserialisasi kunci lease
  `cms_studio_lock` (kedaluwarsa otomatis 45 detik), simpan memakai
  compare-and-swap revisi `cms_studio`, dan formulir mengirim
  `expectedVersion`. Bila admin lain mengubah entri yang sama, server
  membalas 409 berisi versi terbaru dan UI menampilkan banner konflik
  tanpa menimpa perubahan lokal.

Data CMS tersimpan di Supabase `app_state` kunci `cms_studio`. Saat pertama
dibuka, CMS mengimpor artikel, FAQ, banner, dan halaman yang sudah ada agar
admin tidak mulai dari kosong. Item lama yang dibuat lewat menu terpisah dan
tidak dikelola CMS dipertahankan saat publish.

## Keamanan

- Semua rute `/api/admin/cms/studio/*` berada di belakang autentikasi admin
  global yang sama dengan dashboard admin.
- Unggahan gambar di-resize aman di browser sebelum dikirim: PNG/JPEG/WebP
  asal maks 15 MB dan 12000x12000/60 megapiksel dikecilkan ke maks 1920px
  dan target 1,8 MB (WebP, fallback JPEG) lewat canvas, sehingga metadata
  asal ikut hilang. GIF tidak di-resize agar animasi tetap jalan dan tetap
  maks 2 MB. Resize klien bukan pengganti pemeriksaan server: unggahan
  tetap divalidasi magic byte dan struktur berkas (bukan hanya
  ekstensi/MIME), dimensi maks 6000x6000/25 megapiksel, SVG dan format
  lain ditolak, metadata EXIF/XMP/teks PNG dibuang, dedupe SHA-256, dan
  berkas disajikan dengan `nosniff` + CSP sandbox. Blob yatim yang tidak
  lagi dirujuk draf/terbit/riwayat dihapus otomatis.
- Blob media dikecualikan dari autobackup 30 menit agar biner tidak
  disalin berulang sampai kuota Supabase gratis habis; restore bersifat
  upsert sehingga blob yang masih ada tidak terhapus. Artinya blob media
  tidak ikut terpulihkan bila barisnya sendiri hilang dari database.
- Konten melewati pemeriksaan konten berbahaya yang sudah dipakai server.
- Tautan hanya boleh internal `/...` atau `https://` tanpa kredensial.
- CMS tidak membaca saldo atau data keuangan pengguna.

## Batas jujur

- Ini bukan Payload CMS asli dan tidak kompatibel dengan plugin atau skema
  Payload.
- Media biner hanya gambar raster kecil di `app_state` (base64, +33% ukuran),
  bukan penyimpanan objek/CDN: resize dan crop aman ada di browser, tetapi
  belum ada video, PDF, atau berkas besar. GIF tidak di-crop/di-resize agar
  animasi tetap jalan dan metadata komentarnya tidak dibersihkan.
- Editor blok menyerialkan ke Markdown yang sama, termasuk blok kolom
  (2-3 kolom, menumpuk di HP) dan blok galeri (maks 24 gambar dengan
  keterangan). Tiap kolom berisi blok bersarang (paragraf, subjudul,
  daftar, kutipan, gambar, galeri, garis; maks 24 blok anak per kolom,
  naik/turun/duplikat/hapus per anak), jadi gambar dan galeri bisa hidup
  di dalam kolom lewat unggah/crop/resize aman yang sama. Kolom di dalam
  kolom tidak ditawarkan dan kedalaman bersarang dibatasi saat
  parse/serialisasi. Kolom/galeri disimpan sebagai penanda `cms-columns`/
  `cms-gallery` dan dirender SafeMarkdown dengan layout aman; class lain
  dari konten tidak diteruskan, teks blok tidak bisa menyuntikkan div
  layout sendiri, dan URL gambar blok/galeri hanya internal `/...` atau
  `https://` tanpa kredensial. Drag-and-drop urutan blok memakai HTML5
  drag (desktop), di layar sentuh pakai tombol naik/turun.
- Crop gambar aman di browser sebelum unggah (rasio Bebas/1:1/4:3/16:9/
  3:4/21:9, zoom, seret untuk menggeser) untuk blok gambar, galeri satu
  gambar, dan sampul, plus crop ulang gambar yang sudah terunggah. Hasil
  crop digambar ulang ke canvas sehingga metadata EXIF hilang; server
  tetap memvalidasi magic byte/dimensi dan membuang metadata. Unggah
  banyak gambar sekaligus melewati crop dan langsung resize aman.
- Seluruh entri CMS disimpan dalam satu baris JSON `app_state` dengan kunci
  lease + CAS revisi + konflik versi per entri, jadi edit bersamaan tidak
  lagi saling menimpa diam-diam; admin yang kalah versi harus memuat ulang
  dan menerapkan kembali perubahannya (belum ada gabung otomatis/CRDT atau
  kunci per entri). Bila tim editor membesar, pindahkan ke tabel relasional
  atau jalankan Payload asli sebagai aplikasi terpisah dengan reverse proxy.
- Integrasi Payload eksternal lama (`PAYLOAD_CMS_URL`, sinkronisasi, dan
  webhook) masih ada di server untuk kompatibilitas, tetapi menu admin tidak
  lagi bergantung padanya dan tidak menampilkan status Not Configured.
