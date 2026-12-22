import crypto from 'crypto';
import { decrypt } from './cryptoUtils';

const stripFormat = (v: string) => v.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');
const cleanText = (v: any, cap = 120) => typeof v === 'string' ? [...stripFormat(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, cap).join('') : '';
const strictBool = (v: any): boolean | null => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
  if (typeof v === 'string') {
    const t = stripFormat(v).trim().toLowerCase();
    if (['true','1','yes','ya','aktif','active','on'].includes(t)) return true;
    if (['false','0','no','tidak','nonaktif','inactive','off'].includes(t)) return false;
  }
  return null;
};
// Tanggal korup (2026-02-31 rollover, tahun 9999, epoch 0) tidak boleh
// membuat invoice tidak pernah kedaluwarsa / langsung kedaluwarsa palsu.
const parseTxInstant = (v: any): number | null => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{10,13}$/.test(stripFormat(v).trim()))) {
    const n = Number(typeof v === 'string' ? stripFormat(v).trim() : v);
    const ms = n < 1e11 ? n * 1000 : n;
    return Number.isFinite(ms) && ms > Date.UTC(2020,0,1) && ms < Date.now() + 366*864e5 ? ms : null;
  }
  if (typeof v !== 'string') return null;
  const t = stripFormat(v).trim();
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const ms = new Date(t).getTime();
  if (!Number.isFinite(ms) || ms <= Date.UTC(2020,0,1) || ms >= Date.now() + 366*864e5) return null;
  const d = new Date(ms);
  // Komponen kalender wajib cocok (tolak rollover 31 Feb -> 3 Mar) untuk
  // bentuk tanpa offset; dengan offset komponen lokal memang bisa beda.
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(t) && (d.getUTCFullYear() !== +m[1] || d.getUTCMonth()+1 !== +m[2] || d.getUTCDate() !== +m[3])) return null;
  return ms;
};

export function cleanPaymentName(value?: string, code?: string): string {
  const raw = cleanText(value).replace(/duitku/gi, 'Portal Uang');
  const upperCode = cleanText(code, 16).toUpperCase();
  // Nama mentah kanal dari penyedia -> nama awam yang dikenal user.
  if (upperCode === 'LA' || upperCode === 'LF' || /linkaja.*(app|pct)/i.test(raw)) return 'LinkAja';
  if (upperCode === 'LQ' || /linkaja.*qris/i.test(raw)) return 'LinkAja QRIS';
  if (upperCode === 'SQ' || /nusapay/i.test(raw)) return 'QRIS';
  if (upperCode === 'M1' || /mandiri.*(va|virtual account).*h2h/i.test(raw)) return 'Mandiri Virtual Account';
  if (upperCode === 'M2' || /mandiri.*(va|virtual account)/i.test(raw)) return 'Mandiri Virtual Account (Livin)';
  if (/\bh2h\b/i.test(raw)) return raw.replace(/\s*\bh2h\b/gi, '').replace(/\bVA\b/g, 'Virtual Account').trim();
  if (/\bpct\b/i.test(raw)) return raw.replace(/\s*\b(app|pct)\b/gi, '').trim();
  if (/^linkaja$/i.test(raw)) return 'LinkAja';
  return raw;
}

export interface DuitkuConfig {
  merchantCode: string;
  apiKey: string;
  env: 'sandbox' | 'production';
  callbackUrl?: string;
  returnUrl?: string;
  sandboxWhitelist?: string[];
}

export interface DuitkuTransaction {
  merchantOrderId: string;
  reference: string;
  planId: string;
  planName: string;
  amount: number;
  paymentMethod: string;
  paymentMethodName: string;
  email: string;
  userId: string;
  customerName?: string;
  phoneNumber?: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';
  vaNumber?: string;
  paymentCode?: string;
  qrString?: string;
  paymentUrl?: string;
  paymentType?: 'qris' | 'va' | 'ewallet' | 'retail' | 'cc';
  expiresAt?: string;
  createdAt: string;
  paidAt?: string;
  duitkuResponse?: any;
  env?: 'sandbox' | 'production' | 'compensation';
  isCompensation?: boolean;
  bonusDays?: number;
  planDurationDays?: number;
  couponCode?: string;
  planPriceSnapshot?: number;
  couponDiscountSnapshot?: number;
  prorateDiscountSnapshot?: number;
  reason?: string;
  newExpiresAt?: string;
  affiliateCode?: string;
}

