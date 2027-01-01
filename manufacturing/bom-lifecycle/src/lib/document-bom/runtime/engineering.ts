import { referenceMappingPending, referenceMappingSchema } from '../../domain/pbom-reference-mapping'
import { validateSuperBomValueConstraints } from '../../domain/super-bom-characteristics'
import { referenceAdmissionSchema, referenceStructureSchema, referenceRetrievalSchema, REFERENCE_MATCH_ALGORITHM } from '../../domain/pbom-reference-structure'
import { componentGraphDiagnosticsSchema } from '../../domain/component-selection-evidence'
import { appendComponentChanges } from './component-plan'
import { normalizeComponentChange } from './component-normalization'
import { documentRequirementFeatures } from './requirement-features'
import { componentCandidateSchema, componentChangeRecordSchema, type ComponentChangeRecord } from './component-change-contracts'
import { ownsPbomFeature, pbomNodeOwner } from '../../domain/pbom-feature-ownership'
import { OBJECT_MATCH_ALGORITHM, objectComparisonSchema, objectMatchSummarySchema } from '../../domain/pbom-object-comparison'
import { getSuperBomFeatures, type SuperBomFeature } from '../../domain/super-bom-model'
import { planReviewRecordSchema, type PlanReviewRecord } from './plan-review-contracts'
import { reviewedReference, reviewedOperations, validatePlanReview } from './plan-review'
import { effectivePlanOperations } from './effective-plan'
import { assessPriorityCandidate, comparePriorityCandidates, PBOM_CANDIDATE_LIMIT, PBOM_PRIORITY_ALGORITHM, pbomFeatureComparisonSchema, pbomPrioritySummarySchema } from '../../domain/pbom-priority-matching'
import { observationValueKey } from './feature-observations'
import { z } from 'zod/v3'
import { buildConfigurationProjection } from '../../domain/configuration-projection'
import { assessPbomCandidate, type PbomCandidateFeature, type PbomCaseFeature } from '../../domain/pbom-matching'
import { parseSuperBomModel, type SuperBomModel } from '../../domain/super-bom-model'
import { validateTechnicalBom } from '../../domain/policies'
import { DomainRuleViolation } from '../../domain/errors'
import type { JsonObject, JsonValue } from '../../domain/types'
import { documentChangeIntentSchema, documentEvidenceSchema, documentHumanFeatureReviewSchema, documentStoredFeatureObservationSchema, documentJsonSchema, type DocumentChangeIntent, type DocumentFeatureObservation } from './contracts'

