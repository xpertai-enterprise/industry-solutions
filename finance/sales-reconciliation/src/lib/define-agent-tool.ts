import { tool } from '@langchain/core/tools'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'

export type PluginAgentTool = NonNullable<AgentMiddleware['tools']>[number]

type ToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors?: boolean
}

type ToolFactory = {
  <TInput>(handler: (input: TInput) => Promise<unknown>, fields: ToolFields): PluginAgentTool
  <TInput>(handler: (input: TInput, config: unknown) => Promise<unknown>, fields: ToolFields): PluginAgentTool
}

export const defineAgentTool = tool as unknown as ToolFactory
