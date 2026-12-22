import crypto from 'crypto';
import net from 'net';

// Helper keamanan admin: validasi IP/CIDR untuk whitelist, enkripsi secret
// 2FA saat disimpan di database, dan kode pemulihan sekali pakai.
// Secret tidak pernah dicatat ke log dan tidak dikembalikan ke UI setelah
// enrollment selesai.

// Salin-tempel dari panel hosting/HP bisa membawa digit fullwidth
// (２０３.０.１１３.５), karakter format zero-width/bidi, dan spasi di tengah
// alamat. Sebelumnya entri whitelist seperti itu ditolak saat simpan, atau
// lebih buruk entri ENV-nya tidak pernah cocok sehingga admin terkunci.
// NFKC + buang karakter format menyamakan bentuknya sebelum dicek.
const cleanCopied = (raw: unknown): string =>
  String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');

const cleanIpRaw = (raw: string): string => {
  if (typeof raw !== 'string') return '';
  let value = cleanCopied(raw).replace(/\s+/g, '').toLowerCase();
  // Bentuk [::1] / [::1]:8080 dari header/proxy dan zone id fe80::1%eth0
  // adalah alamat yang sama untuk whitelist; tanpa ini ditolak net.isIP.
  const bracketed = value.match(/^\[(.+)\](?::(\d{1,5}))?$/);
  if (bracketed && (bracketed[2] === undefined || Number(bracketed[2]) <= 65535)) {
    value = bracketed[1];
  } else {
    // IPv4:port hasil salin dari address bar (203.0.113.5:8080).
    const v4Port = value.match(/^(\d+\.\d+\.\d+\.\d+):(\d{1,5})$/);
    if (v4Port && Number(v4Port[2]) <= 65535) value = v4Port[1];
  }
  // Zone id hanya sah pada IPv6; '203.0.113.5%junk' sebelumnya diam-diam
  // menjadi 203.0.113.5 padahal bukan alamat yang ditulis admin.
  const zoneAt = value.indexOf('%');
  if (zoneAt > 0 && value.slice(0, zoneAt).includes(':')) {
    // Buang nama zone saja; prefix CIDR sesudahnya (fe80::1%eth0/64)
    // sebelumnya ikut hilang sehingga aturan /64 menyempit jadi satu host.
    const afterZone = value.slice(zoneAt + 1).match(/^[^/]*(\/.*)?$/);
    value = value.slice(0, zoneAt) + (afterZone?.[1] || '');
  }
  if (value === 'localhost.') value = 'localhost';
  return value.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
};

const ipv4ToBigInt = (ip: string): bigint | null => {
  if (net.isIPv4(ip) === 0) return null;
  return ip.split('.').reduce((acc, part) => (acc << 8n) + BigInt(Number(part)), 0n);
};

const ipv6ToBigInt = (ip: string): bigint | null => {
  const clean = cleanIpRaw(ip);
  if (net.isIPv6(clean) === 0) return null;
  let head = clean;
  let tail: string[] = [];
  if (clean.includes('::')) {
    const [left, right] = clean.split('::');
    head = left;
    tail = right ? right.split(':') : [];
  }
  const headParts = head ? head.split(':') : [];
  // IPv6 embedded IPv4 (64:ff9b::192.0.2.1): bagian terakhir bernilai dua
  // grup 16-bit. parseInt('192.0.2.1', 16) lama menghasilkan 0x192 saja,
  // sehingga CIDR embedded tidak pernah cocok bentuk heksadesimalnya.
  const expandEmbedded = (parts: string[]): string[] | null => {
    if (!parts.length || !parts[parts.length - 1].includes('.')) return parts;
    const v4 = ipv4ToBigInt(parts[parts.length - 1]);
    if (v4 === null) return null;
    return [...parts.slice(0, -1), Number(v4 >> 16n).toString(16), Number(v4 & 0xffffn).toString(16)];
  };
  const expandedHead = expandEmbedded(headParts);
  const expandedTail = expandEmbedded(tail);
  if (!expandedHead || !expandedTail) return null;
  const missing = 8 - expandedHead.length - expandedTail.length;
  if (missing < 0) return null;
  const parts = [...expandedHead, ...Array(missing).fill('0'), ...expandedTail];
  if (parts.length !== 8) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    const n = parseInt(part, 16);
    if (Number.isNaN(n) || n < 0 || n > 0xffff) return null;
    value = (value << 16n) + BigInt(n);
  }
  return value;
};

