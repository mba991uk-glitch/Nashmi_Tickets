-- Encrypted customer profile and pending email change. Additive only.
ALTER TABLE customer_accounts ADD COLUMN IF NOT EXISTS encrypted_profile text;
ALTER TABLE customer_accounts ADD COLUMN IF NOT EXISTS pending_email_encrypted text;
ALTER TABLE customer_accounts ADD COLUMN IF NOT EXISTS email_change_code_hash text;
ALTER TABLE customer_accounts ADD COLUMN IF NOT EXISTS email_change_expires_at timestamptz;
ALTER TABLE customer_accounts ADD COLUMN IF NOT EXISTS email_change_token_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_email_change_token_idx ON customer_accounts(email_change_token_hash);
