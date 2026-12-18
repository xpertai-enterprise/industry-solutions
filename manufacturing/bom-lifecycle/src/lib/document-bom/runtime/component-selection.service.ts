import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import { MaterialCatalogService } from '../../application/capabilities/master-data/material-catalog.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { checkEngineeringConstraint, type EngineeringConstraint } from '../../domain/component-constraints'
import type { LifecycleScope } from '../../domain/types'
import type { CatalogMaterialRecord, CatalogSearchQuery } from '../../domain/material-catalog'
import { ComponentSelectionCandidateEntity } from '../../infrastructure/entities/material-catalog.entities'
import type { ComponentCandidate } from './component-change-contracts'
import { materialDecisionSchema } from './component-change-contracts'
import type { ComponentInvestigation } from './component-investigation'
import { DomainRuleViolation } from '../../domain/errors'

export function evaluateSelectionCandidate(candidate: Omit<ComponentCandidate, 'checks' | 'status'>, constraints: EngineeringConstraint[], issues: string[] = []): ComponentCandidate {
  const checks: ComponentCandidate['checks'] = constraints.map(c => checkEngineeringConstraint(c, candidate.attributes))
  for (const issue of issues) checks.push({ key: 'selection_evidence', expected: 'verified', actual: null, status: 'unknown', reason: issue })
  return { ...candidate, checks, status: checks.some(c => c.status === 'different') ? 'incompatible'
    : !checks.length || checks.some(c => c.status === 'unknown') ? 'needs_verification' : 'compatible' }
}
export function catalogCandidate(m: CatalogMaterialRecord): Omit<ComponentCandidate, 'checks' | 'status'> {
  return { id: `catalog:${m.id}`, source: 'material_master', materialNo: m.materialNo, name: m.name, unit: m.unit,
    attributes: Object.fromEntries([...m.features.flatMap(f => [[f.key, f.value], ...(f.unit ? [[`${f.key}_unit`, f.unit]] : [])]), ['objectClassRef', m.materialClass], ['componentRoles', m.componentRoles]]),
    materialIdentity: { itemId: m.id, snapshotId: m.snapshotId, contentHash: m.contentHash, namespace: m.namespace, plant: m.plant, version: m.version, materialClass: m.materialClass }, retrieval: ['material_master'] }
}

@Injectable()
export class ComponentSelectionService {
  constructor(readonly catalog: MaterialCatalogService) {}

