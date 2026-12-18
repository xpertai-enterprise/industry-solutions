import { In } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { findDocumentBlueprint, documentStudioKinds } from '../blueprints'
import { text, type DocumentBomKind } from '../contracts'
import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentBomStore } from './document-bom.store'
import { LifecycleCaseProductEntity } from './document-bom.entities'
import { compareLineNo } from './product-identification'
import { studioBootstrapSchema } from './studio-bootstrap-contract'
import { phaseTab } from './studio-phase'
import { documentCaseProgress } from './case-progress'

export async function readStudioBootstrap(store: DocumentBomStore, scope: LifecycleScope, kind: DocumentBomKind, caseId: string, page = 1, productLineId?: string) {
  const manager = store.dataSource.manager
  const { caseEntity, documentCase } = await store.requireCase(manager, caseId, scope)
  if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding document Studio')
  const [states, sources] = await Promise.all([
    manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId }), select: { id: true, phase: true, lineNo: true } }),
    manager.getRepository(LifecycleSourceDocumentEntity).find({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }),
      select: { id: true, name: true, status: true }, order: { createdAt: 'ASC' }
    })
  ])
  const compare = (a: Pick<LifecycleCaseProductEntity, 'lineNo' | 'id'>, b: Pick<LifecycleCaseProductEntity, 'lineNo' | 'id'>) => compareLineNo(a.lineNo, b.lineNo) || a.lineNo.localeCompare(b.lineNo) || a.id.localeCompare(b.id)
  states.sort(compare)
  const selectedIndex = productLineId ? states.findIndex(product => product.id === productLineId) : -1
  if (selectedIndex >= 0) page = Math.floor(selectedIndex / 20) + 1
  const ids = states.slice((page - 1) * 20, page * 20).map(product => product.id)
  const products = ids.length ? await manager.getRepository(LifecycleCaseProductEntity).find({
    where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId, id: In(ids) }),
    select: { id: true, lineNo: true, input: true, phase: true, revision: true }, take: 20
  }) : []
  products.sort(compare)
  const progress = documentCaseProgress(documentCase, states, sources.length)
  return studioBootstrapSchema.parse({
    page, pageSize: 20, total: states.length,
    mode: 'live', blueprint: { ...findDocumentBlueprint(caseEntity.flowTemplateKey, caseEntity.flowTemplateVersion)!, releaseStage: 'active' },
    case: { id: caseId, caseNo: caseEntity.caseNo, title: text(caseEntity.title, caseEntity.title), revision: documentCase.revision, status: progress.status, progress },
    products: products.map(product => ({ id: product.id, lineNo: product.lineNo, name: text(product.input.name, product.input.name), model: product.input.model, phase: product.phase, revision: product.revision, nextTab: documentCase.productsConfirmed ? phaseTab[product.phase] : 'products' })),
    sources: sources.map(({ id, name, status }) => ({ id, name, status }))
  })
}
