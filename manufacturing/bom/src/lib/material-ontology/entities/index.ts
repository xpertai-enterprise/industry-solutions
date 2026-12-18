export * from './material-ontology-scoped.entity'
export * from './material-catalog.entities'
export * from './material-master.entities'
export * from './material-matching.entities'

import {
  MaterialAttributeDefinition,
  MaterialCategory,
  MaterialCategoryAttributePolicy,
  MaterialCodeSet,
  MaterialCodeValue,
  MaterialOntologyRelease,
  MaterialOntologyChangeProposal,
  MaterialSynonym
} from './material-catalog.entities'
import {
  MaterialAttributeValue,
  MaterialAuditEvent,
  MaterialFieldMappingProposalEntity,
  MaterialIdentifier,
  MaterialImportBatch,
  MaterialMappingTemplate,
  MaterialIdentityDecision,
  MaterialRelation,
  MaterialSourceSystem,
  SourceFieldEvidence,
  SourceMaterialRecord
} from './material-master.entities'
import {
  MaterialIndexState,
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  MaterialMatchRun,
  MaterialOutboxEvent
} from './material-matching.entities'

export const MATERIAL_ONTOLOGY_ENTITIES = [
  MaterialOntologyRelease,
  MaterialOntologyChangeProposal,
  MaterialCategory,
  MaterialCodeSet,
  MaterialCodeValue,
  MaterialAttributeDefinition,
  MaterialCategoryAttributePolicy,
  MaterialSynonym,
  MaterialIdentifier,
  MaterialAttributeValue,
  MaterialSourceSystem,
  MaterialImportBatch,
  SourceMaterialRecord,
  MaterialIdentityDecision,
  MaterialMappingTemplate,
  MaterialFieldMappingProposalEntity,
  SourceFieldEvidence,
  MaterialRelation,
  MaterialAuditEvent,
  MaterialIndexState,
  MaterialMatchRun,
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  MaterialOutboxEvent
]
