import { z } from 'zod/v3'
import { documentEvidenceSchema, documentJsonSchema } from './contracts'
import { componentRequirementBinding, isKnownComponentUnit } from './component-requirements'
import { engineeringConstraintSchema } from '../../domain/component-constraints'
import { componentInvestigationSchema } from './component-investigation'
import { componentGraphDiagnosticsSchema, componentRuleEvidenceSchema } from '../../domain/component-selection-evidence'
import { structureEvidenceSchema, structureSearchSchema } from '../../domain/component-structure'

export const materialDecisionSchema = z.object({
  status: z.enum(['existing_material_available', 'new_code_required', 'needs_verification']),
  reasons: z.array(z.string()), evaluated: z.number().int().nonnegative(), total: z.number().int().nonnegative(),
  compatible: z.number().int().nonnegative(), unknown: z.number().int().nonnegative(), complete: z.boolean(),
  coverage: z.array(z.object({ snapshotId: z.string().uuid(), contentHash: z.string(), namespace: z.string(), plants: z.array(z.string()), materialClasses: z.array(z.string()), complete: z.boolean(), exportedAt: z.string(), validUntil: z.string(), count: z.number() }).strict())
}).strict()

const key = z.string().trim().min(1).max(160)
const originalComponentSchema = z.object({ nodeKey: key, materialNo: z.string(), name: z.string(), quantity: z.number(), unit: z.string(), attributes: z.record(documentJsonSchema) }).strict()
export const componentSearchInputSchema = z.object({
  featureKeys: z.array(key).min(1).max(10),
  investigationId: z.string().trim().min(1).max(340).optional().describe('Copy the exact componentPlanning.tasks[].id when one requirement affects several component roles or positions.'),
  search: z.string().trim().min(2).max(120),
  targetNodeKey: key.optional(),
  constraints: z.array(z.object({ key, value: documentJsonSchema, unit: z.string().max(40).optional() }).strict()).max(30).default([]),
  additionalConstraints: z.array(engineeringConstraintSchema.omit({ source: true, sourceRef: true }).extend({ evidence: z.array(documentEvidenceSchema).min(1).max(10) }).strict()).max(30).default([]),
  limit: z.number().int().min(1).max(20).default(10)
}).strict()
export const componentCandidateSchema = z.object({
  id: key, materialNo: key, name: z.string().max(500), unit: z.string().max(40),
  source: z.enum(['reference', 'pbom_library', 'material_master']),
  materialIdentity: z.object({ itemId: z.string().uuid(), snapshotId: z.string().uuid(), contentHash: z.string(), namespace: key, plant: key, version: key, materialClass: key }).strict().optional(),
  attributes: z.record(documentJsonSchema),
  structureEvidence: structureEvidenceSchema.optional(),
  occurrence: z.object({ rootId: z.string().uuid(), nodeKey: z.string().min(1).max(180), parentNodeKey: z.string().max(180).optional(),
    revision: z.number().int().positive().optional(), contentHash: z.string().optional(),
    knowledgebaseId: z.string().optional(), chunkId: z.string().optional(), rank: z.number().int().positive().optional() }).strict().optional(),
  retrieval: z.array(z.enum(['reference', 'keyword', 'semantic', 'material_master', 'graph', 'policy', 'structure'])).optional(),
  checks: z.array(z.object({ key, expected: documentJsonSchema, actual: documentJsonSchema, unit: z.string().max(40).optional(), status: z.enum(['matched', 'different', 'unknown']), reason: z.string().optional(), source: z.string().optional(), sourceRef: z.string().optional() }).strict()),
  status: z.enum(['compatible', 'needs_verification', 'incompatible'])
}).strict()
export const componentSearchRecordSchema = z.object({
  schemaVersion: z.literal(2).optional(), selectionId: z.string().uuid().optional(),
  baseline: z.enum(['unknown', 'verified_absent', 'verified_present']).optional(),
  investigations: z.array(componentInvestigationSchema).optional(), constraints: z.array(engineeringConstraintSchema).optional(),
  materialDecision: materialDecisionSchema.optional(),
  graphSearch: componentGraphDiagnosticsSchema.optional(),
  structureSearch: structureSearchSchema.optional(),
  ruleEvidence: componentRuleEvidenceSchema.optional(),
  originalComponent: originalComponentSchema.optional(),
  request: componentSearchInputSchema, matchId: z.string().uuid(), featuresId: z.string().uuid(),
  requirements: z.record(documentJsonSchema), candidates: z.array(componentCandidateSchema),
  catalogStatus: z.enum(['local_only', 'available', 'unavailable']),
  semanticSearch: z.object({ status: z.enum(['not_configured', 'available', 'unavailable']), hitCount: z.number().int().nonnegative(),
    acceptedCount: z.number().int().nonnegative(), rejectedCount: z.number().int().nonnegative(), truncated: z.boolean(), warnings: z.array(z.string()) }).strict().optional(),
  truncated: z.boolean(), searchedAt: z.string()
}).strict()
export const componentChangeInputSchema = z.object({
  id: key.describe('Stable component task id. Reuse it to correct a failed or incomplete proposal; do not create duplicates.'),
  title: z.string().trim().min(1).max(240), searchId: z.string().uuid(),
  type: z.enum(['add_component', 'replace_component', 'update_quantity', 'reuse_component']).describe('Use reuse_component when the existing material and quantity already satisfy the requirement. Reuse creates no BOM operation.'),
  targetNodeKey: key.describe('Exact parent key for add; exact existing component key for replacement or quantity change.'),
  candidateId: key.optional().describe('Copy a candidate id from the persisted search. Omit for an uncoded proposed component; never invent a material number.'),
  materialName: z.string().trim().min(1).max(300),
  quantity: z.number().finite().positive(), unit: z.string().trim().min(1).max(40).describe('Copy the reference/candidate unit for existing components. UNKNOWN stays unresolved; never guess EA. For uncoded additions use the source quantity unit.'),
  quantityFeatureKey: key.optional().describe('Confirmed feature supplying TOTAL required quantity; quantity must agree with that feature. Never multiply by order quantity.'),
  baseline: z.enum(['unknown', 'verified_absent', 'verified_present']).default('unknown').describe('Always state verified_present for a read existing instance; verified_absent only after the complete reference tree and explicit structure mapping prove the source-requested addition; unknown when localization is unresolved. A missing material code does not make a known structure unknown.'),
  rationale: z.string().trim().min(10).max(3000),
  unresolved: z.array(z.string().trim().min(1).max(500)).max(20),
  evidence: z.array(documentEvidenceSchema).min(1).max(30)
  ,replacementInstruction: z.array(documentEvidenceSchema).min(1).max(10).optional().describe('Only include explicit source instructions requiring replacement even when the original already satisfies all constraints.')
}).strict()
export const componentChangeRecordSchema = componentChangeInputSchema.extend({
  schemaVersion: z.literal(2).optional(),
  materialDecision: materialDecisionSchema.optional(),
  structureDecision: z.object({ type: z.enum(['add_component', 'replace_component', 'update_quantity', 'reuse_component', 'remove_component']), status: z.enum(['determined', 'needs_verification']), reasons: z.array(z.string()) }).strict().optional(),
  ruleEvidence: componentRuleEvidenceSchema.optional(),
  graphSearch: componentGraphDiagnosticsSchema.optional(),
  structureSearch: structureSearchSchema.optional(),
  constraints: z.array(engineeringConstraintSchema).optional(),
  investigations: z.array(componentInvestigationSchema).optional(),
  originalComponent: originalComponentSchema.optional(),
  type: componentChangeInputSchema.shape.type.or(z.literal('remove_component')),
  withdrawn: z.boolean().optional(),
  humanEdit: z.object({ userId: z.string(), at: z.string(), reason: z.string() }).strict().optional(),
  matchId: z.string().uuid(), featuresId: z.string().uuid(),
  featureKeys: z.array(key), requirements: z.record(documentJsonSchema),
  candidate: componentCandidateSchema.optional(),
  catalogStatus: componentSearchRecordSchema.shape.catalogStatus,
  createdAt: z.string()
}).strict()
export type ComponentChangeRecord = z.infer<typeof componentChangeRecordSchema>
export type ComponentCandidate = z.infer<typeof componentCandidateSchema>

