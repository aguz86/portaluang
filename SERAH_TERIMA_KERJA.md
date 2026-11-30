# SERAH TERIMA KERJA & DOKUMENTASI ARSITEKTUR PROYEK
**Nama Aplikasi:** Portal Uang — Personal Wealth & Zero-Based Budgeting OS  
**Tanggal Serah Terima:** 29 November 2026  
**Stack Utama:** React 19 + TypeScript + Vite + Tailwind CSS v3 + Express (`server.ts`) + PostgreSQL (`app_state` JSONB / Drizzle ORM)

---

## 1. RINGKASAN KOLABORASI TERBARU

Berikut rangkuman seluruh pekerjaan utama yang telah diselesaikan dalam kolaborasi terbaru:

1. **Integrasi & Hardening Payment Gateway Duitku (`server/duitku.ts`, `server.ts`, `src/pages/Checkout.tsx`)**
   - Penyelarasan penuh metode pembayaran agar **hanya channel yang aktif & sehat di dashboard Duitku** yang tampil ke user (`/api/payment/duitku/methods`).
   - Perbaikan respons channel **Retail** (Alfamart/Indomaret/POS) agar `paymentCode` / kode bayar tampil jelas dan rapi di halaman invoice maupun PDF.
   - **Pending Order Lock:** User **tidak dapat membuat order invoice baru** apabila masih memiliki invoice berstatus `PENDING` yang belum kedaluwarsa (`/api/payment/duitku/active-pending`). User baru bisa membuat order ulang setelah order sebelumnya dibayar atau melewati batas `expiresAt`.
   - **Email & PDF Invoice Mandiri (`server/email.ts`, `server/emailService.ts`):** Notifikasi checkout, status pembayaran, kompensasi, dan lampiran PDF resmi A5 **dikirim langsung oleh sistem email Portal Uang** (SMTP / Resend), bukan mengandalkan email bawaan Duitku.

2. **Penyeragaman UI/UX Seluruh Halaman User & Performa Ringan (`src/App.tsx`, `src/components/LandingLayout.tsx`, `src/DashboardApp.tsx`)**
   - Seluruh 15 rute publik/auth dan 13 rute member portal kini memakai bahasa desain yang konsisten, bersih, serta **route-level code splitting (`React.lazy` + `Suspense`)** agar *bundle* awal ringan di mobile.
   - Redesign dashboard member agar selaras dengan inspirasi mobile fintech modern: *Hero Balance Card* gradien biru-cobalt, aksi cepat melingkar, statistik *Bar/Area* + *Donut Chart*, dan *Zero-Based Budget status strip*.

3. **Bot Telegram Multi-Fitur & Input Transaksi Khusus Foto Struk (`server/telegramBot.ts`)**
   - User dapat mengakses seluruh fitur akun dari Telegram (`/menu`, `/ringkasan`, `/transaksi`, `/akun`, `/anggaran`, `/tagihan`, `/tabungan`, `/investasi`, `/gajian`, `/kekayaan`, `/laporan`, `/ai`, `/pengingat`, `/profil`) **kecuali** fitur sensitif yang tetap eksklusif web (perpanjang paket, ganti password, ganti email).
   - **Receipt-Only Transaction Input:** Pencatatan transaksi lewat bot dirancang berbasis **foto struk/bukti transfer** yang dianalisis AI Vision secara otomatis lalu langsung memperbarui transaksi & saldo akun di Cloud SQL.

4. **Pemisahan & Perbaikan Error AI Insights (`server.ts`, `src/components/AiAdvisorModal.tsx`, `src/utils/safeFetch.ts`)**
   - Mengatasi `SyntaxError: Unexpected token '<'` dengan middleware JSON 404 `/api/*` dan `safeParseJson`.
   - Mengatasi `OpenRouter API Error: 401 Unauthorized` dengan memisahkan `OPENROUTER_API_KEY` dari `GEMINI_API_KEY`, menambahkan fallback otomatis ke `@google/genai` (`gemini-4-hydrogen`) di server-side, serta smart deterministic financial fallback.

