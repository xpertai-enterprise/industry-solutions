jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { DataSource } from 'typeorm'
import { DocumentBomStore } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ConflictInvestigationService, researchFindingsInput } from './conflict-investigation.service'
import { planEvidenceGroups } from '../runtime/evidence-groups'
import type { DocumentActor } from '../runtime/contracts'
import type { z } from 'zod/v3'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const store = new DocumentBomStore(ds)
  const actor: DocumentActor = { scope: { tenantId: id(1), organizationId: id(2) }, surface: 'agent', agentKey: 'Agent_BomEngineer', features: [], execution: { caseId: id(3), productLineId: id(4), operationId: 'research', nodeKey: 'product-feature-conflict', featureKey: 'connector' } }
  const chunks = [
    { id: 'scope-a', text: '# Annex A: Automotive traction motor', page: 1 }, { id: 'value-a', text: 'Use connector A.', page: 1 },
    { id: 'scope-b', text: '# Annex B: Automotive auxiliary motor', page: 2 }, { id: 'value-b', text: 'Use connector B.', page: 2 },
    ...Array.from({ length: 50 }, (_, n) => ({ id: `irrelevant-${n}`, text: 'Administrative terms', page: n + 3 }))
  ]
  const ref = (i: number) => ({ sourceId: id(5), sourceRevision: 'r1', chunkId: chunks[i].id, page: chunks[i].page, quote: chunks[i].text })
  const observations = ['A', 'B'].map((value, i) => ({ featureKey: 'connector', value, confidence: 1, evidence: [ref(i * 2 + 1)] }))
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(4), caseId: id(3), artifacts: { context: id(6) }, phase: 'features_draft', revision: 2, observations, input: { sourceReferences: [ref(1)] } })
  const group = planEvidenceGroups({ contextId: id(6), operationId: 'research', features: [{ revision: 1, definitionRef: 'connector', definitionRevision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], key: 'connector', name: 'Automotive connector', valueType: 'string', unit: '', required: false, description: '', aliases: [], options: [], optionValidation: 'warn', ownerKind: 'root', ownerRef: 'root' }], manualKeys: [], sources: [{ sourceId: id(5), revision: 'r1' }] })[0]
  const evidence = { group: jest.fn(async () => ({ group })) }
  const service = new ConflictInvestigationService(store, evidence as never)
  jest.spyOn(ds, 'transaction').mockImplementation(async (fn, work) => typeof fn === 'function' ? fn(ds.manager) : work!(ds.manager))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(3) }), documentCase: new DocumentBomCaseEntity() })
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOneByOrFail').mockResolvedValue(product)
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: id(5), snapshotRevision: 'r1', status: 'recognized' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(source)
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks } })
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOneByOrFail').mockResolvedValue(snapshot)
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(snapshot)
  const searches = jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue([Object.assign(new DocumentBomArtifactEntity(), { payload: { groupId: id(7) } })])
  const readRows = chunks.slice(0, 4).map(c => Object.assign(new DocumentBomSourceReadEntity(), { sourceId: id(5), sourceRevision: 'r1', chunkId: c.id }))
  const reads = jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'find').mockResolvedValue(readRows)
  const insert = { values: jest.fn().mockReturnThis(), orIgnore: jest.fn().mockReturnThis(), execute: jest.fn().mockResolvedValue({ identifiers: [], generatedMaps: [], raw: [] }) }
  jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'createQueryBuilder').mockReturnValue({ insert: () => insert } as never)
  const artifact = jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => Object.assign(new DocumentBomArtifactEntity(), { id: id(8), kind, payload }))
  const findings: z.infer<typeof researchFindingsInput> = observations.map((o, i) => ({ value: o.value, applicability: i ? 'not_applicable' : 'applicable', scopeReason: 'Check the automotive motor attachment scope.', valueEvidence: o.evidence, scopeEvidence: [ref(i * 2)] }))
  return { actor, service, product, source, artifact, findings, reads, readRows, searches }
}
it('reads candidate clauses and heading anchors without enumerating remaining administrative chunks', async () => {
  const f = fixture()
  const result = await f.service.read(f.actor, { groupId: id(7), sourceId: id(5), chunkId: 'value-b' })
  expect(result.chunks.map(c => c.id)).toEqual(['scope-b', 'value-b', 'irrelevant-0'])
  expect(result.scopeAnchors.map(c => c.chunkId)).toEqual(['scope-b'])
  expect(result.chunks.some(c => c.id === 'irrelevant-49')).toBe(false)
  await expect(f.service.read(f.actor, { groupId: id(7), sourceId: id(99), chunkId: 'value-b' })).rejects.toMatchObject({ code: 'document_evidence_source_forbidden' })
})
it('reads the bound gap investigation without requiring an invented feature key', async () => {
  const f = fixture()
  const actor: DocumentActor = { ...f.actor, execution: { ...f.actor.execution!, nodeKey: 'product-feature-investigation', featureKey: undefined, gapId: id(9) } }
  await expect(f.service.read(actor, { groupId: id(7), sourceId: id(5), chunkId: 'value-b' })).resolves.toHaveProperty('chunks')
  for (const execution of [
    { ...actor.execution!, featureKey: 'connector' },
    { ...actor.execution!, gapId: undefined },
    { ...actor.execution!, nodeKey: 'product-feature-conflict' }
  ]) await expect(f.service.read({ ...actor, execution }, { groupId: id(7), sourceId: id(5), chunkId: 'value-b' })).rejects.toMatchObject({ code: 'conflict_analysis_scope_mismatch' })
})
it('persists the new original evidence separately without mutating product values or revision', async () => {
  const f = fixture(); const before = JSON.stringify(f.product)
  const result = await f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())
  expect(result.researchId).toBe(id(8))
  expect(result.submissionGuide.recommendationInputReady).toBe(true)
  expect(result.submissionGuide.signals).toHaveLength(4)
  expect(f.artifact.mock.calls[0][1]).toBe('conflict_research')
  expect(JSON.stringify(f.product)).toBe(before)
})
it('saves incomplete investigation as evidence but explains what is missing before recommendation', async () => {
  const f = fixture(); f.findings[1].scopeEvidence = []
  const result = await f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())
  expect(result.researchId).toBe(id(8))
  expect(result.submissionGuide.recommendationInputReady).toBe(false)
  expect(result.submissionGuide.issues.join()).toContain('findings[1].scopeEvidence ("B")')
  expect(result.submissionGuide.nextAction).toContain('undecidable')
})
it('locates a quote assigned to the wrong overlapping chunk and suggests only already-read references', async () => {
  const f = fixture(); f.findings[0].scopeEvidence[0].chunkId = 'value-a'
  await expect(f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())).rejects.toMatchObject({
    code: 'conflict_research_evidence_mismatch', message: expect.stringContaining('findings[0].scopeEvidence[0]')
  })
  try { await f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map()) }
  catch (error) { expect(String(error)).toContain('"chunkId":"scope-a"') }
  f.reads.mockResolvedValue(f.readRows.filter(r => r.chunkId !== 'scope-a'))
  try { await f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map()) }
  catch (error) { expect(String(error)).toContain('本次已读取的引用：[]') }
  expect(f.artifact).not.toHaveBeenCalled()
})
it('reports all unread and spliced citations with exact repair calls before saving anything', async () => {
  const f = fixture()
  f.reads.mockResolvedValue(f.readRows.filter(r => r.chunkId !== 'scope-b'))
  f.findings[0].scopeEvidence[0].quote = '# Annex A ... Use connector A.'
  await expect(f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())).rejects.toMatchObject({
    code: 'conflict_research_unread_evidence',
    message: expect.stringContaining('findings[1].scopeEvidence[0]')
  })
  try { await f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map()) }
  catch (error) {
    expect(String(error)).toContain('findings[0].scopeEvidence[0]')
    expect(String(error)).toContain(`document_conflict_read({"groupId":"${id(7)}","sourceId":"${id(5)}","chunkId":"scope-b"})`)
    expect(String(error)).toContain('不要添加省略号')
  }
  expect(f.artifact).not.toHaveBeenCalled()
  // After actually reading and copying the literal text, the same findings can be saved.
  f.reads.mockResolvedValue(f.readRows)
  f.findings[0].scopeEvidence[0].quote = '# Annex A: Automotive traction motor'
  await expect(f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())).resolves.toMatchObject({
    submissionGuide: { recommendationInputReady: true }
  })
})
it.each(['search', 'original-read', 'scope-read', 'source-revision', 'quote', 'unviewed-image', 'old-image-receipt'])('rejects missing or fabricated %s evidence', async failure => {
  const f = fixture()
  if (failure === 'search') f.searches.mockResolvedValue([])
  if (failure === 'original-read') f.reads.mockResolvedValue(f.readRows.filter(r => r.chunkId !== 'value-a'))
  if (failure === 'scope-read') f.reads.mockResolvedValue(f.readRows.filter(r => r.chunkId !== 'scope-b'))
  if (failure === 'source-revision') f.source.snapshotRevision = 'r2'
  if (failure === 'quote') f.findings[0].scopeEvidence[0].quote = 'This fabricated rule applies to all products'
  if (failure === 'unviewed-image') f.findings[0].scopeEvidence[0].visualAssetId = 'unviewed'
  if (failure === 'old-image-receipt') f.findings[0].scopeEvidence[0].visualReceiptId = id(33)
  await expect(f.service.save(f.actor, { groupId: id(7), findings: f.findings }, new Map())).rejects.toThrow()
  expect(f.artifact).not.toHaveBeenCalled()
})
