import type { DocumentBomStore } from './document-bom.store'
import type { DocumentActor } from './contracts'
import type { DocumentBomKind } from '../contracts'
import { documentStudioKinds } from '../blueprints'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { engineeringContextSchema, engineeringFeaturesSchema, engineeringMatchSchema } from './engineering'
import { superBomModelSchema } from '../../domain/super-bom-model'
import { componentSearchRecordSchema } from './component-change-contracts'
import { PbomRootEntity } from '../../infrastructure/entities'
import type { ComparisonQuery, ComparisonMatrix } from '../comparison-contracts'
import type { ComponentSelectionService } from './component-selection.service'
import { referenceColumns, referenceRow, componentColumns, componentRow, originalRow } from './comparison-matrix'
import { readComparisonStructure } from './comparison-structure'

/** Resolve frozen inputs through artifact ownership, never through client-supplied model data. */
export async function loadComparison(store: DocumentBomStore, actor: DocumentActor, kind: DocumentBomKind, query: ComparisonQuery) {
  const manager = store.dataSource.manager
  const { documentCase } = await store.requireCase(manager, query.caseId, actor.scope)
  if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding Studio')
  const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: query.productLineId, caseId: query.caseId }))
  if (!product) throw new DomainRuleViolation('product_line_not_found', 'Product was not found')
  const artifact = async (id?: string) => {
    const result = id ? await manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id, caseId: query.caseId, productLineId: product.id })) : null
    if (!result) throw new DomainRuleViolation('comparison_source_missing', 'The recorded comparison source is unavailable')
    return result
  }
  const anchor = await artifact(query.mode === 'component' ? query.searchId : product.artifacts.matchSearch ?? product.artifacts.match)
  if (query.mode === 'component' ? anchor.kind !== 'component_search' : !['match', 'match_search'].includes(anchor.kind)) throw new DomainRuleViolation('comparison_source_invalid', 'Invalid comparison source')
  const search = query.mode === 'component' ? { ...componentSearchRecordSchema.parse(anchor.payload), id: anchor.id } : undefined
  const contextArtifact = await artifact(anchor.inputArtifacts.context)
  if (contextArtifact.kind !== 'context') throw new DomainRuleViolation('comparison_source_invalid', 'Invalid model source')
  const context = engineeringContextSchema.parse(contextArtifact.payload), model = superBomModelSchema.parse(context.model)
  const featureArtifact = await artifact(search?.featuresId ?? anchor.inputArtifacts.features)
  if (featureArtifact.kind !== 'features') throw new DomainRuleViolation('comparison_source_invalid', 'Invalid feature source')
  const observations = engineeringFeaturesSchema.parse(featureArtifact.payload).observations
  const matchArtifact = search ? await artifact(search.matchId) : anchor
  const match = engineeringMatchSchema.parse(matchArtifact.payload)
  let stale = product.artifacts.features !== featureArtifact.id || product.artifacts.context !== contextArtifact.id || Boolean(search && product.artifacts.match !== search.matchId)
  if (search && match.selectedRootId) {
    const current = await manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id: match.selectedRootId }))
    stale ||= !current || current.status !== 'active' || !match.rootContentHash || current.contentHash !== match.rootContentHash
  }
  return { manager, actor, product, anchor, context, model, observations, match, search, stale }
}
export type ComparisonSource = Awaited<ReturnType<typeof loadComparison>>

export async function readCandidateComparison(store: DocumentBomStore, selection: ComponentSelectionService | undefined, actor: DocumentActor, kind: DocumentBomKind,
  query: ComparisonQuery, page: number, candidateId?: string) {
  const source = await loadComparison(store, actor, kind, query)
  const { manager, model, observations, search, match, product, context } = source
  if (candidateId) return readComparisonStructure(source, selection, candidateId)
  const pageSize = 20
  const base = { version: 'candidate-comparison-v1' as const, mode: query.mode, targetName: product.input.name,
    context: context.version, page, pageSize, stale: source.stale, warnings: source.stale ? ['comparison_stale'] : [] }
  if (search) {
    const result = search.selectionId && selection ? await selection.page(manager, actor.scope, search.selectionId, (page-1)*pageSize, pageSize)
      : { items: search.candidates.slice((page-1)*pageSize, page*pageSize), total: search.candidates.length }
    const columns = componentColumns(model, search)
    if (selection && search.materialDecision?.coverage.length) {
      try { await selection.catalog.assertCurrent(manager,actor.scope,search.materialDecision.coverage) } catch { base.stale = true; base.warnings.push('catalog_version_changed') }
    }
    for (const candidate of result.items) {
      const occurrence = candidate.structureEvidence ?? candidate.occurrence
      if (!occurrence) continue
      const root = await manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id: occurrence.rootId }))
      if (!root || root.status !== 'active' || !occurrence.contentHash || root.contentHash !== occurrence.contentHash || (occurrence.revision && root.revision !== occurrence.revision)) {
        base.stale = true
        if (!base.warnings.includes('pbom_version_changed')) base.warnings.push('pbom_version_changed')
      }
    }
    return { ...base, columns, rows: result.items.map(c => componentRow(c, search, columns)), baseline: originalRow(search, columns),
      total: result.total, scanned: search.materialDecision?.evaluated ?? null, complete: search.materialDecision?.complete ?? false, ordering: 'selection' } satisfies ComparisonMatrix
  }
  const columns = referenceColumns(model, observations)
  const roots = await Promise.all(match.candidates.slice((page-1)*pageSize, page*pageSize).map(async c => {
    const root = await manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(actor.scope, { id: c.id }))
    return Boolean(!root || root.status !== 'active' || root.contentHash !== c.snapshot?.rootContentHash || (c.snapshot?.rootRevision && root.revision !== c.snapshot.rootRevision))
  }))
  return { ...base, stale: base.stale || roots.some(Boolean), columns, rows: match.candidates.slice((page-1)*pageSize, page*pageSize).map(c => referenceRow(c, columns)),
    total: match.candidates.length, scanned: match.retrieval?.scanned ?? null, complete: match.retrieval?.complete ?? false, ordering: 'reference', orderingVersion: match.algorithm } satisfies ComparisonMatrix
}
