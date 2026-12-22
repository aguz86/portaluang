import crypto from 'crypto';
import { decrypt } from './cryptoUtils';

export function cleanPaymentName(value?: string, code?: string): string {
  const raw = String(value || '').replace(/duitku/gi, 'Portal Uang').replace(/\s+/g, ' ').trim();
  const upperCode = String(code || '').trim().toUpperCase();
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
  if (tx.expiresAt) {
    const parsed = new Date(tx.expiresAt).getTime();
    if (Number.isFinite(parsed) && parsed > 0) {
      return new Date(parsed).toISOString();
    }
  }
  const type = tx.paymentType || resolveDuitkuChannel(tx.paymentMethod, tx.paymentMethodName).type;
  const defaultExpiryMs = (type === 'va' || type === 'retail') ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const createdMs = tx.createdAt ? new Date(tx.createdAt).getTime() : Date.now();
  return new Date((Number.isFinite(createdMs) ? createdMs : Date.now()) + defaultExpiryMs).toISOString();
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
  const raw = String(rawPhone || '').trim();
  if (!raw || /[^\d+\s().-]/.test(raw)) return null;

  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('62')) {
    digits = `0${digits.slice(2)}`;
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
  const raw = (process.env.DUITKU_ENV || '').trim().toLowerCase();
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
      if (data.duitkuSandboxWhitelist) {
        sandboxWhitelist = String(data.duitkuSandboxWhitelist)
          .split(',')
          .map((e: string) => e.trim().toLowerCase())
          .filter(Boolean);
      }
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
    if (response.ok && Array.isArray(data.paymentFee) && (!data.responseCode || data.responseCode === '00')) {
      const activeMethods: DuitkuLiveMethod[] = data.paymentFee.filter((item: any) => {
        if (!item || !item.paymentMethod || !item.paymentName) return false;
        const statusUpper = String(item.status ?? '').trim().toUpperCase();
        if (
          item.status === false ||
          item.isActive === false ||
          item.isMaintenance === true ||
          item.maintenance === true ||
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
      return { ok: true, status: 200, methods: activeMethods.map((m: any) => ({ ...m, paymentName: cleanPaymentName(m.paymentName, m.paymentMethod) })) };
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
  const raw = (paymentMethod || '').trim();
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
    const name = String(customName || '');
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
    if (result.rows.length > 0) {
      const data = typeof result.rows[0].data === 'string' ? JSON.parse(result.rows[0].data) : result.rows[0].data;
      if (Array.isArray(data)) return data;
    }
  } catch (err) {
    console.error('Error fetching transactions:', err);
  }
  return [];
}

export async function saveTransaction(pool: any, tx: DuitkuTransaction): Promise<void> {
  try {
    const current = await getAllTransactions(pool);
    const existingIndex = current.findIndex(item => item.merchantOrderId === tx.merchantOrderId);
    if (existingIndex >= 0) {
      current[existingIndex] = tx;
    } else {
      current.unshift(tx);
    }
    // Keep last 2000 transactions (supports 1000+ user compensation batches)
    const trimmed = current.slice(0, 2000);
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) 
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      ['duitku_transactions', JSON.stringify(trimmed)]
    );
  } catch (err) {
    console.error('Error saving transaction:', err);
  }
}

export async function saveTransactionsBatch(pool: any, txs: DuitkuTransaction[]): Promise<void> {
  if (!Array.isArray(txs) || txs.length === 0) return;
  try {
    const current = await getAllTransactions(pool);
    const map = new Map<string, DuitkuTransaction>();
    for (const tx of txs) {
      map.set(tx.merchantOrderId, tx);
    }
    const merged: DuitkuTransaction[] = [...txs];
    for (const item of current) {
      if (!map.has(item.merchantOrderId)) {
        merged.push(item);
      }
    }
    const trimmed = merged.slice(0, 2000);
    await pool.query(
      `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW()) 
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      ['duitku_transactions', JSON.stringify(trimmed)]
    );
  } catch (err) {
    console.error('Error batch saving transactions:', err);
  }
}

export async function updateTransactionStatus(
  pool: any,
  merchantOrderId: string,
  status: 'SUCCESS' | 'FAILED' | 'EXPIRED'
): Promise<DuitkuTransaction | null> {
  const list = await getAllTransactions(pool);
  const tx = list.find(t => t.merchantOrderId === merchantOrderId);
  if (!tx) return null;

  tx.status = status;
  if (status === 'SUCCESS') {
    tx.paidAt = new Date().toISOString();
  }
  await saveTransaction(pool, tx);
  return tx;
}
