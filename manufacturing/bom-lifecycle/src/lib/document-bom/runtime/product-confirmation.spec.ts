jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
jest.mock('../evolution/document-evolution.service')
import { DataSource } from 'typeorm'
import { sourceProductRows, productRowIdsForWrite } from './product-source-rows'
import { DocumentAgentWrites } from './agent-writes'
import { restoreProductRow } from './product-row-intake'
import { identifyProductScope } from './product-identification'
import { handoffIntakeRow } from './product-intake-rows'
import { DocumentProductService } from './document-product.service'
import { DocumentBomStore } from './document-bom.store'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import { DocumentBomCaseEntity, DocumentBomOperationEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { documentProductInputSchema, type DocumentActor } from './contracts'

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const caseId = '10000000-0000-4000-8000-000000000001', sourceId = '30000000-0000-4000-8000-000000000001'
  const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_InquiryEngineer', scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, features: ['bom_lifecycle.document_intake'] }
  const evidence = { sourceId, sourceRevision: 'r1', chunkId: 'products', quote: '汽车驱动电机 AUTO-MOTOR-001 1 SET' }
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: '20000000-0000-4000-8000-000000000001', caseId, lineNo: '1', revision: 1, phase: 'identified', artifacts: {}, input: documentProductInputSchema.parse({ lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'SET', sourceReferences: [evidence] }) })
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: caseId, revision: 4 })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId, kind: 'contract', revision: 4, productsConfirmed: false })
  jest.spyOn(ds, 'transaction').mockImplementation(async work => typeof work === 'function' ? work(ds.manager) : undefined as never)
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(Object.assign(new LifecycleAgentExecutionEntity(), { caseId, nodeKey: 'document-products', agentKey: actor.agentKey, status: 'running' }))
  jest.spyOn(ds.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(null)
  const products = ds.getRepository(LifecycleCaseProductEntity)
  jest.spyOn(products, 'find').mockResolvedValue([product])
  jest.spyOn(products, 'findOne').mockResolvedValue(product)
  jest.spyOn(products, 'create').mockImplementation(value => Object.assign(new LifecycleCaseProductEntity(), value))
  jest.spyOn(products, 'save').mockImplementation(async value => Object.assign(product, value))
  jest.spyOn(ds.getRepository(LifecycleCaseEntity), 'save').mockImplementation(async () => caseEntity)
  jest.spyOn(ds.getRepository(DocumentBomCaseEntity), 'save').mockImplementation(async () => documentCase)
  const ops = ds.getRepository(DocumentBomOperationEntity)
  jest.spyOn(ops, 'findOne').mockResolvedValue(null)
  jest.spyOn(ops, 'create').mockImplementation(value => Object.assign(new DocumentBomOperationEntity(), value))
  jest.spyOn(ops, 'save').mockImplementation(async value => Object.assign(new DocumentBomOperationEntity(), value))
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: sourceId, caseId, snapshotRevision: 'r1', status: 'recognized' })
  const supplementary = Object.assign(new LifecycleSourceDocumentEntity(), { id: 'supplementary', caseId, sourceType: 'drawing', status: 'parsing' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([source, supplementary])
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockImplementation(async options => {
    const where = Array.isArray(options.where) ? options.where[0] : options.where
    return where?.id === sourceId ? source : null
  })
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: [{ id: evidence.chunkId, text: evidence.quote }] } }))
  const text = evidence.quote + '\n| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 1 |'
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { sourceId, sourceRevision: 'r1', snapshot: { chunks: [{ id: 'products', text }] } })
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'find').mockImplementation(async () => [snapshot])
  jest.mocked(ds.getRepository(DocumentBomSourceSnapshotEntity).findOne).mockImplementation(async () => snapshot)
  product.input.rawExtraction = { schemaVersion: 1, rows: sourceProductRows({ id: sourceId, revision: 'r1', chunks: snapshot.snapshot.chunks }) }
  // Product confirmation does not use the mocked engineering evolution service.
  const service = new DocumentProductService(store, new DocumentEvolutionService(undefined!, undefined!), undefined!)
  const input = { caseId, expectedRevision: 4, operationId: 'confirm-auto-products', productLineIds: [product.id] }
  return { service, actor, input, product, source, documentCase, snapshot, ds }
}

