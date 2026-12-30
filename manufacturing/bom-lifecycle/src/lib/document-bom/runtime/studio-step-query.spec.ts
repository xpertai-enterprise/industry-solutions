jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: { id: 'capabilities' }, RequestContext: { currentUser: () => undefined, currentUserId: () => undefined } }))
import { DataSource } from 'typeorm'
import { DocumentQueryService } from './document-query.service'
import { DOCUMENT_BOM_ENGINEERING_FEATURE, DocumentBomStore } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, MaterialCreationRequestEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import type { DocumentActor } from './contracts'
import { documentBomBlueprint } from '../blueprints'
import type { EngineeringLine } from './engineering'
import { sourceProductRows } from './product-source-rows'
import { restoreProductRow } from './product-row-intake'
import { assertIntakeRowWrite } from './product-intake-rows'

const caseId = '11111111-1111-4111-8111-111111111111'
const productId = '22222222-2222-4222-8222-222222222222'
const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, surface: 'view', features: ['bom_lifecycle.workbench'], agentKey: 'Agent_BomEngineer' }
function fixture() {
  const source = new DataSource({ type: 'postgres', driver: {} })
  const store = new DocumentBomStore(source)
  jest.spyOn(source, 'transaction').mockImplementation((async (work: (manager: typeof source.manager) => unknown) => work(source.manager)) as never)
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, kind: 'contract', revision: 2, productsConfirmed: true })
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: caseId, caseNo: 'CASE-001', title: '汽车电动机合同', revision: 2, flowTemplateKey: documentBomBlueprint('contract').templateKey, flowTemplateVersion: documentBomBlueprint('contract').version })
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: productId, caseId, lineNo: '1', phase: 'bom_draft', revision: 2, input: { lineNo: '1', name: '汽车电动机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId: caseId, sourceRevision: 'frozen-source', chunkId: 'row-1', quote: '汽车电动机 1 EA' }] }, observations: [], changeIntents: [], artifacts: {}, blockers: [], extractionComplete: true })
  const products = jest.spyOn(source.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([product])
  const artifacts = jest.spyOn(source.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue([])
  const sources = jest.spyOn(source.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([])
  jest.spyOn(source.getRepository(MaterialCreationRequestEntity), 'find').mockResolvedValue([])
  jest.spyOn(source.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(null)
  const models = jest.spyOn(source.getRepository(SuperBomVersionEntity), 'find')
  const evolution = { get: jest.fn(), progress: jest.fn() }
  const query = new DocumentQueryService(store, evolution as never, { list: jest.fn() } as never)
  const full = jest.spyOn(query, 'get').mockRejectedValue(new Error('Full Case assembly forbidden'))
  return { source, store, query, documentCase, product, products, artifacts, sources, models, evolution, full }
}

it('opens a single product step without loading the published model library, evolution or full Case', async () => {
  const { query, products, artifacts, models, evolution, full } = fixture()
  const response = await query.studioStep(actor, 'contract', caseId, { productLineId: productId, tab: 'bom' })
  expect(response.readScope).toMatchObject({ tab: 'bom', productLineId: productId, pageSize: 20, sourceTextLoaded: false })
  expect(response.item.products.map(product => product.id)).toEqual([productId])
  expect(products).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: productId, caseId, tenantId: 'tenant', organizationId: 'organization' }), take: 1 }))
  expect(artifacts).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ caseId, productLineId: expect.anything(), id: expect.anything() }) }))
  expect(models).not.toHaveBeenCalled()
  expect(evolution.get).not.toHaveBeenCalled()
  expect(full).not.toHaveBeenCalled()
})

