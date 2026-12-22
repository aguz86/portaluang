# Avatar Bot Telegram @portaluang_bot

Aset: `public/assets/telegram-bot-avatar.png` (512x512 PNG), dibuat otomatis
saat build oleh `scripts/generate-bot-avatar.mjs`. Setelah deploy, file juga
bisa diunduh dari `https://portaluang.id/assets/telegram-bot-avatar.png`.

Desain mengikuti logo final Portal Uang: kotak gradasi biru, lengkung portal
putih, dan koin emas. Avatar lama (dompet hijau teal) sudah diganti di
generator; file PNG hasil build terbaru yang dipakai.

Avatar bot hanya bisa dipasang oleh pemilik bot lewat BotFather.
Rumi/bot tidak bisa memasangnya sendiri dan tidak boleh meminta token bot.

## Langkah Sam di Telegram

1. Unduh `telegram-bot-avatar.png` dari URL di atas (pastikan deploy terbaru).
2. Buka chat **@BotFather** di Telegram.
3. Kirim `/mybots`, pilih **@portaluang_bot**.
4. Tap **Edit Bot** lalu **Edit Botpic**.
5. Kirim file PNG avatar sebagai foto.
6. BotFather membalas foto berhasil diperbarui. Cek profil @portaluang_bot.

## Sekalian cek profil bot

Di Edit Bot yang sama, samakan teks profil dengan menu bot saat ini:

- **Edit Name:** `Portal Uang`
- **Edit Description:** `Catat transaksi dari foto struk, cek ringkasan, pengingat, dan tanya AI. Ketik /menu untuk mulai, /bantuan untuk panduan, /status untuk status akun.`
- **Edit About:** `Uang tenang, keputusan jelas. Bot resmi Portal Uang — foto struk, ringkasan, pengingat, AI.`

Setelah avatar terpasang, uji dari chat bot: `/menu`, `/bantuan`, `/status`,
`/language` (tombol English/Indonesia). Jangan kirim token bot ke chat mana pun.
