import { tool } from '@langchain/core/tools'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'

export type PluginAgentTool = NonNullable<AgentMiddleware['tools']>[number]

type PluginAgentToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors?: boolean
}

type PluginAgentToolFactory = {
  <TInput>(
    handler: (input: TInput) => Promise<unknown>,
    fields: PluginAgentToolFields
  ): PluginAgentTool
  <TInput>(
    handler: (input: TInput, config: unknown) => Promise<unknown>,
    fields: PluginAgentToolFields
  ): PluginAgentTool
}

/**
 * Runtime-identical wrapper for LangChain's `tool()` helper.
 *
 * The upstream helper exposes Zod v3, Zod v4 and JSON Schema overloads whose
 * inferred return types retain the complete input schema. A middleware with
 * several heterogeneous tools makes TypeScript recursively compare all of
 * those schemas against the SDK boundary, which can exhaust gigabytes of heap.
 * Plugin tools already declare the callback input and runtime Zod schema, so
 * erase only the redundant generic return type at this boundary.
 */
export const defineAgentTool = tool as unknown as PluginAgentToolFactory
