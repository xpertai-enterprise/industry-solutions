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
  BOM_ICON,
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME
} from './constants'

/** Explicitly enables the BOM review view without coupling it to contract-processing tools. */
@Injectable()
@AgentMiddlewareStrategy(BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME)
export class BomReviewWorkbenchMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  meta: TAgentMiddlewareMeta = {
    name: BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Review Workbench',
      zh_Hans: 'BOM 审核台'
    },
    description: {
      en_US: 'Explicitly enables the BOM review workbench for assistants owned by the review team.',
      zh_Hans: '为审核团队维护的助手显式启用 BOM 审核台。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_REVIEW_WORKBENCH_CAPABILITY],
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
      name: BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
      tools: []
    }
  }
}