// Bentuk kanonis alamat: 010.0.0.1 -> 10.0.0.1 (parser lain membaca 010
// sebagai oktal 8), 2001:0db8:0000::1 -> 2001:db8::1. Tanpa ini entri
// whitelist yang sama dalam ejaan berbeda lolos cek duplikat dan memenuhi
// kuota 20 entri, dan teks yang tersimpan beda dari yang dicocokkan.
const canonicalIpString = (numeric: bigint, version: 4 | 6): string => {
  if (version === 4) {
    return [24n, 16n, 8n, 0n].map((shift) => String((numeric >> shift) & 0xffn)).join('.');
  }
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((numeric >> BigInt(i * 16)) & 0xffffn));
  // Kompresi run nol terpanjang (>= 2 grup), sesuai RFC 5952.
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLen).join(':');
  return `${left}::${right}`;
};

const canonicalPlainIp = (value: string): string | null => {
  // net.isIPv4 menolak nol depan (010.0.0.1); baca sebagai desimal dan
  // kanonikkan agar tidak ditafsir oktal (8.0.0.1) oleh parser lain.
  const dotted = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dotted) {
    const parts = dotted.slice(1).map(Number);
    return parts.every((p) => p <= 255) ? parts.join('.') : null;
  }
  const version = net.isIP(value);
  if (version !== 4 && version !== 6) return null;
  const numeric = version === 4 ? ipv4ToBigInt(value) : ipv6ToBigInt(value);
  return numeric === null ? null : canonicalIpString(numeric, version as 4 | 6);
};

export const normalizeIp = (raw: string): string => {
  const value = cleanIpRaw(raw);
  if (!value || value === '*' || value === 'localhost') return value;
  const slashAt = value.indexOf('/');
  if (slashAt === -1) return canonicalPlainIp(value) ?? value;
  // CIDR: kanonikkan alamat + prefix numerik (203.0.113.0/024 ->
  // 203.0.113.0/24, [2001:0db8::]/032 -> 2001:db8::/32). Bentuk mapped
  // ::ffff:192.0.2.0/120 dipertahankan apa adanya: prefix-nya hanya sah
  // sebagai IPv6 dan parseIpRule yang menerjemahkannya ke /24.
  const addr = cleanIpRaw(value.slice(0, slashAt));
  const prefixRaw = value.slice(slashAt + 1);
  const canonical = canonicalPlainIp(addr);
  if (!canonical || !/^\d+$/.test(prefixRaw)) return value;
  const bits = net.isIP(canonical) === 4 ? 32 : 128;
  const prefix = Number(prefixRaw);
  if (prefix > bits) return value;
  return `${canonical}/${prefix}`;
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
  if (typeof raw !== 'string') return null;
  const trimmed = cleanCopied(raw).replace(/\s+/g, '').toLowerCase();
  if (!trimmed) return null;
  if (trimmed === '*') return { value: '*', version: 4, prefix: 0, network: 0n, bits: 32 };
  // 'localhost' diterima Pengaturan Sistem tetapi ditolak menu Whitelist
  // karena isValidIpRule tidak mengenalnya; samakan sebagai loopback.
  if (trimmed === 'localhost' || trimmed === 'localhost.') {
    return { value: 'localhost', version: 4, prefix: 8, network: 127n << 24n, bits: 32 };
  }
  // Pisahkan prefix sebelum normalizeIp: zone id fe80::1%eth0/64 dan
  // kurung [::1]/128 sebelumnya kehilangan prefix-nya saat dinormalisasi.
  const [addrRaw, prefixRaw, ...rest] = trimmed.split('/');
  if (rest.length > 0) return null;
  let addr = normalizeIp(addrRaw);
  // Aturan mapped ::ffff:192.0.2.0/120 setara 192.0.2.0/24; normalizeIp
  // membuang ::ffff: sehingga prefix 120 sebelumnya ditolak untuk IPv4.
  let prefixOverride: number | null = null;
  if (/^\[?::ffff:\d+\.\d+\.\d+\.\d+\]?$/.test(addrRaw) && prefixRaw !== undefined && /^\d+$/.test(prefixRaw)) {
    const p6 = Number(prefixRaw);
    if (p6 < 96 || p6 > 128) return null;
    prefixOverride = p6 - 96;
  }
  const version = net.isIP(addr);
  if (version !== 4 && version !== 6) return null;
  const bits = version === 4 ? 32 : 128;
  let prefix = bits;
  if (prefixOverride !== null) {
    prefix = prefixOverride;
  } else if (prefixRaw !== undefined) {
    if (!/^\d+$/.test(prefixRaw)) return null;
    prefix = Number(prefixRaw);
    if (prefix < 0 || prefix > bits) return null;
  }
  const numeric = version === 4 ? ipv4ToBigInt(addr) : ipv6ToBigInt(addr);
  if (numeric === null) return null;
  const hostBits = BigInt(bits - prefix);
  const network = hostBits === 0n ? numeric : (numeric >> hostBits) << hostBits;
  // value kanonis: prefix numerik tanpa nol depan (/024 -> /24) dan aturan
  // mapped ::ffff:192.0.2.0/120 tampil sebagai 192.0.2.0/24 yang setara.
  const value = prefixRaw === undefined ? addr : `${addr}/${prefix}`;
  return { value, version: version as 4 | 6, prefix, network, bits };
};

