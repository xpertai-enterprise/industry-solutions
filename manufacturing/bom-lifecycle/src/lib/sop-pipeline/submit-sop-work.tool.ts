import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { defineAgentTool } from '../agent/core/define-agent-tool'
import { lifecycleToolFields, scopeFromContext } from '../agent/core/lifecycle-middleware.shared'
import type { BomSopPipelineService } from './service'

export const submitSopWorkSchema = z.object({
  operationId: z.string().trim().min(1).max(160),
  summary: z.string().trim().min(3).max(1000),
  outcome: z.string().trim().min(1).max(80).optional()
}).strict()

export function createSubmitSopWorkTool(
  sopPipeline: BomSopPipelineService | undefined,
  context: IAgentMiddlewareContext
) {
  return defineAgentTool(
    async (input: z.infer<typeof submitSopWorkSchema>) => {
      if (!sopPipeline) {
        throw new Error('SOP pipeline service is unavailable')
      }
      const result = await sopPipeline.submitAssistantWork({
        scope: scopeFromContext(context),
        operationId: input.operationId,
        summary: input.summary,
        outcome: input.outcome,
        projectId: context.projectId,
        executionId: context.executionId
      })
      return JSON.stringify({
        recorded: true,
        status: 'accepted',
        replayed: result.replayed,
        ...result.output
      })
    },
    lifecycleToolFields(
      'submit_sop_work',
      'Submit the structured execution receipt for the active native Project SOP step using the operationId provided in the step prompt. Provide outcome when the step feeds a routing gate.',
      submitSopWorkSchema
    )
  )
}
