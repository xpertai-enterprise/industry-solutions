-- Agent-owned PLAN.md replaces separate plan/product/batch/row orchestration.
-- Preserve any historical tables/data installed by 0.9.40; no DROP or reassignment.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_pbom_document_draft"
  ADD COLUMN IF NOT EXISTS "sourceVerification" jsonb;
COMMIT;
