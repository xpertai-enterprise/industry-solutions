jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { documentBomBlueprint } from '../blueprints'
import { readStudioBootstrap } from './studio-bootstrap'
import { DocumentBomStore } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, SuperBomVersionEntity } from '../../infrastructure/entities'

const scope = { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }
function fixture(kind: DocumentBomCaseEntity['kind'] = 'contract') {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const store = new DocumentBomStore(dataSource)
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: 'case-1', flowTemplateKey: documentBomBlueprint(kind).templateKey, flowTemplateVersion: documentBomBlueprint(kind).version, caseNo: 'CASE-001', title: '汽车电动机合同' })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { kind, revision: 4, productsConfirmed: true })
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  const products = jest.spyOn(dataSource.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([
    Object.assign(new LifecycleCaseProductEntity(), { id: 'product-1', lineNo: '1', input: { name: '汽车电动机', model: 'AUTO-MOTOR-001' }, phase: 'locked', revision: 6 })
  ])
  const sources = jest.spyOn(dataSource.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([
    Object.assign(new LifecycleSourceDocumentEntity(), { id: 'source-1', name: '汽车电机合同.pdf', status: 'recognized' })
  ])
  const artifacts = jest.spyOn(dataSource.getRepository(DocumentBomArtifactEntity), 'find')
  const snapshots = jest.spyOn(dataSource.getRepository(DocumentBomSourceSnapshotEntity), 'find')
  const models = jest.spyOn(dataSource.getRepository(SuperBomVersionEntity), 'find')
  return { store, documentCase, products, sources, artifacts, snapshots, models }
}

it('returns real Case metadata without reading source text, models or historical artifacts', async () => {
  const { store, products, sources, artifacts, snapshots, models } = fixture()
  const result = await readStudioBootstrap(store, scope, 'contract', 'case-1')
  expect(result.case).toMatchObject({ id: 'case-1', revision: 4, status: 'completed', progress: { stage: 'completed', productCount: 1, completedProductCount: 1 } })
  expect(result.products[0]).toMatchObject({ phase: 'locked', nextTab: 'history', model: 'AUTO-MOTOR-001' })
  expect(result.sources).toEqual([{ id: 'source-1', name: '汽车电机合同.pdf', status: 'recognized' }])
  for (const query of [products, sources]) expect(query).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant', organizationId: 'organization', caseId: 'case-1' }, select: expect.any(Object) }))
  expect(products.mock.calls[0][0]?.select).not.toHaveProperty('observations')
  for (const query of [artifacts, snapshots, models]) expect(query).not.toHaveBeenCalled()
  expect(result).not.toHaveProperty('actions')
})

it('keeps the first paint aligned with the catalog for draft and active intake Cases', async () => {
  const { store, documentCase, products, sources } = fixture()
  documentCase.productsConfirmed = false
  documentCase.completedAt = new Date('2026-01-01')
  products.mockResolvedValue([])
  sources.mockResolvedValue([])
  expect((await readStudioBootstrap(store, scope, 'contract', 'case-1')).case).toMatchObject({ status: 'draft', progress: { stage: 'sources' } })
  sources.mockResolvedValue([Object.assign(new LifecycleSourceDocumentEntity(), { id: 'source-1', name: '汽车电机合同.pdf', status: 'failed' })])
  expect((await readStudioBootstrap(store, scope, 'contract', 'case-1')).case).toMatchObject({ status: 'active', progress: { stage: 'products' } })
})

it('rejects another workflow before reading its products or sources', async () => {
  const { store, products, sources } = fixture('technical_notice')
  await expect(readStudioBootstrap(store, scope, 'contract', 'case-1')).rejects.toThrow('corresponding document Studio')
  expect(products).not.toHaveBeenCalled()
  expect(sources).not.toHaveBeenCalled()
})


it('selects the requested product page in natural row order without loading every product payload', async () => {
  const { store, products } = fixture()
  const rows = Array.from({ length: 41 }, (_, index) => Object.assign(new LifecycleCaseProductEntity(), { id: `product-${index + 1}`, lineNo: String(index + 1), phase: 'features_draft', revision: 1, input: { name: '汽车电动机', model: `AUTO-${index + 1}` } })).reverse()
  products.mockImplementation(async options => {
    const where = options?.where
    if (where && !Array.isArray(where) && where.id) {
      const ids = (where.id as { value: string[] }).value
      return rows.filter(row => ids.includes(row.id))
    }
    return rows.map(({ id, lineNo, phase }) => Object.assign(new LifecycleCaseProductEntity(), { id, lineNo, phase }))
  })
  const page = await readStudioBootstrap(store, scope, 'contract', 'case-1', 1, 'product-25')
  expect(page).toMatchObject({ page: 2, pageSize: 20, total: 41 })
  expect(page.products.map(product => product.lineNo)).toEqual(Array.from({ length: 20 }, (_, index) => String(index + 21)))
  expect(products.mock.calls[0][0]?.select).not.toHaveProperty('input')
  expect(products.mock.calls[1][0]?.take).toBe(20)
})
