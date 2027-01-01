import { FULFILLMENT_LIFECYCLE_ICON } from '../../../ui/module-icons'
import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { FulfillmentLifecycleService } from '../../../application/nodes/contract-production-technical-notice/fulfillment-lifecycle.service'
import {
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_TOOL_NAMES,
  lifecycleArtifactName
} from '../../../constants'
import { defineContextualCaseAgentTool } from '../../core/define-agent-tool'
import {
  createLifecycleMiddlewareRuntime,
  getCaseSchema,
  jsonObjectSchema,
  lifecycleToolFields,
  mutationShape,
  scopeFromContext
} from '../../core/lifecycle-middleware.shared'

const contractSchema = z.object({
  ...mutationShape,
  quotationId: z.string().uuid(),
  contractSnapshot: jsonObjectSchema
}).strict()
const productionSchema = z.object({
  ...mutationShape,
  contractId: z.string().uuid(),
  technicalBomId: z.string().uuid(),
  releaseSnapshot: jsonObjectSchema
}).strict()

const FULFILLMENT_PROGRESS_TOOL_NAMES = new Set<string>([
  'prepare_contract',
  'prepare_production'
].map(lifecycleArtifactName))

@Injectable()
@AgentMiddlewareStrategy(BOM_FULFILLMENT_MIDDLEWARE_NAME)
export class FulfillmentLifecycleMiddleware implements IAgentMiddlewareStrategy {
  constructor(private readonly fulfillment: FulfillmentLifecycleService) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_FULFILLMENT_MIDDLEWARE_NAME,
    label: { en_US: 'Contract and Fulfillment', zh_Hans: '合同与履约' },
    description: {
      en_US: 'Prepare contract packages and production releases.',
      zh_Hans: '准备合同包和报产发布，等待人工确认签署与接收。'
    },
    icon: FULFILLMENT_LIFECYCLE_ICON,
    features: [BOM_FULFILLMENT_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_FULFILLMENT_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const tools = [
      defineContextualCaseAgentTool(async (input: z.infer<typeof getCaseSchema> & { caseId: string }) => JSON.stringify(
        await this.fulfillment.getWorkbench(input.caseId, scope)
      ), lifecycleToolFields('get_fulfillment_workbench', 'Read the current quotation, Technical BOM, contract package, production release, requirements and human-controlled gates. Read this before drafting any fulfillment document.', getCaseSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof contractSchema> & { caseId: string }) => JSON.stringify(
        await this.fulfillment.prepareContract({ ...input, scope })
      ), lifecycleToolFields('prepare_contract', 'Prepare a contract package from the locked quotation. This tool cannot claim that a contract was signed.', contractSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof productionSchema> & { caseId: string }) => JSON.stringify(
        await this.fulfillment.prepareProduction({ ...input, scope })
      ), lifecycleToolFields('prepare_production', 'Prepare a production release after a trusted application has confirmed contract signature.', productionSchema))
    ]
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_FULFILLMENT_MIDDLEWARE_NAME,
      tools,
      progressToolNames: FULFILLMENT_PROGRESS_TOOL_NAMES,
      allowedRoleKeys: ['fulfillment_coordinator']
    }, context)
  }
}
