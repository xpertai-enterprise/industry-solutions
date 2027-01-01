import { ORCHESTRATOR_VIEW_CAPABILITIES_ICON } from '../../../ui/module-icons'
import { Injectable } from '@nestjs/common'
import type { I18nObject } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import {
  BOM_COMMERCIAL_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
} from '../../../constants'
import { createLifecycleMiddlewareRuntime } from '../../core/lifecycle-middleware.shared'

/**
 * Exposes document, engineering and quotation workbenches without attaching
 * business tools to the root Agent. Contract and production workbenches remain
 * owned by the delegated Fulfillment Assistant.
 */
@Injectable()
@AgentMiddlewareStrategy(BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME)
export class OrchestratorViewCapabilitiesMiddleware implements IAgentMiddlewareStrategy {
  readonly meta = {
    name: BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
    label: { en_US: 'Orchestrator business views', zh_Hans: '编排助手业务视图' },
    description: {
      en_US: 'Expose document, BOM engineering and quotation workbenches to the Orchestrator without granting root-Agent business tools.',
      zh_Hans: '向编排助手展示文档、BOM 工程与成本报价工作台，不向根 Agent 授予业务工具。'
    },
    icon: ORCHESTRATOR_VIEW_CAPABILITIES_ICON,
    featureLabels: {
      'bom_lifecycle.document_intake': { en_US: 'Document intake', zh_Hans: '文档资料接入' },
      'bom_lifecycle.document_engineering': { en_US: 'Document BOM engineering', zh_Hans: '文档 BOM 工程' },
      [BOM_SALES_INQUIRY_FEATURE]: { en_US: 'Sales inquiry', zh_Hans: '销售技术征询' },
      [BOM_REQUIREMENT_BASELINE_FEATURE]: { en_US: 'Requirements and evidence', zh_Hans: '需求基线与证据' },
      [BOM_PBOM_CONFIGURATION_FEATURE]: { en_US: 'PBOM matching and configuration', zh_Hans: 'PBOM 匹配与配置' },
      [BOM_ENGINEERING_FEATURE]: { en_US: 'Technical BOM engineering', zh_Hans: '技术 BOM 工程' },
      [BOM_COMMERCIAL_FEATURE]: { en_US: 'Cost and quotation', zh_Hans: '成本与报价' }
    } satisfies Record<string, I18nObject>,
    features: [
      'bom_lifecycle.document_intake', 'bom_lifecycle.document_engineering',
      BOM_SALES_INQUIRY_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_PBOM_CONFIGURATION_FEATURE,
      BOM_ENGINEERING_FEATURE,
      BOM_COMMERCIAL_FEATURE
    ]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return []
  }

  createMiddleware(_options: unknown, _context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
      tools: []
    }, _context)
  }
}