5. **Sistem Multi-Tema Anti-Silau, Mobile Bottom Sheet & Efek Tombol 3D Emboss (`src/utils/theme.ts`, `src/index.css`, `src/components/Navbar.tsx`, `src/components/SettingsView.tsx`, `src/components/DashboardView.tsx`)**
   - Mengurangi dominasi putih polos dengan **4 Mode Warna**:
     - `fintech_light` (**Slate Mist**): Kanvas `#DCE6F4` + kartu `#EEF3FA` (lembut, bebas silau).
     - `wealth_elite` (**Warm Sand**): Kanvas `#E7DFD3` + kartu `#F5EFE4` (krem hangat + aksen teal `#0F766E`).
     - `fintech_dark` (**Midnight Navy**): Kanvas `#080E1A` + kartu `#111B30` (dark fintech cobalt).
     - `aurora_finance` (**Emerald Slate**): Kanvas `#071415` + kartu `#0E2224` (dark zamrud).
   - **Mobile Slide-Up App Launcher Bottom Sheet ("Menu"):** Memudahkan akses 1 jempol ke seluruh 13 modul + pemilih tema warna langsung dari bar bawah HP.
   - **KPI Bento Grid 2-Kolom di Mobile** pada `DashboardView.tsx` untuk memotong panjang *scroll* di layar kecil.
   - **Efek Tombol 3D / Tactile Emboss** (`inset 1px` highlight atas + physical bottom edge + animasi tekan `translateY(1.5px)`) pada tombol CTA, tombol permukaan, dan lingkaran aksi cepat.

---

## 2. PROFIL KEBIASAAN & STANDAR KERJA PEMILIK PROYEK ("HABIT SAYA")

Catatan penting untuk developer/AI berikutnya agar langsung selaras tanpa revisi berulang:

| Aspek | Kebiasaan & Preferensi Pemilik |
| :--- | :--- |
| **Bahasa & Copywriting** | Seluruh UI pengguna, notifikasi toast, email invoice, label grafik, dan respons bot Telegram menggunakan **Bahasa Indonesia** yang jelas, ringkas, dan natural. |
| **Kenyamanan Visual (Anti-Putih Polos)** | **Tidak menyukai layar yang terlalu dominan putih polos/silau.** Selalu gunakan kanvas bernuansa (*tinted slate/sand*) atau sediakan pilihan mode gelap & warna alternatif yang persisten. |
| **Gaya Tombol & Kedalaman UI** | Menyukai UI yang terasa **modern, berdimensi, dan taktil (efek emboss / 3D ringan pada tombol)** serta kartu dengan pemisahan lapisan yang jelas, bukan tampilan datar membosankan. |
| **Mobile-First & Ringan** | Mayoritas pengujian dan penggunaan berada di **layar mobile**. Navigasi harus muat di jangkauan jempol (*bottom bar + bottom sheet*), grid KPI ringkas (2 kolom di HP), tanpa *overflow* horizontal, dan *lazy loading* agar cepat dibuka. |
| **Keamanan Bisnis & Billing** | Email & invoice resmi **harus dari sistem sendiri** (bukan email Duitku). Cegah *spam order* dengan **Pending Invoice Lock** (1 order pending aktif per user sampai lunas/expired). |
| **Integrasi Bot & Batasan Akses** | Bot Telegram harus sinkron penuh dengan data web (*Cloud SQL*), input transaksi bot difokuskan pada **foto struk**, dan aksi sensitif (perpanjang paket, ubah email, ubah password) **tetap dikunci hanya di Web**. |
| **Real Data, Zero Dummy Leaks** | Pembayaran Duitku, channel aktif, dan harga pasar harus mengikuti API/konfigurasi live, tidak boleh menipu status dengan data palsu. |

---

## 3. VISUALISASI ARSITEKTUR & FLOW LOOP SISTEM

### 3.1 Arsitektur Tingkat Tinggi (High-Level Topology)

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 19 + Vite + Tailwind + Lazy Routes)"]
        Pub["Halaman Publik & Auth\n(LandingLayout + user-theme-scope)"]
        App["Member Portal\n(DashboardApp + Navbar + 13 Views)"]
        Adm["Admin Portal\n(/admin/* - 21 Modul)"]
        Theme["Theme Engine\n(src/utils/theme.ts + localStorage)"]
    end

    subgraph Server["Backend Express (server.ts - Port 3000)"]
        API["REST API (/api/*)"]
        DuitkuMod["Duitku Module\n(server/duitku.ts)"]
        TeleMod["Telegram Bot Handler\n(server/telegramBot.ts)"]
        EmailMod["Email & PDFKit\n(server/email.ts + emailService.ts)"]
        AIMod["AI Insights Engine\n(OpenRouter / Gemini 4 Hydrogen)"]
        Cron["Node-Cron Scheduler\n(Reminder H-3/H-1 & Digest Error)"]
    end

    subgraph Data["Persistence & External Services"]
        PG[("PostgreSQL\nTabel: app_state (id, data JSONB, updated_at)")]
        DuitkuAPI["Duitku Gateway\n(Sandbox / Production)"]
        TelegramAPI["Telegram Bot API\n(Webhook & Photo Download)"]
        MailSrv["SMTP / Resend API"]
        GeminiAPI["Google Gemini / OpenRouter API"]
    end

    Pub <--> API
    App <--> API
    Adm <--> API
    Theme <--> Pub
    Theme <--> App

    API --> PG
    API --> DuitkuMod <--> DuitkuAPI
    API --> TeleMod <--> TelegramAPI
    API --> EmailMod --> MailSrv
    API --> AIMod --> GeminiAPI
    Cron --> PG
    Cron --> EmailMod
