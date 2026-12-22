import DOMPurify from 'dompurify';

/**
 * List of known gambling/phishing/spam keyword patterns for Indonesian and International contexts
 */
export const MALICIOUS_PATTERNS = [
  /slot\s*(gacor|online|maxwin|dana|pulsa|olympus|zeus)/i,
  /judi\s*(online|slot|bola|togel|poker)/i,
  /situs\s*(judi|slot|gacor|taruhan|togel)/i,
  /bandar\s*(judi|togel|slot|bola|qq|pkv)/i,
  /agen\s*(judi|slot|togel|bola|casino)/i,
  /bocoran\s*(slot|admin\s*jarwo|rtp)/i,
  /rtp\s*(live|slot|gacor)/i,
  /pragmatic\s*play/i,
  /mahjong\s*ways/i,
  /daftar\s*slot/i,
  /link\s*alternatif\s*(slot|judi|sbobet)/i,
  /sbobet/i,
  /pkv\s*games/i,
  /depo\s*(pulsa|e-?wallet|dana|gopay|ovo)\s*tanpa\s*potongan/i,
  /bonus\s*new\s*member\s*100/i,
  /freebet/i,
  /<script\b/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
  /onload\s*=/i,
  /onerror\s*=/i,
  /<iframe\b/i,
  /<object\b/i,
  /<embed\b/i
];

// Bentuk ringkas frasa berbahaya: menangkap evasi pemisah antarhuruf
// ("s.l.o.t gacor", "slot-gacor", "j u d i online") yang lolos pola \s*.
const MALICIOUS_COMPACT = [
  'slotgacor', 'slotonline', 'slotmaxwin', 'slotdana', 'slotpulsa', 'slotolympus', 'slotzeus',
  'judionline', 'judislot', 'judibola', 'juditogel', 'judipoker',
  'situsjudi', 'situsslot', 'situsgacor', 'situstaruhan', 'situstogel',
  'bandarjudi', 'bandarslot', 'bandartogel', 'bandarbola', 'bandarqq', 'bandarpkv',
  'agenjudi', 'agenslot', 'agentogel', 'agenbola', 'agencasino',
  'bocoranslot', 'bocoranrtp', 'rtplive', 'rtpslot', 'rtpgacor',
  'pragmaticplay', 'mahjongways', 'daftarslot', 'linkalternatifslot', 'linkalternatifjudi',
  'sbobet', 'pkvgames', 'bonusnewmember100', 'freebet',
];

function normalizeForScan(text: string): string {
  // Dekode entitas numerik ("&#115;lot", "&#x6a;avascript:") sebelum dipindai,
  // batasi panjang agar konten raksasa tidak membekukan tab admin.
  const named: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", colon: ':', sol: '/', bsol: '\\' };
  const decoded = text.slice(0, 500_000)
    .replace(/&(lt|gt|amp|quot|apos|colon|sol|bsol);/gi, (_m, name: string) => named[name.toLowerCase()])
    .replace(/&#(x[0-9a-f]+|\d+);?/gi, (m, code: string) => {
    const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
    return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
  // NFKC: fullwidth "ｓｌｏｔ" -> "slot"; buang karakter format/zero-width/bidi
  // yang disisipkan di tengah kata untuk mengelabui pola.
  return decoded.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');
}

/**
 * Check if text contains suspected gambling, phishing, or malicious injection patterns
 */
export function checkMaliciousContent(text: string): { isMalicious: boolean; reason?: string } {
  if (!text || typeof text !== 'string') return { isMalicious: false };
  const normalized = normalizeForScan(text);
  // Pemisah bukan-alfanumerik dirapikan jadi spasi: "slot.gacor" -> "slot gacor".
  const spaced = normalized.replace(/[^a-z0-9<>:=/]+/gi, ' ');
  const compact = normalized.toLowerCase().replace(/[^a-z0-9]/g, '');
  const hit = MALICIOUS_PATTERNS.some((pattern) => pattern.test(normalized) || pattern.test(spaced))
    || MALICIOUS_COMPACT.some((phrase) => compact.includes(phrase));
  if (hit) {
    // Pola persis tidak dibocorkan ke pesan: memudahkan penyesuaian evasi.
    return { isMalicious: true, reason: 'Konten terdeteksi mengandung pola tidak aman atau kata kunci berbahaya' };
  }
  return { isMalicious: false };
}

/**
 * Validates whether a URL is safe for navigation and embedding.
 * Only allows http, https, mailto, tel, and relative root paths.
 * Blocks javascript:, data:, vbscript:, and file: schemes.
 */
export function isSafeUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  // NFKC dulu: "／／host-lain" dan "ｊａｖａｓｃｒｉｐｔ：" fullwidth
  // sebelumnya lolos cek awalan/skema, lalu dibaca browser sebagian.
  const trimmed = url.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim();
  if (!trimmed || /[\u0000-\u001F\u007F\\]/.test(trimmed)) return false;

  // Allow relative URLs starting with / or #
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    // Ensure no double slash protocol evasion like //malicious.com
    return !trimmed.startsWith('//');
  }

  try {
    const parsed = new URL(trimmed, 'https://localhost');
    const protocol = parsed.protocol.toLowerCase();
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(protocol)) return false;
    if (protocol === 'mailto:') return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parsed.pathname);
    if (protocol === 'tel:') return /^\+?[\d\s().-]{5,}$/.test(parsed.pathname);
    // Jalur relatif tanpa garis miring ("blog/artikel") sah; cek host hanya
    // untuk URL http(s) eksplisit, bukan hasil parse terhadap basis lokal.
    if (!/^https?:/i.test(trimmed)) return true;
    // Kredensial tertanam ("https://portal-uang@host-lain") menipu tampilan
    // tautan; host lokal/privat bukan tautan publik yang sah.
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (host === 'localhost' || host.endsWith('.local') || host === '::1' || host === '[::1]') return false;
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

let hookRegistered = false;
function registerSanitizeHook() {
  if (hookRegistered || typeof DOMPurify.addHook !== 'function') return;
  hookRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as unknown as Element;
    if (!el || typeof el.getAttribute !== 'function') return;
    // href/src yang lolos regexp skema tetap dicek penuh (kredensial
    // tertanam, host privat, fullwidth) sebelum dirender ke publik.
    for (const attr of ['href', 'src']) {
      const value = el.getAttribute(attr);
      if (value !== null && !isSafeUrl(value)) el.removeAttribute(attr);
    }
    // Tab baru tanpa noopener bisa mengendalikan tab asal (tabnabbing).
    if (el.tagName === 'A' && el.getAttribute('target') === '_blank') {
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

/**
 * Sanitize HTML with strict DOMPurify configuration
 */
export function sanitizeHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  registerSanitizeHook();
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'em', 'u', 'b', 'i', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'table', 'thead', 'tbody',
      'tr', 'th', 'td', 'a', 'span', 'div', 'img', 'del', 'sup', 'sub'
    ],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'class', 'alt', 'src', 'width', 'height'],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: ['target', 'rel'],
    FORCE_BODY: true,
    RETURN_TRUSTED_TYPE: false,
    // "/(?![/\\])": protocol-relative "//host-lain" sebelumnya lolos karena
    // diawali garis miring.
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|\/(?![/\\])|#)/i
  });
}