export const engineeringLineSchema = z.object({
  key: z.string().min(1), parentKey: z.string().nullable(), materialNo: z.string(), name: z.string(),
  quantity: z.number().positive(), unit: z.string().min(1), attributes: z.record(documentJsonSchema),
  status: z.enum(['active', 'removed']), change: z.enum(['unchanged', 'added', 'updated', 'removed']),
  materialStatus: z.enum(['formal', 'placeholder'])
  ,materialIdentity: componentCandidateSchema.shape.materialIdentity
}).strict()
export type EngineeringLine = z.infer<typeof engineeringLineSchema>
export const engineeringOperationSchema = documentChangeIntentSchema.extend({
  targetNodeKey: z.string().min(1), status: z.enum(['pending', 'accepted']),
  origin: z.enum(['feature_delta', 'explicit_clause']),
  materialAttributes: z.record(documentJsonSchema).optional(), materialIdentity: componentCandidateSchema.shape.materialIdentity,
  evidence: z.array(documentEvidenceSchema).max(100), humanReview: documentHumanFeatureReviewSchema.optional()
}).strict().refine(operation => operation.evidence.length > 0 || (operation.origin === 'feature_delta' && Boolean(operation.humanReview)), 'A source citation or human feature decision is required')
export type EngineeringOperation = z.infer<typeof engineeringOperationSchema>
export const engineeringPlanSchema = z.object({
  operations: z.array(engineeringOperationSchema), blockers: z.array(z.string()),
  reviews: z.array(planReviewRecordSchema).optional(),
  componentChanges: z.array(componentChangeRecordSchema).optional(),
  evaluationComplete: z.boolean(), approvedById: z.string().optional(), approvedAt: z.string().optional()
}).strict()
export const engineeringContextSchema = z.object({
  versionId: z.string().uuid(), contentHash: z.string(), familyId: z.string().uuid(), version: z.string(),
  model: z.record(documentJsonSchema),
  evolution: z.record(documentJsonSchema).optional(),
  resourceAdoption: z.object({ requestId: z.string(), changeId: z.string(), receiptId: z.string() }).strict().optional()
}).strict()
export const engineeringFeaturesSchema = z.object({
  observations: z.array(documentStoredFeatureObservationSchema), intents: z.array(documentChangeIntentSchema),
  reviewedById: z.string(), reviewedAt: z.string()
}).strict()
export const engineeringMatchSchema = z.object({
  selectedRootId: z.string().uuid().nullable(), rootContentHash: z.string().nullable(),
  candidates: z.array(z.object({ id: z.string().uuid(), code: z.string(), version: z.string(), score: z.number(), eligible: z.boolean(), differences: z.array(z.record(documentJsonSchema)), reason: z.string(), comparisons: z.array(pbomFeatureComparisonSchema).optional(), summary: pbomPrioritySummarySchema.optional(), objectComparisons: z.array(objectComparisonSchema).optional(), objectSummary: objectMatchSummarySchema.optional(), admission: referenceAdmissionSchema.optional(), structureComparison: referenceStructureSchema.optional(), graphSearch: componentGraphDiagnosticsSchema.optional(), snapshot: z.object({ rootContentHash: z.string(), rootRevision: z.number().optional(), lines: z.array(engineeringLineSchema), features: z.array(z.object({ featureKey: z.string(), featureName: z.string(), normalizedValue: documentJsonSchema, unit: z.string().optional(), referenceMappings: z.array(referenceMappingSchema).optional() }).strict()) }).strict().optional() }).strict()),
  lines: z.array(engineeringLineSchema), features: z.array(z.object({ featureKey: z.string(), featureName: z.string(), normalizedValue: documentJsonSchema, unit: z.string().optional(), referenceMappings: z.array(referenceMappingSchema).optional() }).strict()),
  retrieval: referenceRetrievalSchema.optional(), evaluatedAt: z.string(), algorithm: z.enum(['feature-contract-v1', 'family-feature-contract-v2', PBOM_PRIORITY_ALGORITHM, 'family-object-features-v4', OBJECT_MATCH_ALGORITHM, 'family-feature-structure-v1', 'family-feature-structure-v2', 'family-feature-structure-v3', REFERENCE_MATCH_ALGORITHM])
}).strict()
export const engineeringBomSchema = z.object({ lines: z.array(engineeringLineSchema), planId: z.string().uuid(), technicalBomId: z.string().uuid(), pendingChecks: z.array(z.string()).optional(), omittedOperations: z.array(z.string()).optional(), lockedById: z.string().optional(), lockedAt: z.string().optional() }).strict()
export type EngineeringPlan = z.infer<typeof engineeringPlanSchema>
export type EngineeringMatch = z.infer<typeof engineeringMatchSchema>

const FEATURE_CONFIDENCE_THRESHOLD = 0.8

/** A frozen no-suffix definition plus independent, same-row model evidence can
 * establish an optional default. Never infer NONE from silence or change confidence. */
