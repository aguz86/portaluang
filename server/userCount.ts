// Single source of truth for "registered users".
// A user exists when app_state holds either their profile row
// (user_profile_<email>) or their sync row (<email>). Both rows for the
// same person count once, and any other app_state key that merely
// contains "@" is ignored, so homepage, admin, and affiliate totals
// can never disagree.
// Email sah setegas email akun (selaras siteSettings): bagian lokal
// tanpa titik tepi/dobel, label domain tidak diawali/diakhiri hyphen,
// TLD huruf minimal 2 atau punycode xn--... — pola longgar lama
// menerima "a@-domain-.com" dan menolak TLD punycode sah, sehingga
// jalur JS dan SQL bisa beda hitungan untuk orang yang sama.
const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9](?:[A-Za-z0-9-]{0,57}[A-Za-z0-9])?)$/;

// Salin-tempel fullwidth/zero-width adalah orang yang sama: NFKC +
// buang karakter format agar "ａ＠ｂ.co" dan "a\u200b@b.co" tidak
// terhitung dua user (atau hilang) dibanding "a@b.co".
const normalizeId = (value: string): string =>
  value.normalize('NFKC').replace(/[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g, '').trim().toLowerCase();

export function registeredUserEmails(rows: Array<{ id: unknown }>): Set<string> {
  const emails = new Set<string>();
  if (!Array.isArray(rows)) return emails;
  for (const row of rows) {
    // id non-string (objek/angka dari data rusak) bukan email user;
    // jangan String(...) menjadi "[object Object]".
    if (typeof row?.id !== 'string') continue;
    const raw = normalizeId(row.id);
    const email = raw.startsWith('user_profile_') ? raw.slice('user_profile_'.length) : raw;
    if (EMAIL_RE.test(email)) emails.add(email);
  }
  return emails;
}

// Hitungan dari SQL wajib bilangan bulat >= 0. Nilai rusak (NaN/null)
// dilempar agar jalur fallback berikutnya dicoba — pemanggil tidak
// boleh menerima 0 palsu yang membuat angka homepage melompat.
const countOrThrow = (value: unknown): number => {
  // Number(null)/Number('')/Number([]) = 0 dan Number(true) = 1:
  // nilai rusak itu dulu lolos sebagai hitungan palsu. Hanya integer
  // >= 0 asli atau string digit desimal polos yang diterima.
  let count: number;
  if (typeof value === 'number') {
    count = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value.normalize('NFKC').trim())) {
    count = Number(value.normalize('NFKC').trim());
  } else {
    throw new Error('Hitungan pengguna tidak sah.');
  }
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Hitungan pengguna tidak sah.');
  }
  return count;
};

const isFresh = (value: unknown): boolean =>
  value === true || value === 1
  || (typeof value === 'string' && ['true', 't'].includes(value.trim().toLowerCase()));

// Selaras relationalSchema: false/0/no juga mematikan mirror, bukan
// hanya off — sebelumnya RELATIONAL_SCHEMA=false tetap membaca mirror.
const mirrorDisabled = (): boolean =>
  ['off', 'false', '0', 'no'].includes(
    (process.env.RELATIONAL_SCHEMA || '').normalize('NFKC').trim().toLowerCase(),
  );

export async function countRegisteredUsers(pool: any): Promise<number> {
  // Hitung di SQL: homepage tidak perlu mengunduh semua id user.
  // Normalisasi sama dengan registeredUserEmails (profil/sync = 1 orang).
  try {
    // Fitur baca pertama dari mirror relasional (portal_users), dengan
    // pengaman paritas: mirror hanya dipakai bila sinkron terakhir
    // (backfill + prune) segar <= 45 menit (tanggal masa depan korup
    // tidak dianggap segar selamanya) DAN jumlahnya sama persis
    // dengan hitung sumber app_state terindeks owner_email. Mirror
    // kosong/basi/berbeda, tabel belum ada, atau RELATIONAL_SCHEMA=off
    // semuanya jatuh ke hitung app_state di bawah, jadi angka homepage
    // tidak pernah lebih salah daripada sebelum mirror ada.
    if (!mirrorDisabled()) {
      const mirror = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM portal_users) AS mirror_count,
           (SELECT COUNT(DISTINCT lower(btrim(owner_email)))::int FROM app_state
             WHERE owner_email IS NOT NULL
               AND lower(btrim(owner_email)) ~ '^[^@[:space:].]+(\\.[^@[:space:].]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+([a-z]{2,}|xn--[a-z0-9]([a-z0-9-]*[a-z0-9])?)$'
               AND (lower(id) = lower(btrim(owner_email))
                    OR lower(id) = 'user_profile_' || lower(btrim(owner_email)))) AS source_count,
           EXISTS (
             SELECT 1 FROM portal_mirror_sync_state
             WHERE last_synced_at >= NOW() - INTERVAL '45 minutes'
               AND last_synced_at <= NOW() + INTERVAL '5 minutes'
           ) AS fresh`,
      );
      const row = mirror.rows[0] || {};
      if (isFresh(row.fresh)) {
        const mirrorCount = countOrThrow(row.mirror_count);
        if (mirrorCount === countOrThrow(row.source_count)) {
          return mirrorCount;
        }
      }
    }
  } catch {
    // Mirror/owner_email belum terpasang: lanjut hitung app_state.
  }
  try {
    // Jalur cepat: kolom owner_email terindeks (skema relasional
    // bertahap). Hanya baris profil/sync yang dihitung, bukan
    // user_auth_* yang juga punya owner_email.
    // owner_email berkapital/ber-spasi dulu tidak cocok id huruf kecil
    // dan owner_email bukan email ikut terhitung; normalisasi +
    // regex yang sama dengan jalur fallback.
    const indexed = await pool.query(
      `SELECT COUNT(DISTINCT lower(btrim(owner_email)))::int AS count
       FROM app_state
       WHERE owner_email IS NOT NULL
         AND lower(btrim(owner_email)) ~ '^[^@[:space:].]+(\\.[^@[:space:].]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+([a-z]{2,}|xn--[a-z0-9]([a-z0-9-]*[a-z0-9])?)$'
         AND (lower(id) = lower(btrim(owner_email))
              OR lower(id) = 'user_profile_' || lower(btrim(owner_email)))`,
    );
    return countOrThrow(indexed.rows[0]?.count);
  } catch {
    try {
      // Underscore di LIKE adalah wildcard: escape agar kunci mirip
      // "userXprofileY<email>" tidak ikut terhitung sebagai profil.
      const result = await pool.query(
        `SELECT COUNT(DISTINCT email)::int AS count FROM (
           SELECT lower(CASE WHEN id LIKE 'user\\_profile\\_%' ESCAPE '\\' THEN substr(id, 14) ELSE id END) AS email
           FROM app_state WHERE id LIKE '%@%'
         ) t
         WHERE email ~ '^[^@[:space:].]+(\\.[^@[:space:].]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+([a-z]{2,}|xn--[a-z0-9]([a-z0-9-]*[a-z0-9])?)$'`,
      );
      return countOrThrow(result.rows[0]?.count);
    } catch {
      const result = await pool.query("SELECT id FROM app_state WHERE id LIKE '%@%'");
      return registeredUserEmails(result.rows).size;
    }
  }
}
