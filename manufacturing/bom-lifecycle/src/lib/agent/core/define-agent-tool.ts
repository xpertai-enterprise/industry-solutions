import { tool } from '@langchain/core/tools'
import type { RunnableConfig } from '@langchain/core/runnables'
import type { PublicToolPresentation, ToolDisplayDeclaration } from '@xpert-ai/contracts'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'
import { readBomLifecycleRuntimeContext, resolveBomLifecycleCaseId } from './bom-lifecycle-runtime-context'
import type { LocalizedToolName } from './tool-display-metadata'
import { assertMasterDataManage } from '../../application/core/master-data-access'

export const AGENT_TOOL_DISPLAY_FIELD_SYMBOL = Symbol.for('@xpert-ai/plugin-sdk/agent-tool-display-field')

export type LifecycleAgentTool = NonNullable<AgentMiddleware['tools']>[number]

export type LifecycleToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors: true
  metadata?: {
    toolName: LocalizedToolName
    toolDisplay?: ToolDisplayDeclaration
    publicToolPresentation?: PublicToolPresentation
    requiresMasterDataManage?: boolean
  }
}

/**
 * Marks a schema's `changeSummary` property with the SDK display-field symbol
 * so host UI and tool validators treat it as display text rather than business input.
 */
export function markDisplayFields(schema: z.ZodTypeAny): z.ZodTypeAny {
  let inner: z.ZodTypeAny = schema
  while ((inner as { _def?: { typeName?: string; schema?: z.ZodTypeAny } })._def?.typeName === 'ZodEffects') {
    const next = (inner as { _def: { schema?: z.ZodTypeAny } })._def.schema
    if (!next) break
    inner = next
  }
  const def = (inner as { _def?: { typeName?: string; shape?: () => Record<string, unknown> } })._def
  if (def?.typeName === 'ZodObject' && typeof def.shape === 'function') {
    const field = def.shape()['changeSummary']
    if (field && typeof field === 'object' && !(AGENT_TOOL_DISPLAY_FIELD_SYMBOL in field)) {
      Object.defineProperty(field, AGENT_TOOL_DISPLAY_FIELD_SYMBOL, { value: true, configurable: true })
    }
  }
  return schema
}

type LifecycleToolFactory = {
  <TInput>(handler: (input: TInput, config: RunnableConfig) => Promise<unknown>, fields: LifecycleToolFields): LifecycleAgentTool
}

/** Isolates the LangChain Zod overload compatibility assertion at one boundary. */
const createTool = tool as unknown as LifecycleToolFactory
export function defineAgentTool<TInput>(handler: (input: TInput, config: RunnableConfig) => Promise<unknown>, fields: LifecycleToolFields): LifecycleAgentTool {
  const normalizedFields: LifecycleToolFields = {
    ...fields,
    schema: markDisplayFields(fields.schema),
  }
  return createTool(async (input: TInput, config) => {
    if (normalizedFields.metadata?.requiresMasterDataManage) assertMasterDataManage()
    return handler(input, config)
  }, normalizedFields)
}

type ContextualCaseInput = { caseId?: string }
type ContextualCaseToolArgs = ContextualCaseInput & Record<string, unknown>
const contextualCaseToolNames = new Set<string>()

/** Resolves the selected Extension View Case at the tool boundary while preserving explicit overrides. */
export function defineContextualCaseAgentTool<TInput extends ContextualCaseInput>(
  handler: (input: TInput & { caseId: string }, config: RunnableConfig) => Promise<unknown>,
  fields: LifecycleToolFields
): LifecycleAgentTool {
  contextualCaseToolNames.add(fields.name)
  return defineAgentTool(async (input: TInput, config) => {
    const caseId = resolveBomLifecycleCaseId(input.caseId, config)
    return handler(scopeContextualMutation(input, caseId, config), config)
  }, fields)
}

/** Injects the selected Case before LangChain invokes a contextual tool callback. */
export function resolveContextualCaseToolArgs(
  toolName: string,
  args: ContextualCaseToolArgs,
  runtimeContext: unknown
): ContextualCaseToolArgs {
  if (!contextualCaseToolNames.has(toolName) || args.caseId) return args
  return { ...args, caseId: resolveBomLifecycleCaseId(undefined, runtimeContext) }
}

/**
 * Namespaces an Agent-authored idempotency key by the governed Case and, when
 * present, the flow-node operation. Natural-language keys such as
 * `sync-source-status-001` are routinely reused by models; allowing them to be
 * organization-global can replay a receipt from a different Case.
 */
function scopeContextualMutation<TInput extends ContextualCaseInput>(
  input: TInput,
  caseId: string,
  config: RunnableConfig
): TInput & { caseId: string } {
  const mutation = { ...input, caseId } as TInput & { caseId: string; idempotencyKey?: unknown }
  if (typeof mutation.idempotencyKey !== 'string') return mutation

  const operationId = readBomLifecycleRuntimeContext(config).operationId
  mutation.idempotencyKey = [caseId, operationId, mutation.idempotencyKey]
    .filter((value): value is string => Boolean(value))
    .join(':')
  return mutation
}
