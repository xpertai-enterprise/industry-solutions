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
  BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_ICON
} from '../constants'
import { createAutonomousDrawingMaterialAgentTools } from './autonomous-drawing-material-agent-tools'
import { AutonomousDrawingMaterialService } from './autonomous-drawing-material.service'
import type { DrawingScope } from './drawing-material.types'
import { DrawingRegistryExcelImportService } from './drawing-registry-excel-import.service'

const TOOL_NAMES = new Set<string>(BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES)

@Injectable()
@AgentMiddlewareStrategy(BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME)
export class BomAutonomousDrawingMaterialMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly service: AutonomousDrawingMaterialService,
    private readonly registryExcelImportService: DrawingRegistryExcelImportService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
    label: { en_US: 'Autonomous Drawing Material', zh_Hans: '全自动图纸物料标准化' },
    description: {
      en_US: 'Runs evidence-backed drawing material standardization in independent backend tasks.',
      zh_Hans: '通过独立后台任务完成图纸持久化、分类、证据提取、归一化与校验。'
    },
    icon: { type: 'svg', value: BOM_ICON, color: '#0f766e' },
    features: [BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE, BOM_DRAWING_MATERIAL_FEATURE],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  createMiddleware(
    _options: Record<string, never>,
    context: IAgentMiddlewareContext
  ): PromiseOrValue<AgentMiddleware> {
    const tools = createAutonomousDrawingMaterialAgentTools(
      this.service,
      this.registryExcelImportService,
      scopeFromContext(context),
      context
    )
    return {
      name: BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
      tools,
      wrapToolCall: async (request, handler) => {
        if (!TOOL_NAMES.has(request.toolCall.name)) return handler(request)
        const createdAt = new Date()
        const title = toolStepTitle(request.toolCall.name, request.toolCall.args)
        await dispatchStep(request, title, 'running', createdAt)
        try {
          const result = await handler(request)
          await dispatchStep(request, title, 'success', createdAt)
          return result
        } catch (error) {
          await dispatchStep(
            request,
            title,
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

type ToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]

function scopeFromContext(context: IAgentMiddlewareContext): DrawingScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId: context.organizationId ?? RequestContext.getOrganizationId() ?? undefined,
    xpertId: context.xpertId,
    workspaceId: context.workspaceId,
    projectId: context.projectId
  }
}

function toolStepTitle(toolName: string, args: unknown) {
  if (
    toolName.endsWith('_profile_excel_apply')
    && args
    && typeof args === 'object'
    && !Array.isArray(args)
    && typeof (args as { changeSummary?: unknown }).changeSummary === 'string'
  ) {
    return (args as { changeSummary: string }).changeSummary.trim().slice(0, 500)
  }
  return `Drawing Material: ${toolName.replace(/^bom_auto_drawing_material_/, '').replace(/_/g, ' ')}`
}

async function dispatchStep(
  request: ToolCallRequest,
  title: string,
  status: 'running' | 'success' | 'fail',
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  try {
    await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, {
      id: typeof toolCall.id === 'string' && toolCall.id.trim()
        ? toolCall.id.trim()
        : `${toolCall.name}:${createdAt.getTime()}`,
      tool_call_id: toolCall.id,
      category: 'Tool',
      type: ChatMessageStepCategory.Program,
      toolset: BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
      tool: toolCall.name,
      title,
      message: title,
      status,
      created_date: createdAt,
      ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
      ...(error ? { error } : {})
    })
  } catch {
    // Step events are observational and never change extraction behavior.
  }
}