export const componentEditSchema = z.object({
  id: key, matchId: z.string().uuid(), featuresId: z.string().uuid(),
  reason: z.string().trim().min(1).max(2000),
  command: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('withdraw') }).strict(),
    z.object({ mode: z.literal('restore') }).strict(),
    z.object({ mode: z.literal('edit'), type: componentChangeRecordSchema.shape.type,
      targetNodeKey: key, quantity: z.number().finite().positive(), unit: z.string().trim().min(1).max(40),
      materialName: z.string().trim().min(1).max(300)
    }).strict()
  ])
}).strict()
export type ComponentEdit = z.infer<typeof componentEditSchema>

/** Missing candidate attributes remain unknown; textual similarity never proves compatibility. */
export function assessComponentCandidate(candidate: Omit<ComponentCandidate, 'checks' | 'status'>, constraints: z.infer<typeof componentSearchInputSchema>['constraints']): ComponentCandidate {
  const checks: ComponentCandidate['checks'] = constraints.map(c => {
    const binding = componentRequirementBinding(c.key)
    const actual = candidate.attributes[binding.key] ?? null
    const same = binding.operator === 'one_of' && Array.isArray(c.value)
      ? (Array.isArray(actual) ? actual.length > 0 && actual.every(a => c.value instanceof Array && c.value.includes(a)) : c.value.includes(actual))
      : JSON.stringify(actual) === JSON.stringify(c.value)
    const unit = candidate.attributes[`${binding.key}_unit`]
    return { key: binding.key, expected: c.value, actual, ...(c.unit ? { unit: c.unit } : {}), status: actual === null || (c.unit && !isKnownComponentUnit(typeof unit === 'string' ? unit : undefined)) ? 'unknown' : same && (!c.unit || c.unit === unit) ? 'matched' : 'different' }
  })
  return { ...candidate, checks, status: checks.some(c => c.status === 'different') ? 'incompatible' : !checks.length || checks.some(c => c.status === 'unknown') ? 'needs_verification' : 'compatible' }
}

export type ComponentSearchResult = z.infer<typeof componentSearchRecordSchema> & { id: string; nextAction?: string }
