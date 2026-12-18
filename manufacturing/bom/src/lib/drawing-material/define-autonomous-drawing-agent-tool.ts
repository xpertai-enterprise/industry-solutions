import type { RunnableConfig } from '@langchain/core/runnables'
import { tool, type ResponseFormat } from '@langchain/core/tools'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'

type AutonomousDrawingAgentTool = NonNullable<AgentMiddleware['tools']>[number]

type AutonomousDrawingAgentToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors?: boolean
  responseFormat?: ResponseFormat
}

type AutonomousDrawingAgentToolFactory = {
  <TInput>(handler: (input: TInput) => Promise<unknown>, fields: AutonomousDrawingAgentToolFields): AutonomousDrawingAgentTool
  <TInput>(handler: (input: TInput, config: RunnableConfig) => Promise<unknown>, fields: AutonomousDrawingAgentToolFields): AutonomousDrawingAgentTool
}

/** Isolated LangChain tool boundary for the autonomous drawing workflow. */
export const defineAutonomousDrawingAgentTool = tool as unknown as AutonomousDrawingAgentToolFactory
