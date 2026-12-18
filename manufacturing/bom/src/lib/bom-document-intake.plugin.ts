import { TypeOrmModule } from '@nestjs/typeorm'
import type { IOnPluginBootstrap, IOnPluginDestroy } from '@xpert-ai/plugin-sdk'
import { XpertServerPlugin } from '@xpert-ai/plugin-sdk'
import { BomContractTechnicalAnalysisService } from './bom-contract-technical-analysis.service'
import { BomContractDocumentService } from './bom-contract-document.service'
import { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import { BomDocumentIntakeConfigService } from './bom-document-intake-config.service'
import { BomMaterialExcelImportService } from './bom-material-excel-import.service'
import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import { BomMaterialItemService } from './bom-material-item.service'
import { BomPbomGenerationService } from './bom-pbom-generation.service'
import { BomPbomLibraryMiddleware } from './bom-pbom-library.middleware'
import { PbomUnderstandingService } from './pbom-understanding.service'
import { PbomProfileReviewService } from './pbom-profile-review.service'
import { BomMaterialMasterAdminMiddleware } from './bom-material-master.middleware'
import { BomReferenceLibraryService } from './bom-reference-library.service'
import {
  BomReferenceLibraryAdminMiddleware,
  BomReferenceLibraryUseMiddleware
} from './bom-reference-library.middleware'
import { BomProductProfileAdminMiddleware, BomProductProfileUseMiddleware } from './bom-product-profile.middleware'
import { BomTechnicalNoticeMaterialMatcherService } from './bom-technical-notice-material-matcher.service'
import { BomTechnicalNoticeMiddleware } from './bom-technical-notice.middleware'
import { BomTechnicalNoticeService } from './bom-technical-notice.service'
import { BomAlgorithmConfigAdminMiddleware } from './bom-algorithm-config.middleware'
import { BomCreationGateway } from './bom-creation.gateway'
import { BomDocumentIntakeMiddleware } from './bom-document-intake.middleware'
import { BomReviewWorkbenchMiddleware } from './bom-review-workbench.middleware'
import { BomDocumentIntakeService } from './bom-document-intake.service'
import { BomDocumentIntakeViewProvider } from './bom-document-intake-view.provider'
import {
  AUTONOMOUS_DRAWING_MATERIAL_ENTITIES,
  BomDrawingMaterialModule,
  DRAWING_REGISTRY_EXCEL_IMPORT_ENTITIES,
  DRAWING_MATERIAL_CHARACTERISTIC_ENTITIES
} from './drawing-material/drawing-material.module'
import {
  BomQuickQuotationModule,
  QUICK_QUOTATION_ENTITIES
} from './quick-quotation/quick-quotation.module'
import {
  BomMaterialOntologyModule,
  MATERIAL_ONTOLOGY_ENTITIES
} from './material-ontology/material-ontology.module'
import {
  BomMaterialPricingModule,
  MATERIAL_PRICING_ENTITIES
} from './material-pricing/material-pricing.module'
import {
  BomChangeDetail,
  BomContractDocument,
  BomDocumentIntakeConfig,
  BomGeneratedPbom,
  BomContractProductAttribute,
  BomContractProductMatch,
  BomContractReferenceComparison,
  BomContractReparseJob,
  BomContractTechnicalDifferenceEntity,
  BomMaterialMaster,
  BomMaterialMasterMergeEvent,
  BomMaterialMasterMergeMapping,
  BomMaterialItem,
  BomProductProfile,
  BomPbomUnderstanding,
  BomReferenceApplicability,
  BomReferenceEvidence,
  BomReferencePackage,
  BomReferenceRequirement,
  BomReferenceSourceDocument,
  BomTechnicalNotice,
  BomTechnicalNoticeChangeLine,
  BomWorkOrder
} from './entities'

const BOM_DOCUMENT_INTAKE_ENTITIES = [
  BomWorkOrder,
  BomChangeDetail,
  BomMaterialItem,
  BomMaterialMaster,
  BomMaterialMasterMergeEvent,
  BomMaterialMasterMergeMapping,
  BomProductProfile,
  BomPbomUnderstanding,
  BomTechnicalNotice,
  BomTechnicalNoticeChangeLine,
  BomContractProductMatch,
  BomContractDocument,
  BomDocumentIntakeConfig,
  BomGeneratedPbom,
  BomContractProductAttribute,
  BomContractReparseJob,
  BomContractTechnicalDifferenceEntity,
  BomReferencePackage,
  BomReferenceSourceDocument,
  BomReferenceRequirement,
  BomReferenceEvidence,
  BomReferenceApplicability,
  BomContractReferenceComparison,
  ...DRAWING_MATERIAL_CHARACTERISTIC_ENTITIES,
  ...AUTONOMOUS_DRAWING_MATERIAL_ENTITIES,
  ...DRAWING_REGISTRY_EXCEL_IMPORT_ENTITIES,
  ...QUICK_QUOTATION_ENTITIES,
  ...MATERIAL_ONTOLOGY_ENTITIES,
  ...MATERIAL_PRICING_ENTITIES
]

@XpertServerPlugin({
  imports: [
    TypeOrmModule.forFeature(BOM_DOCUMENT_INTAKE_ENTITIES),
    BomMaterialOntologyModule,
    BomMaterialPricingModule,
    BomDrawingMaterialModule,
    BomQuickQuotationModule
  ],
  entities: BOM_DOCUMENT_INTAKE_ENTITIES,
  providers: [
    BomCreationGateway,
    BomDocumentIntakeService,
    BomContractTechnicalAnalysisService,
    BomContractDocumentService,
    BomContractProductMatcherService,
    BomPbomGenerationService,
    BomMaterialExcelImportService,
    BomMaterialMasterGovernanceService,
    BomMaterialItemService,
    PbomUnderstandingService,
    PbomProfileReviewService,
    BomDocumentIntakeConfigService,
    BomReferenceLibraryService,
    BomTechnicalNoticeMaterialMatcherService,
    BomTechnicalNoticeService,
    BomMaterialMasterAdminMiddleware,
    BomProductProfileAdminMiddleware,
    BomProductProfileUseMiddleware,
    BomPbomLibraryMiddleware,
    BomDocumentIntakeMiddleware,
    BomReviewWorkbenchMiddleware,
    BomReferenceLibraryAdminMiddleware,
    BomReferenceLibraryUseMiddleware,
    BomTechnicalNoticeMiddleware,
    BomAlgorithmConfigAdminMiddleware,
    BomDocumentIntakeViewProvider
  ],
  exports: [
    BomDocumentIntakeService,
    BomContractTechnicalAnalysisService,
    BomContractDocumentService,
    BomContractProductMatcherService,
    BomPbomGenerationService,
    BomMaterialExcelImportService,
    BomMaterialMasterGovernanceService,
    BomMaterialItemService,
    PbomUnderstandingService,
    PbomProfileReviewService,
    BomDocumentIntakeConfigService,
    BomReferenceLibraryService,
    BomTechnicalNoticeMaterialMatcherService,
    BomTechnicalNoticeService,
    BomMaterialMasterAdminMiddleware,
    BomProductProfileAdminMiddleware,
    BomProductProfileUseMiddleware,
    BomPbomLibraryMiddleware,
    BomReviewWorkbenchMiddleware,
    BomReferenceLibraryAdminMiddleware,
    BomReferenceLibraryUseMiddleware,
    BomTechnicalNoticeMiddleware,
    BomAlgorithmConfigAdminMiddleware
  ]
})
export class BomDocumentIntakePlugin implements IOnPluginBootstrap, IOnPluginDestroy {
  private logEnabled = true

  onPluginBootstrap(): void | Promise<void> {
    if (this.logEnabled) {
      console.log(`${BomDocumentIntakePlugin.name} is being bootstrapped...`)
    }
  }

  onPluginDestroy(): void | Promise<void> {
    if (this.logEnabled) {
      console.log(`${BomDocumentIntakePlugin.name} is being destroyed...`)
    }
  }
}