export const isValidIpRule = (raw: string): boolean => parseIpRule(raw) !== null;

const matchesNumeric = (numeric: bigint, rule: ParsedIpRule): boolean => {
  const hostBits = BigInt(rule.bits - rule.prefix);
  const clientNetwork = hostBits === 0n ? numeric : (numeric >> hostBits) << hostBits;
  return clientNetwork === rule.network;
};

// Alamat IPv4-mapped bentuk heksadesimal (::ffff:c000:201) tidak tertangkap
// normalizeIp yang hanya menangani ::ffff:192.0.2.1, padahal proxy bisa
// menyerahkan bentuk itu dan whitelist admin berisi IPv4 biasa (atau
// sebaliknya aturan mapped, klien IPv4).
const mappedIpv4 = (numeric: bigint): bigint | null =>
  (numeric >> 32n) === 0xffffn ? numeric & 0xffffffffn : null;

export const ipMatchesRule = (clientIp: string, ruleRaw: string): boolean => {
  const client = normalizeIp(clientIp);
  // Aturan 'localhost' sah disimpan lewat Pengaturan Sistem, tetapi
  // parseIpRule menolaknya sehingga klien loopback tidak pernah cocok.
  if (cleanIpRaw(ruleRaw) === 'localhost') {
    if (client === 'localhost' || client === '::1') return true;
    const v4 = net.isIPv4(client) ? ipv4ToBigInt(client) : null;
    return v4 !== null && (v4 >> 24n) === 127n;
  }
  const rule = parseIpRule(ruleRaw);
  if (!rule) return false;
  if (client === 'localhost') {
    // localhost adalah 127.0.0.1 sekaligus ::1: aturan loopback CIDR
    // (127.0.0.0/8, 127.0.0.1/32, ::1/128) sebelumnya tidak cocok karena
    // hanya dibandingkan sebagai teks persis.
    return ipMatchesRule('127.0.0.1', ruleRaw) || ipMatchesRule('::1', ruleRaw);
  }
  const version = net.isIP(client);
  if (version !== 4 && version !== 6) return false;
  if (rule.value === '*') return true;
  // Prefix /0 berarti semua alamat; admin dual-stack yang menulis
  // 0.0.0.0/0 sebelumnya tetap terkunci saat datang lewat IPv6 (dan
  // sebaliknya ::/0 untuk klien IPv4).
  if (rule.prefix === 0) return true;
  const numeric = version === 4 ? ipv4ToBigInt(client) : ipv6ToBigInt(client);
  if (numeric === null) return false;
  if (version === rule.version) return matchesNumeric(numeric, rule);
  if (version === 6 && rule.version === 4) {
    const v4 = mappedIpv4(numeric);
    return v4 !== null && matchesNumeric(v4, rule);
  }
  // Klien IPv4, aturan IPv6 mapped dengan prefix >= /96.
  if (rule.prefix < 96) return false;
  const ruleV4Network = mappedIpv4(rule.network);
  if (ruleV4Network === null) return false;
  return matchesNumeric(numeric, {
    ...rule, version: 4, bits: 32, prefix: rule.prefix - 96, network: ruleV4Network,
  });
};

