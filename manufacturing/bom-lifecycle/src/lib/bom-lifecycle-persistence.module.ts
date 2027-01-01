// Plugin artifact metadata and Nest's auto-loaded DataSource must register the same entities.
import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ConflictExperienceEntity } from './document-bom/conflicts/conflict-experience.entity'
import { DOCUMENT_EVOLUTION_ENTITIES } from './document-bom/evolution/entities'
import { DOCUMENT_BOM_ENTITIES } from './document-bom/runtime/document-bom.entities'
import { FeatureExtractionBatchEntity } from './document-bom/runtime/feature-extraction-batch.entity'
import { BOM_LIFECYCLE_ENTITIES } from './infrastructure/entities'
import { BomPipelineProjectionEntity, BomPipelineRefreshEntity } from './integration/project-pipeline/bom-pipeline.entity'
import { OPERATIONS_ENTITIES } from './operations/infrastructure/operations.entities'
import { SALES_INQUIRY_ENTITIES } from './sales-inquiry/infrastructure/entities/sales-inquiry.entities'
import { BomSopReceiptEntity } from './sop-pipeline/sop-receipt.entity'
import { TECHNICAL_NOTICE_ENTITIES } from './technical-notice/infrastructure/technical-notice.entities'

export const BOM_LIFECYCLE_REGISTERED_ENTITIES = [
  FeatureExtractionBatchEntity,
  BomPipelineProjectionEntity,
  BomPipelineRefreshEntity,
  BomSopReceiptEntity,
  ConflictExperienceEntity,
  ...DOCUMENT_EVOLUTION_ENTITIES,
  ...DOCUMENT_BOM_ENTITIES,
  ...BOM_LIFECYCLE_ENTITIES,
  ...SALES_INQUIRY_ENTITIES,
  ...OPERATIONS_ENTITIES,
  ...TECHNICAL_NOTICE_ENTITIES
]

@Module({
  imports: [TypeOrmModule.forFeature(BOM_LIFECYCLE_REGISTERED_ENTITIES)],
  exports: [TypeOrmModule]
})
export class BomLifecyclePersistenceModule {}
