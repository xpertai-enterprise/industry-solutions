import { BomLifecyclePersistenceModule, BOM_LIFECYCLE_REGISTERED_ENTITIES } from './bom-lifecycle-persistence.module'
import { BomNodeWorkbenchViewProvider } from './view/bom-node-workbench-view.provider'
import { BomPipelineAssignmentsService } from './integration/project-pipeline/bom-pipeline-assignments.service'
import { BOM_PIPELINE_EVIDENCE_PROVIDERS } from './integration/project-pipeline/bom-pipeline-evidence'
import { BomPipelineProvider } from './integration/project-pipeline/bom-pipeline.provider'
import { BomPipelineContribution } from './integration/project-pipeline/bom-pipeline.contribution'
import { BomPipelineActionsService } from './integration/project-pipeline/bom-pipeline-actions.service'
import { BomDocumentPipelineActionsService } from './integration/project-pipeline/bom-document-pipeline-actions.service'
import { BomPipelineRefreshService } from './integration/project-pipeline/bom-pipeline-refresh.service'
import { BomExecutionObserverService } from './integration/project-pipeline/bom-execution-observer.service'
import { RetryFlowNodeService } from './application/flow/retry-flow-node.service'
import { FeatureMappingGenerationService } from './application/capabilities/master-data/feature-mapping-generation.service'
import { FeatureMappingGenerationProcessor } from './application/capabilities/master-data/feature-mapping-generation.processor'
import { FeatureDispatchService } from './document-bom/evolution/feature-dispatch.service'
import { FeatureDispatchProcessor } from './document-bom/evolution/feature-dispatch.processor'
import { FeatureProposalService } from './document-bom/evolution/feature-proposal.service'
import { FeatureCandidateGenerationService } from './document-bom/evolution/feature-candidate-generation.service'
import { CaseProjectModule } from './application/core/case-project/case-project.module'
import { CaseProjectTypeProvider } from './application/core/case-project/case-project-type.provider'
import { LifecycleCustomerService } from './application/core/lifecycle-customer.service'
import { DocumentCenterCreationService } from './application/core/document-center-creation.service'
import { MaterialCatalogMiddleware } from './agent/agents/base-data-administrator/material-catalog.middleware'
import { BomMaterialCatalogViewProvider } from './view/bom-material-catalog-view.provider'
import { FeatureExtractionEvaluationService } from './document-bom/evolution/feature-extraction-evaluation.service'
import { FeatureEvaluationModelService } from './document-bom/evolution/feature-evaluation-model.service'
import { ExecutionOutputMiddleware } from './agent/core/execution-output.middleware'
import { PbomDocumentImportService } from './application/capabilities/master-data/pbom-document/import.service'
import { PbomExtractionTasksService } from './application/capabilities/master-data/pbom-extraction-tasks.service'
import { PbomExtractionProcessor } from './application/capabilities/master-data/pbom-extraction.processor'
import { ConflictExperienceService } from './document-bom/conflicts/conflict-experience.service'
import { ConflictExperienceProvider } from './document-bom/conflicts/conflict-experience.provider'
import { DocumentEvolutionService } from './document-bom/evolution/document-evolution.service'
import { FeatureEvolutionQueryService } from './document-bom/evolution/feature-evolution-query.service'
import { FeaturePublicationService } from './document-bom/evolution/feature-publication.service'
import { FeatureDraftTaskService } from './document-bom/evolution/feature-draft-task.service'
import { FeatureDraftProcessor } from './document-bom/evolution/feature-draft.processor'
import { FeatureEvolutionDraftMiddleware } from './document-bom/evolution/feature-draft.middleware'
import { SuperBomFeatureEvolutionProvider } from './document-bom/evolution/super-bom-feature.provider'
import { FeatureGapService } from './document-bom/evolution/feature-gap.service'
import { DocumentExecutionService } from './document-bom/runtime/document-execution.service'
import { ProductIntakeTaskService } from './document-bom/runtime/product-intake-task.service'
import { ProductIntakeRecoveryService } from './document-bom/runtime/product-intake-recovery.service'
import { ProductIntakeProcessor } from './document-bom/runtime/product-intake.processor'
import { FeatureExtractionBatchService } from './document-bom/runtime/feature-extraction-batch.service'
import { FeatureExtractionBatchProcessor, FeatureExtractionBatchRecoveryService } from './document-bom/runtime/feature-extraction-batch.processor'
import { ReferenceMatchRecoveryService } from './document-bom/runtime/reference-match-recovery.service'
import { ReferenceMatchRecoveryProcessor, ReferenceMatchRecoveryScanner } from './document-bom/runtime/reference-match-recovery.processor'
import { DOCUMENT_MIDDLEWARE_PROVIDERS } from './document-bom/runtime/document.middleware'
import { DocumentBomStore } from './document-bom/runtime/document-bom.store'
import { DocumentProductService } from './document-bom/runtime/document-product.service'
import { DocumentComponentService } from './document-bom/runtime/document-component.service'
import { DocumentEngineeringService } from './document-bom/runtime/document-engineering.service'
import { DocumentSourceService } from './document-bom/runtime/document-source.service'
import { DocumentRuntimeService } from './document-bom/runtime/document-runtime.service'
import { DocumentQueryService } from './document-bom/runtime/document-query.service'
import { XpertServerPlugin } from '@xpert-ai/plugin-sdk'
import { KnowledgeGovernanceMiddleware } from './agent/agents/base-data-administrator/knowledge-governance.middleware'
import { BomRuleAdminService } from './evolution/bom-rule-admin.service'
import { MaterialPriceMiddleware } from './agent/agents/base-data-administrator/material-price.middleware'
import { ComponentSubstitutionPolicyMiddleware } from './agent/agents/base-data-administrator/component-substitution-policy.middleware'
import { OntologySyncMiddleware } from './agent/agents/base-data-administrator/ontology-sync.middleware'
import { PbomLibraryMiddleware } from './agent/agents/base-data-administrator/pbom-library.middleware'
import { SuperBomMiddleware } from './agent/agents/base-data-administrator/super-bom.middleware'
import { EngineeringLifecycleMiddleware } from './agent/agents/bom-engineer/engineering-lifecycle.middleware'
import { PbomConfigurationMiddleware } from './agent/agents/bom-engineer/pbom-configuration.middleware'
import { CommercialLifecycleMiddleware } from './agent/agents/commercial-engineer/commercial-lifecycle.middleware'
import { FulfillmentLifecycleMiddleware } from './agent/agents/fulfillment-coordinator/fulfillment-lifecycle.middleware'
import { OrchestratorViewCapabilitiesMiddleware } from './agent/agents/lifecycle-orchestrator/orchestrator-view-capabilities.middleware'
import { RequirementBaselineMiddleware } from './agent/agents/requirement-evidence-specialist/requirement-baseline.middleware'
import { CaseCoordinationMiddleware } from './agent/core/case-coordination.middleware'
import { CaseKnowledgeRetrievalMiddleware } from './agent/core/case-knowledge-retrieval.middleware'
import { CommercialLifecycleService } from './application/nodes/quotation/commercial-lifecycle.service'
import { MaterialPriceService } from './application/nodes/quotation/material-price.service'
import { QuotationExcelService } from './application/nodes/quotation/quotation-excel.service'
import { EngineeringLifecycleService } from './application/nodes/technical-bom/engineering-lifecycle.service'
import { FulfillmentLifecycleService } from './application/nodes/contract-production-technical-notice/fulfillment-lifecycle.service'
import { FulfillmentDocumentService } from './application/nodes/contract-production-technical-notice/fulfillment-document.service'
import { InquiryLifecycleService } from './application/nodes/requirement-baseline/inquiry-lifecycle.service'
import { InquiryWorkbenchService } from './application/nodes/requirement-baseline/inquiry-workbench.service'
import { LifecycleQueryService } from './application/core/lifecycle-query.service'
import { LifecycleStore } from './application/core/lifecycle-store.service'
import { FourLayerKnowledgeService } from './application/capabilities/knowledge/four-layer-knowledge.service'
import { CaseKnowledgeScopeService } from './application/nodes/source-package/case-knowledge-scope.service'
import { CaseKnowledgeRetrievalService } from './application/nodes/source-package/case-knowledge-retrieval.service'
import { CaseDocumentIntakeService } from './application/nodes/source-package/case-document-intake.service'
import { CaseDocumentOperationsService } from './application/nodes/source-package/case-document-operations.service'
import { OcrIntegrationCatalogService } from './application/nodes/source-package/ocr-integration-catalog.service'
import { RequirementExtractionService } from './application/nodes/requirement-baseline/requirement-extraction.service'
import { RequirementExtractionDelegationService } from './application/nodes/requirement-baseline/requirement-extraction-delegation.service'
import { RequirementExtractionActivationService } from './application/nodes/requirement-baseline/requirement-extraction-activation.service'
import { RequirementExtractionSupplementService } from './application/nodes/requirement-baseline/requirement-extraction-supplement.service'
import { RequirementExtractionSourceStateService } from './application/nodes/requirement-baseline/requirement-extraction-source-state.service'
import { RequirementEvidenceRetrievalService } from './application/nodes/requirement-baseline/requirement-evidence-retrieval.service'
import { BomOntologySyncService } from './application/capabilities/master-data/bom-ontology-sync.service'
import { SuperBomService } from './application/capabilities/master-data/super-bom.service'
import { SuperBomImportService } from './application/capabilities/master-data/super-bom-import.service'
import { SuperBomManifestService } from './application/capabilities/master-data/super-bom-manifest.service'
import { SuperBomDrawingTrialExecutionService } from './application/capabilities/master-data/super-bom-drawing-trial-execution.service'
import { CaseMasterDataContextService } from './application/nodes/master-data-context/case-master-data-context.service'
import { CaseFeatureSnapshotService } from './application/nodes/pbom-selection/case-feature-snapshot.service'
import { PbomWorkbookService } from './application/capabilities/master-data/pbom-workbook.service'
import { PbomLibraryService } from './application/capabilities/master-data/pbom-library.service'
import { PbomSelectionService } from './application/nodes/pbom-selection/pbom-selection.service'
import { PbomComponentRecallService } from './application/nodes/pbom-selection/pbom-component-recall.service'
import { PbomRecallService } from './application/nodes/pbom-selection/pbom-recall.service'
import { ConfigurationProjectionService } from './application/nodes/configuration-projection/configuration-projection.service'
import { FlowTemplateRegistry } from './domain/flow-template.registry'
import { FlowRuntimeService } from './application/flow/flow-runtime.service'
import { FlowCaseProjectionService } from './application/flow/flow-case-projection.service'
import { FlowExecutionProfileRegistry } from './application/flow/flow-execution-profile.registry'
import { FlowNodeExecutionService } from './application/flow/flow-node-execution.service'
import { FlowAccessPolicyService } from './application/flow/flow-access-policy.service'
import { PRICING_PORT, PRODUCT_MASTER_PORT } from './domain/ports'
import { MaterialCatalogService } from './application/capabilities/master-data/material-catalog.service'
import { ComponentSelectionService } from './document-bom/runtime/component-selection.service'
import { PbomComponentGraphService } from './application/nodes/pbom-selection/pbom-component-graph.service'
import { DataXpertOntologyClient } from './infrastructure/data-xpert-ontology.client'
import { PbomSyncClient } from './infrastructure/pbom-sync.client'
import { QuotationSystemClient } from './infrastructure/quotation-system.client'
import { BomLifecycleFlowViewProvider } from './view/bom-lifecycle-flow-view.provider'
import { BomLifecycleDocumentCenterViewProvider } from './view/bom-lifecycle-document-center-view.provider'
import { BomLifecycleApplicationManagementViewProvider } from './view/bom-lifecycle-application-management-view.provider'
import { BomOntologySyncViewProvider } from './view/bom-ontology-sync-view.provider'
import { BomSuperBomViewProvider } from './view/bom-super-bom-view.provider'
import { BomPbomLibraryViewProvider } from './view/bom-pbom-library-view.provider'
import { BomMaterialPriceViewProvider } from './view/bom-material-price-view.provider'
import { BomComponentSubstitutionPolicyViewProvider } from './view/bom-component-substitution-policy-view.provider'
import { BomQuotationViewProvider } from './view/bom-quotation-view.provider'
import { BomFulfillmentDocumentViewProvider } from './view/bom-fulfillment-document-view.provider'
import { BomDocumentStudioViewProvider } from './view/bom-document-studio-view.provider'
import {
  BOM_EVOLUTION_PROVIDERS,
  BomEvolutionArtifactService,
  BomEvolutionEventService,
  BomEvolutionOutboxProcessor,
  BomEvolutionOutboxService,
  BomEvolutionRuntimeService
} from './evolution'
import { SalesInquiryModule } from './sales-inquiry/sales-inquiry.module'
import { SalesInquiryMiddleware } from './sales-inquiry/agent/sales-inquiry.middleware'
import { OPERATIONS_PROVIDERS } from './operations/operations.providers'
import { TechnicalNoticeModule } from './technical-notice/technical-notice.module'
import { BomSopPipelineModule, BOM_SOP_RUNTIME_PROVIDERS } from './sop-pipeline'