export function resolveTransactionExpiryISO(tx: Pick<DuitkuTransaction, 'expiresAt' | 'createdAt' | 'paymentType' | 'paymentMethod' | 'paymentMethodName'>): string {
  const parsedExpiry = parseTxInstant(tx.expiresAt);
  if (parsedExpiry) return new Date(parsedExpiry).toISOString();
  const type = tx.paymentType || resolveDuitkuChannel(tx.paymentMethod, tx.paymentMethodName).type;
  const defaultExpiryMs = (type === 'va' || type === 'retail') ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const createdMs = parseTxInstant(tx.createdAt) ?? Date.now();
  return new Date(createdMs + defaultExpiryMs).toISOString();
}

export function isTransactionExpired(tx: Pick<DuitkuTransaction, 'expiresAt' | 'createdAt' | 'paymentType' | 'paymentMethod' | 'paymentMethodName'>, nowMs: number = Date.now()): boolean {
  const expiryMs = new Date(resolveTransactionExpiryISO(tx)).getTime();
  return Number.isFinite(expiryMs) && nowMs >= expiryMs;
}

const DUMMY_INDONESIAN_PHONES = new Set([
  '08123456789',
  '081234567890',
  '08111111111',
  '081111111111',
  '08000000000',
  '080000000000',
  '08999999999',
  '089999999999',
]);

function isSequentialDigits(value: string): boolean {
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

export function validateIndonesianMobilePhone(rawPhone?: string): string | null {
  const raw = typeof rawPhone === 'string' ? stripFormat(rawPhone).trim() : '';
  if (!raw || /[^\d+\s().-]/.test(raw)) return null;

  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0062')) digits = digits.slice(2);
  if (digits.startsWith('62')) {
    digits = `0${digits.slice(2).replace(/^0+/, '')}`;
  } else if (digits.startsWith('8')) {
    digits = `0${digits}`;
  }

  // Indonesian mobile numbers use the 08 prefix and are 10-13 digits long.
  if (!/^08[1-9]\d{7,10}$/.test(digits)) return null;
  if (DUMMY_INDONESIAN_PHONES.has(digits)) return null;
  if (/^(\d)\1+$/.test(digits.slice(2))) return null;
  if (isSequentialDigits(digits.slice(2))) return null;
  return digits;
}

export function normalizeIndonesianPhone(rawPhone?: string): string {
  return validateIndonesianMobilePhone(rawPhone) || '';
}

export function getDuitkuEnvFromServer(): 'sandbox' | 'production' {
  const raw = stripFormat(process.env.DUITKU_ENV || '').trim().toLowerCase();
  return raw === 'production' ? 'production' : 'sandbox';
}

export async function getDuitkuConfig(pool: any): Promise<DuitkuConfig> {
  // Mode sandbox/production strictly comes from server ENV (DUITKU_ENV) and cannot be overridden via DB or Admin UI
  const env: 'sandbox' | 'production' = getDuitkuEnvFromServer();
  let sandboxWhitelist: string[] = [];

  try {
    const result = await pool.query('SELECT data FROM app_state WHERE id = $1', ['global_settings']);
    if (result.rows.length > 0 && result.rows[0].data) {
      const data = result.rows[0].data;
      const wl = data.duitkuSandboxWhitelist;
      const wlList = Array.isArray(wl) ? wl : typeof wl === 'string' ? wl.split(',') : [];
      sandboxWhitelist = [...new Set(wlList.map((e: any) => cleanText(e, 254).toLowerCase()).filter((e: string) => e.includes('@')))].slice(0, 200);
    }
  } catch (err) {
    console.error('Error loading Duitku whitelist settings from DB:', err);
  }

  // All Duitku credentials (merchantCode & apiKey) MUST come strictly from environment variables
  const merchantCode = (
    env === 'production'
      ? (process.env.DUITKU_PRODUCTION_MERCHANT_CODE || process.env.DUITKU_MERCHANT_CODE || '')
      : (process.env.DUITKU_SANDBOX_MERCHANT_CODE || process.env.DUITKU_MERCHANT_CODE || '')
  ).trim();

  const apiKey = (
    env === 'production'
      ? (process.env.DUITKU_PRODUCTION_API_KEY || process.env.DUITKU_API_KEY || '')
      : (process.env.DUITKU_SANDBOX_API_KEY || process.env.DUITKU_API_KEY || '')
  ).trim();

  // Dummy/placeholder values (e.g. '-') count as not configured, fail-closed.
  const looksReal = (v: string) => v.length >= 6 && !/^(my_|your_|placeholder)/i.test(v);
  return {
    merchantCode: looksReal(merchantCode) ? merchantCode : '',
    apiKey: looksReal(apiKey) ? apiKey : '',
    env,
    sandboxWhitelist,
  };
}

export function generateDuitkuInquirySignature(
  merchantCode: string,
  merchantOrderId: string,
  amount: number,
  apiKey: string
): string {
  const raw = `${merchantCode}${merchantOrderId}${amount}${apiKey}`;
  return crypto.createHash('md5').update(raw).digest('hex');
}

export function verifyDuitkuCallbackSignature(
  merchantCode: string,
  amount: number | string,
  merchantOrderId: string,
  signature: string,
  apiKey: string
): boolean {
  if (!merchantCode || !merchantOrderId || !signature || !apiKey) {
    return false;
  }
  const raw = `${merchantCode}${amount}${merchantOrderId}${apiKey}`;
  const calculated = crypto.createHash('md5').update(raw).digest('hex').toLowerCase();
  const received = String(signature).trim().toLowerCase();
  if (calculated.length !== received.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(calculated, 'utf8'), Buffer.from(received, 'utf8'));
  } catch {
    return false;
  }
}

