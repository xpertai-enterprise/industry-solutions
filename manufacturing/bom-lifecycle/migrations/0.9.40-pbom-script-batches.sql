-- Additive immutable script plans, isolated product leases and row/batch reconciliation.
BEGIN;
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_import_plan" ("id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(), "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
"createdById" varchar, "xpertId" varchar, "conversationId" varchar, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
"importId" uuid NOT NULL, "version" integer NOT NULL, "inputHash" varchar NOT NULL, "scriptFile" varchar NOT NULL, "scriptHash" varchar NOT NULL, "mappingFile" varchar NOT NULL, "mappingHash" varchar NOT NULL, "scriptCommand" varchar NOT NULL, "fileReferences" jsonb NOT NULL DEFAULT '{}'::jsonb, "inventories" jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_import_product" ("id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(), "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
"createdById" varchar, "xpertId" varchar, "conversationId" varchar, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
"importId" uuid NOT NULL, "planId" uuid NOT NULL, "productScopeId" varchar NOT NULL, "sourceScope" jsonb NOT NULL, "rowIds" jsonb NOT NULL, "draftId" uuid, "leaseOwner" varchar, "leaseToken" varchar, "leaseUntil" timestamptz, "status" varchar NOT NULL DEFAULT 'pending', "featureReview" jsonb NOT NULL DEFAULT '[]'::jsonb);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_import_batch" ("id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(), "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
"createdById" varchar, "xpertId" varchar, "conversationId" varchar, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
"productId" uuid NOT NULL, "batchIndex" integer NOT NULL, "outputHash" varchar NOT NULL, "executionId" varchar NOT NULL, "rowIds" jsonb NOT NULL, "nodeKeys" jsonb NOT NULL, "draftRevision" integer NOT NULL, "featureCount" integer NOT NULL);
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_pbom_import_row" ("id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(), "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
"createdById" varchar, "xpertId" varchar, "conversationId" varchar, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
"planId" uuid NOT NULL, "rowId" varchar NOT NULL, "kind" varchar NOT NULL, "reason" text, "productScopeId" varchar, "nodeKey" varchar, "batchId" uuid);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_import_plan_identity" ON "plugin_bom_lifecycle_pbom_import_plan" ("scopeKey", "importId", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_import_product_identity" ON "plugin_bom_lifecycle_pbom_import_product" ("scopeKey", "planId", "productScopeId");
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_import_batch_identity" ON "plugin_bom_lifecycle_pbom_import_batch" ("scopeKey", "productId", "batchIndex");
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pbom_import_row_identity" ON "plugin_bom_lifecycle_pbom_import_row" ("scopeKey", "planId", "rowId");
COMMIT;
