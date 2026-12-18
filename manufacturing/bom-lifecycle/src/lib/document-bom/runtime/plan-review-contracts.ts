import { z } from 'zod/v3'
import { documentJsonSchema, documentMutationSchema } from './contracts'

export const planReferenceDecisionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('original') }).strict(),
  z.object({ mode: z.literal('known'), value: documentJsonSchema, unit: z.string().max(40).optional() }).strict(),
  z.object({ mode: z.literal('unknown') }).strict()
])
export const planChangeDecisionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('automatic') }).strict(),
  z.object({ mode: z.literal('root_attribute') }).strict(),
  z.object({ mode: z.literal('add_component'), parentNodeKey: z.string().min(1), materialName: z.string().trim().min(1).max(300), materialNo: z.string().trim().min(1).optional(), quantity: z.number().positive(), unit: z.string().trim().min(1).max(40) }).strict(),
  z.object({ mode: z.literal('replace_component'), targetNodeKey: z.string().min(1), materialName: z.string().trim().min(1).max(300), materialNo: z.string().trim().min(1).optional() }).strict(),
  z.object({ mode: z.literal('remove_component'), targetNodeKey: z.string().min(1) }).strict(),
  z.object({ mode: z.literal('update_component_attribute'), targetNodeKey: z.string().min(1) }).strict()
])
export const planReviewDecisionSchema = z.object({
  featureKey: z.string().min(1).max(160), matchId: z.string().uuid(), featuresId: z.string().uuid(),
  reference: planReferenceDecisionSchema, change: planChangeDecisionSchema,
  reason: z.string().trim().min(1).max(2000)
}).strict()
export const reviewPlanDifferenceSchema = documentMutationSchema.extend({ review: planReviewDecisionSchema }).strict()
export const acceptUnknownReferencesSchema = documentMutationSchema.extend({ reason: z.string().trim().min(1).max(2000) }).strict()
export const planReviewRecordSchema = planReviewDecisionSchema.extend({
  contextId: z.string().uuid(), reviewedById: z.string().uuid(), reviewedAt: z.string(), id: z.string().uuid()
}).strict()
export type PlanReviewDecision = z.infer<typeof planReviewDecisionSchema>
export type PlanReviewRecord = z.infer<typeof planReviewRecordSchema>
export type ReviewPlanDifferenceInput = z.infer<typeof reviewPlanDifferenceSchema>

export function currentPlanReviews(records: PlanReviewRecord[], artifacts: { context?: string; match?: string; features?: string }): PlanReviewRecord[] {
  const current = new Map<string, PlanReviewRecord>()
  for (const record of records) if (record.contextId === artifacts.context && record.matchId === artifacts.match && record.featuresId === artifacts.features) current.set(record.featureKey, record)
  return [...current.values()]
}
