-- Additive, immutable finance evidence revisions. No updates of prior bookings.
CREATE TABLE IF NOT EXISTS booking_finance_records (
 booking_id uuid NOT NULL REFERENCES bookings(id),
 version integer NOT NULL CHECK (version > 0),
 currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
 commission_due numeric(15,3) CHECK (commission_due >= 0),
 commission_paid numeric(15,3) CHECK (commission_paid >= 0),
 provider_fees numeric(15,3) CHECK (provider_fees >= 0),
 other_costs numeric(15,3) CHECK (other_costs >= 0),
 complete boolean NOT NULL DEFAULT false,
 evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 3 AND 150),
 actor text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (booking_id,version),
 CHECK (commission_due IS NULL OR commission_paid IS NULL OR commission_paid <= commission_due),
 CHECK (NOT complete OR (commission_due IS NOT NULL AND commission_paid IS NOT NULL AND commission_paid = commission_due AND provider_fees IS NOT NULL AND other_costs IS NOT NULL))
);
GRANT SELECT, INSERT ON booking_finance_records TO nashmi_runtime;
CREATE TABLE IF NOT EXISTS provider_usage_daily (
 day date NOT NULL,
 operation text NOT NULL,
 requests integer NOT NULL DEFAULT 0,
 failures integer NOT NULL DEFAULT 0,
 transport_failures integer NOT NULL DEFAULT 0,
 rate_limited integer NOT NULL DEFAULT 0,
 latency_ms bigint NOT NULL DEFAULT 0,
 last_status integer,
 last_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (day,operation)
);
GRANT SELECT, INSERT, UPDATE ON provider_usage_daily TO nashmi_runtime;
CREATE INDEX IF NOT EXISTS booking_events_finance_idx ON booking_events(booking_id,status,payment_status);
