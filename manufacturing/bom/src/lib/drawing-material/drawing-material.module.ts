import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { DrawingCharacteristicDeliveryService } from './drawing-characteristic-delivery.service'
import { DrawingExtractionService } from './drawing-extraction.service'
import { BomDrawingMaterialMiddleware } from './drawing-material.middleware'
import { DrawingMaterialViewProvider } from './drawing-material-view.provider'
import { DRAWING_MATERIAL_CHARACTERISTIC_ENTITIES } from './drawing-material.entities'
import { DrawingNormalizationService } from './drawing-normalization.service'
import { DrawingRecognitionBatchService } from './drawing-recognition-batch.service'
import { DrawingRegistryService } from './drawing-registry.service'
import { DrawingRuleEngineService } from './drawing-rule-engine.service'
import { CadDrawingSourceAdapter, PdfDrawingSourceAdapter } from './drawing-source.adapters'
import { DrawingExtractionQueueService } from './drawing-extraction-queue.service'
import { DrawingLibraryService } from './drawing-library.service'
import { DrawingLibraryQueueService } from './drawing-library-queue.service'
import { DrawingLibraryIndexProcessor, DrawingLibraryMatchProcessor } from './drawing-library-queue.processor'
import { DrawingMaterialPricingService } from './drawing-material-pricing.service'
import {
  DrawingExtractionDispatchProcessor,
  DrawingExtractionMonitorProcessor
} from './drawing-extraction-queue.processor'
import { AUTONOMOUS_DRAWING_MATERIAL_ENTITIES } from './autonomous-drawing-material.entities'
import { AutonomousDrawingRequestService } from './autonomous-drawing-request.service'
import { AutonomousDrawingMaterialService } from './autonomous-drawing-material.service'
import { BomAutonomousDrawingMaterialMiddleware } from './autonomous-drawing-material.middleware'
import { AutonomousDrawingSummaryProcessor } from './autonomous-drawing-summary.processor'
import { DRAWING_REGISTRY_EXCEL_IMPORT_ENTITIES } from './drawing-registry-excel-import.entity'
import { DrawingRegistryExcelImportService } from './drawing-registry-excel-import.service'
import { BomMaterialOntologyModule } from '../material-ontology/material-ontology.module'
import { BomMaterialPricingModule } from '../material-pricing/material-pricing.module'
import { DrawingMaterialSourceAdapter } from './drawing-material-source.adapter'
import { DrawingStandardizationOrchestratorService } from './drawing-standardization-orchestrator.service'

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...DRAWING_MATERIAL_CHARACTERISTIC_ENTITIES,
      ...AUTONOMOUS_DRAWING_MATERIAL_ENTITIES,
      ...DRAWING_REGISTRY_EXCEL_IMPORT_ENTITIES
    ]),
    BomMaterialOntologyModule,
    BomMaterialPricingModule
  ],
  providers: [
    DrawingRegistryService,
    DrawingRegistryExcelImportService,
    DrawingNormalizationService,
    DrawingRuleEngineService,
    DrawingExtractionService,
    DrawingRecognitionBatchService,
    DrawingMaterialPricingService,
    DrawingLibraryService,
    DrawingLibraryQueueService,
    DrawingLibraryIndexProcessor,
    DrawingLibraryMatchProcessor,
    DrawingExtractionQueueService,
    DrawingExtractionDispatchProcessor,
    DrawingExtractionMonitorProcessor,
    AutonomousDrawingRequestService,
    AutonomousDrawingMaterialService,
    AutonomousDrawingSummaryProcessor,
    DrawingCharacteristicDeliveryService,
    DrawingMaterialSourceAdapter,
    DrawingStandardizationOrchestratorService,
    PdfDrawingSourceAdapter,
    CadDrawingSourceAdapter,
    BomDrawingMaterialMiddleware,
    BomAutonomousDrawingMaterialMiddleware,
    DrawingMaterialViewProvider
  ],
  exports: [
    DrawingRegistryService,
    DrawingRegistryExcelImportService,
    DrawingExtractionService,
    DrawingExtractionQueueService,
    DrawingRecognitionBatchService,
    DrawingMaterialPricingService,
    DrawingLibraryService,
    DrawingLibraryQueueService,
    DrawingCharacteristicDeliveryService,
    DrawingStandardizationOrchestratorService,
    AutonomousDrawingRequestService,
    AutonomousDrawingMaterialService,
    BomDrawingMaterialMiddleware,
    BomAutonomousDrawingMaterialMiddleware,
    DrawingMaterialViewProvider
  ]
})
export class BomDrawingMaterialModule {}

export * from './drawing-material.entities'
export * from './drawing-material.types'
export * from './drawing-material-pricing.service'
export * from './drawing-material-source.adapter'
export * from './drawing-standardization-orchestrator.service'
export * from './autonomous-drawing-material.entities'
export * from './drawing-registry-excel-import.entity'
export * from './drawing-registry-excel-import.service'
