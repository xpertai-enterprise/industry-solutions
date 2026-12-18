import { referenceAdmissionSchema, referenceStructureSchema, referenceRetrievalSchema, REFERENCE_MATCH_ALGORITHM } from '../domain/pbom-reference-structure'
import { componentGraphDiagnosticsSchema } from '../domain/component-selection-evidence'
import { referenceAssessmentSchema } from './reference-assessment'
import { objectComparisonSchema, objectMatchSummarySchema } from '../domain/pbom-object-comparison'
import { pbomFeatureComparisonSchema, pbomPrioritySummarySchema } from '../domain/pbom-priority-matching'
import { z } from 'zod/v3'
import { featureDerivationProvenanceSchema } from '../domain/feature-derivation-provenance'
import { evidenceLocationSchema } from './evidence-location'
import { documentCaseProgressSchema } from './runtime/case-progress'

export const documentBomKindSchema = z.enum(['contract', 'sales_order', 'technical_notice'])
export const documentBomSourceTypeSchema = z.enum(['contract', 'technical_agreement', 'purchase_order', 'sales_order', 'technical_notice', 'drawing', 'other'])
export type DocumentBomSourceType = z.infer<typeof documentBomSourceTypeSchema>
export const documentBomTabSchema = z.enum(['sources', 'products', 'features', 'matching', 'changes', 'bom', 'materials', 'validation', 'history'])
export const localizedTextSchema = z.object({ en_US: z.string(), zh_Hans: z.string() }).strict()
export type DocumentBomKind = z.infer<typeof documentBomKindSchema>
export type DocumentBomTab = z.infer<typeof documentBomTabSchema>
export type StudioText = z.infer<typeof localizedTextSchema>
export const text = (zh_Hans: string, en_US: string): StudioText => ({ zh_Hans, en_US })

export const studioLocationSchema = z.object({
  caseId: z.string().min(1), productLineId: z.string().min(1).optional(),
  nodeKey: z.string().min(1).optional(), tab: documentBomTabSchema.optional(), matchingCandidateId: z.string().min(1).optional()
}).strict()
export type StudioLocation = z.infer<typeof studioLocationSchema>

export const studioTaskSchema = z.object({
  nodeKey: z.string(), tab: documentBomTabSchema, title: localizedTextSchema,
  scope: z.enum(['case', 'product_line']), role: z.enum(['technical_engineer', 'bom_engineer']),
  openMode: z.literal('view'), actionKey: z.string(), completion: z.string()
}).strict()
export const studioBlueprintSchema = z.object({
  kind: documentBomKindSchema, templateKey: z.string(), version: z.number().int().positive(),
  releaseStage: z.enum(['preview', 'active']), viewKey: z.string(), entry: z.string(),
  title: localizedTextSchema, description: localizedTextSchema,
  primarySourceTypes: z.array(documentBomSourceTypeSchema).min(1),
  adapter: z.enum(['contract_requirements', 'sales_order_requirements', 'notice_changes']),
  pipelineLayout: z.literal('staged_document').optional(),
  matchingPolicy: z.literal('auto_ranked_reference'), tasks: z.array(studioTaskSchema),
  routers: z.array(z.object({ nodeKey: z.string(), fact: z.string() }).strict()),
  edges: z.array(z.object({ from: z.string(), to: z.string(), condition: z.string().optional() }).strict()),
  startNodeKey: z.string(), terminalNodeKey: z.string()
}).strict()
export type DocumentBomBlueprint = z.infer<typeof studioBlueprintSchema>

