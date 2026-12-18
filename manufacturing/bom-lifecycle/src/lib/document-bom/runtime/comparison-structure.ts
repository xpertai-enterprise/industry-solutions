import type { ComparisonSource } from './comparison-reader'
import type { ComponentSelectionService } from './component-selection.service'
import type { ComparisonNode, ComparisonPair, ComparisonStructure } from '../comparison-contracts'
import type { ObjectComparison } from '../../domain/pbom-object-comparison'
import type { EngineeringLine } from './engineering'
import { PbomRootEntity, PbomNodeEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { buildStructureTarget } from '../../domain/bom-structure-target'
import { structureText, type StructureDescriptor } from '../../domain/bom-structure'
import { comparisonValue, componentColumns, componentRow } from './comparison-matrix'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { componentStructureTarget } from './component-investigation'

const LIMIT = 80
export function occurrenceGraph(graph: ComparisonStructure['graph'], occurrence?: { rootId: string; nodeKey: string }): ComparisonStructure['graph'] {
  if (!graph || !occurrence) return undefined
  const paths = graph.evidencePaths?.filter(p => p.rootId === occurrence.rootId && p.nodeKey === occurrence.nodeKey) ?? []
  const anchors = new Set(paths.flatMap(p => p.entityId ? [p.entityId] : []))
  const relations = graph.relations.filter(r => anchors.has(r.source) || anchors.has(r.target))
  const ids = new Set([...anchors, ...relations.flatMap(r => [r.source,r.target])])
  return { ...graph, status: paths.length && paths.every(p => p.complete) ? graph.status : 'degraded', relations,
    entities: graph.entities.filter(e => ids.has(e.id)), evidencePaths: paths,
    sources: graph.sources.filter(s => relations.some(r => r.documentId === s.documentId || r.documentIds?.includes(s.documentId))),
    warnings: paths.length ? graph.warnings : [...graph.warnings,'candidate_graph_not_recorded'] }
}
export function componentContextDifferences(target: StructureDescriptor, candidate: StructureDescriptor): string[] {
  const differences: string[] = []
  if (target.parentClass && candidate.parentClass && target.parentClass !== candidate.parentClass) differences.push('parent_changed')
  if (target.position && candidate.position && target.position !== candidate.position) differences.push('position_changed')
  const roles = [...new Set([...Object.keys(target.siblingRoles),...Object.keys(candidate.siblingRoles)])]
  if (target.complete && candidate.complete && Object.keys(target.siblingRoles).length && Object.keys(candidate.siblingRoles).length
    && roles.some(role => (target.siblingRoles[role] ?? 0) !== (candidate.siblingRoles[role] ?? 0))) differences.push('structure_changed')
  return differences
}
export function addParameterDifferences(pairs: ComparisonPair[], rows: Pick<ObjectComparison,'nodeKey'|'ownerKind'|'featureKey'|'status'>[], nodes: ComparisonNode[]) {
  for (const row of rows) {
    if (row.status === 'matched') continue
    const key = row.nodeKey ?? (row.ownerKind === 'root' ? nodes.find(n => !n.parentKey)?.key : undefined)
    const pair = key ? pairs.find(p => p.candidate === key) : undefined
    if (!pair) continue
    const difference = `${row.status === 'value_mismatch' ? 'parameter_changed' : 'parameter_unknown'}:${row.featureKey}`
    if (!pair.differences.includes(difference)) pair.differences.push(difference)
  }
}
export function comparisonNode(line: EngineeringLine): ComparisonNode {
  return { key: line.key, parentKey: line.parentKey, name: line.name, materialNo: line.materialNo,
    quantity: line.quantity, unit: line.unit, role: structureText(line.attributes, 'componentRole') ?? '',
    materialClass: structureText(line.attributes, 'objectClassRef') ?? '', position: structureText(line.attributes, 'referenceDesignator') ?? '', features: [] }
}
/** Parent-first traversal keeps the bounded window interpretable, including disconnected data. */
export function structureWindow(nodes: ComparisonNode[], limit = LIMIT) {
  const byParent = new Map<string | null, ComparisonNode[]>(), known = new Set(nodes.map(n => n.key))
  for (const node of nodes) { const parent = node.parentKey && known.has(node.parentKey) ? node.parentKey : null; const bucket = byParent.get(parent) ?? []; bucket.push(node); byParent.set(parent,bucket) }
  const visited = new Set<string>(), result: ComparisonNode[] = []
  const visit = (node: ComparisonNode) => { if (visited.has(node.key) || result.length >= limit) return; visited.add(node.key); result.push(node); for (const child of byParent.get(node.key) ?? []) visit(child) }
  for (const root of byParent.get(null) ?? []) visit(root)
  for (const node of nodes) visit(node)
  return result
}
function contextNodes(nodes: ComparisonNode[], key?: string) {
  if (!key) return []
  const byKey = new Map(nodes.map(n => [n.key,n])), selected = byKey.get(key)
  if (!selected) return []
  const included = new Set([key]); let parent = selected.parentKey
  while (parent && byKey.has(parent) && !included.has(parent)) { included.add(parent); parent = byKey.get(parent)!.parentKey }
  for (const node of nodes) if (node.parentKey === key || (selected.parentKey && node.parentKey === selected.parentKey)) included.add(node.key)
  return nodes.filter(n => included.has(n.key))
}

export async function readComparisonStructure(source: ComparisonSource, selection: ComponentSelectionService | undefined, candidateId: string): Promise<ComparisonStructure> {
  const { actor, manager, model, observations, search, match, context } = source
  const warnings: string[] = []; let stale = source.stale
  const validateRoot = async (id: string, hash?: string, revision?: number) => {
    const root = await manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id }))
    const valid = Boolean(root && root.status === 'active' && hash && root.contentHash === hash && (!revision || root.revision === revision))
    if (!valid) { stale = true; warnings.push('pbom_version_changed') }
    return valid ? root : null
  }
  let targetNodes: ComparisonNode[] = [], candidateNodes: ComparisonNode[] = [], pairs: ComparisonPair[] = []
  let title = '', candidateTitle = '', structureScore: number | null = null, featureScore: number | null = null
  let graph: ComparisonStructure['graph'], mappingComplete = true
  if (!search) {
    const candidate = match.candidates.find(c => c.id === candidateId)
    if (!candidate) throw new DomainRuleViolation('comparison_candidate_missing', 'Candidate was not part of this search')
    title = `${candidate.code} ${candidate.version}`; candidateTitle = title
    structureScore = candidate.structureComparison?.score ?? null; featureScore = Math.round(candidate.score*10000)/100; graph = candidate.graphSearch
    const target = buildStructureTarget(model, observations)
    warnings.push(...target.warnings)
    targetNodes = target.nodes.map(n => ({ key: n.nodeKey, parentKey: n.parentNodeKey ?? null,
      name: model.nodes.find(m => m.nodeKey === n.nodeKey)?.description ?? n.nodeKey, materialNo: '', quantity: n.quantityUnknown ? null : n.quantity,
      unit: n.unit, role: structureText(n.attributes,'componentRole') ?? '', materialClass: structureText(n.attributes,'objectClassRef') ?? '',
      position: structureText(n.attributes,'referenceDesignator') ?? '', features: [] }))
    for (const node of targetNodes) for (const f of getSuperBomFeatures(model).filter(f => f.ownerKind === 'structure_node' ? f.ownerRef === node.key : f.ownerKind === 'root' && !node.parentKey)) {
      const value = observations.find(o => o.featureKey === f.key)
      if (value) node.features.push({ name: f.name, value: comparisonValue(value.value) ?? '', unit: value.unit ?? '' })
    }
    candidateNodes = (candidate.snapshot?.lines ?? []).map(comparisonNode)
    for (const row of candidate.objectComparisons ?? []) {
      const node = candidateNodes.find(n => row.nodeKey ? n.key === row.nodeKey : row.ownerKind === 'root' && !n.parentKey)
      if (node) node.features.push({ name: row.featureName, value: row.referenceValue ?? '', unit: row.referenceUnit ?? '' })
    }
    await validateRoot(candidate.id, candidate.snapshot?.rootContentHash, candidate.snapshot?.rootRevision)
    mappingComplete = Boolean(candidate.structureComparison && !candidate.structureComparison.detailsTruncated)
    pairs = (candidate.structureComparison?.mappings ?? []).map(m => ({ key: `target:${m.target}`, ...m }))
    const mappedTargets = new Set(pairs.map(p => p.target)), mappedCandidates = new Set(pairs.map(p => p.candidate))
    for (const n of targetNodes) if (!mappedTargets.has(n.key)) pairs.push({ key: `target:${n.key}`, target: n.key, candidate: null, status: 'ambiguous', differences: ['mapping_unavailable'] })
    for (const n of candidateNodes) if (!mappedCandidates.has(n.key)) pairs.push({ key: `candidate:${n.key}`, target: null, candidate: n.key,
      status: mappingComplete ? 'extra' : 'ambiguous', differences: [mappingComplete ? 'node_extra' : 'mapping_unavailable'] })
    addParameterDifferences(pairs,candidate.objectComparisons ?? [],candidateNodes)
    if (!mappingComplete) warnings.push('mapping_incomplete')
  } else {
    const candidate = search.selectionId && selection ? await selection.candidate(manager, actor.scope, search.selectionId, candidateId) : search.candidates.find(c => c.id === candidateId)
    if (!candidate) throw new DomainRuleViolation('comparison_candidate_missing', 'Candidate was not part of this search')
    title = `${candidate.materialNo} ${candidate.materialIdentity?.version ?? ''}`; candidateTitle = title
    structureScore = candidate.structureEvidence?.score ?? null
    featureScore = componentRow(candidate, search, componentColumns(model, search)).featureScore
    let targetKey = search.originalComponent?.nodeKey ?? search.request.targetNodeKey
    const originalNodes = match.lines.filter(n => n.status === 'active').map(comparisonNode)
    const task = search.investigations?.length === 1 ? search.investigations[0] : undefined
    if (!search.originalComponent && task?.ownerKind === 'structure_node') {
      const planned = model.nodes.find(n => n.nodeKey === task.ownerRef)
      const parent = match.lines.find(n => (n.attributes['superBomNodeKey'] ?? n.key) === planned?.parentNodeKey)
      if (planned && parent) {
        targetKey = `planned:${planned.nodeKey}`
        originalNodes.push({ key: targetKey, parentKey: parent.key, name: planned.description, materialNo: '', quantity: null,
          unit: planned.unit, role: planned.componentRoleRef ?? '', materialClass: planned.objectClassRef ?? '', position: '', features: [] })
      } else targetKey = undefined
    }
    targetNodes = contextNodes(originalNodes, targetKey)
    const targetNode = targetNodes.find(n => n.key === targetKey)
    if (targetNode) targetNode.features = componentColumns(model,search).map(c => ({ name: c.name, value: c.target ?? '', unit: c.unit }))
    const occurrence = candidate.structureEvidence ?? candidate.occurrence
    graph = occurrenceGraph(search.graphSearch,occurrence)
    if (candidate.source === 'reference' && candidate.occurrence?.rootId === match.selectedRootId) {
      candidateNodes = contextNodes(match.lines.map(comparisonNode), candidate.occurrence.nodeKey)
      if (match.selectedRootId) await validateRoot(match.selectedRootId, match.rootContentHash ?? undefined)
    } else if (occurrence) {
      const root = await validateRoot(occurrence.rootId, occurrence.contentHash, occurrence.revision)
      if (root) {
        const nodes = await manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(actor.scope, { rootId: root.id }), order: { sortIndex: 'ASC', nodeKey: 'ASC' }, take: 10001 })
        if (nodes.length <= 10000) candidateNodes = contextNodes(nodes.map(n => comparisonNode({ key: n.nodeKey, parentKey: n.parentNodeKey ?? null, materialNo: n.itemNumber, name: n.name,
          quantity: n.quantity, unit: n.unit, attributes: { ...n.attributes, ...(n.referenceDesignator ? { referenceDesignator: n.referenceDesignator } : {}) }, status: 'active', change: 'unchanged', materialStatus: 'formal' })), occurrence.nodeKey)
        else warnings.push('structure_window_exceeded')
        candidateTitle = `${root.itemNumber} ${root.version} / ${candidate.materialNo}`
        if (!await validateRoot(root.id,occurrence.contentHash,occurrence.revision)) candidateNodes = []
      }
    }
    const candidateNode = candidateNodes.find(n => n.key === occurrence?.nodeKey)
    if (candidateNode) candidateNode.features = candidate.checks.filter(c => c.key !== 'selection_evidence').map(c => ({ name: c.key, value: comparisonValue(c.actual) ?? '', unit: structureText(candidate.attributes, `${c.key}_unit`) ?? '' }))
    if (targetNode && candidateNode) {
      const descriptor = componentStructureTarget(model,search.investigations ?? [],match.lines,search.originalComponent?.nodeKey ?? search.request.targetNodeKey,context.familyId)
      const saved = candidate.structureEvidence
      const mapped = Boolean(saved?.matched.some(k=>k==='materialClass'||k==='role') || (candidate.source === 'reference' && candidate.occurrence?.nodeKey === targetKey))
      const differences = [...(saved?.unknown ?? []), ...candidate.checks.filter(c => c.status !== 'matched').map(c => `${c.status === 'unknown' ? 'parameter_unknown' : 'parameter_changed'}:${c.key}`)]
      if (saved) differences.push(...componentContextDifferences(descriptor,saved.descriptor))
      if (!mapped) differences.push('mapping_unavailable')
      pairs.push({ key: 'component', target: targetNode.key, candidate: candidateNode.key, status: mapped ? 'aligned' : 'ambiguous', differences })
      // Ancestor correspondence is not persisted by component recall. Keep it explicitly unknown.
      warnings.push('ancestor_mapping_unverified')
    }
    if (!candidateNodes.length) { warnings.push('structure_unavailable'); mappingComplete = false }
    if (selection && candidate.materialIdentity) { try { await selection.assertCurrent(manager,actor.scope,candidate) } catch { stale = true; warnings.push('catalog_version_changed') } }
    for (const node of targetNodes) if (!pairs.some(p => p.target === node.key)) pairs.push({ key: `target:${node.key}`, target: node.key, candidate: null, status: 'ambiguous', differences: ['context_only'] })
    for (const node of candidateNodes) if (!pairs.some(p => p.candidate === node.key)) pairs.push({ key: `candidate:${node.key}`, target: null, candidate: node.key, status: 'ambiguous', differences: ['context_only'] })
  }
  const targets = structureWindow(targetNodes), candidates = structureWindow(candidateNodes)
  const targetKeys = new Set(targets.map(n => n.key)), candidateKeys = new Set(candidates.map(n => n.key))
  return { version: 'candidate-structure-v1', title, targetTitle: `${context.version}`, candidateTitle,
    targetNodes: targets, candidateNodes: candidates, pairs: pairs.filter(p => p.target ? targetKeys.has(p.target) : Boolean(p.candidate && candidateKeys.has(p.candidate))),
    targetTotal: targetNodes.length, candidateTotal: candidateNodes.length, complete: targets.length === targetNodes.length && candidates.length === candidateNodes.length && mappingComplete,
    stale, warnings: [...new Set(warnings)], featureScore, structureScore, graph }
}
