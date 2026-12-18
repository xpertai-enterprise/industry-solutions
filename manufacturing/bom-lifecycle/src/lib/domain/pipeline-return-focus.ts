import { z } from 'zod/v3'

export const pipelineReturnFocusSchema = z.object({
  pipelineProjectId: z.string().uuid(),
  pipelineCaseId: z.string().uuid(),
  pipelineInstanceId: z.string().uuid().optional(),
  pipelineRoundId: z.string().uuid().optional(),
  pipelineNodeId: z.string().uuid().optional()
})
