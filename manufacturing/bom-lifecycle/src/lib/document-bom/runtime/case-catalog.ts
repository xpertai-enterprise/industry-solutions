import { In, type DataSource } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { FLOW_TEMPLATES } from '../../domain/flow/templates'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { documentStudioKinds } from '../blueprints'
import { text, type DocumentBomKind } from '../contracts'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { documentCaseProgress } from './case-progress'

/** The same catalog feeds the empty entry screen and the selected Case toolbar. */
export async function loadDocumentCaseCatalog(dataSource: DataSource, scope: LifecycleScope, kind: DocumentBomKind, selectedCaseId?: string, availableCaseIds?: string[]) {
  if (availableCaseIds?.length === 0) return []
  const availability = availableCaseIds ? { caseId: In(availableCaseIds) } : {}
  const documents = await dataSource.getRepository(DocumentBomCaseEntity).find({ where: scopedWhere<DocumentBomCaseEntity>(scope, { ...availability, kind: In(documentStudioKinds(kind)) }), take: 100, order: { updatedAt: 'DESC' } })
  if (selectedCaseId && (!availableCaseIds || availableCaseIds.includes(selectedCaseId)) && !documents.some(item => item.caseId === selectedCaseId)) {
      const selected = await dataSource.getRepository(DocumentBomCaseEntity).findOneBy(scopedWhere<DocumentBomCaseEntity>(scope, { caseId: selectedCaseId, kind: In(documentStudioKinds(kind)) }))
      if (selected) documents.push(selected)
    }
    if (!documents.length) return []
    const caseIds = In(documents.map(item => item.caseId))
    const [cases, products, sources] = await Promise.all([
      dataSource.getRepository(LifecycleCaseEntity).find({ where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseIds }) }),
      dataSource.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: caseIds }), select: { caseId: true, phase: true } }),
      dataSource.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId: caseIds }), select: { caseId: true } })
    ])
    return documents.flatMap((document) => {
      const entity = cases.find((item) => item.id === document.caseId)
      if (!entity) return []
      const template = FLOW_TEMPLATES.find(item => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)
      const progress = documentCaseProgress(document, products.filter(item => item.caseId === entity.id), sources.filter(item => item.caseId === entity.id).length)
      return [{ id: entity.id, caseNo: entity.caseNo, title: entity.title, kind: document.kind,
        customerCode: entity.customerCode, status: progress.status, progress,
        updatedAt: new Date(Math.max(entity.updatedAt.getTime(), document.updatedAt.getTime())).toISOString(),
        flowTemplateKey: entity.flowTemplateKey, flowTemplateVersion: entity.flowTemplateVersion,
        flowTemplateTitle: template?.title ?? text(entity.flowTemplateKey, entity.flowTemplateKey) }]
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.caseNo.localeCompare(b.caseNo))
}
