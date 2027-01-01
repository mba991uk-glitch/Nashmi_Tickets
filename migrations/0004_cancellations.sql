ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancellation_details jsonb;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancellation_check_at timestamptz;
CREATE INDEX IF NOT EXISTS booking_cancellation_due ON bookings(cancellation_check_at) WHERE status IN ('CANCEL_PENDING','CANCELLED');
CREATE TABLE IF NOT EXISTS provider_webhook_events(id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
