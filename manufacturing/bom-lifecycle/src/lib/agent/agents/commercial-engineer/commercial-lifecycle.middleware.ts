import { QUOTATION_ICON } from '../../../ui/module-icons'
import { Injectable, Optional } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { CommercialLifecycleService } from '../../../application/nodes/quotation/commercial-lifecycle.service'
import { MaterialPriceService } from '../../../application/nodes/quotation/material-price.service'
import {
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_TOOL_NAMES,
  lifecycleArtifactName
} from '../../../constants'
import { defineAgentTool, defineContextualCaseAgentTool } from '../../core/define-agent-tool'
import {
  createLifecycleMiddlewareRuntime,
  getCaseSchema,
  jsonObjectSchema,
  lifecycleToolFields,
  mutationShape,
  scopeFromContext
} from '../../core/lifecycle-middleware.shared'

const materialPriceListSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(160).optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active')
}).strict()
const materialPriceSearchSchema = z.object({
  priceListId: z.string().uuid().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(160).optional()
}).strict()
const costingAssumptionsSchema = z.object({
  scrapRate: z.number().min(0).max(1).optional(),
  laborCost: z.number().min(0).optional(),
  depreciationCost: z.number().min(0).optional(),
  energyCost: z.number().min(0).optional(),
  otherManufacturingCost: z.number().min(0).optional(),
  salesCost: z.number().min(0).optional(),
  targetGrossMarginRate: z.number().min(0).max(0.95).optional(),
  taxRate: z.number().min(0).max(1).optional()
}).strict()
const createCostingRevisionSchema = z.object({
  ...mutationShape,
  priceListId: z.string().uuid().optional(),
  currency: z.string().trim().length(3),
  assumptions: costingAssumptionsSchema.optional()
}).strict()
const costingMutationSchema = z.object({ ...mutationShape, costingRevisionId: z.string().uuid() }).strict()
const quotationFromCostingSchema = z.object({
  ...mutationShape,
  costingRevisionId: z.string().uuid(),
  customerName: z.string().trim().max(240).optional(),
  validDays: z.number().int().min(1).max(365).optional(),
  taxRate: z.number().min(0).max(1).optional()
}).strict()
const quotationSchema = z.object({
  ...mutationShape,
  technicalBomId: z.string().uuid(),
  currency: z.string().trim().length(3),
  totalAmount: z.string().regex(/^\d{1,15}(\.\d{1,4})?$/).optional(),
  pricingSnapshot: jsonObjectSchema
}).strict()
const quotationMutationSchema = z.object({ ...mutationShape, quotationId: z.string().uuid() }).strict()

const COMMERCIAL_PROGRESS_TOOL_NAMES = new Set<string>([
  'create_costing_revision',
  'validate_costing_revision',
  'lock_costing_revision',
  'create_quotation_from_costing',
  'create_quotation',
  'lock_quotation'
].map(lifecycleArtifactName))

@Injectable()
@AgentMiddlewareStrategy(BOM_COMMERCIAL_MIDDLEWARE_NAME)
export class CommercialLifecycleMiddleware implements IAgentMiddlewareStrategy {
  constructor(
    private readonly commercial: CommercialLifecycleService,
    @Optional() private readonly materialPrices?: MaterialPriceService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_COMMERCIAL_MIDDLEWARE_NAME,
    label: { en_US: 'Costing and Quotation', zh_Hans: '成本与报价' },
    description: {
      en_US: 'Read governed prices and create, validate and lock costing and quotation revisions.',
      zh_Hans: '读取受控价格，并创建、校验和锁定成本及报价版本。'
    },
    icon: QUOTATION_ICON,
    features: [BOM_COMMERCIAL_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_COMMERCIAL_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const tools = [
      defineContextualCaseAgentTool(async (input: z.infer<typeof getCaseSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.getWorkbench(input.caseId, scope)
      ), lifecycleToolFields('get_quotation_workbench', 'Read the current locked Technical BOM, costing revision, customer quotation version, validation issues and external quotation-system configuration.', getCaseSchema)),
      defineAgentTool(async (input: z.infer<typeof materialPriceListSchema>) => JSON.stringify(
        await this.materialPriceApi().listPriceLists(scope, input)
      ), lifecycleToolFields('list_material_price_lists', 'List governed material price lists. Simulated prices are labeled and must not be represented as enterprise prices.', materialPriceListSchema)),
      defineAgentTool(async (input: z.infer<typeof materialPriceSearchSchema>) => JSON.stringify(
        await this.materialPriceApi().listPriceEntries(scope, input)
      ), lifecycleToolFields('search_material_prices', 'Search governed material price conditions by material number or description. Read-only; never invent a missing unit price.', materialPriceSearchSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof createCostingRevisionSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.createCostingRevision({ ...input, currency: input.currency.toUpperCase(), scope })
      ), lifecycleToolFields('create_costing_revision', 'Create a versioned costing revision from the current locked Technical BOM and a governed material price list. Missing prices remain blocking validation issues.', createCostingRevisionSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof costingMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.validateCosting({ ...input, scope })
      ), lifecycleToolFields('validate_costing_revision', 'Validate the costing revision after every missing price and calculation issue is resolved.', costingMutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof costingMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.lockCosting({ ...input, scope })
      ), lifecycleToolFields('lock_costing_revision', 'Lock a validated costing revision. The locked revision is the only allowed source for a customer quotation.', costingMutationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof quotationFromCostingSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.createQuotationFromCosting({ ...input, scope })
      ), lifecycleToolFields('create_quotation_from_costing', 'Create a customer-facing quotation version from one locked costing revision; preserves margin, tax and source traceability.', quotationFromCostingSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof quotationSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.createQuotation({ ...input, scope })
      ), lifecycleToolFields('create_quotation', 'Create a versioned quotation against the locked Technical BOM.', quotationSchema)),
      defineContextualCaseAgentTool(async (input: z.infer<typeof quotationMutationSchema> & { caseId: string }) => JSON.stringify(
        await this.commercial.lockQuotation({ ...input, scope })
      ), lifecycleToolFields('lock_quotation', 'Lock the current quotation after pricing is complete.', quotationMutationSchema))
    ]
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_COMMERCIAL_MIDDLEWARE_NAME,
      tools,
      progressToolNames: COMMERCIAL_PROGRESS_TOOL_NAMES,
      allowedRoleKeys: ['commercial_engineer']
    }, context)
  }

  private materialPriceApi() {
    if (!this.materialPrices) throw new Error('Material price service is unavailable')
    return this.materialPrices
  }
}
