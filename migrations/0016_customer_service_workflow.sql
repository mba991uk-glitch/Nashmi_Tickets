-- Customer-service workflow: seven boxes inside «طلبات خدمة العملاء» only.
-- Additive columns + one events table; legacy statuses are mapped, no booking data is touched.
ALTER TABLE booking_service_requests ADD COLUMN IF NOT EXISTS unread boolean NOT NULL DEFAULT true;
ALTER TABLE booking_service_requests ADD COLUMN IF NOT EXISTS encrypted_workflow text;
ALTER TABLE booking_service_requests DROP CONSTRAINT IF EXISTS booking_service_requests_status_check;
UPDATE booking_service_requests SET status='AT_NUITEE' WHERE status IN ('IN_PROGRESS','WAITING_PROVIDER');
UPDATE booking_service_requests SET status='CLOSED' WHERE status='COMPLETED';
ALTER TABLE booking_service_requests ADD CONSTRAINT booking_service_requests_status_check
  CHECK (status IN ('NEW','AT_NUITEE','NUITEE_REPLIED','AT_CUSTOMER','PAID_EXECUTE','REJECTED','CLOSED'));
DROP INDEX IF EXISTS booking_service_requests_active_idx;
CREATE UNIQUE INDEX booking_service_requests_active_idx ON booking_service_requests (booking_id,category)
  WHERE status NOT IN ('CLOSED','REJECTED');
CREATE INDEX IF NOT EXISTS booking_service_requests_box_idx ON booking_service_requests (status,unread,updated_at DESC);

CREATE TABLE IF NOT EXISTS service_request_events (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES booking_service_requests(id),
 kind text NOT NULL CHECK (kind IN ('NUITEE_REPLY','REJECTED','CLOSED')),
 dedupe_key text NOT NULL UNIQUE,
 unread boolean NOT NULL DEFAULT true,
 encrypted_payload text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_request_events_box_idx ON service_request_events (kind,unread,created_at DESC);

-- Link an inbound support ticket to a service request when a Nuitee reply is matched.
-- The inbox page itself is unchanged; this only records the link.
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS service_request_id uuid REFERENCES booking_service_requests(id);
CREATE INDEX IF NOT EXISTS support_tickets_service_request_idx ON support_tickets (service_request_id) WHERE service_request_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON service_request_events TO nashmi_runtime;