export const studioEvidenceSchema = z.object({
  sourceId: z.string(), page: z.number().int().positive(), excerpt: localizedTextSchema,
  originalPage: z.number().int().positive().optional(),
  sourceRevision: z.string().optional(),
  location: evidenceLocationSchema.optional(),
  anchor: z.object({ blockId: z.string().min(1), quote: localizedTextSchema }).strict().optional()
}).strict()
export type StudioEvidence = z.infer<typeof studioEvidenceSchema>
const featureSchema = z.object({
  derivation: featureDerivationProvenanceSchema.optional(),
  key: z.string(), name: localizedTextSchema, value: z.string(), unit: z.string(),
  confidence: z.number().min(0).max(1), status: z.enum(['confirmed', 'review', 'missing']), evidence: studioEvidenceSchema.optional()
}).strict()
export const bomNodeSchema = z.object({
  key: z.string(), parentKey: z.string().nullable(), name: localizedTextSchema, materialNo: z.string(),
  quantity: z.number(), unit: z.string(), change: z.enum(['unchanged', 'added', 'updated', 'removed']),
  childCount: z.number().int().nonnegative().optional(), descendantChanges: z.number().int().nonnegative().optional(), descendantIssues: z.number().int().nonnegative().optional()
}).strict()
const operationSchema = z.object({
  id: z.string(), targetKey: z.string(), title: localizedTextSchema,
  type: z.string().optional(), featureKey: z.string().optional(),
  parentKey: z.string().optional(), materialNo: z.string().optional(), materialName: z.string().optional(),
  quantity: z.number().optional(), unit: z.string().optional(),
  before: z.string(), after: z.string(), status: z.enum(['accepted', 'pending', 'conflict']), evidence: studioEvidenceSchema.optional()
}).strict()

/** Product-scoped contract; no ORM registration or migration is performed in the preview release. */
export const lifecycleCaseProductSchema = z.object({
  id: z.string(), caseId: z.string(), lineNo: z.string(), name: localizedTextSchema,
  model: z.string(), orderQuantity: z.number().positive().nullable(), unit: z.string(), revision: z.number().int().positive(),
  equipmentTag: z.string().optional(),
  sourceEvidence: z.array(studioEvidenceSchema), sourceIds: z.array(z.string()), sourceLineReferences: z.array(z.string()),
  masterDataContextId: z.string().nullable(), baselineId: z.string().nullable(),
  featureSnapshotId: z.string().nullable(), pbomSelectionId: z.string().nullable(),
  bomChangePlanId: z.string().nullable(), technicalBomId: z.string().nullable(),
  outcome: z.enum(['pending', 'change', 'reused', 'locked', 'blocked'])
}).strict()
export type LifecycleCaseProduct = z.infer<typeof lifecycleCaseProductSchema>

/** Review groups are projected from the current product's frozen Super BOM, never a UI category catalog. */
export const studioFeatureGroupSchema = z.object({
  code: z.string().nullable(), name: localizedTextSchema.nullable(), position: z.number(),
  fields: z.array(z.object({
    key: z.string(), name: localizedTextSchema, description: z.string(), unit: z.string(),
    required: z.boolean(), position: z.number(), issues: z.array(z.string()), warnings: z.array(z.string()).optional()
  }).strict())
}).strict()
export type StudioFeatureGroup = z.infer<typeof studioFeatureGroupSchema>

export const studioProductSchema = lifecycleCaseProductSchema.extend({
  trees: z.object({ reference: z.object({ artifactId: z.string(), planArtifactId: z.string().optional(), total: z.number(), globalIssues: z.array(z.string()).optional() }).optional(), proposed: z.object({ artifactId: z.string(), total: z.number(), globalIssues: z.array(z.string()).optional() }).optional(), bom: z.object({ artifactId: z.string(), total: z.number(), globalIssues: z.array(z.string()).optional() }).optional() }).optional(),
  nextTab: documentBomTabSchema, referenceBom: z.string(), features: z.array(featureSchema),
  featureGroups: z.array(studioFeatureGroupSchema),
  candidates: z.array(z.object({ id: z.string(), code: z.string(), version: z.string(), score: z.number(), eligible: z.boolean(), assessment: referenceAssessmentSchema.optional(), selected: z.boolean(), reason: localizedTextSchema, comparisons: z.array(pbomFeatureComparisonSchema).optional(), summary: pbomPrioritySummarySchema.optional(), objectComparisons: z.array(objectComparisonSchema).optional(), objectSummary: objectMatchSummarySchema.optional(), admission: referenceAdmissionSchema.optional(), structureComparison: referenceStructureSchema.optional(), graphSearch: componentGraphDiagnosticsSchema.optional() }).strict()),
  matchRetrieval: referenceRetrievalSchema.optional(), previewOmitted: z.array(z.string()).optional(), operations: z.array(operationSchema), referenceTree: z.array(bomNodeSchema), proposedTree: z.array(bomNodeSchema).optional(), bom: z.array(bomNodeSchema),
  materials: z.array(z.object({ id: z.string(), name: localizedTextSchema, status: z.enum(['pending', 'resolved']) }).strict()),
  checks: z.array(z.object({ key: z.string(), label: localizedTextSchema, passed: z.boolean(), issues: z.array(z.string()).optional() }).strict()),
  blockers: z.array(localizedTextSchema), history: z.array(z.object({ id: z.string(), title: localizedTextSchema, revision: z.string() }).strict())
}).strict()
export type StudioProduct = z.infer<typeof studioProductSchema>
export type StudioBomNode = StudioProduct['bom'][number]

