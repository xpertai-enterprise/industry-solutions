-- Additive migration for installations without automatic entity synchronization.
-- Candidates stay separate from immutable, accepted PBOM feature facts.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_feature_candidate" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "rootId" uuid NOT NULL, "nodeKey" varchar(180) NOT NULL DEFAULT '',
  "featureKey" varchar(160) NOT NULL, "value" jsonb NOT NULL, "unit" varchar(40),
  "evidence" jsonb NOT NULL, "runId" uuid NOT NULL,
  "status" varchar(24) NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS "IDX_pbom_candidate_scope_root_node_feature"
  ON "plugin_bom_lifecycle_pbom_feature_candidate" ("scopeKey", "rootId", "nodeKey", "featureKey");
COMMIT;
