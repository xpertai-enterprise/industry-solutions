-- Additive; immutable PBOM facts are untouched. Required when entity synchronization is disabled.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_pbom_extraction_run" ADD COLUMN IF NOT EXISTS "batchVersion" integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_extraction_batch" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "runId" uuid NOT NULL, "sequence" integer NOT NULL, "attempt" integer NOT NULL DEFAULT 1,
  "status" varchar(24) NOT NULL, "snapshot" jsonb NOT NULL,
  "classifications" jsonb NOT NULL DEFAULT '[]', "outcomes" jsonb NOT NULL DEFAULT '[]', "readSources" jsonb NOT NULL DEFAULT '[]',
  "task" jsonb, "attemptHistory" jsonb NOT NULL DEFAULT '[]', "errorMessage" text, "startedAt" timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_batch_run_sequence" ON "plugin_bom_lifecycle_pbom_extraction_batch" ("scopeKey", "runId", "sequence");
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_class_candidate" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "rootId" uuid NOT NULL, "runId" uuid NOT NULL, "nodeKey" varchar(180) NOT NULL,
  "objectClassRef" varchar(160) NOT NULL, "evidence" jsonb NOT NULL, "status" varchar(24) NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_pbom_class_scope_root" ON "plugin_bom_lifecycle_pbom_class_candidate" ("scopeKey", "rootId", "nodeKey");
COMMIT;
