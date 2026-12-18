-- Apply before loading 0.11.0 on hosts that do not synchronize plugin entities.
-- Existing products and confirmations remain intact. Ambiguous legacy associations
-- are diagnosed by the coverage service rather than guessed during migration.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_document_case" ADD COLUMN IF NOT EXISTS "productScopeReview" jsonb;
ALTER TABLE "plugin_bom_lifecycle_case_product" ADD COLUMN IF NOT EXISTS "sourceRowId" varchar(64);

-- Replace only the old Case+lineNo unique index (TypeORM generates its name).
DO $$
DECLARE candidate record;
BEGIN
  FOR candidate IN
    SELECT i.indexrelid::regclass AS index_name
    FROM pg_index i
    WHERE i.indrelid = 'plugin_bom_lifecycle_case_product'::regclass
      AND i.indisunique AND NOT i.indisprimary
      AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
           FROM unnest(i.indkey) WITH ORDINALITY k(attnum, ordinality)
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
          = ARRAY['scopeKey', 'caseId', 'lineNo']
  LOOP
    EXECUTE format('DROP INDEX %s', candidate.index_name);
  END LOOP;
END $$;
CREATE INDEX IF NOT EXISTS "bom_product_case_line" ON "plugin_bom_lifecycle_case_product" ("scopeKey", "caseId", "lineNo");
CREATE UNIQUE INDEX IF NOT EXISTS "bom_product_source_row" ON "plugin_bom_lifecycle_case_product" ("scopeKey", "caseId", "sourceRowId");

CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_product_intake_task" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "caseId" uuid NOT NULL, "status" varchar(24) NOT NULL, "state" jsonb NOT NULL, "reason" varchar(100),
  UNIQUE ("scopeKey", "caseId")
);
CREATE INDEX IF NOT EXISTS "bom_product_intake_scope" ON "plugin_bom_lifecycle_product_intake_task" ("tenantId", "organizationId", "caseId");
COMMIT;
