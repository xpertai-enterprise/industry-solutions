import { tool } from '@langchain/core/tools'
import type { RunnableConfig } from '@langchain/core/runnables'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'
import { readBomLifecycleRuntimeContext, resolveBomLifecycleCaseId } from './bom-lifecycle-runtime-context'
import type { LocalizedToolName } from './tool-display-metadata'
import { assertMasterDataManage } from '../../application/core/master-data-access'

export type LifecycleAgentTool = NonNullable<AgentMiddleware['tools']>[number]

export type LifecycleToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors: true
  metadata: { toolName: LocalizedToolName; requiresMasterDataManage?: boolean }
}

type LifecycleToolFactory = {
  <TInput>(handler: (input: TInput, config: RunnableConfig) => Promise<unknown>, fields: LifecycleToolFields): LifecycleAgentTool
}

/** Isolates the LangChain Zod overload compatibility assertion at one boundary. */
const createTool = tool as unknown as LifecycleToolFactory
export function defineAgentTool<TInput>(handler: (input: TInput, config: RunnableConfig) => Promise<unknown>, fields: LifecycleToolFields): LifecycleAgentTool {
  return createTool(async (input: TInput, config) => {
    if (fields.metadata?.requiresMasterDataManage) assertMasterDataManage()
    return handler(input, config)
  }, fields)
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
