-- Phase 06: additive customer service requests; no update to existing bookings.
CREATE TABLE IF NOT EXISTS booking_service_requests (
 id uuid PRIMARY KEY,
 booking_id uuid NOT NULL REFERENCES bookings(id),
 category text NOT NULL CHECK(category IN ('help','booking_issue','payment','refund','ticket','flight_change','name_correction','baggage','seat','hotel_change','hotel_checkin')),
 status text NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW','IN_PROGRESS','WAITING_PROVIDER','COMPLETED')),
 encrypted_message text NOT NULL,
 encrypted_history text NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_service_requests_booking_idx ON booking_service_requests (booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS booking_service_requests_queue_idx ON booking_service_requests (status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS booking_service_requests_active_idx ON booking_service_requests (booking_id,category) WHERE status <> 'COMPLETED';
GRANT SELECT, INSERT, UPDATE ON booking_service_requests TO nashmi_runtime;