it.each([false, true])('resumes four products without duplicates after snapshot recovery (parsed source: %s)', async parsed => {
  const f = fixture(), caseId = f.input.caseId
  const header = '| 序号 | 产品名称 | 型号 | 数量(台) |'
  const row = (n: number) => `| ${n} | 汽车驱动电机 | AUTO-MOTOR-00${n} | 2 |`
  const chunks = [
    { id: 'header', text: header },
    { id: 'first', text: header + '\n' + row(1) },
    { id: 'middle', text: row(2) + '\n' + row(3) },
    { id: 'last', text: row(4) }
  ]
  const canonicalChunks = parsed ? [{ id: 'source-0-0', text: 'Automotive contract\n' + header + '\n' + [1, 2, 3, 4].map(row).join('\n') }] : chunks
  const currentSource = { id: f.source.id, revision: 'r2', name: '汽车驱动电机合同', status: 'recognized', chunks: canonicalChunks }
  const currentRows = sourceProductRows(currentSource)
  const oldRows = sourceProductRows({ ...currentSource, revision: 'r1', chunks: [...chunks].reverse() })
  expect(oldRows.map(r => r.lineNo)).toEqual(['1'])
  const products = currentRows.map((r, index) => Object.assign(new LifecycleCaseProductEntity(), f.product, {
    id: `20000000-0000-4000-8000-00000000000${index + 1}`, lineNo: r.lineNo,
    input: { ...restoreProductRow(r), rawExtraction: index === 0 ? { schemaVersion: 1, rows: oldRows } : undefined,
      sourceReferences: [{ sourceId: f.source.id, sourceRevision: 'r1', chunkId: r.chunkId, quote: r.quote }] }
  }))
  const originalIds = products.map(p => p.id)
  f.source.snapshotRevision = 'r2'
  f.snapshot.sourceRevision = 'r2'
  f.snapshot.snapshot.chunks = canonicalChunks
  const repository = f.ds.getRepository(LifecycleCaseProductEntity)
  jest.mocked(repository.find).mockImplementation(async options => {
    const where = Array.isArray(options?.where) ? options.where[0] : options?.where
    return where?.lineNo ? products.filter(p => p.lineNo === where.lineNo) : products
  })
  jest.mocked(repository.findOne).mockImplementation(async options => {
    const where = Array.isArray(options.where) ? options.where[0] : options.where
    return products.find(p => p.id === where?.id) ?? null
  })
  jest.mocked(repository.save).mockImplementation(async value => {
    const existing = products.find(p => p.id === value.id)
    if (!existing) throw new Error('Recovery must update the existing product, not create another')
    return Object.assign(existing, value)
  })
  jest.spyOn(f.ds.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(null)
  const writes = new DocumentAgentWrites()
  writes.observe(caseId, f.documentCase.revision, products.map(p => ({ id: p.id, revision: p.revision, lineNo: p.lineNo,
    rowIds: productRowIdsForWrite(p.input.rawExtraction?.rows ?? [], currentRows, parsed ? { sourceIds: new Set([f.source.id]), savedRows: oldRows } : undefined) })), true)
  const actor: DocumentActor = { ...f.actor, surface: 'agent', execution: { caseId, nodeKey: 'document-products', operationId: 'resume-auto-products' } }
  expect(identifyProductScope({ kind: 'contract', sources: [currentSource], products }).summary.canConfirm).toBe(false)
  for (const r of currentRows) {
    await writes.write(actor, 'upsert_product', { caseId, product: restoreProductRow(r) }, `save-row-${r.lineNo}`,
      (writeActor, canonical) => f.service.upsert(writeActor, canonical))
  }
  expect(products.map(p => p.id)).toEqual(originalIds)
  expect(identifyProductScope({ kind: 'contract', sources: [currentSource], products }).summary).toMatchObject({ canConfirm: true, totalRows: 4, assignedRows: 4, pendingRows: 0, productCount: 4, blockers: [] })
  expect(f.documentCase.productsConfirmed).toBe(false)
  await expect(f.service.confirmProducts(f.actor, { ...f.input, expectedRevision: f.documentCase.revision, productLineIds: originalIds })).resolves.toMatchObject({ status: 'products_confirmed' })
})

it('confirms products with valid citations while other Case documents remain unassigned and parsing', async () => {
  const f = fixture()
  await expect(f.service.confirmProducts(f.actor, f.input)).resolves.toMatchObject({ status: 'products_confirmed', caseRevision: 5 })
  expect(f.documentCase).toMatchObject({ productsConfirmed: true, confirmedById: f.actor.scope.userId, confirmedAt: expect.any(Date) })
  expect(f.product.input.sourceReferences).toHaveLength(1)
})

it.each([false, true])('rejects confirmation when a product after a total is still unassigned (split: %s)', async split => {
  const f = fixture()
  f.snapshot.snapshot.chunks[0].text += '\n| 合计（第一批） | | | 1 |'
  const continuation = '| 2 | 汽车转向电机 | AUTO-STEER-001 | 1 |'
  if (split) f.snapshot.snapshot.chunks.push({ id: 'rest', text: continuation })
  else f.snapshot.snapshot.chunks[0].text += '\n' + continuation
  await expect(f.service.confirmProducts(f.actor, f.input)).rejects.toMatchObject({ code: 'product_manifest_incomplete' })
  expect(f.documentCase.productsConfirmed).toBe(false)
})

it.each(['revision', 'status', 'quote', 'source'])('still rejects invalid cited evidence: %s', async problem => {
  const f = fixture()
  if (problem === 'revision') f.source.snapshotRevision = 'r2'
  if (problem === 'status') f.source.status = 'parsing'
  if (problem === 'quote') f.product.input.sourceReferences[0].quote = 'Not in the source'
  if (problem === 'source') f.product.input.sourceReferences[0].sourceId = 'unavailable'
  await expect(f.service.confirmProducts(f.actor, f.input)).rejects.toMatchObject({ code: problem === 'quote' ? 'source_evidence_mismatch' : 'source_revision_stale' })
  expect(f.documentCase.productsConfirmed).toBe(false)
})
it.each([[], ['another-product'], ['duplicate', 'duplicate']].map(productLineIds => ({ productLineIds })))('retains exact product manifest validation: $productLineIds', async ({ productLineIds }) => {
  const f = fixture()
  await expect(f.service.confirmProducts(f.actor, { ...f.input, productLineIds })).rejects.toMatchObject({ code: 'product_manifest_mismatch' })
  expect(f.documentCase.productsConfirmed).toBe(false)
})

it('preserves original row cells through a manual product correction that omits rawExtraction', async () => {
  const f = fixture()
  const rows = sourceProductRows({ id: f.source.id, revision: 'r1', chunks: [{ id: 'products', text: '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 1 |' }] })
  expect(rows).toHaveLength(1)
  f.product.input.rawExtraction = { schemaVersion: 1, rows }
  const { rawExtraction: original, ...form } = f.product.input
  await f.service.upsert(f.actor, { caseId: f.input.caseId, productLineId: f.product.id, expectedRevision: 1, operationId: 'correct-product-name', product: { ...form, name: '汽车驱动电机（复核）' } })
  expect(f.product.input.name).toBe('汽车驱动电机（复核）')
  expect(f.product.input.rawExtraction).toEqual(original)
})
it('does not retain original rows from a source revision removed during correction', async () => {
  const f = fixture()
  f.product.input.rawExtraction = { schemaVersion: 1, rows: sourceProductRows({ id: f.source.id, revision: 'old', chunks: [{ id: 'products', text: '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 1 |' }] }) }
  const { rawExtraction: _old, ...form } = f.product.input
  await f.service.upsert(f.actor, { caseId: f.input.caseId, productLineId: f.product.id, expectedRevision: 1, operationId: 'refresh-product-source', product: form })
  expect(f.product.input.rawExtraction).toBeUndefined()
})

it('rejects a direct confirmation of every saved product when the source still has an unsaved row', async () => {
  const f = fixture()
  f.snapshot.snapshot.chunks[0].text += '\n| 2 | 汽车驱动电机 | AUTO-MOTOR-002 | 1 |'
  await expect(f.service.confirmProducts(f.actor, f.input)).rejects.toMatchObject({ code: 'product_manifest_incomplete' })
  expect(f.documentCase.productsConfirmed).toBe(false)
})

it.each(['1250', 'UNKNOWN', ' unknown '])('keeps legacy invalid units reviewable but rejects saving or confirming them (%s)', async unit => {
  const f = fixture()
  f.product.input.unit = unit
  await expect(f.service.confirmProducts(f.actor, f.input)).rejects.toMatchObject({ code: 'product_manifest_incomplete' })
  expect(f.documentCase.productsConfirmed).toBe(false)
  await expect(f.service.upsert(f.actor, { ...f.input, productLineId: f.product.id, expectedRevision: 1, product: f.product.input })).rejects.toMatchObject({ code: 'product_unit_invalid' })
  f.product.input.unit = 'SET'
  await expect(f.service.confirmProducts(f.actor, f.input)).resolves.toMatchObject({ status: 'products_confirmed' })
})

it('audits a current fragment exclusion without confirming products and rejects foreign fragments', async () => {
  const f = fixture()
  f.snapshot.snapshot.chunks.push({ id: 'reference', text: '| 序号 | 产品名称 | 数量 |\n| 见附表 | 汽车产品见附表 | 见附表 |' })
  const scope = identifyProductScope({ kind: 'contract', products: [f.product], sources: [{ id: f.source.id, name: '汽车合同', status: f.source.status, revision: 'r1', chunks: f.snapshot.snapshot.chunks }] })
  const review = { fingerprint: scope.summary.fingerprint, excludedTableIds: [], excludedRowIds: [], reviewedSourceIds: [], excludedFragmentIds: ['f'.repeat(64)], reason: '汽车合同附表引用已核对' }
  await expect(f.service.reviewProductScope(f.actor, { ...f.input, review })).rejects.toMatchObject({ code: 'product_scope_review_invalid' })
  await expect(f.service.reviewProductScope(f.actor, { ...f.input, review: { ...review, excludedFragmentIds: [scope.unprojected[0].fragmentId] } })).resolves.toMatchObject({ status: 'product_scope_reviewed' })
  expect(f.documentCase.productsConfirmed).toBe(false)
  expect(f.documentCase.productScopeReview).toMatchObject({ reviewedBy: 'user', excludedFragmentIds: [scope.unprojected[0].fragmentId], reason: review.reason })
  await expect(f.service.confirmProducts(f.actor, { ...f.input, expectedRevision: f.documentCase.revision, operationId: 'confirm-after-scope-review' })).resolves.toMatchObject({ status: 'products_confirmed' })
})


it('commits a handed-off row correction independently and rejects a late automatic overwrite after reread', async () => {
  const f = fixture(), sourceRow = f.product.input.rawExtraction!.rows[0]
  const task = Object.assign(new ProductIntakeTaskEntity(), { status: 'running', state: { executionOperationId: 'intake-1', rows: {
    [sourceRow.rowId]: { sourceRevision: sourceRow.sourceRevision, status: 'automatic', revision: 2, executionOperationId: 'intake-1' }
  } } })
  jest.mocked(f.ds.getRepository(ProductIntakeTaskEntity).findOneBy).mockResolvedValue(task)
  jest.spyOn(f.ds.getRepository(ProductIntakeTaskEntity), 'save').mockImplementation(async value => value as never)
  const rowState = task.state.rows![sourceRow.rowId]
  handoffIntakeRow(rowState, 'intake-1', 'model_requires_review')
  const original = structuredClone(f.product.input)
  f.documentCase.revision = 8
  await f.service.upsert(f.actor, { caseId: f.input.caseId, productLineId: f.product.id, expectedRevision: 1,
    expectedRowRevision: 3, operationId: 'human-row-correction', product: { ...f.product.input, model: 'AUTO-MOTOR-REVIEWED' } })
  expect(f.product.input.model).toBe('AUTO-MOTOR-REVIEWED')
  expect(rowState).toMatchObject({ status: 'resolved', revision: 4 })
  const lateActor: DocumentActor = { ...f.actor, surface: 'agent', execution: { caseId: f.input.caseId, nodeKey: 'document-products', operationId: 'intake-1' } }
  await expect(f.service.upsert(lateActor, { caseId: f.input.caseId, productLineId: f.product.id, expectedRevision: f.product.revision,
    expectedRowRevision: rowState.revision, operationId: 'late-reread-save', product: original })).rejects.toMatchObject({ code: 'product_row_not_owned' })
  expect(f.product.input.model).toBe('AUTO-MOTOR-REVIEWED')
  await expect(f.service.upsert(f.actor, { caseId: f.input.caseId, productLineId: f.product.id, expectedRevision: f.product.revision,
    expectedRowRevision: 3, operationId: 'second-human-save', product: original })).rejects.toMatchObject({ code: 'product_row_revision_conflict' })
})

it('creates a manually corrected review row once when the successful reply is lost', async () => {
  const f = fixture(), row = f.product.input.rawExtraction!.rows[0]
  const task = Object.assign(new ProductIntakeTaskEntity(), { status: 'running', state: { executionOperationId: 'intake-1', rows: {
    [row.rowId]: { sourceRevision: row.sourceRevision, status: 'review', revision: 3, reason: 'quantity_ambiguous' }
  } } })
  jest.mocked(f.ds.getRepository(ProductIntakeTaskEntity).findOneBy).mockResolvedValue(task)
  jest.spyOn(f.ds.getRepository(ProductIntakeTaskEntity), 'save').mockImplementation(async value => value as never)
  const products = f.ds.getRepository(LifecycleCaseProductEntity)
  let saved: LifecycleCaseProductEntity | undefined
  jest.mocked(products.find).mockImplementation(async () => saved ? [saved] : [])
  jest.spyOn(products, 'findOneBy').mockImplementation(async () => saved ?? null)
  jest.mocked(products.save).mockImplementation(async value => { saved = Object.assign(new LifecycleCaseProductEntity(), value, { id: f.product.id }); return saved })
  const receipts: DocumentBomOperationEntity[] = []
  const operations = f.ds.getRepository(DocumentBomOperationEntity)
  jest.mocked(operations.findOne).mockImplementation(async () => receipts[0] ?? null)
  jest.mocked(operations.save).mockImplementation(async value => { receipts.push(value as DocumentBomOperationEntity); return value as never })
  const input = { caseId: f.input.caseId, expectedRevision: 4, expectedRowRevision: 3, operationId: 'manual-row-new', rowId: row.rowId,
    product: { name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: '台' } }
  const first = await f.service.correctRow(f.actor, input)
  expect(first.productLineId).toBe(f.product.id)
  await expect(f.service.correctRow(f.actor, input)).resolves.toEqual(first)
  expect(products.save).toHaveBeenCalledTimes(2)
  expect(receipts).toHaveLength(1)
  expect(saved!.input.rawExtraction!.rows[0].rowId).toBe(row.rowId)
  expect(task.state.rows![row.rowId]).toMatchObject({ status: 'resolved', revision: 4 })
})
