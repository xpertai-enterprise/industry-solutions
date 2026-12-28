import { Injectable } from '@nestjs/common'
import { type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy, type PromiseOrValue } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { MaterialPriceService } from '../../../application/nodes/quotation/material-price.service'
import { BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_PRICE_MIDDLEWARE_NAME, BOM_MATERIAL_PRICE_TOOL_NAMES } from '../../../constants'
import { defineAgentTool } from '../../core/define-agent-tool'
import { changeSummarySchema, confirmedSchema, masterDataToolFields, scopeFromMiddlewareContext, withMasterDataProgress } from '../../core/master-data-middleware.helpers'
import { MATERIAL_PRICE_ICON } from '../../core/middleware-icons'

const pageSchema = {
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(200).default(50)
}
const listSchema = z.object({ ...pageSchema, search: z.string().trim().max(240).optional(), status: z.enum(['active', 'inactive', 'all']).default('active') }).strict()
const searchSchema = z.object({
  ...pageSchema,
  priceListId: z.string().uuid().optional(),
  search: z.string().trim().max(240).optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active')
}).strict()
const simulateSchema = z.object({
  name: z.string().trim().max(240).optional(),
  currency: z.string().trim().length(3).default('CNY'),
  changeSummary: changeSummarySchema
}).strict()
const setStatusSchema = z.object({
  priceListId: z.string().uuid(),
  status: z.enum(['active', 'inactive']),
  confirmed: confirmedSchema,
  changeSummary: changeSummarySchema
}).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_MATERIAL_PRICE_MIDDLEWARE_NAME)
export class MaterialPriceMiddleware implements IAgentMiddlewareStrategy {
  constructor(private readonly prices: MaterialPriceService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
    label: { en_US: 'Material Prices', zh_Hans: '物料价格表' },
    description: { en_US: 'Inspect governed material prices and maintain explicitly labeled simulated tables.', zh_Hans: '读取受控物料价格，并维护明确标识的模拟价格表。' },
    icon: MATERIAL_PRICE_ICON,
    features: [BOM_MATERIAL_PRICE_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_MATERIAL_PRICE_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromMiddlewareContext(context)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(async (input: z.infer<typeof listSchema>) => JSON.stringify(await this.prices.listPriceLists(scope, input)), masterDataToolFields(
        'material_price_list_tables', 'List governed material price tables. Simulated sources remain explicitly labeled.', listSchema
      )),
      defineAgentTool(async (input: z.infer<typeof searchSchema>) => JSON.stringify(await this.prices.listPriceEntries(scope, input)), masterDataToolFields(
        'material_price_search_entries', 'Search governed material price entries by material number or description. Never infer a missing price.', searchSchema
      )),
      defineAgentTool(async (input: z.infer<typeof simulateSchema>) => JSON.stringify(await this.prices.createSimulatedPriceList(scope, {
        name: input.name,
        currency: input.currency
      })), masterDataToolFields(
        'material_price_create_simulated_table', 'Create a deterministic development-only simulated price table from formal Technical BOM materials. It must never be represented as enterprise pricing.', simulateSchema
      )),
      defineAgentTool(async (input: z.infer<typeof setStatusSchema>) => JSON.stringify(await this.prices.setStatus(scope, input.priceListId, input.status)), masterDataToolFields(
        'material_price_set_table_status', 'Activate or deactivate a material price table after explicit user confirmation.', setStatusSchema
      ))
    ]
    return withMasterDataProgress(BOM_MATERIAL_PRICE_MIDDLEWARE_NAME, new Set([
      'material_price_create_simulated_table', 'material_price_set_table_status'
    ]), tools, context, ['base_data_administrator'])
  }
}
