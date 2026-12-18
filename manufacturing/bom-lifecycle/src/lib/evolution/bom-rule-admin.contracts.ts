import { z } from 'zod/v3'

export const bomRuleTargetSchema = z.enum(['bom.feature_binding', 'bom.normalization_policy', 'bom.pbom_matching_policy', 'bom.ocr_routing_policy'])
export const BOM_EVOLUTION_TARGET_IDS = bomRuleTargetSchema.options
export const publishBomRuleSchema = z.object({
  targetId: bomRuleTargetSchema, mode: z.enum(['initialize', 'update']),
  expectedRevision: z.number().int().nonnegative(), expectedHash: z.string().regex(/^[a-f0-9]{64}$/),
  reason: z.string().trim().min(3).max(1000)
}).strict()
export const bomRuleStatusSchema = z.object({
  targetId: bomRuleTargetSchema, canManage: z.boolean(),
  status: z.enum(['missing', 'current', 'update_available', 'blocked', 'managed_release']),
  preview: z.object({ hash: z.string(), contentJson: z.string(), ready: z.boolean(), issues: z.array(z.string()) }),
  initializationError: z.string().optional(),
  current: z.object({ versionId: z.string(), sequence: z.number(), revision: z.number(), hash: z.string(),
    contentJson: z.string().nullable(), updatedAt: z.string() }).nullable()
})
export const bomRuleStatusResultSchema = z.object({ items: z.array(bomRuleStatusSchema) })
export type BomRuleStatus = z.infer<typeof bomRuleStatusSchema>