function documentedModelDefault(feature: SuperBomFeature, fields: Map<string, SuperBomFeature>, item: DocumentFeatureObservation, observations: DocumentFeatureObservation[]) {
  if (feature.key !== 'environment_code' || feature.ownerKind !== 'root' || feature.required || feature.matchPolicy.requiredForMatch ||
      feature.matchPolicy.priority === 'core' || feature.matchPolicy.missingPolicy === 'block' || feature.valueType !== 'enum' ||
      item.value !== 'NONE' || item.derivation || item.humanReview || !item.evidence.length ||
      !feature.description?.split(/[;；。\n]/).some(clause => /^NONE\s*表示无环境代号后缀$/.test(clause.trim()))) return false
  const optionCodes = feature.options.filter(o => o['active'] !== false).map(o => o['value'] ?? o['code'])
  if (!optionCodes.includes('NONE') || observations.filter(o => o.featureKey === feature.key).length !== 1) return false
  const models = observations.filter(o => o.featureKey === 'model')
  const definition = fields.get('model')
  if (models.length !== 1 || definition?.valueType !== 'enum' || definition.ownerKind !== 'root') return false
  const model = models[0], code = model.value
  if (typeof code !== 'string' || !code || model.confidence < FEATURE_CONFIDENCE_THRESHOLD || model.derivation ||
      !definition.options.some(o => o['active'] !== false && (o['value'] ?? o['code']) === code) ||
      optionCodes.some(suffix => typeof suffix === 'string' && suffix && code.toUpperCase().endsWith(suffix.toUpperCase()))) return false
  return item.evidence.every(ref => {
    const row = ref.productScope
    return !ref.rowAssociation && row?.kind === 'row' && ref.quote === code && model.evidence.some(e =>
      !e.rowAssociation && e.sourceId === ref.sourceId && e.sourceRevision === ref.sourceRevision && e.chunkId === ref.chunkId &&
      e.productScope?.kind === 'row' && e.productScope.rowId === row.rowId && e.quote === code)
  })
}

export function featureValidation(model: SuperBomModel, observations: DocumentFeatureObservation[]) {
  const issues: string[] = []
  const warnings: string[] = []
  const fields = new Map(getSuperBomFeatures(model).map(f => [f.key, f]))
  const keys = new Set<string>()
  const values = new Map<string, string>()
  for (const observation of observations) {
    if (values.has(observation.featureKey) && values.get(observation.featureKey) !== observationValueKey(observation)) issues.push(`feature_conflict:${observation.featureKey}`)
    values.set(observation.featureKey, observationValueKey(observation))
    keys.add(observation.featureKey)
    const feature = fields.get(observation.featureKey)
    if (!feature) { issues.push(`feature_not_in_contract:${observation.featureKey}`); continue }
    if (observation.evidence.some(e => e.rowAssociation)) warnings.push(`feature_row_association_unverified:${feature.key}`)
    const value = observation.value
    if (value === null || (typeof value === 'string' && !value.trim())) { issues.push(`feature_value_missing:${feature.key}`); continue }
    if (feature.valueType === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) issues.push(`feature_number_required:${feature.key}`)
    if (feature.valueType === 'boolean' && typeof value !== 'boolean') issues.push(`feature_boolean_required:${feature.key}`)
    if (['string', 'enum'].includes(feature.valueType) && typeof value !== 'string') issues.push(`feature_string_required:${feature.key}`)
    if (feature.valueType === 'multi_enum' && !Array.isArray(value)) issues.push(`feature_array_required:${feature.key}`)
    if (feature.valueType === 'multi_enum' && Array.isArray(value) && value.some(item => typeof item !== 'string')) issues.push(`feature_string_items_required:${feature.key}`)
    const scalar = (item: unknown): item is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof item)
    // Historical frozen models retain their original validation semantics.
    if ((feature.constraintValidationVersion === 1 || feature.retiredOptions?.length) && (scalar(value) || (Array.isArray(value) && value.every(scalar)))) {
      try { validateSuperBomValueConstraints(feature, value) } catch (error) { issues.push(`${error instanceof Error ? error.message : 'feature_constraint_invalid'}:${feature.key}`) }
    }
    if (feature.unit && observation.unit !== feature.unit) issues.push(`feature_unit_mismatch:${feature.key}:${feature.unit}`)
    if (documentedModelDefault(feature, fields, observation, observations)) warnings.push('feature_model_default:' + feature.key)
    else if (observation.confidence < FEATURE_CONFIDENCE_THRESHOLD) issues.push('feature_confidence_low:' + feature.key)
    const options = feature.options.flatMap((option) => typeof option['value'] === 'string' ? [option['value']] : typeof option['code'] === 'string' ? [option['code']] : [])
    if (options.length && ['enum', 'multi_enum'].includes(feature.valueType)) {
      const values = Array.isArray(value) ? value : [value]
      if (values.every(item => typeof item === 'string') && values.some(item => typeof item === 'string' && !options.includes(item))) {
        if (feature.optionValidation === 'warn') warnings.push(`feature_option_unlisted:${feature.key}`)
        else issues.push(`feature_option_invalid:${feature.key}`)
      }
    }
  }
  // Component parameters are checked against each affected instance during selection.
  // Requiring a single product-wide value would conflate front/rear or left/right instances.
  for (const feature of fields.values()) if (feature.ownerKind === 'root' && (feature.required || feature.matchPolicy.requiredForMatch) && !keys.has(feature.key)) issues.push(`required_feature_missing:${feature.key}`)
  if (!observations.length) issues.push('features_empty')
  return { blockers: [...new Set(issues)], warnings: [...new Set(warnings)] }
}

