import { tool, type ResponseFormat } from '@langchain/core/tools'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'

type AutonomousAgentTool = NonNullable<AgentMiddleware['tools']>[number]

type AutonomousAgentToolFields = {
  name: string
  description: string
  schema: z.ZodTypeAny
  verboseParsingErrors?: boolean
  responseFormat?: ResponseFormat
}

type AutonomousAgentToolFactory = {
  <TInput>(
    handler: (input: TInput) => Promise<unknown>,
    fields: AutonomousAgentToolFields
  ): AutonomousAgentTool
  <TInput>(
    handler: (input: TInput, config: unknown) => Promise<unknown>,
    fields: AutonomousAgentToolFields
  ): AutonomousAgentTool
}

/** Autonomous Quick Quotation-specific LangChain tool boundary. */
export const defineAutonomousAgentTool = tool as unknown as AutonomousAgentToolFactory
