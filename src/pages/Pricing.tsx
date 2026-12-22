import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { Check, Clock, Shield, ArrowRight } from "lucide-react";
import { SUBSCRIPTION_PLANS, getSavedSelectedPlan, saveSelectedPlan, syncSubscriptionPlans, pricingSummary, pricingUpdatedAt, useSubscriptionPlansVersion } from "../utils/subscription";
import { checkIsAuthenticated, stripInvisibleChars } from "../utils/auth";
import { useLanguage } from "../i18n";

export default function Pricing() {
  // Live admin/Supabase prices: re-render when the plan sync resolves so
  // pricing can never sit on hardcoded fallback prices while checkout
  // already shows the live ones.
  useSubscriptionPlansVersion();
  const { lang } = useLanguage();
  const en = lang === "en";
  // CTA ikut sesi terbaru: login/logout tab lain mengubah checkout vs
  // register tanpa reload (target60 v13).
  const [isAuth, setIsAuth] = useState(() => checkIsAuthenticated());
  useEffect(() => {
    const syncAuth = () => setIsAuth(checkIsAuthenticated());
    window.addEventListener("storage", syncAuth);
    window.addEventListener("focus", syncAuth);
    // Kembali ke tab yang sudah terlihat tidak selalu memicu focus:
    // CTA checkout/register ikut sesi terbaru tanpa reload.
    document.addEventListener("visibilitychange", syncAuth);
    return () => {
      window.removeEventListener("storage", syncAuth);
      window.removeEventListener("focus", syncAuth);
      document.removeEventListener("visibilitychange", syncAuth);
    };
  }, []);
  const [, setTick] = useState(0);
  useEffect(() => {
    void syncSubscriptionPlans();
    const on = () => setTick((x) => x + 1);
    window.addEventListener('plans-updated', on);
    return () => window.removeEventListener('plans-updated', on);
  }, []);
  // Preload the next step so choosing a plan does not stall on this page
  // while the checkout/register chunk downloads. Hanya rute yang benar
  // akan dituju sesi ini (checkout bila login, register bila belum) dan
  // jangan bakar kuota HP pada hemat data / jaringan 2G.
  useEffect(() => {
    const slowNet = () => {
      const conn = (navigator as any).connection;
      return !!conn?.saveData || /(^|-)2g$/.test(String(conn?.effectiveType || ""));
    };
    if (slowNet()) return;
    const preload = () => {
      // Jaringan bisa turun ke 2G/hemat data/tab disembunyikan sesudah
      // penjadwalan idle: cek ulang agar preload tidak bakar kuota HP.
      if (document.hidden || slowNet()) return;
      // Chunk gagal dimuat (deploy baru di tengah sesi) tidak boleh
      // jadi unhandled rejection; klik CTA tetap memuat rute aslinya.
      if (isAuth) void import("./Checkout").catch(() => {});
      else void import("./Register").catch(() => {});
    };
    const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void) => number);
    if (ric) {
      try {
        // requestIdleCallback lepas ikatan window bisa melempar
        // Illegal invocation di webview: panggil dengan this=window,
        // gagal jatuh ke timer biasa.
        const id = ric.call(window, preload);
        return () => { try { (window as any).cancelIdleCallback?.call(window, id); } catch {} };
      } catch { /* jatuh ke timer di bawah */ }
    }
    const id = window.setTimeout(preload, 300);
    return () => window.clearTimeout(id);
  }, [isAuth]);
  const planHref = (planId: string) => isAuth ? `/checkout?plan=${encodeURIComponent(planId)}` : `/register?plan=${encodeURIComponent(planId)}`;
  // Baris fallback/parsial yang belum melewati normalisasi sync bisa
  // membawa boolean numerik/string (isActive: 0, available: "false",
  // popular: "false"): perbandingan === false dan truthiness mentah
  // membuat paket nonaktif tetap bisa dipilih dan kartu salah populer.
  const planBool = (value: unknown): boolean | undefined => {
    if (typeof value === "boolean") return value;
    if (value === 1) return true;
    if (value === 0) return false;
    if (typeof value === "string") {
      const v = stripInvisibleChars(value).trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
      if (/^0*1$/.test(v)) return true;
      if (/^0+$/.test(v)) return false;
      if (["true","1","01","yes","ya","on","aktif","active","enabled","published","live","terbit","tayang","tersedia","available","unggulan","featured","recommended"].includes(v)) return true;
      if (["false","0","00","no","tidak","off","nonaktif","non aktif","tidak aktif","inactive","disabled","suspended","ditangguhkan","draft","archived","arsip","pending","menunggu","hidden","tersembunyi","habis","penuh","sold out","tidak tersedia","unavailable"].includes(v)) return false;
    }
    return undefined;
  };
  const planNum = (value: unknown): number | null => {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string" || !value.trim()) return null;
    // Selaras parser sync: format Inggris "49,000", awalan "Rp."/"IDR",
    // dan akhiran "rupiah" di baris fallback sebelumnya tampil rusak/
    // tidak tersedia padahal sync menerima angka yang sama.
    let v = stripInvisibleChars(value).trim().replace(/^(?:rp|idr)\.?\s*/i, "").replace(/\s*(?:idr|rupiah)\.?$/i, "").replace(/,-$/, "").replace(/^([+-])\s+/, "$1").replace(/(\d)_(?=\d)/g, "$1");
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, "");
    else if (/^[+-]?\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(v)) v = v.replace(/[.\s]/g, "").replace(",", ".");
    else if (/^[+-]?\d+,\d+$/.test(v)) v = v.replace(",", ".");
    return /^[+-]?\d+(?:\.\d+)?$/.test(v) ? Number(v) : null;
  };
  // Ketersediaan realtime admin/Supabase: paket nonaktif/kuota habis tidak
  // boleh tetap bisa dipilih (checkout baru menolak belakangan).
  const planUnavailable = (plan: (typeof SUBSCRIPTION_PLANS)[number]) => {
    // Harga/durasi rusak dari baris fallback yang belum melewati
    // normalisasi sync tidak boleh tampil "Rp NaN" dan tetap bisa dipilih.
    const price = planNum(plan.price);
    // Harga raksasa data rusak tidak boleh tampil overflow/Infinity;
    // batas sama dengan cap sync subscription.
    if (price === null || price < 0 || price > 999999999999) return true;
    const days = planNum(plan.durationDays);
    if (days === null || days <= 0 || days > 3650) return true;
    if (planBool(plan.available) === false || planBool(plan.isActive) === false) return true;
    // Kuota total < 1 slot tidak bisa dibeli walau remainingQuota
    // parsial masih menyebut angka positif yang bertentangan.
    const quota = planNum(plan.quota);
    if (quota !== null && quota < 1) return true;
    // Kuota tersisa < 1 slot penuh (0, negatif, atau pecahan parsial)
    // tidak boleh tetap bisa dipilih lalu ditolak checkout.
    const remaining = planNum(plan.remainingQuota);
    if (remaining !== null) return remaining < 1;
    // Baris parsial tanpa remainingQuota/available: hitung dari kuota
    // dikurangi terjual + tereservasi agar paket habis tidak tetap
    // bisa dipilih. quota null/absen = tanpa batas.
    if (quota !== null) {
      const used = Math.max(0, planNum(plan.soldCount) ?? 0)
        + Math.max(0, planNum(plan.reservedCount) ?? 0);
      return quota - used < 1;
    }
    return false;
  };
  // Baris paket admin/Supabase bisa parsial: sync hanya memvalidasi
  // id/harga/durasi, jadi nama/tagline/fitur non-string tidak boleh crash
  // render (objek di JSX) atau tampil "undefined".
  // Cap teks selaras sync: baris fallback raksasa tidak boleh
  // menggeser kartu/membekukan render sebelum sync pertama selesai.
  const planText = (value: unknown, cap = 300) => (typeof value === "string" ? [...stripInvisibleChars(value).trim()].slice(0, cap).join("") : "");
  // Harga tampil = harga tagih bilangan bulat selaras sync: pecahan
  // fallback 49000.6 sebelumnya tampil berdesimal, dan harga positif
  // di bawah Rp0,5 tampil Rp0 seolah gratis padahal berbayar.
  const planPrice = (value: unknown): number | null => {
    const n = planNum(value);
    if (n === null) return null;
    return n > 0 ? Math.min(999999999999, Math.max(1, Math.round(n))) : Math.round(n);
  };
  // Id dobel di baris fallback membuat key React bentrok dan dua
  // kartu bisa sama-sama Paling Populer: baris pertama menang,
  // selaras dedupe sync.
  // Id fallback kotor (" Monthly ", "Free_Trial\u200b") adalah paket
  // yang sama dengan id kanonis sync: dedupe, trial, pilihan tersimpan,
  // href, dan saveSelectedPlan harus memakai id yang sama. Id custom
  // tetap peka huruf, hanya spasi/karakter tak terlihat dibersihkan.
  const canonicalPlanId = (value: unknown): string => {
    if (typeof value !== "string") return "";
    const clean = stripInvisibleChars(value).trim();
    const lower = clean.toLowerCase();
    return ["free_trial", "monthly", "semi_annual", "annual"].includes(lower) ? lower : clean;
  };
  // Urutan kartu ikut sortOrder admin juga di baris fallback sebelum
  // sync pertama (sync sudah mengurutkan; fallback mentah sebelumnya
  // tampil urutan array walau admin menetapkan sortOrder lain).
  // sortOrder string/fullwidth terbaca planNum, tanpa sortOrder di
  // belakang mempertahankan urutan asal (sort stabil).
  const plans = [...new Map(SUBSCRIPTION_PLANS
    .map((plan) => ({ plan, id: canonicalPlanId(plan?.id) }))
    .filter(({ plan, id }) => !!plan && !!id)
    .map(({ plan, id }) => [id, { ...plan, id }] as const)).values()]
    .sort((a, b) => {
      const sa = planNum(a.sortOrder); const sb = planNum(b.sortOrder);
      const va = sa === null ? Number.POSITIVE_INFINITY : Math.min(1000000, Math.max(-1000000, sa));
      const vb = sb === null ? Number.POSITIVE_INFINITY : Math.min(1000000, Math.max(-1000000, sb));
      return va === vb ? 0 : va - vb;
    });
  const trialPlan = plans.find((plan) => plan.id === "free_trial");
  const trialAvailable = !!trialPlan && !planUnavailable(trialPlan);
  // Copy "gratis" hanya bila trial benar Rp0: admin bisa mengubah harga
  // trial realtime, subtitle/info box tidak boleh tetap menjanjikan gratis.
  const trialFree = trialAvailable && planPrice(trialPlan?.price) === 0;
  // Hanya satu kartu Paling Populer: baris admin parsial bisa menandai
  // beberapa paket popular sekaligus.
  const popularPlanId = plans.find((plan) => planBool(plan.popular) === true && !planUnavailable(plan))?.id;
  // durationHours menang bila ada: baris admin durationDays=1 +
  // durationHours=48 tidak boleh diklaim "24 jam" di copy/CTA.
  const trialHours = planNum(trialPlan?.durationHours);
  const trialDays = planNum(trialPlan?.durationDays);
  const trialIs24h = trialHours !== null
    ? Math.abs(trialHours - 24) < 1e-9
    : trialDays !== null && Math.abs(trialDays - 1) < 1e-9;
  const priceLocale = en ? "en-US" : "id-ID";
  const savedPlan = plans.find((plan) => plan.id === getSavedSelectedPlan());
  // Tanpa fallback "monthly" paksa: bila semua paket nonaktif/kuota habis,
  // CTA info box harus ikut mati, bukan mengantar ke checkout paket yang
  // sudah ditandai Tidak Tersedia di kartunya.
  const fallbackPlan = (savedPlan && !planUnavailable(savedPlan) ? savedPlan : undefined)
    || plans.find((plan) => !planUnavailable(plan) && plan.id !== "free_trial")
    || plans.find((plan) => !planUnavailable(plan));
  const fallbackPlanId = fallbackPlan?.id;
  return (
    <LandingLayout>
      <div className="py-8 sm:py-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center mb-7 sm:mb-8">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
            {en ? "Subscription Plans" : "Pilihan Paket Berlangganan"}
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 mb-4 tracking-tight">
            {en ? "Transparent, Flexible, No Hidden Fees" : "Transparan, Fleksibel, Tanpa Biaya Tersembunyi"}
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            {trialFree
              ? (en ? `Every plan unlocks the same features — only the duration differs. New users can try everything with the free ${trialIs24h ? "24-hour " : ""}trial.` : `Semua paket membuka fitur yang sama. Bedanya hanya lama masa aktifnya. Pengguna baru dapat menguji coba seluruh fitur dengan Uji Coba Gratis${trialIs24h ? " 24 jam" : ""}.`)
              : (en ? "Every plan unlocks the same features — only the duration differs. Prices and availability update in real time." : "Semua paket membuka fitur yang sama. Bedanya hanya lama masa aktifnya. Harga dan ketersediaan diperbarui realtime.")}
          </p>
          <p className="text-xs text-slate-500 mt-3" aria-live="polite">
            {en ? "Prices and quota update live from the database" : "Harga dan kuota diperbarui langsung dari database"}
            {pricingUpdatedAt ? ` · ${en ? "updated" : "terakhir"} ${new Date(pricingUpdatedAt).toLocaleTimeString(priceLocale)}` : ""}
            {pricingSummary ? ` · ${pricingSummary.activeCouponCount} ${en ? "active coupons" : "kupon aktif"}${pricingSummary.couponRemainingCount === null ? "" : `, ${en ? "coupon stock left" : "sisa"} ${pricingSummary.couponRemainingCount}${en ? "" : " kupon"}`}` : ""}
          </p>
        </div>

        {plans.length === 0 && (
          <p role="status" className="text-center text-sm text-slate-600 bg-white border border-slate-200/80 rounded-3xl px-6 py-10 mb-3">
            {en ? "Plans are being updated. Please check back in a moment." : "Paket sedang diperbarui. Silakan cek lagi sebentar lagi."}
          </p>
        )}
        {/* Paket custom admin bisa lebih dari 4: kartu desktop diberi
            lebar minimum dan baris tetap bisa digeser menyamping,
            bukan semua kartu menyempit sampai teks bertumpuk. */}
        <div role="region" aria-label={en ? "Plan choices, swipe to see all" : "Pilihan paket, geser untuk melihat semua"} tabIndex={plans.length > 1 ? 0 : -1} className="flex gap-4 items-stretch overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-3xl snap-x snap-mandatory pb-3 -mx-4 px-4 sm:mx-0 sm:px-0">
          {plans.map((plan) => {
            const unavailable = planUnavailable(plan);
            const isPopular = plan.id === popularPlanId && !unavailable;
            const isTrial = plan.id === "free_trial";
            const priceNum = planPrice(plan.price);
            const originalNum = planPrice(plan.originalPrice);
            // Bentuk "sebesar/senilai/sampai dengan/lebih hemat/
            // lebih murah" ikut dihitung ulang (v42).
            // Persen Hemat fallback sebelum sync pertama bisa basi
            // (termasuk "Hemat hingga 32%", "32% hemat", dan beberapa
            // kemunculan sekaligus): hitung ulang dari harga coret
            // tampil, atau buang frasanya bila harga coret sudah tidak
            // ada. Selaras normalisasi sync subscription.
            const syncDiscountText = (value: string): string => {
              const pctPattern = /(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|harga\s+turun|save|\bsale\b|\bclearance\b|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?\d+(?:[.,]\d+)?\s*(?:%|(?:persen|percent)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))/gi;
              // Bentuk per-bulan lain ("sebulan"/"tiap bulan"/
              // "per-bulan"/"monthly") dan singkatan "99k" sebelumnya
              // lolos guard: ekuivalen bulanan diganti total, atau
              // nominal k basi tidak dihitung ulang.
              // Diskon nominal ("Hemat Rp99.000"/"Hemat 99 ribu")
              // sebelumnya tidak dihitung ulang atau sisa "rb"
              // menempel sesudah nominal baru. Nominal/persen per
              // bulan tidak disentuh: itu ekuivalen bulanan, bukan
              // total selisih harga coret.
              const rpPattern = /(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|harga\s+turun|save|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|max\.?|s\.?d\.?|up[-\s]+to))?\s*(?:[:\-–—=(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))|(?:[(\[]\s*)?(?:(?:rp|idr)\.?\s*[\d.,]*\d(?:,-)?(?:\s*(?:rb|ribu|jt|juta|k)\b)?|[\d.,]*\d\s*(?:rb|ribu|jt|juta|k|rupiah|idr)\b)\s*[)\]]?\s*(?:[:\-–—=(\[]\s*)?(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|discount|potongan(?:\s+harga)?|potong\s+harga|korting|turun(?:\s+harga)?|off)(?:\s+(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?![\d.,A-Za-z])\s*[)\]]?(?!\s*(?:(?:\/|per[-\s]+)(?:menit|mnt|jam|hari|minggu|bulan|bln|kuartal|triwulan|semester|tahun|thn|minute|hour|day|week|month|quarter|year|annum)\b|se(?:menit|jam|hari|minggu|bulan|tahun)(?:nya)?\b|(?:tiap|setiap)\s+(?:menit|jam|hari|minggu|bulan|kuartal|triwulan|semester|tahun)\b|(?:daily|weekly|monthly|quarterly|semiannually|annually|yearly)\b))/gi;
              if (originalNum !== null && priceNum !== null && originalNum > priceNum) {
                const pct = Math.round((1 - priceNum / originalNum) * 100);
                const label = en
                  ? `Save ${priceNum > 0 ? Math.min(99, Math.max(1, pct)) : 100}%`
                  : `Hemat ${priceNum > 0 ? Math.min(99, Math.max(1, pct)) : 100}%`;
                const rpLabel = `${en ? "Save" : "Hemat"} Rp ${(originalNum - priceNum).toLocaleString(priceLocale)}`;
                return value.replace(pctPattern, label).replace(rpPattern, rpLabel);
              }
              return value.replace(pctPattern, "").replace(rpPattern, "")
                .replace(/\s{2,}/g, " ")
                .replace(/^[\s\-–—:(\[]+|[\s\-–—:)\]]+$/g, "")
                .trim();
            };
            // Nama paket bawaan sistem diterjemahkan di EN (judul kartu +
            // CTA "Choose ..."); nama custom admin lain apa adanya.
            const rawPlanName = syncDiscountText(planText(plan.name, 80));
            const planName = (en ? rawPlanName
              .replace(/^Uji Coba Gratis$/i, "Free Trial")
              .replace(/^Uji Coba$/i, "Trial")
              .replace(/^Paket Bulanan$/i, "Monthly Plan")
              .replace(/^Paket Tahunan$/i, "Annual Plan")
              .replace(/^Paket Semesteran$/i, "6-Month Plan")
              .replace(/^Paket Mingguan$/i, "Weekly Plan")
              .replace(/^Paket 1[.,]0 (?:Bulan|Tahun|Hari|Jam|Menit)$/i, (_m) => `1-${/bulan/i.test(_m) ? "Month" : /tahun/i.test(_m) ? "Year" : /hari/i.test(_m) ? "Day" : /jam/i.test(_m) ? "Hour" : "Minute"} Plan`)
              .replace(/^Paket (\d+)[.,](\d+) Bulan$/i, "$1.$2-Month Plan")
              .replace(/^Paket (\d+) Bulan$/i, "$1-Month Plan")
              .replace(/^Paket (\d+)[.,](\d+) Tahun$/i, "$1.$2-Year Plan")
              .replace(/^Paket (\d+) Tahun$/i, "$1-Year Plan")
              .replace(/^Paket (\d+)[.,](\d+) Hari$/i, "$1.$2-Day Plan")
              .replace(/^Paket (\d+) Hari$/i, "$1-Day Plan")
              .replace(/^Paket (\d+)[.,](\d+) Jam$/i, "$1.$2-Hour Plan")
              .replace(/^Paket (\d+) Jam$/i, "$1-Hour Plan")
              .replace(/^Paket (\d+)[.,](\d+) Menit$/i, "$1.$2-Minute Plan")
              .replace(/^Paket (\d+) Menit$/i, "$1-Minute Plan")
              // Singkatan admin "Paket 6 bln"/"Paket 1 thn" sebelumnya
              // tetap Indonesia di judul kartu + CTA mode EN.
              .replace(/^Paket 1 bln$/i, "1-Month Plan")
              .replace(/^Paket (\d+) bln$/i, "$1-Month Plan")
              .replace(/^Paket 1 thn$/i, "1-Year Plan")
              .replace(/^Paket (\d+) thn$/i, "$1-Year Plan")
              .replace(/^Paket Sebulan$/i, "1-Month Plan")
              .replace(/^Paket Setahun$/i, "1-Year Plan")
              .replace(/^Paket Seminggu$/i, "Weekly Plan")
              .replace(/^Paket Sehari$/i, "1-Day Plan")
              .replace(/^Paket Sejam$/i, "1-Hour Plan")
              .replace(/^Paket (?:Setengah Tahun|Semester)$/i, "6-Month Plan")
              .replace(/^Paket (?:Triwulan|Kuartal)$/i, "3-Month Plan")
              .replace(/^Paket 1 hr$/i, "1-Day Plan")
              .replace(/^Paket (\d+) hr$/i, "$1-Day Plan")
              .replace(/^Paket 1 jm$/i, "1-Hour Plan")
              .replace(/^Paket (\d+) jm$/i, "$1-Hour Plan")
              .replace(/^Paket 1 mnt$/i, "1-Minute Plan")
              .replace(/^Paket (\d+) mnt$/i, "$1-Minute Plan")
              .replace(/^Paket 1 bl$/i, "1-Month Plan")
              .replace(/^Paket (\d+) bl$/i, "$1-Month Plan")
              .replace(/^Paket 1 th$/i, "1-Year Plan")
              .replace(/^Paket (\d+) th$/i, "$1-Year Plan")
              : rawPlanName) || (en ? "Plan" : "Paket");
            // Shell EN: label bawaan sistem (Hemat, durasi, badge umum)
            // diterjemahkan; nama/tagline/fitur custom admin apa adanya.
            const enLabel = (s: string) => !en ? s : s
              .replace(/(?:lebih\s+(?:hemat|murah)|hemat(?:nya)?|diskon(?:nya)?|potongan(?:\s+harga)?|potong\s+harga|promo(?:\s+terbatas)?|korting|turun(?:\s+harga)?|harga\s+turun|\bsale\b|\bclearance\b|(?:tambahan|ekstra|extra|additional|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|member|anniversary|year[-\s]end|payday|weekend|lebaran|natal|ramadan|ramadhan|harbolnas|early[-\s]bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?)\s+(?:diskon|discount|hemat))(?:\s+(?:tambahan|ekstra|extra|additional|besar|gede|langsung|spesial|special|khusus|eksklusif|exclusive|terbatas|limited|istimewa|dadakan|member|anniversary|year[-\s]end|(?:akhir|awal|tengah)\s+(?:tahun|bulan)|ulang\s+tahun|pengguna\s+baru|lebaran|natal|ramadan|ramadhan|idul\s+fitri|tahun\s+baru|harbolnas|gajian|payday|weekend|akhir\s+pekan|flash\s+sale|early\s+bird|student|pelajar|family|keluarga|loyalty|referral|bundle|bundling|combo|komunitas|korporat|corporate|perusahaan|bisnis|business|umkm|startup|enterprise|grup|group|tim|team|kantor|guru|teacher|dosen|karyawan|employee|freelancer|asn|pns|nakes|tenaga\s+kesehatan|lansia|senior|veteran|mahasiswa|difabel|disabilitas|ibu\s+hamil|bumil|remaja|pemula|profesional|kreator|reseller|agen|mitra|online|offline|daring|luring|aplikasi|website|web|mobile|digital|pagi|siang|sore|malam|tengah\s+malam|midnight|qris|e[-\s]?wallet|dompet\s+digital|transfer\s+bank|transfer|kartu\s+kredit|kartu\s+debit|credit\s+card|debit\s+card|tunai|cash|cicilan|paylater|virtual\s+account|perdana|transaksi\s+pertama|pembelian\s+pertama|pertama|perpanjangan|renewal|upgrade|downgrade|aktivasi|reaktivasi|comeback|setia|kupon|voucher|coupon|kode\s+promo|kode|poin|points?|rewards?|koin|coins?|premium|pro|plus|basic|ultimate|bulanan|tahunan|semesteran|kuartalan|mingguan|harian|android|ios|iphone|windows|macos|mac|desktop|laptop|tablet|smartphone|jakarta|jabodetabek|jawa|sumatera|sumatra|kalimantan|sulawesi|papua|bali|nasional|daerah|indonesia|kampus|sekolah|universitas|pesantren|madrasah|campus|college|university|school|rumah\s+sakit|klinik|apotek|puskesmas|hospital|clinic|pharmacy|pemerintah|pemda|kementerian|dinas|bumn|tni|polri|militer|polisi|tentara|pegawai\s+negeri|instansi|yayasan|koperasi|fintech|asuransi|hotel|travel|wisata|kuliner|restoran|resto|cafe|kafe|gym|fitness|salon|laundry|bengkel|otomotif|properti|retail|ritel|transportasi|transport|ojek|taksi|taxi|kereta|pesawat|bus|kapal|feri|ferry|logistik|ekspedisi|kurir|parkir|bensin|bbm|tol|mobil|motor|sepeda|rental|konser|festival|bioskop|cinema|film|movie|musik|music|olahraga|sports?|sepak\s+bola|futsal|renang|yoga|gaming|game|esports?|e-sports?|karaoke|belanja|fashion|elektronik|gadget|kecantikan|skincare|kosmetik|pakaian|sepatu|perhiasan|furniture|furnitur|sembako|groceries|supermarket|minimarket|listrik|internet|wi-?fi|pulsa|paket\s+data|data|pdam|tagihan|utilitas|utility|utilities|broadband|telepon|telpon|streaming|langganan|air|gas|bank|perbankan|tabungan|deposito|pinjaman|kpr|investasi|saham|reksadana|obligasi|emas|valuta|forex|keuangan|financial|banking|savings|investment|stocks?))?(?:\s+(?:hingga|sebanyak|sejumlah|setara|sampai(?:\s+dengan)?|sebesar|senilai|maksimal|maks\.?|s\.?d\.?))?\s*(?:[:\-–—=(\[]\s*)?(\d+(?:[.,]\d+)?)\s*(?:%|persen|percent)\s*[)\]]?/gi, (_m, pct) => `Save ${String(pct).replace(",", ".")}%`)
              // Tunggal dulu: pola jamak di bawah membuat "1 hours"/
              // "Active for 1 days" untuk paket 1 jam/1 hari admin.
              .replace(/^1[.,]0 (?:Menit|Jam|Hari|Bulan|Tahun)$/i, (_m) => `1 ${/menit/i.test(_m) ? "minute" : /jam/i.test(_m) ? "hour" : /hari/i.test(_m) ? "day" : /bulan/i.test(_m) ? "month" : "year"}`)
              .replace(/^Aktif 1[.,]0 (?:Menit|Jam|Hari|Bulan|Tahun)$/i, (_m) => `Active for 1 ${/menit/i.test(_m) ? "minute" : /jam/i.test(_m) ? "hour" : /hari/i.test(_m) ? "day" : /bulan/i.test(_m) ? "month" : "year"}`)
              .replace(/^1 Menit$/i, "1 minute")
              .replace(/^(\d+) Menit$/i, "$1 minutes")
              .replace(/^(\d+)[.,](\d+) Jam$/i, "$1.$2 hours")
              .replace(/^(\d+)[.,](\d+) Hari$/i, "$1.$2 days")
              // Label desimal berawalan Aktif + menit/bulan/tahun
              // desimal sebelumnya tetap Indonesia di mode EN.
              .replace(/^Aktif (\d+)[.,](\d+) Jam$/i, "Active for $1.$2 hours")
              .replace(/^Aktif (\d+)[.,](\d+) Hari$/i, "Active for $1.$2 days")
              .replace(/^Aktif (\d+)[.,](\d+) Bulan$/i, "Active for $1.$2 months")
              .replace(/^Aktif (\d+)[.,](\d+) Tahun$/i, "Active for $1.$2 years")
              .replace(/^(\d+)[.,](\d+) Bulan$/i, "$1.$2 months")
              .replace(/^(\d+)[.,](\d+) Tahun$/i, "$1.$2 years")
              .replace(/^(\d+)[.,](\d+) Menit$/i, "$1.$2 minutes")
              .replace(/^Aktif (\d+)[.,](\d+) Menit$/i, "Active for $1.$2 minutes")
              .replace(/^Uji Coba (\d+) Menit$/i, "$1-minute trial")
              .replace(/^Uji Coba (\d+)[.,](\d+) Menit$/i, "$1.$2-minute trial")
              .replace(/^Uji Coba 1 Hari$/i, "1-day trial")
              .replace(/^Uji Coba (\d+) Hari$/i, "$1-day trial")
              .replace(/^Uji Coba (\d+)[.,](\d+) Hari$/i, "$1.$2-day trial")
              .replace(/^Aktif selama 1[.,]0 (?:Jam|Hari|Bulan|Tahun|Menit)$/i, (_m) => `Active for 1 ${/menit/i.test(_m) ? "minute" : /jam/i.test(_m) ? "hour" : /hari/i.test(_m) ? "day" : /bulan/i.test(_m) ? "month" : "year"}`)
              .replace(/^Aktif selama (\d+)[.,](\d+) (?:Jam|Hari|Bulan|Tahun|Menit)$/i, (_m, a, b) => `Active for ${a}.${b} ${/menit/i.test(_m) ? "minutes" : /jam/i.test(_m) ? "hours" : /hari/i.test(_m) ? "days" : /bulan/i.test(_m) ? "months" : "years"}`)
              .replace(/^Aktif selama 1 (?:Jam|Hari|Bulan|Tahun|Menit)$/i, (_m) => `Active for 1 ${/menit/i.test(_m) ? "minute" : /jam/i.test(_m) ? "hour" : /hari/i.test(_m) ? "day" : /bulan/i.test(_m) ? "month" : "year"}`)
              .replace(/^Aktif selama (\d+) (?:Jam|Hari|Bulan|Tahun|Menit)$/i, (_m, n) => `Active for ${n} ${/menit/i.test(_m) ? "minutes" : /jam/i.test(_m) ? "hours" : /hari/i.test(_m) ? "days" : /bulan/i.test(_m) ? "months" : "years"}`)
              .replace(/^Aktif 1 Menit$/i, "Active for 1 minute")
              .replace(/^Aktif (\d+) Menit$/i, "Active for $1 minutes")
              .replace(/^Uji Coba (\d+)[.,](\d+) Jam$/i, "$1.$2-hour trial")
              .replace(/^Aktif (\d+)[.,](\d+) jam sejak email terdaftar$/i, "Active for $1.$2 hours from sign-up")
              .replace(/^Uji Coba 1 Jam$/i, "1-hour trial")
              .replace(/^Aktif 1 jam sejak email terdaftar$/i, "Active for 1 hour from sign-up")
              // Trial admin 90 menit/7 hari: label sejak email
              // terdaftar berunit menit/hari sebelumnya tetap Indonesia.
              .replace(/^Aktif 1 (?:menit|hari) sejak email terdaftar$/i, (_m) => `Active for 1 ${/menit/i.test(_m) ? "minute" : "day"} from sign-up`)
              .replace(/^Aktif (\d+)[.,](\d+) (?:menit|hari) sejak email terdaftar$/i, (_m, a, b) => `Active for ${a}.${b} ${/menit/i.test(_m) ? "minutes" : "days"} from sign-up`)
              .replace(/^Aktif (\d+) (?:menit|hari) sejak email terdaftar$/i, (_m, n) => `Active for ${n} ${/menit/i.test(_m) ? "minutes" : "days"} from sign-up`)
              .replace(/^Aktif 1 Hari$/i, "Active for 1 day")
              .replace(/^Aktif 1 Jam$/i, "Active for 1 hour")
              .replace(/^1 Jam$/i, "1 hour")
              .replace(/^1 Hari$/i, "1 day")
              .replace(/^1 Bulan$/i, "1 month")
              .replace(/^1 Tahun$/i, "1 year")
              .replace(/^Aktif 1 Bulan$/i, "Active for 1 month")
              .replace(/^Aktif 1 Tahun$/i, "Active for 1 year")
              .replace(/^Uji Coba (\d+) Jam$/i, "$1-hour trial")
              .replace(/^Fleksibel$/i, "Flexible")
              // Label durasi kata/singkatan admin sebelumnya tetap
              // Indonesia di mode EN (badge + kanan atas kartu).
              .replace(/^Sebulan$/i, "1 month")
              .replace(/^Setahun$/i, "1 year")
              .replace(/^Seminggu$/i, "1 week")
              .replace(/^Aktif sebulan$/i, "Active for 1 month")
              .replace(/^Aktif setahun$/i, "Active for 1 year")
              .replace(/^Aktif seminggu$/i, "Active for 1 week")
              .replace(/^1 bln$/i, "1 month")
              .replace(/^(\d+) bln$/i, "$1 months")
              .replace(/^1 thn$/i, "1 year")
              .replace(/^(\d+) thn$/i, "$1 years")
              .replace(/^Aktif 1 bln$/i, "Active for 1 month")
              .replace(/^Aktif (\d+) bln$/i, "Active for $1 months")
              .replace(/^Aktif 1 thn$/i, "Active for 1 year")
              .replace(/^Aktif (\d+) thn$/i, "Active for $1 years")
              .replace(/^Sehari$/i, "1 day")
              .replace(/^Sejam$/i, "1 hour")
              .replace(/^(?:Setengah Tahun|Semester)$/i, "6 months")
              .replace(/^(?:Triwulan|Kuartal)$/i, "3 months")
              .replace(/^Aktif sehari$/i, "Active for 1 day")
              .replace(/^Aktif sejam$/i, "Active for 1 hour")
              .replace(/^Aktif (?:setengah tahun|semester)$/i, "Active for 6 months")
              .replace(/^Aktif (?:triwulan|kuartal)$/i, "Active for 3 months")
              .replace(/^1 hr$/i, "1 day")
              .replace(/^(\d+) hr$/i, "$1 days")
              .replace(/^1 jm$/i, "1 hour")
              .replace(/^(\d+) jm$/i, "$1 hours")
              .replace(/^1 mnt$/i, "1 minute")
              .replace(/^(\d+) mnt$/i, "$1 minutes")
              .replace(/^1 bl$/i, "1 month")
              .replace(/^(\d+) bl$/i, "$1 months")
              .replace(/^1 th$/i, "1 year")
              .replace(/^(\d+) th$/i, "$1 years")
              .replace(/^Aktif 1 hr$/i, "Active for 1 day")
              .replace(/^Aktif (\d+) hr$/i, "Active for $1 days")
              .replace(/^Aktif 1 jm$/i, "Active for 1 hour")
              .replace(/^Aktif (\d+) jm$/i, "Active for $1 hours")
              .replace(/^Aktif 1 mnt$/i, "Active for 1 minute")
              .replace(/^Aktif (\d+) mnt$/i, "Active for $1 minutes")
              .replace(/^Aktif 1 bl$/i, "Active for 1 month")
              .replace(/^Aktif (\d+) bl$/i, "Active for $1 months")
              .replace(/^Aktif 1 th$/i, "Active for 1 year")
              .replace(/^Aktif (\d+) th$/i, "Active for $1 years")
              // Badge bawaan admin lain sebelumnya tetap Indonesia di
              // mode EN walau planBool mengenalinya sebagai populer.
              .replace(/^Unggulan$/i, "Featured")
              .replace(/^Rekomendasi$/i, "Recommended")
              .replace(/^Terlaris$/i, "Best Seller")
              .replace(/^Terbatas$/i, "Limited")
              .replace(/^Baru$/i, "New")
              .replace(/^Promo Terbatas$/i, "Limited Promo")
              .replace(/^Paling Laris$/i, "Best Seller")
              .replace(/^Favorit$/i, "Favorite")
              .replace(/^Pilihan Terbaik$/i, "Best Choice")
              .replace(/^Penawaran Terbatas$/i, "Limited Offer")
              .replace(/^Hemat Besar$/i, "Big Savings")
              .replace(/^Aktif (\d+) jam sejak email terdaftar$/i, "Active for $1 hours from sign-up")
              .replace(/^Aktif (\d+) Hari$/i, "Active for $1 days")
              .replace(/^Aktif (\d+) Jam$/i, "Active for $1 hours")
              .replace(/^(\d+) Jam$/i, "$1 hours")
              .replace(/^(\d+) Hari$/i, "$1 days")
              .replace(/^(\d+) Bulan$/i, "$1 months")
              .replace(/^(\d+) Tahun$/i, "$1 years")
              .replace(/^Aktif (\d+) Bulan$/i, "Active for $1 months")
              .replace(/^Aktif (\d+) Tahun$/i, "Active for $1 years")
              .replace(/^Uji Coba Gratis 1[.,]0 (?:Jam|Hari|Menit)$/i, (_m) => `Free 1-${/menit/i.test(_m) ? "minute" : /hari/i.test(_m) ? "day" : "hour"} trial`)
              .replace(/^Uji Coba Gratis (\d+)[.,](\d+) (?:Jam|Hari|Menit)$/i, (_m, a, b) => `Free ${a}.${b}-${/menit/i.test(_m) ? "minute" : /hari/i.test(_m) ? "day" : "hour"} trial`)
              .replace(/^Uji Coba Gratis (\d+) (?:Jam|Hari|Menit)$/i, (_m, n) => `Free ${n}-${/menit/i.test(_m) ? "minute" : /hari/i.test(_m) ? "day" : "hour"} trial`)
              .replace(/^Aktif (\d+)[.,](\d+) (?:jam|hari|menit) sejak (?:pembayaran|pendaftaran)$/i, (_m, a, b) => `Active for ${a}.${b} ${/menit/i.test(_m) ? "minutes" : /hari/i.test(_m) ? "days" : "hours"} from ${/pembayaran/i.test(_m) ? "payment" : "sign-up"}`)
              .replace(/^Aktif (\d+) (?:jam|hari|menit) sejak (?:pembayaran|pendaftaran)$/i, (_m, n) => `Active for ${n} ${/menit/i.test(_m) ? "minutes" : /hari/i.test(_m) ? "days" : "hours"} from ${/pembayaran/i.test(_m) ? "payment" : "sign-up"}`)
              .replace(/^Uji Coba Gratis$/i, "Free Trial");
            // Isi kartu bawaan sistem (tagline + fitur) sebelumnya tetap
            // Indonesia penuh di mode EN. Terjemahkan hanya kalimat
            // bawaan persis (angka durasi/harga ikut nilai realtime);
            // teks custom admin lain apa adanya.
            // Nominal per bulan berdesimal sen ("Rp 29.083,50"/
            // "Rp 29,083.00") sebelumnya semua pemisah dibuang jadi
            // 100x lipat di mode EN. Pemisah terakhir ber-2 digit = sen.
            const enRpAmount = (amt: string) => {
              let v = String(amt).trim();
              const sen = v.match(/^(.*)[.,](\d{2})$/);
              if (sen && /[.,]/.test(sen[1])) v = `${sen[1].replace(/[.,]/g, "")}.${sen[2]}`;
              else if (sen && sen[1].length <= 3) v = `${sen[1]}.${sen[2]}`;
              else v = v.replace(/[.,]/g, "");
              const n = Number(v);
              return Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : amt;
            };
            const enCopy = (s: string) => !en ? s : s
              .replace(/^Coba semua fitur gratis, tanpa komitmen dan tanpa kartu kredit\.$/i, "Try every feature free, no commitment and no credit card.")
              .replace(/^Coba semua fitur, tanpa komitmen dan tanpa kartu kredit\.$/i, "Try every feature, no commitment and no credit card.")
              .replace(/^Pilihan fleksibel per bulan untuk mengelola arus kas pribadi\.$/i, "A flexible monthly option for managing your personal cash flow.")
              .replace(/^Pilihan hemat selama (\d+)[.,](\d+) bulan untuk membangun disiplin keuangan\.$/i, "A money-saving $1.$2-month option for building financial discipline.")
              .replace(/^Pilihan hemat selama (\d+) bulan untuk membangun disiplin keuangan\.$/i, "A money-saving $1-month option for building financial discipline.")
              .replace(/^Pilihan hemat selama (\d+)[.,](\d+) hari untuk membangun disiplin keuangan\.$/i, "A money-saving $1.$2-day option for building financial discipline.")
              .replace(/^Pilihan hemat selama (\d+) hari untuk membangun disiplin keuangan\.$/i, "A money-saving $1-day option for building financial discipline.")
              .replace(/^Nilai terbaik, sekitar Rp\s?([\d.,]+)(?:,-)? per bulan, untuk kendali keuangan penuh\.$/i, (_m, amt) => `Best value, about Rp ${enRpAmount(amt)} per month, for full control of your finances.`)
              .replace(/^Akses penuh ke semua fitur unggulan$/i, "Full access to all key features")
              .replace(/^Aktif (\d+)[.,](\d+) jam sejak email terdaftar$/i, "Active for $1.$2 hours from sign-up")
              .replace(/^Aktif (\d+) jam sejak email terdaftar$/i, "Active for $1 hours from sign-up")
              .replace(/^Anggaran terencana dan banyak dompet$/i, "Planned budgets and multiple wallets")
              .replace(/^Asisten keuangan AI dan bot Telegram$/i, "AI finance assistant and Telegram bot")
              .replace(/^Gratis, tanpa biaya tersembunyi$/i, "Free, no hidden fees")
              .replace(/^Tanpa biaya tersembunyi$/i, "No hidden fees")
              .replace(/^Aktif 1 jam sejak email terdaftar$/i, "Active for 1 hour from sign-up")
              .replace(/^Aktif 1 (?:menit|hari) sejak email terdaftar$/i, (_m) => `Active for 1 ${/menit/i.test(_m) ? "minute" : "day"} from sign-up`)
              .replace(/^Aktif (\d+)[.,](\d+) (?:menit|hari) sejak email terdaftar$/i, (_m, a, b) => `Active for ${a}.${b} ${/menit/i.test(_m) ? "minutes" : "days"} from sign-up`)
              .replace(/^Aktif (\d+) (?:menit|hari) sejak email terdaftar$/i, (_m, n) => `Active for ${n} ${/menit/i.test(_m) ? "minutes" : "days"} from sign-up`)
              .replace(/^Akses penuh ke semua fitur selama 1 hari$/i, "Full access to all features for 1 day")
              .replace(/^Akses penuh ke semua fitur selama sehari$/i, "Full access to all features for 1 day")
              .replace(/^Akses penuh ke semua fitur selama sejam$/i, "Full access to all features for 1 hour")
              .replace(/^Akses penuh ke semua fitur selama seminggu$/i, "Full access to all features for 1 week")
              .replace(/^Akses penuh ke semua fitur selama sebulan$/i, "Full access to all features for 1 month")
              .replace(/^Akses penuh ke semua fitur selama setahun$/i, "Full access to all features for 1 year")
              .replace(/^Akses penuh ke semua fitur selama (?:setengah tahun|semester)$/i, "Full access to all features for 6 months")
              .replace(/^Akses penuh ke semua fitur selama (?:triwulan|kuartal)$/i, "Full access to all features for 3 months")
              .replace(/^Akses penuh ke semua fitur selama (\d+) menit$/i, "Full access to all features for $1 minutes")
              .replace(/^Akses penuh ke semua fitur selama (\d+) jam$/i, "Full access to all features for $1 hours")
              .replace(/^Akses penuh ke semua fitur selama (\d+)[.,](\d+) hari$/i, "Full access to all features for $1.$2 days")
              .replace(/^Akses penuh ke semua fitur selama (\d+) hari$/i, "Full access to all features for $1 days")
              .replace(/^Akses penuh ke semua fitur selama (\d+)[.,](\d+) jam$/i, "Full access to all features for $1.$2 hours")
              .replace(/^Akses penuh ke semua fitur selama (\d+)[.,](\d+) menit$/i, "Full access to all features for $1.$2 minutes")
              .replace(/^Akses penuh ke semua fitur selama (\d+)[.,](\d+) bulan$/i, "Full access to all features for $1.$2 months")
              .replace(/^Akses penuh ke semua fitur selama (\d+) bulan$/i, "Full access to all features for $1 months")
              .replace(/^Akses penuh ke semua fitur selama (\d+)[.,](\d+) tahun$/i, "Full access to all features for $1.$2 years")
              .replace(/^Akses penuh ke semua fitur selama (\d+) tahun$/i, "Full access to all features for $1 years")
              .replace(/^Aktif (\d+)[.,](\d+) (?:jam|hari|menit) sejak (?:pembayaran|pendaftaran)$/i, (_m, a, b) => `Active for ${a}.${b} ${/menit/i.test(_m) ? "minutes" : /hari/i.test(_m) ? "days" : "hours"} from ${/pembayaran/i.test(_m) ? "payment" : "sign-up"}`)
              .replace(/^Aktif (\d+) (?:jam|hari|menit) sejak (?:pembayaran|pendaftaran)$/i, (_m, n) => `Active for ${n} ${/menit/i.test(_m) ? "minutes" : /hari/i.test(_m) ? "days" : "hours"} from ${/pembayaran/i.test(_m) ? "payment" : "sign-up"}`)
              .replace(/^Konsultasi dengan penasihat keuangan AI$/i, "Consultations with the AI finance advisor")
              .replace(/^Pencatatan cepat melalui bot Telegram$/i, "Quick logging via the Telegram bot")
              .replace(/^Sinkronisasi di banyak perangkat$/i, "Sync across multiple devices")
              .replace(/^Pembaruan otomatis dan bantuan prioritas$/i, "Automatic updates and priority support")
              .replace(/^Lebih hemat dibanding paket bulanan$/i, "Better value than the monthly plan")
              .replace(/^Pelacak investasi saham dan logam mulia$/i, "Stock and precious-metal investment tracker")
              .replace(/^Panduan melunasi utang dari saldo terkecil$/i, "Debt payoff guide starting from the smallest balance")
              .replace(/^Unduh laporan keuangan dalam format Excel dan PDF$/i, "Download financial reports in Excel and PDF")
              .replace(/^Setara sekitar Rp\s?([\d.,]+)(?:,-)? per bulan$/i, (_m, amt) => `Equivalent to about Rp ${enRpAmount(amt)} per month`)
              .replace(/^Akses prioritas ke fitur AI terbaru$/i, "Priority access to the newest AI features")
              .replace(/^Penyimpanan cadangan cloud tanpa batas$/i, "Unlimited cloud backup storage")
              .replace(/^Konsultasi dan bantuan prioritas 24\/7$/i, "Priority consultation and support 24/7");
            const rawHours = planNum(plan.durationHours);
            const rawDays = planNum(plan.durationDays);
            // Durasi pecahan tidak dibulatkan menyesatkan: paket 36 jam
            // bukan "2 Hari", trial 90 menit bukan "2 Jam", dan 1,5 hari
            // bukan "2 Hari". Jam hanya menang bila sah untuk paket
            // pendek/setara durationDays, selaras guard sync/aktivasi.
            const usableHours = rawHours !== null && rawHours > 0 && rawHours <= 3650 * 24
              && (isTrial || (rawDays !== null && rawDays <= 2 && rawHours <= Math.max(48, rawDays * 24))
                || (rawDays !== null && Math.abs(rawHours - rawDays * 24) < 1e-9))
              ? rawHours : null;
            // Jam pecahan besar sebelumnya jadi ribuan menit
            // (36,5 jam -> "2190 Menit"); di bawah 2 jam menit presisi
            // (90 Menit), selebihnya jam desimal koma selaras sync.
            const formatHours = (hours: number) => {
              if (hours >= 48 && hours % 24 === 0) return `${String(Math.round((hours / 24) * 10000) / 10000).replace(".", ",")} Hari`;
              if (Number.isInteger(hours)) return `${hours} Jam`;
              if (hours < 2) {
                const mins = Math.max(1, Math.round(hours * 60));
                // 1,999 jam membulat 120 Menit / 0,999 jam 60 Menit:
                // tampilkan jam utuhnya, bukan menit yang setara jam.
                if (mins >= 120) return "2 Jam";
                if (mins === 60) return "1 Jam";
                return `${mins} Menit`;
              }
              return `${String(Math.round(hours * 10000) / 10000).replace(".", ",")} Jam`;
            };
            const formatDays = (days: number) => days < 1 / 1440
              ? "1 Menit"
              // Di bawah sehari bahasa awamnya Jam/Menit, bukan
              // "0,5 Hari" (selaras label sync subscription).
              : days < 1 ? formatHours(days * 24)
              : `${String(Math.round(days * 10000) / 10000).replace(".", en ? "." : ",")} Hari`;
            const rawDurationShort = planText(plan.durationShort, 40);
            const durationShort = enLabel(rawDays !== null && rawDays > 0 && rawDays < 1
                && /^\d+(?:[.,]\d+)? Hari$/i.test(rawDurationShort)
                ? formatDays(rawDays) : rawDurationShort)
              || (usableHours !== null ? enLabel(formatHours(usableHours))
                : rawDays !== null && rawDays > 0 && rawDays <= 3650 ? enLabel(formatDays(rawDays)) : "");
            // Tanpa fallback durationShort: label kosong sebelumnya
            // menampilkan durasi yang sama dua kali (kanan atas kartu
            // dan baris jam di bawah harga).
            // durationShort custom bisa sudah frasa penuh ("Aktif 30 Hari"):
            // fallback jangan menggandakan awalan "Aktif Aktif...".
            const rawDurationLabel = planText(plan.durationLabel, 80);
            const durationLabel = enLabel(rawDays !== null && rawDays > 0 && rawDays < 1
                && /^Aktif(?: selama)? \d+(?:[.,]\d+)? Hari$/i.test(rawDurationLabel)
                ? `Aktif ${formatDays(rawDays)}` : rawDurationLabel)
              || (durationShort
                ? (/^(?:aktif|active\b)/i.test(durationShort) ? durationShort
                  : en ? `Active for ${durationShort}` : `Aktif ${durationShort}`)
                : "");
            const tagline = enCopy(syncDiscountText(planText(plan.tagline)));
            const discountText = enLabel(syncDiscountText(planText(plan.discountText, 80)));
            const rawBadge = enLabel(syncDiscountText(planText(plan.badge, 60)));
            const badgeText = /paling populer|most popular/i.test(rawBadge) ? "" : rawBadge;
            // Fitur dobel dari baris admin (salin-tempel) sebelumnya
            // tampil dua baris centang sama persis di kartu.
            const features = Array.isArray(plan.features)
              ? [...new Map(plan.features
                  .filter((feature): feature is string => typeof feature === "string" && stripInvisibleChars(feature).trim().length > 0)
                  .map((feature) => enCopy(syncDiscountText([...stripInvisibleChars(feature).trim()].slice(0, 200).join(""))))
                  .filter((feature) => feature.length > 0)
                  .map((feature) => [feature.toLowerCase(), feature] as const)).values()].slice(0, 20)
              : [];
            const quotaNum = planNum(plan.quota);
            const derivedQuotaLeft = quotaNum !== null
              ? quotaNum - Math.max(0, planNum(plan.soldCount) ?? 0) - Math.max(0, planNum(plan.reservedCount) ?? 0)
              : null;
            const quotaLeftRaw = planNum(plan.remainingQuota) ?? derivedQuotaLeft;
            // Jepit ke kuota asli: baris parsial/fallback yang belum
            // melewati normalisasi sync tidak boleh menampilkan sisa
            // kuota lebih besar dari kuotanya sendiri.
            const quotaCap = quotaNum !== null && quotaNum >= 0 ? Math.min(1000000000, Math.floor(quotaNum)) : null;
            const quotaLeftCapped = quotaLeftRaw !== null && quotaLeftRaw > 0
              ? Math.min(1000000000, Math.floor(quotaLeftRaw), quotaCap ?? Number.POSITIVE_INFINITY)
              : null;
            const quotaLeft = quotaLeftCapped !== null && quotaLeftCapped > 0 ? quotaLeftCapped : null;
            const topLabel = unavailable ? (en ? "Unavailable" : "Tidak Tersedia")
              : isPopular ? (en ? "Most Popular" : "Paling Populer")
              : discountText || (isTrial && planPrice(plan.price) === 0 ? (en ? "Free Trial" : "Uji Coba Gratis") : badgeText)
              // Badge/diskon kosong admin: label atas jangan kosong
              // melompong, pakai durasi singkat (sisi kanan otomatis
              // disembunyikan karena sama persis).
              || durationShort || (en ? "Plan" : "Paket");
            // Harga/durasi rusak bukan kuota habis: alasan tampil
            // harus jujur agar admin tidak mengecek kuota yang benar.
            const unavailableReason = planBool(plan.isActive) === false
              ? (en ? "Disabled by admin" : "Dinonaktifkan admin")
              : (planNum(plan.price) === null || (planNum(plan.price) ?? -1) < 0
                  || (planNum(plan.price) ?? 0) > 999999999999
                  || planNum(plan.durationDays) === null || (planNum(plan.durationDays) ?? 0) <= 0
                  || (planNum(plan.durationDays) ?? 0) > 3650)
                ? (en ? "Plan details are being updated" : "Detail paket sedang diperbarui")
                : (en ? "Quota full or currently unavailable" : "Kuota habis atau sedang tidak tersedia");
            return (
              <div
                key={plan.id}
                className={`snap-start shrink-0 w-[84vw] max-w-[330px] lg:w-auto lg:max-w-none lg:flex-1 lg:min-w-[220px] xl:min-w-[250px] p-5 sm:p-6 rounded-3xl flex flex-col justify-between transition-all ${
                  isPopular
                    ? "bg-white border-2 border-[#2563EB] shadow-[0_12px_32px_rgba(37,99,235,0.12)]"
                    : "bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider mb-3">
                    <span className={`${isPopular ? "text-[#2563EB]" : "text-slate-500"} min-w-0 break-words`}>
                      {topLabel}
                    </span>
                    {durationShort && durationShort.toLowerCase() !== topLabel.toLowerCase() && <span className="font-mono text-slate-400 min-w-0 max-w-[45%] break-words text-right">{durationShort}</span>}
                  </div>

                  <h2 className="text-xl font-extrabold text-slate-900 mb-2 break-words [overflow-wrap:anywhere]">{planName}</h2>

                  <div className="mb-4">
                    {((originalNum !== null && priceNum !== null && originalNum > priceNum) || (isPopular && discountText)) && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {originalNum !== null && priceNum !== null && originalNum > priceNum && (
                          <span className="text-xs text-slate-400 line-through tabular-nums break-words [overflow-wrap:anywhere]">
                            Rp {originalNum?.toLocaleString(priceLocale)}
                          </span>
                        )}
                        {/* Kartu populer label atasnya "Paling Populer",
                            jadi Hemat %/promo custom tidak tampil di mana
                            pun; chip tetap tampil walau tanpa harga coret. */}
                        {isPopular && discountText && (
                          <span className="text-[11px] font-bold text-[#2563EB] bg-blue-50 border border-blue-100 rounded-full px-2 py-0.5 break-words">{discountText}</span>
                        )}
                      </div>
                    )}
                    <div className="text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums break-words [overflow-wrap:anywhere]">
                      {priceNum === null || priceNum < 0 ? (
                        <span>—</span>
                      ) : priceNum === 0 ? (
                        <span className="text-[#2563EB]">Rp 0</span>
                      ) : (
                        <span>Rp {priceNum.toLocaleString(priceLocale)}</span>
                      )}
                    </div>
                    {durationLabel && (
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Clock aria-hidden="true" className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span className="break-words">{durationLabel}</span>
                    </div>
                    )}
                    {quotaLeft !== null && !unavailable && (
                      <div className="text-xs text-slate-500 mt-1 tabular-nums break-words [overflow-wrap:anywhere]">
                        {en ? `Quota left: ${quotaLeft.toLocaleString(priceLocale)}${quotaNum !== null ? ` of ${Math.floor(quotaNum).toLocaleString(priceLocale)}` : ""}` : `Sisa kuota: ${quotaLeft.toLocaleString(priceLocale)}${quotaNum !== null ? ` dari ${Math.floor(quotaNum).toLocaleString(priceLocale)}` : ""}`}
                      </div>
                    )}
                  </div>

                  {tagline && (
                  <p className="text-xs text-slate-600 mb-5 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100 break-words [overflow-wrap:anywhere]">
                    {tagline}
                  </p>
                  )}

                  {features.length > 0 && (
                  <div className="space-y-2 mb-6">
                    {features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-700">
                        <Check aria-hidden="true" className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                        <span className="leading-snug break-words [overflow-wrap:anywhere]">{feature}</span>
                      </div>
                    ))}
                  </div>
                  )}
                </div>

                <div>
                  {unavailable ? (
                    <span aria-disabled="true" className="w-full min-h-[48px] py-3 px-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-slate-100 text-slate-400 cursor-not-allowed text-center break-words">
                      {en ? "Plan unavailable" : "Paket tidak tersedia"}
                    </span>
                  ) : (
                  <Link
                    to={planHref(plan.id)}
                    onClick={() => saveSelectedPlan(plan.id)}
                    aria-label={isTrial && priceNum === 0 ? (en ? `Start the free ${trialIs24h ? "24-hour " : ""}trial` : `Mulai Uji Coba Gratis${trialIs24h ? " 24 Jam" : ""}`) : `${en ? "Choose" : "Pilih"} ${planName}`}
                    className={`w-full min-h-[48px] py-3 px-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors text-center break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                      isPopular
                        ? "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm shadow-blue-600/20"
                        : isTrial
                        ? "bg-[#2563EB] hover:bg-[#1D4ED8] text-white"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-900"
                    }`}
                  >
                    <span>{isTrial && priceNum === 0 ? (en ? `Start the free ${trialIs24h ? "24-hour " : ""}trial` : `Mulai uji coba gratis${trialIs24h ? " 24 jam" : ""}`) : en ? `Choose ${planName}` : `Pilih ${planName}`}</span>
                    <ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
                  </Link>
                  )}
                  <p className="text-[11px] text-center text-slate-500 mt-2 font-medium">
                    {unavailable ? unavailableReason : isTrial && priceNum === 0 ? (en ? "No credit card, no risk" : "Tanpa kartu kredit & tanpa risiko") : priceNum === 0 ? (en ? "Free, no payment needed" : "Gratis, tanpa pembayaran") : en ? "Activates automatically after payment" : "Aktivasi otomatis setelah pembayaran"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Info Box */}
        <div className="mt-6 bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_2px_12px_rgba(15,23,42,0.03)] flex flex-col md:flex-row md:items-center gap-5 text-center md:text-left">
          <div className="w-12 h-12 shrink-0 rounded-2xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center mx-auto md:mx-0">
            <Shield aria-hidden="true" className="w-6 h-6" />
          </div>
          <div className="md:flex-1 min-w-0">
          <h3 className="text-xl font-bold text-slate-900 mb-2">{en ? "Your remaining time never expires on renewal" : "Masa aktif tidak hangus saat memperpanjang"}</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            {en ? "Your period runs from the verified payment. Renew early and the remaining time is added on top — it never expires." : "Masa aktif dihitung sejak pembayaran terverifikasi. Jika memperpanjang sebelum habis, sisa masa aktifmu tetap ditambahkan, tidak hangus."}
            {trialFree ? (en ? ` New users can first try every feature with the free ${trialIs24h ? "24-hour " : ""}trial.` : ` Pengguna baru bisa mencoba seluruh fitur dulu dengan Uji Coba Gratis${trialIs24h ? " 24 Jam" : ""}.`) : ""}
          </p>
          </div>
          {fallbackPlanId ? (
          <Link
            to={planHref(fallbackPlanId)}
            onClick={() => saveSelectedPlan(fallbackPlanId)}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 px-6 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-xl text-sm transition-colors"
          >
            {planPrice(fallbackPlan?.price) === 0
              ? (en ? "Start for Free" : "Mulai Gratis")
              : isAuth ? (en ? "Continue to Payment" : "Lanjut ke Pembayaran") : en ? "Sign Up & Start" : "Daftar Sekarang & Mulai"} <ArrowRight aria-hidden="true" className="w-4 h-4 shrink-0" />
          </Link>
          ) : (
          <span aria-disabled="true" className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 px-6 py-3 bg-slate-100 text-slate-400 font-semibold rounded-xl text-sm cursor-not-allowed">
            {en ? "Plans unavailable" : "Paket belum tersedia"}
          </span>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
