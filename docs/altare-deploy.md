# Deploy Portal Uang di Altare (anti-error)

## Akar masalah "This app isn't responding"

1. **Restart instance tunggal saat deploy.** Altare menjalankan satu instance
   Portal Uang. Setiap push ke `main` dengan auto-deploy me-restart instance
   itu; selama build dan start ulang, pengunjung melihat halaman error
   platform. Ini bukan bug kode dan tidak bisa dihilangkan dari sisi app.
   Solusinya operasional: kumpulkan perubahan, deploy sekali, atau matikan
   auto-deploy selama pengembangan dan deploy manual saat siap.
2. **Startup berat.** Server production sebelumnya mengimpor Vite, Yahoo
   Finance, dan Cheerio saat boot. Sekarang modul berat dimuat malas.
3. **Query database tanpa timeout** bisa menggantung request. Pool sekarang
   maks 8 koneksi, timeout koneksi 5 detik, timeout query 15 detik.
4. **Cron tiap menit memindai semua user** untuk pengingat Telegram.
   Sekarang berhenti bila token bot kosong dan query hanya user aktif.
5. **Tidak ada graceful shutdown.** SIGTERM deploy sekarang menutup server
   dan pool database dengan rapi (maks 10 detik).

## Setting Altare yang benar

| Setting | Nilai |
|---|---|
| Runtime | Node.js 22 |
| Root directory | kosong (root repo) |
| Branch | `main` |
| Install | `npm install --include=dev` |
| Build | `npm run build` |
| Start | `node dist/server.cjs` |
| Health check | `/api/health` |
| Region | Prague, Czechia (saat ini) |
| Resource | 4 GiB memory, CPU 125%, disk 15 GiB |
| Auto-deploy | Deploy automatically (matikan sementara bila push beruntun) |

Environment wajib (nilai diisi Sam sendiri, jangan lewat chat/Git):
`NODE_ENV=production`, `APP_URL=https://portaluang.id`, dan secret lain yang
sudah terpasang. `PORT` disuntik Altare; app mendengarkan `0.0.0.0:$PORT`.

Catatan install: lockfile sudah dibersihkan dari sisa
`@fontsource-variable/plus-jakarta-sans` yang tidak ada lagi di
`package.json` (penyebab `npm ci` gagal). Install Altare boleh diganti ke
`npm ci --include=dev` agar build lebih cepat dan persis sama setiap
deploy; `npm install --include=dev` tetap aman sebagai cadangan.

## NODE_ENV hilang (akar down 2026-12-22)

Env Altare terbukti tidak punya baris `NODE_ENV`. Akibatnya bundle
production menjalankan Vite dev middleware: startup berat, transform
tiap request, dan endpoint simulasi terbuka. Sekarang server mendeteksi
bundle `dist/server.cjs` + `dist/index.html` sebagai production dan
memaksa `NODE_ENV=production` sendiri. Tetap pasang `NODE_ENV=production`
di Altare sebagai lapis kedua.

## Deploy beruntun

Push beruntun 09.19-09.24 WIB membuat Altare berulang `Stopping` dan
proses terakhir tidak pernah `Starting` lagi sampai Kill + Deploy latest
manual. Aturan operasional: kumpulkan commit, push sekali; atau matikan
auto-deploy selama pengembangan beruntun dan deploy manual sekali saat
siap. Bila app tidak merespons padahal deployment Current: Kill, lalu
Deploy latest dari console.

## Latensi region

App di Prague, database Supabase di Tokyo (ap-northeast-2): tiap query
menempuh jarak jauh. Gunakan transaction pooler Supabase (port 6543) di
`DATABASE_URL`. Bila Altare menyediakan region Asia, memindahkan app lebih
dekat database adalah peningkatan terbesar berikutnya; itu keputusan Sam
karena region/resource bisa berpengaruh biaya (anggaran Rp0).

## Yang sudah diperbaiki di kode

- Health `/api/health` paling awal, tanpa DB/rate limit, `no-store`.
- `PORT` dihormati selalu, listen `0.0.0.0`.
- Modul berat lazy-load; server bundle diminify.
- Pool DB terbatas + timeout + keepAlive.
- Kompresi gzip API/HTML; aset `/assets/` cache immutable 1 tahun.
- Polling banner/pengaturan situs/ulasan 60 detik, tab tersembunyi dilewati.
- Chunk vendor terpisah (react, charts, icons, markdown, motion, pdf).
- Graceful shutdown SIGTERM/SIGINT.

Env dummy: integrasi yang belum dipakai dikosongkan total di Altare. Nilai `-`, `placeholder`, `MY_...`, atau `YOUR_...` dibersihkan server saat startup dan dianggap belum terkonfigurasi, tetapi panel tetap harus rapi kosong. `.env.example` repo hanya contoh tanpa secret asli dan memuat `NODE_ENV=production`.
