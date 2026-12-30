jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { documentBomBlueprint } from '../blueprints'
import { readStudioBootstrap } from './studio-bootstrap'
import { publicFeatureValues, readPublicStudio } from './public-studio'
import { automotiveSelectionModel } from './component-selection.fixtures'
import { STUDIO_TREE_PAGE_SIZE } from './studio-tree-page'
import { DocumentBomStore } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, SuperBomVersionEntity, TechnicalBomLineEntity } from '../../infrastructure/entities'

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

it('resolves public observations by assignment and publishes only the name, value and unit', () => {
  const model = automotiveSelectionModel()
  expect(publicFeatureValues({ model }, { observations: [
    { featureKey: 'front-request', value: 35, evidence: [{ quote: 'private' }], unitPrice: 100 },
    { featureKey: 'target-def', value: 72 },
    { featureKey: 'unknown', value: 99 }
  ] })).toEqual([{ name: 'Requested front bore', value: 35, unit: 'mm' }])
})

it.each([{ definitionRef: 'missing' }, { definitionRevision: 2 }])(
  'never falls back to a definition key for an invalid assignment %j', change => {
    const model = automotiveSelectionModel()
    const featureAssignments = model.featureAssignments.map(item => item.key === 'front-request' ? { ...item, ...change } : item)
    expect(publicFeatureValues({ model: { ...model, featureAssignments } }, {
      observations: [{ featureKey: 'front-request', value: 35 }, { featureKey: 'target-def', value: 72 }]
    })).toEqual([])
  }
)

it('only publishes the selected product’s active technical BOM page and current named fields', async () => {
  const { store, products, artifacts, snapshots } = fixture()
  const id = '10000000-0000-4000-8000-000000000002'
  const technicalBomId = '10000000-0000-4000-8000-000000000003'
  const product = Object.assign(new LifecycleCaseProductEntity(), {
    id, lineNo: '1', input: { name: 'Motor', model: 'YE3', unitPrice: 2500 }, phase: 'bom_draft', revision: 6,
    artifacts: { context: 'ctx', features: 'current', bom: 'bom' }
  })
  products.mockResolvedValue([product])
  jest.spyOn(store.dataSource.getRepository(LifecycleCaseProductEntity), 'findOne').mockResolvedValue(product)
  artifacts.mockResolvedValue([
    { id: 'ctx', kind: 'context', payload: { model: { featureDefinitions: [{ key: 'u', name: 'Voltage', unit: 'V' }] } } },
    { id: 'old', kind: 'features', payload: { observations: [{ featureKey: 'u', value: 220 }] } },
    { id: 'current', kind: 'features', payload: { observations: [{ featureKey: 'u', value: 380, evidence: 'private' }] } },
    { id: 'bom', kind: 'bom', payload: { technicalBomId } }
  ].map(value => Object.assign(new DocumentBomArtifactEntity(), value)))
  const line = { level: 2, materialName: 'Rotor', materialNo: 'M2', quantity: 1, unit: 'PC' }
  const lines = jest.spyOn(store.dataSource.getRepository(TechnicalBomLineEntity), 'findAndCount')
    .mockResolvedValue([[Object.assign(new TechnicalBomLineEntity(), line, { cost: 500, internal: 'private' })], STUDIO_TREE_PAGE_SIZE + 1])
  const result = await readPublicStudio(store, scope, 'contract', 'case-1', { page: 1, bomPage: 2 })
  const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: 'case-1', productLineId: id }
  expect(artifacts).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining(scoped) }))
  expect(lines).toHaveBeenCalledWith(expect.objectContaining({
    where: { ...scoped, technicalBomId, status: 'active' }, skip: STUDIO_TREE_PAGE_SIZE, take: STUDIO_TREE_PAGE_SIZE
  }))
  expect(result.features).toEqual([{ name: 'Voltage', value: 380, unit: 'V' }])
  expect(result.bom?.lines).toEqual([line])
  expect(JSON.stringify(result)).not.toMatch(/private|unitPrice|source-1|\.pdf|technicalBomId/)
  expect(snapshots).not.toHaveBeenCalled()
  await expect(readPublicStudio(store, scope, 'contract', 'case-1', { page: 1, bomPage: 1, productLineId: 'other' })).rejects.toThrow()
  expect(lines).toHaveBeenCalledTimes(1)
})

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
