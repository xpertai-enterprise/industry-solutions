import { WorkspaceFilesRuntimeCapability, type IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { lifecycleArtifactName } from '../../constants'
import { defineAgentTool, type LifecycleAgentTool } from './define-agent-tool'
import { masterDataToolFields, scopeFromMiddlewareContext } from './master-data-middleware.helpers'

export const BOM_LIFECYCLE_DRAWING_TRIAL_TOOL_NAME = lifecycleArtifactName('complete_drawing_rule_trial')
export const SUPER_BOM_DRAWING_TRIAL_TOOL_NAME = 'super_bom_complete_drawing_rule_trial'

const drawingTrialEvidenceSchema = z.object({
  page: z.number().int().positive().optional(),
  location: z.string().trim().min(1).max(500),
  observedText: z.string().trim().max(500).optional(),
  rationale: z.string().trim().min(1).max(1_000)
}).strict()

const drawingTrialCandidateSchema = z.object({
  value: z.number().finite(),
  unit: z.string().trim().min(1).max(32),
  sourceMeasurement: z.enum(['radius', 'diameter', 'length', 'angle']),
  derivation: z.string().trim().max(500).optional()
}).strict()

export const completeDrawingTrialSchema = z.object({
  trialId: z.string().uuid(),
  status: z.enum(['matched', 'ambiguous', 'not_found', 'failed']),
  confidence: z.enum(['high', 'medium', 'low']).optional(),
  candidate: drawingTrialCandidateSchema.optional(),
  alternatives: z.array(drawingTrialCandidateSchema).max(8).default([]),
  evidence: z.array(drawingTrialEvidenceSchema).max(8).default([]),
  message: z.string().trim().min(1).max(2_000)
}).strict().superRefine((value, context) => {
  if (value.status === 'matched' && !value.candidate) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['candidate'], message: '唯一候选必须提供 candidate' })
  }
  if (value.status === 'matched' && !value.evidence.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['evidence'], message: '唯一候选必须提供图纸证据' })
  }
  if (value.status === 'ambiguous' && value.alternatives.length < 2) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['alternatives'], message: '多个候选至少提供两项' })
  }
})

export function createDrawingRuleTrialCompletionTool(context: IAgentMiddlewareContext, name: string): LifecycleAgentTool {
  const scope = scopeFromMiddlewareContext(context)
  return defineAgentTool(async (input: z.infer<typeof completeDrawingTrialSchema>) => {
    const workspaceFiles = context.runtime?.capabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace Files 运行时能力不可用')
    const payload = Buffer.from(JSON.stringify({
      schemaVersion: 1,
      ...input,
      completedAt: new Date().toISOString()
    }), 'utf8')
    const fileName = `${input.trialId}.json`
    await workspaceFiles.uploadBuffer({
      tenantId: scope.tenantId,
      userId: scope.userId,
      catalog: 'xperts',
      xpertId: scope.xpertId,
      isolateByUser: false,
      buffer: payload,
      originalName: fileName,
      fileName,
      mimeType: 'application/json',
      size: payload.length,
      folder: 'runtime/super-bom/drawing-rule-trials',
      metadata: { workflow: 'super-bom-drawing-rule-trial', trialId: input.trialId }
    })
    return JSON.stringify({ trialId: input.trialId, status: input.status, recorded: true })
  }, masterDataToolFields(
    name,
    'Complete one read-only Super BOM drawing-rule trial. Report only evidence-backed candidates from the attached drawing; never save the rule or mutate product features.',
    completeDrawingTrialSchema
  ))
}
