-- Minimal privileges for customer authentication; no account or audit deletion.
GRANT SELECT, INSERT, UPDATE ON customer_accounts TO nashmi_runtime;
GRANT SELECT, INSERT, DELETE ON customer_auth_sessions TO nashmi_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON customer_signup_challenges TO nashmi_runtime;
GRANT INSERT ON customer_auth_events TO nashmi_runtime;