export function generateDuitkuStatusSignature(
  merchantCode: string,
  merchantOrderId: string,
  apiKey: string
): string {
  const raw = `${merchantCode}${merchantOrderId}${apiKey}`;
  return crypto.createHash('md5').update(raw).digest('hex');
}

export function getDuitkuJakartaDatetime(date: Date = new Date()): string {
  const jakartaParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const partMap = Object.fromEntries(jakartaParts.map((p) => [p.type, p.value]));
  const hourStr = partMap.hour === '24' ? '00' : partMap.hour;
  return `${partMap.year}-${partMap.month}-${partMap.day} ${hourStr}:${partMap.minute}:${partMap.second}`;
}

export interface DuitkuLiveMethod {
  paymentMethod: string;
  paymentName: string;
  paymentImage?: string;
  totalFee?: string | number;
  [key: string]: any;
}

/**
 * Fetches live payment methods directly from Duitku's Get Payment Method API.
 * Duitku returns ONLY channels that are enabled in the merchant's Duitku dashboard
 * and currently healthy (not disabled / under maintenance / experiencing outage).
 */
export async function fetchLiveActiveDuitkuMethods(
  config: DuitkuConfig,
  amount: number,
  timeoutMs = 8000
): Promise<{
  ok: boolean;
  status: number;
  methods: DuitkuLiveMethod[];
  error?: string;
}> {
  if (!config.merchantCode || !config.apiKey) {
    return {
      ok: false,
      status: 503,
      methods: [],
      error: 'Pembayaran aman Portal Uang belum aktif. Silakan coba lagi nanti.',
    };
  }

  const parsedAmount = Math.max(1000, Math.round(Number(amount) || 10000));
  const datetime = getDuitkuJakartaDatetime();
  const raw = `${config.merchantCode}${parsedAmount}${datetime}${config.apiKey}`;
  const signature = crypto.createHash('sha256').update(raw).digest('hex');

  const payload = {
    merchantcode: config.merchantCode,
    amount: parsedAmount,
    datetime,
    signature,
  };

  const baseUrl =
    config.env === 'production'
      ? 'https://passport.duitku.com/webapi/api/merchant'
      : 'https://sandbox.duitku.com/webapi/api/merchant';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/paymentmethod/getpaymentmethod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data: any = await response.json().catch(() => ({}));
    if (response.ok && Array.isArray(data.paymentFee) && (data.responseCode == null || String(data.responseCode).trim() === '00' || String(data.responseCode).trim() === '0')) {
      const activeMethods: DuitkuLiveMethod[] = data.paymentFee.filter((item: any) => {
        if (!item || typeof item !== 'object' || !cleanText(item.paymentMethod, 16) || !cleanText(item.paymentName)) return false;
        const statusUpper = cleanText(item.status, 32).toUpperCase();
        if (
          strictBool(item.status) === false ||
          strictBool(item.isActive) === false ||
          strictBool(item.isMaintenance) === true ||
          strictBool(item.maintenance) === true ||
          statusUpper === 'INACTIVE' ||
          statusUpper === 'DISABLED' ||
          statusUpper === 'MAINTENANCE' ||
          statusUpper === 'OFF' ||
          statusUpper === 'DOWN'
        ) {
          return false;
        }
        return true;
      });
      return { ok: true, status: 200, methods: activeMethods.slice(0, 100).map((m: any) => ({ ...m, paymentMethod: cleanText(m.paymentMethod, 16).toUpperCase(), paymentName: cleanPaymentName(m.paymentName, m.paymentMethod) })) };
    }

    return {
      ok: false,
      status: response.ok ? 400 : response.status,
      methods: [],
      error: 'Gagal memuat metode pembayaran aman Portal Uang. Silakan coba lagi.',
    };
  } catch (err: any) {
    clearTimeout(timer);
    return {
      ok: false,
      status: 502,
      methods: [],
      error: 'Gagal menghubungi pembayaran aman Portal Uang. Silakan coba lagi.',
    };
  }
}

