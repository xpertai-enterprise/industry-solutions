jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { DataSource } from 'typeorm'
import { DocumentBomStore, documentHash, documentPayload, type DocumentTransaction } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { featureGapSchema } from '../evolution/contracts'
import { resolveRequirement, resolveRequirementSchema, clarificationResolved } from './requirement-resolution'
import { featureInvestigationRecordSchema } from './contracts'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const evidence = [{ sourceId: id(5), sourceRevision: 'r1', chunkId: 'appendix', quote: 'AUTO-MOTOR-A excludes the cold-start option.' }]
  const detail = { subject: 'Automotive cold start', condition: 'Cold-start option selected', applicability: 'does_not_apply', strength: 'mandatory', relation: 'exception', relatedClause: 'Option schedule', constraint: '', unresolved: [] }
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: id(6), caseId: id(3), productLineId: id(4), contextArtifactId: id(7), status: 'open', input: featureGapSchema.parse({ category: 'clarification', label: 'Cold start', value: null, explanation: 'Option applicability needs review', detail, evidence }) })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(4), caseId: id(3), revision: 2, phase: 'features_draft', artifacts: { context: id(7) }, observations: [], blockers: [], input: { name: 'Automotive motor', model: 'AUTO-MOTOR-A', sourceReferences: evidence }, extractionComplete: true })
  const report = Object.assign(new DocumentBomArtifactEntity(), { id: id(8), kind: 'feature_investigation', payload: documentPayload(featureInvestigationRecordSchema.parse({ gapId: gap.id, groupId: id(9), contextId: id(7), operationId: 'investigation', productRevision: 2, sourceHash: documentHash(product.input.sourceReferences), workflowHash: 'workflow', requestHash: 'request', result: { outcome: 'requires_clarification', summary: 'The option is explicitly excluded', limitations: '', candidates: [], supportingEvidence: [], requirements: [{ detail, evidence }] }, queries: [], sources: [{ sourceId: id(5), revision: 'r1' }], readReferences: [], previous: [] })) })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(3) }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { tenantId: id(1), organizationId: id(2), userId: id(10) }, agentKey: 'Agent_BomEngineer', surface: 'view', features: ['bom_lifecycle.document_engineering'] } }
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'findOneByOrFail').mockResolvedValue(gap)
  const siblings = jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  const save = jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'save').mockResolvedValue(gap)
  jest.spyOn(store, 'requireArtifact').mockResolvedValue(report)
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { snapshotRevision: 'r1', status: 'recognized' })
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(source)
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: [{ id: 'appendix', text: evidence[0].quote }] } }))
  let resolution: DocumentBomArtifactEntity | null = null
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { resolution = Object.assign(new DocumentBomArtifactEntity(), { id: id(11), kind, payload }); return resolution })
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'findOneBy').mockImplementation(async () => resolution)
  const persist = jest.fn(async () => Object.assign(new ProductRequirementGapEntity(), { id: id(12) }))
  const input = resolveRequirementSchema.parse({ caseId: id(3), productLineId: id(4), operationId: 'review-automotive', expectedRevision: 2, gapId: gap.id, investigationId: report.id, requirementIndex: 0, decision: 'not_applicable', reason: 'The option schedule explicitly excludes cold start for this motor.' })
  return { store, tx, gap, product, report, source, save, persist, input, siblings }
}
it('retains the original requirement and human evidence, then invalidates downstream confirmation', async () => {
  const f = fixture(), original = documentHash(f.gap.input)
  await resolveRequirement(f.store, f.tx, f.input, f.persist)
  expect(f.gap.status).toBe('resolved'); expect(documentHash(f.gap.input)).toBe(original)
  expect(f.gap.resolvedById).toBe(f.tx.actor.scope.userId)
  expect(f.product.extractionComplete).toBe(false); expect(f.persist).not.toHaveBeenCalled()
  expect(await clarificationResolved(f.tx, f.gap)).toBe(true)
  f.product.input.model = 'AUTO-MOTOR-B'
  expect(await clarificationResolved(f.tx, f.gap)).toBe(false)
})
it.each(['revision', 'source', 'scope'])('rejects a stale %s before resolving', async kind => {
  const f = fixture()
  if (kind === 'revision') f.product.revision++
  if (kind === 'source') f.source.snapshotRevision = 'r2'
  if (kind === 'scope') f.report.payload['gapId'] = id(20)
  await expect(resolveRequirement(f.store, f.tx, f.input, f.persist)).rejects.toThrow()
  expect(f.save).not.toHaveBeenCalled()
})
it('cannot close unknown applicability or reinterpret it as absence', async () => {
  const f = fixture(), record = featureInvestigationRecordSchema.parse(f.report.payload)
  record.result.requirements[0].detail.applicability = 'unknown'; f.report.payload = documentPayload(record)
  await expect(resolveRequirement(f.store, f.tx, f.input, f.persist)).rejects.toMatchObject({ code: 'requirement_still_ambiguous' })
  expect(f.save).not.toHaveBeenCalled()
})

it('resolves equivalent legacy clauses together while retaining their separate evidence and resolution artifacts', async () => {
  const f = fixture()
  const duplicate = Object.assign(new ProductRequirementGapEntity(), f.gap, { id: id(21), input: { ...f.gap.input, evidence: [{ ...f.gap.input.evidence[0], chunkId: 'duplicate-clause' }] } })
  const different = Object.assign(new ProductRequirementGapEntity(), f.gap, { id: id(22), input: { ...f.gap.input, detail: { ...f.gap.input.detail!, condition: 'Different automotive option' } } })
  f.siblings.mockResolvedValue([f.gap, duplicate, different])
  await resolveRequirement(f.store, f.tx, f.input, f.persist)
  expect(f.save).toHaveBeenCalledTimes(2)
  expect(duplicate.status).toBe('resolved')
  expect(different.status).toBe('open')
  expect(duplicate.input.evidence[0].chunkId).toBe('duplicate-clause')
  expect(f.store.artifact).toHaveBeenNthCalledWith(2, f.tx, 'requirement_resolution', expect.objectContaining({ gapId: duplicate.id, gapHash: documentHash(duplicate.input) }))
})