export function featureDiagnostics(model: SuperBomModel, observations: DocumentFeatureObservation[]) {
  return featureValidation(model, observations).blockers
}

export function assessDocumentCandidate(model: SuperBomModel, observations: DocumentFeatureObservation[], features: PbomCandidateFeature[]) {
  const caseFeatures: PbomCaseFeature[] = observations.filter(observation => getSuperBomFeatures(model).some(feature => feature.key === observation.featureKey && feature.ownerKind === 'root')).map((observation) => {
    const contract = getSuperBomFeatures(model).find((item) => item.key === observation.featureKey)
    if (!contract) throw new DomainRuleViolation('feature_not_in_contract', observation.featureKey)
    return { featureKey: contract.key, featureName: contract.name, normalizedValue: observation.value, unit: observation.unit, status: 'confirmed', requiredForMatch: contract.matchPolicy.requiredForMatch, matchPolicy: contract.matchPolicy, confidence: observation.confidence }
  })
  return assessPbomCandidate(caseFeatures, features)
}

/** Historical root-feature ranking retained for resource-change dry runs. Live selection uses object comparisons. */
export function rankDocumentCandidates(model: SuperBomModel, observations: DocumentFeatureObservation[],
  roots: { id: string; itemNumber: string; version: string }[], values: (PbomCandidateFeature & { rootId: string })[]) {
  const byRoot = new Map<string, PbomCandidateFeature[]>()
  for (const value of values) { const group = byRoot.get(value.rootId) ?? []; group.push(value); byRoot.set(value.rootId, group) }
  return roots.map(root => {
    const assessment = assessPriorityCandidate(getSuperBomFeatures(model), observations, byRoot.get(root.id) ?? [])
    const differences: JsonObject[] = assessment.comparisons.filter(row => row.status !== 'matched').map(row => ({ ...row }))
    return { id: root.id, code: root.itemNumber, version: root.version, ...assessment, differences,
      reason: assessment.summary.fullyMatched ? 'complete_feature_match' : 'partial_reference_match' }
  }).sort(comparePriorityCandidates).slice(0, PBOM_CANDIDATE_LIMIT)
}

