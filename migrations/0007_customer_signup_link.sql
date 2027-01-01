-- Pending customer registration confirmed by a single-use email link.
-- Additive only: existing accounts, bookings and the running site are unaffected.
ALTER TABLE customer_signup_challenges ADD COLUMN IF NOT EXISTS encrypted_email text;
ALTER TABLE customer_signup_challenges ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE customer_signup_challenges ADD COLUMN IF NOT EXISTS token_hash text;
ALTER TABLE customer_signup_challenges ALTER COLUMN code_hash DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customer_signup_challenges_token_hash_idx ON customer_signup_challenges(token_hash);
