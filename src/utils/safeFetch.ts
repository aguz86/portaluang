/**
 * Safely parse a Fetch Response as JSON without throwing `SyntaxError: Unexpected token '<'`
 * if an upstream proxy, CDN, or fallback momentarily returns HTML (`<!doctype html>`).
 * Pesan error generik bahasa awam: kode HTTP mentah tidak ditampilkan ke user.
 *
 * Normalisasi kontrak agar pemanggil yang hanya membaca `data.success`
 * tidak tertipu respons korup:
 * - HTTP error tidak pernah tampil sukses, field lain (mis. retryAfterSec)
 *   tetap dipertahankan.
 * - `success` bentuk string/angka ("false", "0", 1, ...) diubah boolean.
 * - `error`/`message` bukan string dibuang/diganti pesan generik, teks
 *   dibersihkan dari karakter kontrol/bidi dan dibatasi 300 karakter.
 * - JSON double-encoded (string berisi JSON) dibuka maks 2x, selaras
 *   guard payload lane lain.
 * - Body kosong pada respons ok = sukses tanpa data (mis. 204), bukan
 *   objek tanpa `success` yang terbaca gagal oleh pemanggil.
 * - Body raksasa ditolak jujur sebelum menghabiskan memori HP.
 */

// Batas longgar: respons API normal jauh di bawah ini; yang lebih besar
// hampir pasti bukan JSON API dan berisiko OOM mobile.
const MAX_BODY_CHARS = 32 * 1024 * 1024;
const GENERIC_ERROR = 'Server sedang bermasalah. Coba lagi sebentar.';
const INVALID_ERROR = 'Respons server bukan format JSON yang valid.';

function cleanMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Cap per code point agar emoji/surrogate tidak terpotong separuh.
  return [...cleaned].slice(0, 300).join('');
}

function normalizeSuccess(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return undefined;
  }
  if (typeof value === 'string') {
    const v = value.normalize('NFKC').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['true', '1', '01', '001', 'ya', 'yes', 'aktif', 'active', 'on', 'ok', 'sukses', 'success'].includes(v)) return true;
    if (['false', '0', '00', '000', 'tidak', 'no', 'nonaktif', 'inactive', 'off', 'gagal', 'failed', 'error'].includes(v)) return false;
  }
  return undefined;
}

function normalizeParsed(parsed: unknown, ok: boolean): unknown {
  if (Array.isArray(parsed)) {
    // Array pada HTTP error bukan data sah; pemanggil membaca .success.
    return ok ? parsed : { success: false, error: GENERIC_ERROR };
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const out: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };

  if ('success' in out) {
    const normalized = normalizeSuccess(out.success);
    // Nilai success tak dikenal tidak boleh terbaca truthy sebagai sukses.
    out.success = normalized ?? false;
  }
  if (!ok) out.success = false;

  for (const key of ['error', 'message'] as const) {
    if (key in out) {
      const cleaned = cleanMessage(out[key]);
      if (cleaned) out[key] = cleaned;
      else delete out[key];
    }
  }
  if (out.success === false && !out.error) {
    out.error = cleanMessage(out.message) || GENERIC_ERROR;
  }
  return out;
}

export async function safeParseJson<T = any>(res: Response): Promise<T> {
  const fail = (error: string): T => ({ success: false, error }) as unknown as T;

  if (!res || typeof (res as Response).text !== 'function') {
    return fail(GENERIC_ERROR);
  }
  const ok = (res as Response).ok === true;

  let contentType = '';
  try {
    contentType = res.headers?.get?.('content-type') || '';
    const declared = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > MAX_BODY_CHARS) {
      return fail('Data dari server terlalu besar. Coba lagi sebentar.');
    }
  } catch {
    // Header tidak terbaca bukan alasan menggagalkan body yang sah.
    contentType = '';
  }

  let text: string;
  try {
    text = await res.text();
  } catch {
    // Body sudah terbaca / koneksi putus di tengah: jangan lempar ke pemanggil.
    return fail('Gagal membaca data dari server. Coba lagi sebentar.');
  }
  if (typeof text !== 'string') return fail(INVALID_ERROR);
  if (text.length > MAX_BODY_CHARS) {
    return fail('Data dari server terlalu besar. Coba lagi sebentar.');
  }
  const trimmed = text.trim();

  if (!trimmed) {
    return (ok ? { success: true } : fail(GENERIC_ERROR)) as T;
  }

  const looksJson = /^[{["]/.test(trimmed);
  if (trimmed.startsWith('<') || (!/json/i.test(contentType) && !looksJson)) {
    return fail(ok ? INVALID_ERROR : GENERIC_ERROR);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
    // Double-encoded: string berisi JSON dibuka maks 2x.
    for (let i = 0; i < 2 && typeof parsed === 'string'; i += 1) {
      const inner = parsed.trim();
      if (!/^[{[]/.test(inner)) break;
      parsed = JSON.parse(inner);
    }
  } catch {
    return fail(ok ? 'Gagal membaca data JSON dari server.' : GENERIC_ERROR);
  }

  // JSON primitif ("null", "123", string polos) membuat pemanggil yang
  // membaca data.success ikut crash; perlakukan sebagai tidak valid.
  const normalized = normalizeParsed(parsed, ok);
  if (normalized === null) return fail(ok ? INVALID_ERROR : GENERIC_ERROR);
  return normalized as T;
}
