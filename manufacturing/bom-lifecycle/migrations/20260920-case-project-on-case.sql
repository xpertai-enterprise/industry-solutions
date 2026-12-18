-- Run with the API stopped and psql -1 -v ON_ERROR_STOP=1.
-- Preserve project identities and pending provisioning actors before removing the old mapping table.
ALTER TABLE "plugin_bom_lifecycle_case"
  ADD COLUMN IF NOT EXISTS "workspaceProjectId" uuid,
  ADD COLUMN IF NOT EXISTS "projectProvisioningStatus" varchar(16),
  ADD COLUMN IF NOT EXISTS "projectProvisioningUserId" varchar,
  ADD COLUMN IF NOT EXISTS "projectProvisioningXpertId" varchar;

DO $$
BEGIN
  IF to_regclass('plugin_bom_lifecycle_case_project') IS NOT NULL THEN
    LOCK TABLE "plugin_bom_lifecycle_case_project" IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (
      SELECT 1 FROM "plugin_bom_lifecycle_case_project" p
      LEFT JOIN "plugin_bom_lifecycle_case" c ON c.id = p."caseId"
        AND c."scopeKey" = p."scopeKey"
        AND c."tenantId" IS NOT DISTINCT FROM p."tenantId"
        AND c."organizationId" IS NOT DISTINCT FROM p."organizationId"
      WHERE c.id IS NULL OR p.status NOT IN ('pending', 'ready')
        OR (p.status = 'pending' AND (p."createdById" IS NULL OR p."xpertId" IS NULL))
    ) THEN
      RAISE EXCEPTION 'Case project migration: orphaned, incorrectly scoped or invalid mapping';
    END IF;

    IF EXISTS (
      SELECT 1 FROM "plugin_bom_lifecycle_case_project" p
      JOIN "plugin_bom_lifecycle_case" c ON c.id = p."caseId"
      WHERE c."workspaceProjectId" IS NOT NULL AND (
        c."workspaceProjectId" IS DISTINCT FROM p."workspaceProjectId"
        OR c."projectProvisioningStatus" IS DISTINCT FROM p.status
        OR (p.status = 'pending' AND (
          c."projectProvisioningUserId" IS DISTINCT FROM p."createdById"
          OR c."projectProvisioningXpertId" IS DISTINCT FROM p."xpertId"
        ))
      )
    ) THEN
      RAISE EXCEPTION 'Case project migration: conflicting existing Case project fields';
    END IF;

    UPDATE "plugin_bom_lifecycle_case" c SET
      "workspaceProjectId" = p."workspaceProjectId",
      "projectProvisioningStatus" = p.status,
      "projectProvisioningUserId" = p."createdById",
      "projectProvisioningXpertId" = p."xpertId"
    FROM "plugin_bom_lifecycle_case_project" p
    WHERE c.id = p."caseId" AND c."workspaceProjectId" IS NULL;
  END IF;
END $$;

-- Multiple historical Cases may remain unlinked; every non-null Project belongs to only one Case.
CREATE UNIQUE INDEX IF NOT EXISTS "UQ_lifecycle_case_workspace_project"
  ON "plugin_bom_lifecycle_case" ("workspaceProjectId");

DROP TABLE IF EXISTS "plugin_bom_lifecycle_case_project";
