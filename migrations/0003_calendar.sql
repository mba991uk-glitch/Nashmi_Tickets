-- Short-lived, real provider price snapshots. No passenger details or offer IDs.
CREATE TABLE IF NOT EXISTS calendar_prices (
  key text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('LOADING','PRICE','NO_OFFER','ERROR')),
  amount numeric(15,3), currency text, claim text,
  expires_at timestamptz NOT NULL,
  CHECK (status <> 'PRICE' OR (amount IS NOT NULL AND amount >= 0 AND currency IS NOT NULL))
);
GRANT SELECT, INSERT, UPDATE ON calendar_prices TO nashmi_runtime;
