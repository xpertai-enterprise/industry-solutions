import { getSuperBomFeatures, evaluateSuperBomApplicability, type SuperBomFeature, type SuperBomModel } from './super-bom-model'
import { ownsPbomFeature, pbomNodeOwner } from './pbom-feature-ownership'
import type { JsonValue } from './types'

export interface PbomTargetNode { nodeKey: string; level: number; name?: string; attributes?: Record<string, unknown> }
export interface PbomTargetValue { nodeKey?: string; featureKey: string; normalizedValue: JsonValue }
export interface PbomFeatureTarget { nodeKey?: string; definition: SuperBomFeature }

/** Only assignments own facts. Usage edges never create an additional extraction or coverage cell. */
export function pbomFeatureTargets(model: SuperBomModel, nodes: PbomTargetNode[]): PbomFeatureTarget[] {
  return getSuperBomFeatures(model).flatMap(definition => definition.ownerKind === 'root' ? [{ definition }] :
    nodes.filter(n => n.level !== 0 && ownsPbomFeature(definition, pbomNodeOwner(n), model)).map(n => ({ nodeKey: n.nodeKey, definition })))
}

export function pbomValueContext(values: PbomTargetValue[], nodeKey?: string) {
  const context: Record<string, string | number | boolean | null> = {}
  // Local facts may narrow a root context, independently of repository ordering.
  for (const group of [values.filter(v => !v.nodeKey), values.filter(v => !!nodeKey && v.nodeKey === nodeKey)]) {
    for (const v of group) if (v.normalizedValue === null || ['string', 'number', 'boolean'].includes(typeof v.normalizedValue)) {
      context[v.featureKey] = v.normalizedValue as string | number | boolean | null
    }
  }
  return context
}

/** Resolve within this immutable PBOM revision; never guess among multiple source occurrences. */
export function pbomFeatureReferences(model: SuperBomModel, nodes: PbomTargetNode[], values: PbomTargetValue[]) {
  const definitions = getSuperBomFeatures(model)
  return nodes.filter(n => n.level !== 0).flatMap(node => {
    const groups = new Map<string, SuperBomModel['featureUsages']>()
    for (const usage of model.featureUsages) {
      if (!ownsPbomFeature({ ownerKind: usage.targetOwnerKind, ownerRef: usage.targetOwnerRef }, pbomNodeOwner(node), model)) continue
      groups.set(usage.sourceAssignmentRef, [...(groups.get(usage.sourceAssignmentRef) ?? []), usage])
    }
    return [...groups].flatMap(([featureKey, usages]) => {
      const source = definitions.find(f => f.key === featureKey)
      if (!source || ownsPbomFeature(source, pbomNodeOwner(node), model)) return []
      const sources = source.ownerKind === 'root' ? [] : nodes.filter(n => n.level !== 0 && ownsPbomFeature(source, pbomNodeOwner(n), model))
      const resolved = source.ownerKind === 'root' || sources.length === 1
      return [{ nodeKey: node.nodeKey, featureKey, sourceResolved: resolved, sourceNodeKey: resolved ? sources[0]?.nodeKey ?? '' : null,
        sourceName: source.ownerKind === 'root' ? '整机' : sources.length === 1 ? sources[0].name || sources[0].nodeKey : '',
        usages: usages.map(u => ({ ...u, applicabilityStatus: evaluateSuperBomApplicability(u.applicability, pbomValueContext(values, node.nodeKey)) })),
        evidence: model.sourceEvidence.filter(e => usages.some(u => u.evidenceIds.includes(e.id))) }]
    })
  })
}
