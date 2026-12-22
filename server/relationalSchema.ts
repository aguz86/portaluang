// Skema relasional bertahap Portal Uang (Supabase/Postgres).
//
// app_state TETAP sumber utama baca/tulis aplikasi. Modul ini hanya
// menambah, secara aditif dan idempoten:
//   1. app_state.owner_email (kolom generated dari id) + indeksnya,
//      agar query per pemilik tidak lagi memindai id LIKE '%@%'.
//   2. Tabel mirror relasional portal_users, portal_user_workspaces,
//      portal_payments, portal_contact_tickets, portal_reviews yang
//      di-backfill dari app_state, disegarkan berkala, dan baris yang
//      terhapus dari sumber ikut terhapus dari mirror (prune).
// Tidak ada baris app_state yang diubah/dihapus. Satu fitur baca
// (jumlah pengguna terdaftar, server/userCount.ts) memakai mirror
// hanya bila sinkron terakhir segar dan jumlahnya sama persis dengan
// sumber app_state; selain itu kembali ke hitung app_state. Dan
// kredensial (user_auth_*, admin, OTP) tidak pernah dimirror.
// Field sensitif tingkat atas (hash kata sandi, token, nomor ponsel,
// QR/VA pembayaran) dibuang dari salinan mirror.
//
// RLS diaktifkan tanpa policy pada tabel baru: akses anon/authenticated
// lewat PostgREST Supabase tertutup; koneksi server DATABASE_URL
// (pemilik tabel) tetap bisa membaca/menulis mirror.
//
// Matikan dengan RELATIONAL_SCHEMA=off bila perlu. Kegagalan di sini
// tidak pernah menggagalkan request: hanya dicatat di log dan dicoba
// lagi pada jadwal berikutnya.

// Setegas email akun: lokal tanpa titik tepi/dobel, label domain tidak
// diawali/diakhiri hubung, TLD huruf >=2 atau punycode xn--.
const EMAIL_SQL = String.raw`'^[A-Za-z0-9_%+-]+(\.[A-Za-z0-9_%+-]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*\.([A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$'`;

const OWNER_EMAIL_EXPR = `
  CASE
    WHEN starts_with(id, 'user_profile_')
      AND substr(id, 14) ~ ${EMAIL_SQL}
      THEN lower(substr(id, 14))
    WHEN starts_with(id, 'user_auth_')
      AND substr(id, 11) ~ ${EMAIL_SQL}
      THEN lower(substr(id, 11))
    WHEN id ~ ${EMAIL_SQL}
      THEN lower(id)
    ELSE NULL
  END`;

