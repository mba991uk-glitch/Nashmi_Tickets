-- A dedicated singleton, separate from public site settings and staff accounts.
CREATE TABLE IF NOT EXISTS admin_owner_access (
 id text PRIMARY KEY CHECK (id = 'owner'),
 bootstrap_fingerprint text NOT NULL CHECK (bootstrap_fingerprint ~ '^[a-f0-9]{64}$'),
 access_hash text NOT NULL CHECK (access_hash ~ '^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{64}$'),
 revision uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON admin_owner_access TO nashmi_runtime;
