jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
jest.mock('../evolution/document-evolution.service')
jest.mock('./product-identification-store', () => ({ loadProductIdentification: jest.fn() }))
import { DataSource } from 'typeorm'
import { DocumentProductService } from './document-product.service'
import { DocumentBomStore } from './document-bom.store'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import { DocumentBomCaseEntity, DocumentBomOperationEntity, DocumentBomArtifactEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { FeatureChangeRequestEntity } from '../evolution/entities'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { loadProductIdentification } from './product-identification-store'
import { identifyProductScope } from './product-identification'
import { sourceProductRows } from './product-source-rows'
import { restoreProductRow } from './product-row-intake'
import type { DocumentActor } from './contracts'

function fixture(options: { running?: boolean; evolving?: number; locked?: boolean } = {}) {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const caseId = '10000000-0000-4000-8000-000000000001'
  const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_InquiryEngineer', scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user', xpertId: 'xpert' }, features: ['bom_lifecycle.document_intake'] }
  const source = { id: '30000000-0000-4000-8000-000000000001', revision: 'r1', status: 'recognized', sourceType: 'contract', name: '示例汽车合同', chunks: [{ id: 'products', text: '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 1 |\n| 2 | 汽车驱动电机 | AUTO-MOTOR-002 | 2 |' }] }
  const rows = sourceProductRows(source)
  const products = rows.map((row,index) => Object.assign(new LifecycleCaseProductEntity(), { id: `20000000-0000-4000-8000-00000000000${index+1}`, caseId, lineNo: row.lineNo, revision: 1, phase: options.locked && !index ? 'locked' : 'features_draft', input: restoreProductRow(row), artifacts: { context: 'old-context' }, observations: [], changeIntents: [] }))
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: caseId, revision: 4, stage: 'evidence_processing', status: 'reviewing', blockers: [] })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, kind: 'contract', revision: 4, productsConfirmed: true, confirmedAt: new Date(), confirmedById: 'user', completedAt: null })
  const task = Object.assign(new ProductIntakeTaskEntity(), { status: 'paused', state: { fingerprint: identifyProductScope({ kind: 'contract', sources: [source], products }).summary.fingerprint, rows: Object.fromEntries(rows.map((row,index) => [row.rowId, { sourceRevision: 'r1', status: 'resolved', revision: 3, productLineId: products[index].id }])) } })
  jest.mocked(loadProductIdentification).mockImplementation(async () => identifyProductScope({ kind: 'contract', sources: [source], products, rowStates: task.state.rows }))
  jest.spyOn(ds, 'transaction').mockImplementation(async work => typeof work === 'function' ? work(ds.manager) : undefined as never)
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  const history = jest.spyOn(store, 'artifact').mockResolvedValue(new DocumentBomArtifactEntity())
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue(products)
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'save').mockImplementation(async value => value as never)
  const deleteProducts = jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'delete')
  const deleteArtifacts = jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'delete')
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'count').mockResolvedValue(options.running ? 1 : 0)
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'count').mockResolvedValue(options.evolving ?? 0)
  jest.spyOn(ds.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(task)
  jest.spyOn(ds.getRepository(ProductIntakeTaskEntity), 'save').mockImplementation(async value => value as never)
  jest.spyOn(ds.getRepository(DocumentBomCaseEntity), 'save').mockImplementation(async () => documentCase)
  jest.spyOn(ds.getRepository(LifecycleCaseEntity), 'save').mockImplementation(async () => caseEntity)
  const operations: DocumentBomOperationEntity[] = []
  const ops = ds.getRepository(DocumentBomOperationEntity)
  jest.spyOn(ops, 'findOne').mockImplementation(async () => operations[0] ?? null)
  jest.spyOn(ops, 'create').mockImplementation(value => Object.assign(new DocumentBomOperationEntity(), value))
  jest.spyOn(ops, 'save').mockImplementation(async value => { operations.push(value as DocumentBomOperationEntity); return value as never })
  const service = new DocumentProductService(store, new DocumentEvolutionService(undefined!, undefined!), undefined!)
  const input = { caseId, expectedRevision: 4, operationId: 'retry-selected-row', rowIds: [rows[0].rowId] }
  return { service, actor, input, rows, products, caseEntity, documentCase, task, history, deleteProducts, deleteArtifacts }
}

it('retries selected rows, retains product identity and history, and preserves other products and source freeze', async () => {
  const f = fixture(), other = JSON.stringify(f.products[1]), frozenAt = f.documentCase.confirmedAt
  await expect(f.service.resetProducts(f.actor, f.input)).resolves.toMatchObject({ status: 'product_rows_selected', revision: 5 })
  expect(f.deleteProducts).not.toHaveBeenCalled()
  expect(f.deleteArtifacts).not.toHaveBeenCalled()
  expect(f.history).toHaveBeenCalledTimes(1)
  expect(f.products[0]).toMatchObject({ phase: 'identified', revision: 2, artifacts: {} })
  expect(JSON.stringify(f.products[1])).toBe(other)
  expect(f.documentCase.productsConfirmed).toBe(false)
  expect(f.documentCase.confirmedAt).toBe(frozenAt)
  expect(f.task.state.rows![f.rows[0].rowId]).toMatchObject({ status: 'pending', revision: 4 })
})

it('retries only unresolved review rows by default', async () => {
  const f = fixture()
  f.task.state.rows![f.rows[1].rowId].status = 'review'
  await f.service.resetProducts(f.actor, { ...f.input, rowIds: undefined })
  expect(f.products[0].artifacts.context).toBe('old-context')
  expect(f.products[1].artifacts).toEqual({})
})

it('does nothing when there is no selected or unresolved review row', async () => {
  const f = fixture()
  await expect(f.service.resetProducts(f.actor, { ...f.input, rowIds: undefined })).resolves.toMatchObject({ status: 'no_product_rows_to_retry', revision: 4 })
  expect(f.history).not.toHaveBeenCalled()
})

it('rejects a selected locked product while permitting untouched completed siblings', async () => {
  const f = fixture({ locked: true })
  await expect(f.service.resetProducts(f.actor, f.input)).rejects.toMatchObject({ code: 'product_result_immutable' })
  await expect(f.service.resetProducts(f.actor, { ...f.input, rowIds: [f.rows[1].rowId] })).resolves.toMatchObject({ status: 'product_rows_selected' })
  expect(f.products[0].phase).toBe('locked')
})

it('refuses stale revisions, active executions, and selected in-flight evolution', async () => {
  const f = fixture()
  await expect(f.service.resetProducts(f.actor, { ...f.input, expectedRevision: 3 })).rejects.toMatchObject({ code: 'document_revision_conflict' })
  const running = fixture({ running: true })
  await expect(running.service.resetProducts(running.actor, running.input)).rejects.toMatchObject({ code: 'document_task_running' })
  const evolving = fixture({ evolving: 2 })
  await expect(evolving.service.resetProducts(evolving.actor, evolving.input)).rejects.toMatchObject({ code: 'evolution_candidate_in_progress' })
})

it('replays a retry receipt without resetting again and keeps the operation human-only', async () => {
  const f = fixture()
  const first = await f.service.resetProducts(f.actor, f.input)
  await expect(f.service.resetProducts(f.actor, f.input)).resolves.toEqual(first)
  expect(f.history).toHaveBeenCalledTimes(1)
  await expect(f.service.resetProducts({ ...f.actor, surface: 'agent' }, f.input)).rejects.toMatchObject({ code: 'human_decision_required' })
})
