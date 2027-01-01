import { z } from 'zod/v3'
import { featureDerivationProvenanceSchema } from '../../domain/feature-derivation-provenance'
import { productRawExtractionSchema, productEvidenceScopeSchema, noticeInformationSchema } from './product-row-contracts'
import type { JsonValue, LifecycleScope } from '../../domain/types'
import { evidenceLocationSchema } from '../evidence-location'
import { clauseEvidenceRecordSchema } from './clause-text-match'

export const documentJsonSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(), z.array(documentJsonSchema), z.record(documentJsonSchema)
]))
export const documentEvidenceSchema = z.object({
  sourceId: z.string().uuid(), chunkId: z.string().min(1).max(240),
  page: z.number().int().positive().optional().describe('Copy only when evidenceReference contains page. Otherwise OMIT this field; never infer 0 or 1.'), quote: z.string().trim().min(1).max(8000),
  sourceRevision: z.string().min(1).max(240),
  visualReceiptId: z.string().uuid().optional(),
  productScope: productEvidenceScopeSchema.optional(),
  rowAssociation: z.object({ policy: z.literal('warn'), code: z.enum(['scope_unspecified', 'row_unlinked', 'row_stale', 'quote_outside_row', 'table_unlinked']) }).strict().optional().describe('Server-computed row association warning; never an approval.'),
  clauseRecord: clauseEvidenceRecordSchema.optional().describe('Server-computed text matching record; not a verified feature or approval.'),
  location: evidenceLocationSchema.optional()
}).strict()
export type DocumentEvidence = z.infer<typeof documentEvidenceSchema>

// Product citations can contain an entire server-resolved chunk, including its original whitespace.
// The Agent never sends this text. Field observations retain bounded quotes and clause matching records.
export const productSourceEvidenceSchema = documentEvidenceSchema.extend({ quote: z.string().min(1) }).strict()

export const documentProductInputSchema = z.object({
  lineNo: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(300),
  model: z.string().trim().min(1).max(160), orderQuantity: z.number().positive().nullable(), unit: z.string().trim().min(1).max(40),
  equipmentTag: z.string().trim().min(1).max(160).optional().describe('Order-specific equipment tag / 设备位号 / 位号 / Tag No. Copy from this product row in the source, preserving punctuation. Omit when absent; never infer from model or material number. Not a Super BOM feature or family default.'),
  sourceReferences: z.array(productSourceEvidenceSchema).min(1).max(100),
  rawExtraction: productRawExtractionSchema.optional(),
  noticeInformation: noticeInformationSchema.optional(),
  specifiedBom: z.object({ itemNumber: z.string().min(1).max(160), version: z.string().min(1).max(80).optional() }).strict().optional()
}).strict()
export type DocumentProductInput = z.infer<typeof documentProductInputSchema>

export const documentFeatureObservationSchema = z.object({
  featureKey: z.string().trim().min(1).max(160), value: documentJsonSchema,
  unit: z.string().max(40).optional(), confidence: z.number().min(0).max(1),
  evidence: z.array(documentEvidenceSchema).min(1).max(100)
}).strict()
// Human attribution is server-owned. Extraction inputs use the schema above.
export const documentHumanFeatureReviewSchema = z.object({
  artifactId: z.string().uuid(), reviewedById: z.string().uuid(), reviewedAt: z.string(), reason: z.string().min(1)
}).strict()
export const documentStoredFeatureObservationSchema = documentFeatureObservationSchema.extend({
  derivation: featureDerivationProvenanceSchema.optional(),
  evidence: z.array(documentEvidenceSchema).max(100), humanReview: documentHumanFeatureReviewSchema.optional(),
  extraction: z.object({ operationId: z.string(), status: z.enum(['identified', 'not_found']), reason: z.string().optional() }).strict().optional()
}).refine(value => value.evidence.length > 0 || Boolean(value.humanReview) || Boolean(value.derivation) || (value.value === null && value.extraction?.status === 'not_found' && Boolean(value.extraction.reason)), 'A source citation, attributed human decision or server derivation is required')
export type DocumentFeatureObservation = z.infer<typeof documentStoredFeatureObservationSchema>

