CREATE TABLE bookings (
 id uuid PRIMARY KEY, owner text NOT NULL, email_hash text NOT NULL, offer_key text NOT NULL, kind text NOT NULL CHECK(kind IN ('flights','hotels','adventures')),
 status text NOT NULL, payment_status text NOT NULL DEFAULT 'NONE', ticket_status text NOT NULL DEFAULT 'NOT_ISSUED',
 price numeric(15,3) NOT NULL CHECK(price>=0), currency text NOT NULL, markup numeric(5,2) NOT NULL CHECK(markup BETWEEN 0 AND 50), summary jsonb NOT NULL,
 encrypted_details text, prebook_id text UNIQUE, transaction_id text UNIQUE, payment_secret text, provider_id text UNIQUE, reference text, refund numeric(15,3), refund_currency text,
 expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT booking_offer_owner UNIQUE(owner,offer_key)
);
CREATE INDEX booking_email ON bookings(email_hash);
CREATE TABLE booking_events(id uuid PRIMARY KEY,booking_id uuid NOT NULL REFERENCES bookings(id),status text NOT NULL,payment_status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE otp_challenges(email_hash text PRIMARY KEY,code_hash text NOT NULL,attempts int NOT NULL DEFAULT 0,expires_at timestamptz NOT NULL,sent_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE rate_limits(key text PRIMARY KEY,count int NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE email_events(key text PRIMARY KEY,booking_id uuid REFERENCES bookings(id),status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE cancellation_quotes(booking_id uuid PRIMARY KEY REFERENCES bookings(id),quote jsonb NOT NULL,token text NOT NULL,expires_at timestamptz NOT NULL);
