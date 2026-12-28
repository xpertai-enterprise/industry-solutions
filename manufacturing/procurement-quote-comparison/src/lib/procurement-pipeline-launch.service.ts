import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { PROCUREMENT_PIPELINE_TEMPLATE_REF } from './procurement-pipeline.js'
import { ProcurementQuoteComparisonService } from './procurement-quote-comparison.service.js'
import type { ProcurementScope } from './types.js'

const pipelineTargetSchema = z
  .object({
    ledgerId: z.string().trim().min(1).max(256),
    ledgerRevision: z.number().int().nonnegative(),
    periodId: z.string().trim().min(1).max(200)
  })
  .passthrough()

/** Starts the declared Procurement pipeline from a business workbench action. */
@Injectable()
export class ProcurementPipelineLaunchService {
  constructor(
    private readonly procurement: ProcurementQuoteComparisonService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtime: RuntimeCapabilityRegistry
  ) {}

  async initiateFinanceHandoff(scope: ProcurementScope, caseId: string) {
    if (!scope.userId || !scope.organizationId) throw new ForbiddenException('ERP_ORGANIZATION_REQUIRED')
    const data = await this.procurement.getWorkbenchData(scope, { caseId })
    if (!('item' in data) || !data.item) throw new ConflictException('PROCUREMENT_CASE_NOT_FOUND')
    const comparisonCase = data.item.case
    if (!comparisonCase.projectId) throw new ConflictException('PROCUREMENT_PROJECT_REQUIRED')
    if (!data.item.recommendation) throw new ConflictException('PROCUREMENT_RECOMMENDATION_REQUIRED')

    const context: ProjectPipelineContext = {
      projectId: comparisonCase.projectId,
      actor: {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        userId: scope.userId
      }
    }
    await this.runtime.require(ProjectAccessRuntimeCapability).assertEdit(context)

    const catalog = this.runtime.require(ProjectPipelineCatalogRuntimeCapability)
    const saved = (await catalog.bindings(context, { protocol: 3, limit: 100 })).items.find(
      (item) => item.configuration.binding.templateRef === PROCUREMENT_PIPELINE_TEMPLATE_REF
    )
    if (!saved) throw new ConflictException('PROCUREMENT_PIPELINE_NOT_CONFIGURED')

    const target = pipelineTargetSchema.safeParse(saved.configuration.binding.parameters)
    if (!target.success) throw new ConflictException('PROCUREMENT_FINANCE_TARGET_NOT_CONFIGURED')

    const commands = this.runtime.require(ProjectPipelineCommandsRuntimeCapability)
    const triggerKey = `procurement-finance-handoff:${caseId}:v0`
    const started = await commands.start(context, {
      bindingId: saved.id,
      triggerKey,
      title: `${comparisonCase.title} · 财务交接`,
      context: {
        caseId,
        revision: 0,
        ledgerId: target.data.ledgerId,
        ledgerRevision: target.data.ledgerRevision
      }
    })
    return { ...started, projectId: comparisonCase.projectId, triggerKey }
  }
}
