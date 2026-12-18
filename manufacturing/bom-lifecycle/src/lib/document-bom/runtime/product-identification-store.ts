import type { EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { compareLineNo, identifyProductScope } from './product-identification'

/** Shared by reads, execution supervision and the locked confirmation transaction. */
export async function loadProductIdentification(manager: EntityManager, scope: LifecycleScope, document: DocumentBomCaseEntity, products?: LifecycleCaseProductEntity[]) {
  const where = scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId: document.caseId })
  const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({ where, order: { createdAt: 'ASC', id: 'ASC' } })
  const snapshots = await manager.getRepository(DocumentBomSourceSnapshotEntity).find({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(scope, { caseId: document.caseId }) })
  const manifest = products ?? await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: document.caseId }) })
  if (!products) manifest.sort((a, b) => compareLineNo(a.lineNo, b.lineNo) || a.lineNo.localeCompare(b.lineNo) || a.id.localeCompare(b.id))
  const intake = await manager.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: document.caseId }))
  return identifyProductScope({ kind: document.kind, scopeReview: document.productScopeReview, products: manifest,
    rowStates: intake?.state.rows,
    sources: sources.map(source => ({ id: source.id, name: source.name, sourceType: source.sourceType, status: source.status, revision: source.snapshotRevision ?? undefined,
      chunks: snapshots.find(s => s.sourceId === source.id && s.sourceRevision === source.snapshotRevision)?.snapshot.chunks ?? [] })) })
}
