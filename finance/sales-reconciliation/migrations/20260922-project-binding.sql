BEGIN;
SET LOCAL lock_timeout = '10s';
CREATE TABLE IF NOT EXISTS plugin_sales_reconciliation_project (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "createdById" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "companyCode" varchar NOT NULL, "companyName" varchar NOT NULL, "fiscalYear" integer NOT NULL, period integer NOT NULL,
  "workspaceProjectId" uuid NOT NULL, "xpertId" uuid NOT NULL,
  "workspaceSyncStatus" varchar NOT NULL DEFAULT 'pending', "workspaceSyncError" text, "archivedAt" timestamptz,
  CONSTRAINT sales_project_period CHECK (period BETWEEN 1 AND 12),
  CONSTRAINT sales_project_sync CHECK ("workspaceSyncStatus" IN ('pending','ready','failed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_project_company_period ON plugin_sales_reconciliation_project ("tenantId", "organizationId", "companyCode", "fiscalYear", period);
CREATE UNIQUE INDEX IF NOT EXISTS sales_project_workspace_id ON plugin_sales_reconciliation_project ("tenantId", "workspaceProjectId");
ALTER TABLE plugin_sales_reconciliation_batch ADD COLUMN IF NOT EXISTS "businessProjectId" uuid REFERENCES plugin_sales_reconciliation_project(id);
CREATE INDEX IF NOT EXISTS sales_batch_business_project ON plugin_sales_reconciliation_batch ("tenantId", "organizationId", "businessProjectId");
ALTER TABLE plugin_sales_reconciliation_source_file ADD COLUMN IF NOT EXISTS "fileAssetId" uuid;
-- Existing batches stay read-only until their creator explicitly opens/binds the period project.
-- No platform Project, membership, or file reference is fabricated by this migration.
COMMIT;
