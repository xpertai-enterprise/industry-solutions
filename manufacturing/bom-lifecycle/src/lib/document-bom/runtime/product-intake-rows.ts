import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import type { EntityManager } from 'typeorm'
import type { DocumentActor, DocumentMutation } from './contracts'
import type { ProductIntakeRowState, ProductIntakeTaskState } from './product-identification-contracts'
import type { ProductRow } from './product-row-contracts'
import { DocumentBomSourceReadEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import type { DocumentBomStore } from './document-bom.store'
import { loadProductIdentification } from './product-identification-store'
import { productIntakeBatch } from './product-row-intake'

export function synchronizeIntakeRows(state: ProductIntakeTaskState, rows: ProductRow[], products: { id: string; input: { rawExtraction?: { rows: ProductRow[] } } }[]) {
  const current = state.rows ??= {}
  for (const row of rows) {
    if (current[row.rowId]?.sourceRevision === row.sourceRevision) continue
    const product = products.find(item => item.input.rawExtraction?.rows.some(item => item.rowId === row.rowId))
    current[row.rowId] = { sourceRevision: row.sourceRevision, status: product ? 'resolved' : 'pending', revision: 1,
      ...(product ? { productLineId: product.id } : {}) }
  }
  return current
}

export function assertIntakeRowWrite(row: ProductIntakeRowState, actor: DocumentActor, expectedRevision: number | undefined, active: boolean) {
  if (expectedRevision !== row.revision) throw new DomainRuleViolation('product_row_revision_conflict', 'This source row changed. Keep your correction and reload its current revision before saving.')
  if (actor.surface === 'agent') {
    if (row.status !== 'automatic' || row.executionOperationId !== actor.execution?.operationId)
      throw new DomainRuleViolation('product_row_not_owned', 'This row is no longer owned by the current automatic execution.')
  } else if (active && row.status !== 'review') {
    throw new DomainRuleViolation('product_row_automatic', 'Only rows handed to human review can be corrected while identification continues.')
  }
}

export function handoffIntakeRow(row: ProductIntakeRowState, executionOperationId: string, reason: string) {
  if (row.status !== 'automatic' || row.executionOperationId !== executionOperationId) return false
  row.status = 'review'
  row.reason = reason
  row.revision += 1
  delete row.executionOperationId
  return true
}

export function resolveIntakeRow(row: ProductIntakeRowState, productLineId: string) {
  row.status = 'resolved'
  row.productLineId = productLineId
  row.revision += 1
  delete row.executionOperationId
  delete row.reason
}

export async function intakeRowForWrite(manager: EntityManager, actor: DocumentActor, input: DocumentMutation, rows: ProductRow[]) {
  const repo = manager.getRepository(ProductIntakeTaskEntity)
  const task = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: input.caseId }))
  if (!task?.state.rows) {
    if (task?.status === 'running') throw new DomainRuleViolation('product_row_not_owned', 'Read the current intake batch before saving source rows.')
    if (input.expectedRowRevision !== undefined) throw new DomainRuleViolation('product_row_revision_conflict', 'The source row ledger is no longer current.')
    return null
  }
  const tracked = rows.flatMap(row => task.state.rows?.[row.rowId] ? [{ source: row, state: task.state.rows[row.rowId] }] : [])
  if (!tracked.length && input.expectedRowRevision === undefined && task.status !== 'running') return null
  if (tracked.length !== 1 || rows.length !== 1) throw new DomainRuleViolation('product_intake_single_row_required', 'Correct one server-issued source row at a time.')
  const row = tracked[0]
  if (row.source.sourceRevision !== row.state.sourceRevision) throw new DomainRuleViolation('product_scope_stale', 'The source revision changed.')
  assertIntakeRowWrite(row.state, actor, input.expectedRowRevision, task.status === 'running')
  return { row: row.state, save: () => repo.save(task) }
}

export async function claimIntakeBatch(store: DocumentBomStore, actor: DocumentActor, caseId: string, executionOperationId: string) {
  return store.dataSource.transaction(async manager => {
    const { documentCase } = await store.requireCase(manager, caseId, actor.scope, true)
    const repo = manager.getRepository(ProductIntakeTaskEntity)
    const task = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }))
    const scope = await loadProductIdentification(manager, actor.scope, documentCase)
    if (!task || task.status !== 'running' || task.state.executionOperationId !== executionOperationId)
      throw new DomainRuleViolation('product_intake_inactive', 'This identification execution is no longer active.')
    if (scope.summary.fingerprint !== task.state.fingerprint) throw new DomainRuleViolation('product_scope_stale', 'The source inventory changed.')
    const ledger = synchronizeIntakeRows(task.state, scope.rows, scope.products)
    const owned = scope.pending.filter(row => ledger[row.rowId].status === 'automatic' && ledger[row.rowId].executionOperationId === executionOperationId)
    const candidates = owned.length ? owned : scope.pending.filter(row => ledger[row.rowId].status === 'pending')
    const batch = productIntakeBatch({ ...scope, pending: scope.summary.nextAction === 'read_next_batch' ? candidates : [] }, caseId, executionOperationId)
    for (const selected of batch.rows) {
      const row = ledger[selected.rowId]
      if (row.status === 'pending') { row.status = 'automatic'; row.executionOperationId = executionOperationId; row.revision += 1 }
    }
    await repo.save(task)
    return { scope: { ...scope, rowStates: ledger }, batch, rowRevisions: Object.fromEntries(batch.rows.map(row => [row.rowId, ledger[row.rowId].revision])) }
  })
}

export async function handoffProductRow(store: DocumentBomStore, scope: LifecycleScope, caseId: string, executionOperationId: string,
  source: ProductRow, decision: { reason: string } | 'product_raw_snapshot_invalid') {
  return store.dataSource.transaction(async manager => {
    await store.requireCase(manager, caseId, scope, true)
    const repo = manager.getRepository(ProductIntakeTaskEntity)
    const task = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
    const row = task?.state.rows?.[source.rowId]
    if (!task || task.status !== 'running' || task.state.executionOperationId !== executionOperationId ||
      !row || row.sourceRevision !== source.sourceRevision || row.status !== 'automatic' || row.executionOperationId !== executionOperationId) return 'not_owned'
    // A field ambiguity requires a source check. A server-detected snapshot mismatch is unsafe to retry.
    if (typeof decision !== 'string' && !await manager.getRepository(DocumentBomSourceReadEntity).existsBy(
      scopedWhere<DocumentBomSourceReadEntity>(scope, { caseId, productScope: 'case', operationId: executionOperationId,
        sourceId: source.sourceId, sourceRevision: source.sourceRevision, chunkId: source.chunkId }))) return 'source_unread'
    handoffIntakeRow(row, executionOperationId, typeof decision === 'string' ? decision : decision.reason)
    await repo.save(task)
    return 'review'
  })
}
