# Webtools monitoring Portaluang (Rp0) — riset 2026-12-22

Sam: "atau gunakan webtools tertentu" untuk crawl semua halaman + log error admin.
Prinsip: Rp0, tanpa kartu, tanpa secret di repo/chat, hemat RAM, hero dikunci,
biru bawaan #2563EB/#1D4ED8 tetap. Akun webtool dibuat Sam sendiri.

## Kesimpulan: 3 lapis, jangan dobel

1. **Crawl semua halaman = crawler internal** (paket
   `portaluang-page-crawler-v1-queue`, 58 halaman tiap 30 menit, hasil error
   masuk menu Log admin). Ini satu-satunya yang benar-benar "crawl semua
   halaman" termasuk member/admin, dan datanya tetap di Supabase sendiri.
   Webtool eksternal tidak bisa masuk halaman login tanpa kredensial — jangan
   pernah beri kredensial member/admin ke webtool.
2. **Server mati total = UptimeRobot Free** (eksternal). Crawler internal ikut
   mati kalau Altare/server down, jadi perlu mata dari luar.
3. **Error JavaScript di browser user = clientErrorLog** (paket menu Log v1,
   POST /api/client-error). Sentry ditunda, lihat bawah.

## Perbandingan webtool gratis (dicek 2026-12-22)

| Tool | Gratis | Cocok untuk | Catatan |
|---|---|---|---|
| UptimeRobot Free | 50 monitor, cek 5 menit, HTTP/keyword/ping/port, alert email+app, retensi 3 bulan, tanpa kartu, personal+komersial | **Dipilih**: ping eksternal semua halaman publik + health | Lokasi cek Amerika Utara; tanpa browser check |
| cron-job.org | Job tak terbatas (fair use), min 1 menit, timeout 30 detik, tanpa kartu | Cadangan trigger ping `/api/health` | Endpoint harus balas cepat; jangan pakai untuk crawl berat |
| Checkly Hobby | 10 monitor, 1.000 browser run/bln, 10.000 API run/bln, min 2 menit, hard-cap tanpa overage | Opsional: browser check landing/pricing 1x/jam = ~720 run/bln | Label personal/learning; butuh akun + CLI/API key (Sam pegang) |
| Better Stack Free | 10 monitor + 10 heartbeat, cek 3 menit | Tidak dipilih | Label personal projects saja; Portaluang komersial |
| Sentry Developer | 5.000 error/bln, 1 user, retensi 30 hari | Ditunda | Dobel menu Log; DSN + data error keluar ke pihak ketiga; kuota habis = error dibuang |
| Cloudflare Workers Cron | 5 cron trigger/akun, 100rb req/hari, CPU 10ms | Tidak perlu | Portaluang di Altare, bukan Workers; crawler internal sudah ada |

Sumber: uptimerobot.com/free-uptime-monitoring, checklyhq.com/pricing,
developers.cloudflare.com/workers/platform/limits, FAQ cron-job.org
(angka free tier bisa berubah; cek ulang saat daftar).

## Setup UptimeRobot (Sam, ±10 menit, sekali)

1. Daftar di uptimerobot.com pakai email Sam, pilih Free, **jangan** isi kartu.
2. Buat monitor dari daftar `docs/uptimerobot-monitors.json` (22 monitor,
   di bawah batas 50): tipe HTTP(s), interval 5 menit, alert email Sam.
   Monitor keyword hanya untuk `/` dan `/api/health` (kata kunci stabil).
3. Jangan buat monitor halaman login member/admin dengan kredensial.
   `/admin/login` cukup HTTP 200 tanpa login.
4. Alert masuk email Sam; detail halaman error tetap dibaca di menu Log admin
   (crawler internal + client error). Webhook UptimeRobot ke server **tidak**
   dipasang: tanpa secret, endpoint penerima bisa dipalsukan orang lain
   untuk mengotori log. Bila nanti mau webhook, Sam buat secret sendiri di
   env Altare dan verifikasi tanda tangan dulu.

## Setup cron-job.org (opsional, cadangan)

1. Daftar gratis, buat 1 job: GET `https://portaluang.id/api/health`
   tiap 5 menit, alert email bila gagal.
2. Jangan arahkan ke endpoint crawl/admin dan jangan taruh token di URL.

## Yang tidak dilakukan

- Tidak ada pembayaran/top-up/kartu (Rp0 keras; stop bila diminta bayar).
- Tidak ada secret/API key/DSN di repo, chat, atau paket ini.
- Tidak ada kredensial member/admin di webtool mana pun.
- Sentry/Checkly hanya bila Sam memutuskan sendiri sesudah menu Log terbukti.
