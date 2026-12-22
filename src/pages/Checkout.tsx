import React, { useState, useEffect, useCallback, useRef } from "react";
import { LanguageToggle, useLanguage } from '../i18n';
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import {
  Lock,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Sparkles,
  Building2,
  Wallet,
  CreditCard,
  Copy,
  Check,
  ArrowRight,
  Shield,
  Zap,
  Crown,
  Tag,
  ArrowLeft,
  Loader2,
  AlertCircle,
  ExternalLink,
  Download,
  RefreshCw,
  Receipt,
} from "lucide-react";
import { LandingLayout } from "../components/LandingLayout";
import { PaymentStatusBadge } from "../components/PaymentStatusBadge";
import { checkIsAuthenticated, userAuthHeaders } from "../utils/auth";
import {
  SUBSCRIPTION_PLANS,
  RENEWAL_PLANS,
  SubscriptionPlanId,
  getUserProfile,
  activateUserPlan,
  calculateSubscriptionExpiration,
  hasUserUsedTrial,
  applyServerSubscription,
  syncUserSubscriptionFromServer,
  getSavedSelectedPlan,
  saveSelectedPlan,
  syncSubscriptionPlans,
  useSubscriptionPlansVersion,
  canonicalEmailKey,
  invoiceIdKey,
} from "../utils/subscription";
import { safeParseJson } from "../utils/safeFetch";

// Fetch tanpa batas waktu membuat checkout menggantung selamanya (tombol
// terkunci in-flight, user tidak tahu status). Timeout membatalkan sisi
// klien; untuk aksi yang mungkin sudah diproses server, pemanggil wajib
// menampilkan status "belum pasti", bukan mengklaim gagal.
// Status terminal negatif semua ejaan gateway/admin: invoice refund,
// chargeback, void, atau canceled (satu L) tidak pernah mengaktifkan
// paket walau isPaid ikut terkirim kontradiksi.
const TERMINAL_NEGATIVE_STATUSES = new Set([
  "FAILED", "FAIL", "EXPIRED", "EXPIRE", "CANCELLED", "CANCELED", "CANCEL",
  "VOID", "VOIDED", "REFUND", "REFUNDED", "CHARGEBACK", "REVERSED",
  "DENIED", "DECLINED", "02",
]);
const normalizeTxStatus = (v: unknown): string =>
  String(v || "").normalize("NFKC").trim().toUpperCase().replace(/[\s_-]+/g, "");
const isTerminalNegativeStatus = (v: unknown): boolean =>
  TERMINAL_NEGATIVE_STATUSES.has(normalizeTxStatus(v));

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Quote server wajib sama persis dengan yang tampil: bukan hanya total +
// harga. Komposisi diskon/prorata bisa bertukar dengan total sama, bonus
// hari kupon atau durasi paket bisa berubah admin di antara tampil dan
// klik metode — invoice/aktivasi yang lahir akan beda dari yang dilihat
// user walau totalnya sama.
// Angka quote wajib bilangan bulat persis. Number()+floor+cap lama
// menyamarkan respons korup: bonus 30,9 hari tampil 30, bonus 9999
// dicap 3650 padahal snapshot invoice menyimpan 9999, durasi hilang/
// 0/negatif dilewati begitu saja sehingga drift durasi tidak tertangkap.
function strictQuoteInt(v: any): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) ? v : null;
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function quoteMatchesDisplay(
  q: any,
  expected: { planId: string; price: number; total: number; discount: number; prorateDiscount: number; bonusDays: number; durationDays: number }
): boolean {
  if (!q || typeof q !== "object") return false;
  // Echo identitas wajib ada: server quote selalu mengirim planId,
  // planDurationDays, totalDurationDays. Hilang = respons parsial/
  // versi lain, jangan tebak syarat paket dari tampilan lokal.
  if (String(q.planId || "") !== expected.planId) return false;
  const price = strictQuoteInt(q.price);
  const total = strictQuoteInt(q.total);
  const discount = strictQuoteInt(q.discount);
  const prorate = strictQuoteInt(q.prorateDiscount);
  const bonus = strictQuoteInt(q.bonusDays);
  const dur = strictQuoteInt(q.planDurationDays);
  const totalDur = strictQuoteInt(q.totalDurationDays);
  if (price === null || total === null || discount === null || prorate === null ||
      bonus === null || dur === null || totalDur === null) return false;
  if (price <= 0 || total < 0 || discount < 0 || prorate < 0 || bonus < 0 || bonus > 3650) return false;
  if (discount > price || prorate > price) return false;
  if (price !== expected.price || total !== expected.total) return false;
  if (discount !== expected.discount || prorate !== expected.prorateDiscount) return false;
  if (bonus !== expected.bonusDays) return false;
  if (total !== Math.max(0, price - discount - prorate)) return false;
  if (dur !== expected.durationDays || dur < 1 || dur > 3650) return false;
  if (totalDur !== dur + bonus) return false;
  return true;
}

type DuitkuPaymentType = "qris" | "va" | "ewallet" | "retail" | "cc";

interface DuitkuInvoiceData {
  merchantOrderId: string;
  reference?: string;
  amount?: number;
  vaNumber?: string;
  paymentCode?: string;
  qrString?: string;
  paymentUrl?: string;
  paymentMethod?: string;
  paymentMethodName?: string;
  paymentType?: DuitkuPaymentType;
  status?: "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
  expiresAt?: string;
  createdAt?: string;
  planId?: string;
  bonusDays?: number;
  planDurationDays?: number;
  email?: string;
  userEmail?: string;
  customerEmail?: string;
}

// Local brand logo SVGs menyerupai identitas perusahaan (no external hotlink)
// Kode metode Duitku (docs.duitku.com): B1=CIMB Niaga, I1=BNI, NC=BNC,
// VA=Maybank, BT=Permata, BC=BCA, M1/M2=Mandiri, BR=BRI, BV=BSI,
// DM=Danamon, AG=Artha Graha, S1=Sahabat Sampoerna, A1=ATM Bersama.
const PAYMENT_ICON_BY_CODE: Record<string, string> = {
  NQ: 'qris', SP: 'shopeepay', LQ: 'linkaja', AQ: 'qris', SQ: 'qris', DQ: 'dana', GQ: 'qris', QR: 'qris',
  BC: 'bca', M2: 'mandiri', M1: 'mandiri', BR: 'bri', I1: 'bni', B1: 'cimb', NC: 'bnc',
  VA: 'maybank', BT: 'permata', BV: 'bsi', DM: 'danamon', AG: 'artha', S1: 'sampoerna', A1: 'atmb',
  GP: 'gopay', SA: 'shopeepay', OV: 'ovo', DA: 'dana', LA: 'linkaja', LF: 'linkaja', SL: 'shopeepay', OL: 'ovo', JP: 'jenius',
  AL: 'alfamart', IR: 'indomaret', FT: 'retail', R1: 'retail',
  VC: 'card', DN: 'indodana', AT: 'atome', KD: 'kredivo',
};
// Nama metode dari Duitku didahulukan supaya icon tidak tertukar walau kode berubah.
const PAYMENT_ICON_BY_NAME: Array<[RegExp, string]> = [
  [/cimb/i, 'cimb'], [/\bbnc\b|neo commerce/i, 'bnc'], [/\bbni\b/i, 'bni'],
  [/\bbca\b/i, 'bca'], [/mandiri/i, 'mandiri'], [/\bbri\b|briva/i, 'bri'],
  [/maybank/i, 'maybank'], [/permata/i, 'permata'], [/\bbsi\b/i, 'bsi'],
  [/danamon/i, 'danamon'], [/artha graha/i, 'artha'], [/sampoerna/i, 'sampoerna'],
  [/atm bersama/i, 'atmb'], [/alfamart/i, 'alfamart'], [/indomaret/i, 'indomaret'],
  [/shopeepay/i, 'shopeepay'], [/linkaja/i, 'linkaja'], [/\bdana\b/i, 'dana'],
  [/\bovo\b/i, 'ovo'], [/gopay/i, 'gopay'], [/jenius/i, 'jenius'],
  [/indodana/i, 'indodana'], [/atome/i, 'atome'], [/kredivo/i, 'kredivo'],
  [/alfamidi/i, 'alfamidi'], [/pegadaian/i, 'pegadaian'], [/pospay|pos indonesia|\bpos\b/i, 'pospay'],
  [/astrapay/i, 'astrapay'], [/isaku/i, 'isaku'], [/seabank/i, 'seabank'],
  [/bank jago|\bjago\b/i, 'jago'], [/\bblu\b/i, 'blu'], [/allo bank|\ballo\b/i, 'allo'],
  [/\bbtn\b/i, 'btn'], [/\bbjb\b/i, 'bjb'], [/bank mega|\bmega\b/i, 'mega'],
  [/panin/i, 'panin'], [/ocbc/i, 'ocbc'], [/\buob\b/i, 'uob'],
  [/sinarmas/i, 'sinarmas'], [/muamalat/i, 'muamalat'],
  [/qris/i, 'qris'],
];
const paymentIconSrc = (m: any): string => {
  const code = String(m?.paymentMethod || '').toUpperCase();
  const label = String(m?.paymentName || m?.name || '');
  const byName = PAYMENT_ICON_BY_NAME.find(([re]) => re.test(label))?.[1];
  const name = byName || PAYMENT_ICON_BY_CODE[code] || (VA_METHOD_CODES.has(code) ? 'va' : RETAIL_METHOD_CODES.has(code) ? 'retail' : 'ewallet');
  return `/assets/brands/${name}.svg`;
};

const INSTANT_METHOD_CODES = new Set([
  "NQ",
  "SP",
  "LQ",
  "AQ",
  "SQ",
  "DQ",
  "GQ",
  "QR",
  "GP",
  "SA",
  "OV",
  "DA",
  "LA",
  "LF",
  "SL",
  "OL",
  "JP",
]);
const QRIS_METHOD_CODES = new Set(["NQ", "SP", "LQ", "AQ", "SQ", "DQ", "GQ", "QR"]);
const VA_METHOD_CODES = new Set([
  "BC",
  "M2",
  "M1",
  "BR",
  "B1",
  "I1",
  "NC",
  "VA",
  "BT",
  "S1",
  "A1",
  "BV",
  "AG",
  "DM",
  "B8",
]);
const RETAIL_METHOD_CODES = new Set(["FT", "IR", "AL", "R1"]);
const CC_PAYLATER_CODES = new Set(["VC", "DN", "AT", "KD"]);

// Nama ramah per kode kanal: dipakai bila nama dari gateway kosong/generik
// (mis. "RETAIL") supaya tombol dan instruksi tidak menyesatkan user.
const PAYMENT_NAME_BY_CODE: Record<string, string> = {
  NQ: "QRIS", AQ: "QRIS", SQ: "QRIS", GQ: "QRIS", QR: "QRIS",
  SP: "ShopeePay QRIS", LQ: "LinkAja QRIS", DQ: "DANA QRIS",
  BC: "BCA Virtual Account", M2: "Mandiri Virtual Account (Livin)", M1: "Mandiri Virtual Account",
  BR: "BRI Virtual Account (BRIVA)", I1: "BNI Virtual Account", B1: "CIMB Niaga Virtual Account",
  NC: "BNC Virtual Account", VA: "Maybank Virtual Account", BT: "Permata Virtual Account",
  BV: "BSI Virtual Account", DM: "Danamon Virtual Account", AG: "Artha Graha Virtual Account",
  S1: "Sahabat Sampoerna Virtual Account", A1: "ATM Bersama Virtual Account",
  GP: "GoPay", SA: "ShopeePay", SL: "ShopeePay", OV: "OVO", OL: "OVO",
  DA: "DANA", LA: "LinkAja", LF: "LinkAja", JP: "Jenius Pay",
  FT: "Alfamart / Pegadaian / Pos Indonesia", AL: "Alfamart", IR: "Indomaret", R1: "Gerai Retail",
  VC: "Kartu Kredit", DN: "Indodana Paylater", AT: "Atome Paylater", KD: "Kredivo Paylater",
};

const cleanPaymentName = (value?: string, code?: string) => {
  const upperCode = String(code || "").trim().toUpperCase();
  const rawInput = String(value || "").replace(/duitku/gi, "Portal Uang").replace(/\s+/g, " ").trim();
  // Nama generik/kosong dari gateway diganti nama kanal yang jelas per kode.
  if (!rawInput || /^(retail|va|virtual account|ewallet|e-wallet|qris|payment|pembayaran)$/i.test(rawInput)) {
    return PAYMENT_NAME_BY_CODE[upperCode] || (VA_METHOD_CODES.has(upperCode) ? "Virtual Account Bank" : RETAIL_METHOD_CODES.has(upperCode) ? "Gerai Retail" : "Pembayaran Aman Portal Uang");
  }
  const raw = rawInput;
  if (upperCode === "LA" || upperCode === "LF" || /linkaja.*(app|pct)/i.test(raw)) return "LinkAja";
  if (upperCode === "LQ" || /linkaja.*qris/i.test(raw)) return "LinkAja QRIS";
  if (upperCode === "SQ" || /nusapay/i.test(raw)) return "QRIS";
  if (upperCode === "M1" || /mandiri.*(va|virtual account).*h2h/i.test(raw)) return "Mandiri Virtual Account";
  if (upperCode === "M2" || /mandiri.*(va|virtual account)/i.test(raw)) return "Mandiri Virtual Account (Livin)";
  if (/\bh2h\b/i.test(raw)) return raw.replace(/\s*\bh2h\b/gi, "").replace(/\bVA\b/g, "Virtual Account").trim();
  if (/\b(app|pct)\b/i.test(raw)) return raw.replace(/\s*\b(app|pct)\b/gi, "").replace(/\s+/g, " ").trim();
  if (/^linkaja$/i.test(raw)) return "LinkAja";
  // Nama VA mentah gateway kapital singkatan ("PERMATA VA", "CIMB NIAGA VA")
  // dinormalkan ke nama ramah per kode agar konsisten dengan Mandiri.
  if (VA_METHOD_CODES.has(upperCode) && PAYMENT_NAME_BY_CODE[upperCode]) {
    return PAYMENT_NAME_BY_CODE[upperCode];
  }
  if (/\bVA\b/.test(raw)) return raw.replace(/\bVA\b/g, "Virtual Account").replace(/\s+/g, " ").trim();
  return raw;
};
const friendlyMethodName = (m: any) => cleanPaymentName(m?.paymentName || m?.name, m?.paymentMethod);
// Respons server/profil lokal yang rusak tidak boleh menjatuhkan checkout:
// semua teks yang dirender dinormalkan jadi string aman.
const safeText = (v: any, fallback = ""): string =>
  typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : fallback;
const safeErrorText = (v: any, fallback: string): string => safeText(v, "") || fallback;
// Mapping error checkout konsisten: nama gateway/HTTP mentah tidak pernah
// tampil ke user. 401 = sesi berakhir + CTA masuk lagi; 5xx/channel =
// metode gangguan, pilih metode lain (bukan "HTTP 502").
const mapCheckoutError = (status: number, data: any, fallback = "Terjadi kendala pembayaran. Coba lagi."): string => {
  if (status === 401 || data?.code === "user_auth_required") return "Sesi login sudah berakhir. Masuk lagi untuk melanjutkan pembayaran.";
  if (status >= 500) return "Metode pembayaran ini sedang gangguan. Pilih metode lain atau coba lagi sebentar.";
  const raw = safeErrorText(data?.error || data?.message, fallback)
    .replace(/duitku/gi, "Portal Uang").replace(/\bHTTP\s*\d{3}\b/gi, "").replace(/\s+/g, " ").trim();
  return raw || fallback;
};
const safePaymentUrl = (v: any): string => {
  const url = safeText(v, "").trim();
  return /^https:\/\//i.test(url) ? url : "";
};
const safeMoney = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};
const safeInvoiceStatus = (v: any): "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED" =>
  v === "SUCCESS" || v === "FAILED" || v === "EXPIRED" ? v : "PENDING";

