-- The scheduled cleanup removes expired bookkeeping rows. The runtime role needs
-- DELETE on exactly these tables and nothing more; admin_audit stays append-only.
GRANT DELETE ON rate_limits, otp_challenges, provider_webhook_events TO nashmi_runtime;
