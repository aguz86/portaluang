# Enforcement Trial & Langganan Server

## Aturan

- **Trial 24 jam sekali per email.** Klaim atomik baris
  `trial_claim_<email>` di Supabase `app_state`
  (`server/subscriptionEnforcement.ts`). Ganti browser, hapus
  localStorage, atau edit data sync tidak mengulang trial.
- **Jam server yang menentukan.** Masa trial maks 24 jam dari
  `startDate` server; status aktif/kedaluwarsa dihitung server.
- **Paket berbayar hanya aktif dari sumber terverifikasi:**
  1. Callback Duitku: signature MD5 cocok, order dikenal, nominal
     persis sama dengan tagihan.
  2. Status Duitku server-to-server bertanda tangan (`statusCode 00`)
     untuk order yang dibuat server.
  3. Kupon Rp0 yang menutup 100% paket, **sekali per email per kode**
     (buku `coupon_claim_<email>_<kode>` + riwayat transaksi kupon lama).
  4. Kompensasi/perpanjangan admin terautentikasi 2FA
     (`/api/admin/subscriptions/extend`).
- Pendaftaran, checkout client, dan sync **tidak pernah** mengaktifkan
  paket berbayar. Langganan kiriman client di `POST /api/sync/:userId`
  selalu diganti versi otoritatif server; `GET /api/sync/:userId` dan
  `GET /api/user/subscription-status` mengembalikan versi server plus
  `trialUsed`.

## Endpoint

- `POST /api/user/trial/claim` — klaim trial; idempoten selama trial
  server masih aktif (mengembalikan trial yang sama, bukan 24 jam
  baru), `409 trial_already_used` sesudah kedaluwarsa/pernah
  berlangganan, `409 subscription_active` bila langganan masih aktif.
  Akun dengan kredensial server wajib token sesi yang cocok.
- `POST /api/auth/register` dengan `planId: "free_trial"` mengklaim
  trial sekalian dan mengembalikan `subscription`/`trialError`.
  `planId` berbayar tidak memberikan langganan apa pun.

## Batas legacy (jujur)

- User lama yang sudah punya langganan di profil/sync dianggap trial
  sudah terpakai; langganannya dihormati apa adanya, tidak
  diperpanjang dan tidak dipotong. Trial legacy di baris sync dibatasi
  24 jam dari `startDate`-nya.
- Paket berbayar yang hanya ada di baris sync (bisa ditulis client pada
  masa legacy) tidak dipercaya; sumber sahnya profil server yang
  ditulis callback/kupon/admin.
- Akun legacy yang belum diklaim auth server masih bisa mengklaim trial
  untuk emailnya sendiri lewat endpoint trial (sama seperti akses sync
  legacy). Begitu akun diklaim OTP/reset, endpoint wajib token.
  Enforcement per orang (bukan per email) menunggu verifikasi email
  aktif: email baru tetap bisa trial baru.
- Kupon yang pernah dipakai sebelum buku klaim ada terdeteksi dari
  riwayat transaksi `COUPON` SUCCESS; kupon di luar riwayat itu tidak
  terdeteksi.
