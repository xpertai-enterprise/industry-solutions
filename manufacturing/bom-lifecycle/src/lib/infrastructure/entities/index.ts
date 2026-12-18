import { LifecycleCustomerEntity } from './lifecycle-customer.entity'
import { FeatureEvaluationModelEntity } from './feature-evaluation-model.entity'
export { FeatureEvaluationModelEntity } from './feature-evaluation-model.entity'
import { PbomMappingReviewEntity } from './pbom-mapping-review.entity'
export { PbomMappingReviewEntity } from './pbom-mapping-review.entity'
import { MATERIAL_CATALOG_ENTITIES } from './material-catalog.entities'
export * from './material-catalog.entities'
import { PbomFeatureCandidateEntity } from './pbom-feature-candidate.entity'
import { PbomExtractionBatchEntity } from './pbom-extraction-batch.entity'
import { PbomClassCandidateEntity } from './pbom-class-candidate.entity'
export { PbomClassCandidateEntity } from './pbom-class-candidate.entity'
export { PbomExtractionBatchEntity } from './pbom-extraction-batch.entity'
export { PbomFeatureCandidateEntity } from './pbom-feature-candidate.entity'
export * from './super-bom-import.entities'
import { SuperBomImportDatasetEntity, SuperBomSourceFactEntity, SuperBomSemanticFactEntity } from './super-bom-import.entities'
export * from './pbom-document.entities'
import { PbomDocumentImportEntity, PbomDocumentDraftEntity, PbomNodeFeatureEntity } from './pbom-document.entities'
export * from './base.entity'
export * from './inquiry.entities'
export * from './engineering.entities'
export * from './commercial.entities'
export * from './fulfillment.entities'
export * from './governance.entities'
export * from './knowledge-scope.entities'
export * from './requirement-extraction.entities'
export * from './master-data.entities'
export * from './case-configuration.entities'
export * from './pbom.entities'
export * from './configuration-projection.entities'
export * from './super-bom-execution.entities'
export * from '../../evolution/evolution.entities'

import {
  CostingLineEntity,
  CostingRevisionEntity,
  MaterialPriceConditionEntity,
  MaterialPriceListEntity,
  QuotationLineEntity,
  QuotationRevisionEntity,
  SourcingRequestEntity
} from './commercial.entities'
import { MaterialCreationRequestEntity, TechnicalBomLineEntity, TechnicalBomRevisionEntity } from './engineering.entities'
import {
  ContractPackageEntity,
  ProcessDispatchEntity,
  ProductionReleaseEntity,
  TechnicalNoticeRevisionEntity
} from './fulfillment.entities'
import { LearningEventEntity, OutboxEventEntity } from './governance.entities'
import { CaseKnowledgeScopeEntity, CustomerKnowledgeFolderEntity } from './knowledge-scope.entities'
import {
  LifecycleAgentExecutionEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementItemEntity
} from './inquiry.entities'
import {
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementObservationEntity
} from './requirement-extraction.entities'
import {
  BomOntologyDefinitionEntity,
  BomOntologySyncRunEntity,
  SuperBomFamilyEntity,
  SuperBomVersionEntity
} from './master-data.entities'
import {
  CaseFeatureItemEntity,
  CaseFeatureSnapshotEntity,
  CaseMasterDataContextEntity
} from './case-configuration.entities'
import {
  PbomFeatureValueEntity,
  PbomImportRunEntity,
  PbomExtractionRunEntity,
  PbomMatchCandidateEntity,
  PbomMatchRunEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSearchProjectionEntity,
  PbomSelectionEntity
} from './pbom.entities'
import { ConfigurationDifferenceEntity, ConfigurationProjectionEntity } from './configuration-projection.entities'
import { SuperBomDrawingTrialExecutionEntity } from './super-bom-execution.entities'
import {
  BomEvolutionArtifactEntity,
  BomEvolutionExecutionBundleEntity,
  BomEvolutionOutboxEntity
} from '../../evolution/evolution.entities'

export const BOM_LIFECYCLE_ENTITIES = [
  LifecycleCustomerEntity,
  FeatureEvaluationModelEntity,
  PbomMappingReviewEntity,
  ...MATERIAL_CATALOG_ENTITIES,
  PbomExtractionBatchEntity,
  PbomClassCandidateEntity,
  PbomFeatureCandidateEntity,
  SuperBomImportDatasetEntity, SuperBomSourceFactEntity, SuperBomSemanticFactEntity,
  PbomDocumentImportEntity, PbomDocumentDraftEntity, PbomNodeFeatureEntity,
  LifecycleAgentExecutionEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementItemEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementObservationEntity,
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  TechnicalBomRevisionEntity,
  TechnicalBomLineEntity,
  MaterialCreationRequestEntity,
  MaterialPriceListEntity,
  MaterialPriceConditionEntity,
  SourcingRequestEntity,
  CostingRevisionEntity,
  CostingLineEntity,
  QuotationRevisionEntity,
  QuotationLineEntity,
  ContractPackageEntity,
  ProductionReleaseEntity,
  TechnicalNoticeRevisionEntity,
  ProcessDispatchEntity,
  LearningEventEntity,
  OutboxEventEntity,
  CustomerKnowledgeFolderEntity,
  CaseKnowledgeScopeEntity,
  BomOntologyDefinitionEntity,
  BomOntologySyncRunEntity,
  SuperBomFamilyEntity,
  SuperBomVersionEntity,
  SuperBomDrawingTrialExecutionEntity,
  CaseMasterDataContextEntity,
  CaseFeatureSnapshotEntity,
  CaseFeatureItemEntity,
  PbomRootEntity,
  PbomNodeEntity,
  PbomFeatureValueEntity,
  PbomImportRunEntity,
  PbomExtractionRunEntity,
  PbomSearchProjectionEntity,
  PbomMatchRunEntity,
  PbomMatchCandidateEntity,
  PbomSelectionEntity,
  ConfigurationProjectionEntity,
  ConfigurationDifferenceEntity,
  BomEvolutionArtifactEntity,
  BomEvolutionExecutionBundleEntity,
  BomEvolutionOutboxEntity
] as const
