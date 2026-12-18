import { getSuperBomFeatures, evaluateSuperBomApplicability, type SuperBomModel } from './super-bom-model'
import { hasFeatureValue } from './pbom-overview'
import { pbomFactKey, pbomNodeOwner } from './pbom-feature-ownership'
import { extractionSources, extractionSourceSupports, planExtractionBatches, type ExtractionSnapshot } from './pbom-extraction-batch'
import { componentMappingWorkspace } from './pbom-component-mapping'
import { pbomFeatureReferences, pbomFeatureTargets, pbomValueContext, type PbomTargetValue } from './pbom-feature-targets'

type SourceNode = Parameters<typeof extractionSources>[1][number]
export function buildPbomExtractionPlan(input: {
  root: { name: string; description?: string; superBomContentHash: string }
  model: SuperBomModel; nodes: SourceNode[]; values: PbomTargetValue[]
  candidates: Array<{ nodeKey: string; featureKey: string; status: string }>
}) {
  const { root, model, nodes, values, candidates } = input
  const occupied = [...values.filter(v => hasFeatureValue(v.normalizedValue)).map(v => pbomFactKey(v.nodeKey, v.featureKey)),
    ...candidates.filter(c => c.status === 'pending').map(c => pbomFactKey(c.nodeKey, c.featureKey))]
  const definitions = getSuperBomFeatures(model)
  const inapplicable = pbomFeatureTargets(model, nodes).filter(t => evaluateSuperBomApplicability(t.definition.applicability, pbomValueContext(values, t.nodeKey)) === 'inapplicable')
  occupied.push(...inapplicable.map(t => pbomFactKey(t.nodeKey, t.definition.key)))
  const snapshot: ExtractionSnapshot = { objects: [{ name: root.name }, ...nodes.filter(n => n.level !== 0).map(n => ({ owner: pbomNodeOwner(n), name: n.name }))],
    definitions, objectClasses: model.objectClasses, sources: extractionSources(root, nodes, model, root.superBomContentHash), occupied,
    modelHash: root.superBomContentHash, classificationPolicy: 'explicit_only' }
  const batches = planExtractionBatches(snapshot)
  const cells = batches.flatMap(b => b.objects.flatMap(o => b.definitions.map(f => ({ nodeKey: o.owner?.nodeKey, featureKey: f.key,
    hasSource: b.sources.some(s => extractionSourceSupports(s, o.owner?.nodeKey, f.key)) }))))
  const classificationRequired = definitions.some(f => f.ownerKind === 'object_class') ? nodes.filter(n => n.level !== 0 && !pbomNodeOwner(n).objectClassRef).map(n => ({ nodeKey: n.nodeKey, name: n.name })) : []
  return { batches, summary: { rootMissing: cells.filter(c => !c.nodeKey).length, componentMissing: cells.filter(c => c.nodeKey).length,
    referenceCount: pbomFeatureReferences(model, nodes, values).length, classificationRequired,
    noEvidence: cells.filter(c => !c.hasSource), batchCount: batches.filter(b => b.sources.length).length,
    mappingSummary: componentMappingWorkspace(model, nodes, root.superBomContentHash).summary,
    inapplicableCount: inapplicable.length, pendingCandidateCount: candidates.filter(c => c.status === 'pending').length } }
}
