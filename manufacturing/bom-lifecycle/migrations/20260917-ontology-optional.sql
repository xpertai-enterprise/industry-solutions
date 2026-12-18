-- Ontology system switch (plugin config ontologySystemEnabled): ontology identity becomes optional
-- in frozen Case master-data contexts, feature snapshots and requirement extraction contracts.
BEGIN;
ALTER TABLE "plugin_bom_lifecycle_case_master_data_context" ALTER COLUMN "ontologyResourceId" DROP NOT NULL;
ALTER TABLE "plugin_bom_lifecycle_case_master_data_context" ALTER COLUMN "ontologySemanticVersion" DROP NOT NULL;
ALTER TABLE "plugin_bom_lifecycle_case_master_data_context" ALTER COLUMN "ontologyRevision" DROP NOT NULL;
ALTER TABLE "plugin_bom_lifecycle_case_master_data_context" ALTER COLUMN "ontologyContentHash" DROP NOT NULL;
ALTER TABLE "plugin_bom_lifecycle_case_feature_snapshot" ALTER COLUMN "ontologyVersion" DROP NOT NULL;
ALTER TABLE "plugin_bom_lifecycle_requirement_extraction_contract" ALTER COLUMN "ontologyVersion" DROP NOT NULL;
COMMIT;
