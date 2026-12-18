-- Additive migration: preserve all existing immutable PBOM revisions.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_pbom_feature_value" ADD COLUMN IF NOT EXISTS "evidence" jsonb;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_extraction_run" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "rootId" uuid NOT NULL, "expectedRevision" integer NOT NULL, "sourceHash" varchar(160) NOT NULL,
  "status" varchar(24) NOT NULL, "resultRootId" uuid, "extractedCount" integer NOT NULL DEFAULT 0,
  "errorMessage" text, "task" jsonb, "submissionHash" varchar(64), "summary" text
);
CREATE INDEX IF NOT EXISTS "IDX_pbom_extraction_root" ON "plugin_bom_lifecycle_pbom_extraction_run" ("scopeKey", "rootId", "createdAt");
COMMIT;