// Payment Channel Map
export const DUITKU_CHANNELS: Record<string, { code: string; name: string; type: 'qris' | 'va' | 'ewallet' | 'retail' | 'cc'; icon: string }> = {
  qris: { code: 'NQ', name: 'QRIS Standar Nasional (BCA, GoPay, OVO, ShopeePay, Dana)', type: 'qris', icon: 'QrCode' },
  qris_nobu: { code: 'NQ', name: 'QRIS Nobu', type: 'qris', icon: 'QrCode' },
  qris_shopee: { code: 'SP', name: 'ShopeePay QRIS', type: 'qris', icon: 'QrCode' },
  qris_linkaja: { code: 'LQ', name: 'LinkAja QRIS', type: 'qris', icon: 'QrCode' },
  qris_aq: { code: 'AQ', name: 'QRIS App', type: 'qris', icon: 'QrCode' },
  qris_sq: { code: 'SQ', name: 'QRIS', type: 'qris', icon: 'QrCode' },
  qris_gq: { code: 'GQ', name: 'GudangVoucher QRIS', type: 'qris', icon: 'QrCode' },
  va_bca: { code: 'BC', name: 'BCA Virtual Account', type: 'va', icon: 'Building2' },
  va_mandiri: { code: 'M2', name: 'Mandiri Virtual Account (Livin)', type: 'va', icon: 'Building2' },
  va_mandiri_h2h: { code: 'M1', name: 'Mandiri Virtual Account', type: 'va', icon: 'Building2' },
  va_bri: { code: 'BR', name: 'BRI Virtual Account (BRIVA)', type: 'va', icon: 'Building2' },
  va_cimb_niaga: { code: 'B1', name: 'CIMB Niaga Virtual Account', type: 'va', icon: 'Building2' },
  va_bni: { code: 'I1', name: 'BNI Virtual Account', type: 'va', icon: 'Building2' },
  va_bnc: { code: 'NC', name: 'BNC Virtual Account', type: 'va', icon: 'Building2' },
  va_maybank: { code: 'VA', name: 'Maybank Virtual Account', type: 'va', icon: 'Building2' },
  va_permata: { code: 'BT', name: 'Permata Bank Virtual Account', type: 'va', icon: 'Building2' },
  va_sampoerna: { code: 'S1', name: 'Bank Sahabat Sampoerna VA', type: 'va', icon: 'Building2' },
  va_atm_bersama: { code: 'A1', name: 'ATM Bersama Virtual Account', type: 'va', icon: 'Building2' },
  va_bsi: { code: 'BV', name: 'BSI Virtual Account', type: 'va', icon: 'Building2' },
  va_artha: { code: 'AG', name: 'Bank Artha Graha VA', type: 'va', icon: 'Building2' },
  va_danamon: { code: 'DM', name: 'Danamon Virtual Account', type: 'va', icon: 'Building2' },
  ewallet_gopay: { code: 'GP', name: 'GoPay Direct', type: 'ewallet', icon: 'Smartphone' },
  ewallet_shopee: { code: 'SA', name: 'ShopeePay App', type: 'ewallet', icon: 'Smartphone' },
  ewallet_ovo: { code: 'OV', name: 'OVO Push Payment', type: 'ewallet', icon: 'Smartphone' },
  ewallet_dana: { code: 'DA', name: 'DANA Checkout', type: 'ewallet', icon: 'Smartphone' },
  ewallet_linkaja: { code: 'LA', name: 'LinkAja App', type: 'ewallet', icon: 'Smartphone' },
  ewallet_jenius: { code: 'JP', name: 'Jenius Pay', type: 'ewallet', icon: 'Smartphone' },
  ewallet_linkaja_lf: { code: 'LF', name: 'LinkAja App', type: 'ewallet', icon: 'Smartphone' },
  ewallet_shopee_sl: { code: 'SL', name: 'ShopeePay App', type: 'ewallet', icon: 'Smartphone' },
  ewallet_ovo_ol: { code: 'OL', name: 'OVO App', type: 'ewallet', icon: 'Smartphone' },
  retail_pos: { code: 'FT', name: 'Retail (Alfamart / Pegadaian / POS)', type: 'retail', icon: 'Wallet' },
  retail_indomaret: { code: 'IR', name: 'Indomaret', type: 'retail', icon: 'Wallet' },
  retail_alfamart: { code: 'AL', name: 'Alfamart', type: 'retail', icon: 'Wallet' },
  retail_r1: { code: 'R1', name: 'Gerai Retail', type: 'retail', icon: 'Wallet' },
  credit_card: { code: 'VC', name: 'Kartu Kredit (Visa / Mastercard / JCB)', type: 'cc', icon: 'CreditCard' },
  paylater_indodana: { code: 'DN', name: 'Indodana Paylater', type: 'cc', icon: 'CreditCard' },
  paylater_atome: { code: 'AT', name: 'ATOME Paylater', type: 'cc', icon: 'CreditCard' },
  paylater_kredivo: { code: 'KD', name: 'Kredivo', type: 'cc', icon: 'CreditCard' }
};

