jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { DataSource } from 'typeorm'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { DocumentBomStore, documentPayload } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentActor } from '../runtime/contracts'
import { FeatureInvestigationService } from './feature-investigation.service'
import { featureInvestigationInputSchema, featureInvestigationRecordSchema } from './contracts'
import { documentStageToolNames } from '../runtime/capability-contracts'
import { featureInvestigationTaskMessage, featureInvestigationWorkflow, FEATURE_INVESTIGATION_WORKFLOW_MARKER } from '../../assistant/prompt-workflows/feature-investigation'
import { bomEngineeringCommandProfile } from '../../assistant/prompt-workflows/feature-conflict'
import { assertConflictWorkflowLoaded } from '../conflicts/conflict-investigation.middleware'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const store = new DocumentBomStore(ds)
  const actor: DocumentActor = { scope: { tenantId: id(1), organizationId: id(2), userId: id(9) }, surface: 'agent', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], execution: { caseId: id(3), productLineId: id(4), operationId: 'single-investigation', nodeKey: 'product-feature-investigation', featureKey: 'lead_wire_count' } }
  const citation = { sourceId: id(5), sourceRevision: 'r1', chunkId: 'clause', quote: 'Automotive traction motor: six lead wires.' }
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(4), caseId: id(3), artifacts: { context: id(6) }, phase: 'features_draft', revision: 2, blockers: [], observations: [], input: { sourceReferences: [citation] } })
  const group = { contextId: id(6), operationId: actor.execution!.operationId, productRevision: 2, sources: [{ sourceId: id(5), revision: 'r1' }], features: [{ key: 'lead_wire_count' }] }
  const service = new FeatureInvestigationService(store, { group: jest.fn(async () => ({ group })) } as never)
  jest.spyOn(ds, 'transaction').mockImplementation(async (fn, work) => typeof fn === 'function' ? fn(ds.manager) : work!(ds.manager))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(3) }), documentCase: new DocumentBomCaseEntity() })
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOneByOrFail').mockResolvedValue(product)
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: id(5), snapshotRevision: 'r1', status: 'recognized' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(source)
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: [{ id: 'clause', text: citation.quote }] } })
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(snapshot)
  const records: DocumentBomArtifactEntity[] = [Object.assign(new DocumentBomArtifactEntity(), { kind: 'conflict_search', payload: { groupId: id(7), query: 'lead wires wiring terminals', sourceId: null, warnings: [], hits: [citation] } })]
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async options => records.filter(r => r.kind === (options?.where as { kind: string })?.kind))
  const reads = jest.spyOn(ds.getRepository(DocumentBomSourceReadEntity), 'find').mockResolvedValue([Object.assign(new DocumentBomSourceReadEntity(), citation)])
  const model = superBomFixture({ requirementCategories: [{ code: 'motor', name: 'Automotive motor' }], features: [{ key: 'lead_wire_count', name: 'Lead wire count', definitionRef: 'lead_wire_count', definitionRevision: 1, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], ownerKind: 'root', ownerRef: 'root', valueType: 'number', required: false }], nodes: [], rules: [], featureBindings: [] })
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(Object.assign(new DocumentBomArtifactEntity(), { id: id(6), payload: documentPayload({ model, versionId: id(10), familyId: id(11), contentHash: 'context-hash', version: '1.0' }) }))
  const artifact = jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { const a = Object.assign(new DocumentBomArtifactEntity(), { id: id(8), kind, payload }); records.push(a); return a })
  const input = featureInvestigationInputSchema.parse({ groupId: id(7), result: { outcome: 'found', summary: 'Six leads are explicitly specified for this automotive motor.', limitations: 'Human review remains required.', candidates: [{ value: 6, rationale: 'The applicable clause explicitly counts lead wires.', valueEvidence: [citation], scopeEvidence: [citation] }], supportingEvidence: [] } })
  return { service, actor, product, group, source, snapshot, records, reads, artifact, input }
}
it('publishes the single-feature workflow and exposes investigation tools without feature writes', () => {
  expect(bomEngineeringCommandProfile.commands).toContainEqual(expect.objectContaining({ name: featureInvestigationWorkflow.name }))
  expect(featureInvestigationTaskMessage({ featureKey: 'lead_wire_count' })).toMatch(/^\/bom-investigate-feature\n/)
  expect(() => assertConflictWorkflowLoaded([{ getType: () => 'human', content: featureInvestigationWorkflow.template }], FEATURE_INVESTIGATION_WORKFLOW_MARKER)).not.toThrow()
  expect(() => assertConflictWorkflowLoaded([{ getType: () => 'human', content: 'Investigate' }], FEATURE_INVESTIGATION_WORKFLOW_MARKER)).toThrow()
  const tools = documentStageToolNames('product-feature-investigation')
  expect(tools).toContain('bom_lifecycle_document_submit_feature_investigation')
  for (const name of ['document_put_feature', 'document_apply_evidence', 'document_review_feature', 'document_read_source', 'document_submit_conflict_analysis']) expect(tools).not.toContain(`bom_lifecycle_${name}`)
})
it('saves a typed sourced candidate without modifying product values, phase, revision or blockers; retries are idempotent', async () => {
  const f = fixture(); const before = JSON.stringify(f.product)
  expect(await f.service.submit(f.actor, f.input, new Map())).toMatchObject({ investigationId: id(8), outcome: 'found' })
  const report = featureInvestigationRecordSchema.parse(f.artifact.mock.calls[0][2])
  expect(report.result.candidates[0].value).toBe(6); expect(report.queries).toHaveLength(1)
  expect(JSON.stringify(f.product)).toBe(before)
  expect(await f.service.submit(f.actor, f.input, new Map())).toMatchObject({ replayed: true })
  expect(f.artifact).toHaveBeenCalledTimes(1)
})
it('saves no-result after a valid search without fabricating evidence or an optional value', async () => {
  const f = fixture(); f.records[0].payload['hits'] = []; f.reads.mockResolvedValue([])
  f.input.result = { outcome: 'not_found', summary: 'No explicit count found within this targeted search.', limitations: 'Not an exhaustive review.', candidates: [], supportingEvidence: [] }
  expect(await f.service.submit(f.actor, f.input, new Map())).toMatchObject({ outcome: 'not_found' })
  expect(f.product.observations).toEqual([]); expect(f.product.blockers).toEqual([])
})
it('accepts an encoding-only quote mismatch on the first submit, saves canonical evidence and its audit, and remains idempotent', async () => {
  const f = fixture(); const before = JSON.stringify(f.product)
  const submitted = 'Automotive traction motor\nLead wires: 6'
  const original = 'Automotive traction motor\\nLead wires: 6'
  f.snapshot.snapshot.chunks[0].text += `\n${original}`
  f.input.result.candidates[0].valueEvidence[0].quote = submitted
  expect(await f.service.submit(f.actor, f.input, new Map())).toMatchObject({ outcome: 'found', evidenceRepairCount: 1 })
  const report = featureInvestigationRecordSchema.parse(f.artifact.mock.calls[0][2])
  expect(report.result.candidates[0].valueEvidence[0].quote).toBe(original)
  expect(f.snapshot.snapshot.chunks[0].text.includes(report.result.candidates[0].valueEvidence[0].quote)).toBe(true)
  expect(report.evidenceRepairs).toEqual([{ path: 'result.candidates[0].valueEvidence[0]', reason: 'newline_encoding', submittedQuote: submitted }])
  expect(f.input.result.candidates[0].valueEvidence[0].quote).toBe(submitted)
  expect(JSON.stringify(f.product)).toBe(before)
  expect(await f.service.submit(f.actor, f.input, new Map())).toMatchObject({ replayed: true })
  expect(f.artifact).toHaveBeenCalledTimes(1)
})
it.each(['unread', 'wrong-chunk', 'changed-number', 'ambiguous', 'wrong-page'])('newline compatibility still rejects %s without saving', async failure => {
  const f = fixture(); const original = 'Automotive traction motor\\nLead wires: 6'
  const citation = f.input.result.candidates[0].valueEvidence[0]
  f.snapshot.snapshot.chunks[0].text += `\n${original}`
  citation.quote = 'Automotive traction motor\nLead wires: 6'
  if (failure === 'unread') f.reads.mockResolvedValue([])
  if (failure === 'wrong-chunk') citation.chunkId = 'different-clause'
  if (failure === 'changed-number') citation.quote = 'Automotive traction motor\nLead wires: 3'
  if (failure === 'ambiguous') f.snapshot.snapshot.chunks[0].text += '\nAutomotive traction motor\r\nLead wires: 6'
  if (failure === 'wrong-page') citation.page = 7
  await expect(f.service.submit(f.actor, f.input, new Map())).rejects.toThrow()
  expect(f.artifact).not.toHaveBeenCalled()
})
it('returns the current investigation read tool for unrepaired citations', async () => {
  const f = fixture(); f.input.result.candidates[0].valueEvidence[0].quote = 'Unsupported automotive value'
  await expect(f.service.submit(f.actor, f.input, new Map())).rejects.toMatchObject({
    code: 'feature_investigation_evidence_invalid', message: expect.stringContaining('document_conflict_read(')
  })
})
it.each(['no-search', 'unread', 'bad-quote', 'stale-product', 'stale-source', 'wrong-type', 'view-actor', 'wrong-node', 'unviewed-image'])('rejects %s before persisting a report', async failure => {
  const f = fixture()
  if (failure === 'no-search') f.records.length = 0
  if (failure === 'unread') f.reads.mockResolvedValue([])
  if (failure === 'bad-quote') f.input.result.candidates[0].valueEvidence[0].quote = 'Invented statement'
  if (failure === 'stale-product') f.product.revision++
  if (failure === 'stale-source') f.source.snapshotRevision = 'r2'
  if (failure === 'wrong-type') f.input.result.candidates[0].value = 'six'
  if (failure === 'view-actor') f.actor.surface = 'view'
  if (failure === 'wrong-node') f.actor.execution!.nodeKey = 'product-features'
  if (failure === 'unviewed-image') f.input.result.candidates[0].valueEvidence[0].visualAssetId = 'not-viewed'
  await expect(f.service.submit(f.actor, f.input, new Map())).rejects.toThrow()
  expect(f.artifact).not.toHaveBeenCalled()
})
it.each(['not_found', 'limited', 'conflict'])('rejects an invalid candidate count for %s', outcome => {
  const f = fixture()
  expect(featureInvestigationInputSchema.safeParse({ ...f.input, result: { ...f.input.result, outcome } }).success).toBe(false)
})
