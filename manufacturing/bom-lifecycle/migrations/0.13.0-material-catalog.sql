-- Additive, idempotent 0.13.0 catalog and selection evidence migration. No PBOM backfill.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_material_catalog_snapshot" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "namespace" varchar(160) NOT NULL, "importKey" varchar(64) NOT NULL, "coverageKey" varchar(64) NOT NULL,
  "contentHash" varchar(64) NOT NULL, "fileHash" varchar(64) NOT NULL, "fileName" varchar(300) NOT NULL,
  "status" varchar(24) NOT NULL, "revision" integer NOT NULL DEFAULT 1, "itemCount" integer NOT NULL,
  "declaration" jsonb NOT NULL, "issues" jsonb NOT NULL, "publishedAt" timestamptz, "publishedById" varchar,
  UNIQUE ("scopeKey", "importKey")
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_material_catalog_item" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "snapshotId" uuid NOT NULL, "materialNo" varchar(160) NOT NULL, "version" varchar(160) NOT NULL,
  "name" varchar(500) NOT NULL, "plant" varchar(160) NOT NULL, "materialClass" varchar(160) NOT NULL,
  "unit" varchar(40) NOT NULL, "status" varchar(24) NOT NULL, "componentRoles" jsonb NOT NULL, "aliases" jsonb NOT NULL, "sourceRow" integer NOT NULL,
  UNIQUE ("scopeKey", "snapshotId", "plant", "materialNo", "version")
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_material_catalog_feature" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "itemId" uuid NOT NULL, "snapshotId" uuid NOT NULL, "featureKey" varchar(160) NOT NULL,
  "value" jsonb, "unit" varchar(40), "sourceRow" integer NOT NULL,
  UNIQUE ("scopeKey", "itemId", "featureKey")
);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_component_selection_candidate" (
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "selectionId" uuid NOT NULL, "candidateId" varchar(160) NOT NULL, "ordinal" integer NOT NULL, "rank" integer NOT NULL,
  "candidate" jsonb NOT NULL, UNIQUE ("scopeKey", "selectionId", "candidateId")
);
CREATE INDEX IF NOT EXISTS "IDX_material_catalog_current" ON "plugin_bom_lifecycle_material_catalog_snapshot" ("scopeKey", "status", "namespace");
CREATE INDEX IF NOT EXISTS "IDX_material_catalog_class" ON "plugin_bom_lifecycle_material_catalog_item" ("scopeKey", "snapshotId", "materialClass", "status");
CREATE INDEX IF NOT EXISTS "IDX_component_selection_page" ON "plugin_bom_lifecycle_component_selection_candidate" ("scopeKey", "selectionId", "rank", "ordinal");
ALTER TABLE "plugin_bom_lifecycle_pbom_search_projection" ADD COLUMN IF NOT EXISTS "vectorStatus" varchar(24);
ALTER TABLE "plugin_bom_lifecycle_pbom_search_projection" ADD COLUMN IF NOT EXISTS "graphStatus" varchar(24);
ALTER TABLE "plugin_bom_lifecycle_pbom_search_projection" ADD COLUMN IF NOT EXISTS "graphSourceVersion" varchar(240);
ALTER TABLE "plugin_bom_lifecycle_pbom_search_projection" ADD COLUMN IF NOT EXISTS "graphPublicationId" varchar(180);
-- v5 retrieval excludes old versions until an administrator explicitly rebuilds them.
COMMIT;