const DDL = `
CREATE TABLE IF NOT EXISTS app_state (
  id VARCHAR(255) PRIMARY KEY,
  data JSONB,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE app_state ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_state'
      AND column_name = 'owner_email'
  ) THEN
    ALTER TABLE app_state
      ADD COLUMN owner_email TEXT GENERATED ALWAYS AS (${OWNER_EMAIL_EXPR}) STORED;
  END IF;
END $$;

-- Bila owner_email sudah ada sebagai kolom biasa (mis. dibuat manual),
-- isi dari id. Kolom generated tidak boleh di-UPDATE, jadi dilewati.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_state'
      AND column_name = 'owner_email' AND is_generated = 'NEVER'
  ) THEN
    UPDATE app_state SET owner_email = (${OWNER_EMAIL_EXPR})
    WHERE owner_email IS DISTINCT FROM (${OWNER_EMAIL_EXPR});
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS app_state_owner_email_idx
  ON app_state (owner_email) WHERE owner_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_state_owner_updated_idx
  ON app_state (owner_email, updated_at DESC) WHERE owner_email IS NOT NULL;

CREATE OR REPLACE FUNCTION portal_safe_timestamptz(value TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT;
  ts TIMESTAMPTZ;
BEGIN
  IF value IS NULL THEN
    RETURN NULL;
  END IF;
  -- Tempelan fullwidth/zero-width dikanonikkan dulu; epoch detik (10
  -- digit) dan milidetik (13 digit) dulu ditolak sehingga tanggal
  -- dibuat jatuh NOW() dan urutan DISTINCT ON ikut salah.
  v := btrim(replace(replace(replace(
    translate(value, '０１２３４５６７８９', '0123456789'),
    chr(8203), ''), chr(8204), ''), chr(65279), ''));
  IF v = '' THEN
    RETURN NULL;
  END IF;
  IF v ~ '^[0-9]{13}$' THEN
    ts := to_timestamp(v::BIGINT / 1000.0);
  ELSIF v ~ '^[0-9]{10}$' THEN
    ts := to_timestamp(v::BIGINT);
  ELSIF v ~ '^[0-9]+$' THEN
    RETURN NULL;
  ELSE
    ts := v::TIMESTAMPTZ;
  END IF;
  IF EXTRACT(YEAR FROM ts) NOT BETWEEN 2020 AND 2100 THEN
    RETURN NULL;
  END IF;
  RETURN ts;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- Email pemilik dari payload koleksi: bentuk header/mailto/fullwidth/
-- titik akar tunggal dulu jadi NULL sehingga mirror kehilangan pemilik.
CREATE OR REPLACE FUNCTION portal_clean_email(value TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT;
BEGIN
  IF value IS NULL THEN
    RETURN NULL;
  END IF;
  v := btrim(replace(replace(replace(
    translate(value, '＠．', '@.'),
    chr(8203), ''), chr(8204), ''), chr(65279), ''));
  IF v ~* '^mailto:' THEN
    v := split_part(btrim(regexp_replace(v, '^mailto:', '', 'i')), '?', 1);
  END IF;
  IF position('<' in v) > 0 AND position('>' in v) > position('<' in v) THEN
    v := btrim(substr(v, position('<' in v) + 1,
                      position('>' in v) - position('<' in v) - 1));
  END IF;
  v := lower(btrim(v));
  IF right(v, 1) = '.' THEN
    v := left(v, -1);
  END IF;
  IF v ~ ${EMAIL_SQL} THEN
    RETURN v;
  END IF;
  RETURN NULL;
END;
$$;

-- Nominal pembayaran: tempelan tergrup Indonesia/Inggris, awalan Rp,
-- dan digit fullwidth dulu jadi NULL di mirror padahal sah.
CREATE OR REPLACE FUNCTION portal_safe_amount(value TEXT)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT;
BEGIN
  IF value IS NULL THEN
    RETURN NULL;
  END IF;
  v := btrim(replace(replace(replace(
    translate(value, '０１２３４５６７８９', '0123456789'),
    chr(8203), ''), chr(8204), ''), chr(65279), ''));
  v := btrim(regexp_replace(v, '^rp\\s*', '', 'i'));
  IF v ~ '^[0-9]{1,12}(\\.[0-9]{1,2})?$' THEN
    RETURN v::NUMERIC;
  END IF;
  IF v ~ '^[0-9]{1,3}(\\.[0-9]{3})+(,[0-9]{1,2})?$' THEN
    RETURN replace(replace(v, '.', ''), ',', '.')::NUMERIC;
  END IF;
  IF v ~ '^[0-9]{1,3}(,[0-9]{3})+(\\.[0-9]{1,2})?$' THEN
    RETURN replace(v, ',', '')::NUMERIC;
  END IF;
  IF v ~ '^[0-9]{1,12},[0-9]{1,2}$' THEN
    RETURN replace(v, ',', '.')::NUMERIC;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE TABLE IF NOT EXISTS portal_schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_users (
  owner_email TEXT PRIMARY KEY
    CHECK (owner_email ~ ${EMAIL_SQL}),
  display_name TEXT,
  city TEXT,
  profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_user_workspaces (
  owner_email TEXT PRIMARY KEY
    REFERENCES portal_users(owner_email) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS portal_user_workspaces_updated_idx
  ON portal_user_workspaces (updated_at DESC);

CREATE TABLE IF NOT EXISTS portal_payments (
  merchant_order_id TEXT PRIMARY KEY,
  owner_email TEXT,
  status TEXT,
  plan_id TEXT,
  amount NUMERIC(14,2),
  payment_method TEXT,
  payment_type TEXT,
  expires_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS portal_payments_owner_created_idx
  ON portal_payments (owner_email, created_at DESC)
  WHERE owner_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS portal_payments_status_created_idx
  ON portal_payments (status, created_at DESC);

CREATE TABLE IF NOT EXISTS portal_contact_tickets (
  ticket_number TEXT PRIMARY KEY,
  owner_email TEXT,
  status TEXT,
  subject TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS portal_contact_tickets_owner_created_idx
  ON portal_contact_tickets (owner_email, created_at DESC)
  WHERE owner_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS portal_contact_tickets_status_created_idx
  ON portal_contact_tickets (status, created_at DESC);

CREATE TABLE IF NOT EXISTS portal_reviews (
  id TEXT PRIMARY KEY,
  owner_email TEXT,
  status TEXT,
  rating SMALLINT CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS portal_reviews_owner_idx
  ON portal_reviews (owner_email) WHERE owner_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS portal_reviews_status_created_idx
  ON portal_reviews (status, created_at DESC);

ALTER TABLE app_state ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON app_state FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON app_state FROM authenticated;
  END IF;
END $$;
ALTER TABLE portal_schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_user_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_contact_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_reviews ENABLE ROW LEVEL SECURITY;

-- Penanda sinkron mirror terakhir yang tuntas (backfill + prune semua
-- langkah berhasil). Jalur baca mirror wajib memeriksa kesegarannya.
CREATE TABLE IF NOT EXISTS portal_mirror_sync_state (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE portal_mirror_sync_state ENABLE ROW LEVEL SECURITY;

INSERT INTO portal_schema_migrations (version, name)
VALUES
  (1, 'owner_email index and relational mirror tables'),
  (2, 'mirror delete sync and guarded user-count read')
ON CONFLICT (version) DO NOTHING;
`;

