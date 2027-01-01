-- Durable mail delivery state. Existing bookings and sent records are preserved.
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS encrypted_payload text;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS first_attempt_at timestamptz;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS lease_token text;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE email_events ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- Pre-phase-07 requests had no immutable payload. Their outcome cannot safely
-- be replayed with a changed request body or after Resend's idempotency window.
UPDATE email_events SET status='DELIVERY_REVIEW' WHERE status IN ('SENDING','NEEDS_RETRY') AND encrypted_payload IS NULL;
CREATE INDEX IF NOT EXISTS email_events_due_idx ON email_events(next_attempt_at) WHERE status IN ('NEEDS_RETRY','SENDING');
CREATE TABLE IF NOT EXISTS booking_document_jobs (
 key text PRIMARY KEY, booking_id uuid NOT NULL REFERENCES bookings(id),
 kind text NOT NULL CHECK(kind IN ('flight-confirmation','flight-ticket','hotel-voucher','hotel-invoice')),
 status text NOT NULL DEFAULT 'WAITING',
 attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_document_jobs_due_idx ON booking_document_jobs(next_attempt_at) WHERE status IN ('WAITING','RUNNING');
GRANT SELECT, INSERT, UPDATE ON booking_document_jobs TO nashmi_runtime;
-- Activation boundary: recover newly-confirmed bookings without mass-emailing
-- customers from historical test bookings at deployment.
CREATE TABLE IF NOT EXISTS email_outbox_activation (
 id text PRIMARY KEY, activated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO email_outbox_activation(id) VALUES ('phase07') ON CONFLICT DO NOTHING;
GRANT SELECT ON email_outbox_activation TO nashmi_runtime;
