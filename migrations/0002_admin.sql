CREATE TABLE site_settings (
 id text PRIMARY KEY CHECK(id='site'), value jsonb NOT NULL, version integer NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_staff (
 id uuid PRIMARY KEY, username text UNIQUE NOT NULL, display_name text NOT NULL, role text NOT NULL CHECK(role IN ('operations','finance','content','viewer')),
 access_hash text NOT NULL, encrypted_totp text NOT NULL, enabled boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_audit (
 id uuid PRIMARY KEY, actor text NOT NULL, action text NOT NULL, target text NOT NULL, detail jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_created ON admin_audit(created_at DESC);
CREATE INDEX booking_created_idx ON bookings(created_at DESC);
CREATE INDEX booking_status_idx ON bookings(status);