/** Compile both document requirement deltas and explicit notice clauses against the same frozen tree. */
export function compileDocumentPlan(model: SuperBomModel, observations: DocumentFeatureObservation[], intents: DocumentChangeIntent[], match: EngineeringMatch, reviews: PlanReviewRecord[] = [], componentChanges: ComponentChangeRecord[] = []): EngineeringPlan {
  componentChanges = componentChanges.map(c => normalizeComponentChange(c, match))
  for (const review of reviews) validatePlanReview(model, observations, match, review)
  match = reviewedReference(match, reviews)
  const blockers = featureDiagnostics(model, observations)
  let operations: EngineeringOperation[] = []
  const selected = match.candidates.find(c => c.id === match.selectedRootId)
  const requirementKeys = new Set([...documentRequirementFeatures(model).map(f => f.key), ...observations.map(o => o.featureKey)])
  for (const row of (selected?.objectComparisons ?? selected?.comparisons ?? []).filter(r => requirementKeys.has(r.featureKey))) {
    // Selecting a draft baseline never approves unresolved key requirements, even when a rule produces an attribute update.
    if (row.required && row.status !== 'matched' && !reviews.some(r => r.featureKey === row.featureKey)) blockers.push(`reference_key_feature_review_required:${row.featureKey}`)
  }
  for (const row of (selected?.objectComparisons ?? []).filter(r => requirementKeys.has(r.featureKey))) {
    if ((row.status === 'reference_mapping_unresolved' || referenceMappingPending(row)) && !reviews.some(r => r.featureKey === row.featureKey && r.reference.mode !== 'original')) blockers.push(`reference_mapping_review_required:${row.featureKey}`)
    if (['object_missing', 'object_ambiguous', 'condition_unresolved', 'contract_mismatch'].includes(row.status) && !reviews.some(r => r.featureKey === row.featureKey && r.change.mode !== 'automatic' && row.status !== 'condition_unresolved')) blockers.push(`reference_object_unresolved:${row.featureKey}`)
  }
  for (const observation of observations) {
    const reference = match.features.find(value => value.featureKey === observation.featureKey)
    if (reference && reference.normalizedValue !== null && (observation.unit?.trim() ?? '') !== (reference.unit?.trim() ?? '')) blockers.push(`reference_unit_mismatch:${observation.featureKey}`)
    if (!reviews.some(r => r.featureKey === observation.featureKey && r.reference.mode === 'unknown') && getSuperBomFeatures(model).find((feature) => feature.key === observation.featureKey)?.ownerKind === 'root' && !match.features.some((value) => value.featureKey === observation.featureKey && value.normalizedValue !== null)) blockers.push(`reference_feature_unknown:${observation.featureKey}`)
  }
  if (!match.selectedRootId || !match.lines.length) blockers.push('reference_bom_required')
  const root = match.lines.find((line) => !line.parentKey)
  const projection = buildConfigurationProjection({
    superBomModel: model,
    caseFeatures: observations.filter((item) => getSuperBomFeatures(model).find((feature) => feature.key === item.featureKey)?.ownerKind === 'root').map((item) => ({ featureKey: item.featureKey, featureName: getSuperBomFeatures(model).find((feature) => feature.key === item.featureKey)!.name, normalizedValue: item.value, confidence: item.confidence, requiredForMatch: getSuperBomFeatures(model).find((feature) => feature.key === item.featureKey)!.matchPolicy.requiredForMatch, requirementIds: [item.featureKey], evidenceCount: item.evidence.length + (item.humanReview ? 1 : 0) })),
    pbomFeatures: match.features,
    pbomNodes: match.lines.map((line) => ({ nodeKey: line.key, parentNodeKey: line.parentKey ?? undefined, itemNumber: line.materialNo, name: line.name, attributes: line.attributes, quantity: line.quantity, unit: line.unit }))
  })
  const manuallyHandled = new Set<string>()
  for (const review of reviews.filter(r => r.change.mode !== 'automatic')) {
    if (intents.some(i => i.featureKey === review.featureKey)) { blockers.push(`manual_change_clause_conflict:${review.featureKey}`); continue }
    operations.push(...reviewedOperations(match, observations.find(o => o.featureKey === review.featureKey)!, review, getSuperBomFeatures(model).find(f => f.key === review.featureKey)?.ownerKind === 'root'))
    manuallyHandled.add(review.featureKey)
  }
  for (const difference of projection.differences) {
    if (componentChanges.some(c => !c.withdrawn && c.type !== 'remove_component' && c.featureKeys.includes(difference.featureKey))) continue
    if (manuallyHandled.has(difference.featureKey)) continue
    const observation = observations.find((item) => item.featureKey === difference.featureKey)!
    const explicit = intents.find((item) => item.type === 'update_root_attribute' && item.featureKey === difference.featureKey)
    if (explicit) { if (!equalJson(explicit.newValue ?? null, observation.value)) blockers.push(`feature_clause_conflict:${difference.featureKey}`); continue }
    const effect = difference.resolution['effect']
    const target = effect === 'root_attribute' ? root : match.lines.find((line) => line.key === difference.resolution['targetNodeKey'])
    if (difference.differenceType === 'conflict' || !target) { blockers.push(`feature_change_unresolved:${difference.featureKey}`); continue }
    operations.push({
      id: `feature:${difference.featureKey}`, type: effect === 'root_attribute' ? 'update_root_attribute' : difference.differenceType === 'add' ? 'add_component' : difference.differenceType === 'remove' ? 'remove_component' : difference.differenceType === 'replace' ? 'replace_component' : 'update_component_attribute',
      targetNodeKey: target.key, ...(difference.differenceType === 'add' ? { parentNodeKey: target.key } : {}),
      featureKey: difference.featureKey, ...(difference.pbomValue === undefined ? {} : { oldValue: difference.pbomValue }), newValue: difference.targetValue,
      ...(typeof difference.resolution['materialNo'] === 'string' ? { materialNo: difference.resolution['materialNo'] } : {}),
      materialName: difference.featureName, ...(difference.differenceType === 'add' ? { quantity: 1, unit: 'EA' } : {}), evidence: observation.evidence, ...(observation.humanReview ? { humanReview: observation.humanReview } : {}), status: 'pending', origin: 'feature_delta'
    })
  }
  for (const intent of intents) {
    const targets = intent.type === 'update_root_attribute' ? (root ? [root] : []) : match.lines.filter((line) => intent.targetNodeKey ? line.key === intent.targetNodeKey : Boolean(intent.targetMaterialNo) && line.materialNo === intent.targetMaterialNo)
    const target = intent.type === 'add_component' && intent.parentNodeKey ? match.lines.find((line) => line.key === intent.parentNodeKey) : targets.length === 1 ? targets[0] : undefined
    if (!target) { blockers.push(`change_target_${targets.length > 1 ? 'ambiguous' : 'missing'}:${intent.id}`); continue }
    if (intent.featureKey && !getSuperBomFeatures(model).some((feature) => feature.key === intent.featureKey)) { blockers.push(`change_feature_unmapped:${intent.id}`); continue }
    if (['update_root_attribute', 'update_component_attribute'].includes(intent.type) && (!intent.featureKey || intent.newValue === undefined)) { blockers.push(`change_value_missing:${intent.id}`); continue }
    if (intent.type === 'update_quantity' && !(typeof intent.newValue === 'number' && intent.newValue > 0) && !intent.quantity) { blockers.push(`change_quantity_invalid:${intent.id}`); continue }
    const current = intent.type === 'update_root_attribute' ? match.features.find((feature) => feature.featureKey === intent.featureKey)?.normalizedValue : intent.type === 'update_component_attribute' ? target.attributes[intent.featureKey!] : intent.type === 'update_quantity' ? target.quantity : intent.type === 'move_component' ? target.parentKey : target.materialNo
    if (intent.oldValue !== undefined && !equalJson(current ?? null, intent.oldValue)) { blockers.push(`old_value_mismatch:${intent.id}`); continue }
    if (intent.type === 'remove_component' && !target.parentKey) { blockers.push(`cannot_remove_root:${intent.id}`); continue }
    if (intent.type === 'move_component' && (!target.parentKey || !match.lines.some((line) => line.key === intent.parentNodeKey))) { blockers.push(`move_parent_invalid:${intent.id}`); continue }
    const featureContract = getSuperBomFeatures(model).find((feature) => feature.key === intent.featureKey)
    if ((intent.type === 'update_root_attribute' && featureContract?.ownerKind !== 'root') || (intent.type === 'update_component_attribute' && featureContract?.ownerKind === 'root')) { blockers.push(`feature_owner_mismatch:${intent.id}`); continue }
    if (featureContract && featureContract.ownerKind !== 'root' && intent.type !== 'add_component' && !ownsPbomFeature(featureContract, pbomNodeOwner({ nodeKey: target.key, attributes: target.attributes }), model)) { blockers.push(`feature_owner_mismatch:${intent.id}`); continue }
    if (intent.type.startsWith('update_') && equalJson(current ?? null, intent.newValue ?? intent.quantity ?? null)) continue
    operations.push({ ...intent, oldValue: intent.type === 'add_component' ? null : current ?? null, targetNodeKey: target.key, status: 'pending', origin: 'explicit_clause' })
  }
  for (const observation of observations) {
    const feature = getSuperBomFeatures(model).find((item) => item.key === observation.featureKey)
    if (feature?.ownerKind !== 'root' && !manuallyHandled.has(observation.featureKey) && !intents.some((intent) => intent.featureKey === observation.featureKey)) {
      const comparison = match.candidates.find(c => c.id === match.selectedRootId)?.objectComparisons?.find(r => r.featureKey === observation.featureKey)
      if (comparison?.status !== 'matched' && !componentChanges.some(c => !c.withdrawn && c.type !== 'remove_component' && c.featureKeys.includes(observation.featureKey))) blockers.push(`component_feature_target_required:${observation.featureKey}`)
    }
  }
  appendComponentChanges(model, observations, match, componentChanges, operations, blockers)
  operations = effectivePlanOperations(model, operations)
  const targets = new Set<string>()
  for (const operation of operations) {
    const key = `${operation.targetNodeKey}:${operation.type}:${operation.featureKey ?? ''}:${operation.type === 'add_component' ? operation.id : ''}`
    if (targets.has(key)) blockers.push(`duplicate_change:${operation.id}`)
    targets.add(key)
  }
  for (const removed of operations.filter((item) => item.type === 'remove_component')) {
    const descendants = new Set([removed.targetNodeKey])
    for (let size = -1; size !== descendants.size;) { size = descendants.size; for (const line of match.lines) if (line.parentKey && descendants.has(line.parentKey)) descendants.add(line.key) }
    if (operations.some((item) => item.id !== removed.id && descendants.has(item.targetNodeKey))) blockers.push(`conflicting_remove:${removed.targetNodeKey}`)
  }
  if (!blockers.length && operations.length) {
    try { materializeDocumentBom(match.lines, operations.map((operation) => ({ ...operation, status: 'accepted' }))) }
    catch (error) { blockers.push(error instanceof DomainRuleViolation ? error.code : 'bom_plan_invalid') }
  }
  return { operations, componentChanges, blockers: [...new Set(blockers)], evaluationComplete: blockers.length === 0, ...(reviews.length ? { reviews } : {}) }
}