function inferPaymentType(
  code?: string,
  explicitType?: DuitkuPaymentType,
  methodName?: string
): DuitkuPaymentType {
  const upper = String(code || "").trim().toUpperCase();
  // Kode kanal yang dikenal adalah sumber kebenaran; paymentType dari respons
  // lama bisa tertinggal/tertulis salah dan tidak boleh mengubah retail
  // menjadi VA atau e-wallet menjadi QRIS.
  if (QRIS_METHOD_CODES.has(upper)) return "qris";
  if (RETAIL_METHOD_CODES.has(upper)) return "retail";
  if (CC_PAYLATER_CODES.has(upper)) return "cc";
  if (VA_METHOD_CODES.has(upper)) return "va";
  if (INSTANT_METHOD_CODES.has(upper)) return "ewallet";
  const name = String(methodName || "");
  if (/alfamart|indomaret|retail|gerai|kasir|pegadaian|\bpos\b/i.test(name)) return "retail";
  if (/qris/i.test(name)) return "qris";
  if (/ovo|dana|linkaja|gopay|shopeepay|jenius/i.test(name)) return "ewallet";
  if (/virtual account|\bva\b|briva/i.test(name)) return "va";
  if (/kartu kredit|paylater|kredivo|indodana|atome/i.test(name)) return "cc";
  if (explicitType) return explicitType;
  return "va";
}

const DUMMY_PHONE_NUMBERS = new Set([
  "08123456789",
  "081234567890",
  "08111111111",
  "081111111111",
  "08000000000",
  "080000000000",
  "08999999999",
  "089999999999",
]);

function isSequentialPhoneDigits(value: string): boolean {
  if (value.length < 8) return false;
  let ascending = true;
  let descending = true;
  for (let i = 1; i < value.length; i += 1) {
    const previous = Number(value[i - 1]);
    const current = Number(value[i]);
    if (current !== (previous + 1) % 10) ascending = false;
    if (current !== (previous + 9) % 10) descending = false;
  }
  return ascending || descending;
}

function normalizePhoneClient(rawPhone: string): string {
  const raw = String(rawPhone || "").trim();
  if (!raw || /[^\d+\s().-]/.test(raw)) return "";
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("62")) digits = "0" + digits.slice(2);
  else if (digits.startsWith("8")) digits = "0" + digits;
  if (!/^08[1-9]\d{7,10}$/.test(digits)) return "";
  if (DUMMY_PHONE_NUMBERS.has(digits)) return "";
  if (/^(\d)\1+$/.test(digits.slice(2))) return "";
  if (isSequentialPhoneDigits(digits.slice(2))) return "";
  return digits;
}

function computeRemainingSeconds(expiresAt?: string, paymentType?: DuitkuPaymentType): number {
  if (expiresAt) {
    const diff = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000);
    if (Number.isFinite(diff) && diff > 0) return diff;
    if (Number.isFinite(diff) && diff <= 0) return 0;
  }
  return paymentType === "va" || paymentType === "retail" ? 24 * 60 * 60 : 60 * 60;
}

