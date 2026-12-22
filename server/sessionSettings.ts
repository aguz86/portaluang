// Pengaturan durasi sesi admin & user, diatur dari dashboard admin,
// tersimpan di Supabase app_state kunci session_settings.
// Berlaku untuk login berikutnya; sesi yang sudah berjalan memakai
// masa berlaku saat diterbitkan. Sesi admin kedaluwarsa wajib login
// ulang dengan kode Authenticator 6 digit.
export interface SessionSettings {
  adminMinutes: number;      // 15..1440 (maks 24 jam), bawaan 60
  userHours: number;         // 1..720 (maks 30 hari), bawaan 24
  userRememberDays: number;  // 1..90, bawaan 30
  affiliateHours: number;    // 1..72, bawaan 12
}
export const SESSION_DEFAULTS: SessionSettings = {
  adminMinutes: 60, userHours: 24, userRememberDays: 30, affiliateHours: 12,
};
const KEY = 'session_settings';

/**
 * Durasi hanya dari number finite atau string desimal polos/tergrup
 * ("1.440" menit, "60,5", fullwidth/zero-width salin-tempel
 * dinormalisasi). Boolean/null/kosong/array/hex/notasi ilmiah dari
 * data rusak sebelumnya jadi nilai minimum nyata (Number(null)=0
 * dijepit ke 15 menit admin / 1 jam user) — sekarang jatuh ke nilai
 * dasar (tersimpan/bawaan), bukan mengubah durasi diam-diam.
 */
function plainNumber(value: any): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (/^[+-]?\d{1,3}(?:[. ]\d{3})+$/.test(text)) {
    const grouped = Number(text.replace(/[. ]/g, ''));
    return Number.isFinite(grouped) ? grouped : null;
  }
  if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(text)) return null;
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const clamp = (v: any, min: number, max: number, dflt: number) => {
  const parsed = plainNumber(v);
  if (parsed === null) return dflt;
  return Math.min(max, Math.max(min, Math.round(parsed)));
};

/**
 * Field yang hilang/rusak jatuh ke `base` per field. Saat memuat,
 * base adalah bawaan; saat menyimpan, base adalah nilai tersimpan,
 * jadi simpan parsial tidak mereset durasi lain ke bawaan.
 */
export function sanitizeSessionSettings(raw: any, base: SessionSettings = SESSION_DEFAULTS): SessionSettings {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const fallback = base && typeof base === 'object' ? base : SESSION_DEFAULTS;
  return {
    adminMinutes: clamp(src.adminMinutes, 15, 1440, clamp(fallback.adminMinutes, 15, 1440, SESSION_DEFAULTS.adminMinutes)),
    userHours: clamp(src.userHours, 1, 720, clamp(fallback.userHours, 1, 720, SESSION_DEFAULTS.userHours)),
    userRememberDays: clamp(src.userRememberDays, 1, 90, clamp(fallback.userRememberDays, 1, 90, SESSION_DEFAULTS.userRememberDays)),
    affiliateHours: clamp(src.affiliateHours, 1, 72, clamp(fallback.affiliateHours, 1, 72, SESSION_DEFAULTS.affiliateHours)),
  };
}

export async function loadSessionSettings(pool: any): Promise<SessionSettings> {
  try {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [KEY]);
    let d = r.rows[0]?.data;
    // Data bisa tersimpan sebagai string JSON, termasuk ter-encode
    // dua kali oleh jalur lama; buka maks dua lapis.
    for (let i = 0; i < 2 && typeof d === 'string'; i++) {
      try { d = JSON.parse(d); } catch { d = null; break; }
    }
    return sanitizeSessionSettings(d);
  } catch { return { ...SESSION_DEFAULTS }; }
}

export async function saveSessionSettings(pool: any, raw: any): Promise<SessionSettings> {
  // Gabung dengan nilai tersimpan: body parsial/kosong tidak lagi
  // mereset semua durasi sesi ke bawaan.
  const current = await loadSessionSettings(pool);
  const clean = sanitizeSessionSettings(raw, current);
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [KEY, JSON.stringify(clean)],
  );
  return clean;
}
