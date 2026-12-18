import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { FlowTemplateRegistry } from '../domain/flow-template.registry'
import { BOM_LIFECYCLE_ENTITIES } from '../infrastructure/entities'
import { LifecycleStore } from '../application/core/lifecycle-store.service'
import { FlowRuntimeService } from '../application/flow/flow-runtime.service'
import { BomChangePlanService } from './application/bom-change-plan.service'
import { BomChangePlanMaterializationService } from './application/bom-change-plan-materialization.service'
import { TechnicalNoticeInterpretationContractBuilder } from './application/technical-notice-contract.builder'
import { TechnicalNoticeInterpretationService } from './application/technical-notice-interpretation.service'
import { NoticeComponentResolutionService } from './application/notice-component-resolution.service'
import { ComponentSubstitutionPolicyService } from './application/component-substitution-policy.service'
import { TECHNICAL_NOTICE_ENTITIES } from './infrastructure/technical-notice.entities'

const TECHNICAL_NOTICE_PROVIDERS = [
  FlowTemplateRegistry,
  FlowRuntimeService,
  LifecycleStore,
  TechnicalNoticeInterpretationContractBuilder,
  TechnicalNoticeInterpretationService,
  NoticeComponentResolutionService,
  ComponentSubstitutionPolicyService,
  BomChangePlanService,
  BomChangePlanMaterializationService
]

/** Isolates technical-notice interpretation and BOM change planning from generic requirement extraction. */
@Module({
  imports: [TypeOrmModule.forFeature([...BOM_LIFECYCLE_ENTITIES, ...TECHNICAL_NOTICE_ENTITIES])],
  providers: TECHNICAL_NOTICE_PROVIDERS,
  exports: [
    TechnicalNoticeInterpretationContractBuilder,
    TechnicalNoticeInterpretationService,
    NoticeComponentResolutionService,
    ComponentSubstitutionPolicyService,
    BomChangePlanService,
    BomChangePlanMaterializationService
  ]
})
export class TechnicalNoticeModule {}
