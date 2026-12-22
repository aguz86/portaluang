// Single source of truth for "registered users".
// A user exists when app_state holds either their profile row
// (user_profile_<email>) or their sync row (<email>). Both rows for the
// same person count once, and any other app_state key that merely
// contains "@" is ignored, so homepage, admin, and affiliate totals
// can never disagree.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function registeredUserEmails(rows: Array<{ id: unknown }>): Set<string> {
  const emails = new Set<string>();
  for (const row of rows || []) {
    const raw = String(row?.id || '').trim().toLowerCase();
    const email = raw.startsWith('user_profile_') ? raw.slice('user_profile_'.length) : raw;
    if (EMAIL_RE.test(email)) emails.add(email);
  }
  return emails;
}

export async function countRegisteredUsers(pool: any): Promise<number> {
  // Hitung di SQL: homepage tidak perlu mengunduh semua id user.
  // Normalisasi sama dengan registeredUserEmails (profil/sync = 1 orang).
  try {
    // Jalur cepat: kolom owner_email terindeks (skema relasional
    // bertahap). Hanya baris profil/sync yang dihitung, bukan
    // user_auth_* yang juga punya owner_email.
    const indexed = await pool.query(
      `SELECT COUNT(DISTINCT owner_email)::int AS count
       FROM app_state
       WHERE owner_email IS NOT NULL
         AND (lower(id) = owner_email OR id = 'user_profile_' || owner_email)`,
    );
    return Number(indexed.rows[0]?.count || 0);
  } catch {
    try {
      const result = await pool.query(
        `SELECT COUNT(DISTINCT email)::int AS count FROM (
           SELECT lower(CASE WHEN id LIKE 'user_profile_%' THEN substr(id, 14) ELSE id END) AS email
           FROM app_state WHERE id LIKE '%@%'
         ) t
         WHERE email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'`,
      );
      return Number(result.rows[0]?.count || 0);
    } catch {
      const result = await pool.query("SELECT id FROM app_state WHERE id LIKE '%@%'");
      return registeredUserEmails(result.rows).size;
    }
  }
}
