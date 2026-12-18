-- BOM Lifecycle: plugin-owned human-reviewed experience storage.
-- Evolution candidates/evaluations/approvals use the platform's existing generic strategy lifecycle.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_conflict_experience" (
  "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "analysisId" uuid NOT NULL, "caseId" uuid NOT NULL, "productLineId" uuid NOT NULL,
  "familyId" uuid NOT NULL, "featureKey" varchar(160) NOT NULL,
  "candidateHash" varchar(64) NOT NULL, "status" varchar(40) NOT NULL DEFAULT 'prepared',
  "platformChangeId" varchar, "evaluation" jsonb, "receipt" jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_conflict_experience_analysis" ON "plugin_bom_lifecycle_conflict_experience" ("scopeKey", "analysisId");
CREATE INDEX IF NOT EXISTS "IDX_conflict_experience_lookup" ON "plugin_bom_lifecycle_conflict_experience" ("tenantId", "organizationId", "familyId", "featureKey", "status");
COMMIT;
