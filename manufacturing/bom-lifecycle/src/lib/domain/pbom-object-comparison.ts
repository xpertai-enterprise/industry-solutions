import { z } from 'zod/v3'
import { getSuperBomFeatures, type SuperBomModel } from './super-bom-model'
import { evaluateSuperBomApplicability } from './super-bom-characteristics'
import { ownsPbomFeature, pbomNodeOwner } from './pbom-feature-ownership'
import { comparisonOptionValue } from './feature-value-format'
import { createFeatureValueMatcher } from './feature-value-comparison'
import type { JsonValue } from './types'
import { compatibleReferenceFeature, referenceMappingPending, referenceMappingSchema, type MappedReferenceFeature } from './pbom-reference-mapping'

export const OBJECT_MATCH_ALGORITHM = 'family-object-features-v5' as const
export const objectComparisonSchema = z.object({
  featureKey: z.string(), featureName: z.string(), definitionRef: z.string(),
  objectKey: z.string(), objectName: z.string(), ownerKind: z.string(), ownerRef: z.string(),
  nodeKey: z.string().nullable(), parentNodeKey: z.string().nullable(), mappingCandidates: z.array(z.object({ key: z.string(), name: z.string() })),
  status: z.enum(['matched', 'case_missing', 'reference_missing', 'value_mismatch', 'unit_mismatch', 'object_missing', 'object_ambiguous', 'condition_unresolved', 'contract_mismatch', 'reference_mapping_unresolved']),
  caseValue: z.string().nullable(), referenceValue: z.string().nullable(), caseUnit: z.string().nullable(), referenceUnit: z.string().nullable(),
  required: z.boolean(), weight: z.number(), mode: z.string(), impacts: z.array(z.string()),
  priority: z.enum(['core', 'standard']).optional(), missingPolicy: z.enum(['block', 'warn', 'ignore']).optional(),
  evidence: z.array(z.object({ sourceId: z.string(), sourceRevision: z.string(), chunkId: z.string(), quote: z.string(), page: z.number().optional() })),
  referenceEvidence: z.string().nullable(), referenceMappings: z.array(referenceMappingSchema).optional()
}).strict()
export type ObjectComparison = z.infer<typeof objectComparisonSchema>
export const featureMatchCoverageSchema = z.object({
  compared: z.number(), matched: z.number(), mismatched: z.number(), unresolved: z.number(), score: z.number()
}).strict()
export const objectMatchSummarySchema = z.object({
  compared: z.number(), matched: z.number(), required: z.number(), requiredMatched: z.number(),
  unresolved: z.number(), changedObjects: z.number(), totalObjects: z.number(), satisfiedObjects: z.number(), score: z.number(),
  mismatched: z.number().optional(), knownChangedObjects: z.number().optional(), core: featureMatchCoverageSchema.optional()
}).strict()
export type ObjectMatchSummary = z.infer<typeof objectMatchSummarySchema>
export interface ObjectMatchNode { nodeKey: string; parentNodeKey?: string | null; name: string; attributes: Record<string, JsonValue> }
export interface ObjectObservation { featureKey: string; value: JsonValue; unit?: string; evidence?: ObjectComparison['evidence'] }
export interface ObjectReferenceValue extends MappedReferenceFeature {}
export interface ObjectNodeValue extends ObjectReferenceValue { nodeKey: string }
const present = (value: JsonValue | undefined) => value !== undefined && value !== null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && !value.length)
const display = (value: JsonValue | undefined) => !present(value) ? null : typeof value === 'string' ? value : JSON.stringify(value)
export function objectOwnerName(model: SuperBomModel, kind: string, ref: string) {
  return kind === 'root' ? '整机' : kind === 'object_class' ? model.objectClasses.find(c => c.key === ref)?.name ?? ref
    : kind === 'component_role' ? model.componentRoles.find(r => r.key === ref)?.name ?? ref
    : kind === 'structure_node' ? model.nodes.find(n => n.nodeKey === ref)?.description ?? ref : ref
}