function validatedStep() {
  const { source, query, product, artifacts, full } = fixture()
  const matchId = '33333333-3333-4333-8333-333333333333', planId = '44444444-4444-4444-8444-444444444444'
  const bomId = '55555555-5555-4555-8555-555555555555', validationId = '66666666-6666-4666-8666-666666666666'
  product.phase = 'validated'
  product.artifacts = { match: matchId, plan: planId, bom: bomId, validation: validationId }
  const lines: EngineeringLine[] = [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR-001', name: '电机', quantity: 1, unit: 'EA', status: 'active', change: 'unchanged', materialStatus: 'formal', attributes: {} }]
  const base = { caseId, productLineId: productId, createdAt: new Date(), revision: 1 }
  const plan: DocumentBomArtifactEntity = Object.assign(new DocumentBomArtifactEntity(), base, { id: planId, kind: 'plan', inputArtifacts: { match: matchId },
    payload: { operations: [], blockers: [], evaluationComplete: true } })
  const bom = Object.assign(new DocumentBomArtifactEntity(), base, { id: bomId, kind: 'bom', contentHash: 'current', payload: { lines, planId, technicalBomId: productId } })
  const validation = Object.assign(new DocumentBomArtifactEntity(), base, { id: validationId, kind: 'validation',
    payload: { bomArtifactId: bomId, bomContentHash: 'current', planId, issues: [] } })
  artifacts.mockImplementation(async options => {
    const ids = !Array.isArray(options?.where) && options?.where?.id
    return [plan, bom, validation].filter(row => typeof ids === 'object' && ids.value.includes(row.id))
  })
  const fetchPinned = jest.spyOn(source.getRepository(DocumentBomArtifactEntity), 'findOneBy').mockResolvedValue(plan)
  const engineer = { ...actor, features: [...actor.features, DOCUMENT_BOM_ENGINEERING_FEATURE] }
  const read = (tab: 'bom' | 'validation') => query.studioStep(engineer, 'contract', caseId, { productLineId: productId, tab })
  return { plan, product, read, fetchPinned, full }
}

it.each(['bom', 'validation'] as const)('identifies a validated zero-change plan on the %s page without loading the full Case', async tab => {
  const { read, plan, fetchPinned, full } = validatedStep()
  const response = await read(tab)
  expect(response.runtime.products[0]).toMatchObject({ phase: 'validated', reusablePlanId: plan.id })
  expect(response.runtime.permissions).toContain('confirm_reuse')
  expect(response.item.products[0].checks[0].passed).toBe(true)
  expect(fetchPinned).not.toHaveBeenCalled()
  expect(full).not.toHaveBeenCalled()
})

it.each(['changed', 'incomplete', 'blocked', 'stale match', 'missing current plan'])('does not infer reuse from unloaded operations (%s)', async scenario => {
  const { read, plan, product } = validatedStep()
  if (scenario === 'changed') plan.payload['operations'] = [{ id: 'color', type: 'update_root_attribute', targetNodeKey: 'root',
    featureKey: 'color', oldValue: 'blue', newValue: 'silver', status: 'accepted', origin: 'feature_delta', evidence: product.input.sourceReferences }]
  if (scenario === 'incomplete') plan.payload['evaluationComplete'] = false
  if (scenario === 'blocked') plan.payload['blockers'] = ['reference_feature_unknown:color']
  if (scenario === 'stale match') product.artifacts.match = caseId
  if (scenario === 'missing current plan') product.artifacts.plan = caseId
  const response = await read('validation')
  expect(response.item.products[0].operations).toEqual([])
  expect(response.runtime.products[0].reusablePlanId).toBeUndefined()
})

it('includes the current source-row revision for manual editing while retaining stale-write rejection', async () => {
  const f = fixture()
  const rows = sourceProductRows({ id: caseId, revision: 'frozen-source', chunks: [{ id: 'row-1',
    text: '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车电动机 | AUTO-MOTOR-001 | 1 |' }] })
  f.product.input = restoreProductRow(rows[0])
  const row = { sourceRevision: 'frozen-source', status: 'resolved' as const, revision: 7, productLineId: productId }
  const intake = Object.assign(new ProductIntakeTaskEntity(), { status: 'ready_for_review', state: { attempt: 1, rows: { [rows[0].rowId]: row } } })
  jest.spyOn(f.source.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(intake)
  const response = await f.query.studioStep(actor, 'contract', caseId, { productLineId: productId, tab: 'bom' })
  const current = response.runtime.products[0]
  expect(current).toMatchObject({ id: productId, revision: 2, intakeRowRevision: 7 })
  expect(() => assertIntakeRowWrite(row, actor, current.intakeRowRevision, false)).not.toThrow()
  row.revision++
  expect(() => assertIntakeRowWrite(row, actor, current.intakeRowRevision, false)).toThrow('This source row changed')
  row.sourceRevision = 'revised-source'
  const revised = await f.query.studioStep(actor, 'contract', caseId, { productLineId: productId, tab: 'bom' })
  expect(revised.runtime.products[0].intakeRowRevision).toBeUndefined()
})

it('keeps legacy products without an intake ledger editable without inventing a row revision', async () => {
  const f = fixture()
  const response = await f.query.studioStep(actor, 'contract', caseId, { productLineId: productId, tab: 'bom' })
  expect(response.runtime.products[0].intakeRowRevision).toBeUndefined()
})

it('exports a completed product independently while refusing an incomplete whole Case', async () => {
  const { query, product, products, full } = fixture()
  product.phase = 'locked'
  products.mockImplementation(async options => options?.where && !Array.isArray(options.where) && options.where.id ? [product] : [product, Object.assign(new LifecycleCaseProductEntity(), { ...product, id: 'unfinished', phase: 'features_draft' })])
  const result = await query.exportResult(actor, 'contract', caseId, productId)
  expect(result.scope).toBe('product')
  expect(result.products.map(row => row.productLineId)).toEqual([productId])
  await expect(query.exportResult(actor, 'contract', caseId)).rejects.toThrow('Complete every product')
  expect(full).not.toHaveBeenCalled()
})

it('loads an explicitly pinned historical BOM artifact rather than substituting the latest product version', async () => {
  const { source, query } = fixture()
  const artifactId = '33333333-3333-4333-8333-333333333333'
  const lines: EngineeringLine[] = [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR-001', name: '汽车驱动电机', quantity: 1, unit: 'EA', status: 'active', change: 'unchanged', materialStatus: 'formal', attributes: {} }]
  const find = jest.spyOn(source.getRepository(DocumentBomArtifactEntity), 'findOneBy').mockImplementation(async where => Object.assign(new DocumentBomArtifactEntity(), where.kind === 'plan'
    ? { id: caseId, caseId, productLineId: productId, kind: 'plan', inputArtifacts: {}, payload: { operations: [], blockers: [], evaluationComplete: true } }
    : { id: artifactId, caseId, productLineId: productId, kind: 'bom', payload: { lines, planId: caseId, technicalBomId: productId } }))
  const response = await query.treePage(actor, 'contract', caseId, { productLineId: productId, artifactId })
  expect(response.artifactId).toBe(artifactId)
  expect(find).toHaveBeenCalledWith({ id: artifactId, caseId, productLineId: productId, tenantId: 'tenant', organizationId: 'organization' })
  find.mockResolvedValue(null)
  await expect(query.treePage(actor, 'contract', caseId, { productLineId: productId, artifactId })).rejects.toThrow('This BOM version is unavailable')
})

it('projects all locatable checks from the pinned BOM and plan, without importing current validation or blockers', async () => {
  const { source, query, product, artifacts } = fixture()
  const frozenId = '33333333-3333-4333-8333-333333333333', currentId = '44444444-4444-4444-8444-444444444444'
  const oldPlanId = '55555555-5555-4555-8555-555555555555', newPlanId = '66666666-6666-4666-8666-666666666666'
  const line = (key: string, parentKey: string | null, overrides: Partial<EngineeringLine> = {}): EngineeringLine => ({ key, parentKey,
    name: `汽车电动机 ${key}`, materialNo: `AUTO-${key}`, quantity: 1, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal', ...overrides })
  const lines = [line('root', null), line('assembly', 'root'), line('deep', 'assembly', { materialNo: '' }),
    line('new-sensor', 'assembly', { change: 'added', unit: 'UNKNOWN' })]
  const frozen = Object.assign(new DocumentBomArtifactEntity(), { id: frozenId, caseId, productLineId: productId, kind: 'bom', inputArtifacts: {},
    createdAt: new Date('2026-12-03T00:00:00Z'), contentHash: 'frozen-hash', payload: { lines, planId: oldPlanId, technicalBomId: productId } })
  const oldPlan = Object.assign(new DocumentBomArtifactEntity(), { id: oldPlanId, caseId, productLineId: productId, kind: 'plan', inputArtifacts: {},
    payload: { operations: [], blockers: ['features_empty'], evaluationComplete: false } })
  const current = Object.assign(new DocumentBomArtifactEntity(), { ...frozen, id: currentId, contentHash: 'new-hash',
    payload: { lines: [line('root', null)], planId: newPlanId, technicalBomId: productId } })
  const newPlan = Object.assign(new DocumentBomArtifactEntity(), { ...oldPlan, id: newPlanId,
    payload: { operations: [], blockers: [], evaluationComplete: true } })
  const records = [frozen, oldPlan, current, newPlan]
  jest.spyOn(source.getRepository(DocumentBomArtifactEntity), 'findOneBy').mockImplementation(async where => records.find(item => item.id === where.id) ?? null)
  product.artifacts = { bom: currentId, plan: newPlanId, validation: 'current-validation' }
  product.blockers = ['latest-only-issue']
  artifacts.mockResolvedValue([Object.assign(new DocumentBomArtifactEntity(), { kind: 'validation', payload: {
    bomArtifactId: currentId, bomContentHash: 'new-hash', issues: ['latest-only-issue'] } })])
  const frozenPage = await query.treePage(actor, 'contract', caseId, { productLineId: productId, artifactId: frozenId })
  expect(frozenPage.nodes.find(node => node.key === 'assembly')).toMatchObject({ childCount: 2, descendantIssues: 2 })
  expect(frozenPage.nodes.some(node => node.key === 'deep')).toBe(false)
  expect(frozenPage.globalIssues).toEqual(['features_empty'])
  const expanded = await query.treePage(actor, 'contract', caseId, { productLineId: productId, artifactId: frozenId, parentKey: 'assembly' })
  expect(expanded.nodes.find(node => node.key === 'deep')?.descendantIssues).toBe(1)
  const currentPage = await query.treePage(actor, 'contract', caseId, { productLineId: productId, artifactId: currentId })
  expect(currentPage.nodes[0].descendantIssues).toBe(0)
  expect(currentPage.globalIssues).toEqual([])
  product.artifacts = { bom: frozenId, plan: oldPlanId }
  artifacts.mockResolvedValue([frozen])
  const step = await query.studioStep(actor, 'contract', caseId, { productLineId: productId, tab: 'bom' })
  expect(step.item.products[0].bom.find(node => node.key === 'assembly')?.descendantIssues).toBe(2)
  expect(step.item.products[0].trees?.bom).toMatchObject({ artifactId: frozenId, globalIssues: ['features_empty'] })
})
