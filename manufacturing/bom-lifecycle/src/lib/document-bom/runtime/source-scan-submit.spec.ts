jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { DataSource } from 'typeorm'
import { submitSourceScan } from './source-scan-submit'
import { sourceScanContext } from './source-scan-context'
import { DocumentAgentWrites } from './agent-writes'
import { DocumentBomStore } from './document-bom.store'
import { DocumentBomCaseEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { studioRuntimeSchema, documentFeatureContractSchema } from './ui-contracts'
import { createDocumentBomPreview } from '../preview'
import { evidenceRefs } from './evidence-refs'
import { DOCUMENT_ACTION_SCHEMAS, type DocumentActionKey } from './actions'
import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentActor, DocumentMutationReceipt } from './contracts'

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds), writes = new DocumentAgentWrites()
  const caseId = '10000000-0000-4000-8000-000000000001', productLineId = '20000000-0000-4000-8000-000000000001', sourceId = '30000000-0000-4000-8000-000000000001'
  const source = { id: sourceId, name: '汽车测试要求', status: 'recognized', revision: 'R1', chunks: [{ id: 'auto-1', text: '汽车电机采用液冷' }, { id: 'auto-2', text: '汽车文档版本索引' }] }
  const runtime = studioRuntimeSchema.parse({ caseRevision: 1, completed: false, contexts: [], cases: [], permissions: [], productsConfirmed: true, products: [{ id: productLineId, revision: 1, phase: 'features_draft', input: { lineNo: '1', name: '汽车电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId, sourceRevision: 'R1', chunkId: 'auto-1', quote: source.chunks[0].text }] }, artifacts: { context: 'context' }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], materialRequests: [] }], sources: [source] })
  const product = Object.assign(new LifecycleCaseProductEntity(), runtime.products[0], { caseId })
  const actor: DocumentActor = { surface: 'agent', scope: { tenantId: 'tenant', organizationId: 'org' }, agentKey: 'Agent_BomEngineer', execution: { caseId, productLineId, operationId: 'scan-1', nodeKey: 'product-features' } }
  jest.spyOn(ds, 'transaction').mockImplementation(async work => { if (typeof work !== 'function') throw new Error('Unexpected isolation'); return work(ds.manager) })
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }) })
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOneByOrFail').mockResolvedValue(product)
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOneBy').mockResolvedValue(Object.assign(new LifecycleSourceDocumentEntity(), { snapshotRevision: 'R1', status: 'recognized' }))
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOneBy').mockResolvedValue(Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: source.chunks } }))
  const read = jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'findOneBy').mockResolvedValue(new DocumentBomSourceReadEntity())
  writes.observe(caseId, 1, [{ id: productLineId, revision: 1, lineNo: '1' }], false)
  const receipts = new Map<string, DocumentMutationReceipt>()
  const execute = jest.fn(async (_actor: DocumentActor, key: DocumentActionKey, input: unknown): Promise<DocumentMutationReceipt> => {
    const canonical = DOCUMENT_ACTION_SCHEMAS[key].parse(input)
    const replay = receipts.get(canonical.operationId)
    if (replay) return replay
    expect(canonical.expectedRevision).toBe(product.revision)
    const receipt = { caseId, productLineId, revision: ++product.revision, caseRevision: product.revision, status: 'saved', blockers: [] }
    receipts.set(canonical.operationId, receipt)
    return receipt
  })
  const coverage = { sourceId, sourceRevision: 'R1', chunkId: 'auto-1', disposition: 'requirements', explanation: '逐条核对汽车产品资料与适用要求' }
  const gap = { label: '液冷要求', category: 'new_feature', value: '液冷', engineeringImpact: true, evidence: [{ refId: evidenceRefs([source])[0].refId, applicability: 'product' }] }
  const input = { caseId, productLineId, results: [{ coverage, gaps: [gap] }, { coverage: { ...coverage, chunkId: 'auto-2', disposition: 'reference_only' }, gaps: [] }] }
  const deps = { store, writes, execute, get: async () => ({ item: createDocumentBomPreview('contract'), runtime }) }
  return { input, deps, actor, read, runtime, source, product, receipts }
}

it('saves batch gaps before coverage and preserves server revisions and transport retry identities', async () => {
  const f = fixture()
  const result = await submitSourceScan(f.input, f.actor, 'call-1', f.deps)
  expect(result.items.map(i => i.status)).toEqual(['reviewed', 'reviewed'])
  expect(f.deps.execute.mock.calls.map(c => c[1])).toEqual(['put_requirement_gap', 'review_source_chunk', 'review_source_chunk'])
  expect(f.deps.execute.mock.calls[0][2]).toMatchObject({ gap: { evidence: [{ chunkId: 'auto-1', quote: '汽车电机采用液冷' }] }, expectedRevision: 1 })
  expect(f.read).toHaveBeenCalledWith(expect.objectContaining({ productScope: f.input.productLineId, operationId: 'scan-1', tenantId: 'tenant', organizationId: 'org' }))
  await submitSourceScan(f.input, f.actor, 'call-1', f.deps)
  expect(f.receipts.size).toBe(3)
  expect(f.product.revision).toBe(4)
})

it('rejects a valid reference from the wrong chunk before any of that chunk is saved, while retaining sibling success', async () => {
  const f = fixture()
  f.input.results[0].gaps[0].evidence[0].refId = evidenceRefs([f.source])[1].refId
  const result = await submitSourceScan(f.input, f.actor, 'call-1', f.deps)
  expect(result.items).toMatchObject([{ status: 'failed', code: 'scan_evidence_chunk_mismatch' }, { status: 'reviewed' }])
  expect(f.deps.execute.mock.calls.map(c => c[1])).toEqual(['review_source_chunk'])
})

it('does not mark a chunk reviewed when gap persistence fails, and rejects unread chunks', async () => {
  const f = fixture()
  f.deps.execute.mockRejectedValueOnce(new DomainRuleViolation('gap_invalid', 'Invalid automotive requirement'))
  expect((await submitSourceScan(f.input, f.actor, 'call-1', f.deps)).items).toMatchObject([{ status: 'failed', code: 'gap_invalid' }, { status: 'reviewed' }])
  expect(f.deps.execute.mock.calls.map(c => c[1])).toEqual(['put_requirement_gap', 'review_source_chunk'])
  f.deps.execute.mockClear(); f.read.mockResolvedValue(null)
  expect((await submitSourceScan(f.input, f.actor, 'call-2', f.deps)).items.every(i => i.code === 'coverage_read_required')).toBe(true)
  expect(f.deps.execute).not.toHaveBeenCalled()
})

it('projects a compact scan vocabulary without repeating hundreds of enum catalogs', () => {
  const f = fixture()
  f.runtime.products[0].featureContract = Array.from({ length: 300 }, (_, i) => documentFeatureContractSchema.parse({ key: `auto_${i}`, name: `汽车参数 ${i}`, valueType: 'string', unit: '', revision: 1, definitionRef: `auto_${i}`, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], description: '汽车参数含义'.repeat(100), options: [] }))
  const compact = sourceScanContext(f.runtime, f.input.productLineId)
  expect(compact.product.fields).toHaveLength(300)
  expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(f.runtime.products[0]).length / 5)
  expect(JSON.stringify(compact)).not.toContain('featureContract')
  expect(() => sourceScanContext(f.runtime, 'other-product')).toThrow('does not belong')
})
