import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { Injectable } from '@nestjs/common'
import { ChatMessageEventTypeEnum, ChatMessageStepCategory, type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import {
  BOM_ICON,
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES,
  BOM_QUICK_QUOTATION_FEATURE
} from '../constants'
import { createAutonomousQuickQuotationAgentTools } from './autonomous-quick-quotation-agent-tools'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationExcelService } from './quick-quotation-excel.service'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import type { QuickQuotationScope } from './quick-quotation.types'
import { SuperBomService } from './super-bom.service'
import { OntologyQueryService } from '../ontology-query.service'
import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'

const AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES = new Set<string>(BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES)

/**
 * Activates the Quick Quotation Workbench and exposes the complete backend
 * quotation workflow as narrow, ordered Agent tools.
 */
@Injectable()
@AgentMiddlewareStrategy(BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME)
export class BomAutonomousQuickQuotationMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly superBomService: SuperBomService,
    private readonly projectService: QuickQuotationProjectService,
    private readonly costingService: QuickQuotationCostingService,
    private readonly excelService: QuickQuotationExcelService,
    private readonly sourceUploadService: QuickQuotationSourceUploadService,
    private readonly ontologyQueryService: OntologyQueryService,
    private readonly ontologyService: QuickQuotationOntologyService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
    label: {
      en_US: 'Quick Quotation Agent',
      zh_Hans: '快速报价 Agent'
    },
    description: {
      en_US: 'Runs the complete backend Quick Quotation workflow from an attached source file to a locked Excel quotation.',
      zh_Hans: '通过后端 Agent 工具完成从附件建项、配置与 PBOM 匹配，到锁定并导出 Excel 报价单的全流程。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [
      BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
      BOM_QUICK_QUOTATION_FEATURE
    ],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(
    _options: Record<string, never>,
    context: IAgentMiddlewareContext
  ): PromiseOrValue<AgentMiddleware> {
    const tools = createAutonomousQuickQuotationAgentTools({
      superBomService: this.superBomService,
      projectService: this.projectService,
      costingService: this.costingService,
      excelService: this.excelService,
      sourceUploadService: this.sourceUploadService,
      ontologyQueryService: this.ontologyQueryService,
      ontologyService: this.ontologyService
    }, scopeFromContext(context), context)

    return {
      name: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
      tools,
      wrapToolCall: async (request, handler) => {
        if (!AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES.has(request.toolCall.name)) {
          return handler(request)
        }

        const stepTitle = toolStepTitle(request.toolCall.name)
        const createdAt = new Date()
        await dispatchQuickQuotationStepEvent(request, stepTitle, 'running', createdAt)
        try {
          const result = await handler(request)
          await dispatchQuickQuotationStepEvent(request, stepTitle, 'success', createdAt)
          return result
        } catch (error) {
          await dispatchQuickQuotationStepEvent(
            request,
            stepTitle,
            'fail',
            createdAt,
            error instanceof Error ? error.message : String(error)
          )
          throw error
        }
      }
    }
  }
}

type QuickQuotationToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type QuickQuotationStepStatus = 'running' | 'success' | 'fail'
type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
type JsonObject = { [key: string]: JsonValue }

function scopeFromContext(context: IAgentMiddlewareContext): QuickQuotationScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId: context.organizationId ?? RequestContext.getOrganizationId() ?? undefined
  }
}

function toolStepTitle(toolName: string) {
  const action = toolName.replace(/^bom_auto_quick_quotation_/, '').replace(/_/g, ' ')
  return `Quick Quotation: ${action}`
}

async function dispatchQuickQuotationStepEvent(
  request: QuickQuotationToolCallRequest,
  stepTitle: string,
  status: QuickQuotationStepStatus,
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  const payload = {
    id: typeof toolCall.id === 'string' && toolCall.id.trim()
      ? toolCall.id.trim()
      : `${toolCall.name}:${createdAt.getTime()}`,
    tool_call_id: toolCall.id,
    category: 'Tool',
    type: ChatMessageStepCategory.Program,
    toolset: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
    tool: toolCall.name,
    title: stepTitle,
    message: stepTitle,
    status,
    created_date: createdAt,
    input: summarizeToolInput(toolCall.args),
    ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
    ...(error ? { error } : {})
  }

  try {
    await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, payload)
  } catch {
    // Step reporting is observational and must not fail a quotation mutation.
  }
}

function summarizeToolInput(args: QuickQuotationToolCallRequest['toolCall']['args']) {
  const object = readJsonObject(args)
  if (!object) {
    return undefined
  }
  return compactObject({
    projectId: readString(object['projectId']),
    sourceDocumentType: readString(object['sourceDocumentType']),
    factId: readString(object['factId']),
    candidateKey: readString(object['candidateKey']),
    technicalRevisionId: readString(object['technicalRevisionId']),
    costingRevisionId: readString(object['costingRevisionId']),
    quotationId: readString(object['quotationId'])
  })
}

function compactObject(object: { [key: string]: string | undefined }) {
  return Object.fromEntries(Object.entries(object).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

function readJsonObject(
  value: QuickQuotationToolCallRequest['toolCall']['args'] | JsonValue | undefined
): JsonObject | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  return value as JsonObject
}

function readString(value: JsonValue | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
