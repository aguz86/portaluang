# Keamanan Portaluang — Cloudflare (dipasang Sam sendiri, Rp0)

App sudah punya firewall level aplikasi + rate limit per user/IP, tetapi
DDoS besar tidak bisa ditahan app saja. Di Cloudflare zona portaluang.id
(proxy oranye untuk apex), aktifkan gratis:

1. Security > Bots: Bot Fight Mode ON.
2. Security > WAF > Rate limiting rules (1 rule gratis):
   - Jika URI Path contains `/api/` dan bukan `/api/payment/duitku/callback`
     dan bukan `/api/telegram/webhook`: lebih dari 300 request / 1 menit
     per IP -> Block 10 menit.
3. Security > WAF > Custom rules:
   - Blokir URI Path mengandung `.env`, `.git`, `wp-admin`, `phpmyadmin`.
   - Blokir method selain GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS.
4. Security > Settings: Security Level Medium, Browser Integrity Check ON,
   Always Use HTTPS ON, Minimum TLS 1.2.
5. Caching: jangan cache `/api/*`; aset `/assets/*` boleh cache lama.

Catatan: callback Duitku dan webhook Telegram jangan kena rate limit /
challenge, keduanya sudah diverifikasi signature/secret di app.