/** Copy-on-write materialization; the selected PBOM and plan never change. */
export function materializeDocumentBom(reference: EngineeringLine[], operations: EngineeringOperation[], mode: 'approved' | 'draft' = 'approved'): EngineeringLine[] {
  const lines = structuredClone(reference)
  for (const operation of operations) {
    const target = lines.find((line) => line.key === operation.targetNodeKey)
    if (!target || (mode === 'approved' && operation.status !== 'accepted')) throw new DomainRuleViolation('unapproved_bom_operation', operation.id)
    if (operation.type === 'add_component') {
      const key = `change:${operation.id}`
      if (lines.some((line) => line.key === key)) throw new DomainRuleViolation('duplicate_bom_line', key)
      lines.push({ key, parentKey: operation.parentNodeKey ?? target.key, materialNo: operation.materialNo ?? '', name: operation.materialName ?? 'New material', quantity: operation.quantity ?? 1, unit: operation.unit ?? target.unit, attributes: structuredClone(operation.materialAttributes ?? {}), ...(operation.materialIdentity ? { materialIdentity: structuredClone(operation.materialIdentity) } : {}), materialStatus: operation.materialNo ? 'formal' : 'placeholder', status: 'active', change: 'added' })
    } else if (operation.type === 'remove_component') {
      const removed = new Set([target.key])
      let count = 0
      while (count !== removed.size) { count = removed.size; for (const line of lines) if (line.parentKey && removed.has(line.parentKey)) removed.add(line.key) }
      for (const line of lines) if (removed.has(line.key)) { line.status = 'removed'; line.change = 'removed' }
    } else {
      if (operation.type === 'replace_component') { if (lines.some(line => line.parentKey === target.key && line.status === 'active')) throw new DomainRuleViolation('component_assembly_recipe_required', 'An assembly replacement requires a replacement subtree'); target.materialNo = operation.materialNo ?? ''; target.name = operation.materialName ?? target.name; target.materialStatus = operation.materialNo ? 'formal' : 'placeholder'; if (operation.quantity !== undefined) target.quantity = operation.quantity }
      if (operation.type === 'replace_component' && operation.materialAttributes) {
        const position = Object.fromEntries(Object.entries(target.attributes).filter(([key]) => ['superBomNodeKey', 'componentRole', 'objectClassRef', 'nodeType', 'referenceDesignator'].includes(key)))
        target.attributes = { ...position, ...structuredClone(operation.materialAttributes) }
        if (operation.materialIdentity) target.materialIdentity = structuredClone(operation.materialIdentity)
        else delete target.materialIdentity
      }
      if (operation.type === 'update_quantity') target.quantity = typeof operation.newValue === 'number' ? operation.newValue : operation.quantity!
      if (operation.type === 'move_component') target.parentKey = operation.parentNodeKey!
      if (['update_root_attribute', 'update_component_attribute'].includes(operation.type)) target.attributes[operation.featureKey!] = operation.newValue!
      if (operation.unit) target.unit = operation.unit
      target.change = 'updated'
    }
  }
  const issues = validateEngineeringTree(lines).filter((issue) => !issue.startsWith('material_'))
  if (issues.length) throw new DomainRuleViolation('bom_structure_invalid', issues.join('; '))
  return lines
}

