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
const clamp = (v: any, min: number, max: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
export function sanitizeSessionSettings(raw: any): SessionSettings {
  return {
    adminMinutes: clamp(raw?.adminMinutes, 15, 1440, SESSION_DEFAULTS.adminMinutes),
    userHours: clamp(raw?.userHours, 1, 720, SESSION_DEFAULTS.userHours),
    userRememberDays: clamp(raw?.userRememberDays, 1, 90, SESSION_DEFAULTS.userRememberDays),
    affiliateHours: clamp(raw?.affiliateHours, 1, 72, SESSION_DEFAULTS.affiliateHours),
  };
}
export async function loadSessionSettings(pool: any): Promise<SessionSettings> {
  try {
    const r = await pool.query('SELECT data FROM app_state WHERE id = $1', [KEY]);
    let d = r.rows[0]?.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    return sanitizeSessionSettings(d || {});
  } catch { return { ...SESSION_DEFAULTS }; }
}
export async function saveSessionSettings(pool: any, raw: any): Promise<SessionSettings> {
  const clean = sanitizeSessionSettings(raw);
  await pool.query(
    `INSERT INTO app_state (id, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [KEY, JSON.stringify(clean)],
  );
  return clean;
}