  async evaluate(manager: EntityManager, scope: LifecycleScope, input: { investigations: ComponentInvestigation[]; constraints: EngineeringConstraint[];
    candidates: Omit<ComponentCandidate, 'checks' | 'status'>[]; targetNodeKey?: string; search: string; limit: number; preferredTarget?: string }) {
    const selectionId = randomUUID(), repository = manager.getRepository(ComponentSelectionCandidateEntity)
    const investigations = input.investigations
    const issues = [...new Set(investigations.flatMap(t => t.unresolved))]
    if (!investigations.length) issues.push('component_mapping_missing')
    if (investigations.length > 1) issues.push('component_task_ambiguous')
    const task = investigations.length === 1 ? investigations[0] : undefined
    if (task?.nodeKeys.length && (!input.targetNodeKey || !task.nodeKeys.includes(input.targetNodeKey))) issues.push('component_instance_unresolved')
    const query: CatalogSearchQuery = { ...task?.catalogScope, limit: 250 }
    const constraints: EngineeringConstraint[] = [...input.constraints, ...(query.materialClass ? [{ key: 'objectClassRef', value: query.materialClass, operator: 'equals' as const, source: 'assignment' as const, sourceRef: task!.id, required: true }] : [])]
    let ordinal = 0
    const search = input.search.trim().normalize('NFKC').toLocaleLowerCase()
    const exactRecall = new Set<string>()
    const rank = (c: ComponentCandidate) => ({ compatible: 0, needs_verification: 100000, incompatible: 200000 }[c.status])
      + 1000 * (c.source === 'reference' && c.occurrence?.nodeKey === input.targetNodeKey ? 0 : c.source === 'material_master' ? c.materialNo === input.preferredTarget ? 1 : c.structureEvidence ? 2 : exactRecall.has(c.id) ? 3 : 4 : 5)
      + (100 - (c.structureEvidence?.score ?? 0))
    const persist = async (candidates: ComponentCandidate[]) => {
      if (!candidates.length) return
      await repository.save(candidates.map(candidate => repository.create({ ...scopedColumns(scope), selectionId,
        candidateId: candidate.id, ordinal: ordinal++, rank: rank(candidate), candidate })), { chunk: 250 })
    }
    const local = input.candidates.filter(c => c.source !== 'material_master').map(c => {
      const original = c.source === 'reference' && c.occurrence?.nodeKey === input.targetNodeKey
      // A PBOM occurrence proves its installed use, not a current selectable catalog identity.
      // Other occurrences remain recall evidence; selectable replacements come from the catalog scan.
      return evaluateSelectionCandidate(c, constraints, [...issues, ...(!original && !c.materialIdentity ? ['catalog_identity_unverified'] : [])])
    })
    await persist(local)
    const decision = materialDecisionSchema.parse({ status: 'needs_verification', reasons: [], evaluated: 0, total: 0, compatible: 0, unknown: 0, complete: false, coverage: [] })
    let offset = 0, signature: string | undefined, changed = false, ended = false
    // The structured scan is independent of vector/keyword recall and of the model's top-K display limit.
    do {
      const page = await this.catalog.searchWithManager(manager, { ...query, offset }, scope)
      const current = JSON.stringify(page.coverage.map(c => [c.snapshotId, c.contentHash]))
      if (signature && signature !== current) { changed = true; break }
      signature = current; decision.coverage = page.coverage; decision.total = page.total
      decision.complete = page.complete; decision.reasons = page.reasons
      const evaluated = page.items.map(m => {
        if ([m.materialNo, m.name, ...m.aliases].some(v => v.normalize('NFKC').toLocaleLowerCase() === search)) exactRecall.add(`catalog:${m.id}`)
        const c = evaluateSelectionCandidate(catalogCandidate(m), constraints, [...issues, ...page.reasons.filter(reason => ['catalog_scope_unresolved', 'catalog_expired'].includes(reason))])
        const occurrence = input.candidates.filter(candidate => candidate.structureEvidence && candidate.materialNo === m.materialNo &&
          candidate.attributes['materialNamespace'] === m.namespace && candidate.attributes['sourcePlant'] === m.plant && candidate.attributes['materialVersion'] === m.version)
          .sort((a,b) => (b.structureEvidence?.score ?? 0) - (a.structureEvidence?.score ?? 0))[0]
        if (occurrence) { c.structureEvidence = occurrence.structureEvidence; c.retrieval?.push('structure'); if (occurrence.retrieval?.includes('graph')) c.retrieval?.push('graph') }
        if (input.preferredTarget === m.materialNo) c.retrieval?.push('policy')
        if (task?.catalogScope?.componentRole && !m.componentRoles.includes(task.catalogScope.componentRole)) {
          c.checks.push({ key: 'componentRole', expected: task.catalogScope.componentRole, actual: m.componentRoles, status: m.componentRoles.length ? 'different' : 'unknown', reason: 'role_applicability' })
          c.status = m.componentRoles.length || c.status === 'incompatible' ? 'incompatible' : 'needs_verification'
        }
        decision.evaluated++; if (c.status === 'compatible') decision.compatible++; if (c.status === 'needs_verification') decision.unknown++
        return c
      })
      await persist(evaluated)
      ended = page.nextOffset === null
      if (ended) break
      if (!page.items.length || page.nextOffset! <= offset) { changed = true; break }
      offset = page.nextOffset!
    } while (decision.evaluated < 100000)
    if (changed || !ended || decision.evaluated !== decision.total) { decision.complete = false; decision.reasons.push('catalog_scan_incomplete') }
    let stale = changed
    try { await this.catalog.assertCurrent(manager, scope, decision.coverage) } catch { stale = true; decision.complete = false; decision.reasons.push('catalog_snapshot_stale') }
    decision.reasons.push(...issues)
    const reusable = local.some(c => c.source === 'reference' && c.occurrence?.nodeKey === input.targetNodeKey && c.status === 'compatible')
    if (!stale && (decision.compatible || reusable)) decision.status = 'existing_material_available'
    else if (decision.complete && !decision.unknown && !issues.length && input.constraints.length && !local.some(c => c.status !== 'incompatible')) decision.status = 'new_code_required'
    if (decision.unknown) decision.reasons.push('candidate_parameters_unknown')
    if (local.some(c => c.status === 'needs_verification')) decision.reasons.push('baseline_candidate_unverified')
    if (!input.constraints.length) decision.reasons.push('requirements_unresolved')
    decision.reasons = [...new Set(decision.reasons)]
    const candidates = (await repository.find({ where: scopedWhere<ComponentSelectionCandidateEntity>(scope, { selectionId }), order: { rank: 'ASC', ordinal: 'ASC' }, take: input.limit })).map(r => r.candidate)
    return { schemaVersion: 2 as const, selectionId, investigations, constraints, materialDecision: decision, candidates }
  }

  async candidate(manager: EntityManager, scope: LifecycleScope, selectionId: string, candidateId: string) {
    return (await manager.getRepository(ComponentSelectionCandidateEntity).findOneBy(scopedWhere<ComponentSelectionCandidateEntity>(scope, { selectionId, candidateId })))?.candidate
  }
  async page(manager: EntityManager, scope: LifecycleScope, selectionId: string, offset = 0, limit = 50) {
    const [rows, total] = await manager.getRepository(ComponentSelectionCandidateEntity).findAndCount({ where: scopedWhere<ComponentSelectionCandidateEntity>(scope, { selectionId }), order: { rank: 'ASC', ordinal: 'ASC' }, skip: Math.max(0, offset), take: Math.min(100, Math.max(1, limit)) })
    return { items: rows.map(r => r.candidate), total }
  }
  async assertCurrent(manager: EntityManager, scope: LifecycleScope, candidate?: ComponentCandidate) {
    if (candidate?.materialIdentity) await this.catalog.assertCurrent(manager, scope, [candidate.materialIdentity])
    else if (candidate?.source === 'material_master') throw new DomainRuleViolation('component_legacy_master_unverified', 'Re-evaluate the material against the published catalog')
  }
}
