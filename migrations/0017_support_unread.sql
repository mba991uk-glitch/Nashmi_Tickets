-- Durable inbox notifications: count unread tickets, not individual messages.
ALTER TABLE support_tickets ADD COLUMN unread boolean NOT NULL DEFAULT false;
ALTER TABLE support_tickets ADD COLUMN inbound_version integer NOT NULL DEFAULT 0;
-- Existing OPEN conversations with inbound mail need one initial review; closed/waiting are not newly unread.
UPDATE support_tickets t SET unread=true,inbound_version=1
 WHERE t.status='OPEN' AND EXISTS (SELECT 1 FROM support_messages m WHERE m.ticket_id=t.id AND m.direction='IN');
CREATE INDEX support_tickets_unread_idx ON support_tickets(id) WHERE unread;
