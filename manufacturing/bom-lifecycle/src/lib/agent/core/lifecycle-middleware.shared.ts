import { documentToolFailureGuard, type DocumentToolFailure } from '../../document-bom/runtime/document-tool-failures'
import { investigationExecutionSchema } from '../../document-bom/investigations/investigation-execution'
import { DOCUMENT_CONFLICT_RESEARCH_TOOLS, DOCUMENT_READ_TOOLS, documentStageToolNames } from '../../document-bom/runtime/capability-contracts'
import type { documentMiddlewarePolicy } from '../../document-bom/runtime/middleware-policy'
import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { SystemMessage } from '@langchain/core/messages'
import { ToolMessage } from '@langchain/core/messages'
import {
  ChatMessageEventTypeEnum,
  ChatMessageStepCategory
} from '@xpert-ai/contracts'
import {
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_AGENT_TOOL_NAMES, BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES, lifecycleArtifactName } from '../../constants'
import type { JsonObject, JsonValue, LifecycleScope } from '../../domain/types'
import { resolveContextualCaseToolArgs, type LifecycleAgentTool } from './define-agent-tool'
import {
  bomLifecycleRequestContextSchema,
  buildBomLifecycleViewContextPrompt,
  readBomLifecycleRuntimeContext
} from './bom-lifecycle-runtime-context'
import { toolDisplayMetadata } from './tool-display-metadata'
import { withManagedKnowledgeToolGuard } from './managed-knowledge-tools'
import { withAppRoleGuard } from './app-role-guard'

export const idempotencyKeySchema = z.string().trim().min(8).max(128)
export const caseIdSchema = z.string().uuid().describe(
  'Case UUID. When the BOM Lifecycle extension view provides a current Case, copy its exact caseId into every Case-scoped tool call.'
)
export const changeSummarySchema = z.string().trim().min(3).max(1000)
export const expectedRevisionSchema = z.number().int().positive()
export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string().max(20_000), z.number().finite(), z.boolean(), z.null(),
  z.array(jsonValueSchema).max(200), z.record(z.string().max(80), jsonValueSchema)
]))
export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string().max(80), jsonValueSchema)
export const mutationShape = {
  caseId: caseIdSchema,
  expectedRevision: expectedRevisionSchema,
  changeSummary: changeSummarySchema,
  idempotencyKey: idempotencyKeySchema
}
export const getCaseSchema = z.object({ caseId: caseIdSchema }).strict()
export const pageSchema = {
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(50).default(20)
}
export const listCaseDataSchema = z.object({ caseId: caseIdSchema, ...pageSchema }).strict()

/** Builds the shared strict LangChain tool metadata without changing the stable tool name. */
export function lifecycleToolFields(key: string, description: string, schema: z.ZodTypeAny) {
  const name = lifecycleArtifactName(key)
  return { name, description, schema, verboseParsingErrors: true as const, metadata: toolDisplayMetadata(name) }
}

/** Reconstructs domain scope exclusively from the authenticated Agent runtime. */
export function scopeFromContext(context: IAgentMiddlewareContext): LifecycleScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId() ?? undefined,
    organizationId: context.organizationId === undefined
      ? RequestContext.getOrganizationId() ?? undefined
      : context.organizationId ?? undefined,
    userId: context.userId,
    xpertId: context.xpertId,
    agentKey: context.agentKey,
    conversationId: context.conversationId
  }
}

export function uniqueStrings(values: string[] | undefined) {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))]
}

export function requireWorkspaceId(context: IAgentMiddlewareContext) {
  if (!context.workspaceId) throw new Error('The current Agent is not associated with a workspace')
  return context.workspaceId
}

export function requireXpertId(context: IAgentMiddlewareContext) {
  if (!context.xpertId) throw new Error('The current Agent does not expose an Xpert id')
  return context.xpertId
}

export function requireAgentKey(context: IAgentMiddlewareContext) {
  if (!context.agentKey) throw new Error('The current Agent does not expose an Agent key')
  return context.agentKey
}

