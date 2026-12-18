import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { BomDrawingMaterialModule } from '../drawing-material/drawing-material.module'
import {
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from '../drawing-material/drawing-material.entities'
import {
  BomMaterialPricingModule,
  MaterialPriceCondition,
  MaterialPriceList
} from '../material-pricing/material-pricing.module'
import { BomMaterialItem, BomMaterialMaster, BomProductProfile } from '../entities'
import {
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  MaterialMatchRun
} from '../material-ontology/entities'
import { QuotationPriceMatchService } from './quotation-price-match.service'
import { QUICK_QUOTATION_ENTITIES } from './quick-quotation.entities'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationOntologyClient } from './quick-quotation-ontology.client'
import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'
import { QuickQuotationDrawingLinkService } from './quick-quotation-drawing-link.service'
import { QuickQuotationConfigurationResolverService } from './quick-quotation-configuration-resolver.service'
import { QuickQuotationContractService } from './quick-quotation-contract.service'
import { QuickQuotationExcelService } from './quick-quotation-excel.service'
import { QuickQuotationFactService } from './quick-quotation-fact.service'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { QuickQuotationTechnicalContextService } from './quick-quotation-technical-context.service'
import { QuickQuotationSourceExtractionQueueService } from './quick-quotation-source-extraction-queue.service'
import {
  QuickQuotationSourceExtractionDispatchProcessor,
  QuickQuotationSourceExtractionMonitorProcessor
} from './quick-quotation-source-extraction-queue.processor'
import { BomQuickQuotationSourceMiddleware } from './quick-quotation-source.middleware'
import { BomQuickQuotationMiddleware } from './quick-quotation.middleware'
import { BomAutonomousQuickQuotationSourceMiddleware } from './autonomous-quick-quotation-source.middleware'
import { BomAutonomousQuickQuotationMiddleware } from './autonomous-quick-quotation.middleware'
import { QuickQuotationViewProvider } from './quick-quotation-view.provider'
import { QuickQuotePriceReviewService } from './quick-quote-price-review.service'
import { BomOntologyManagementViewProvider } from './bom-ontology-management-view.provider'
import { PbomStructureProjectionService } from './pbom-structure-projection.service'
import { SuperBomRuleEngineService } from './super-bom-rule-engine.service'
import { BomSuperBomLibraryMiddleware } from './super-bom-library.middleware'
import { SuperBomService } from './super-bom.service'
import { OntologyQueryService } from '../ontology-query.service'
import { BomMaterialOntologyModule } from '../material-ontology/material-ontology.module'

const QUICK_QUOTATION_DEPENDENCY_ENTITIES = [
  DrawingSourceDocument,
  DrawingExtractionRun,
  DrawingAttributeObservation,
  DrawingMaterialCharacteristic,
  MaterialPriceList,
  MaterialPriceCondition,
  BomMaterialMaster,
  MaterialMatchRun,
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  BomMaterialItem,
  BomProductProfile
]

@Module({
  imports: [
    BomDrawingMaterialModule,
    BomMaterialOntologyModule,
    BomMaterialPricingModule,
    TypeOrmModule.forFeature([...QUICK_QUOTATION_ENTITIES, ...QUICK_QUOTATION_DEPENDENCY_ENTITIES])
  ],
  providers: [
    SuperBomRuleEngineService,
    PbomStructureProjectionService,
    SuperBomService,
    QuickQuotationContractService,
    QuickQuotationConfigurationResolverService,
    QuickQuotationFactService,
    QuickQuotationDrawingLinkService,
    QuickQuotationSourceMaterialBridgeService,
    QuickQuotationTechnicalContextService,
    QuickQuotationSourceIntakeService,
    QuickQuotationSourceExtractionQueueService,
    QuickQuotationSourceExtractionDispatchProcessor,
    QuickQuotationSourceExtractionMonitorProcessor,
    BomQuickQuotationMiddleware,
    BomQuickQuotationSourceMiddleware,
    BomAutonomousQuickQuotationMiddleware,
    BomAutonomousQuickQuotationSourceMiddleware,
    QuickQuotationSourceUploadService,
    QuickQuotationProjectService,
    QuickQuotePriceReviewService,
    QuotationPriceMatchService,
    QuickQuotationCostingService,
    QuickQuotationOntologyClient,
    OntologyQueryService,
    QuickQuotationOntologyService,
    QuickQuotationExcelService,
    BomSuperBomLibraryMiddleware,
    QuickQuotationViewProvider,
    BomOntologyManagementViewProvider
  ],
  exports: [
    SuperBomRuleEngineService,
    PbomStructureProjectionService,
    SuperBomService,
    QuickQuotationContractService,
    QuickQuotationConfigurationResolverService,
    QuickQuotationFactService,
    QuickQuotationDrawingLinkService,
    QuickQuotationSourceMaterialBridgeService,
    QuickQuotationTechnicalContextService,
    QuickQuotationSourceIntakeService,
    QuickQuotationSourceExtractionQueueService,
    BomQuickQuotationMiddleware,
    BomQuickQuotationSourceMiddleware,
    BomAutonomousQuickQuotationMiddleware,
    BomAutonomousQuickQuotationSourceMiddleware,
    QuickQuotationSourceUploadService,
    QuickQuotationProjectService,
    QuickQuotePriceReviewService,
    QuickQuotationCostingService,
    OntologyQueryService,
    QuickQuotationOntologyService,
    QuickQuotationExcelService,
    BomSuperBomLibraryMiddleware,
    QuickQuotationViewProvider,
    BomOntologyManagementViewProvider
  ]
})
export class BomQuickQuotationModule {}

export * from './quick-quotation.entities'
export * from './quick-quotation.types'
export * from './quick-quotation-costing.service'
export * from './quick-quote-price-review.service'
export * from './quotation-price-match.service'
export * from './quick-quotation-ontology.manifest'
export * from './quick-quotation-ontology.mapper'
export * from './quick-quotation-ontology-rdf'
export * from './quick-quotation-ontology-definition'
export * from './quick-quotation-ontology.service'
export * from './quick-quotation-ontology.types'
export * from './quick-quotation-configuration-resolver.service'
export * from './quick-quotation-contract.service'
export * from './quick-quotation-excel.service'
export * from './quick-quotation-component-context-excel'
export * from './quick-quotation-fact.service'
export * from './quick-quotation-drawing-link.service'
export * from './quick-quotation-source-intake.service'
export * from './quick-quotation-source-material-bridge.service'
export * from './quick-quotation-technical-context.service'
export * from './quick-quotation-source-extraction-queue.service'
export * from './quick-quotation-source.middleware'
export * from './quick-quotation.middleware'
export * from './autonomous-quick-quotation-agent-tools'
export * from './autonomous-quick-quotation-ontology-tools'
export * from './autonomous-quick-quotation-source.middleware'
export * from './autonomous-quick-quotation.middleware'
export * from './quick-quotation-source-upload.service'
export * from './quick-quotation-project.service'
export * from './pbom-structure-projection.service'
export * from './quick-quotation-view.provider'
export * from './bom-ontology-management-view.provider'
export * from './super-bom-rule-engine.service'
export * from './super-bom-library.middleware'
export * from './super-bom.service'