// Backfill idempoten dari app_state. Setiap pernyataan berdiri sendiri
// agar satu kegagalan tidak membatalkan yang lain dan app_state tidak
// pernah disentuh selain dibaca.
const BACKFILL: Array<{ name: string; sql: string }> = [
  {
    name: 'portal_users',
    sql: `
INSERT INTO portal_users (owner_email, display_name, city, profile, source_updated_at)
SELECT
  owner_email,
  NULLIF(btrim(CASE WHEN jsonb_typeof(data->'name') = 'string' THEN data->>'name'
                    WHEN jsonb_typeof(data->'fullName') = 'string' THEN data->>'fullName'
                    ELSE '' END), ''),
  NULLIF(btrim(CASE WHEN jsonb_typeof(data->'city') = 'string' THEN data->>'city' ELSE '' END), ''),
  COALESCE(data, '{}'::jsonb)
    - 'passwordHash' - 'password' - 'token' - 'apiKey' - 'secret'
    - 'accessToken' - 'refreshToken' - 'sessionToken' - 'otp' - 'pin' - 'pinHash'
    - 'phoneNumber' - 'phone' - 'whatsapp'
    - 'access_token' - 'refresh_token' - 'session_token' - 'api_key'
    - 'privateKey' - 'clientSecret' - 'otpCode' - 'totpSecret'
    - 'twoFactorSecret' - 'recoveryCodes' - 'backupCodes',
  updated_at
FROM app_state
WHERE owner_email IS NOT NULL
  AND lower(id) = 'user_profile_' || owner_email
  AND jsonb_typeof(COALESCE(data, '{}'::jsonb)) = 'object'
ON CONFLICT (owner_email) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  city = EXCLUDED.city,
  profile = EXCLUDED.profile,
  source_updated_at = EXCLUDED.source_updated_at,
  updated_at = NOW()
WHERE portal_users.source_updated_at IS DISTINCT FROM EXCLUDED.source_updated_at
   OR portal_users.profile IS DISTINCT FROM EXCLUDED.profile`,
  },
  {
    // User yang hanya punya baris sync (belum ada profil) tetap tercatat
    // agar workspace-nya punya induk relasional.
    name: 'portal_users_sync_only',
    sql: `
INSERT INTO portal_users (owner_email)
SELECT DISTINCT owner_email
FROM app_state
WHERE owner_email IS NOT NULL AND lower(id) = owner_email
ON CONFLICT (owner_email) DO NOTHING`,
  },
  {
    name: 'portal_user_workspaces',
    sql: `
INSERT INTO portal_user_workspaces (owner_email, data, source_updated_at)
SELECT
  owner_email,
  COALESCE(data, '{}'::jsonb)
    - 'passwordHash' - 'password' - 'token' - 'apiKey' - 'secret'
    - 'accessToken' - 'refreshToken' - 'sessionToken' - 'otp' - 'pin' - 'pinHash'
    - 'phoneNumber' - 'phone' - 'whatsapp'
    - 'access_token' - 'refresh_token' - 'session_token' - 'api_key'
    - 'privateKey' - 'clientSecret' - 'otpCode' - 'totpSecret'
    - 'twoFactorSecret' - 'recoveryCodes' - 'backupCodes',
  updated_at
FROM app_state
WHERE owner_email IS NOT NULL
  AND lower(id) = owner_email
  AND jsonb_typeof(COALESCE(data, '{}'::jsonb)) = 'object'
ON CONFLICT (owner_email) DO UPDATE SET
  data = EXCLUDED.data,
  source_updated_at = EXCLUDED.source_updated_at,
  updated_at = NOW()
WHERE portal_user_workspaces.source_updated_at IS DISTINCT FROM EXCLUDED.source_updated_at`,
  },
  {
    name: 'portal_payments',
    sql: `
INSERT INTO portal_payments (
  merchant_order_id, owner_email, status, plan_id, amount,
  payment_method, payment_type, expires_at, paid_at, payload,
  created_at, updated_at
)
SELECT DISTINCT ON (btrim(tx->>'merchantOrderId'))
  btrim(tx->>'merchantOrderId'),
  COALESCE(portal_clean_email(tx->>'email'),
           portal_clean_email(tx->>'userId')),
  NULLIF(btrim(tx->>'status'), ''),
  NULLIF(btrim(tx->>'planId'), ''),
  portal_safe_amount(tx->>'amount'),
  NULLIF(btrim(tx->>'paymentMethod'), ''),
  NULLIF(btrim(tx->>'paymentType'), ''),
  portal_safe_timestamptz(tx->>'expiresAt'),
  portal_safe_timestamptz(tx->>'paidAt'),
  tx - 'phoneNumber' - 'phone' - 'qrString' - 'paymentUrl' - 'vaNumber'
     - 'paymentCode' - 'duitkuResponse' - 'token' - 'apiKey' - 'secret'
     - 'password' - 'passwordHash' - 'otp' - 'pin' - 'pinHash'
     - 'qr_string' - 'payment_url' - 'va_number' - 'payment_code'
     - 'access_token' - 'refresh_token' - 'session_token' - 'api_key'
     - 'privateKey' - 'clientSecret' - 'otpCode' - 'totpSecret',
  COALESCE(portal_safe_timestamptz(tx->>'createdAt'), NOW()),
  NOW()
FROM app_state,
     LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(data) = 'array' THEN data ELSE '[]'::jsonb END
     ) AS tx
WHERE id = 'duitku_transactions'
  AND jsonb_typeof(tx) = 'object'
  AND COALESCE(btrim(tx->>'merchantOrderId'), '') <> ''
ORDER BY btrim(tx->>'merchantOrderId'),
         COALESCE(portal_safe_timestamptz(tx->>'createdAt'), NOW()) DESC
ON CONFLICT (merchant_order_id) DO UPDATE SET
  owner_email = EXCLUDED.owner_email,
  status = EXCLUDED.status,
  plan_id = EXCLUDED.plan_id,
  amount = EXCLUDED.amount,
  payment_method = EXCLUDED.payment_method,
  payment_type = EXCLUDED.payment_type,
  expires_at = EXCLUDED.expires_at,
  paid_at = EXCLUDED.paid_at,
  payload = EXCLUDED.payload,
  updated_at = NOW()
WHERE portal_payments.payload IS DISTINCT FROM EXCLUDED.payload`,
  },
  {
    name: 'portal_contact_tickets',
    sql: `
INSERT INTO portal_contact_tickets (
  ticket_number, owner_email, status, subject, payload, created_at, updated_at
)
SELECT DISTINCT ON (btrim(ticket->>'ticketNumber'))
  btrim(ticket->>'ticketNumber'),
  portal_clean_email(ticket->>'email'),
  NULLIF(btrim(ticket->>'status'), ''),
  NULLIF(btrim(ticket->>'subject'), ''),
  ticket - 'token' - 'apiKey' - 'secret' - 'password' - 'passwordHash' - 'otp'
     - 'access_token' - 'refresh_token' - 'session_token' - 'api_key'
     - 'privateKey' - 'clientSecret' - 'otpCode' - 'totpSecret'
     - 'twoFactorSecret' - 'recoveryCodes' - 'backupCodes' - 'pin' - 'pinHash',
  COALESCE(portal_safe_timestamptz(ticket->>'createdAt'), NOW()),
  COALESCE(portal_safe_timestamptz(ticket->>'updatedAt'), NOW())
FROM app_state,
     LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(data->'tickets') = 'array'
            THEN data->'tickets' ELSE '[]'::jsonb END
     ) AS ticket
WHERE id = 'contact_tickets'
  AND jsonb_typeof(ticket) = 'object'
  AND COALESCE(btrim(ticket->>'ticketNumber'), '') <> ''
ORDER BY btrim(ticket->>'ticketNumber'),
         COALESCE(portal_safe_timestamptz(ticket->>'updatedAt'), NOW()) DESC
ON CONFLICT (ticket_number) DO UPDATE SET
  owner_email = EXCLUDED.owner_email,
  status = EXCLUDED.status,
  subject = EXCLUDED.subject,
  payload = EXCLUDED.payload,
  updated_at = EXCLUDED.updated_at
WHERE portal_contact_tickets.payload IS DISTINCT FROM EXCLUDED.payload`,
  },
  {
    name: 'portal_reviews',
    sql: `
INSERT INTO portal_reviews (
  id, owner_email, status, rating, payload, created_at, updated_at
)
SELECT DISTINCT ON (btrim(review->>'id'))
  btrim(review->>'id'),
  portal_clean_email(review->>'email'),
  NULLIF(btrim(review->>'status'), ''),
  CASE WHEN btrim(translate(COALESCE(review->>'rating', ''),
             '０１２３４５６７８９', '0123456789')) ~ '^[1-5](\\.0+)?$'
       THEN left(btrim(translate(review->>'rating',
             '０１２３４５６７８９', '0123456789')), 1)::SMALLINT END,
  review - 'token' - 'apiKey' - 'secret' - 'password' - 'passwordHash' - 'otp'
     - 'access_token' - 'refresh_token' - 'session_token' - 'api_key'
     - 'privateKey' - 'clientSecret' - 'otpCode' - 'totpSecret'
     - 'twoFactorSecret' - 'recoveryCodes' - 'backupCodes' - 'pin' - 'pinHash',
  COALESCE(portal_safe_timestamptz(review->>'createdAt'), NOW()),
  COALESCE(
    portal_safe_timestamptz(review->>'moderatedAt'),
    portal_safe_timestamptz(review->>'createdAt'),
    NOW()
  )
FROM app_state,
     LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(data) = 'array' THEN data ELSE '[]'::jsonb END
     ) AS review
WHERE id = 'user_reviews'
  AND jsonb_typeof(review) = 'object'
  AND COALESCE(btrim(review->>'id'), '') <> ''
ORDER BY btrim(review->>'id'),
         COALESCE(portal_safe_timestamptz(review->>'createdAt'), NOW()) DESC
ON CONFLICT (id) DO UPDATE SET
  owner_email = EXCLUDED.owner_email,
  status = EXCLUDED.status,
  rating = EXCLUDED.rating,
  payload = EXCLUDED.payload,
  updated_at = EXCLUDED.updated_at
WHERE portal_reviews.payload IS DISTINCT FROM EXCLUDED.payload`,
  },
];