export function resolveDuitkuChannel(
  paymentMethod: string,
  customName?: string
): { code: string; name: string; type: 'qris' | 'va' | 'ewallet' | 'retail' | 'cc'; icon: string } {
  const raw = cleanText(paymentMethod, 64);
  if (DUITKU_CHANNELS[raw]) {
    const ch = DUITKU_CHANNELS[raw];
    return customName ? { ...ch, name: cleanPaymentName(customName, ch.code) } : ch;
  }

  const upper = raw.toUpperCase();
  const byCode = Object.values(DUITKU_CHANNELS).find(c => c.code === upper);
  if (byCode) {
    return customName ? { ...byCode, name: cleanPaymentName(customName, byCode.code) } : byCode;
  }

  // Always preserve valid 2-character Duitku channel codes (never overwrite to QRIS!)
  if (/^[A-Z0-9]{2}$/.test(upper)) {
    const qrisCodes = new Set(['NQ', 'SP', 'LQ', 'AQ', 'SQ', 'DQ', 'GQ', 'QR']);
    const retailCodes = new Set(['FT', 'IR', 'AL', 'R1']);
    const ewalletCodes = new Set(['GP', 'SA', 'OV', 'DA', 'LA', 'LF', 'SL', 'OL', 'JP']);
    const ccCodes = new Set(['VC', 'DN', 'AT', 'KD']);
    const name = cleanText(customName);
    const type: 'qris' | 'va' | 'ewallet' | 'retail' | 'cc' = qrisCodes.has(upper)
      ? 'qris'
      : retailCodes.has(upper)
      ? 'retail'
      : ewalletCodes.has(upper)
      ? 'ewallet'
      : ccCodes.has(upper)
      ? 'cc'
      : /alfamart|indomaret|retail|gerai|kasir|pegadaian|\bpos\b/i.test(name)
      ? 'retail'
      : /qris/i.test(name)
      ? 'qris'
      : /ovo|dana|linkaja|gopay|shopeepay|jenius/i.test(name)
      ? 'ewallet'
      : /kartu kredit|paylater|kredivo|indodana|atome/i.test(name)
      ? 'cc'
      : 'va';

    return {
      code: upper,
      name: cleanPaymentName(customName, upper) || 'Pembayaran Aman Portal Uang',
      type,
      icon: type === 'qris' ? 'QrCode' : type === 'va' ? 'Building2' : 'Wallet',
    };
  }

  return DUITKU_CHANNELS['qris'];
}

