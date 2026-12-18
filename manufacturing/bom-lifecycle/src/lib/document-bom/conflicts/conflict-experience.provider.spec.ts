import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ EvolutionTargetProviderStrategy: () => () => undefined, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import { DataSource } from 'typeorm'
import type { EvolutionChangeOperation } from '@xpert-ai/contracts'
import { ConflictExperienceProvider } from './conflict-experience.provider'
import { ConflictExperienceEntity } from './conflict-experience.entity'
import { CONFLICT_EXPERIENCE_TARGET, conflictEvidence } from './conflict-experience.service'
import { conflictAnalysisSchema } from './contracts'
import { conflictFingerprint } from './conflict-policy'
import { DocumentBomStore, documentHash } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { parseSuperBomModel } from '../../domain/super-bom-model'
const uid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12,'0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const store = new DocumentBomStore(ds); const provider = new ConflictExperienceProvider(store)
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电机' }], features: [{revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'sensor', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'sensor', name: '汽车电机测温', requirementCategoryCode: 'motor', valueType: 'string' }], nodes: [], rules: [], featureBindings: [] }))
  const observations = ['NONE','PTC'].map((value, i) => ({ featureKey: 'sensor', value, confidence: 1, evidence: [{ sourceId: uid(3), sourceRevision: 'r1', chunkId: `c${i}`, quote: i ? '汽车电机绕组变更：带 PTC 测温' : '汽车电机输入表：无定子测温' }] }))
  const payload = conflictAnalysisSchema.parse({ candidate: { featureKey: 'sensor', selectedValue: 'PTC', rationale: '汽车电机测试候选；真实选择必须由人工结合双方资料确认。', limitations: '仅验证同类汽车电机文档冲突的适用条件，不用于实际生产。', signals: observations.map(o => ({ value: o.value, quoteContains: o.evidence[0].quote })) }, familyId: uid(4), definitionHash: documentHash(getSuperBomFeatures(model)[0]), contextId: uid(5), caseKind: 'technical_notice', conflictHash: conflictFingerprint(observations, 'sensor'), observations })
  const analysis = Object.assign(new DocumentBomArtifactEntity(), { id: uid(6), caseId: uid(1), productLineId: uid(2), kind: 'conflict_analysis', payload, contentHash: documentHash(payload) })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: uid(5), productLineId: uid(2), kind: 'context', payload: { model, familyId: uid(4), versionId: uid(8), version: '1', contentHash: 'model-hash' } })
  const request = Object.assign(new ConflictExperienceEntity(), { id: uid(7), analysisId: analysis.id, caseId: uid(1), productLineId: uid(2), familyId: uid(4), featureKey: 'sensor', candidateHash: analysis.contentHash, status: 'prepared' })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: uid(2), caseId: uid(1), phase: 'features_draft', artifacts: { context: context.id }, observations })
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: uid(3), snapshotRevision: 'r1', status: 'recognized' })
  const snapshot = Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: observations.map(o => ({ id: o.evidence[0].chunkId, text: o.evidence[0].quote })) } })
  jest.spyOn(ds, 'transaction').mockImplementation(async (fn, work) => typeof fn === 'function' ? fn(ds.manager) : work!(ds.manager))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: uid(1), caseNo: 'CASE-001' }), documentCase: Object.assign(new DocumentBomCaseEntity(), { kind: 'technical_notice' }) })
  jest.spyOn(ds.getRepository(ConflictExperienceEntity), 'findOne').mockResolvedValue(request)
  const save = jest.spyOn(ds.getRepository(ConflictExperienceEntity), 'save').mockImplementation(async () => request)
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'findOneByOrFail').mockResolvedValue(analysis)
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'findOne').mockResolvedValue(context)
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOneByOrFail').mockResolvedValue(product)
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(source)
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(snapshot)
  const scope = { type: 'organization' as const, key: 'org', dimensions: { productFamily: uid(4), feature: 'sensor' } }
  const now = new Date().toISOString()
  const operation: EvolutionChangeOperation = { context: { tenantId: 'tenant', organizationId: 'org', targetId: CONFLICT_EXPERIENCE_TARGET, scope, correlationId: 'test', actor: { actorId: 'reviewer', actorType: 'human' } }, change: { contractVersion: 3, strategy: { definition: provider.descriptor.strategies![0], hash: 'strategy', riskLevel: 'R3', providerKey: provider.descriptor.providerKey, providerVersion: '1' }, sourceKind: 'business_evidence', learningEventIds: [], candidateInput: {}, datasetSnapshotIds: {}, stages: [], changeId: 'EVO-TEST', targetId: CONFLICT_EXPERIENCE_TARGET, requestId: request.id, scope, baseline: { resourceId: context.id, version: '1', hash: payload.conflictHash }, evidence: conflictEvidence(request, payload), evidenceHash: 'sha256:platform-frozen-evidence-hash', status: 'preparing', jobId: 'job', createdBy: 'tester', createdAt: now, updatedAt: now } }
  const test = async () => { operation.change.candidate = await provider.prepare(operation); operation.change.evaluation = await provider.evaluate(operation) }
  const approve = () => { operation.change.approval = { approvalId: 'APPROVAL', candidateId: 'candidate', candidateHash: request.candidateHash, evaluationRunId: request.evaluation!.runId, scope, decision: 'approved', actorId: 'reviewer', actorRole: 'admin', reason: '仅限隔离汽车测试用例的人工核对', decidedAt: now } }
  return { provider, request, product, source, analysis, operation, save, test, approve }
}
it('prepares, tests, human-publishes once and recovers the same receipt after product adoption', async () => {
  const f = fixture(); await f.test()
  const evaluation = await f.provider.evaluate(f.operation)
  expect(evaluation.evidenceHash).toBe(f.operation.change.evidenceHash)
  expect(evaluation.candidateHash).toBe(f.operation.change.candidate!.artifact.hash)
  expect(evaluation.baselineHash).toBe(f.operation.change.baseline.hash)
  expect(evaluation.runId).toBe(f.request.evaluation!.runId); expect(evaluation.passed).toBe(true)
  f.approve(); const receipt = await f.provider.publish(f.operation)
  expect(f.request.status).toBe('published')
  f.product.observations = [f.product.observations[1]]
  expect(await f.provider.publish(f.operation)).toEqual(receipt)
  expect(f.request.receipt).toEqual(receipt)
})
it.each(['agent','approval','failed-test','candidate','source','conflict','context','family','evidence','rejected'])('blocks %s from publishing the experience', async kind => {
  const f = fixture(); await f.test(); f.approve(); f.save.mockClear()
  if (kind === 'agent') f.operation.context.actor.actorType = 'agent'
  if (kind === 'approval') f.operation.change.approval!.candidateHash = 'different'
  if (kind === 'failed-test') f.request.evaluation!.passed = false
  if (kind === 'candidate') f.operation.change.candidate!.artifact.hash = 'different'
  if (kind === 'source') f.source.snapshotRevision = 'r2'
  if (kind === 'conflict') f.product.observations = [f.product.observations[0]]
  if (kind === 'context') f.product.artifacts.context = uid(10)
  if (kind === 'family') f.operation.change.scope.dimensions!['productFamily'] = uid(10)
  if (kind === 'evidence') f.operation.change.evidence = []
  if (kind === 'rejected') f.request.status = 'rejected'
  await expect(f.provider.publish(f.operation)).rejects.toThrow()
  expect(f.request.receipt).toBeUndefined(); expect(f.save).not.toHaveBeenCalled()
})