export const ipMatchesAnyRule = (clientIps: string[], rules: string[]): boolean =>
  Array.isArray(clientIps) && Array.isArray(rules)
    ? clientIps.some((ip) => rules.some((rule) => ipMatchesRule(ip, rule)))
    : false;

// Base32 RFC 4648: hanya A-Z dan 2-7. Secret env lama yang mengandung
// karakter lain (mis. angka 0) tidak valid dan tidak boleh membuat login
// error 500; perlakukan sebagai belum terkonfigurasi.
export const isValidBase32Secret = (raw: string): boolean => {
  // Secret salin-tempel fullwidth/zero-width sebelumnya dianggap tidak
  // valid sehingga 2FA env diam-diam nonaktif.
  const clean = cleanCopied(raw).trim().toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  // Panjang Base32 tanpa padding hanya sah pada sisa 0/2/4/5/7 (mod 8);
// 17/19/22 karakter tidak bisa didekode utuh dan sebelumnya lolos lalu
  // gagal di library TOTP saat login.
  return clean.length >= 16 && [0, 2, 4, 5, 7].includes(clean.length % 8) && /^[A-Z2-7]+$/.test(clean);
};

export const normalizeBase32Secret = (raw: string): string =>
  cleanCopied(raw).trim().toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');

// Enkripsi AES-256-GCM untuk secret 2FA di database. Kunci diturunkan dari
// seed server yang sudah ada (ENCRYPTION_KEY / ADMIN_SESSION_SECRET /
// ADMIN_PASSWORD / DATABASE_URL) sehingga tidak perlu env baru.
const deriveKey = (seed: string): Buffer =>
  crypto.createHash('sha256').update(`portal-uang-admin-2fa-v1:${seed}`).digest();

export const encryptAdminSecret = (plain: string, seed: string): string => {
  // Seed kosong berarti kunci turunan bisa ditebak siapa pun dari kode ini;
  // gagal keras lebih aman daripada menyimpan secret 2FA terenkripsi palsu.
  if (typeof plain !== 'string' || !plain || typeof seed !== 'string' || !seed.trim()) {
    throw new Error('Secret admin tidak bisa dienkripsi: seed server kosong.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(seed), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

export const decryptAdminSecret = (stored: string, seed: string): string => {
  try {
    if (typeof stored !== 'string' || typeof seed !== 'string' || !seed.trim() || stored.length > 4096) return '';
    // Nilai tersimpan yang terbungkus baris baru/spasi saat dipindah antar
    // database sebelumnya gagal didekripsi dan 2FA dianggap belum aktif.
    const parts = cleanCopied(stored).replace(/\s+/g, '').split(':');
    if (parts.length !== 4) return '';
    const [scheme, ivHex, tagHex, dataHex] = parts;
    const hex = (v: string, len?: number) =>
      /^[0-9a-f]+$/i.test(v) && v.length % 2 === 0 && (len === undefined || v.length === len);
    if (scheme.toLowerCase() !== 'gcm' || !hex(ivHex, 24) || !hex(tagHex, 32) || !hex(dataHex)) return '';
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
  // count Infinity dari data rusak sebelumnya membuat loop tidak berhenti.
  const total = Number.isFinite(count) ? Math.min(32, Math.max(0, Math.floor(count))) : 8;
  // Kode duplikat dalam satu batch membuat dua baris hash sama: memakai
  // satu kode menandai baris pertama saja dan kode kembarnya tetap hidup.
  while (codes.length < total) {
    const groups: string[] = [];
    for (let g = 0; g < 3; g++) {
      let group = '';
      const bytes = crypto.randomBytes(4);
      for (let c = 0; c < 4; c++) group += alphabet[bytes[c] % alphabet.length];
      groups.push(group);
    }
    const code = groups.join('-');
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
};

export const normalizeRecoveryCode = (raw: string): string =>
  // Kode salin-tempel fullwidth sebelumnya terstrip kosong dan ditolak
  // walau isinya benar.
  cleanCopied(raw).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

export const hashRecoveryCode = (raw: string): string =>
  crypto.createHash('sha256').update(`portal-uang-recovery-v1:${normalizeRecoveryCode(raw)}`).digest('hex');

export const looksLikeRecoveryCode = (raw: string): boolean => {
  const len = normalizeRecoveryCode(raw).length;
  return len >= 12 && len <= 32;
};
