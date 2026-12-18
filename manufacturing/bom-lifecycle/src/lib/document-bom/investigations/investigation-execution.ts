import { z } from 'zod/v3'

export function hasInvestigationTarget(execution: { nodeKey?: string; featureKey?: string; gapId?: string } | undefined) {
  if (execution?.nodeKey === 'product-feature-conflict') return Boolean(execution.featureKey) && !execution.gapId
  return execution?.nodeKey === 'product-feature-investigation' && Boolean(execution.featureKey) !== Boolean(execution.gapId)
}

export const investigationExecutionSchema = z.object({
  caseId: z.string().uuid(), productLineId: z.string().uuid(),
  nodeKey: z.enum(['product-feature-conflict', 'product-feature-investigation']),
  featureKey: z.string().min(1).optional(), gapId: z.string().uuid().optional(), operationId: z.string().min(1)
}).passthrough().refine(hasInvestigationTarget, 'Select exactly one investigation target; conflicts require a feature')