```

---

### 3.2 Flow Loop 1 — Siklus Pendaftaran, Checkout Duitku & Pending Order Lock

```mermaid
sequenceDiagram
    actor U as User (Web)
    participant FE as Checkout.tsx / Register.tsx
    participant BE as server.ts & server/duitku.ts
    participant DB as PostgreSQL (app_state)
    participant DG as Duitku Payment Gateway
    participant EM as EmailService + PDFKit

    U->>FE: Daftar akun baru (/register)
    FE->>BE: Track user + Aktivasi Free Trial 24 Jam
    BE->>DB: Simpan user_profile_{userId}

    U->>FE: Pilih Paket & Buka /checkout
    FE->>BE: GET /api/payment/duitku/active-pending
    BE->>DB: Cek transaksi PENDING milik user
    alt Ada Invoice PENDING & belum expired
        BE-->>FE: Return invoice pending aktif (LOCK order baru)
        FE-->>U: Tampilkan instruksi bayar / countdown invoice aktif
    else Tidak ada / sudah EXPIRED
        FE->>BE: GET /api/payment/duitku/methods (channel aktif live)
        U->>FE: Pilih channel (QRIS / VA / E-Wallet / Retail) & Bayar
        FE->>BE: POST /api/payment/duitku/create-invoice
        BE->>DG: Request Inquiry Duitku
        DG-->>BE: VA / QR String / Payment Code Retail / Payment URL
        BE->>DB: Simpan transaksi PENDING + expiresAt
        BE->>EM: Kirim Email Invoice Pending (dari SMTP/Resend sendiri)
        BE-->>FE: Tampilkan detail invoice modern + QR/Kode Bayar
    end

    loop Polling Status / Webhook Callback
        DG->>BE: POST /webhook/duitku (atau FE polling check-status)
        BE->>BE: Verifikasi MD5 Signature Callback
        alt Status = SUCCESS (00)
            BE->>DB: Update TX -> SUCCESS + Tambah masa aktif subscription
            BE->>EM: Generate PDFKit A5 + Kirim Email Lunas
            FE-->>U: Redirect / Status Aktif Pro
        else Lewat expiresAt
            BE->>DB: Update TX -> EXPIRED (Buka kunci order baru)
        end
    end
```

---

### 3.3 Flow Loop 2 — Bidirectional Cloud Sync Loop (Member Portal <-> PostgreSQL)

```mermaid
flowchart LR
    A["Aksi User di Member Portal\n(Catat TX / Edit Budget / Ganti Tema)"] --> B["Update React State\n(DashboardApp.tsx)"]
    B --> C["Simpan Instan ke\nlocalStorage (auraledger_state_v1)"]
    B --> D["Catat lastLocalMutationAt\n& POST /api/sync/:userId"]
    D --> E[("PostgreSQL app_state\nid = userId")]

    F["Trigger Sinkronisasi Diam-Diam:\n1. Mount pertama\n2. Tab focus / visibilitychange\n3. Interval tiap 20 detik"] --> G["GET /api/sync/:userId"]
    G --> E
    E --> H{"serverUpdatedAt > lastServerUpdatedAt\n&& jeda mutasi lokal > 2.5 detik?"}
    H -- Ya (mis. transaksi baru dari Bot Telegram!) --> I["applyServerStateSnapshot()\n(skipNextCloudPush = true)"]
    I --> B
    H -- Tidak --> J["Pertahankan state lokal saat ini"]
