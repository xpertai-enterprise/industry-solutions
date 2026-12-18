import { Injectable } from '@nestjs/common'
import { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import {
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
  BOM_ICON
} from './constants'

@Injectable()
@AgentMiddlewareStrategy(BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME)
export class BomAlgorithmConfigAdminMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  meta: TAgentMiddlewareMeta = {
    name: BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Algorithm Config Admin',
      zh_Hans: 'BOM 算法配置管理'
    },
    description: {
      en_US: 'Enables administrator access to BOM matching algorithm configuration workbench views.',
      zh_Hans: '启用 BOM 匹配算法配置管理视图的管理员访问能力。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#7c3aed'
    },
    features: [BOM_ALGORITHM_CONFIG_ADMIN_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(
    _options: Record<string, never>,
    _context: IAgentMiddlewareContext
  ): PromiseOrValue<AgentMiddleware> {
    return {
      name: BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
      tools: []
    }
  }
}