export async function getAllTransactions(pool: any): Promise<DuitkuTransaction[]> {
  try {
    const result = await pool.query("SELECT data FROM app_state WHERE id = 'duitku_transactions'");
    if (Array.isArray(result?.rows) && result.rows.length > 0) {
      let data = result.rows[0]?.data;
      for (let i = 0; i < 2 && typeof data === 'string'; i += 1) data = JSON.parse(data);
      if (Array.isArray(data)) return data.filter((t: any) => t && typeof t === 'object' && !Array.isArray(t) && typeof t.merchantOrderId === 'string');
    }
  } catch (err) {
    console.error('Error fetching transactions:', err);
  }
  return [];
}

// Simpan satu transaksi secara atomik di SQL: baca-ubah-tulis array JSON
// di JS kehilangan update bila callback, polling status, kedaluwarsa, dan
// buat-invoice berjalan bersamaan (invoice lunas bisa kembali PENDING atau
// invoice baru hilang). Satu statement ini mengganti/menambah elemen yang
// sama tanpa menimpa perubahan transaksi lain.
const TX_ARRAY_SQL = `(CASE WHEN jsonb_typeof(app_state.data::jsonb) = 'array' THEN app_state.data::jsonb ELSE '[]'::jsonb END)`;

export async function saveTransaction(pool: any, tx: DuitkuTransaction): Promise<void> {
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ('duitku_transactions', jsonb_build_array($1::jsonb)::text, NOW())
     ON CONFLICT (id) DO UPDATE SET data = (
       SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)::text FROM (
         SELECT elem, ord FROM (
           SELECT $1::jsonb AS elem, 0 AS ord
           UNION ALL
           SELECT elem, ord + 1 FROM jsonb_array_elements(${TX_ARRAY_SQL}) WITH ORDINALITY AS t(elem, ord)
           WHERE elem->>'merchantOrderId' <> $2
         ) merged ORDER BY ord LIMIT 2000
       ) capped
     ), updated_at = NOW()`,
    [JSON.stringify(tx), tx.merchantOrderId]
  );
}

export async function saveTransactionsBatch(pool: any, txs: DuitkuTransaction[]): Promise<void> {
  if (!Array.isArray(txs) || txs.length === 0) return;
  const seen = new Set<string>();
  txs = txs.filter((tx) => tx && typeof tx.merchantOrderId === 'string' && tx.merchantOrderId && !seen.has(tx.merchantOrderId) && (seen.add(tx.merchantOrderId), true));
  if (txs.length === 0) return;
  const ids = txs.map((tx) => tx.merchantOrderId);
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ('duitku_transactions', $1::jsonb::text, NOW())
     ON CONFLICT (id) DO UPDATE SET data = (
       SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)::text FROM (
         SELECT elem, ord FROM (
           SELECT elem, ord FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS t(elem, ord)
           UNION ALL
           SELECT elem, ord + 100000 FROM jsonb_array_elements(${TX_ARRAY_SQL}) WITH ORDINALITY AS t(elem, ord)
           WHERE NOT (elem->>'merchantOrderId' = ANY($2::text[]))
         ) merged ORDER BY ord LIMIT 2000
       ) capped
     ), updated_at = NOW()`,
    [JSON.stringify(txs), ids]
  );
}

export interface TransactionTransition {
  tx: DuitkuTransaction;
  previousStatus: DuitkuTransaction['status'];
  changed: boolean;
}

