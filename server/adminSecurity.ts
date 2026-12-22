import crypto from 'crypto';
import net from 'net';

// Helper keamanan admin: validasi IP/CIDR untuk whitelist, enkripsi secret
// 2FA saat disimpan di database, dan kode pemulihan sekali pakai.
// Secret tidak pernah dicatat ke log dan tidak dikembalikan ke UI setelah
// enrollment selesai.

export const normalizeIp = (raw: string): string =>
  String(raw || '').trim().replace(/^::ffff:/i, '').toLowerCase();

const ipv4ToBigInt = (ip: string): bigint | null => {
  if (net.isIPv4(ip) === 0) return null;
  return ip.split('.').reduce((acc, part) => (acc << 8n) + BigInt(Number(part)), 0n);
};

const ipv6ToBigInt = (ip: string): bigint | null => {
  const clean = normalizeIp(ip).split('%')[0];
  if (net.isIPv6(clean) === 0) return null;
  let head = clean;
  let tail: string[] = [];
  if (clean.includes('::')) {
    const [left, right] = clean.split('::');
    head = left;
    tail = right ? right.split(':') : [];
  }
  const headParts = head ? head.split(':') : [];
  const missing = 8 - headParts.length - tail.length;
  if (missing < 0) return null;
  const parts = [...headParts, ...Array(missing).fill('0'), ...tail];
  if (parts.length !== 8) return null;
  let value = 0n;
  for (const part of parts) {
    const n = parseInt(part || '0', 16);
    if (Number.isNaN(n) || n < 0 || n > 0xffff) return null;
    value = (value << 16n) + BigInt(n);
  }
  return value;
};

export interface ParsedIpRule {
  value: string;
  version: 4 | 6;
  prefix: number;
  network: bigint;
  bits: number;
}

// Menerima IPv4, IPv6, CIDR (203.0.113.0/24, 2001:db8::/32), atau '*'
// (semua IP, hanya untuk kompatibilitas konfigurasi lama).
export const parseIpRule = (raw: string): ParsedIpRule | null => {
  const value = normalizeIp(raw);
  if (!value) return null;
  if (value === '*') return { value, version: 4, prefix: 0, network: 0n, bits: 32 };
  const [addr, prefixRaw, ...rest] = value.split('/');
  if (rest.length > 0) return null;
  const version = net.isIP(addr);
  if (version !== 4 && version !== 6) return null;
  const bits = version === 4 ? 32 : 128;
  let prefix = bits;
  if (prefixRaw !== undefined) {
    if (!/^\d+$/.test(prefixRaw)) return null;
    prefix = Number(prefixRaw);
    if (prefix < 0 || prefix > bits) return null;
  }
  const numeric = version === 4 ? ipv4ToBigInt(addr) : ipv6ToBigInt(addr);
  if (numeric === null) return null;
  const hostBits = BigInt(bits - prefix);
  const network = hostBits === 0n ? numeric : (numeric >> hostBits) << hostBits;
  return { value, version: version as 4 | 6, prefix, network, bits };
};

export const isValidIpRule = (raw: string): boolean => parseIpRule(raw) !== null;

export const ipMatchesRule = (clientIp: string, ruleRaw: string): boolean => {
  const rule = parseIpRule(ruleRaw);
  if (!rule) return false;
  if (rule.value === '*') return true;
  const client = normalizeIp(clientIp);
  if (client === 'localhost') return rule.value === '127.0.0.1' || rule.value === '::1';
  const version = net.isIP(client);
  if (version !== rule.version) return false;
  const numeric = version === 4 ? ipv4ToBigInt(client) : ipv6ToBigInt(client);
  if (numeric === null) return false;
  const hostBits = BigInt(rule.bits - rule.prefix);
  const clientNetwork = hostBits === 0n ? numeric : (numeric >> hostBits) << hostBits;
  return clientNetwork === rule.network;
};

export const ipMatchesAnyRule = (clientIps: string[], rules: string[]): boolean =>
  clientIps.some((ip) => rules.some((rule) => ipMatchesRule(ip, rule)));

// Base32 RFC 4648: hanya A-Z dan 2-7. Secret env lama yang mengandung
// karakter lain (mis. angka 0) tidak valid dan tidak boleh membuat login
// error 500; perlakukan sebagai belum terkonfigurasi.
export const isValidBase32Secret = (raw: string): boolean => {
  const clean = String(raw || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  return clean.length >= 16 && /^[A-Z2-7]+$/.test(clean);
};

export const normalizeBase32Secret = (raw: string): string =>
  String(raw || '').trim().toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');

// Enkripsi AES-256-GCM untuk secret 2FA di database. Kunci diturunkan dari
// seed server yang sudah ada (ENCRYPTION_KEY / ADMIN_SESSION_SECRET /
// ADMIN_PASSWORD / DATABASE_URL) sehingga tidak perlu env baru.
const deriveKey = (seed: string): Buffer =>
  crypto.createHash('sha256').update(`portal-uang-admin-2fa-v1:${seed}`).digest();

export const encryptAdminSecret = (plain: string, seed: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(seed), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

export const decryptAdminSecret = (stored: string, seed: string): string => {
  try {
    const [scheme, ivHex, tagHex, dataHex] = String(stored || '').split(':');
    if (scheme !== 'gcm' || !ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(seed), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
};

// Kode pemulihan: ditampilkan sekali setelah enrollment, yang disimpan
// hanya hash SHA-256-nya, dan tiap kode hanya bisa dipakai satu kali.
export const generateRecoveryCodes = (count = 8): string[] => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const groups: string[] = [];
    for (let g = 0; g < 3; g++) {
      let group = '';
      const bytes = crypto.randomBytes(4);
      for (let c = 0; c < 4; c++) group += alphabet[bytes[c] % alphabet.length];
      groups.push(group);
    }
    codes.push(groups.join('-'));
  }
  return codes;
};

export const normalizeRecoveryCode = (raw: string): string =>
  String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

export const hashRecoveryCode = (raw: string): string =>
  crypto.createHash('sha256').update(`portal-uang-recovery-v1:${normalizeRecoveryCode(raw)}`).digest('hex');

export const looksLikeRecoveryCode = (raw: string): boolean =>
  normalizeRecoveryCode(raw).length >= 12;