/** Compare explicit ownership only. A class with two occurrences is not one shared value. */
export function compareObjectFeatures(model: SuperBomModel, observations: ObjectObservation[], rootValues: ObjectReferenceValue[], nodes: ObjectMatchNode[], nodeValues: ObjectNodeValue[], referenceModel?: SuperBomModel) {
  const matches = createFeatureValueMatcher(model.terminology)
  const scalarValues: Record<string, string | number | boolean | null> = {}
  for (const o of observations) if (o.value === null || ['string', 'number', 'boolean'].includes(typeof o.value)) scalarValues[o.featureKey] = o.value as string | number | boolean | null
  const mappedParameters = new Set(model.featureUsages.flatMap(u => u.targetParameterKey && u.targetParameterKey !== u.sourceAssignmentRef ? [u.targetParameterKey] : []))
  // Mapped component parameters are facts checked per selected occurrence, not a product-wide requirement.
  const fields = getSuperBomFeatures(model).filter(f => (f.ownerKind === 'root' || f.purposes.includes('configuration_input') || !mappedParameters.has(f.key) || observations.some(o => o.featureKey === f.key && present(o.value))) && (f.required || f.matchPolicy.requiredForMatch || f.matchPolicy.priority === 'core' || observations.some(o => o.featureKey === f.key && present(o.value)))).sort((a,b) => a.position - b.position || a.key.localeCompare(b.key))
  const referenceFields = referenceModel ? getSuperBomFeatures(referenceModel) : undefined
  const rows: ObjectComparison[] = []
  for (const f of fields) {
    const applicability = evaluateSuperBomApplicability(f.applicability, scalarValues)
    if (applicability === 'inapplicable') continue
    const targets = observations.filter(o => o.featureKey === f.key)
    const target = targets[0]
    const possible = f.ownerKind === 'root' ? [] : nodes.filter(n => ownsPbomFeature(f, pbomNodeOwner(n), model))
    const node = possible.length === 1 ? possible[0] : undefined
    const value = f.ownerKind === 'root' ? rootValues.find(v => v.featureKey === f.key) : node ? nodeValues.find(v => v.nodeKey === node.nodeKey && v.featureKey === f.key) : undefined
    const ref = referenceFields?.find(item => item.key === f.key)
    // The target model's frozen glossary governs both sides. Reference versions cannot redefine its aliases.
    const compatible = compatibleReferenceFeature(f, ref, target?.unit, value?.unit)
    const status: ObjectComparison['status'] = applicability === 'unresolved' ? 'condition_unresolved'
      : !compatible ? 'contract_mismatch'
      : f.ownerKind !== 'root' && possible.length > 1 ? 'object_ambiguous'
      : f.ownerKind !== 'root' && !node ? 'object_missing'
      : !present(target?.value) ? 'case_missing'
      : !present(value?.normalizedValue) ? value && referenceMappingPending(value) ? 'reference_mapping_unresolved' : 'reference_missing'
      : (target?.unit?.trim() ?? '') !== (value?.unit?.trim() ?? '') ? 'unit_mismatch'
      : !matches(f, target!.value, value!.normalizedValue, f.matchPolicy.mode) ? 'value_mismatch'
      : referenceMappingPending(value!) ? 'reference_mapping_unresolved' : 'matched'
    const impacts = model.featureUsages.filter(u => u.sourceAssignmentRef === f.key && u.purposes.some(p => ['selection', 'change_impact'].includes(p)) && evaluateSuperBomApplicability(u.applicability, scalarValues) === 'applicable').map(u => objectOwnerName(model, u.targetOwnerKind, u.targetOwnerRef))
    rows.push({ featureKey: f.key, featureName: f.name, definitionRef: f.definitionRef,
      objectKey: f.ownerKind === 'root' ? 'root' : node ? `node:${node.nodeKey}` : `${f.ownerKind}:${f.ownerRef}`,
      objectName: node?.name ?? objectOwnerName(model, f.ownerKind, f.ownerRef), ownerKind: f.ownerKind, ownerRef: f.ownerRef,
      nodeKey: node?.nodeKey ?? null, parentNodeKey: node?.parentNodeKey ?? null,
      mappingCandidates: possible.map(n => ({ key: n.nodeKey, name: n.name })), status,
      caseValue: display(comparisonOptionValue(f, target?.value)), referenceValue: compatible ? display(comparisonOptionValue(f, value?.normalizedValue)) : null,
      caseUnit: target?.unit ?? null, referenceUnit: value?.unit ?? null,
      required: f.matchPolicy.requiredForMatch, weight: f.matchPolicy.weight, mode: f.matchPolicy.mode, impacts: [...new Set(impacts)],
      ...(f.matchPolicy.priority ? { priority: f.matchPolicy.priority } : {}), missingPolicy: f.matchPolicy.missingPolicy,
      evidence: targets.flatMap(t => t.evidence ?? []), referenceEvidence: value ? [value.referenceEvidence, `${node ? `node:${node.nodeKey}` : 'root'} / ${f.key}`].filter(Boolean).join(' · ') : null,
      ...(value?.referenceMappings?.length ? { referenceMappings: value.referenceMappings } : {}) })
  }
  return rows
}
export function summarizeObjectMatch(rows: ObjectComparison[]): ObjectMatchSummary {
  const objects = new Set(rows.map(r => r.objectKey)), changed = new Set(rows.filter(r => r.status !== 'matched').map(r => r.objectKey))
  const core = rows.filter(r => r.required || r.priority === 'core')
  return { ...featureMatchCoverage(rows), required: rows.filter(r => r.required).length, requiredMatched: rows.filter(r => r.required && r.status === 'matched').length,
    changedObjects: changed.size, totalObjects: objects.size, satisfiedObjects: objects.size-changed.size,
    knownChangedObjects: new Set(rows.filter(r => r.status === 'value_mismatch').map(r => r.objectKey)).size,
    ...(core.length ? { core: featureMatchCoverage(core) } : {}) }
}
function featureMatchCoverage(rows: ObjectComparison[]): z.infer<typeof featureMatchCoverageSchema> {
  const weight = rows.reduce((n,r) => n+r.weight,0), matched = rows.filter(r => r.status === 'matched')
  return { compared: rows.length, matched: matched.length, mismatched: rows.filter(r => r.status === 'value_mismatch').length,
    unresolved: rows.filter(r => !['matched', 'value_mismatch'].includes(r.status)).length,
    score: weight ? Math.round(matched.reduce((n,r) => n+r.weight,0)/weight*10000)/10000 : 0 }
}
export function compareObjectCandidates(a: { id: string; code: string; version: string; objectSummary: ObjectMatchSummary }, b: typeof a) {
  const unmet = (x: typeof a) => x.objectSummary.required-x.objectSummary.requiredMatched
  const mismatched = (x: typeof a) => x.objectSummary.mismatched ?? x.objectSummary.compared-x.objectSummary.matched-x.objectSummary.unresolved
  return unmet(a)-unmet(b) || (b.objectSummary.core?.score ?? 0)-(a.objectSummary.core?.score ?? 0)
    || b.objectSummary.score-a.objectSummary.score || mismatched(a)-mismatched(b)
    || (a.objectSummary.knownChangedObjects ?? a.objectSummary.changedObjects)-(b.objectSummary.knownChangedObjects ?? b.objectSummary.changedObjects)
    || a.objectSummary.unresolved-b.objectSummary.unresolved
    || a.code.localeCompare(b.code) || b.version.localeCompare(a.version) || a.id.localeCompare(b.id)
}
