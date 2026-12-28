import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_MATERIAL_CATALOG_FEATURE, BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME } from '../../../constants'
import { MaterialCatalogService } from '../../../application/capabilities/master-data/material-catalog.service'
import { defineAgentTool } from '../../core/define-agent-tool'
import { masterDataToolFields, scopeFromMiddlewareContext } from '../../core/master-data-middleware.helpers'
import { withAppRoleGuard } from '../../core/app-role-guard'
import { MATERIAL_PRICE_ICON } from '../../../ui/module-icons'

const schema = z.object({ offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(50), snapshotId: z.string().uuid().optional(), search: z.string().max(160).optional() }).strict()
@Injectable()
@AgentMiddlewareStrategy(BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME)
export class MaterialCatalogMiddleware implements IAgentMiddlewareStrategy {
  constructor(readonly catalog: MaterialCatalogService) {}
  meta: TAgentMiddlewareMeta = { name: BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME, label: { en_US: 'Material catalog', zh_Hans: '物料主数据' }, description: { en_US: 'Read versioned authoritative catalogs. Import and publication are administrator View actions.', zh_Hans: '查询版本化正式物料；导入与发布由管理员在工作台完成。' }, icon: MATERIAL_PRICE_ICON, features: [BOM_MATERIAL_CATALOG_FEATURE] }
  getToolNames(_options?: unknown): readonly string[] {
    return ['material_catalog_read']
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): AgentMiddleware {
    const scope = scopeFromMiddlewareContext(context)
    return withAppRoleGuard({ name: BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME, tools: [defineAgentTool(async (input: z.infer<typeof schema>) => JSON.stringify(input.snapshotId
      ? await this.catalog.items(scope, input.snapshotId, input.offset, input.limit, input.search)
      : await this.catalog.list(scope, input.offset, input.limit)), masterDataToolFields('material_catalog_read', 'Read catalog history or a page of authoritative material facts. Never claim whole-catalog absence from a page.', schema))] }, context, ['base_data_administrator'], BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME)
  }
}