interface LifecycleMiddlewareRuntimeOptions {
  providerName: string
  tools: LifecycleAgentTool[]
  progressToolNames?: ReadonlySet<string>
  singleAttemptToolNames?: ReadonlySet<string>
  includeModelContext?: boolean
  documentToolErrors?: boolean
  onDocumentExecutionEnd?: (failure?: DocumentToolFailure) => Promise<void>
  authoritativeDocumentExecution?: NonNullable<Awaited<ReturnType<typeof documentMiddlewarePolicy>>>
  documentTaskGuidance?: string
  fallbackAgentToolNames?: readonly string[] | null
  requireNodeForWrites?: boolean
  allowedRoleKeys?: readonly string[]
}

const directChatReadTools = new Set<string>([
  ...DOCUMENT_READ_TOOLS,
  ...['get_case_summary', 'get_case_master_data_context', 'get_case_feature_snapshot',
    'get_knowledge_setup', 'get_case_knowledge_scope', 'search_case_knowledge', 'list_sources',
    'list_requirements', 'get_requirement', 'get_requirement_extraction_contract',
    'get_requirement_extraction_diagnostics', 'get_requirement_supplement_diff',
    'list_pbom_library', 'get_pbom_match', 'get_pbom_facets', 'get_configuration_projection',
    'get_material_requests', 'search_formal_materials', 'get_sales_inquiry'].map(lifecycleArtifactName)
])
const sopReceiptSubmissionTools = new Set<string>([lifecycleArtifactName('submit_sop_work')])
const governedCaseTools = new Set<string>([...BOM_AGENT_TOOL_NAMES, 'document-evidence-specialist', 'requirement-evidence-specialist'])

function runtimeToolPolicy(options: LifecycleMiddlewareRuntimeOptions, runtime: unknown) {
  const context = readBomLifecycleRuntimeContext(runtime)
  const bound = options.authoritativeDocumentExecution
  const documentContext = z.record(z.unknown()).safeParse(context['documentBomExecution'])
  const resolved = bound ? { ...context, caseId: bound.caseId, nodeKey: bound.nodeKey, operationId: bound.operationId,
    documentBomExecution: { ...(documentContext.success ? documentContext.data : {}), ...bound },
    allowedAgentToolNames: bound.allowedAgentToolNames } : context
  const investigation = z.object({ nodeKey: z.literal('product-feature-investigation') }).passthrough().safeParse(resolved['documentBomExecution'])
  const investigationTools = investigation.success ? documentStageToolNames('product-feature-investigation') : undefined
  const names = bound ? bound.allowedAgentToolNames : options.fallbackAgentToolNames !== undefined
    ? options.fallbackAgentToolNames ?? [...directChatReadTools, ...sopReceiptSubmissionTools]
    : resolved.allowedAgentToolNames ?? investigationTools
  const allowed = names ? new Set(names.filter(name => !investigationTools || investigationTools.includes(name))) : undefined
  return { context: resolved, allows: (name: string) => {
    if (name.startsWith('bom_lifecycle_notice_') || name.startsWith('bom_lifecycle_technical_notice_')) return false
    if (allowed) return allowed.has(name)
    return !options.requireNodeForWrites || !governedCaseTools.has(name) || directChatReadTools.has(name) || sopReceiptSubmissionTools.has(name)
  } }
}

/**
 * Applies the shared Case-context and progress-event protocol to one capability
 * provider. Only the Case coordination provider should inject model context;
 * all providers still resolve contextual Case ids at the tool boundary.
 */
