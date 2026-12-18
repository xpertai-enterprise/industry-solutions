import { featureRevisionSchema } from '../evolution/feature-revision-contracts'
import { resolveRequirementSchema } from '../investigations/requirement-resolution'
import { componentEditSchema, componentSearchInputSchema, componentChangeInputSchema } from './component-change-contracts'
import { featureInvestigationInputSchema } from '../investigations/contracts'
import { acceptUnknownReferencesSchema, reviewPlanDifferenceSchema } from './plan-review-contracts'
import { featureBatchSchema } from './feature-batch'
import { sourceCoverageInputSchema } from './source-coverage'
import { reviewFeatureSchema } from './feature-review-contracts'
import { conflictCandidateSchema } from '../conflicts/contracts'
import { discoveredFeatureGapSchema as featureGapSchema } from '../evolution/contracts'
import { z } from 'zod/v3'
import { productScopeReviewSchema } from './product-identification-contracts'
import { documentMutationSchema, createDocumentCaseSchema, documentProductInputSchema, documentFeatureObservationSchema, documentChangeIntentSchema } from './contracts'
import { documentBomSourceTypeSchema } from '../contracts'
const uuid = z.string().uuid()
const sourceMutationSchema = documentMutationSchema.omit({ productLineId: true }).extend({ sourceId: uuid }).strict()
export const DOCUMENT_ACTION_SCHEMAS = {
  create_case: createDocumentCaseSchema,
  retry_source: sourceMutationSchema,
  delete_source: sourceMutationSchema,
  upsert_product: documentMutationSchema.extend({ product: documentProductInputSchema }).strict(),
  correct_product_row: documentMutationSchema.omit({ productLineId: true }).extend({ expectedRowRevision: z.number().int().positive(), rowId: z.string().regex(/^[a-f0-9]{64}$/),
    product: documentProductInputSchema.omit({ lineNo: true, sourceReferences: true, rawExtraction: true, noticeInformation: true }) }).strict(),
  prepare_feature_extraction: documentMutationSchema,
  confirm_products: documentMutationSchema.extend({ productLineIds: z.array(uuid).min(1).max(500).optional() }).strict(),
  review_product_scope: documentMutationSchema.extend({ review: productScopeReviewSchema }).strict(),
  reset_products: documentMutationSchema.extend({ reason: z.string().trim().min(1).max(500).optional(), rowIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(500).optional(), productLineIds: z.array(uuid).min(1).max(500).optional() }).strict(),
  bind_context: documentMutationSchema.extend({ superBomVersionId: uuid }).strict(),
  put_requirement_gap: documentMutationSchema.extend({ gap: featureGapSchema }).strict(),
  request_feature_revision: documentMutationSchema.extend({ gapId: uuid, reason: z.string().trim().min(3).max(2000), change: featureRevisionSchema }).strict(),
  submit_rule_feedback: documentMutationSchema.extend({ gapId: uuid, reason: z.string().trim().min(3).max(2000) }).strict(),
  retry_feature_draft: documentMutationSchema.extend({ gapId: uuid, reason: z.string().trim().min(1).max(2000) }).strict(),
  promote_requirement_gap: documentMutationSchema.extend({ gapId: uuid, reason: z.string().trim().min(1).max(2000) }).strict(),
  resolve_requirement_gap: resolveRequirementSchema,
  dismiss_requirement_gap: documentMutationSchema.extend({ gapId: uuid, reason: z.string().trim().min(1).max(2000) }).strict(),
  publish_feature_change: documentMutationSchema.extend({ requestId: uuid, candidateHash: z.string().min(1), evaluationRunId: z.string().min(1), reason: z.string().trim().min(1).max(2000), adopt: z.boolean().default(false) }).strict(),
  reject_feature_change: documentMutationSchema.extend({ requestId: uuid, candidateHash: z.string().min(1), evaluationRunId: z.string().min(1), reason: z.string().trim().min(1).max(2000) }).strict(),
  adopt_feature_model: documentMutationSchema.extend({ requestId: uuid }).strict(),
  review_source_chunk: documentMutationSchema.extend({ coverage: sourceCoverageInputSchema.optional(), coverages: z.array(sourceCoverageInputSchema).min(1).max(20).optional() }).strict(),
  submit_feature_investigation: documentMutationSchema.extend(featureInvestigationInputSchema.shape).strict(),
  submit_conflict_analysis: documentMutationSchema.extend({ candidate: conflictCandidateSchema }).strict(),
  apply_conflict_experience: documentMutationSchema.extend({ requestId: uuid }).strict(),
  review_conflict_experience: documentMutationSchema.extend({ requestId: uuid, reason: z.string().trim().min(10).max(2000), candidateHash: z.string().min(1), evaluationRunId: z.string().min(1), decision: z.enum(['approved', 'rejected']) }).strict(),
  put_feature_conflict: documentMutationSchema.extend({ observations: z.array(documentFeatureObservationSchema).min(2).max(10).describe('All contradictory source observations for ONE existing feature, each with its own exact evidence. Saving them records an unresolved conflict; it does NOT choose a final engineering value.') }).strict(),
  put_feature: documentMutationSchema.extend({ observation: documentFeatureObservationSchema }).strict(),
  put_features: documentMutationSchema.extend({ results: featureBatchSchema }).strict(),
  review_feature: reviewFeatureSchema,
  put_change_intent: documentMutationSchema.extend({ intent: documentChangeIntentSchema }).strict(),
  remove_change_intent: documentMutationSchema.extend({ intentId: z.string().min(1), reason: z.string().trim().min(1).max(500) }).strict(),
  finish_extraction: documentMutationSchema.extend({ sourceIds: z.array(uuid).min(1).max(100), uncoveredRequirements: z.array(featureGapSchema).max(200).describe('Requirements discovered during targeted feature retrieval, with exact evidence. Empty means none discovered; it does not assert exhaustive document review.') }).strict(),
  confirm_features: documentMutationSchema,
  match_pbom: documentMutationSchema,
  adopt_reference: documentMutationSchema.extend({ searchId: uuid, rootId: uuid }).strict(),
  search_component_materials: documentMutationSchema.extend({ query: componentSearchInputSchema }).strict(),
  put_component_change: documentMutationSchema.extend({ proposal: componentChangeInputSchema }).strict(),
  compile_plan: documentMutationSchema,
  generate_bom_draft: documentMutationSchema,
  review_plan_difference: reviewPlanDifferenceSchema,
  accept_unknown_references: acceptUnknownReferencesSchema,
  edit_component_change: documentMutationSchema.extend({ edit: componentEditSchema }).strict(),
  approve_change_plan: documentMutationSchema.extend({ planId: uuid }).strict(),
  confirm_reuse: documentMutationSchema.extend({ planId: uuid, matchId: uuid }).strict(),
  materialize_bom: documentMutationSchema.extend({ planId: uuid }).strict(),
  resolve_material: documentMutationSchema.extend({ requestId: uuid, materialNo: z.string().trim().min(1).max(160), externalReceipt: z.string().trim().min(1).max(500).optional() }).strict(),
  validate_bom: documentMutationSchema,
  lock_bom: documentMutationSchema.extend({ bomArtifactId: uuid, validationId: uuid }).strict(),
  reopen_product: documentMutationSchema.extend({ resetFeatures: z.boolean().optional() }).strict(),
  upload_source: documentMutationSchema.extend({ sourceType: documentBomSourceTypeSchema, processor: z.string().trim().min(1).max(200).optional(), transformerIntegration: z.string().optional() }).strict()
} as const
export type DocumentActionKey = keyof typeof DOCUMENT_ACTION_SCHEMAS
export function isDocumentActionKey(key: string): key is DocumentActionKey { return Object.prototype.hasOwnProperty.call(DOCUMENT_ACTION_SCHEMAS, key) }