const BOM_LIFECYCLE_PROVIDERS = [
  CaseProjectTypeProvider,
  LifecycleCustomerService, DocumentCenterCreationService,
  MaterialCatalogService, MaterialCatalogMiddleware, BomMaterialCatalogViewProvider,
  ComponentSelectionService,
  PbomComponentGraphService,
  { provide: PRODUCT_MASTER_PORT, useExisting: MaterialCatalogService },
  ...DOCUMENT_MIDDLEWARE_PROVIDERS,
  ExecutionOutputMiddleware,
  ConflictExperienceService, ConflictExperienceProvider, DocumentExecutionService, DocumentBomStore, DocumentProductService, DocumentEngineeringService, DocumentComponentService, DocumentSourceService, DocumentRuntimeService, DocumentQueryService,
  FlowTemplateRegistry,
  FlowRuntimeService,
  FlowCaseProjectionService,
  FlowExecutionProfileRegistry,
  FlowNodeExecutionService,
  FlowAccessPolicyService,
  LifecycleStore,
  SuperBomFeatureEvolutionProvider, FeatureEvaluationModelService, FeatureExtractionEvaluationService,
  FeatureProposalService, FeatureCandidateGenerationService, FeatureMappingGenerationService, FeatureMappingGenerationProcessor, FeatureDraftTaskService,
  FeatureDispatchService, FeatureDispatchProcessor, FeatureDraftProcessor, ProductIntakeTaskService, ProductIntakeProcessor, ProductIntakeRecoveryService,
  FeatureExtractionBatchService, FeatureExtractionBatchProcessor, FeatureExtractionBatchRecoveryService,
  ReferenceMatchRecoveryService, ReferenceMatchRecoveryProcessor, ReferenceMatchRecoveryScanner,
  FeatureEvolutionDraftMiddleware,
  FeatureGapService,
  FeaturePublicationService,
  FeatureEvolutionQueryService,
  DocumentEvolutionService,
  BomEvolutionArtifactService,
  BomEvolutionRuntimeService,
  BomRuleAdminService,
  BomEvolutionOutboxService,
  BomEvolutionOutboxProcessor,
  BomEvolutionEventService,
  ...BOM_EVOLUTION_PROVIDERS,
  FourLayerKnowledgeService,
  CaseKnowledgeScopeService,
  CaseKnowledgeRetrievalService,
  CaseDocumentIntakeService,
  CaseDocumentOperationsService,
  OcrIntegrationCatalogService,
  RequirementExtractionSourceStateService,
  RequirementExtractionDelegationService,
  RequirementExtractionActivationService,
  RequirementExtractionService,
  RequirementExtractionSupplementService,
  RequirementEvidenceRetrievalService,
  DataXpertOntologyClient,
  BomOntologySyncService,
  SuperBomService,
  SuperBomImportService,
  SuperBomManifestService,
  SuperBomDrawingTrialExecutionService,
  CaseMasterDataContextService,
  CaseFeatureSnapshotService,
  PbomWorkbookService,
  PbomSyncClient,
  PbomLibraryService,
  PbomExtractionTasksService,
  PbomExtractionProcessor,
  PbomDocumentImportService,
  PbomRecallService,
  PbomComponentRecallService,
  PbomSelectionService,
  ConfigurationProjectionService,
  InquiryLifecycleService,
  InquiryWorkbenchService,
  EngineeringLifecycleService,
  MaterialPriceService,
  QuotationExcelService,
  QuotationSystemClient,
  { provide: PRICING_PORT, useExisting: QuotationSystemClient },
  CommercialLifecycleService,
  FulfillmentLifecycleService,
  FulfillmentDocumentService,
  LifecycleQueryService,
  BomPipelineProvider,
  BomPipelineContribution,
  ...BOM_PIPELINE_EVIDENCE_PROVIDERS,
  BomPipelineActionsService,
  BomDocumentPipelineActionsService,
  BomPipelineAssignmentsService,
  BomPipelineRefreshService,
  BomExecutionObserverService,
  ...BOM_SOP_RUNTIME_PROVIDERS,
  RetryFlowNodeService,
  ...OPERATIONS_PROVIDERS,
  CaseCoordinationMiddleware,
  SalesInquiryMiddleware,
  PbomConfigurationMiddleware,
  EngineeringLifecycleMiddleware,
  CommercialLifecycleMiddleware,
  FulfillmentLifecycleMiddleware,
  OrchestratorViewCapabilitiesMiddleware,
  CaseKnowledgeRetrievalMiddleware,
  RequirementBaselineMiddleware,
  KnowledgeGovernanceMiddleware,
  OntologySyncMiddleware,
  SuperBomMiddleware,
  PbomLibraryMiddleware,
  MaterialPriceMiddleware,
  ComponentSubstitutionPolicyMiddleware,
  BomLifecycleFlowViewProvider,
  BomNodeWorkbenchViewProvider,
  BomLifecycleDocumentCenterViewProvider,
  BomLifecycleApplicationManagementViewProvider,
  BomOntologySyncViewProvider,
  BomSuperBomViewProvider,
  BomPbomLibraryViewProvider,
  BomMaterialPriceViewProvider,
  BomComponentSubstitutionPolicyViewProvider,
  BomQuotationViewProvider,
  BomDocumentStudioViewProvider,
  BomFulfillmentDocumentViewProvider
]

/** The only NestJS/Xpert composition root for the new bounded contexts. */
@XpertServerPlugin({
  imports: [BomLifecyclePersistenceModule, CaseProjectModule, BomSopPipelineModule, SalesInquiryModule, TechnicalNoticeModule],
  entities: BOM_LIFECYCLE_REGISTERED_ENTITIES,
  providers: BOM_LIFECYCLE_PROVIDERS,
  exports: BOM_LIFECYCLE_PROVIDERS
})
export class BomLifecycleModule {}
