CREATE TABLE support_tickets (
 id uuid PRIMARY KEY,
 mailbox text NOT NULL CHECK (mailbox IN ('support@nashmitickets.com','booking@nashmitickets.com','info@nashmitickets.com')),
 sender_hash text NOT NULL,
 encrypted_contact text NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','WAITING','CLOSED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_tickets_queue_idx ON support_tickets(status,updated_at DESC);
CREATE TABLE support_messages (
 id uuid PRIMARY KEY,
 ticket_id uuid NOT NULL REFERENCES support_tickets(id),
 direction text NOT NULL CHECK (direction IN ('IN','OUT')),
 inbound_id text UNIQUE,
 message_hash text,
 encrypted_payload text NOT NULL,
 status text NOT NULL CHECK (status IN ('RECEIVED','NEEDS_RETRY','SENDING','SENT','DELIVERY_REVIEW')),
 provider_message_id text,
 lease_token text,
 first_attempt_at timestamptz,
 next_attempt_at timestamptz,
 attempt_count integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((direction='IN' AND inbound_id IS NOT NULL AND status='RECEIVED') OR (direction='OUT' AND inbound_id IS NULL AND status<>'RECEIVED'))
);
CREATE INDEX support_messages_ticket_idx ON support_messages(ticket_id,created_at,id);
CREATE INDEX support_messages_thread_idx ON support_messages(message_hash) WHERE message_hash IS NOT NULL;
CREATE INDEX support_messages_retry_idx ON support_messages(next_attempt_at) WHERE status IN ('SENDING','NEEDS_RETRY');
CREATE TABLE support_sync_state (
 id text PRIMARY KEY,
 cursor text,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON support_tickets, support_messages, support_sync_state TO nashmi_runtime;