```

---

### 3.4 Flow Loop 3 — Telegram Receipt-Only OCR Bot & Web Parity Loop

```mermaid
flowchart TD
    U["User di Aplikasi Telegram"] -->|Kirim Foto Struk / Bukti Transfer| WH["POST /api/telegram/webhook"]
    U -->|Kirim Command /menu, /anggaran, /tagihan, /tabungan, dll| WH

    WH --> Auth{"Cek chatId terhubung\nke userId di DB?"}
    Auth -- Belum --> Link["Panduan /start <kode_link>\n(Generated via Settings Web)"]
    Auth -- Sudah --> Gate{"Cek Masa Aktif\nLangganan & Gate"}

    Gate -- Expired > 7 hari --> Block["Info Akun Terkunci\n(Arahkan Perpanjang di Web)"]
    Gate -- Aktif / Grace --> Route{"Jenis Input Telegram"}

    Route -- Foto Struk --> DL["Download File Foto via Telegram API"]
    DL --> OCR["Gemini Vision OCR\n(Ekstrak merchant, tanggal, nominal, kategori, jenis)"]
    OCR --> Mutate["Auto-potong/tambah saldo akun utama\n+ Masukkan ke transactions[] di app_state"]
    Mutate --> Reply1["Balas Ringkasan Struk & Saldo Terbaru\n+ Inline Keyboard"]

    Route -- Menu / Command --> Action["Eksekusi Fitur Parity Web:\nAnggaran, Tagihan Bayar, Top-up Tabungan,\nInvestasi, Payday, Net Worth, Laporan, Tanya AI"]
    Action --> Sens{"Perpanjang / Ganti Email / Password?"}
    Sens -- Ya --> WebOnly["Tolak Eksekusi via Bot ->\nArahkan ke Halaman Web Resmi"]
    Sens -- Tidak --> SaveDB["Simpan Perubahan ke PostgreSQL\n-> Otomatis Sync ke Web < 20 detik"]
```

---

### 3.5 Flow Loop 4 — Multi-Theme & Visual Tactile Loop (`user-theme-scope`)

```
[Pemilihan Tema di: Header Palet / Sidebar / Mobile Bottom Sheet / Settings / Footer Landing]
         │
         ▼
  persistThemeMode() ──► localStorage ('auraledger_theme_mode') + CustomEvent ('auraledger-theme-change')
         │                                                           │
         ▼                                                           ▼
  DashboardApp state ('themeMode') ──► Cloud Sync DB          LandingLayout & RouteFallback
         │                                                           │
         └───────────────► Set <div class="user-theme-scope" ────────┘
                           data-user-theme="fintech_light | wealth_elite | fintech_dark | aurora_finance"
                           data-theme-dark="true | false">
                           + CSS Variables (--ut-canvas, --ut-surface, --ut-ink, --ut-accent)
                           + Tactile 3D Emboss Shadows on Buttons & Cards
