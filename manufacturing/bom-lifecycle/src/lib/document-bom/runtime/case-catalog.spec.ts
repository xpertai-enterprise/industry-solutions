jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `${namespace}_${key}` }))
import { DataSource, In } from 'typeorm'
import { loadDocumentCaseCatalog } from './case-catalog'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { documentCaseOptionSchema } from './ui-contracts'

const scope = { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }
function fixture() {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const documents = jest.spyOn(dataSource.getRepository(DocumentBomCaseEntity), 'find').mockResolvedValue([])
  const cases = jest.spyOn(dataSource.getRepository(LifecycleCaseEntity), 'find').mockResolvedValue([])
  const products = jest.spyOn(dataSource.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([])
  const sources = jest.spyOn(dataSource.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([])
  return { dataSource, documents, cases, products, sources }
}

it.each(['contract', 'sales_order', 'technical_notice'] as const)('scopes the %s catalog to its organization and supported document kinds', async kind => {
  const { dataSource, documents, cases } = fixture()
  await expect(loadDocumentCaseCatalog(dataSource, scope, kind)).resolves.toEqual([])
  expect(documents).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, kind: In(kind === 'technical_notice' ? ['technical_notice'] : ['contract', 'sales_order']) } }))
  expect(cases).not.toHaveBeenCalled()
})

it('returns template metadata and statuses without losing recent document changes or crossing case scope', async () => {
  const { dataSource, documents, cases, products, sources } = fixture()
  const older = new Date('2026-01-01T00:00:00Z'), newer = new Date('2026-01-02T00:00:00Z')
  documents.mockResolvedValue([
    Object.assign(new DocumentBomCaseEntity(), { caseId: 'case-1', kind: 'contract', updatedAt: older }),
    Object.assign(new DocumentBomCaseEntity(), { caseId: 'case-2', kind: 'sales_order', updatedAt: newer }),
    Object.assign(new DocumentBomCaseEntity(), { caseId: 'missing', kind: 'contract', updatedAt: newer })
  ])
  cases.mockResolvedValue(['case-1', 'case-2'].map((id, index) => Object.assign(new LifecycleCaseEntity(), {
    id, caseNo: `CASE-00${index + 1}`, title: '汽车电机', customerCode: 'CUST-001', status: 'reviewing', updatedAt: older,
    flowTemplateKey: index ? 'sales_order_to_bom' : 'contract_document_to_bom', flowTemplateVersion: 1
  })))
  products.mockResolvedValue([Object.assign(new LifecycleCaseProductEntity(), { caseId: 'case-2', phase: 'identified' })])
  sources.mockResolvedValue([Object.assign(new LifecycleSourceDocumentEntity(), { caseId: 'case-2' })])
  const result = await loadDocumentCaseCatalog(dataSource, scope, 'contract')
  expect(cases).toHaveBeenCalledWith({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: In(['case-1', 'case-2', 'missing']) } })
  expect(result.map(item => item.id)).toEqual(['case-2', 'case-1'])
  expect(documentCaseOptionSchema.parse(result[0])).toMatchObject({ customerCode: 'CUST-001', status: 'active', progress: { stage: 'product_confirmation', productCount: 1, completedProductCount: 0 }, updatedAt: newer.toISOString(), flowTemplateKey: 'sales_order_to_bom', flowTemplateVersion: 1, flowTemplateTitle: { zh_Hans: '销售订单转 BOM' } })
  expect(result[1]).toMatchObject({ status: 'draft', progress: { stage: 'sources', productCount: 0 } })
  for (const query of [products, sources]) expect(query).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: In(['case-1', 'case-2', 'missing']) }, select: expect.any(Object) }))
  expect(products.mock.calls[0][0]?.select).toEqual({ caseId: true, phase: true })
  expect(sources.mock.calls[0][0]?.select).toEqual({ caseId: true })
})

it('projects completion from all products instead of a legacy reviewing flag or stale completion timestamp', async () => {
  const { dataSource, documents, cases, products } = fixture()
  const date = new Date('2026-01-01T00:00:00Z')
  documents.mockResolvedValue([Object.assign(new DocumentBomCaseEntity(), { caseId: 'case-1', kind: 'contract', productsConfirmed: true, completedAt: date, updatedAt: date })])
  cases.mockResolvedValue([Object.assign(new LifecycleCaseEntity(), { id: 'case-1', caseNo: 'CASE-001', title: '汽车电机', status: 'reviewing', updatedAt: date })])
  const finished = Object.assign(new LifecycleCaseProductEntity(), { caseId: 'case-1', phase: 'locked' })
  const reopened = Object.assign(new LifecycleCaseProductEntity(), { caseId: 'case-1', phase: 'features_draft' })
  products.mockResolvedValue([finished])
  expect((await loadDocumentCaseCatalog(dataSource, scope, 'contract'))[0]).toMatchObject({ status: 'completed', progress: { completedProductCount: 1 } })
  products.mockResolvedValue([finished, reopened])
  expect((await loadDocumentCaseCatalog(dataSource, scope, 'contract'))[0]).toMatchObject({ status: 'active', progress: { stage: 'features', productCount: 2, completedProductCount: 1 } })
})

it('includes the Project-selected Case even when it is outside the recent catalog page', async () => {
  const { dataSource, cases } = fixture()
  const date = new Date('2026-01-01T00:00:00Z')
  const selected = jest.spyOn(dataSource.getRepository(DocumentBomCaseEntity), 'findOneBy').mockResolvedValue(Object.assign(new DocumentBomCaseEntity(), { caseId: 'older-case', kind: 'contract', updatedAt: date }))
  cases.mockResolvedValue([Object.assign(new LifecycleCaseEntity(), { id: 'older-case', caseNo: 'AUTO-OLDER', title: '汽车电机历史合同', updatedAt: date, flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1 })])
  expect((await loadDocumentCaseCatalog(dataSource, scope, 'contract', 'older-case')).map(item => item.id)).toEqual(['older-case'])
  expect(selected).toHaveBeenCalledWith({ tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: 'older-case', kind: In(['contract', 'sales_order']) })
})

it('filters accessible Case ids before taking the recent page and never re-adds an inaccessible selection', async () => {
  const { dataSource, documents } = fixture()
  const selected = jest.spyOn(dataSource.getRepository(DocumentBomCaseEntity), 'findOneBy')
  await loadDocumentCaseCatalog(dataSource, scope, 'contract', 'private-case', ['connected-case'])
  expect(documents).toHaveBeenCalledWith(expect.objectContaining({
    where: { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: In(['connected-case']), kind: In(['contract', 'sales_order']) },
    take: 100
  }))
  expect(selected).not.toHaveBeenCalled()
})

it('does not load Case labels when the current assistant has no selectable Projects', async () => {
  const { dataSource, documents, cases } = fixture()
  expect(await loadDocumentCaseCatalog(dataSource, scope, 'contract', 'private-case', [])).toEqual([])
  expect(documents).not.toHaveBeenCalled()
  expect(cases).not.toHaveBeenCalled()
})
