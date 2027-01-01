-- The runtime never deletes financial records or cancellation quote history.
REVOKE DELETE ON bookings, booking_events, email_events, cancellation_quotes FROM nashmi_runtime;