```

---

## 4. RINCIAN SISTEM TIAP HALAMAN & MODUL SCRIPT

### 4.1 Entry Point & Core App Shell
| File | Tanggung Jawab Utama |
| :--- | :--- |
| `src/main.tsx` | Entry React (`createRoot`), membungkus `App` dalam `ErrorBoundary` dan memicu `syncSubscriptionPlans()`. |
| `src/App.tsx` | Router utama (`BrowserRouter`), `MetaPixel`, `MaintenanceGate`, lazy loading seluruh rute publik, auth, member (`/app/*`), dan admin (`/admin/*`), serta `RouteFallback` bertema aktif. |
| `src/index.css` | Konfigurasi Tailwind v3, tipografi (`Plus Jakarta Sans`, `Outfit`, `JetBrains Mono`), token CSS 4 tema warna (`.user-theme-scope`), adaptasi Recharts, efek tombol **3D / Tactile Emboss**, dan `@media print`. |
| `src/utils/theme.ts` | Registry `CURATED_THEMES` (`Slate Mist`, `Warm Sand`, `Midnight Navy`, `Emerald Slate`), normalisasi nilai tema lama, sinkronisasi `localStorage` + CustomEvent antar komponen, dan hook `useUserTheme()`. |
| `src/types.ts` | Definisi seluruh tipe TypeScript (`Transaction`, `Account`, `BudgetCategory`, `Bill`, `SinkingFund`, `PaydayConfig`, `NetWorthSnapshot`, `Investment`, `NotificationSettings`, `ThemeMode`, `formatRupiah`). |

---

### 4.2 Halaman Publik, Autentikasi & Checkout (`src/pages/*` dibungkus `LandingLayout.tsx`)

| Rute | File | Fungsi & Alur Sistem |
| :--- | :--- | :--- |
| *Shell* | `src/components/LandingLayout.tsx` | Kerangka publik: Top Bar 3 zona (*Brand - 5 Nav Link - CTA/User Dropdown*), Mobile Drawer + Pemilih Tema, Footer + Socials + Pemilih Tema, dan tombol WhatsApp melayang. |
| `/` | `src/pages/Home.tsx` | Landing utama: Hero copy dinamis (dari global settings), simulator gaji 50/30/20 interaktif, *Bento Grid* fitur inti, tabel perbandingan vs Excel/app lain, dan CTA konversi. |
| `/features` | `src/pages/Features.tsx` | Showcase fitur lengkap (ZBB, Telegram Struk, Tagihan, Investasi, Net Worth, AI Advisor). |
| `/pricing` | `src/pages/Pricing.tsx` | Daftar paket langganan dinamis dari server/admin (`/api/subscriptions`) beserta benefit & link ke checkout. |
| `/landing/pro` | `src/pages/ProLanding.tsx` | Halaman penawaran khusus upgrade Pro dengan opsi order bump/add-on. |
| `/blog` | `src/pages/Blog.tsx` | Daftar & pembaca artikel edukasi finansial (sinkron dengan CMS lokal atau Payload CMS). |
| `/about` | `src/pages/About.tsx` | Halaman profil & visi aplikasi (konten dinamis `/api/content/about`). |
| `/faq` | `src/pages/FAQ.tsx` | Accordion tanya-jawab dinamis dari `/api/faqs`. |
| `/contact` | `src/pages/Contact.tsx` | Halaman kontak & formulir pesan dukungan pengguna. |
| `/legal/privacy` & `/legal/terms` | `src/pages/Privacy.tsx`, `Terms.tsx` | Dokumen Kebijakan Privasi & Syarat Ketentuan dinamis dari CMS. |
| `/login` | `src/pages/Login.tsx` | Login member dengan email/password + track login ke server & redirect ke `/app/dashboard`. |
| `/register` | `src/pages/Register.tsx` | Registrasi akun + aktivasi **Free Trial 24 Jam** otomatis + pengiriman email selamat datang (`/api/notify/signup`). |
| `/forgot-password` | `src/pages/ForgotPassword.tsx` | Alur reset password 3 tahap via OTP Email (`/api/auth/send-otp`, `verify-otp`, `reset-password`). |
| `/verify-email/:token` | `src/pages/VerifyEmail.tsx` | Halaman verifikasi tautan email pengguna. |
| `/checkout` | `src/pages/Checkout.tsx` | Halaman pembayaran Duitku lengkap: cek *Pending Lock*, filter channel aktif live, kupon diskon/gratis (`/api/payment/duitku/activate-free-coupon`), tampilan invoice modern (QRIS/VA/Retail/E-Wallet), countdown expiry, dan polling status otomatis. |

---

### 4.3 Member Portal Shell & 13 Modul Keuangan (`src/DashboardApp.tsx` + `src/components/*`)

| Rute / Modul | File | Fungsi & Mekanisme Sistem |
| :--- | :--- | :--- |
| `/app/*` (Shell) | `src/DashboardApp.tsx` | State orchestrator seluruh data finansial, *Grace Period* (7 hari setelah expired) & *Block Screen* + akses backup darurat (>30 hari), Cloud Sync loop 20 detik, serta perutean ke 13 views & modal. |
| *Navigasi* | `src/components/Navbar.tsx` | Desktop fixed left sidebar (12 menu + 4-dot theme picker + plan card + Quick Add), Sticky Top Bar (Zero-Based indicator, Tanya AI, Theme Switcher Dropdown, Notifikasi dinamis tagihan/overbudget), dan Mobile Bottom Bar + **Slide-Up App Launcher Bottom Sheet**. |
| `/app/dashboard` | `src/components/DashboardView.tsx` | **Hero Balance Card** (Net Worth, hide/show saldo, total aset, cashflow bulan ini, 4 tombol aksi melingkar), Grid **Menu & Layanan**, **2-Col Mobile / 4-Col Desktop KPI Cards**, grafik *Bar/Kurva* 6 bulan + *Donut* kategori, *Transaksi Terakhir*, dan tracker *Tagihan & Target*. |
| `/app/transactions` | `src/components/TransactionsView.tsx` | Pencarian teks dengan highlight, filter jenis (*tab*), kategori & rekening, sorting tanggal, status *cleared/pending*, serta **Ekspor CSV (Google Sheets)** dan **Cetak PDF** berbasis rentang tanggal. |
| `/app/budget` | `src/components/ZeroBasedBudgetView.tsx` | Sistem **Zero-Based Budgeting**: menghitung `unassignedCash` (`Pemasukan Rencana - Total Alokasi`), pengelolaan amplop per grup (*Tagihan Tetap, Variabel, Sinking Fund, Hutang, Tabungan*), inline edit nominal, dan tambah/hapus kategori. |
| `/app/accounts` | `src/components/AccountsAndDebtView.tsx` | Pengelolaan rekening aset (*checking, savings, investment, cash*) dan kewajiban/hutang (*credit card, KPR, pinjaman*) lengkap dengan kalkulasi bunga/APR dan simulasi pelunasan (*Snowball/Avalanche*). |
| `/app/bills` | `src/components/BillsView.tsx` | Kalender tagihan rutin bulanan/mingguan/tahunan, toggle *Bayar/Lunas* (otomatis mencatat transaksi & memotong saldo rekening), serta fitur *Refund/Batalkan Pembayaran*. |
| `/app/goals` | `src/components/SinkingFundsView.tsx` | Pos tabungan target (*Sinking Fund*) dengan progres bar, target tanggal, tombol **Setor** & **Tarik Dana** yang terhubung langsung ke saldo rekening. |
| `/app/investments` | `src/components/InvestmentsView.tsx` | Portofolio saham BEI (`.JK`), logam mulia, reksadana, dan obligasi dengan fetch harga pasar live (`/api/market-price` & `/api/search-ticker`), hitung P/L (*unrealized gain/loss*), dan pencatatan transaksi beli/jual. |
| `/app/payday` | `src/components/IncomePaydayView.tsx` | Konfigurasi jadwal gajian & aturan *auto-split* (% atau nominal tetap ke berbagai kategori) beserta tombol **Eksekusi Gajian** 1-klik. |
| `/app/net-worth` | `src/components/NetWorthView.tsx` | Pelacak kekayaan bersih historis (`netWorthSnapshots`), pencatatan snapshot bulanan, dan grafik pertumbuhan aset vs liabilitas. |
| `/app/reports` | `src/components/FinancialReportsView.tsx` | Laporan komprehensif: perbandingan Anggaran vs Realisasi, rasio tabungan, tren bulanan, portofolio investasi, dan ekspor laporan. |
| `/app/guide` | `src/components/GuideView.tsx` | Pusat panduan strategi finansial (dari `guideContent.ts` & CMS) + tombol **Muat Data Sample** untuk belajar. |
| `/app/settings` | `src/components/SettingsView.tsx` | **Mode Warna & Kenyamanan Visual** (4 kartu preview), **Auto-Link Bot Telegram** (QR & 1-klik + putus koneksi + test kirim), **Browser Push Notification**, **Note & Auto Checklist Harian** ke Telegram, **PWA Install Card**, dan pengaturan pengingat H- tagihan. |
| `/app/profile` | `src/components/ProfileView.tsx` | Info profil & masa aktif paket, riwayat transaksi pembayaran + tombol **Unduh Invoice PDF**, ubah password, kelola **PIN Keamanan**, dan modal **Perpanjang Paket**. |

#### Modal Pendukung Member Portal:
- `QuickAddModal.tsx`: Input cepat transaksi (*expense, income, transfer, sinking_fund*).
- `AiAdvisorModal.tsx`: Konsultasi AI Advisor (`/api/ai-insights` -> Gemini/OpenRouter + Markdown renderer `SafeMarkdown.tsx`).
- `BackupModal.tsx` & `DataManagementModal.tsx`: Ekspor/Impor JSON data lengkap & sinkronisasi Google Drive (`src/utils/googleDrive.ts`).
- `TelegramLinkModal.tsx`: Auto-pairing 1-klik & QR Code dengan Bot Telegram.
- `ExportDateRangeModal.tsx`, `ConfirmModal.tsx`, `PinModal.tsx`, `InstallAppBanner.tsx`, `InstallAppModal.tsx`.

---

### 4.4 Admin Portal (`src/pages/admin/*`)
Terisolasi dari tema user (`.user-theme-scope` otomatis membersihkan `.dark` saat keluar ke `/admin/*`), dilindungi `AdminLogin` + 2FA (`otpauth` + QRCode):
- **Dashboard & Monitoring:** `AdminDashboard.tsx`, `AdminConnectionMonitor.tsx` (status DB, Duitku, SMTP, Telegram, AI, Payload), `AdminErrorMonitor.tsx` (log error realtime + digest email developer).
- **Manajemen Bisnis:** `AdminUsers.tsx`, `AdminSubscriptions.tsx`, `AdminTransactions.tsx`, `AdminPayments.tsx`, `AdminCoupons.tsx`, `AdminMarketing.tsx` (Meta Pixel & tracking).
- **Konten & Komunikasi:** `AdminContent.tsx`, `AdminPosts.tsx`, `AdminFAQs.tsx`, `AdminPayloadCMS.tsx`, `AdminEmailCenter.tsx`, `AdminTelegram.tsx` (status bot, webhook setter, broadcast).
- **Konfigurasi Sistem:** `AdminSettings.tsx`, `AdminAiSettings.tsx`, `AdminMaintenance.tsx` (mode maintenance & kompensasi bonus hari otomatis ke user), `AdminInstall.tsx`.

---

### 4.5 Backend Services & Cron Schedulers (`server.ts` + `server/*`)
- **`server.ts`:** Express server tunggal port `3000` (dev dengan `vite.middlewares`, prod dengan `dist/`), rate limiter, seluruh endpoint `/api/*`, proxy Yahoo Finance & harga emas, AI Insights engine, cron pengingat langganan H-3/H-1 tiap jam, dan fallback JSON 404 untuk `/api/*`.
- **`server/duitku.ts`:** Konfigurasi `DUITKU_ENV` (`sandbox`/`production`), generator/verifier signature MD5/SHA256, `fetchLiveActiveDuitkuMethods`, resolver channel/expiry.
- **`server/telegramBot.ts`:** Webhook handler lengkap (`TELEGRAM_BOT_COMMANDS`), Gemini Vision Receipt OCR, eksekusi mutasi database langsung dari Telegram, serta pemblokiran perintah finansial sensitif.
- **`server/email.ts` & `server/emailService.ts`:** Engine email SMTP/Resend + template kustom + generator PDF Invoice A5 (`pdfkit`).
- **`server/errorMonitor.ts`:** Pencatat error global & integrasi, health checker, dan digest ke email developer.
- **`server/payloadCms.ts`:** Integrasi hybrid/sync ke Payload CMS eksternal dengan validasi SSRF & webhook secret.
- **`server/cryptoUtils.ts`:** Enkripsi/dekripsi konfigurasi sensitif di database.

---

## 5. PANDUAN VERIFIKASI & ENVIRONMENT UNTUK PENERUS PROYEK

1. **Perintah Utama (`package.json`):**
   - `npm run dev` — Menjalankan server Express + Vite dev middleware di port `3000`.
   - `npm run lint` — Menjalankan pengecekan tipe TypeScript (`tsc --noEmit`).
   - `npm run build` — Mem-build frontend (`dist/`) dan membundel `server.ts` (`dist/server.cjs`).
   - `npm start` — Menjalankan server produksi (`node dist/server.cjs`).

2. **Variabel Lingkungan Kunci (`.env` — jangan pernah commit nilai rahasia ke repo):**
   - Database: `DATABASE_URL`
   - Pembayaran Duitku: `DUITKU_ENV` (`sandbox` / `production`), `DUITKU_SANDBOX_MERCHANT_CODE`, `DUITKU_SANDBOX_API_KEY`, `DUITKU_PRODUCTION_MERCHANT_CODE`, `DUITKU_PRODUCTION_API_KEY`
   - AI Engine: `GEMINI_API_KEY` (prioritas server-side & Vision OCR), `OPENROUTER_API_KEY` (opsional jika menggunakan OpenRouter)
   - Email & Bot: Konfigurasi SMTP/Resend & Token Telegram Bot (dikelola aman di server env / `app_state` terenkripsi).

3. **Catatan Penting Sebelum Memodifikasi UI / Tema:**
   - Seluruh halaman user wajib berada di dalam wrapper `.user-theme-scope` (otomatis via `LandingLayout.tsx` dan `DashboardApp.tsx`).
   - Hindari menimpa `.text-white` atau `.bg-white` di dalam kontainer hero gradien (`[class*="from-[#"]`) agar kontras tombol di atas banner biru tetap terjaga di mode gelap.
   - Pertahankan tinggi sticky header + mobile bottom bar tetap ringkas (`<= 15%` viewport mobile) dan target sentuh minimal `44x44px`.

---

## 6. PROGRESS TERAKHIR, STATUS VERIFIKASI & BACKLOG LANJUTAN

### 6.1 Posisi Progress Terakhir (Per Serah Terima Ini)

| Area / Fitur | Status Saat Ini | Catatan Kondisi Live |
| :--- | :--- | :--- |
| **Payment Gateway Duitku + Email Mandiri** | **Selesai & Aktif** | Channel dinamis live Duitku aktif, respon Retail rapi, *pending invoice lock* berjalan, dan email + PDF invoice resmi A5 terkirim oleh sistem sendiri. |
| **Bot Telegram Multi-Fitur & Struk OCR** | **Selesai & Aktif** | Seluruh menu non-sensitif bisa dijalankan dari bot; input transaksi cepat khusus via **foto struk/bukti transfer** (Gemini Vision OCR) + auto-sync ke Cloud SQL. |
| **AI Financial Advisor & Stability** | **Selesai & Terverifikasi** | Error `OpenRouter 401` & JSON `<!doctype html>` sudah teratasi; server memakai pemisahan key + fallback `@google/genai` (`gemini-4-hydrogen`) dan `POST /api/ai-insights` mengembalikan `200 OK`. |
| **UI/UX Seragam & Performa Mobile** | **Selesai & Terverifikasi** | Seluruh 15 halaman user + 13 modul member seragam, memakai *lazy loading*, KPI grid 2-kolom di HP, dan **Mobile App Launcher Bottom Sheet** untuk akses seluruh modul dengan 1 jempol. |
| **Sistem 4 Mode Warna (Anti-Silau Putih)** | **Selesai & Aktif** | Tersedia 4 palet (*Slate Mist*, *Warm Sand*, *Midnight Navy*, *Emerald Slate*) yang tersinkron di Header, Sidebar, Bottom Sheet Mobile, Pengaturan, serta Halaman Publik & Login/Checkout. |
| **Efek Tombol 3D / Tactile Emboss** | **Selesai & Aktif** | Baru saja diterapkan ke seluruh tombol CTA, tombol permukaan, ikon aksi cepat hero card, dan kartu berbatas agar antarmuka terasa berdimensi saat diklik/disentuh. |
| **Build, TypeScript Lint & Dev Server** | **Lolos 100%** | `vite build`, `esbuild server.ts`, dan `tsc --noEmit` sukses tanpa error; server dev port `3000` aktif dan merespons normal (`HTTP 200`). |

### 6.2 Ringkasan Status Ekosistem
```
[BACKEND & INTEGRASI]   ████████████████████ 100%  (Duitku, Email/PDF, Telegram OCR, AI, Cron, Sync DB)
[PORTAL MEMBER & ROUTE] ████████████████████ 100%  (13 Modul + 7 Modal + Lazy Loading + Pending Lock)
[TEMA & TACTILE 3D UI]  ████████████████████ 100%  (4 Mode Warna + Mobile Bottom Sheet + Emboss 3D)
[OPSIONAL LANJUTAN]     ░░░░░░░░░░░░░░░░░░░░   0%  (Kustomisasi lanjutan / Mobile Card List Transaksi)
```

### 6.3 Rekomendasi Pengembangan Berikutnya (Jika Dilanjutkan)
1. **Mobile Card List + Swipe Action di Halaman Transaksi:** Mengubah tampilan baris tabel di layar sempit (`< 640px`) menjadi daftar kartu ringkas dengan ikon kategori dan gestur geser cepat untuk hapus/ubah status.
2. **Horizontal Snap KPI / Quick-Chip di Above-the-Fold Mobile:** Memberi opsi *horizontal snap scroll* pada kartu ringkasan atau filter cepat agar area grafik muncul lebih awal tanpa scroll panjang.
3. **Konfigurasi Aksen Warna Kustom per User (Opsional):** Menambahkan pemilih warna aksen sekunder (misal *Cobalt, Emerald, Indigo, Amber*) di halaman Pengaturan di atas 4 mode dasar yang sudah ada.
4. **Pengujian Regresi Browser Lengkap pada Mode Gelap:** Mengecek tabel-tabel padat (`ZeroBasedBudgetView`, `AccountsAndDebtView`, `FinancialReportsView`) di *Midnight Navy* dan *Emerald Slate* secara visual di perangkat mobile asli setelah penyesuaian data riil.

