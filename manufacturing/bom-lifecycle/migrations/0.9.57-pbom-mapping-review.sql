-- Additive delegated confirmations. PBOM facts and revisions are unchanged.
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_mapping_review" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "rootId" uuid NOT NULL, "sourceHash" varchar(160) NOT NULL, "modelHash" varchar(160) NOT NULL,
  "status" varchar(24) NOT NULL, "nodes" jsonb NOT NULL, "targets" jsonb NOT NULL,
  "decisions" jsonb NOT NULL DEFAULT '[]', "expiresAt" timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_pbom_mapping_review_scope_root" ON "plugin_bom_lifecycle_pbom_mapping_review" ("scopeKey", "rootId", "createdById", "createdAt");