export const documentChangeIntentSchema = z.object({
  id: z.string().min(1).max(160),
  type: z.enum(['update_root_attribute', 'update_component_attribute', 'update_quantity', 'add_component', 'replace_component', 'remove_component', 'move_component']),
  targetNodeKey: z.string().min(1).optional(), targetMaterialNo: z.string().min(1).optional(),
  parentNodeKey: z.string().min(1).optional(), featureKey: z.string().min(1).optional().describe('Only for update_root_attribute or update_component_attribute; use a frozen contract key. OMIT for update_quantity, add/remove/replace/move_component.'),
  oldValue: documentJsonSchema.optional(), newValue: documentJsonSchema.optional(),
  materialNo: z.string().min(1).optional().describe('Use only a formal material number explicitly present in the source. For an uncoded new material OMIT this field; do not invent placeholder codes.'), materialName: z.string().min(1).optional(),
  quantity: z.number().positive().optional(), unit: z.string().min(1).optional(),
  evidence: z.array(documentEvidenceSchema).min(1).max(100)
}).strict()
export type DocumentChangeIntent = z.infer<typeof documentChangeIntentSchema>

export const documentMutationSchema = z.object({
  caseId: z.string().uuid(), productLineId: z.string().uuid().optional(),
  expectedRowRevision: z.number().int().positive().optional(),
  expectedRevision: z.number().int().positive(), operationId: z.string().min(8).max(128)
}).strict()
export type DocumentMutation = z.infer<typeof documentMutationSchema>
export interface DocumentActor { /** Host-owned knowledge scope; never accepted from action input. */ componentKnowledge?: import('../../application/nodes/pbom-selection/pbom-component-recall.service').ComponentKnowledgeContext; scope: LifecycleScope; agentKey: string; features: readonly string[]; surface: 'view' | 'agent'; readOnly?: boolean; previewFiles?: boolean; hostExecutionId?: string; execution?: { caseId: string; productLineId?: string; operationId: string; nodeKey: string; featureKey?: string; gapId?: string }; /** Server-computed business request hash; never accepted from tool or View input. */ agentRequestHash?: string }

export const DOCUMENT_PRODUCT_PHASES = ['identified', 'features_draft', 'features_confirmed', 'matched', 'plan_draft', 'change_approved', 'reused', 'bom_draft', 'validated', 'locked'] as const
export type DocumentProductPhase = typeof DOCUMENT_PRODUCT_PHASES[number]
export type DocumentArtifactKind = 'rule_feedback' | 'requirement_resolution' | 'extraction_evaluation' | 'context' | 'features' | 'match_search' | 'match' | 'plan' | 'bom' | 'validation' | 'reuse' | 'material_receipt' | 'intent_review' | 'source_coverage' | 'conflict_analysis' | 'conflict_research' | 'feature_investigation_task' | 'feature_investigation' | 'conflict_search' | 'conflict_resolution' | 'feature_review' | 'evidence_group' | 'evidence_candidates' | 'visual_receipt' | 'feature_reset' | 'plan_review' | 'component_search' | 'component_change'
export interface DocumentArtifactPointers {
  context?: string; features?: string; matchSearch?: string; match?: string; plan?: string; bom?: string; validation?: string; reuse?: string
}
export interface DocumentMutationReceipt {
  dismissedGapIds?: string[]; documentRevision?: number;
  workspaceProjectId?: string;
  caseId: string; productLineId?: string; revision: number; caseRevision: number;
  componentSearch?: import('./component-change-contracts').ComponentSearchResult;
  status: string; artifactId?: string; blockers: string[]; planPatch?: import('./plan-view').PlanStudioPatch; featureBatch?: { submitted: number; identified: number; notFound: number; preservedManualKeys: string[]; items?: { index: number; featureKey?: string; status: 'saved' | 'preserved' | 'failed'; revision?: number; code?: string; message?: string }[] }
}
export const createDocumentCaseSchema = z.object({
  kind: z.enum(['contract', 'sales_order']), caseNo: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(240), customerCode: z.string().trim().regex(/^[\p{L}\p{N}_-]{1,80}$/u), operationId: z.string().min(8).max(128)
}).strict()

export const documentSourceSnapshotSchema = z.object({
  sourceId: z.string().uuid(), knowledgeDocumentId: z.string().min(1), revision: z.string().min(1),
  name: z.string(), sourceType: z.string(),
  evidence: z.object({ kind: z.literal('parsed_document'), revision: z.string().min(1), sourceHash: z.string().nullish() }).strict().optional(),
  chunks: z.array(z.object({ id: z.string().min(1), text: z.string(), page: z.number().int().positive().optional() }).strict())
}).strict()
export type DocumentSourceSnapshot = z.infer<typeof documentSourceSnapshotSchema>
