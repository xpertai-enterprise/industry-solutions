import { fieldSearchReportSchema } from './field-search-contracts'
import { documentCaseProgressSchema } from './case-progress'
import { componentInvestigationSchema } from './component-investigation'
import { componentChangeRecordSchema } from './component-change-contracts'
import { superBomTerminologySchema } from '../../domain/super-bom-terminology'
import { featureInvestigationRecordSchema } from '../investigations/contracts'
import { conflictResearchSchema } from '../conflicts/investigation-contracts'
import { objectComparisonSchema } from '../../domain/pbom-object-comparison'
import { superBomFeatureSchema } from '../../domain/super-bom-model'
import { planReviewRecordSchema } from './plan-review-contracts'
import { documentJsonSchema } from './contracts'
import { featureReviewRecordSchema } from './feature-review-contracts'
import { conflictCandidateSchema } from '../conflicts/contracts'
import { normalizationArtifactSchema } from '../../evolution/evolution-artifact.schemas'
import { studioEvolutionSchema } from '../evolution/ui-contracts'
import { z } from 'zod/v3'
import { productCoverageSummarySchema } from './product-identification-contracts'
import { documentStoredFeatureObservationSchema, documentChangeIntentSchema, documentProductInputSchema, DOCUMENT_PRODUCT_PHASES } from './contracts'
import { documentBomKindSchema, localizedTextSchema } from '../contracts'
import type { SuperBomFeature } from '../../domain/super-bom-model'
export const documentFeatureContractSchema = superBomFeatureSchema.extend({ unit: z.string(), description: z.string().default('') })
/** Keep the frozen vocabulary and normalization guidance available to both Agents and the review UI. */
export function documentFeatureContract(feature: SuperBomFeature) {
  return documentFeatureContractSchema.parse({ ...feature, unit: feature.unit ?? '', required: feature.required || feature.matchPolicy.requiredForMatch })
}
const artifactPointers = z.object({ context: z.string().optional(), features: z.string().optional(), matchSearch: z.string().optional(), match: z.string().optional(), plan: z.string().optional(), bom: z.string().optional(), validation: z.string().optional(), reuse: z.string().optional() }).strict()
export const featureInvestigationTaskSchema = z.object({ operationId: z.string(), featureKey: z.string().optional(), gapId: z.string().uuid().optional(), question: z.string(), productRevision: z.number(), executionId: z.string() })
export const documentCaseOptionSchema = z.object({
  id: z.string(), caseNo: z.string(), title: z.string(), kind: documentBomKindSchema,
  customerCode: z.string().optional(), status: z.string().optional(), updatedAt: z.string().optional(),
  progress: documentCaseProgressSchema.optional(),
  flowTemplateKey: z.string().optional(), flowTemplateVersion: z.number().optional(),
  flowTemplateTitle: localizedTextSchema.optional()
})
export const studioRuntimeSchema = z.object({
  productCoverage: productCoverageSummarySchema.nullable().default(null),
  productIntake: z.object({ status: z.string(), reason: z.string().nullable(), attempt: z.number() }).nullable().default(null),
  evolution: studioEvolutionSchema.default({ gaps: [], requests: [], adoptions: [] }),
  conflictExperiences: z.array(z.object({ id: z.string(), productLineId: z.string(), candidate: conflictCandidateSchema, research: conflictResearchSchema.optional(), status: z.string(), failureReasons: z.array(z.string()).default([]), applicable: z.boolean(), candidateHash: z.string(), evaluation: z.object({ runId: z.string(), passed: z.boolean(), checks: z.array(z.object({ checkId: z.string(), passed: z.boolean() })) }).nullable(), platformChangeId: z.string().nullable(), receiptId: z.string().nullable(), origin: z.object({ caseId: z.string(), caseNo: z.string(), caseTitle: z.string(), customerCode: z.string().nullable(), sameCase: z.boolean(), sameCustomer: z.boolean(), productLineId: z.string(), productName: z.string().nullable() }).optional() })).default([]),
  coverage: z.array(z.object({ productLineId: z.string(), total: z.number(), reviewed: z.number().default(0), missingChunkIds: z.array(z.string()), unavailableSourceIds: z.array(z.string()).default([]) })).default([]),
  productsConfirmed: z.boolean(), caseRevision: z.number(), completed: z.boolean(),
  products: z.array(z.object({
    reusablePlanId: z.string().optional(),
    fieldSearchReports: z.array(fieldSearchReportSchema).default([]), componentInvestigations: z.array(componentInvestigationSchema).optional(), componentChanges: z.array(componentChangeRecordSchema).default([]), featureInvestigations: z.array(featureInvestigationRecordSchema.extend({ id: z.string(), createdAt: z.string(), current: z.boolean() })).default([]), investigationTasks: z.array(featureInvestigationTaskSchema).default([]), id: z.string(), revision: z.number(), intakeRowRevision: z.number().int().positive().optional(), phase: z.enum(DOCUMENT_PRODUCT_PHASES), input: documentProductInputSchema, artifacts: artifactPointers, observations: z.array(documentStoredFeatureObservationSchema), changeIntents: z.array(documentChangeIntentSchema), planReviews: z.array(planReviewRecordSchema).default([]), planObjectComparisons: z.array(objectComparisonSchema).default([]), planReferenceFeatures: z.array(z.object({ featureKey: z.string(), normalizedValue: documentJsonSchema, unit: z.string().optional() })).default([]), extractionComplete: z.boolean(), featuresConfirmedAt: z.string().optional(), featureReviews: z.array(featureReviewRecordSchema.extend({ id: z.string(), current: z.boolean() })).default([]), featureContract: z.array(documentFeatureContractSchema), modelChangeFeatures: z.array(superBomFeatureSchema).default([]), terminology: superBomTerminologySchema, terminologyGuidance: z.string().optional(), normalizationPolicy: normalizationArtifactSchema.nullable().default(null), materialRequests: z.array(z.object({ id: z.string(), name: z.string(), status: z.string(), materialNo: z.string().optional() })) })),
  sources: z.array(z.object({ id: z.string(), name: z.string(), status: z.string(), processMessage: z.string().max(500).optional(), sourceType: z.string().optional(), revision: z.string().optional(), evidenceKind: z.literal('parsed_document').optional(), chunks: z.array(z.object({ id: z.string(), text: z.string(), page: z.number().optional() })) })),
  contexts: z.array(z.object({ id: z.string(), label: z.string() })),
  boundContexts: z.array(z.object({ productLineId: z.string(), versionId: z.string(), label: z.string() })).default([]),
  cases: z.array(documentCaseOptionSchema),
  productWorkflows: z.array(z.object({ key: z.string(), label: z.string(), description: z.string(), recommended: z.boolean() })).default([]),
  canReviewEvolution: z.boolean().default(false),
  permissions: z.array(z.string())
}).strict()
export type StudioRuntime = z.infer<typeof studioRuntimeSchema>
