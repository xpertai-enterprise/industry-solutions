-- Projection state only; all business facts remain in existing Case/product/artifact tables.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pipeline_projection" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "caseId" uuid NOT NULL,
  "projectId" uuid NOT NULL, snapshot jsonb NOT NULL, digest varchar(64) NOT NULL, links jsonb,
  CONSTRAINT bom_pipeline_projection_identity UNIQUE ("scopeKey", "caseId")
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pipeline_refresh" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "caseId" uuid NOT NULL,
  "projectId" uuid NOT NULL, status varchar NOT NULL DEFAULT 'pending', "deliveredAt" timestamptz
);
CREATE INDEX IF NOT EXISTS bom_pipeline_refresh_pending ON "plugin_bom_lifecycle_pipeline_refresh" ("createdAt", id) WHERE status = 'pending';
-- Durable input identity for Case Assistant dispatch (existing execution ledger).
ALTER TABLE "plugin_bom_lifecycle_agent_execution" ADD COLUMN IF NOT EXISTS "dispatchInputDigest" varchar(64);
ALTER TABLE "plugin_bom_lifecycle_agent_execution" ADD COLUMN IF NOT EXISTS "dispatchClientMessageId" varchar(240);
ALTER TABLE "plugin_bom_lifecycle_agent_execution" ADD COLUMN IF NOT EXISTS "dispatchStartedAt" timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS bom_pipeline_case_identity ON "plugin_bom_lifecycle_case" (id, "scopeKey");
CREATE UNIQUE INDEX IF NOT EXISTS bom_pipeline_projection_identity ON "plugin_bom_lifecycle_pipeline_projection" ("scopeKey", "caseId");
DO $migration$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('plugin_bom_lifecycle_pipeline_projection', 'bom_pipeline_projection_scope', 'FOREIGN KEY ("caseId", "scopeKey") REFERENCES "plugin_bom_lifecycle_case" (id, "scopeKey") ON DELETE CASCADE'),
    ('plugin_bom_lifecycle_pipeline_refresh', 'bom_pipeline_refresh_scope', 'FOREIGN KEY ("caseId", "scopeKey") REFERENCES "plugin_bom_lifecycle_case" (id, "scopeKey") ON DELETE CASCADE'),
    ('plugin_bom_lifecycle_pipeline_refresh', 'bom_pipeline_refresh_status', 'CHECK (status IN (''pending'', ''delivered''))')
  ) AS checks(table_name, constraint_name, definition)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass(item.table_name) AND conname = item.constraint_name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', item.table_name, item.constraint_name, item.definition);
    END IF;
    EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', item.table_name, item.constraint_name);
  END LOOP;
END $migration$;
COMMIT;
