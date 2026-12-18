-- One-to-one mapping only. Existing Cases and their knowledge documents are not moved.
CREATE TABLE IF NOT EXISTS "plugin_bom_lifecycle_case_project" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar, "organizationId" varchar, "scopeKey" varchar NOT NULL,
  "createdById" varchar, "xpertId" varchar, "conversationId" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "caseId" uuid NOT NULL, "workspaceProjectId" uuid NOT NULL,
  "status" varchar(16) NOT NULL DEFAULT 'pending',
  CONSTRAINT "UQ_lifecycle_case_project_case" UNIQUE ("scopeKey", "caseId"),
  CONSTRAINT "UQ_lifecycle_case_project_project" UNIQUE ("workspaceProjectId")
);
CREATE INDEX IF NOT EXISTS "IDX_lifecycle_case_project_tenant" ON "plugin_bom_lifecycle_case_project" ("tenantId");
CREATE INDEX IF NOT EXISTS "IDX_lifecycle_case_project_organization" ON "plugin_bom_lifecycle_case_project" ("organizationId");
