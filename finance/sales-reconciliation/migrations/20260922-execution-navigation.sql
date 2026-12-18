-- Additive: legacy Workbench runs remain unlinked; do not fabricate conversations.
BEGIN;
SET LOCAL lock_timeout = '10s';
ALTER TABLE plugin_sales_reconciliation_run ADD COLUMN IF NOT EXISTS execution jsonb;
ALTER TABLE plugin_sales_reconciliation_audit_event ADD COLUMN IF NOT EXISTS execution jsonb;
COMMIT;
