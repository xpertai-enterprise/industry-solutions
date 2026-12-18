-- Additive customer registry; existing customer codes remain available through scoped Case/folder queries.
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_customer" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "customerCode" varchar(80) NOT NULL,
  CONSTRAINT "UQ_lifecycle_customer_scope_code" UNIQUE ("scopeKey", "customerCode")
);
CREATE INDEX IF NOT EXISTS "IDX_lifecycle_customer_tenant" ON "plugin_bom_lifecycle_customer" ("tenantId");
CREATE INDEX IF NOT EXISTS "IDX_lifecycle_customer_organization" ON "plugin_bom_lifecycle_customer" ("organizationId");