export function validateEngineeringTree(lines: EngineeringLine[]): string[] {
  const active = lines.filter((line) => line.status === 'active')
  const issues: string[] = []
  if (active.filter((line) => line.parentKey === null).length !== 1) issues.push('bom_root_count_invalid')
  const byKey = new Map(active.map((line) => [line.key, line]))
  if (byKey.size !== active.length) issues.push('bom_duplicate_keys')
  const levels = new Map<string, number>()
  for (const line of active) {
    const seen = new Set<string>()
    let cursor: EngineeringLine | undefined = line
    let level = 0
    while (cursor) {
      if (seen.has(cursor.key)) { issues.push(`bom_cycle:${line.key}`); break }
      seen.add(cursor.key); level += 1
      if (cursor.parentKey && !byKey.has(cursor.parentKey)) { issues.push(`bom_parent_missing:${line.key}`); break }
      cursor = cursor.parentKey ? byKey.get(cursor.parentKey) : undefined
    }
    levels.set(line.key, level)
  }
  issues.push(...validateTechnicalBom(active.map((line) => ({ id: line.key, lineKey: line.key, parentLineKey: line.parentKey ?? undefined, level: levels.get(line.key) ?? 1, materialNo: line.materialNo || undefined, materialName: line.name, materialReferenceStatus: line.materialStatus, quantity: line.quantity, unit: line.unit, status: 'active' })), []).filter((issue) => issue.severity === 'error').map((issue) => issue.code))
  return [...new Set(issues)]
}
function equalJson(left: JsonValue, right: JsonValue) { return JSON.stringify(left) === JSON.stringify(right) }
export function modelFromContext(payload: JsonObject) { return parseSuperBomModel(engineeringContextSchema.parse(payload).model) }
