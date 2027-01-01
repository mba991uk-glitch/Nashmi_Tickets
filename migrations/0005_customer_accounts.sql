CREATE TABLE IF NOT EXISTS customer_accounts (
 id uuid PRIMARY KEY,
 email_hash text NOT NULL UNIQUE,
 encrypted_email text NOT NULL,
 password_hash text NOT NULL,
 auth_version integer NOT NULL DEFAULT 1,
 reset_token_hash text UNIQUE,
 reset_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS customer_auth_sessions (
 token_hash text PRIMARY KEY,
 email_hash text NOT NULL,
 account_id uuid REFERENCES customer_accounts(id) ON DELETE CASCADE,
 auth_version integer,
 owner_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_auth_sessions_email_idx ON customer_auth_sessions(email_hash);
CREATE INDEX IF NOT EXISTS customer_auth_sessions_expiry_idx ON customer_auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS customer_signup_challenges (
 email_hash text PRIMARY KEY,
 code_hash text NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS customer_auth_events (
 id uuid PRIMARY KEY,
 email_hash text,
 event text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_auth_events_created_idx ON customer_auth_events(created_at);
