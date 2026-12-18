BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_feature_extraction_batch" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "caseId" uuid NOT NULL, status varchar(24) NOT NULL, state jsonb NOT NULL, reason varchar(240),
  CONSTRAINT bom_feature_batch_identity UNIQUE ("scopeKey", "caseId"),
  CONSTRAINT bom_feature_batch_status CHECK (status IN ('running', 'completed', 'paused', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS bom_feature_batch_recovery ON "plugin_bom_lifecycle_feature_extraction_batch" ("tenantId", status, id);
COMMIT;