export default function Checkout() {
  const { t, lang } = useLanguage();
  const numLocale = lang === "en" ? "en-GB" : "id-ID";
  const navigate = useNavigate();

  const [searchParams] = useSearchParams();

  const planParam = searchParams.get("plan") as SubscriptionPlanId;
  const isRenewMode = searchParams.get("mode") === "renew";
  const returnOrderId = searchParams.get("orderId") || searchParams.get("merchantOrderId") || "";
  const validPlanIds: SubscriptionPlanId[] = ["free_trial", "monthly", "semi_annual", "annual"];

  const rawProfile: any = getUserProfile();
  const userProfile: any = rawProfile && typeof rawProfile === "object" && !Array.isArray(rawProfile)
    ? {
        ...rawProfile,
        name: safeText(rawProfile.name),
        email: safeText(rawProfile.email),
        city: safeText(rawProfile.city),
        subscription: rawProfile.subscription && typeof rawProfile.subscription === "object" && !Array.isArray(rawProfile.subscription)
          ? rawProfile.subscription
          : undefined,
      }
    : { name: "", email: "", city: "", subscription: undefined };
  const userHasUsedTrial = hasUserUsedTrial(userProfile.email);
  // Trial server yang masih aktif boleh dibuka lagi (klaim idempoten,
  // masa berlaku sama); trial kedaluwarsa tidak boleh diulang.
  const trialStillActive = userProfile.subscription?.planId === "free_trial"
    && new Date(userProfile.subscription.expiresAt).getTime() > Date.now();
  const isTrialAllowed = (!userHasUsedTrial || trialStillActive) && !isRenewMode;

  const savedPlanId = getSavedSelectedPlan();
  const initialPlanId: SubscriptionPlanId = validPlanIds.includes(planParam)
    ? planParam === "free_trial" && !isTrialAllowed
      ? "annual"
      : planParam
    : savedPlanId && (savedPlanId !== "free_trial" || isTrialAllowed)
    ? savedPlanId
    : validPlanIds.includes(userProfile.subscription?.planId) &&
      (userProfile.subscription?.planId !== "free_trial" || isTrialAllowed)
    ? userProfile.subscription.planId
    : "annual";

  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(initialPlanId);
  const plansVersion = useSubscriptionPlansVersion();
  useEffect(() => { syncSubscriptionPlans(); }, []);

  useEffect(() => {
    if (!checkIsAuthenticated()) {
      const next = `/checkout?plan=${initialPlanId}${isRenewMode ? "&mode=renew" : ""}`;
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  useEffect(() => { saveSelectedPlan(selectedPlanId); }, [selectedPlanId]);
  const [, setPlansTick] = useState(0);
  useEffect(() => {
    Promise.resolve(syncSubscriptionPlans()).catch(() => {});
    const onPlans = () => setPlansTick((n) => n + 1);
    window.addEventListener("plans-updated", onPlans);
    return () => window.removeEventListener("plans-updated", onPlans);
  }, []);

  const [paymentMethod, setPaymentMethod] = useState<string>("");
  const [ewalletPhone, setEwalletPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");

  const [checkoutStep, setCheckoutStep] = useState<"select" | "invoice">("select");

  const [voucherCode, setVoucherCode] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    // Nominal potongan dari quote server, bukan hitungan klien.
    discountAmount: number;
    discount: number;
    type: "percent" | "fixed";
    planId: string;
    // Bonus hari kupon dari quote server, untuk pratinjau masa aktif.
    bonusDays: number;
    priceAtQuote?: number;
    durationAtQuote?: number;
    prorateDiscount?: number;
    serverTotal?: number;
  } | null>(null);
  // Prorata dari quote server (langganan otoritatif), bukan klien.
  const [serverProrateDiscount, setServerProrateDiscount] = useState(0);
  const voucherQuoteSeqRef = useRef(0);
  const invoiceCreateInFlightRef = useRef(false);
  const [voucherChecking, setVoucherChecking] = useState(false);
  const [trialError, setTrialError] = useState("");
  const [voucherError, setVoucherError] = useState("");
  const [voucherSuccess, setVoucherSuccess] = useState("");
  // Kupon terikat paket + harga saat quote. Ganti paket atau harga admin
  // berubah realtime = quote basi: buang diskon + batalkan quote berjalan,
  // jangan tampilkan total lama yang akan ditolak server.
  const prevPlanIdRef = useRef(selectedPlanId);
  useEffect(() => {
    if (prevPlanIdRef.current !== selectedPlanId) {
      prevPlanIdRef.current = selectedPlanId;
      voucherQuoteSeqRef.current += 1;
      setVoucherChecking(false);
      if (appliedVoucher && appliedVoucher.planId !== selectedPlanId) {
        setAppliedVoucher(null);
        setVoucherSuccess("");
        setVoucherError("Paket diganti, periksa kembali kode kupon untuk paket ini.");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlanId]);
  useEffect(() => {
    if (plansVersion === 0 || !appliedVoucher) return;
    const nowPlan = SUBSCRIPTION_PLANS.find((pl) => pl.id === appliedVoucher.planId);
    // Durasi berubah tanpa harga berubah sama berbahayanya: tampilan
    // durasi baru + bonus/total quote lama adalah syarat campuran yang
    // tidak pernah disetujui user maupun server.
    if ((typeof appliedVoucher.priceAtQuote === "number" && nowPlan?.price !== appliedVoucher.priceAtQuote) ||
        (typeof appliedVoucher.durationAtQuote === "number" && nowPlan?.durationDays !== appliedVoucher.durationAtQuote)) {
      setAppliedVoucher(null);
      setVoucherSuccess("");
      setVoucherError("Harga atau durasi paket baru saja berubah, periksa kembali kode kupon.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plansVersion]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [timeLeft, setTimeLeft] = useState(24 * 60 * 60);

  const [duitkuInvoice, setDuitkuInvoice] = useState<DuitkuInvoiceData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [lastCheckedAt, setLastCheckedAt] = useState<string>("");
  const [invoiceStatusState, setInvoiceStatusState] = useState<"PENDING" | "SUCCESS" | "FAILED" | "EXPIRED">("PENDING");

  const rawSelectedPlan: any = (Array.isArray(SUBSCRIPTION_PLANS) ? SUBSCRIPTION_PLANS : []).find((p: any) => p?.id === selectedPlanId)
    || (Array.isArray(SUBSCRIPTION_PLANS) ? SUBSCRIPTION_PLANS[3] : undefined)
    || { id: "annual", name: "Paket 1 Tahun", price: 349000, durationDays: 365 };
  const selectedPlan: any = {
    ...rawSelectedPlan,
    id: validPlanIds.includes(rawSelectedPlan.id) ? rawSelectedPlan.id : "annual",
    name: safeText(rawSelectedPlan.name, "Paket Portal Uang"),
    tagline: safeText(rawSelectedPlan.tagline),
    durationShort: safeText(rawSelectedPlan.durationShort, "1 Tahun"),
    durationLabel: safeText(rawSelectedPlan.durationLabel, "365 Hari"),
    durationDays: safeMoney(rawSelectedPlan.durationDays) || 365,
    price: safeMoney(rawSelectedPlan.price),
    originalPrice: safeMoney(rawSelectedPlan.originalPrice) || undefined,
    badge: safeText(rawSelectedPlan.badge),
    features: Array.isArray(rawSelectedPlan.features)
      ? rawSelectedPlan.features.map((f: any) => safeText(f)).filter(Boolean)
      : [],
  };
  const isTrial = selectedPlan.id === "free_trial";

  const originalPrice = selectedPlan.originalPrice || selectedPlan.price;
  const baseDiscount = selectedPlan.originalPrice ? selectedPlan.originalPrice - selectedPlan.price : 0;

  let extraVoucherDiscount = 0;
  if (appliedVoucher && appliedVoucher.planId === selectedPlan.id && selectedPlan.price > 0) {
    if (appliedVoucher.type === "percent") {
      extraVoucherDiscount = Math.round((selectedPlan.price * appliedVoucher.discount) / 100);
    } else {
      // discountAmount = nominal potongan quote server, dibatasi harga paket.
      extraVoucherDiscount = Math.min(appliedVoucher.discountAmount ?? appliedVoucher.discount, selectedPlan.price);
    }
  }
  const proratedDiscount = serverProrateDiscount;

  // finalTotal/invoicePayableTotal didefinisikan sekali sesudah efek quote
  // di bawah, agar total server (serverTotal) ikut menentukan.
  // Minta quote server saat paket/mode berubah: prorata perpanjangan
  // ditentukan server dari langganan aktif, klien hanya menampilkan.
  useEffect(() => {
    if (isTrial || !userProfile.email) { setServerProrateDiscount(0); return; }
    let cancelled = false;
    fetch("/api/pricing/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...userAuthHeaders() },
      body: JSON.stringify({
        planId: selectedPlanId,
        couponCode: appliedVoucher?.code || "",
        email: userProfile.email,
        renew: isRenewMode,
      }),
    })
      .then((res) => safeParseJson(res))
      .then((rawData) => {
        const data = (rawData && typeof rawData === "object" ? rawData : {}) as any;
        if (cancelled || !data?.success) return;
        setServerProrateDiscount(safeMoney(data.prorateDiscount));
        if (appliedVoucher && (safeMoney(data.discount) !== appliedVoucher.discountAmount
          || safeMoney(data.bonusDays) !== appliedVoucher.bonusDays)) {
          setAppliedVoucher({ ...appliedVoucher,
            discountAmount: safeMoney(data.discount),
            discount: safeMoney(data.discount),
            bonusDays: safeMoney(data.bonusDays),
            prorateDiscount: safeMoney(data.prorateDiscount),
            serverTotal: data.total != null && Number.isFinite(Number(data.total)) ? safeMoney(data.total) : appliedVoucher.serverTotal });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlanId, isRenewMode, isTrial, userProfile.email]);

  // Quote server adalah sumber kebenaran prorata/total (snapshot pembelian,
  // cap stacking, harga admin realtime). Hitung lokal di atas hanya
  // pratinjau sebelum kupon diperiksa; sesudah quote sah, total UI wajib
  // sama persis dengan total server agar tidak kena amount_mismatch.
  const serverQuoteApplied =
    appliedVoucher && appliedVoucher.planId === selectedPlan.id &&
    appliedVoucher.priceAtQuote === selectedPlan.price &&
    typeof appliedVoucher.serverTotal === "number";
  const effectiveProratedDiscount = serverQuoteApplied
    ? Math.max(0, Math.floor(appliedVoucher!.prorateDiscount || 0))
    : proratedDiscount;
  const finalTotal = serverQuoteApplied
    ? Math.max(0, Math.floor(appliedVoucher!.serverTotal!))
    : Math.max(0, selectedPlan.price - extraVoucherDiscount - proratedDiscount);
  const invoicePayableTotal = Number.isFinite(Number(duitkuInvoice?.amount)) && duitkuInvoice?.amount != null ? Math.max(0, Number(duitkuInvoice.amount)) : finalTotal;
  const appliedBonusDays = appliedVoucher && appliedVoucher.planId === selectedPlan.id ? appliedVoucher.bonusDays || 0 : 0;
  const totalDurationDays = selectedPlan.durationDays + appliedBonusDays;

  const [duitkuMethods, setDuitkuMethods] = useState<any[]>([]);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsError, setMethodsError] = useState<string>("");
  const [invoiceError, setInvoiceError] = useState<string>("");
  const [methodsReloadKey, setMethodsReloadKey] = useState(0);
  const [methodsSyncedAt, setMethodsSyncedAt] = useState<string>("");
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [couponError, setCouponError] = useState<string>("");
  const [pendingLockMessage, setPendingLockMessage] = useState<string>("");
  const phoneBoxRef = useRef<HTMLDivElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const invoiceErrorRef = useRef<HTMLDivElement>(null);
  const createInvoiceLockRef = useRef(false);
  const paidFinalizedRef = useRef<string>("");

  const generateQrImage = useCallback(async (qrText?: string) => {
    if (!qrText) {
      setQrDataUrl("");
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(qrText, {
        width: 280,
        margin: 2,
        color: { dark: "#0F172A", light: "#ffffff" },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setQrDataUrl("");
    }
  }, []);

  const finalizedOrdersRef = useRef<Set<string>>(new Set());
  const finalizePaidPlan = useCallback(
    (invData: DuitkuInvoiceData | null | undefined) => {
      if (!invData || typeof invData !== "object") return;
      // Satu invoice = satu aktivasi lokal. Polling 4 detik, efek
      // timeLeft=0, dan hydrate tautan kembali bisa balapan memanggil
      // finalize sebelum isSuccess ter-render. Set (bukan satu string):
      // finalize order B tidak menghapus ingatan order A, jadi polling
      // telat A sesudah B tidak mengaktifkan A lagi. activateUserPlan
      // juga idempoten per invoiceId+registry sebagai lapis kedua.
      const orderId = String(invData.merchantOrderId || "").normalize("NFKC").replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFD]|\uDB40[\uDC00-\uDC7F]|\uDB40[\uDD00-\uDDEF]/g, "").trim();
      if (!orderId) return;
      // Status terminal negatif menang atas isPaid yang kontradiksi:
      // invoice FAILED/EXPIRED/CANCELLED tidak pernah mengaktifkan.
      const txStatus = normalizeTxStatus(invData.status);
      if (isTerminalNegativeStatus(invData.status)) {
        setInvoiceStatusState(txStatus === "EXPIRED" || txStatus === "EXPIRE" ? "EXPIRED" : "FAILED");
        return;
      }
      if (finalizedOrdersRef.current.has(invoiceIdKey(orderId)) || paidFinalizedRef.current === invoiceIdKey(orderId)) {
        setInvoiceStatusState("SUCCESS"); setIsSuccess(true);
        return;
      }
      // Invoice milik email lain (tautan kembali dibagikan/dibuka akun
      // lain di browser sama) tidak mengaktifkan paket untuk akun ini.
      const txEmailRaw = String(invData.email || invData.userEmail || invData.customerEmail || "");
      const txEmail = canonicalEmailKey(txEmailRaw);
      const profileEmail = canonicalEmailKey(userProfile.email || "");
      if (!profileEmail) {
        // Aktivasi anonim tercatat di registry email kosong; sesudah
        // login invoice lama yang sama bisa menumpuk masa aktif lagi.
        setInvoiceError("Masuk dulu dengan email pemilik tagihan agar paketnya aktif di akun yang benar.");
        setCheckoutStep("select");
        return;
      }
      // Email transaksi yang hadir tetapi rusak bentuknya bukan
      // "tanpa email": tidak boleh lolos gerbang pemilik.
      if (txEmailRaw.trim() && txEmail !== profileEmail) {
        setInvoiceError("Tagihan ini terdaftar untuk email lain, jadi paketnya tidak diaktifkan di akun ini. Masuk dengan email pemilik tagihan untuk melihat masa aktifnya.");
        setCheckoutStep("select");
        return;
      }
      const methodLabel = safeText(invData.paymentMethodName)
        || safeText(duitkuMethods.find((m: any) => m.paymentMethod === (invData.paymentMethod || paymentMethod))?.paymentName)
        || "Pembayaran Aman Portal Uang";
      // Nominal transaksi korup (NaN/negatif/string) tidak masuk
      // aktivasi; jatuh ke total yang ditampilkan ke user.
      const rawAmount = strictQuoteInt(invData.amount);
      const paidAmount = rawAmount !== null && rawAmount >= 0 ? rawAmount : finalTotal;
      // Paket dari invoice itu sendiri menang, tetapi invoice berbayar
      // tidak pernah paket trial: planId free_trial dari transaksi
      // korup akan memberi 24 jam untuk pembayaran penuh.
      const paidPlanId = validPlanIds.includes(invData.planId as SubscriptionPlanId) &&
          invData.planId !== "free_trial"
        ? (invData.planId as SubscriptionPlanId)
        : selectedPlan.id !== "free_trial" ? selectedPlan.id : "monthly";
      const paidBonusDays = strictQuoteInt(invData.bonusDays) ?? 0;
      const paidDurationDays = strictQuoteInt(invData.planDurationDays);
      try {
        activateUserPlan(paidPlanId, methodLabel, paidAmount, orderId, {
          bonusDays: paidBonusDays >= 0 && paidBonusDays <= 3650 ? paidBonusDays : 0,
          planDurationDays: paidDurationDays !== null && paidDurationDays >= 1 && paidDurationDays <= 3650
            ? paidDurationDays : undefined,
        });
      } catch { return; /* belum ditandai final: polling berikutnya retry */ }
      // Ditandai sesudah aktivasi berhasil: aktivasi yang melempar
      // (mis. localStorage penuh) masih bisa di-retry polling, tidak
      // terkunci sebagai SUCCESS tanpa masa aktif. activateUserPlan
      // sinkron + idempoten registry, jadi tidak ada celah balapan.
      finalizedOrdersRef.current.add(invoiceIdKey(orderId));
      paidFinalizedRef.current = invoiceIdKey(orderId);
      // Samakan salinan lokal dengan masa berlaku otoritatif server
      // (aktivasi hanya terjadi sesudah callback/status pembayaran sah).
      try { syncUserSubscriptionFromServer(userProfile.email).catch(() => {}); } catch { /* ignore sync failure */ }
      setInvoiceStatusState("SUCCESS");
      setIsSuccess(true);
    },
    [duitkuMethods, paymentMethod, finalTotal, selectedPlan.id, userProfile.email]
  );

  const hydrateInvoiceFromTx = useCallback(
    async (tx: any, lockNotice?: string) => {
      if (!tx || typeof tx !== "object" || Array.isArray(tx)) return null;
      if (tx.planId && validPlanIds.includes(tx.planId)) {
        setSelectedPlanId(tx.planId);
      }
      if (tx.paymentMethod) {
        setPaymentMethod(safeText(tx.paymentMethod).toUpperCase());
      }
      const restoredType = inferPaymentType(tx.paymentMethod, tx.paymentType, tx.paymentMethodName);
      const restored: DuitkuInvoiceData = {
        merchantOrderId: safeText(tx.merchantOrderId),
        reference: safeText(tx.reference),
        amount: Number.isFinite(Number(tx.amount)) && tx.amount != null ? Number(tx.amount) : undefined,
        vaNumber: safeText(tx.vaNumber) || undefined,
        paymentCode: safeText(tx.paymentCode) || undefined,
        qrString: safeText(tx.qrString) || undefined,
        paymentUrl: safePaymentUrl(tx.paymentUrl) || undefined,
        paymentMethod: safeText(tx.paymentMethod).toUpperCase(),
        paymentMethodName: safeText(tx.paymentMethodName),
        paymentType: restoredType,
        status: safeInvoiceStatus(tx.status),
        expiresAt: safeText(tx.expiresAt) || undefined,
        createdAt: safeText(tx.createdAt) || undefined,
        planId: safeText(tx.planId) || undefined,
        email: safeText(tx.email || tx.userEmail || tx.customerEmail) || undefined,
        bonusDays: strictQuoteInt(tx.bonusDays) ?? undefined,
        planDurationDays: strictQuoteInt(tx.planDurationDays) ?? undefined,
      };
      setDuitkuInvoice(restored);
      setTimeLeft(computeRemainingSeconds(tx.expiresAt, restoredType));
      setInvoiceStatusState(safeInvoiceStatus(tx.status));
      setCheckoutStep("invoice");
      if (lockNotice) {
        setPendingLockMessage(lockNotice);
      }
      setLastCheckedAt(
        new Date().toLocaleTimeString(numLocale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
      await generateQrImage(safeText(tx.qrString) || undefined);
      return restored;
    },
    [generateQrImage]
  );

  useEffect(() => {
    let isMounted = true;
    const initPendingOrReturnOrder = async () => {
      if (returnOrderId) {
        setInvoiceLoading(true);
        setCheckoutStep("invoice");
        try {
          const res = await fetch(`/api/payment/duitku/check-status/${encodeURIComponent(returnOrderId)}`, {
            cache: "no-store",
            headers: { ...userAuthHeaders() },
          });
          const data = ((await safeParseJson(res)) ?? {}) as any;
          if (!isMounted) return;
          if (data.success && data.transaction) {
            const restored = await hydrateInvoiceFromTx(data.transaction);
            if (data.isPaid) {
              finalizePaidPlan(restored);
            }
          } else {
            setCheckoutStep("select");
            setInvoiceError(mapCheckoutError(res.status, data));
          }
        } catch {
          if (isMounted) {
            setCheckoutStep("select");
            setInvoiceError("Gagal memuat detail tagihan pembayaran.");
          }
        } finally {
          if (isMounted) setInvoiceLoading(false);
        }
        return;
      }

      const userEmail = String(userProfile.email || "").trim();
      if (!userEmail) return;
      try {
        const res = await fetch(
          `/api/payment/duitku/active-pending?email=${encodeURIComponent(userEmail)}&_t=${Date.now()}`,
          { cache: "no-store", headers: { ...userAuthHeaders() } }
        );
        const data = ((await safeParseJson(res)) ?? {}) as any;
        if (!isMounted) return;
        if (data.success && data.hasPending && data.pendingInvoice) {
          await hydrateInvoiceFromTx(
            data.pendingInvoice,
            "Kamu masih memiliki tagihan yang menunggu pembayaran. Selesaikan tagihan ini terlebih dahulu atau tunggu hingga masa berlakunya habis sebelum membuat tagihan baru."
          );
        }
      } catch {
        // Ignore network failure during precheck
      }
    };

    initPendingOrReturnOrder();
    return () => {
      isMounted = false;
    };
  }, [returnOrderId, userProfile.email]);

  useEffect(() => {
    if (isTrial || finalTotal <= 0) {
      setMethodsLoading(false);
      return;
    }
    let isMounted = true;
    setMethodsLoading(true);
    setMethodsError("");
    fetch(`/api/payment/duitku/methods?amount=${finalTotal || 10000}&_t=${Date.now()}`, {
      cache: "no-store",
    })
      .then((res) => safeParseJson(res))
      .then((rawData) => {
        const data = (rawData && typeof rawData === "object" ? rawData : {}) as any;
        if (!isMounted) return;
        if (data.success && Array.isArray(data.methods)) {
          const normalizedMethods = data.methods
            .filter((m: any) => m && typeof m === "object" && !Array.isArray(m) && safeText(m.paymentMethod).trim())
            .map((m: any) => ({
              ...m,
              paymentMethod: safeText(m.paymentMethod).trim().toUpperCase(),
              paymentName: safeText(m.paymentName || m.name),
              totalFee: safeMoney(m.totalFee),
            }));
          setDuitkuMethods(normalizedMethods);
          setMethodsSyncedAt(
            new Date().toLocaleTimeString(numLocale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          );
          if (normalizedMethods.length === 0) {
            setMethodsError(
              safeErrorText(data.warning, "Belum ada metode pembayaran yang aktif, atau semua kanal pembayaran sedang dalam pemeliharaan.")
            );
          }
        } else {
          setDuitkuMethods([]);
          setMethodsError(safeErrorText(data?.error || data?.message, "Metode pembayaran tidak tersedia saat ini."));
        }
      })
      .catch(() => {
        if (isMounted) {
          setDuitkuMethods([]);
          setMethodsError("Gagal terhubung ke server pembayaran.");
        }
      })
      .finally(() => {
        if (isMounted) setMethodsLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [finalTotal, isTrial, methodsReloadKey]);

  useEffect(() => {
    if (isTrial || finalTotal <= 0 || checkoutStep !== "select") return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        setMethodsReloadKey((k) => k + 1);
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [isTrial, finalTotal, checkoutStep]);

  useEffect(() => {
    if (invoiceError) invoiceErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [invoiceError]);

  const createInvoiceForMethod = async (methodCode: string) => {
    // Dobel klik / klik dua metode beruntun: satu proses saja, respons
    // lambat metode pertama tidak boleh menimpa invoice metode kedua.
    if (isTrial || finalTotal <= 0 || invoiceLoading || invoiceCreateInFlightRef.current || createInvoiceLockRef.current) return;
    invoiceCreateInFlightRef.current = true;
    createInvoiceLockRef.current = true;
    try {
      await createInvoiceForMethodInner(methodCode);
    } finally {
      invoiceCreateInFlightRef.current = false;
      createInvoiceLockRef.current = false;
    }
  };

  const createInvoiceForMethodInner = async (methodCode: string) => {

    const normalizedPhone = normalizePhoneClient(ewalletPhone);
    if ((methodCode === "OV" || methodCode === "OL") && !normalizedPhone) {
      setPaymentMethod(methodCode);
      setPhoneError("Masukkan nomor ponsel Indonesia yang terdaftar di akun OVO milikmu. Nomor contoh atau dummy tidak dapat digunakan.");
      setTimeout(() => {
        phoneBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); phoneInputRef.current?.focus({ preventScroll: true });
      }, 60);
      createInvoiceLockRef.current = false;
      return;
    }

    setPhoneError("");
    setInvoiceError("");
    setPaymentMethod(methodCode);
    setCheckoutStep("invoice");
    setInvoiceLoading(true);
    setDuitkuInvoice(null);
    setQrDataUrl("");
    setInvoiceStatusState("PENDING");

    // Revalidasi quote tepat sebelum invoice dibuat: harga admin/prorata
    // bisa berubah sesudah halaman tampil (atau prorata lokal beda dari
    // snapshot server walau tanpa kupon). Total server beda dari yang
    // dilihat user = berhenti dan minta periksa ulang, jangan buat
    // invoice bertotal lain. Quote gagal jaringan/5xx tidak memblokir:
    // server create-invoice tetap penjaga akhir drift.
    try {
      const qRes = await fetchWithTimeout("/api/pricing/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...userAuthHeaders() },
        body: JSON.stringify({
          planId: selectedPlan.id,
          couponCode: appliedVoucher && appliedVoucher.planId === selectedPlan.id ? appliedVoucher.code : "",
          email: userProfile.email,
          renew: isRenewMode,
        }),
      }, 8000);
      const qData = await safeParseJson(qRes);
      if (qData?.success) {
        const voucherForPlan = appliedVoucher && appliedVoucher.planId === selectedPlan.id ? appliedVoucher : null;
        if (!quoteMatchesDisplay(qData, {
          planId: selectedPlan.id,
          price: selectedPlan.price,
          total: finalTotal,
          discount: voucherForPlan ? voucherForPlan.discount : 0,
          prorateDiscount: effectiveProratedDiscount,
          bonusDays: voucherForPlan?.bonusDays || 0,
          durationDays: selectedPlan.durationDays,
        })) {
          void syncSubscriptionPlans();
          setCheckoutStep("select");
          setInvoiceLoading(false);
          setInvoiceError("Harga, potongan, bonus, atau durasi paket baru saja berubah. Periksa kembali rincian tagihan, lalu pilih metode pembayaran lagi.");
          return;
        }
      } else if (qRes.status >= 400 && qRes.status < 500 && qRes.status !== 429 && qRes.status !== 408) {
        // 4xx bukan hanya kupon: paket habis/nonaktif atau akun ditolak
        // juga tidak boleh lanjut membuat invoice. 429/408 dikecualikan
        // (pembatas quote saja; server create-invoice penjaga akhir).
        if (appliedVoucher) {
          setAppliedVoucher(null);
          setVoucherSuccess("");
        }
        setCheckoutStep("select");
        setInvoiceLoading(false);
        setInvoiceError(mapCheckoutError(qRes.status, qData, "Paket atau kode kupon tidak lagi berlaku. Periksa kembali total tagihan."));
        return;
      }
    } catch {
      // lanjut: penjaga akhir di server create-invoice
    }

    try {
      const selectedMethodObj = duitkuMethods.find((m: any) => m.paymentMethod === methodCode);
      const res = await fetchWithTimeout("/api/payment/duitku/create-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...userAuthHeaders() },
        body: JSON.stringify({
          planId: selectedPlan.id,
          renew: isRenewMode,
          planName: selectedPlan.name,
          amount: finalTotal,
          voucherCode: appliedVoucher && appliedVoucher.planId === selectedPlan.id ? appliedVoucher.code : '',
          paymentMethod: methodCode,
          paymentMethodName: selectedMethodObj?.paymentName,
          email: userProfile.email || "user@portaluang.id",
          customerName: userProfile.name || "Pengguna Portal Uang",
          ...(normalizedPhone ? { phoneNumber: normalizedPhone } : {}),
          affiliateCode: (() => { try { return localStorage.getItem('pu_affiliate_ref') || ''; } catch { return ''; } })(),
        }),
      }, 30000);

      const data = ((await safeParseJson(res)) ?? {}) as any;
      const createdAmount = Math.floor(Number(data?.amount ?? finalTotal));
      if (data?.success && (!String(data.merchantOrderId || "").trim() || !Number.isFinite(createdAmount) || createdAmount < 0)) {
        // Sukses tanpa nomor tagihan/nominal sah: status belum pasti,
        // jangan tampilkan halaman tagihan kosong yang tidak bisa
        // dipolling. Tagihan aktif (bila benar terbuat) akan muncul
        // lewat pengunci tagihan pending saat halaman dimuat ulang.
        setDuitkuInvoice(null);
        setQrDataUrl("");
        setCheckoutStep("select");
        setInvoiceError("Server mengembalikan tagihan yang tidak lengkap. Muat ulang halaman untuk melihat tagihan aktifmu sebelum mencoba lagi.");
      } else if (data?.success) {
        setPendingLockMessage("");
        const createdType = inferPaymentType(data.paymentMethod || methodCode, data.paymentType, data.paymentMethodName || selectedMethodObj?.paymentName);
        const created: DuitkuInvoiceData = {
          merchantOrderId: safeText(data.merchantOrderId),
          reference: safeText(data.reference),
          amount: createdAmount,
          vaNumber: safeText(data.vaNumber) || undefined,
          paymentCode: safeText(data.paymentCode) || undefined,
          qrString: safeText(data.qrString) || undefined,
          paymentUrl: safePaymentUrl(data.paymentUrl) || undefined,
          paymentMethod: safeText(data.paymentMethod || methodCode).toUpperCase(),
          paymentMethodName: safeText(data.paymentMethodName || selectedMethodObj?.paymentName),
          paymentType: createdType,
          status: "PENDING",
          expiresAt: safeText(data.expiresAt) || undefined,
          createdAt: new Date().toISOString(),
          planId: data.planId || selectedPlan.id,
          bonusDays: strictQuoteInt(data.bonusDays) ??
            (appliedVoucher && appliedVoucher.planId === selectedPlan.id ? appliedVoucher.bonusDays || 0 : 0),
          planDurationDays: strictQuoteInt(data.planDurationDays) ?? selectedPlan.durationDays,
        };
        setDuitkuInvoice(created);
        if (typeof created.amount === "number" && created.amount !== finalTotal) {
          setPendingLockMessage(
            `Nominal tagihan dari server Rp ${created.amount.toLocaleString("id-ID")} berbeda dari total yang tampil sebelumnya. Bayar sesuai nominal tagihan ini, atau tunggu tagihan kedaluwarsa bila tidak sesuai.`
          );
        }
        setTimeLeft(computeRemainingSeconds(data.expiresAt, createdType));
        setLastCheckedAt(
          new Date().toLocaleTimeString(numLocale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
        );
        await generateQrImage(safeText(data.qrString) || undefined);
      } else if (data.code === "PENDING_INVOICE_EXISTS" && data.pendingInvoice) {
        await hydrateInvoiceFromTx(
          data.pendingInvoice,
          safeErrorText(data.error, "Kamu masih memiliki tagihan aktif yang belum dibayar. Selesaikan pembayaran atau tunggu hingga tagihan kedaluwarsa sebelum membuat tagihan baru.")
        );
      } else {
        setDuitkuInvoice(null);
        setQrDataUrl("");
        setCheckoutStep("select");
        setInvoiceError(mapCheckoutError(res.status, data));
        if (data.refreshMethods) {
          setPaymentMethod("");
          setMethodsReloadKey((k) => k + 1);
        }
      }
    } catch (err: any) {
      setDuitkuInvoice(null);
      setQrDataUrl("");
      setCheckoutStep("select");
      setInvoiceError(
        err?.name === "AbortError"
          ? "Pembuatan tagihan melewati batas waktu, statusnya belum pasti. Muat ulang halaman: tagihan yang sudah terbuat akan tampil sebagai tagihan aktif, jangan membuat tagihan dobel."
          : "Terjadi kesalahan jaringan saat membuat tagihan."
      );
    } finally {
      createInvoiceLockRef.current = false;
      setInvoiceLoading(false);
    }
  };

  useEffect(() => {
    if (
      isTrial ||
      isSuccess ||
      checkoutStep !== "invoice" ||
      !duitkuInvoice?.merchantOrderId ||
      invoiceStatusState === "EXPIRED" ||
      invoiceStatusState === "FAILED"
    ) {
      return;
    }

    let isMounted = true;
    const orderId = duitkuInvoice.merchantOrderId;

    const pollStatus = async () => {
      try {
        const res = await fetch(`/api/payment/duitku/check-status/${encodeURIComponent(orderId)}`, { headers: { ...userAuthHeaders() } });
        const data = ((await safeParseJson(res)) ?? {}) as any;
        if (!isMounted) return;
        setLastCheckedAt(
          new Date().toLocaleTimeString(numLocale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
        );

        if (data.success && data.isPaid && !isTerminalNegativeStatus(data.transaction?.status)) {
          finalizePaidPlan({ ...duitkuInvoice, ...(data.transaction || {}), merchantOrderId: orderId });
        } else if (data.success && data.transaction?.status === "EXPIRED") {
          setInvoiceStatusState("EXPIRED");
        } else if (data.success && data.transaction?.status === "FAILED") {
          setInvoiceStatusState("FAILED");
        }
      } catch {
        // Silent retry on next poll interval
      }
    };

    const interval = setInterval(pollStatus, 4000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isTrial, isSuccess, checkoutStep, duitkuInvoice, invoiceStatusState, finalizePaidPlan]);

  useEffect(() => {
    if (planParam && validPlanIds.includes(planParam) && checkoutStep === "select") {
      if (planParam === "free_trial" && !isTrialAllowed) {
        setSelectedPlanId("annual");
      } else {
        setSelectedPlanId(planParam);
      }
    }
  }, [planParam, isTrialAllowed, checkoutStep]);

  useEffect(() => {
    if (isTrial) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [isTrial]);

  useEffect(() => {
    if (
      checkoutStep === "invoice" &&
      invoiceStatusState === "PENDING" &&
      duitkuInvoice?.merchantOrderId &&
      timeLeft === 0
    ) {
      fetch(`/api/payment/duitku/check-status/${encodeURIComponent(duitkuInvoice.merchantOrderId)}`, {
        cache: "no-store",
        headers: { ...userAuthHeaders() },
      })
        .then((res) => safeParseJson(res))
        .then((rawData) => {
          const data = (rawData && typeof rawData === "object" ? rawData : {}) as any;
          if (data.success && data.isPaid && !isTerminalNegativeStatus(data.transaction?.status)) {
            finalizePaidPlan({ ...duitkuInvoice, ...(data.transaction || {}), merchantOrderId: duitkuInvoice.merchantOrderId });
          } else if (data.success && data.transaction?.status === "EXPIRED") {
            setInvoiceStatusState("EXPIRED");
            setPendingLockMessage("");
          }
        })
        .catch(() => {});
      const retry = setInterval(() => {
        fetch(`/api/payment/duitku/check-status/${encodeURIComponent(duitkuInvoice.merchantOrderId)}`, {
          cache: "no-store",
          headers: { ...userAuthHeaders() },
        })
          .then((res) => safeParseJson(res))
          .then((rawData) => {
        const data = (rawData && typeof rawData === "object" ? rawData : {}) as any;
            if (data.success && data.isPaid) finalizePaidPlan(duitkuInvoice);
            else if (data.success && (data.transaction?.status === "EXPIRED" || data.transaction?.status === "FAILED")) {
              setInvoiceStatusState(data.transaction.status);
              setPendingLockMessage("");
            }
          })
          .catch(() => {});
      }, 15000);
      return () => clearInterval(retry);
    }
  }, [checkoutStep, invoiceStatusState, duitkuInvoice, timeLeft, finalizePaidPlan]);

  const formatTimer = (seconds: number) => {
    seconds = Number.isFinite(Number(seconds)) ? Math.max(0, Math.floor(Number(seconds))) : 0;
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const handleApplyVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (voucherChecking) return;
    setVoucherError("");
    setVoucherSuccess("");

    if (isTrial) {
      setVoucherError("Kupon tidak diperlukan untuk paket Uji Coba Gratis (Rp 0).");
      return;
    }
    const cleanCode = voucherCode.trim().toUpperCase();
    if (!cleanCode) {
      setVoucherError("Masukkan kode kupon dulu.");
      return;
    }
    // Validasi kupon hanya di server (kupon admin di Supabase).
    // Tidak ada daftar kupon di klien.
    // Cermin aturan server: simbol tidak diam-diam dibuang/diabaikan
    // (HEMAT.20 bukan HEMAT20, !!! bukan tanpa kupon harga penuh).
    if (!/^[A-Z0-9_-]{1,64}$/.test(cleanCode)) {
      setAppliedVoucher(null);
      setVoucherError("Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi.");
      return;
    }
    // Kupon hanya sah bila server (admin/Supabase) mengatakannya lewat
    // quote: tidak ada kode seed hardcoded di klien, jadi kupon yang
    // dimatikan/dihapus admin tidak bisa tetap memberi diskon di UI.
    const seq = ++voucherQuoteSeqRef.current;
    const planAtQuote = selectedPlan;
    setVoucherChecking(true);
    try {
      const res = await fetchWithTimeout("/api/pricing/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...userAuthHeaders() },
        body: JSON.stringify({
          planId: selectedPlan.id,
          couponCode: cleanCode,
          email: userProfile.email,
          renew: isRenewMode,
        }),
      }, 15000);
      const data = ((await safeParseJson(res)) ?? {}) as any;
      if (seq !== voucherQuoteSeqRef.current) return; // respons basi (ganti paket/kode)
      if (!data?.success) {
        setAppliedVoucher(null);
        setVoucherError(safeErrorText(data?.error, "Kode kupon tidak valid. Periksa kembali kodenya, lalu coba lagi."));
        return;
      }
      const serverPrice = strictQuoteInt(data.price);
      const discount = strictQuoteInt(data.discount);
      const bonusDays = strictQuoteInt(data.bonusDays);
      const prorateDiscount = strictQuoteInt(data.prorateDiscount);
      const serverTotal = strictQuoteInt(data.total);
      const serverTotalDuration = strictQuoteInt(data.totalDurationDays);
      // Konsistensi aritmetika quote: total wajib = harga - diskon -
      // prorata (lantai 0). Respons korup/parsial tidak dipasang sebagai
      // total UI yang pasti ditolak server saat buat invoice.
      if (serverPrice === null || discount === null || bonusDays === null || prorateDiscount === null ||
          serverTotal === null || serverTotalDuration === null ||
          discount < 0 || discount > planAtQuote.price || prorateDiscount < 0 || prorateDiscount > planAtQuote.price ||
          bonusDays < 0 || bonusDays > 3650 ||
          serverTotal !== Math.max(0, serverPrice - discount - prorateDiscount)) {
        setAppliedVoucher(null);
        setVoucherError("Harga paket baru saja berubah. Tunggu sebentar lalu periksa kembali kode kupon.");
        return;
      }
      // Harga server beda dari yang tampil = sync realtime belum sampai;
      // jangan pasang diskon atas harga basi.
      const serverDuration = strictQuoteInt(data.planDurationDays);
      if (String(data.planId || "") !== planAtQuote.id ||
          serverDuration !== planAtQuote.durationDays ||
          serverTotalDuration !== planAtQuote.durationDays + bonusDays ||
          serverPrice !== planAtQuote.price || serverTotal < 0) {
        setAppliedVoucher(null);
        void syncSubscriptionPlans();
        setVoucherError("Harga paket baru saja berubah. Tunggu sebentar lalu periksa kembali kode kupon.");
        return;
      }
      if (discount === 0 && bonusDays === 0) {
        setAppliedVoucher(null);
        setVoucherError("Kode kupon tidak memberi potongan atau bonus untuk paket ini.");
        return;
      }
      setAppliedVoucher({ code: cleanCode, discountAmount: discount, discount, type: "fixed", planId: planAtQuote.id, bonusDays, priceAtQuote: serverPrice, durationAtQuote: serverDuration, prorateDiscount, serverTotal });
      setServerProrateDiscount(prorateDiscount);
      const remainingRaw = data.coupon?.remaining;
      const remaining = Number.isFinite(Number(remainingRaw)) && remainingRaw != null ? Number(remainingRaw) : null;
      setVoucherSuccess((
        bonusDays > 0 && discount > 0
          ? `Kupon berhasil digunakan! Potongan Rp ${discount.toLocaleString(numLocale)} + bonus ${bonusDays} hari diterapkan.`
          : bonusDays > 0
          ? `Kupon berhasil digunakan! Bonus ${bonusDays} hari diterapkan.`
          : `Kupon berhasil digunakan! Potongan Rp ${discount.toLocaleString(numLocale)} diterapkan.`)
        + (remaining === null ? "" : ` Sisa kupon: ${remaining}.`)
      );
    } catch {
      if (seq === voucherQuoteSeqRef.current)
        setVoucherError("Terjadi kesalahan jaringan saat memeriksa kupon.");
    } finally {
      if (seq === voucherQuoteSeqRef.current) setVoucherChecking(false);
    }
  };

  const copyToClipboard = async (text: string, fieldName: string) => {
    text = safeText(text);
    if (!text) { setInvoiceError("Teks tagihan belum tersedia untuk disalin."); return; }
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      document.body.removeChild(ta);
    }
    if (!ok) { setInvoiceError("Gagal menyalin otomatis. Salin manual teks yang tampil di tagihan."); return; }
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2500);
  };

  const handleActivateFreeTrial = async () => {
    if (!isTrial || !isTrialAllowed || isProcessing) return;
    setTrialError("");
    setInvoiceError("");
    setIsProcessing(true);
    setProcessingStep("Mengaktifkan uji coba gratis 24 jam di server...");
    try {
      // Trial sekali per email diputuskan server; klien tidak lagi
      // mengaktifkan sendiri lewat setTimeout + nomor invoice karangan.
      const res = await fetchWithTimeout("/api/user/trial/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...userAuthHeaders() },
        body: JSON.stringify({ email: userProfile.email, name: userProfile.name, city: userProfile.city }),
      }, 30000);
      const data = ((await safeParseJson(res)) ?? {}) as any;
      if (!data?.success) {
        setTrialError(safeErrorText(data?.error, "Uji coba gratis belum bisa diaktifkan. Coba lagi sebentar."));
        if (data?.code === "trial_already_used") setSelectedPlanId("annual");
        return;
      }
      const trialExpiryMs = Date.parse(data.subscription?.expiresAt || data.expiresAt || "");
      if (!Number.isFinite(trialExpiryMs) || trialExpiryMs <= Date.now()) {
        setTrialError("Masa uji coba gratis untuk email ini sudah berakhir atau belum terkonfirmasi server. Periksa dashboard, atau pilih paket berbayar untuk melanjutkan.");
        return;
      }
      const trialInv = safeText(data.subscription?.invoiceId).trim() || `UJI-COBA-${canonicalEmailKey(userProfile.email)}-${trialExpiryMs}`;
      setDuitkuInvoice({ merchantOrderId: trialInv, paymentMethodName: "Uji Coba Gratis (Rp 0)", amount: 0 });
      activateUserPlan("free_trial", "Uji Coba Gratis (Rp 0)", 0, trialInv, {
        expiresAt: data.subscription?.expiresAt || data.expiresAt,
      });
      // Salinan lokal disamakan dengan langganan otoritatif server
      // (sesudah aktivasi agar registry anti-restack tetap tercatat).
      try { applyServerSubscription(data.subscription); } catch { /* aktivasi lokal sudah tercatat */ }
      setIsSuccess(true);
    } catch {
      setTrialError("Terjadi kesalahan jaringan saat mengaktifkan uji coba gratis.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleActivateFreeCoupon = async () => {
    if (isTrial || finalTotal > 0 || isProcessing || !appliedVoucher || appliedVoucher.planId !== selectedPlan.id) return;
    setCouponError("");
    setIsProcessing(true);
    setProcessingStep(`Mengaktifkan ${selectedPlan.name} dengan kupon ${appliedVoucher.code}...`);
    try {
      // Revalidasi quote seperti jalur berbayar: kupon bisa diturunkan
      // dari 100% / bonus-durasi berubah sesudah tampil, total UI Rp0
      // tidak boleh mengaktifkan paket atas syarat lama.
      try {
        const qRes = await fetchWithTimeout("/api/pricing/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...userAuthHeaders() },
          body: JSON.stringify({ planId: selectedPlan.id, couponCode: appliedVoucher.code, email: userProfile.email, renew: isRenewMode }),
        }, 8000);
        const qData = await safeParseJson(qRes);
        if (qData?.success && !quoteMatchesDisplay(qData, {
          planId: selectedPlan.id, price: selectedPlan.price, total: 0,
          discount: appliedVoucher.discount, prorateDiscount: effectiveProratedDiscount,
          bonusDays: appliedVoucher.bonusDays || 0, durationDays: selectedPlan.durationDays,
        })) {
          void syncSubscriptionPlans();
          setCouponError("Syarat kupon atau paket baru saja berubah. Periksa kembali kode kupon sebelum mengaktifkan.");
          return;
        }
        if (!qData?.success && qRes.status >= 400 && qRes.status < 500 && qRes.status !== 429 && qRes.status !== 408) {
          setAppliedVoucher(null);
          setVoucherSuccess("");
          setCouponError(qData?.error || "Kode kupon tidak lagi berlaku.");
          return;
        }
      } catch { /* jaringan/timeout: server aktivasi penjaga akhir */ }
      const res = await fetchWithTimeout("/api/payment/duitku/activate-free-coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...userAuthHeaders() },
        body: JSON.stringify({
          planId: selectedPlan.id,
          planName: selectedPlan.name,
          voucherCode: appliedVoucher.code,
          email: userProfile.email || "user@portaluang.id",
          customerName: userProfile.name || "Pengguna Portal Uang",
          userId: userProfile.email,
        }),
      }, 30000);
      const data = ((await safeParseJson(res)) ?? {}) as any;
      const freeExpiryMs = Date.parse(data?.subscription?.expiresAt || data?.expiresAt || "");
      const freeAmount = Number(data?.amount ?? data?.total ?? 0);
      if (data?.success && (!Number.isFinite(freeExpiryMs) || freeExpiryMs <= Date.now() || !Number.isFinite(freeAmount) || freeAmount > 0)) {
        setCouponError("Aktivasi kupon belum terkonfirmasi sebagai paket gratis yang masih aktif. Periksa dashboard sebelum mencoba lagi, atau hubungi dukungan lewat halaman kontak.");
      } else if (data?.success) {
        // Bonus/durasi dari respons server bila dikirim (wajib utuh),
        // fallback quote hanya bila field benar-benar absen. Nilai
        // korup tidak disamarkan jadi bonus quote: expiry server tetap
        // otoritatif, durationDays lokal tidak melebihkan janji.
        const serverBonus = data.bonusDays === undefined || data.bonusDays === null
          ? (appliedVoucher.bonusDays || 0)
          : (() => { const b = strictQuoteInt(data.bonusDays); return b !== null && b >= 0 && b <= 3650 ? b : 0; })();
        const serverDuration = data.planDurationDays === undefined || data.planDurationDays === null
          ? selectedPlan.durationDays
          : (() => { const d = strictQuoteInt(data.planDurationDays); return d !== null && d >= 1 && d <= 3650 ? d : undefined; })();
        setDuitkuInvoice({
          merchantOrderId: safeText(data.merchantOrderId).trim() || `SRV-${selectedPlan.id}-${canonicalEmailKey(userProfile.email)}-${freeExpiryMs}`,
          paymentMethodName: safeText(data.paymentMethodName) || `Kupon Promo (${appliedVoucher.code})`,
          amount: 0,
          bonusDays: serverBonus,
          planDurationDays: serverDuration,
          planId: selectedPlan.id,
        });
        // Aktivasi dulu (registry anti-restack + expiry/bonus/durasi
        // snapshot server), lalu salinan lokal disamakan ke langganan
        // otoritatif server; bila tidak ada, sinkronkan dari server.
        activateUserPlan(
          selectedPlan.id,
          safeText(data.paymentMethodName) || `Kupon ${appliedVoucher.code}`,
          0,
          safeText(data.merchantOrderId).trim() || undefined,
          {
            expiresAt: data.subscription?.expiresAt || data.expiresAt,
            bonusDays: serverBonus,
            planDurationDays: serverDuration,
          }
        );
        if (!applyServerSubscription(data.subscription)) {
          syncUserSubscriptionFromServer(userProfile.email).catch(() => {});
        }
        setIsSuccess(true);
      } else if (data.code === "PENDING_INVOICE_EXISTS" && data.pendingInvoice) {
        await hydrateInvoiceFromTx(
          data.pendingInvoice,
          safeErrorText(data.error, "Kamu masih memiliki tagihan aktif yang belum dibayar.")
        );
      } else {
        setCouponError(safeErrorText(data?.error, "Terjadi kendala pembayaran. Coba lagi."));
      }
    } catch {
      setCouponError("Terjadi kesalahan jaringan saat mengaktifkan kupon.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleBackToMethods = () => {
    if (invoiceStatusState === "PENDING" && duitkuInvoice?.merchantOrderId) {
      return;
    }
    setCheckoutStep("select");
    setDuitkuInvoice(null);
    setQrDataUrl("");
    setInvoiceError("");
    setPendingLockMessage("");
    setInvoiceStatusState("PENDING");
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !duitkuInvoice?.merchantOrderId) return;
    const a = document.createElement("a");
    a.href = qrDataUrl;
    a.download = `QRIS_${duitkuInvoice.merchantOrderId}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const calculatedExpiry = (() => {
    const renewFrom = isRenewMode && userProfile.subscription?.status === "active"
      ? userProfile.subscription.expiresAt : undefined;
    const base = calculateSubscriptionExpiration(selectedPlan.id, new Date(), renewFrom);
    // Estimasi sukses memakai snapshot invoice (durasi+bonus yang
    // dibayar), bukan durasi paket hari ini; bonus korup tidak dicap
    // diam-diam jadi 3650 hari di tampilan.
    const snapDur = strictQuoteInt(duitkuInvoice?.planDurationDays);
    const baseMs = snapDur !== null && snapDur >= 1 && snapDur <= 3650 && selectedPlan.id !== "free_trial"
      ? Math.max(Date.now(), renewFrom ? new Date(renewFrom).getTime() : 0) + snapDur * 24 * 60 * 60 * 1000
      : base.expiresAt.getTime();
    const rawBonus = duitkuInvoice?.bonusDays ?? appliedBonusDays;
    const bonus = strictQuoteInt(rawBonus);
    const bonusDays = bonus !== null && bonus >= 0 && bonus <= 3650 ? bonus : 0;
    return { expiresAt: new Date(baseMs + bonusDays * 24 * 60 * 60 * 1000) };
  })();
  const expiryDate = calculatedExpiry.expiresAt;
  const formattedExpiryDate = new Intl.DateTimeFormat(numLocale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(Number.isFinite(expiryDate.getTime()) ? expiryDate : new Date(Date.now() + totalDurationDays * 24 * 60 * 60 * 1000));

  const displayedInvoiceId =
    safeText(duitkuInvoice?.merchantOrderId) || (isTrial ? "TRIAL-OTOMATIS" : "Dibuat saat pilih metode");
  const step3Active = checkoutStep === "invoice" && !isTrial;

  return (
    <LandingLayout hideFooter>
      <div className="flex-1 py-6 sm:py-8 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto w-full">
        {/* Header Breadcrumb & Title */}
        <div className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Link
              to="/app/dashboard"
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-[#2563EB] transition-colors min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" /> Kembali ke Halaman Utama
            </Link>

            {userHasUsedTrial && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-medium">
                <Shield className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Uji coba gratis satu kali sudah terpakai untuk akun ini</span>
              </div>
            )}
          </div>

          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-1.5 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Pembayaran aman</span>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 tracking-tight">
                {isTrial
                  ? "Aktifkan uji coba gratis 24 jam"
                  : checkoutStep === "invoice"
                  ? "Halaman pembayaran"
                  : isRenewMode
                  ? "Perpanjang atau naik paket"
                  : "Pembayaran dan aktivasi otomatis"}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-2 max-w-2xl">
                {isTrial
                  ? "Nikmati akses gratis ke seluruh fitur Portal Uang selama 24 jam."
                  : checkoutStep === "invoice"
                  ? "Selesaikan pembayaran sesuai petunjuk di bawah ini. Paketmu akan aktif otomatis tanpa perlu konfirmasi manual."
                  : "Pilih metode pembayaran untuk membuat tagihan. Paketmu akan aktif otomatis setelah pembayaran diterima."}
              </p>

              {/* User Identity Card */}
              <div className="mt-5 inline-flex items-center gap-3.5 bg-white border border-slate-200/90 px-4 py-3 rounded-2xl shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
                <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center text-white font-bold text-base shrink-0">
                  {safeText(userProfile.name) ? safeText(userProfile.name).charAt(0).toUpperCase() : "U"}
                </div>
                <div className="pr-2">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    Pembayaran untuk Akun
                  </div>
                  <div className="text-sm font-bold text-slate-900 leading-tight">{safeText(userProfile.name, "Pengguna Portal Uang")}</div>
                  <div className="text-xs text-slate-500">{safeText(userProfile.email)}</div>
                </div>
              </div>
            </div>

            {/* Countdown Timer Card */}
            {!isTrial && finalTotal > 0 && (
              <div className="bg-white border border-slate-200/90 px-4 py-3.5 rounded-2xl flex items-center gap-3 shrink-0 self-start lg:self-auto shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs uppercase font-bold text-slate-500 flex items-center gap-1">
                    <span>Batas Pembayaran</span>
                    <span className="text-[#2563EB] font-mono">
                      (
                      {duitkuInvoice &&
                      (inferPaymentType(duitkuInvoice.paymentMethod, duitkuInvoice.paymentType, duitkuInvoice.paymentMethodName) === "qris" ||
                        inferPaymentType(duitkuInvoice.paymentMethod, duitkuInvoice.paymentType, duitkuInvoice.paymentMethodName) === "ewallet" ||
                        inferPaymentType(duitkuInvoice.paymentMethod, duitkuInvoice.paymentType, duitkuInvoice.paymentMethodName) === "cc")
                        ? "60 Menit"
                        : "24 Jam"}
                      )
                    </span>
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 font-mono tracking-wider tabular-nums">
                    {formatTimer(timeLeft)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4-Step Flow Progress Tracker */}
          <div className="mt-6 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="text-[13px] font-bold text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Alur pembayaran dan aktivasi otomatis</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200 flex items-center gap-3">
                <div className="w-7 h-7 rounded-lg bg-[#2563EB] text-white font-bold flex items-center justify-center text-xs shrink-0">
                  1
                </div>
                <div>
                  <div className="font-bold text-[#1D4ED8]">Pilih Paket</div>
                  <div className="text-[13px] text-slate-600">
                    {`${selectedPlan.name} (${selectedPlan.durationShort})`}
                  </div>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center gap-3 ${
                  !isTrial ? "bg-blue-50/70 border-blue-200" : "bg-slate-50 border-slate-200"
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg font-bold flex items-center justify-center text-xs shrink-0 ${
                    !isTrial ? "bg-[#2563EB] text-white" : "bg-slate-200 text-slate-500"
                  }`}
                >
                  2
                </div>
                <div>
                  <div className={`font-bold ${!isTrial ? "text-[#1D4ED8]" : "text-slate-600"}`}>
                    Pilih Pembayaran
                  </div>
                  <div className="text-[13px] text-slate-600 tabular-nums">
                    Rp {invoicePayableTotal.toLocaleString(numLocale)}
                  </div>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center gap-3 ${
                  step3Active ? "bg-blue-50/80 border-[#2563EB]" : "bg-slate-50 border-slate-200"
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg font-bold flex items-center justify-center text-xs shrink-0 ${
                    step3Active ? "bg-[#2563EB] text-white" : "bg-slate-200 text-slate-600"
                  }`}
                >
                  3
                </div>
                <div>
                  <div className={`font-bold ${step3Active ? "text-[#1D4ED8]" : "text-slate-700"}`}>
                    Halaman Tagihan
                  </div>
                  <div className="text-[13px] text-slate-500">Bayar sesuai tagihan</div>
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center gap-3 ${
                  isSuccess ? "bg-emerald-50 border-emerald-300" : "bg-slate-50 border-slate-200"
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg font-bold flex items-center justify-center text-xs shrink-0 ${
                    isSuccess ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  4
                </div>
                <div>
                  <div className="font-bold text-emerald-700">Lunas &rarr; Aktif Otomatis</div>
                  <div className="text-[13px] text-slate-500">Langsung aktif tanpa konfirmasi manual</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
          {/* LEFT COLUMN: PLAN SUMMARY & TOTAL (5 Cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_12px_rgba(15,23,42,0.04)] relative overflow-hidden">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                  <Lock className="w-4 h-4" />
                  <span>Paket sesuai pilihanmu</span>
                </div>
                <span className="text-[13px] bg-blue-50 text-[#2563EB] font-bold px-2.5 py-0.5 rounded-md border border-blue-100">
                  {selectedPlan.durationShort}
                </span>
              </div>

              {isRenewMode && userProfile.subscription && userProfile.subscription.planId !== "free_trial" && (
                <div className="mb-4 bg-blue-50/70 border border-blue-200 p-3.5 rounded-xl flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs text-[#1D4ED8] font-bold mb-1">Status Saat Ini</div>
                    <div className="text-[13px] text-slate-600 leading-relaxed space-y-1">
                      <p>
                        Masa aktif kamu berakhir pada{" "}
                        <span className="font-bold text-slate-900">
                          {new Date(userProfile.subscription.expiresAt).toLocaleDateString(numLocale, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                        .
                      </p>
                      <p>
                        Pembelian <span className="font-bold text-[#2563EB]">{selectedPlan.name}</span> akan menambah
                        masa aktif <span className="font-bold text-[#2563EB]">{totalDurationDays} Hari</span>{appliedBonusDays > 0 ? ` (termasuk bonus kupon +${appliedBonusDays} hari)` : ""}.
                      </p>
                      <div className="mt-1.5 pt-1.5 border-t border-blue-200/80 text-slate-700 font-medium">
                        Perkiraan masa aktif berakhir:{" "}
                        <span className="font-bold text-[#1D4ED8]">
                          {(() => {
                            const currentExpiry = new Date(userProfile.subscription.expiresAt);
                            const now = new Date();
                            const baseDate = Number.isFinite(currentExpiry.getTime()) && currentExpiry > now ? currentExpiry : now;
                            const newExpiry = new Date(
                              baseDate.getTime() + totalDurationDays * 24 * 60 * 60 * 1000
                            );
                            return newExpiry.toLocaleDateString(numLocale, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            });
                          })()}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quick Plan Switcher */}
              <div className="mb-4">
                <div className="flex items-center justify-between text-[13px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  <span>Pilihan Perpanjangan</span>
                  {checkoutStep === "invoice" && (
                    <span className="text-xs text-[#2563EB] normal-case font-semibold">
                      Terkunci sesuai tagihan
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/70">
                  {(Array.isArray(RENEWAL_PLANS) ? RENEWAL_PLANS : []).filter((p: any) => p && validPlanIds.includes(p.id)).map((p: any) => {
                    const isCur = selectedPlanId === p.id;
                    const disabledSwitch = checkoutStep === "invoice" || (p.id === "free_trial" && !isTrialAllowed);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={disabledSwitch}
                        onClick={() => setSelectedPlanId(p.id)}
                        className={`min-h-[44px] py-2 px-1 rounded-xl text-center transition-all flex flex-col items-center justify-center ${
                          isCur
                            ? "bg-[#2563EB] text-white font-bold shadow-sm"
                            : disabledSwitch
                            ? "text-slate-400 cursor-not-allowed"
                            : "text-slate-600 hover:text-slate-900 hover:bg-white"
                        }`}
                      >
                        <span className="text-xs uppercase">{safeText(p.durationShort)}</span>
                        <span className="text-[13px] font-bold leading-none mt-0.5 tabular-nums">
                          {`Rp${safeMoney(p.price).toLocaleString(numLocale)}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selectedPlanId === "annual" && (
                  <div className="mt-2.5 flex items-start gap-2 bg-blue-50/70 p-2.5 rounded-xl border border-blue-200/80">
                    <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <div className="text-[13px] text-slate-700 leading-tight">
                      <strong className="text-[#1D4ED8]">Pilihan Terbaik!</strong> Naik ke Paket 1 Tahun untuk fitur
                      terlengkap dan penghematan tertinggi.
                    </div>
                  </div>
                )}
                {selectedPlanId === "semi_annual" && (
                  <div className="mt-2.5 flex items-start gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="text-[13px] text-slate-600 leading-tight">
                      Paket 6 Bulan adalah pilihan pas untuk komitmen jangka menengah. Lebih hemat dari paket bulanan.
                    </div>
                  </div>
                )}
              </div>

              <div className="mb-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-extrabold text-slate-900">{selectedPlan.name}</h2>
                  {selectedPlan.popular && <Crown className="w-5 h-5 text-[#2563EB] shrink-0" />}
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">{selectedPlan.tagline}</p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 mb-5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-600 font-medium">
                  <Clock className="w-4 h-4 text-[#2563EB]" />
                  <span>Masa Aktif Akun:</span>
                </div>
                <div className="font-bold text-[#2563EB]">{selectedPlan.durationLabel}</div>
              </div>

              <div className="space-y-2 mb-6">
                <div className="text-[13px] font-bold uppercase tracking-wider text-slate-500">
                  Termasuk Fitur Unggulan
                </div>
                {(selectedPlan.features || []).map((feat, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-100 text-xs space-y-2 bg-slate-50 p-3.5 rounded-xl">
                {effectiveProratedDiscount > 0 && (
                  <div className="flex justify-between items-center text-emerald-700 bg-emerald-50 -mx-3.5 -mt-3.5 px-3.5 py-2.5 mb-2 border-b border-emerald-200 rounded-t-xl">
                    <span className="font-medium">Potongan dari sisa masa paket lama:</span>
                    <span className="font-bold tracking-wider tabular-nums">
                      -Rp {effectiveProratedDiscount.toLocaleString(numLocale)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-500">
                  <span>Nama Akun:</span>
                  <span className="text-slate-900 font-semibold">{safeText(userProfile.name, "Pengguna Portal Uang")}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Email Akun:</span>
                  <span className="text-slate-900 font-semibold">{safeText(userProfile.email)}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>No. Tagihan:</span>
                  <span className="text-[#2563EB] font-mono font-semibold">{displayedInvoiceId}</span>
                </div>
              </div>
            </div>

            {/* Voucher / Kupon Promo Input */}
            {!isTrial && checkoutStep === "select" && (
              <div className="bg-white border border-slate-200/90 rounded-3xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                  <Tag className="w-4 h-4 text-[#2563EB]" />
                  <span>Punya kode kupon diskon?</span>
                </div>

                <form onSubmit={handleApplyVoucher} className="flex gap-2">
                  <input
                    type="text"
                    value={voucherCode}
                    disabled={voucherChecking}
                    onChange={(e) => {
                      setVoucherCode(e.target.value);
                      if (appliedVoucher && e.target.value.trim().toUpperCase() !== appliedVoucher.code) {
                        setAppliedVoucher(null);
                        setVoucherSuccess("");
                      }
                    }}
                    placeholder="Masukkan kode kupon"
                    className="flex-1 min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] rounded-xl px-3.5 py-2 text-xs text-slate-900 uppercase tracking-wider outline-none"
                  />
                  <button
                    type="submit"
                    disabled={voucherChecking}
                    className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold rounded-xl text-xs transition-colors"
                  >
                    {voucherChecking ? "Memeriksa..." : "Gunakan"}
                  </button>
                </form>

                {voucherSuccess && (
                  <div className="mt-2.5 text-xs text-emerald-700 font-semibold flex items-center gap-1.5 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                    <Check className="w-3.5 h-3.5" />
                    <span>{voucherSuccess}</span>
                  </div>
                )}
                {voucherError && (
                  <div className="mt-2.5 text-xs text-rose-700 font-semibold flex items-center gap-1.5 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>{voucherError}</span>
                  </div>
                )}
              </div>
            )}

            {/* Price Calculation Summary */}
            <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-3 tabular-nums">
              <h3 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100">
                Rincian Pembayaran
              </h3>

              <div className="flex justify-between text-xs text-slate-500">
                <span>Harga Normal Paket</span>
                <span className="font-semibold text-slate-800">
                  {originalPrice === 0 ? "Rp 0" : `Rp ${originalPrice.toLocaleString(numLocale)}`}
                </span>
              </div>

              {baseDiscount > 0 && (
                <div className="flex justify-between text-xs text-emerald-700 font-medium">
                  <span>Diskon Paket ({selectedPlan.badge || "Hemat"})</span>
                  <span>- Rp {baseDiscount.toLocaleString(numLocale)}</span>
                </div>
              )}

              {extraVoucherDiscount > 0 && (
                <div className="flex justify-between text-xs text-[#2563EB] font-semibold">
                  <span>{`Kupon Promo (${appliedVoucher?.code})`}</span>
                  <span>- Rp {extraVoucherDiscount.toLocaleString(numLocale)}</span>
                </div>
              )}

              {effectiveProratedDiscount > 0 && (
                <div className="flex justify-between text-xs text-emerald-700 font-medium">
                  <span>Potongan sisa masa aktif sebelumnya</span>
                  <span>- Rp {effectiveProratedDiscount.toLocaleString("id-ID")}</span>
                </div>
              )}

              {appliedVoucher && appliedVoucher.planId === selectedPlan.id && (appliedVoucher.bonusDays || 0) > 0 && (
                <div className="flex justify-between text-xs text-emerald-700 font-medium">
                  <span>Bonus masa aktif kupon</span>
                  <span>+ {appliedVoucher.bonusDays} hari</span>
                </div>
              )}

              <div className="flex justify-between text-xs text-slate-500">
                <span>{t('checkout.serviceFee')}</span>
                <span className="text-emerald-700 font-bold">{`${t('checkout.free')} (Rp 0)`}</span>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-between items-baseline">
                <div>
                  <span className="text-xs text-slate-500 block font-medium">{t('checkout.totalBill')}</span>
                  <span className="text-xs text-emerald-700 font-semibold">
                    {isTrial ? "Uji Coba 24 Jam" : "Aktivasi Instan"}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {invoicePayableTotal === 0 ? (
                    <span className="text-emerald-600">Rp 0 (Gratis)</span>
                  ) : (
                    <span>Rp {invoicePayableTotal.toLocaleString(numLocale)}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: PAYMENT SELECTION OR INVOICE PAGE (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            {isTrial ? (
              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-6">
                <div className="text-center py-4">
                  <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] mx-auto mb-4">
                    <Sparkles className="w-8 h-8" />
                  </div>
                  <h2 className="text-2xl font-extrabold text-slate-900">
                    Uji Coba 24 Jam Siap Diaktifkan
                  </h2>
                  <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
                    Kamu memilih paket <strong>Uji Coba Gratis</strong>. Tidak ada biaya yang dikenakan (Rp 0) dan kamu dapat
                    langsung menikmati semua 10 fitur Portal Uang.
                  </p>
                </div>

                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200/80 space-y-3 text-xs">
                  <div className="flex items-center gap-3 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Tanpa kartu kredit dan tanpa pembayaran di awal</span>
                  </div>
                  <div className="flex items-center gap-3 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Akses penuh ke seluruh fitur keuangan dan bot Telegram</span>
                  </div>
                  <div className="flex items-center gap-3 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Kamu dapat naik ke paket Bulanan atau Tahunan kapan saja</span>
                  </div>
                </div>

                {trialError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-rose-700">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{trialError}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleActivateFreeTrial}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] py-3.5 px-6 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-sm shadow-blue-600/20"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>{processingStep || "Mengaktifkan Akun..."}</span>
                    </>
                  ) : (
                    <>
                      <span>Aktifkan uji coba gratis 24 jam dan buka dashboard</span>
                      <ArrowRight className="w-5 h-5" />
                    </>
                  )}
                </button>
              </div>
            ) : finalTotal === 0 && appliedVoucher && appliedVoucher.planId === selectedPlan.id && checkoutStep === "select" ? (
              <div className="bg-white border border-emerald-300 rounded-3xl p-6 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-6">
                <div className="text-center py-4">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mx-auto mb-4">
                    <Tag className="w-8 h-8" />
                  </div>
                  <h2 className="text-2xl font-extrabold text-slate-900">
                    {`Total Tagihan Rp 0 via Kupon ${appliedVoucher?.code || ""}`.trim()}
                  </h2>
                  <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
                    Kupon promo menutup 100% biaya paket <strong>{selectedPlan.name}</strong>. Kamu tidak perlu memilih
                    metode pembayaran.
                  </p>
                </div>

                {couponError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-rose-700">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{couponError}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleActivateFreeCoupon}
                  disabled={isProcessing}
                  className="w-full min-h-[48px] py-3.5 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>{processingStep || "Mengaktifkan Paket..."}</span>
                    </>
                  ) : (
                    <>
                      <span>{`Aktifkan ${selectedPlan.name} Gratis Sekarang`}</span>
                      <ArrowRight className="w-5 h-5" />
                    </>
                  )}
                </button>
              </div>
            ) : checkoutStep === "select" ? (
              <div className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-[0_2px_12px_rgba(15,23,42,0.04)] space-y-6">
                <div className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-600" />
                      {t('checkout.chooseMethod')}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Menampilkan metode pembayaran aman yang aktif untuk Portal Uang.
                    </p>
                  </div>
                  <div className="flex w-full min-w-0 flex-wrap items-center gap-2 self-start sm:w-auto sm:self-auto">
                    {methodsSyncedAt && (
                      <span className="min-w-0 flex-1 break-words text-center text-xs font-mono leading-snug text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg sm:flex-none">
                        {`Diperbarui ${methodsSyncedAt}`}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setMethodsReloadKey((k) => k + 1)}
                      disabled={methodsLoading}
                      className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 min-h-[44px] text-[13px] font-bold text-slate-700 hover:text-[#2563EB] bg-slate-50 hover:bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-xl transition-colors"
                      title="Perbarui status metode pembayaran Portal Uang"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${methodsLoading ? "animate-spin" : ""}`} />
                      <span>Perbarui</span>
                    </button>
                  </div>
                </div>

                {(paymentMethod === "OV" || paymentMethod === "OL") && (
                  <div ref={phoneBoxRef} className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 space-y-3">
                    <div>
                      <label className="text-xs font-bold text-[#1D4ED8] block mb-1.5">
                        Nomor Ponsel OVO Terdaftar (Wajib untuk OVO Push)
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          ref={phoneInputRef}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          aria-invalid={!!phoneError}
                          aria-describedby={phoneError ? "ovo-phone-error" : undefined}
                          value={ewalletPhone}
                          onChange={(e) => {
                            setEwalletPhone(e.target.value);
                            setPhoneError("");
                          }}
                          placeholder="08xxxxxxxxxx"
                          className="flex-1 min-h-[44px] bg-white border border-slate-300 focus:border-[#2563EB] rounded-xl px-4 py-2 text-xs text-slate-900 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => createInvoiceForMethod(paymentMethod === "OL" ? "OL" : "OV")}
                          disabled={invoiceLoading}
                          className="min-h-[44px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <span>Buat Tagihan OVO</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                      {phoneError && <p id="ovo-phone-error" role="alert" className="text-xs text-rose-600 mt-1.5 font-medium">{phoneError}</p>}
                    </div>
                  </div>
                )}

                {invoiceError && (
                  <div ref={invoiceErrorRef} role="alert" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-rose-700 font-medium">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="flex-1">{invoiceError}</span>
                    {/Sesi login sudah berakhir/.test(invoiceError) && (
                      <button type="button" onClick={() => navigate(`/login?next=${encodeURIComponent(`/checkout?plan=${selectedPlanId}${isRenewMode ? "&mode=renew" : ""}`)}`)} className="shrink-0 min-h-[44px] px-4 rounded-xl bg-[#2563EB] text-white font-bold">Masuk Lagi</button>
                    )}
                  </div>
                )}

                <div className="space-y-6">
                  {methodsLoading ? (
                    <div className="flex flex-col items-center justify-center py-10 bg-slate-50 border border-slate-200/80 rounded-2xl">
                      <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin mb-3" />
                      <span className="text-xs text-slate-500 font-medium">Memuat metode pembayaran...</span>
                    </div>
                  ) : duitkuMethods && duitkuMethods.length > 0 ? (
                    (() => {
                      const seenCodes = new Set<string>();
                      const uniqueMethods = duitkuMethods.filter((m: any) => {
                        const code = String(m?.paymentMethod || "").toUpperCase();
                        if (!code || seenCodes.has(code)) return false;
                        seenCodes.add(code); return true;
                      });
                      const methodType = (m: any) =>
                        inferPaymentType(m.paymentMethod, undefined, m.paymentName);
                      const instantMethods = uniqueMethods.filter((m: any) =>
                        ["qris", "ewallet"].includes(methodType(m))
                      );
                      const vaMethods = uniqueMethods.filter((m: any) => methodType(m) === "va");
                      const retailMethods = uniqueMethods.filter((m: any) => methodType(m) === "retail");
                      const ccAndOtherMethods = uniqueMethods.filter((m: any) => methodType(m) === "cc");

                      const renderMethodButton = (m: any) => {
                        const feeAmount = Number.isFinite(Number(m.totalFee)) ? Math.max(0, Number(m.totalFee)) : 0;
                        const methodCode = safeText(m.paymentMethod).toUpperCase();
                        const isSelectedMethod = paymentMethod === methodCode;
                        return (
                          <button
                            key={methodCode}
                            type="button"
                            onClick={() => createInvoiceForMethod(methodCode)}
                            disabled={invoiceLoading}
                            title={friendlyMethodName(m)}
                            className={`p-3.5 min-h-[104px] rounded-2xl border transition-all flex flex-col items-center justify-center gap-1.5 group ${
                              isSelectedMethod
                                ? "bg-blue-50/70 border-[#2563EB] text-[#1D4ED8] ring-2 ring-blue-500/20"
                                : "bg-white border-slate-200 text-slate-800 hover:border-[#2563EB] hover:shadow-sm"
                            }`}
                          >
                            <img
                              src={paymentIconSrc(m)}
                              alt={friendlyMethodName(m)}
                              className="h-9 w-auto max-w-[110px] object-contain rounded-lg"
                              loading="lazy"
                              onError={(e) => { const img = e.currentTarget as HTMLImageElement; if (img.dataset.fallback) return; img.dataset.fallback = '1'; const t = inferPaymentType(m.paymentMethod, undefined, m.paymentName); img.src = t === 'va' ? '/assets/brands/va.svg' : t === 'retail' ? '/assets/brands/retail.svg' : t === 'cc' ? '/assets/brands/card.svg' : t === 'qris' ? '/assets/brands/qris.svg' : '/assets/brands/ewallet.svg'; }}
                            />
                            <span
                              className={`text-[13px] font-bold leading-tight text-center ${
                                isSelectedMethod ? "text-[#1D4ED8]" : "text-slate-900"
                              }`}
                            >
                              {friendlyMethodName(m)}
                            </span>
                            <span
                              className={`text-xs font-semibold tabular-nums ${
                                isSelectedMethod
                                  ? "text-[#2563EB]"
                                  : feeAmount > 0
                                  ? "text-amber-700"
                                  : "text-emerald-700"
                              }`}
                            >
                              {feeAmount > 0 ? `+Biaya Rp ${feeAmount.toLocaleString(numLocale)}` : "Bebas Biaya Admin"}
                            </span>
                            <span
                              className={`text-xs font-semibold flex items-center gap-1 ${
                                isSelectedMethod
                                  ? "text-[#2563EB]"
                                  : "text-slate-500 group-hover:text-[#2563EB]"
                              }`}
                            >
                              Pilih &amp; Bayar <ArrowRight className="w-3 h-3" />
                            </span>
                          </button>
                        );
                      };

                      return (
                        <>
                          {instantMethods.length > 0 && (
                            <div className="space-y-3">
                              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                                <span>QRIS &amp; E-Wallet Instan</span>
                                <Zap className="w-3.5 h-3.5 text-emerald-600" />
                              </div>
                              <div className="grid grid-cols-2 gap-3">{instantMethods.map(renderMethodButton)}</div>
                            </div>
                          )}

                          {vaMethods.length > 0 && (
                            <div className="space-y-3">
                              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                                <span>Virtual Account Bank</span>
                                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                              </div>
                              <div className="grid grid-cols-2 gap-3">{vaMethods.map(renderMethodButton)}</div>
                            </div>
                          )}

                          {retailMethods.length > 0 && (
                            <div className="space-y-3">
                              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                                <span>{`Gerai Retail (${Array.from(new Set(retailMethods.map((m: any) => friendlyMethodName(m)))).join(" / ")})`}</span>
                                <Wallet className="w-3.5 h-3.5 text-slate-400" />
                              </div>
                              <div className="grid grid-cols-2 gap-3">{retailMethods.map(renderMethodButton)}</div>
                            </div>
                          )}

                          {ccAndOtherMethods.length > 0 && (
                            <div className="space-y-3">
                              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                                <span>Kartu Kredit, Paylater &amp; Lainnya</span>
                                <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                              </div>
                              <div className="grid grid-cols-2 gap-3">{ccAndOtherMethods.map(renderMethodButton)}</div>
                            </div>
                          )}
                        </>
                      );
                    })()
                  ) : (
                    <div className="flex flex-col items-center justify-center py-8 px-4 bg-rose-50 border border-rose-200 rounded-2xl text-center space-y-3">
                      <AlertCircle className="w-8 h-8 text-rose-600" />
                      <div className="text-xs text-rose-700 font-semibold">
                        {methodsError || "Metode pembayaran belum tersedia saat ini."}
                      </div>
                      <button
                        type="button"
                        onClick={() => setMethodsReloadKey((k) => k + 1)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white transition-colors"
                      >
                        Muat Ulang Metode Pembayaran
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex justify-center items-center gap-1.5 text-[13px] text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                  <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Langganan dapat dibatalkan kapan saja melalui Pengaturan. Tidak ada biaya tersembunyi.</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-[13px] text-slate-600 font-medium text-center">
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Enkripsi SSL 256-bit</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center gap-2">
                    <Zap className="w-4 h-4 text-[#2563EB]" />
                    <span>Aktivasi Otomatis Instan</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Pembayaran aman terenkripsi</span>
                  </div>
                </div>
              </div>
            ) : (
              /* STEP 2: MODERN DEDICATED INVOICE PAYMENT PAGE */
              <div className="invoice-print-area bg-white border border-slate-200/90 rounded-3xl overflow-hidden shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
                {/* Top Status Bar */}
                <div className="bg-slate-50 px-5 sm:px-8 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  {invoiceStatusState === "EXPIRED" || invoiceStatusState === "FAILED" ? (
                    <button
                      type="button"
                      onClick={handleBackToMethods}
                      className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] px-4 py-2 rounded-xl transition-colors shadow-sm"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Buat tagihan baru</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2 text-[13px] font-semibold text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-xl">
                      <Lock className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>Tagihan baru terkunci hingga tagihan lunas atau kedaluwarsa</span>
                    </div>
                  )}

                  <PaymentStatusBadge
                    status={invoiceStatusState}
                    label={
                      invoiceStatusState === "SUCCESS"
                        ? "Lunas"
                        : invoiceStatusState === "EXPIRED"
                        ? "Tagihan Kedaluwarsa"
                        : invoiceStatusState === "FAILED"
                        ? "Pembayaran Gagal"
                        : "Menunggu Pembayaran"
                    }
                    className="uppercase tracking-wider"
                  />
                </div>

                <div className="p-5 sm:p-8 space-y-6">
                  {pendingLockMessage && invoiceStatusState === "PENDING" && (
                    <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-700">
                      <Clock className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                      <span>{pendingLockMessage}</span>
                    </div>
                  )}

                  {invoiceLoading ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-xs text-slate-600">
                      <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
                      <span className="font-bold text-sm text-slate-900">
                        Menyiapkan Halaman Pembayaran Tagihan...
                      </span>
                      <span className="text-slate-500">Menghubungkan ke pembayaran aman Portal Uang</span>
                    </div>
                  ) : duitkuInvoice ? (
                    <div className="space-y-6">
                      {/* Digital Invoice Header Card */}
                      <div className="relative bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden"><span className={`-rotate-[24deg] text-5xl sm:text-7xl font-black tracking-widest whitespace-nowrap ${invoiceStatusState === "SUCCESS" ? "text-emerald-600/10" : invoiceStatusState === "EXPIRED" || invoiceStatusState === "FAILED" ? "text-red-600/10" : "text-amber-600/10"}`}>{invoiceStatusState === "SUCCESS" ? "LUNAS" : invoiceStatusState === "EXPIRED" ? "KEDALUWARSA" : invoiceStatusState === "FAILED" ? "GAGAL" : "BELUM LUNAS"}</span></div>
                        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
                              <Receipt className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-xs font-bold uppercase tracking-widest text-[#2563EB]">
                                Portal Uang &bull; Invoice Resmi
                              </div>
                              <div className="text-sm font-extrabold text-slate-900 font-mono">
                                {duitkuInvoice.merchantOrderId}
                              </div>
                            </div>
                          </div>

                          <span className="flex flex-wrap gap-2 no-print">
                          <button type="button" onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[13px] font-bold text-white transition-colors">
                            <Receipt className="w-3.5 h-3.5" /><span>Cetak Tagihan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(duitkuInvoice.merchantOrderId, "invoice")}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[13px] font-bold text-slate-700 transition-colors"
                          >
                            {copiedField === "invoice" ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-600">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-[#2563EB]" />
                                <span>Salin No. Tagihan</span>
                              </>
                            )}
                          </button>
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                          <div className="p-4">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Paket Layanan
                            </div>
                            <div className="text-xs font-bold text-slate-900">{selectedPlan.name}</div>
                            <div className="text-[13px] text-slate-500 mt-0.5">{selectedPlan.durationLabel}</div>
                          </div>
                          <div className="p-4">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Metode Pembayaran
                            </div>
                            <div className="text-xs font-bold text-[#2563EB]">
                              {cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)}
                            </div>
                            <div className="text-[13px] text-slate-500 font-mono mt-0.5">
                              Ref: {duitkuInvoice.reference || "-"}
                            </div>
                          </div>
                          <div className="p-4">
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Batas Waktu Bayar
                            </div>
                            <div className="text-xs font-bold text-slate-900 font-mono tabular-nums">
                              {invoiceStatusState === "EXPIRED" ? "00:00:00" : formatTimer(timeLeft)}
                            </div>
                            <div className="text-[13px] text-slate-500 mt-0.5">
                              {duitkuInvoice.expiresAt && Number.isFinite(new Date(duitkuInvoice.expiresAt).getTime())
                                ? `s/d ${new Date(duitkuInvoice.expiresAt).toLocaleString(numLocale, {
                                    day: "numeric",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}`
                                : "Mengikuti masa berlaku tagihan"}
                            </div>
                          </div>
                        </div>

                        <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-[13px] font-semibold text-slate-500">{t('checkout.totalBill')}</div>
                            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono tracking-tight tabular-nums">
                              Rp {invoicePayableTotal.toLocaleString(numLocale)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(String(invoicePayableTotal), "amount")}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-[#2563EB] transition-colors"
                          >
                            {copiedField === "amount" ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-600">Nominal Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Salin Nominal</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Expired / Failed Recovery Banner */}
                      {(invoiceStatusState === "EXPIRED" || invoiceStatusState === "FAILED") && (
                        <div
                          className={`border rounded-2xl p-6 text-center space-y-3 ${
                            invoiceStatusState === "FAILED"
                              ? "bg-red-100 border-red-400"
                              : "bg-red-50 border-red-300"
                          }`}
                        >
                          <div
                            className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                              invoiceStatusState === "FAILED"
                                ? "bg-red-700 text-white"
                                : "bg-red-100 text-red-700"
                            }`}
                          >
                            <AlertCircle className="w-6 h-6" />
                          </div>
                          <div className="text-sm font-extrabold text-slate-900">
                            {invoiceStatusState === "EXPIRED"
                              ? "Batas Waktu Tagihan Telah Berakhir"
                              : "Transaksi Gagal / Dibatalkan"}
                          </div>
                          <p className="text-xs text-red-900 max-w-md mx-auto leading-relaxed">
                            {invoiceStatusState === "EXPIRED"
                              ? "Tagihan sebelumnya sudah kedaluwarsa. Sekarang kamu dapat membuat tagihan baru."
                              : "Transaksi tidak dapat diselesaikan. Silakan buat tagihan pembayaran baru."}
                          </p>
                          <button
                            type="button"
                            onClick={handleBackToMethods}
                            className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs transition-colors shadow-sm"
                          >
                            <span>Buat Tagihan Pembayaran Baru</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {/* Channel Specific Instructions */}
                      {invoiceStatusState === "PENDING" &&
                        (() => {
                          const channelType = inferPaymentType(duitkuInvoice.paymentMethod, duitkuInvoice.paymentType, duitkuInvoice.paymentMethodName);
                          const retailPaymentCode =
                            duitkuInvoice.paymentCode || (channelType === "retail" ? duitkuInvoice.vaNumber : undefined);
                          const vaAccountNumber = channelType !== "retail" ? duitkuInvoice.vaNumber : undefined;

                          return (
                            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 sm:p-6 space-y-5">
                              {/* 1. QRIS */}
                              {(channelType === "qris" || channelType === "ewallet") && duitkuInvoice.qrString && (
                                <div className="text-center space-y-4">
                                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-1 rounded-lg border border-emerald-200">
                                    <Zap className="w-3.5 h-3.5" /> {channelType === "qris" ? "Scan QRIS Instan" : "Scan Kode QR " + cleanPaymentName(duitkuInvoice.paymentMethodName || "E-Wallet", duitkuInvoice.paymentMethod)} &bull; Sisa {formatTimer(timeLeft)}
                                  </div>

                                  <div className="bg-white p-4 rounded-2xl inline-block shadow-md max-w-[300px] w-full mx-auto border border-slate-200">
                                    <div className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                      Portal Uang &bull; QRIS Invoice
                                    </div>
                                    {qrDataUrl ? (
                                      <img
                                        src={qrDataUrl}
                                        alt="QR Code Pembayaran"
                                        className="invoice-qr w-64 h-64 max-w-full mx-auto rounded-lg object-contain"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : (
                                      <div className="w-52 h-52 flex items-center justify-center bg-slate-100 rounded-lg">
                                        <Loader2 className="w-8 h-8 text-slate-400 animate-spin" />
                                      </div>
                                    )}
                                  </div>

                                  {qrDataUrl && (
                                    <div>
                                      <button
                                        type="button"
                                        onClick={handleDownloadQr}
                                        className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold transition-colors"
                                      >
                                        <Download className="w-3.5 h-3.5 text-[#2563EB]" />
                                        <span>Simpan Gambar QRIS</span>
                                      </button>
                                    </div>
                                  )}

                                  <div className="text-xs text-slate-600 bg-white p-4 rounded-xl border border-slate-200 text-left space-y-1.5">
                                    <div className="font-bold text-slate-900">
                                      {channelType === "qris"
                                        ? "Panduan Pembayaran QRIS:"
                                        : `Panduan Pembayaran ${cleanPaymentName(duitkuInvoice.paymentMethodName || "E-Wallet", duitkuInvoice.paymentMethod)}:`}
                                    </div>
                                    {channelType === "qris" ? (
                                      <p>
                                        1. Buka aplikasi m-Banking (BCA, Mandiri, BRI, BNI) atau E-Wallet (GoPay, OVO,
                                        DANA, ShopeePay).
                                      </p>
                                    ) : (
                                      <p>
                                        1. Buka aplikasi {cleanPaymentName(duitkuInvoice.paymentMethodName || "e-wallet", duitkuInvoice.paymentMethod)}.
                                        Kode QR ini khusus metode tersebut, jadi pindai dari aplikasi itu saja.
                                      </p>
                                    )}
                                    <p>
                                      2. Pilih menu Scan QR / QRIS lalu arahkan kamera ke kode di atas (atau unggah
                                      gambar QRIS).
                                    </p>
                                    <p>
                                      3. Pastikan nominal sesuai (
                                      <strong className="tabular-nums">
                                        Rp {invoicePayableTotal.toLocaleString(numLocale)}
                                      </strong>
                                      ) lalu selesaikan pembayaran.
                                    </p>
                                  </div>
                                </div>
                              )}

                              {channelType === "qris" && !duitkuInvoice.qrString && !duitkuInvoice.paymentUrl && (
                                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 font-medium">
                                  Kode QRIS untuk tagihan ini belum diterima. Jangan membayar ke kode QR lain;
                                  tunggu beberapa saat lalu muat ulang halaman ini.
                                </div>
                              )}

                              {/* 2A. Retail */}
                              {channelType === "retail" && retailPaymentCode && (
                                <div className="space-y-4">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-[#1D4ED8] uppercase tracking-wider flex items-center gap-1.5">
                                      <Wallet className="w-4 h-4" />
                                      Kode Pembayaran Kasir Gerai Retail
                                    </span>
                                    <span className="text-[13px] font-bold bg-white border border-slate-200 text-slate-700 px-2.5 py-0.5 rounded-md">
                                      {cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)}
                                    </span>
                                  </div>

                                  <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                                      <div>
                                        <div className="text-xs uppercase font-bold text-slate-400 tracking-wider mb-1">
                                          Tunjukkan ke Kasir
                                        </div>
                                        <span className="font-mono text-2xl sm:text-3xl font-extrabold text-[#2563EB] tracking-[0.14em] break-all">
                                          {retailPaymentCode}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(retailPaymentCode, "retail_code")}
                                        className="min-h-[44px] px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0"
                                      >
                                        {copiedField === "retail_code" ? (
                                          <>
                                            <Check className="w-4 h-4" />
                                            <span>Tersalin!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-4 h-4" />
                                            <span>Salin Kode Bayar</span>
                                          </>
                                        )}
                                      </button>
                                    </div>

                                    <div className="text-xs text-slate-600 leading-relaxed space-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                                      <div className="font-bold text-slate-900 mb-1">
                                        Cara Bayar di Kasir {cleanPaymentName(duitkuInvoice.paymentMethodName || "Gerai Retail", duitkuInvoice.paymentMethod)}:
                                      </div>
                                      <p>
                                        1. Kunjungi gerai{" "}
                                        <strong>{cleanPaymentName(duitkuInvoice.paymentMethodName || "Alfamart / Indomaret / POS", duitkuInvoice.paymentMethod)}</strong>{" "}
                                        terdekat sebelum batas waktu berakhir.
                                      </p>
                                      <p>
                                        2. Sampaikan ke kasir ingin membayar transaksi <strong>Portal Uang</strong>.
                                        Bila kasir bertanya kategori, sebut pembayaran e-commerce / tagihan online.
                                      </p>
                                      <p>
                                        3. Sebutkan atau tunjukkan Kode Pembayaran{" "}
                                        <strong className="font-mono">{retailPaymentCode}</strong> dan bayar tepat sebesar{" "}
                                        <strong className="tabular-nums">
                                          Rp {invoicePayableTotal.toLocaleString(numLocale)}
                                        </strong>
                                        .
                                      </p>
                                      <p>
                                        4. Simpan struk pembayaran; paket kamu aktif otomatis setelah kasir mengonfirmasi
                                        transaksi.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {channelType === "retail" && !retailPaymentCode && (
                                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 font-medium">
                                  Kode pembayaran kasir untuk tagihan ini belum diterima. Jangan membayar dulu;
                                  tunggu beberapa saat, muat ulang halaman, atau pilih metode lain setelah tagihan ini kedaluwarsa.
                                </div>
                              )}

                              {/* 2B. Virtual Account Bank */}
                              {channelType === "va" && vaAccountNumber && (
                                <div className="space-y-4">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                      <Building2 className="w-4 h-4 text-[#2563EB]" />
                                      Nomor Virtual Account Bank
                                    </span>
                                    <span className="text-[13px] font-bold bg-white border border-slate-200 text-slate-700 px-2.5 py-0.5 rounded-md">
                                      {cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)}
                                    </span>
                                  </div>

                                  <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                                      <span className="font-mono text-xl sm:text-2xl font-extrabold text-[#2563EB] tracking-wider break-all">
                                        {vaAccountNumber}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(vaAccountNumber, "va")}
                                        className="min-h-[44px] px-4 py-2 bg-blue-50 hover:bg-blue-100 text-[#2563EB] border border-blue-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0"
                                      >
                                        {copiedField === "va" ? (
                                          <>
                                            <Check className="w-4 h-4 text-emerald-600" />
                                            <span className="text-emerald-600">Tersalin!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-4 h-4" />
                                            <span>Salin Kode VA</span>
                                          </>
                                        )}
                                      </button>
                                    </div>

                                    <div className="text-xs text-slate-600 leading-relaxed space-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                                      <div className="font-bold text-slate-900 mb-1">
                                        Panduan Transfer {cleanPaymentName(duitkuInvoice.paymentMethodName || "Virtual Account", duitkuInvoice.paymentMethod)}:
                                      </div>
                                      {safeText(duitkuInvoice.paymentMethod).toUpperCase() === "A1" ? (
                                        <p>
                                          1. Gunakan ATM bank mana pun yang berlogo ATM Bersama, atau m-Banking bank
                                          kamu dengan menu transfer antarbank / Virtual Account.
                                        </p>
                                      ) : (
                                        <p>
                                          1. Buka aplikasi m-Banking, Internet Banking, atau ATM{" "}
                                          {cleanPaymentName(duitkuInvoice.paymentMethodName || "bank terkait", duitkuInvoice.paymentMethod).replace(/\s*Virtual Account.*$/i, "")}.
                                          Transfer dari bank lain juga bisa lewat menu transfer antarbank.
                                        </p>
                                      )}
                                      <p>
                                        2. Pilih menu <strong>Transfer Virtual Account</strong> dan masukkan nomor VA di
                                        atas.
                                      </p>
                                      <p>
                                        3. Pastikan nominal{" "}
                                        <strong className="tabular-nums">
                                          Rp {invoicePayableTotal.toLocaleString(numLocale)}
                                        </strong>{" "}
                                        , nama penerima Portal Uang, dan rincian tagihan sesuai sebelum
                                        menyelesaikan transfer. Jangan transfer nominal yang berbeda.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {channelType === "va" && !vaAccountNumber && (
                                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 font-medium">
                                  Nomor Virtual Account untuk tagihan ini belum diterima. Jangan transfer
                                  dulu; tunggu beberapa saat, muat ulang halaman, atau pilih metode lain setelah
                                  tagihan ini kedaluwarsa.
                                </div>
                              )}

                              {channelType === "ewallet" && (
                                <div className="text-xs text-slate-600 leading-relaxed space-y-1.5 bg-white p-4 rounded-xl border border-slate-200">
                                  <div className="font-bold text-slate-900">
                                    Cara Bayar {cleanPaymentName(duitkuInvoice.paymentMethodName || "E-Wallet", duitkuInvoice.paymentMethod)}:
                                  </div>
                                  <p>
                                    1. Buka aplikasi {cleanPaymentName(duitkuInvoice.paymentMethodName || "e-wallet", duitkuInvoice.paymentMethod)} yang sama dengan
                                    metode yang kamu pilih, lalu setujui permintaan pembayaran atau lanjutkan lewat
                                    tombol pembayaran resmi di bawah.
                                  </p>
                                  <p>
                                    2. Periksa nama penerima Portal Uang dan nominal tepat{" "}
                                    <strong className="tabular-nums">
                                      Rp {invoicePayableTotal.toLocaleString(numLocale)}
                                    </strong>{" "}
                                    sebelum memasukkan PIN di aplikasi e-wallet.
                                  </p>
                                  <p>
                                    3. Jangan bagikan PIN atau kode OTP kepada siapa pun. Portal Uang tidak pernah
                                    meminta PIN/OTP lewat chat, email, atau telepon.
                                  </p>
                                  {!duitkuInvoice.paymentUrl && !duitkuInvoice.qrString && (
                                    <p className="font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                                      Tautan pembayaran e-wallet belum diterima. Jangan membayar ke nomor
                                      atau tautan lain; tunggu beberapa saat lalu muat ulang halaman ini.
                                    </p>
                                  )}
                                </div>
                              )}

                              {channelType === "cc" && (
                                <div className="text-xs text-slate-600 leading-relaxed space-y-1.5 bg-white p-4 rounded-xl border border-slate-200">
                                  <div className="font-bold text-slate-900">
                                    Cara Bayar {cleanPaymentName(duitkuInvoice.paymentMethodName || "Kartu Kredit / Paylater", duitkuInvoice.paymentMethod)}:
                                  </div>
                                  <p>1. Lanjutkan lewat tombol pembayaran resmi di bawah dan selesaikan otorisasi di halaman aman penyedia kartu/paylater.</p>
                                  <p>
                                    2. Periksa nama penerima Portal Uang dan nominal tepat{" "}
                                    <strong className="tabular-nums">Rp {invoicePayableTotal.toLocaleString(numLocale)}</strong>{" "}
                                    sebelum menyetujui. Jangan bagikan nomor kartu, CVV, PIN, atau kode OTP kepada siapa pun.
                                  </p>
                                  {!duitkuInvoice.paymentUrl && (
                                    <p className="font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                                      Tautan pembayaran belum diterima. Jangan memasukkan data kartu di halaman lain;
                                      tunggu beberapa saat lalu muat ulang halaman ini.
                                    </p>
                                  )}
                                </div>
                              )}

                              {/* 3. Direct Hosted Payment URL */}
                              {duitkuInvoice.paymentUrl &&
                                (() => {
                                  const isPrimaryRedirect =
                                    !retailPaymentCode && !vaAccountNumber && !duitkuInvoice.qrString;
                                  return (
                                    <div
                                      className={`${
                                        isPrimaryRedirect
                                          ? "text-center space-y-4 py-2"
                                          : "pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3"
                                      }`}
                                    >
                                      {isPrimaryRedirect ? (
                                        <>
                                          <div className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                                            {(duitkuInvoice.paymentMethod === "OV" || duitkuInvoice.paymentMethod === "OL")
                                              ? `Silakan cek notifikasi push di aplikasi OVO kamu (${
                                                  normalizePhoneClient(ewalletPhone) || ewalletPhone
                                                }) atau klik tombol di bawah ini untuk menyelesaikan pembayaran tagihan.`
                                              : channelType === "cc"
                                              ? `Klik tombol di bawah untuk melanjutkan otorisasi aman (${
                                                  cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)
                                                }) di halaman pembayaran aman Portal Uang. Kamu akan diarahkan kembali otomatis setelah selesai.`
                                              : `Klik tombol di bawah untuk membuka aplikasi / halaman pembayaran resmi (${
                                                  cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)
                                                }).`}
                                          </div>
                                          <a
                                            href={duitkuInvoice.paymentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-[46px] px-7 py-3 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm shadow-sm shadow-blue-600/20 transition-colors"
                                          >
                                            <span>
                                              Lanjutkan Pembayaran ({cleanPaymentName(duitkuInvoice.paymentMethodName || paymentMethod, duitkuInvoice.paymentMethod || paymentMethod)})
                                            </span>
                                            <ExternalLink className="w-4 h-4" />
                                          </a>
                                        </>
                                      ) : (
                                        <>
                                          <span className="text-[13px] text-slate-500">
                                            Ingin melihat instruksi lengkap di halaman pembayaran aman?
                                          </span>
                                          <a
                                            href={duitkuInvoice.paymentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                                          >
                                            <span>Buka Halaman Pembayaran Resmi</span>
                                            <ExternalLink className="w-3.5 h-3.5" />
                                          </a>
                                        </>
                                      )}
                                    </div>
                                  );
                                })()}
                            </div>
                          );
                        })()}

                      {/* Automatic Payment Verification Notice */}
                      {invoiceStatusState === "PENDING" && (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-white border border-emerald-200 flex items-center justify-center shrink-0 mt-0.5">
                            <RefreshCw
                              className="w-4 h-4 text-emerald-600 animate-spin"
                              style={{ animationDuration: "3s" }}
                            />
                          </div>
                          <div className="space-y-1 text-xs">
                            <div className="font-bold text-emerald-800">
                              Verifikasi Pelunasan Berjalan Otomatis (Tanpa Konfirmasi Manual)
                            </div>
                            <p className="text-emerald-700 leading-relaxed">
                              Kamu tidak perlu mengunggah bukti transfer atau menekan tombol konfirmasi. Setelah pembayaran
                              diselesaikan, sistem mendeteksi pelunasan secara otomatis dan langsung mengaktifkan akun
                              kamu.
                            </p>
                            {lastCheckedAt && (
                              <div className="text-[13px] text-emerald-700 font-mono pt-1">
                                Sinkronisasi status otomatis terakhir: {lastCheckedAt}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SUCCESS ACTIVATION MODAL */}
      {isSuccess && (
        <div role="dialog" aria-modal="true" aria-label="Pembayaran lunas" className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl p-6 sm:p-8 text-center space-y-5 relative">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mx-auto">
              <Check className="w-9 h-9 stroke-[3]" />
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-600 mb-1">
                Status: LUNAS &amp; Paket Aktif Otomatis
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                Pembayaran Lunas &amp; Akun Aktif!
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-sm mx-auto">
                Paket <strong>{selectedPlan.name}</strong> telah berhasil diaktifkan secara otomatis untuk akun{" "}
                <strong>{safeText(userProfile.email)}</strong>.
              </p>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs space-y-2.5 text-left tabular-nums">
              <div className="flex justify-between text-slate-500">
                <span>Status Transaksi:</span>
                <PaymentStatusBadge status="SUCCESS" label="LUNAS / TERVERIFIKASI" />
              </div>
              <div className="flex justify-between text-slate-500">
                <span>No. Tagihan:</span>
                <span className="text-[#2563EB] font-mono font-bold">
                  {duitkuInvoice?.merchantOrderId || displayedInvoiceId}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Paket Langganan:</span>
                <span className="text-slate-900 font-bold">{selectedPlan.name}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Durasi Masa Aktif:</span>
                <span className="text-[#2563EB] font-bold">{selectedPlan.durationLabel}{(duitkuInvoice?.bonusDays ?? appliedBonusDays) > 0 ? ` + bonus ${duitkuInvoice?.bonusDays ?? appliedBonusDays} hari` : ""}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Berlaku Hingga:</span>
                <span className="text-emerald-700 font-bold">{formattedExpiryDate}</span>
              </div>
              <div className="flex justify-between text-slate-500 pt-2 border-t border-slate-200">
                <span>Total Pembayaran:</span>
                <span className="text-slate-900 font-extrabold text-sm">
                  {invoicePayableTotal === 0
                    ? isTrial
                      ? "Rp 0 (Uji Coba Gratis)"
                      : "Rp 0 (Gratis via Kupon)"
                    : `Rp ${invoicePayableTotal.toLocaleString(numLocale)}`}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => navigate("/app/dashboard")}
                className="w-full min-h-[46px] py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 transition-colors"
              >
                <span>Buka Halaman Utama Portal Uang</span>
                <ArrowRight className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => navigate("/app/profile")}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors"
              >
                Lihat Detail Profil &amp; Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </LandingLayout>
  );
}