// Sinkron hapus: baris mirror yang sumbernya sudah tidak ada di
// app_state ikut terhapus, agar mirror tidak menyimpan data basi
// (termasuk data pribadi user yang sudah dihapus). Pengaman:
// - Koleksi array (payments/tickets/reviews) hanya di-prune bila baris
//   sumbernya ADA dan bentuknya array yang sah; sumber hilang/rusak
//   berarti lewati prune, bukan mengosongkan mirror.
// - Profil terhapus tetapi sync masih ada: user tetap tercatat,
//   field profilnya dikosongkan, bukan dibiarkan basi.
// - Workspace di-prune sebelum user (FK cascade tetap pengaman akhir).
const PRUNE: Array<{ name: string; sql: string }> = [
  {
    name: 'portal_user_workspaces_delete',
    sql: `
DELETE FROM portal_user_workspaces w
WHERE NOT EXISTS (
  SELECT 1 FROM app_state a
  WHERE a.owner_email = w.owner_email
    AND lower(a.id) = w.owner_email
    AND jsonb_typeof(COALESCE(a.data, '{}'::jsonb)) = 'object'
)`,
  },
  {
    name: 'portal_users_profile_cleared',
    sql: `
UPDATE portal_users u
SET display_name = NULL, city = NULL, profile = '{}'::jsonb,
    source_updated_at = NULL, updated_at = NOW()
WHERE NOT EXISTS (
    SELECT 1 FROM app_state a
    WHERE a.owner_email = u.owner_email
      AND lower(a.id) = 'user_profile_' || u.owner_email
      AND jsonb_typeof(COALESCE(a.data, '{}'::jsonb)) = 'object'
  )
  AND EXISTS (
    SELECT 1 FROM app_state a
    WHERE a.owner_email = u.owner_email AND lower(a.id) = u.owner_email
  )
  AND (u.display_name IS NOT NULL OR u.city IS NOT NULL
       OR u.profile <> '{}'::jsonb OR u.source_updated_at IS NOT NULL)`,
  },
  {
    name: 'portal_users_delete',
    sql: `
DELETE FROM portal_users u
WHERE NOT EXISTS (
    SELECT 1 FROM app_state a
    WHERE a.owner_email = u.owner_email
      AND lower(a.id) = 'user_profile_' || u.owner_email
      AND jsonb_typeof(COALESCE(a.data, '{}'::jsonb)) = 'object'
  )
  AND NOT EXISTS (
    SELECT 1 FROM app_state a
    WHERE a.owner_email = u.owner_email AND lower(a.id) = u.owner_email
  )`,
  },
  {
    name: 'portal_payments_delete',
    sql: `
DELETE FROM portal_payments p
WHERE EXISTS (
    SELECT 1 FROM app_state
    WHERE id = 'duitku_transactions' AND jsonb_typeof(data) = 'array'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM app_state, LATERAL jsonb_array_elements(data) AS tx
    WHERE id = 'duitku_transactions'
      AND btrim(tx->>'merchantOrderId') = p.merchant_order_id
  )`,
  },
  {
    name: 'portal_contact_tickets_delete',
    sql: `
DELETE FROM portal_contact_tickets t
WHERE EXISTS (
    SELECT 1 FROM app_state
    WHERE id = 'contact_tickets'
      AND jsonb_typeof(data->'tickets') = 'array'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM app_state, LATERAL jsonb_array_elements(data->'tickets') AS ticket
    WHERE id = 'contact_tickets'
      AND btrim(ticket->>'ticketNumber') = t.ticket_number
  )`,
  },
  {
    name: 'portal_reviews_delete',
    sql: `
DELETE FROM portal_reviews r
WHERE EXISTS (
    SELECT 1 FROM app_state
    WHERE id = 'user_reviews' AND jsonb_typeof(data) = 'array'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM app_state, LATERAL jsonb_array_elements(data) AS review
    WHERE id = 'user_reviews' AND btrim(review->>'id') = r.id
  )`,
  },
];