export function createLifecycleMiddlewareRuntime(
  options: LifecycleMiddlewareRuntimeOptions,
  context?: IAgentMiddlewareContext
): AgentMiddleware {
  const progressToolNames = options.progressToolNames ?? new Set<string>()
  const singleAttemptToolNames = options.singleAttemptToolNames ?? new Set<string>()
  const attemptedTools = new Set<string>()
  const documentGuard = options.documentToolErrors ? documentToolFailureGuard(options.tools, progressToolNames) : undefined
  const runtime: AgentMiddleware = withManagedKnowledgeToolGuard({
    name: options.providerName,
    contextSchema: bomLifecycleRequestContextSchema,
    stateSchema: bomLifecycleRequestContextSchema,
    tools: options.tools,
    wrapModelCall: async (request, handler) => {
      const terminalMessage = documentGuard?.terminalMessage()
      if (terminalMessage) {
        await options.onDocumentExecutionEnd?.(documentGuard?.lastFailure())
        return terminalMessage
      }
      const policy = runtimeToolPolicy(options, request.runtime)
      const runtimeContext = policy.context
      const executionKey = singleAttemptExecutionKey(runtimeContext)
      const visibleTools = request.tools.filter((candidate) => {
        const toolName = typeof candidate.name === 'string' ? candidate.name : ''
        return Boolean(toolName)
          && policy.allows(toolName)
          && (!executionKey || !attemptedTools.has(`${executionKey}:${toolName}`))
      })
      const viewContextPrompt = options.authoritativeDocumentExecution
        ? ['<bom_document_task_scope>', JSON.stringify(options.authoritativeDocumentExecution),
          'This persisted task scope is authoritative. Navigation does not retarget this task. Follow only this node workflow. Human confirmations remain human.',
          '</bom_document_task_scope>', options.documentTaskGuidance].filter(Boolean).join('\n')
        : options.includeModelContext
        ? buildBomLifecycleViewContextPrompt(request.runtime)
        : undefined
      const preparedRequest = viewContextPrompt
              ? {
                  ...request,
                  tools: visibleTools,
                  systemMessage: new SystemMessage([
                    typeof request.systemMessage === 'string'
                      ? request.systemMessage
                      : typeof request.systemMessage?.content === 'string'
                        ? request.systemMessage.content
                        : '',
                    viewContextPrompt
                  ].filter(Boolean).join('\n\n'))
                }
        : visibleTools.length === request.tools.length ? request : { ...request, tools: visibleTools }
      const response = await handler(preparedRequest)
      if (!response.tool_calls?.length) await options.onDocumentExecutionEnd?.(documentGuard?.lastFailure())
      return response
    },
    wrapToolCall: async (request, handler) => {
      const policy = runtimeToolPolicy(options, request.runtime)
      const runtimeContext = policy.context
      if (!policy.allows(request.toolCall.name)) {
        return blockedToolMessage(
          request,
          'flow_action_not_available',
          `${request.toolCall.name} is not available for flow node '${runtimeContext.nodeKey ?? 'unknown'}'.`
        )
      }
      const baselineExecution = z.object({ nodeKey: z.literal('requirement-baseline'),
        caseId: z.string().uuid(), baselineId: z.string().uuid(), extractionRunId: z.string().uuid() }).safeParse(runtimeContext)
      if (baselineExecution.success) {
        const bound = baselineExecution.data
        const requested = request.toolCall.args
        const delegate = request.toolCall.name === 'requirement-evidence-specialist'
        if ((delegate || requested['caseId'] !== undefined) && requested['caseId'] !== bound.caseId ||
          (delegate || requested['baselineId'] !== undefined) && requested['baselineId'] !== bound.baselineId ||
          (delegate || requested['runId'] !== undefined) && requested['runId'] !== bound.extractionRunId ||
          delegate && Boolean(requested['targetId'])) {
          return blockedToolMessage(request, 'requirement_execution_scope_mismatch', 'Use the Case, baseline and extraction Run bound to this execution.')
        }
      }
      const documentTask = z.object({ caseId: z.string().uuid(), productLineId: z.string().uuid().optional() }).passthrough().safeParse(runtimeContext['documentBomExecution'])
      if (BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES.some((name) => name === request.toolCall.name)) {
        // Draft tools identify their subject by gapId, not model-supplied Case ids.
        // Every middleware in the chain must honor that same strict contract;
        // FeatureGapService also verifies the persisted gap's product and tenant.
        const draftTask = z.object({ caseId: z.string().uuid(), productLineId: z.string().uuid(), nodeKey: z.literal('feature-model-draft'), operationId: z.string().uuid() }).safeParse(runtimeContext['documentBomExecution'])
        const requested = request.toolCall.args
        if (!draftTask.success || requested['gapId'] !== draftTask.data.operationId ||
          (requested['caseId'] !== undefined && requested['caseId'] !== draftTask.data.caseId) ||
          (requested['productLineId'] !== undefined && requested['productLineId'] !== draftTask.data.productLineId)) {
          return blockedToolMessage(request, 'document_execution_scope_mismatch', 'The feature draft tool must use the gap bound to the current Case and product task.')
        }
      } else if (DOCUMENT_CONFLICT_RESEARCH_TOOLS.some(name => name === request.toolCall.name) || request.toolCall.name === 'bom_lifecycle_document_submit_feature_investigation' || request.toolCall.name === 'knowledge_document_view_images' && documentTask.success) {
        // These tools carry a server-bound groupId or governed image paths, never
        // model-supplied Case ids. Their owning provider validates the frozen group.
        const investigation = investigationExecutionSchema.refine(execution =>
          request.toolCall.name === 'bom_lifecycle_document_submit_feature_investigation' ? execution.nodeKey === 'product-feature-investigation'
            : request.toolCall.name !== 'bom_lifecycle_document_save_conflict_research' || execution.nodeKey === 'product-feature-conflict'
        ).safeParse(runtimeContext['documentBomExecution'])
        if (!investigation.success || (request.toolCall.args['caseId'] !== undefined && request.toolCall.args['caseId'] !== investigation.data.caseId) || (request.toolCall.args['productLineId'] !== undefined && request.toolCall.args['productLineId'] !== investigation.data.productLineId)) {
          return blockedToolMessage(request, 'document_execution_scope_mismatch', 'Research requires the selected product investigation; use only its frozen group and governed images.')
        }
      } else if (documentTask.success) {
        const requested = request.toolCall.args
        const mutation = request.toolCall.name === 'document-evidence-specialist' || progressToolNames.has(request.toolCall.name) || typeof requested['expectedRevision'] === 'number'
        // Server-managed schemas (e.g. row intake) forbid model-supplied Case ids; the tool body
        // resolves them from this trusted execution. Only explicit values must match.
        if ((requested['caseId'] !== undefined && requested['caseId'] !== documentTask.data.caseId) || (mutation && documentTask.data.productLineId && requested['productLineId'] !== undefined && requested['productLineId'] !== documentTask.data.productLineId)) return blockedToolMessage(request, 'document_execution_scope_mismatch', 'The tool request must remain inside the current Case and product execution scope.')
      }
      const args = resolveContextualCaseToolArgs(
        request.toolCall.name,
        request.toolCall.args,
        options.authoritativeDocumentExecution ? { caseId: options.authoritativeDocumentExecution.caseId }
        : runtimeContext.bomLifecycleFlow?.currentCase?.caseId
          ?? runtimeContext.env?.bomLifecycleCaseId
          ?? runtimeContext.bomLifecycle?.caseId
          ?? runtimeContext.caseId
          ? runtimeContext
          : request.state
      )
      const resolvedRequest = args === request.toolCall.args
        ? request
        : { ...request, toolCall: { ...request.toolCall, args } }
      const executionKey = singleAttemptExecutionKey(runtimeContext)
      const attemptKey = executionKey && singleAttemptToolNames.has(request.toolCall.name)
        ? `${executionKey}:${request.toolCall.name}`
        : undefined
      if (attemptKey && attemptedTools.has(attemptKey)) {
        return blockedToolMessage(
          request,
          'flow_tool_attempt_limit_reached',
          `${request.toolCall.name} is limited to one attempt in this flow-node execution. Stop and return the first result or blocker.`
        )
      }
      if (attemptKey) attemptedTools.add(attemptKey)
      const invoke = () => documentGuard ? documentGuard(resolvedRequest, handler) : handler(resolvedRequest)
      // Reads keep their localized metadata title. Only the owning mutation
      // middleware publishes progress, even when several providers wrap a call.
      if (!progressToolNames.has(request.toolCall.name)) {
        const createdAt = new Date()
        const result = await invoke()
        if (documentGuard && options.tools.some(t => t.name === request.toolCall.name) && result instanceof ToolMessage && result.status === 'error') {
          await dispatchLifecycleToolStepEvent(options.providerName, resolvedRequest, toolDisplayMetadata(request.toolCall.name).toolName.en_US, 'fail', createdAt, String(result.content))
        }
        return result
      }
      const summary = readChangeSummary(args) ?? (documentGuard ? toolDisplayMetadata(request.toolCall.name).toolName.en_US : undefined)
      if (!summary) return invoke()

      const createdAt = new Date()
      await dispatchLifecycleToolStepEvent(options.providerName, resolvedRequest, summary, 'running', createdAt)
      try {
        const result = await invoke()
        const failed = result instanceof ToolMessage && result.status === 'error'
        await dispatchLifecycleToolStepEvent(options.providerName, resolvedRequest, summary, failed ? 'fail' : 'success', createdAt, failed ? String(result.content) : undefined)
        return result
      } catch (error) {
        await dispatchLifecycleToolStepEvent(
          options.providerName,
          resolvedRequest,
          summary,
          'fail',
          createdAt,
          error instanceof Error ? error.message : String(error)
        )
        throw error
      }
    }
  }, context)
  return options.allowedRoleKeys?.length
    ? withAppRoleGuard(runtime, context, options.allowedRoleKeys, options.providerName)
    : runtime
}

