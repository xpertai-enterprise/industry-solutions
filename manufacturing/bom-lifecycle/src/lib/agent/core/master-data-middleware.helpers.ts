import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { ChatMessageEventTypeEnum, ChatMessageStepCategory } from '@xpert-ai/contracts'
import { RequestContext, type AgentMiddleware, type IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import type { LifecycleScope } from '../../domain/types'
import { toolDisplayMetadata } from './tool-display-metadata'
import { withManagedKnowledgeToolGuard } from './managed-knowledge-tools'
import { withAppRoleGuard } from './app-role-guard'
import { AGENT_TOOL_DISPLAY_FIELD_SYMBOL } from './define-agent-tool'

export const changeSummarySchema = z.string().trim().min(3).max(1_000)
if (!(AGENT_TOOL_DISPLAY_FIELD_SYMBOL in changeSummarySchema)) {
  Object.defineProperty(changeSummarySchema, AGENT_TOOL_DISPLAY_FIELD_SYMBOL, { value: true, configurable: true })
}
export const confirmedSchema = z.literal(true)

export function masterDataToolFields(name: string, description: string, schema: z.ZodTypeAny) {
  return { name, description, schema, verboseParsingErrors: true as const, metadata: { ...toolDisplayMetadata(name), requiresMasterDataManage: true } }
}

export function scopeFromMiddlewareContext(context: IAgentMiddlewareContext): LifecycleScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId() ?? undefined,
    organizationId: context.organizationId === undefined ? RequestContext.getOrganizationId() ?? undefined : context.organizationId ?? undefined,
    userId: context.userId,
    xpertId: context.xpertId,
    conversationId: context.conversationId
  }
}

export function requireWorkspaceId(context: IAgentMiddlewareContext) {
  if (!context.workspaceId) throw new Error('当前 Agent 未关联工作区')
  return context.workspaceId
}

export function requireXpertId(context: IAgentMiddlewareContext) {
  if (!context.xpertId) throw new Error('当前 Agent 未提供 Xpert ID')
  return context.xpertId
}

export function requireAgentKey(context: IAgentMiddlewareContext) {
  if (!context.agentKey) throw new Error('当前 Agent 未提供 Agent Key')
  return context.agentKey
}

export function connectedKnowledgebaseIds(context: IAgentMiddlewareContext) {
  return [...new Set((context.knowledgebaseIds ?? []).map((value) => value.trim()).filter(Boolean))]
}

export function withMasterDataProgress(
  middlewareName: string,
  mutationToolNames: ReadonlySet<string>,
  tools: NonNullable<AgentMiddleware['tools']>,
  context?: IAgentMiddlewareContext,
  allowedRoleKeys?: readonly string[]
): AgentMiddleware {
  const runtime = withManagedKnowledgeToolGuard({
    name: middlewareName,
    tools,
    wrapToolCall: async (request, handler) => {
      if (!mutationToolNames.has(request.toolCall.name)) return handler(request)
      const input = objectInput(request.toolCall.args)
      const summary = stringValue(input?.['changeSummary']) ?? fixedToolTitle(request.toolCall.name)
      const createdAt = new Date()
      await dispatchStep(middlewareName, request, summary, 'running', createdAt)
      try {
        const result = await handler(request)
        await dispatchStep(middlewareName, request, summary, 'success', createdAt)
        return result
      } catch (error) {
        await dispatchStep(middlewareName, request, summary, 'fail', createdAt, error instanceof Error ? error.message : String(error))
        throw error
      }
    }
  }, context)
  return allowedRoleKeys?.length
    ? withAppRoleGuard(runtime, context, allowedRoleKeys, middlewareName)
    : runtime
}

type ToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]

async function dispatchStep(
  middlewareName: string,
  request: ToolCallRequest,
  summary: string,
  status: 'running' | 'success' | 'fail',
  createdAt: Date,
  error?: string
) {
  const input = objectInput(request.toolCall.args)
  const payload = {
    id: request.toolCall.id || `${request.toolCall.name}:${createdAt.getTime()}`,
    tool_call_id: request.toolCall.id,
    category: 'Tool',
    type: ChatMessageStepCategory.Program,
    toolset: middlewareName,
    tool: request.toolCall.name,
    title: summary,
    message: summary,
    status,
    created_date: createdAt,
    input: compactTarget(input),
    ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
    ...(error ? { error } : {})
  }
  try { await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, payload) } catch { /* observational only */ }
}

function compactTarget(input?: Record<string, unknown>) {
  if (!input) return undefined
  const target = Object.fromEntries([
    'caseId', 'familyId', 'versionId', 'targetVersionId', 'rootId', 'priceListId',
    'knowledgebaseId', 'knowledgeDocumentId', 'documentId', 'targetId', 'operationId', 'sourceId'
  ].flatMap((key) => typeof input[key] === 'string' && input[key].trim() ? [[key, input[key]]] : []))
  const expectedRevision = numberValue(input['expectedRevision'])
  const baseRevision = numberValue(input['baseRevision'])
  const items = Array.isArray(input['items']) ? input['items'] : []
  const itemSummaries = items.slice(0, 10).map((candidate) => summarizeNoticeItem(candidate)).filter(Boolean)
  return {
    ...target,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
    ...(baseRevision === undefined ? {} : { baseRevision }),
    ...(items.length ? { itemCount: items.length, items: itemSummaries } : {})
  }
}

/** Produces a bounded, evidence-free mutation summary for ChatKit tool history. */
function summarizeNoticeItem(candidate: unknown) {
  const envelope = objectInput(candidate)
  if (!envelope) return undefined
  const fact = objectInput(envelope['fact'])
  const change = objectInput(envelope['change'])
  const requirement = objectInput(envelope['requirement'])
  const genericItem = objectInput(envelope['item'])
  const genericValue = objectInput(genericItem?.['value'])
  const kind = stringValue(fact?.['kind'])
    ?? (change ? 'clause' : undefined)
    ?? (requirement ? 'non_bom' : undefined)
    ?? stringValue(genericItem?.['kind'])
  const value = objectInput(fact?.['value']) ?? change ?? requirement ?? genericValue
  if (!kind || !value) return undefined
  return Object.fromEntries([
    ['clientItemId', stringValue(envelope['clientItemId'])],
    ['kind', kind],
    ['featureKey', stringValue(value?.['featureKey'])],
    ['identityField', stringValue(value?.['field'])],
    ['operationType', stringValue(value?.['operationType'])],
    ['category', stringValue(value?.['category'])],
    ['evidenceCount', Array.isArray(envelope['evidence']) ? envelope['evidence'].length : 0]
  ].filter((entry): entry is [string, string | number] => entry[1] !== undefined))
}

function objectInput(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch { return undefined }
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function numberValue(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function fixedToolTitle(name: string) {
  const titles = toolDisplayMetadata(name).toolName
  const locale = RequestContext.getLanguageCode?.() ?? 'zh_Hans'
  return locale.toLowerCase().startsWith('zh') ? titles.zh_Hans : titles.en_US
}
