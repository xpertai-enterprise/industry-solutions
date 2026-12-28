-- Durable work reservation and receipt ledger for native platform SOP executions.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_sop_pipeline_receipt" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar,
  "organizationId" varchar,
  "scopeKey" varchar NOT NULL,
  "createdById" varchar,
  "xpertId" varchar,
  "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "projectId" varchar(160) NOT NULL,
  "operationId" varchar(160) NOT NULL,
  "sopKey" varchar(120) NOT NULL,
  "operationRef" varchar(160) NOT NULL,
  "nodeKey" varchar(120) NOT NULL,
  kind varchar(32) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'pending',
  "roundId" varchar(160) NOT NULL,
  generation integer NOT NULL,
  "inputDigest" varchar(160) NOT NULL,
  "subjectObjectKey" varchar(320),
  "executorXpertId" varchar(160),
  "executorExecutionId" varchar(160),
  "allowedOutcomes" jsonb,
  "evidenceRef" jsonb,
  output jsonb,
  CONSTRAINT bom_sop_pipeline_receipt_identity UNIQUE ("scopeKey", "projectId", "operationId")
);
CREATE UNIQUE INDEX IF NOT EXISTS bom_sop_pipeline_receipt_identity
  ON "plugin_bom_lifecycle_sop_pipeline_receipt" ("scopeKey", "projectId", "operationId");
CREATE INDEX IF NOT EXISTS bom_sop_pipeline_receipt_op_lookup
  ON "plugin_bom_lifecycle_sop_pipeline_receipt" ("scopeKey", "operationId");
DO $migration$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('plugin_bom_lifecycle_sop_pipeline_receipt', 'bom_sop_pipeline_receipt_kind', 'CHECK (kind IN (''assistant'', ''service''))'),
    ('plugin_bom_lifecycle_sop_pipeline_receipt', 'bom_sop_pipeline_receipt_status', 'CHECK (status IN (''pending'', ''accepted''))')
  ) AS checks(table_name, constraint_name, definition)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass(item.table_name) AND conname = item.constraint_name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', item.table_name, item.constraint_name, item.definition);
    END IF;
    EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', item.table_name, item.constraint_name);
  END LOOP;
END $migration$;
COMMIT;