function blockedToolMessage(
  request: LifecycleToolCallRequest,
  code: string,
  message: string
) {
  return new ToolMessage({
    tool_call_id: request.toolCall.id ?? request.toolCall.name,
    status: 'error',
    name: request.toolCall.name,
    content: JSON.stringify({ status: 'blocked', code, message })
  })
}

/** Builds an execution-local key used to enforce finite Agent tool protocols. */
function singleAttemptExecutionKey(context: ReturnType<typeof readBomLifecycleRuntimeContext>) {
  if (context.operationId) return context.operationId
  const caseId = context.bomLifecycleFlow?.currentCase?.caseId
    ?? context.env?.bomLifecycleCaseId
    ?? context.bomLifecycle?.caseId
    ?? context.caseId
  return context.nodeKey && caseId ? `${caseId}:${context.nodeKey}` : undefined
}

type LifecycleToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type LifecycleToolStepStatus = 'running' | 'success' | 'fail'

function readChangeSummary(args: LifecycleToolCallRequest['toolCall']['args']) {
  const input = readJsonObject(args)
  const summary = changeSummarySchema.safeParse(input?.['changeSummary'])
  return summary.success ? summary.data : undefined
}

async function dispatchLifecycleToolStepEvent(
  providerName: string,
  request: LifecycleToolCallRequest,
  summary: string,
  status: LifecycleToolStepStatus,
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  const payload = {
    id: typeof toolCall.id === 'string' && toolCall.id.trim() ? toolCall.id.trim() : `${toolCall.name}:${createdAt.getTime()}`,
    tool_call_id: toolCall.id,
    category: 'Tool',
    type: ChatMessageStepCategory.Program,
    toolset: providerName,
    tool: toolCall.name,
    title: summary,
    message: summary,
    status,
    created_date: createdAt,
    input: summarizeMutationInput(toolCall.args),
    ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
    ...(error ? { error } : {})
  }
  try {
    await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, payload)
  } catch {
    // Tool-step publication is observational and must never fail a domain mutation.
  }
}

function summarizeMutationInput(args: LifecycleToolCallRequest['toolCall']['args']) {
  const input = readJsonObject(args)
  if (!input) return undefined
  return compactObject({
    caseId: readString(input['caseId']),
    productLineId: readString(input['productLineId']),
    baselineId: readString(input['baselineId']),
    runId: readString(input['runId']),
    requirementId: readString(input['requirementId']),
    requirementKey: readString(input['requirementKey']),
    sourceDocumentId: readString(input['sourceDocumentId']),
    technicalBomId: readString(input['technicalBomId']),
    lineKey: readString(input['lineKey']),
    materialRequestId: readString(input['materialRequestId']),
    quotationId: readString(input['quotationId']),
    contractId: readString(input['contractId'])
  })
}

function compactObject(object: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(object).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

function readJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}

function readString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
