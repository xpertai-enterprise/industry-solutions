import { ownsPbomFeature, pbomFactKey, type PbomFeatureOwner } from './pbom-feature-ownership'
import type { SuperBomFeature, SuperBomModel } from './super-bom-model'
import type { JsonObject, JsonValue } from './types'
import { approvedRootEvidenceKeys, componentMappingTargets } from './pbom-component-mapping'

export interface ExtractionSource { id: string; text: string; nodeKey?: string; rootFeatureKeys?: string[] }
/** Original ownership is retained even when a reviewed route permits assembly evidence. */
export function extractionSourceSupports(source: ExtractionSource, nodeKey?: string, featureKey?: string): boolean {
  return (source.nodeKey ?? '') === (nodeKey ?? '') || !nodeKey && !!featureKey && source.rootFeatureKeys?.includes(featureKey) === true
}
export interface ExtractionObject { owner?: PbomFeatureOwner; name: string }
export interface ExtractionSnapshot {
  objects: ExtractionObject[]
  definitions: SuperBomFeature[]
  objectClasses: SuperBomModel['objectClasses']
  sources: ExtractionSource[]
  occupied: string[]
  modelHash: string
  /** Missing classifications are handled explicitly in the workspace, not by a fill-values task. */
  classificationPolicy?: 'explicit_only'
}
export interface ExtractionClassification { nodeKey: string; objectClassRef: string; sourceId: string; quote: string; rationale: string }
export interface ExtractionOutcome {
  nodeKey?: string; featureKey: string
  status: 'candidate' | 'no_evidence' | 'conflict' | 'not_applicable' | 'classification_required'
  reason: string
  value?: JsonValue; sourceId?: string; quote?: string; rationale?: string
}
export const EXTRACTION_BATCH_LIMITS = { objects: 5, cells: 30, contextChars: 24000, sourcePageChars: 6000, submitItems: 12 } as const

export function compactDefinition(f: SuperBomFeature) {
  return { key: f.key, name: f.name, description: f.description, ownerKind: f.ownerKind, ownerRef: f.ownerRef,
    valueType: f.valueType, unit: f.unit, options: f.options, optionValidation: f.optionValidation,
    valueDomain: f.valueDomain, valueConstraint: f.valueConstraint, applicability: f.applicability }
}
/** Metadata is not semantic evidence. Preserve original text without repeating every import bookkeeping column. */
export function extractionSources(root: { name: string; description?: string }, nodes: Array<{ nodeKey: string; level: number; name: string; description?: string; remark?: string; material?: string; dimension?: string; attributes: JsonObject }>, model?: SuperBomModel, modelHash?: string): ExtractionSource[] {
  const sources: ExtractionSource[] = [], seen = new Set<string>()
  const targets = model ? componentMappingTargets(model) : []
  const add = (id: string, text: unknown, nodeKey?: string, rootFeatureKeys?: string[]) => {
    if (typeof text !== 'string' || !text.trim()) return
    const identity = JSON.stringify([nodeKey ?? '', text.trim()])
    if (!seen.has(identity)) { sources.push({ id, text, ...(nodeKey ? { nodeKey } : {}), ...(rootFeatureKeys?.length ? { rootFeatureKeys } : {}) }); seen.add(identity) }
  }
  add('root:name', root.name); add('root:description', root.description)
  for (const n of nodes) {
    const owner = n.level === 0 ? undefined : n.nodeKey
    const rootKeys = owner && model && modelHash ? approvedRootEvidenceKeys(model, n, modelHash, targets) : []
    for (const key of ['name', 'description', 'remark', 'material', 'dimension'] as const) add(`node:${n.nodeKey}:${key}`, n[key], owner, rootKeys)
    for (const [key, value] of Object.entries(n.attributes)) {
      if (['objectClassRef', 'componentRole', 'materialRef', 'superBomNodeKey', 'pbomComponentMapping', 'classificationEvidence', 'pbomImportMode', 'quantityBasis', 'sourceHash', 'sourceFileHash', 'sourceFile', 'sourceSheet', 'sourcePlant', 'sourceOrderQuantity', 'sourceParentItemNumber'].includes(key)) continue
      add(`node:${n.nodeKey}:attribute:${key}`, value, owner, rootKeys)
    }
  }
  return sources
}
export function applicableBatchFeatures(snapshot: ExtractionSnapshot, object: ExtractionObject, classifications: ExtractionClassification[]) {
  const owner = object.owner, classification = classifications.find(c => c.nodeKey === owner?.nodeKey)
  const effective = owner && { ...owner, ...(classification ? { objectClassRef: classification.objectClassRef } : {}) }
  return snapshot.definitions.filter(f => ownsPbomFeature(f, effective, snapshot) && !snapshot.occupied.includes(pbomFactKey(owner?.nodeKey, f.key)))
}
/** Deterministic complete enumeration, never semantic top-k recall for a batch extraction job. */
export function planExtractionBatches(snapshot: ExtractionSnapshot): ExtractionSnapshot[] {
  const units: ExtractionSnapshot[] = []
  for (const object of snapshot.objects) {
    const nodeKey = object.owner?.nodeKey
    const possible = snapshot.definitions.filter(f => !snapshot.occupied.includes(pbomFactKey(nodeKey, f.key)) &&
      ownsPbomFeature(f, object.owner, snapshot))
    if (!possible.length) continue
    // Reading and checkpoint submission have different budgets. A compact root stays in one conversation.
    const sources = snapshot.sources.filter(s => possible.some(f => extractionSourceSupports(s, nodeKey, f.key)))
    const definitionBudget = EXTRACTION_BATCH_LIMITS.contextChars - 2000 - Math.min(JSON.stringify(sources).length, EXTRACTION_BATCH_LIMITS.sourcePageChars)
    let definitions: SuperBomFeature[] = []
    const flush = () => { if (definitions.length) units.push({ ...snapshot, objects: [object], definitions,
      sources: sources.filter(s => definitions.some(f => extractionSourceSupports(s, nodeKey, f.key))), occupied: snapshot.occupied.filter(k => JSON.parse(k)[0] === (nodeKey ?? '')) }); definitions = [] }
    for (const f of possible) {
      if (JSON.stringify(compactDefinition(f)).length > 12000) throw new Error(`特征定义 ${f.key} 过大，请缩小枚举或说明后再提取`)
      if (JSON.stringify([...definitions, f].map(compactDefinition)).length > definitionBudget) flush()
      definitions.push(f)
    }
    flush()
  }
  const batches: ExtractionSnapshot[] = []
  for (const unit of units) {
    const previous = batches[batches.length - 1]
    const cells = (previous?.objects.length ?? 0) * (previous?.definitions.length ?? 0) + unit.definitions.length
    const sameDefinitions = previous && JSON.stringify(previous.definitions.map(f => f.key)) === JSON.stringify(unit.definitions.map(f => f.key))
    const merge = previous && unit.objects[0].owner && previous.objects.every(o => o.owner && o.owner.nodeKey !== unit.objects[0].owner?.nodeKey) &&
      sameDefinitions && previous.objects.length < EXTRACTION_BATCH_LIMITS.objects && cells <= EXTRACTION_BATCH_LIMITS.cells &&
      JSON.stringify([...previous.sources, ...unit.sources]).length + JSON.stringify(previous.definitions.map(compactDefinition)).length < EXTRACTION_BATCH_LIMITS.contextChars
    if (merge) { previous.objects.push(...unit.objects); previous.sources.push(...unit.sources); previous.occupied.push(...unit.occupied) }
    else batches.push(unit)
  }
  return batches
}
