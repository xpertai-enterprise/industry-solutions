-- Preserve legacy lineage identity; only newly scoped document imports populate these columns.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_pbom_document_draft" ADD COLUMN IF NOT EXISTS "sourceScope" jsonb;
ALTER TABLE "plugin_bom_lifecycle_pbom_root" ADD COLUMN IF NOT EXISTS "sourceScope" jsonb;
COMMIT;