let running = false;
let scheduled = false;
const relationalOff = () =>
  ['off', 'false', '0', 'no', 'nonaktif', 'tidak-aktif', 'disabled', 'mati'].includes(
    (process.env.RELATIONAL_SCHEMA || '')
      .normalize('NFKC')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-'),
  );

export async function ensureRelationalSchema(pool: any): Promise<boolean> {
  if (!pool || !(process.env.DATABASE_URL || '').trim()) return false;
  if (relationalOff()) return false;
  if (running) return false;
  running = true;
  try {
    await pool.query(DDL);
    let complete = true;
    for (const step of [...BACKFILL, ...PRUNE]) {
      try {
        await pool.query(step.sql);
      } catch (err: any) {
        complete = false;
        console.error(`[DB Relational] Sinkron ${step.name} gagal, app_state tetap utuh:`, err?.message || err);
      }
    }
    // Penanda segar hanya maju bila backfill + prune tuntas semua;
    // sinkron sebagian tidak boleh membuka jalur baca mirror.
    if (complete) {
      await pool.query(
        `INSERT INTO portal_mirror_sync_state (id, last_synced_at)
         VALUES (TRUE, NOW())
         ON CONFLICT (id) DO UPDATE SET last_synced_at = NOW()`,
      );
    }
    const counts = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM portal_users) AS users,
         (SELECT COUNT(*)::int FROM portal_user_workspaces) AS workspaces,
         (SELECT COUNT(*)::int FROM portal_payments) AS payments,
         (SELECT COUNT(*)::int FROM portal_contact_tickets) AS tickets,
         (SELECT COUNT(*)::int FROM portal_reviews) AS reviews`,
    );
    const row = counts.rows[0] || {};
    console.log(
      `[DB Relational] owner_email + tabel mirror siap: users=${row.users ?? 0} workspaces=${row.workspaces ?? 0} payments=${row.payments ?? 0} tickets=${row.tickets ?? 0} reviews=${row.reviews ?? 0}`,
    );
    return true;
  } catch (err: any) {
    console.error('[DB Relational] Skema relasional belum terpasang, app_state tetap jalan:', err?.message || err);
    return false;
  } finally {
    running = false;
  }
}

// Jalan sesudah server naik (tidak menahan health check Altare), lalu
// segarkan mirror tiap 30 menit seirama autobackup. Satu instance
// Altare, jadi mutex dalam proses cukup; semua pernyataan idempoten.
export function scheduleRelationalSchemaSync(pool: any) {
  if (!pool || !(process.env.DATABASE_URL || '').trim()) return;
  if (relationalOff() || scheduled) return;
  scheduled = true;
  const run = () => { void ensureRelationalSchema(pool); };
  const firstTimer = setTimeout(run, 20 * 1000);
  const timer = setInterval(run, 30 * 60 * 1000);
  if (typeof (firstTimer as any).unref === 'function') (firstTimer as any).unref();
  if (typeof (timer as any).unref === 'function') (timer as any).unref();
}
