import { In } from 'typeorm'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { sourceScanPage, SCAN_BATCH_SIZE, SCAN_RUN_BATCHES } from './source-scan-page'
import { documentPayload } from './document-bom.store'
import { z } from 'zod/v3'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomArtifactEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { assertDocumentAuthority, type DocumentBomStore } from './document-bom.store'
import type { DocumentActor } from './contracts'
import { readSourceCoverage, sourceCoverageScopeHash } from './source-coverage'

export const requirementDiscoveryQuery = z.object({
  caseId: z.string().uuid(), productLineId: z.string().uuid(),
  limit: z.number().int().min(1).max(20).default(SCAN_BATCH_SIZE)
}).strict()

/** A bounded work list, independent of feature keys. Reading it never marks clauses reviewed. */
export async function requirementDiscoveryPage(store: DocumentBomStore, actor: DocumentActor, raw: z.input<typeof requirementDiscoveryQuery>) {
  assertDocumentAuthority(actor, 'review_source_chunk')
  const input = requirementDiscoveryQuery.parse(raw)
  if (actor.surface !== 'agent' || actor.execution?.nodeKey !== 'product-features' || actor.execution.caseId !== input.caseId || actor.execution.productLineId !== input.productLineId) throw new DomainRuleViolation('document_execution_scope_mismatch', 'Run requirement discovery for the current product extraction task')
  return store.dataSource.transaction(async manager => {
    const { caseEntity, documentCase } = await store.requireCase(manager, input.caseId, actor.scope, true)
    const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: input.productLineId, caseId: input.caseId }))
    if (!documentCase.productsConfirmed || !product?.artifacts.context || product.phase !== 'features_draft') throw new DomainRuleViolation('document_node_not_ready', 'Select a confirmed product with an editable feature context')
    const state = await readSourceCoverage({ manager, caseEntity, documentCase, product, actor })
    const tx = { manager, caseEntity, documentCase, product, actor }
    const scopeHash = sourceCoverageScopeHash(product)
    const batches = await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'source_coverage' }) })
    const used = batches.filter(a => a.payload['type'] === 'source_scan_batch' && a.payload['scopeHash'] === scopeHash && a.payload['operationId'] === actor.execution!.operationId).length
    const budgetReached = used >= SCAN_RUN_BATCHES
    const snapshots = await manager.getRepository(DocumentBomSourceSnapshotEntity).find({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId: product.caseId, sourceId: In([...new Set(product.input.sourceReferences.map(r => r.sourceId))]) }) })
    const page = sourceScanPage(product, budgetReached ? [] : state.pending, snapshots, input.limit)
    const gaps = await manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id }) })
    const items = page.items.map(item => {
      const matches = (e: { sourceId: string; sourceRevision: string; chunkId: string }) => e.sourceId === item.sourceId && e.sourceRevision === item.sourceRevision && e.chunkId === item.chunkId
      return { ...item, hasSavedRequirements: product.observations.some(o => o.evidence.some(matches)) || product.changeIntents.some(i => i.evidence.some(matches)) || gaps.some(g => g.input.evidence.some(matches)) }
    })
    if (page.items.length) {
      await manager.getRepository(DocumentBomSourceReadEntity).createQueryBuilder().insert().values(page.items.map(item => ({ ...scopedColumns(actor.scope), caseId: product.caseId, productScope: product.id, operationId: actor.execution!.operationId, sourceId: item.sourceId, sourceRevision: item.sourceRevision, chunkId: item.chunkId }))).orIgnore().execute()
      await store.artifact(tx, 'source_coverage', documentPayload({ type: 'source_scan_batch', scopeHash, operationId: actor.execution!.operationId, chunks: page.items.map(({ sourceId, sourceRevision, chunkId }) => ({ sourceId, sourceRevision, chunkId })) }))
    }
    const status = !state.pending.length && !state.unavailableSourceIds.length ? 'scan_complete' : budgetReached ? 'run_budget_reached' : items.length ? 'scan_pending' : state.unavailableSourceIds.length ? 'source_unavailable' : 'scan_blocked'
    return { productLineId: product.id, contextId: product.artifacts.context, revision: product.revision,
      status,
      total: state.total, reviewed: state.reviewed, remaining: state.pending.length, unavailableSourceIds: state.unavailableSourceIds,
      ...page, items, hasMore: state.pending.length > page.items.length, remainingBatches: Math.max(0, SCAN_RUN_BATCHES - used - Number(page.items.length > 0)),
      nextAction: status === 'scan_complete' ? 'All assigned chunks are reviewed. Call finish_extraction; scanning is not human approval.' : status === 'source_unavailable' || status === 'scan_blocked' ? 'End this run with partial progress and report blocked/unavailable sources. Do not retry unchanged input or certify incomplete source text.' : budgetReached ? 'End this run with partial progress. Start a new scan execution to continue from persisted coverage. Do not retry this page or declare completion.' : 'Read ALL returned text and its chunk-bound evidenceRefs. Submit one review_source_chunk call with results[] for the batch: coverage plus gaps per chunk. No separate text/refs paging is needed. Save only applicable requirements, never invent values. Correct only failed items. Then request the next batch. Empty items with blocked/unavailable chunks is incomplete. At scan_complete call finish_extraction; completion is not approval.' }
  })
}