// Transisi status atomik + terkunci baris: SUCCESS adalah terminal dan
// tidak pernah ditimpa FAILED/EXPIRED yang datang terlambat; pembayaran
// sah yang datang setelah kedaluwarsa lokal tetap boleh menjadi SUCCESS.
// `changed` hanya true untuk pemenang race, jadi email/komisi/finalisasi
// tidak dobel antara callback dan polling status.
export async function transitionTransactionStatus(
  pool: any,
  merchantOrderId: string,
  status: 'SUCCESS' | 'FAILED' | 'EXPIRED'
): Promise<TransactionTransition | null> {
  const paidAt = status === 'SUCCESS' ? new Date().toISOString() : null;
  const result = await pool.query(
    `WITH old AS (
       SELECT data::jsonb AS d FROM app_state WHERE id = 'duitku_transactions' FOR UPDATE
     ), target AS (
       SELECT elem AS tx FROM old, jsonb_array_elements(
         CASE WHEN jsonb_typeof(old.d) = 'array' THEN old.d ELSE '[]'::jsonb END
       ) AS elem WHERE elem->>'merchantOrderId' = $1 LIMIT 1
     ), upd AS (
       UPDATE app_state SET data = (
         SELECT COALESCE(jsonb_agg(
           CASE WHEN elem->>'merchantOrderId' = $1
                     AND UPPER(COALESCE(elem->>'status', 'PENDING')) <> 'SUCCESS'
                     AND UPPER(COALESCE(elem->>'status', 'PENDING')) <> $2
                     AND ($2 = 'SUCCESS' OR UPPER(COALESCE(elem->>'status', 'PENDING')) = 'PENDING')
                THEN elem || jsonb_build_object('status', $2)
                     || CASE WHEN $3::text IS NULL THEN '{}'::jsonb
                             ELSE jsonb_build_object('paidAt', $3::text) END
                ELSE elem END ORDER BY ord), '[]'::jsonb)::text
         FROM old, jsonb_array_elements(
           CASE WHEN jsonb_typeof(old.d) = 'array' THEN old.d ELSE '[]'::jsonb END
         ) WITH ORDINALITY AS t(elem, ord)
       ), updated_at = NOW()
       WHERE id = 'duitku_transactions' AND EXISTS (SELECT 1 FROM target)
       RETURNING data
     )
     SELECT (SELECT tx FROM target) AS before_tx, (SELECT data FROM upd) AS after_data`,
    [merchantOrderId, status, paidAt]
  );
  const row = result.rows?.[0];
  if (!row?.before_tx) return null;
  const before = typeof row.before_tx === 'string' ? JSON.parse(row.before_tx) : row.before_tx;
  const afterList = typeof row.after_data === 'string' ? JSON.parse(row.after_data) : row.after_data;
  const tx = Array.isArray(afterList)
    ? afterList.find((t: any) => t.merchantOrderId === merchantOrderId)
    : null;
  if (!tx) return null;
  const previousStatus = (String(before.status || 'PENDING').trim().toUpperCase() || 'PENDING') as DuitkuTransaction['status'];
  return { tx, previousStatus, changed: previousStatus !== status && String(tx.status).toUpperCase() === status };
}

export async function updateTransactionStatus(
  pool: any,
  merchantOrderId: string,
  status: 'SUCCESS' | 'FAILED' | 'EXPIRED'
): Promise<DuitkuTransaction | null> {
  const transition = await transitionTransactionStatus(pool, merchantOrderId, status);
  return transition?.tx || null;
}

// Kunci buat-invoice per user: dua permintaan bersamaan (dua metode/perangkat)
// sebelumnya sama-sama lolos cek pending lalu membuat dua invoice. Klaim
// atomik ini hanya memberi satu pemenang; TTL pendek agar proses mati tidak
// mengunci user selamanya, dan dilepas setelah invoice tersimpan (cek
// pending sesudah itu yang menjaga) atau saat pembuatan gagal.
export async function claimCheckoutCreationLock(
  pool: any,
  email: string,
  merchantOrderId: string,
  ttlSeconds: number = 180
): Promise<boolean> {
  const nowMs = Date.now();
  const ttl = Number.isFinite(ttlSeconds) ? Math.min(3600, Math.max(10, ttlSeconds)) : 180;
  const lockEmail = cleanText(email, 254).toLowerCase();
  if (!lockEmail || !merchantOrderId) return false;
  const payload = JSON.stringify({ merchantOrderId, expiresAt: nowMs + ttl * 1000 });
  const result = await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
     WHERE COALESCE(CASE WHEN app_state.data::jsonb->>'expiresAt' ~ '^[0-9]{1,15}$' THEN (app_state.data::jsonb->>'expiresAt')::bigint ELSE 0 END, 0) < $3
        OR app_state.data::jsonb->>'merchantOrderId' = $4
     RETURNING id`,
    [`checkout_create_lock_${lockEmail}`, payload, nowMs, merchantOrderId]
  );
  return result.rows.length > 0;
}

export async function releaseCheckoutCreationLock(
  pool: any,
  email: string,
  merchantOrderId: string
): Promise<void> {
  await pool.query(
    `DELETE FROM app_state WHERE id = $1 AND data::jsonb->>'merchantOrderId' = $2`,
    [`checkout_create_lock_${cleanText(email, 254).toLowerCase()}`, merchantOrderId]
  );
}
