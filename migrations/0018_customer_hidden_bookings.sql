-- Customer-only visibility; never alter or delete the reservation or financial history.
CREATE TABLE customer_hidden_bookings (
 booking_id uuid NOT NULL REFERENCES bookings(id),
 email_hash text NOT NULL,
 hidden_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (booking_id, email_hash)
);
REVOKE UPDATE, DELETE ON customer_hidden_bookings FROM nashmi_runtime;
GRANT SELECT, INSERT ON customer_hidden_bookings TO nashmi_runtime;
