import { createHash } from 'node:crypto'
import { In, type EntityManager } from 'typeorm'
import { checkEngineeringConstraint, type EngineeringConstraint } from '../../../domain/component-constraints'
import { compareStructure, describeStructure, structureSearchSchema, type StructureDescriptor, type structureEvidenceSchema } from '../../../domain/component-structure'
import type { z } from 'zod/v3'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import { PbomNodeEntity, PbomNodeFeatureEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'

export interface StructuralCandidate {
  node: PbomNodeEntity; root: PbomRootEntity; attributes: JsonObject; evidence: z.infer<typeof structureEvidenceSchema>; uncertain: boolean
}
export interface StructureRecallInput { target: StructureDescriptor; constraints: EngineeringConstraint[]; exclude?: { rootId: string; nodeKey: string } }
const manifest = (roots: PbomRootEntity[]) => createHash('sha256').update(JSON.stringify(roots.map(r => [r.id, r.revision, r.contentHash]).sort())).digest('hex')
export function chooseStructuralCandidates(candidates: StructuralCandidate[], limit = 20) {
  const sorted = [...candidates].sort((a,b) => Number(a.uncertain) - Number(b.uncertain) || b.evidence.score - a.evidence.score ||
    a.root.rootExternalKey.localeCompare(b.root.rootExternalKey) || a.node.nodeKey.localeCompare(b.node.nodeKey) || a.node.itemNumber.localeCompare(b.node.itemNumber))
  const materials = new Map<string, number>(), parents = new Map<string, number>(), result: StructuralCandidate[] = []
  for (const candidate of sorted) {
    const n = candidate.node, material = JSON.stringify([n.attributes['materialNamespace'], n.attributes['sourcePlant'], n.itemNumber, n.attributes['materialVersion']]), parent = `${n.rootId}:${n.parentNodeKey}`
    if ((materials.get(material) ?? 0) >= 4 || (parents.get(parent) ?? 0) >= 4) continue
    result.push(candidate); materials.set(material, (materials.get(material) ?? 0) + 1); parents.set(parent, (parents.get(parent) ?? 0) + 1)
    if (result.length === limit) break
  }
  return result
}

/** Complete scoped PBOM scan before top-K; independent of graph degree and graph publication order. */
export async function recallStructuralComponents(manager: EntityManager, scope: LifecycleScope, input: StructureRecallInput, budget = 100000) {
  const readRoots = () => manager.getRepository(PbomRootEntity).find({ where: scopedWhere<PbomRootEntity>(scope, { status: 'active' }), order: { rootExternalKey: 'ASC', id: 'ASC' }, take: 10001 })
  const roots = await readRoots(), allowed = roots.slice(0, 10000)
  const diagnostics = structureSearchSchema.parse({ version: 'structure-first-v1', complete: roots.length <= 10000, scanned: 0, roots: allowed.length, eligible: 0, rejected: 0, unknown: 0, returned: 0, pages: 0, budget, sourceFingerprint: manifest(roots), warnings: [] })
  const nodes: PbomNodeEntity[] = [], values = new Map<string, JsonObject>(); let cursor: string | undefined
  if (allowed.length) while (true) {
    const query = manager.getRepository(PbomNodeEntity).createQueryBuilder('n').where(scopedWhere<PbomNodeEntity>(scope, { rootId: In(allowed.map(r => r.id)) }))
    if (cursor) query.andWhere('n.id > :cursor', { cursor })
    const page = await query.orderBy('n.id', 'ASC').take(Math.min(500, budget - nodes.length) + 1).getMany()
    diagnostics.pages++
    const take = Math.min(500, budget - nodes.length), accepted = page.slice(0, take)
    nodes.push(...accepted)
    if (accepted.length) {
      const facts = await manager.getRepository(PbomNodeFeatureEntity).findBy(accepted.map(n => scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: n.rootId, nodeKey: n.nodeKey })))
      for (const fact of facts) { const key = `${fact.rootId}:${fact.nodeKey}`, attributes = values.get(key) ?? {}; attributes[fact.featureKey] = fact.normalizedValue; if (fact.unit) attributes[`${fact.featureKey}_unit`] = fact.unit; values.set(key, attributes) }
      cursor = accepted[accepted.length - 1].id
    }
    if (page.length <= take) break
    if (nodes.length >= budget) { diagnostics.complete = false; diagnostics.warnings.push('structure_scan_budget_exhausted'); break }
  }
  diagnostics.scanned = nodes.length
  const byRoot = new Map<string, PbomNodeEntity[]>()
  for (const node of nodes) { const list = byRoot.get(node.rootId) ?? []; list.push(node); byRoot.set(node.rootId, list) }
  let pool: StructuralCandidate[] = []
  for (const root of allowed) {
    const list = byRoot.get(root.id) ?? [], descriptors = describeStructure(list, root.productFamily)
    for (const node of list) {
      if (!node.parentNodeKey || input.exclude?.rootId === node.rootId && input.exclude.nodeKey === node.nodeKey) continue
      const descriptor = descriptors.get(node.nodeKey)!, comparison = compareStructure(input.target, descriptor), attributes = { ...node.attributes, ...values.get(`${root.id}:${node.nodeKey}`) }
      const checks = input.constraints.map(c => checkEngineeringConstraint(c, attributes))
      if (comparison.incompatible || checks.some(c => c.status === 'different')) { diagnostics.rejected++; continue }
      if (!comparison.score) continue
      const uncertain = comparison.unknown.length > 0 || checks.some(c => c.status === 'unknown')
      diagnostics.eligible++; if (uncertain) diagnostics.unknown++
      pool.push({ node, root, attributes, uncertain, evidence: { score: comparison.score, matched: comparison.matched, unknown: comparison.unknown,
        descriptor, rootId: root.id, nodeKey: node.nodeKey, revision: root.revision, contentHash: root.contentHash } })
    }
  }
  const current = await readRoots()
  if (manifest(current) !== diagnostics.sourceFingerprint) { diagnostics.complete = false; diagnostics.warnings.push('structure_sources_changed'); pool = [] }
  if (roots.length > 10000) diagnostics.warnings.push('structure_root_budget_exhausted')
  if (!input.target.materialClass && !input.target.role) { diagnostics.complete = false; diagnostics.warnings.push('structure_target_mapping_missing') }
  const candidates = chooseStructuralCandidates(pool)
  diagnostics.returned = candidates.length
  return { candidates, diagnostics }
}