export const studioSourcePageSchema = z.object({
  number: z.number().int().positive(), label: localizedTextSchema,
  blocks: z.array(z.object({ id: z.string().min(1), kind: z.enum(['heading', 'paragraph']), text: localizedTextSchema }).strict())
}).strict()
export const studioSourceSchema = z.object({
  id: z.string(), name: localizedTextSchema, sourceType: documentBomSourceTypeSchema, revision: z.string().optional(),
  status: z.enum(['ready', 'review']), pages: z.number(), excerpts: z.array(localizedTextSchema),
  processMessage: z.string().max(500).optional(),
  previewPages: z.array(studioSourcePageSchema),
  originalFile: z.object({ fileKey: z.string(), revision: z.string() }).strict().optional()
}).strict()
export type StudioSource = z.infer<typeof studioSourceSchema>

export const studioSnapshotSchema = z.object({
  mode: z.enum(['preview', 'live']), blueprint: studioBlueprintSchema,
  case: z.object({ id: z.string(), caseNo: z.string(), title: localizedTextSchema, revision: z.number(), status: z.enum(['preview', 'draft', 'active', 'completed']), progress: documentCaseProgressSchema.optional() }).strict(),
  sources: z.array(studioSourceSchema),
  products: z.array(studioProductSchema),
  actions: z.array(z.object({ key: z.string(), available: z.boolean(), reason: z.string() }).strict())
}).strict()
export type StudioSnapshot = z.infer<typeof studioSnapshotSchema>

/** Future write boundary: callers cannot silently mutate a Case's first product. */
export const productMutationSchema = z.object({
  caseId: z.string().uuid(), productLineId: z.string().uuid(), nodeKey: z.string().min(1),
  expectedRevision: z.number().int().positive(), idempotencyKey: z.string().min(8).max(128)
}).strict()
export type ProductMutation = z.infer<typeof productMutationSchema>
export type ExecutableProductTask = { nodeKey: string; productLineId: string }
export type BomChangeInput =
  | { kind: 'requirement_delta'; productLineId: string; featureSnapshotId: string; pbomSelectionId: string }
  | { kind: 'explicit_notice_changes'; productLineId: string; interpretationId: string; pbomSelectionId: string }
export interface DocumentBomSourceAdapter {
  readonly kind: DocumentBomKind
  readonly primarySourceTypes: readonly DocumentBomSourceType[]
  buildChangeInput(product: LifecycleCaseProduct): Promise<BomChangeInput>
}

/** Future View actions: binary transport remains outside the Agent tool boundary. */
const caseMutationSchema = productMutationSchema.omit({ productLineId: true, nodeKey: true })
export const studioViewActionSchema = z.discriminatedUnion('action', [
  caseMutationSchema.extend({ action: z.literal('upload_source'), sourceType: documentBomSourceTypeSchema }),
  caseMutationSchema.extend({ action: z.literal('confirm_products'), productLineIds: z.array(z.string().uuid()).min(1) }),
  productMutationSchema.extend({ action: z.literal('approve_change_plan'), planRevisionId: z.string().uuid() }),
  productMutationSchema.extend({ action: z.literal('confirm_reuse'), selectionId: z.string().uuid(), evaluationId: z.string().uuid() }),
  productMutationSchema.extend({ action: z.literal('lock_bom'), technicalBomRevisionId: z.string().uuid(), validationRunId: z.string().uuid() })
])
export type StudioViewAction = z.infer<typeof studioViewActionSchema>
export interface DocumentBomExecutionContext {
  caseId: string
  productLineId: string
  nodeKey: string
  expectedRevision: number
  operationId: string
  viewKey: string
  tab: DocumentBomTab
}
