-- Read indexes only. Structural descriptors are computed from immutable PBOM revisions.
-- Existing business artifacts and graph publications remain unchanged.
BEGIN;
CREATE INDEX IF NOT EXISTS "bom_lifecycle_pbom_active_manifest"
  ON "plugin_bom_lifecycle_pbom_root" ("scopeKey", "status", "rootExternalKey", "id");
CREATE INDEX IF NOT EXISTS "bom_lifecycle_pbom_node_scan"
  ON "plugin_bom_lifecycle_pbom_node" ("scopeKey", "id");
COMMIT;
