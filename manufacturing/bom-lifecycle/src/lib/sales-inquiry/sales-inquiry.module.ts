import { Module } from '@nestjs/common'
import { CaseProjectModule } from '../application/core/case-project/case-project.module'
import { BomSopPipelineModule } from '../sop-pipeline/sop-pipeline.module'
import { TypeOrmModule } from '@nestjs/typeorm'
import {
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  OutboxEventEntity,
  PbomFeatureValueEntity,
  PbomRootEntity
} from '../infrastructure/entities'
import { SalesInquiryQueryService } from './application/sales-inquiry-query.service'
import { SalesInquiryService } from './application/sales-inquiry.service'
import { SALES_INQUIRY_ENTITIES } from './infrastructure/entities/sales-inquiry.entities'
import { SalesInquiryMiddleware } from './agent/sales-inquiry.middleware'

const SALES_INQUIRY_DEPENDENCY_ENTITIES = [
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  OutboxEventEntity,
  PbomRootEntity,
  PbomFeatureValueEntity
] as const

@Module({
  imports: [TypeOrmModule.forFeature([...SALES_INQUIRY_ENTITIES, ...SALES_INQUIRY_DEPENDENCY_ENTITIES]), CaseProjectModule, BomSopPipelineModule],
  providers: [SalesInquiryService, SalesInquiryQueryService, SalesInquiryMiddleware],
  exports: [SalesInquiryService, SalesInquiryQueryService, SalesInquiryMiddleware]
})
export class SalesInquiryModule {}
