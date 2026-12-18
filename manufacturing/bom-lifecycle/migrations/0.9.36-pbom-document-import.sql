-- Additive PBOM document import drafts and component facts. Existing root facts stay unchanged.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_document_import" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "inputHash" varchar NOT NULL, "knowledgebaseId" uuid NOT NULL,
  "status" varchar NOT NULL DEFAULT 'processing', "stage" varchar NOT NULL DEFAULT '解析文档',
  "sourceRequests" jsonb NOT NULL DEFAULT '[]'::jsonb, "authorization" text NOT NULL, "sources" jsonb NOT NULL DEFAULT '[]'::jsonb, "error" text
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_document_draft" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "importId" uuid NOT NULL, "inputHash" varchar NOT NULL, "revision" integer NOT NULL DEFAULT 1,
  "mode" varchar NOT NULL, "baseRootId" uuid, "baseRevision" integer, "baseHash" varchar,
  "superBomVersionId" uuid NOT NULL, "superBomHash" varchar NOT NULL,
  "rootExternalKey" varchar NOT NULL, "itemNumber" varchar NOT NULL, "name" varchar NOT NULL, "sourceRevision" varchar NOT NULL,
  "nodes" jsonb NOT NULL, "features" jsonb NOT NULL, "receipts" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "issues" jsonb NOT NULL DEFAULT '[]'::jsonb, "status" varchar NOT NULL DEFAULT 'draft', "resultRootId" uuid, "indexWarning" text
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_node_feature" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "rootId" uuid NOT NULL, "nodeKey" varchar(180) NOT NULL, "featureKey" varchar(160) NOT NULL,
  "featureName" varchar(240) NOT NULL, "normalizedValue" jsonb NOT NULL, "unit" varchar(40),
  "valueSource" varchar NOT NULL DEFAULT 'agent:extraction', "evidence" jsonb
);
CREATE INDEX IF NOT EXISTS "IDX_pbom_document_draft_import" ON "plugin_bom_lifecycle_pbom_document_draft" ("scopeKey", "importId");
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_node_feature_identity" ON "plugin_bom_lifecycle_pbom_node_feature" ("scopeKey", "rootId", "nodeKey", "featureKey");
COMMIT;
