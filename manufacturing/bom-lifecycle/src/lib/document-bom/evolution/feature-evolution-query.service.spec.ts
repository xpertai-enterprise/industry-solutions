jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', EvolutionChangeRuntimeCapability: 'evolution' }))
import { DataSource } from 'typeorm'
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { FeatureEvolutionQueryService } from './feature-evolution-query.service'
import { ProductRequirementGapEntity, FeatureChangeRequestEntity, ProductModelAdoptionEntity } from './entities'
import { LifecycleAgentExecutionEntity, LifecycleSourceDocumentEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { DocumentBomStore, documentPayload } from '../runtime/document-bom.store'
import { emptySuperBomModel, upsertSuperBomFeature, superBomFeatureSchema } from '../../domain/super-bom-model'
import { featureGapSchema } from './contracts'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'

it('reclassifies a saved alias as an existing field association as extraction and human confirmation progress', async () => {
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'reviewer-auto' }
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'electrical', name: '汽车电机电气性能', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ key: 'efficiency_class', name: '汽车电机能效等级', valueType: 'enum', options: [{ value: 'IE3' }], ownerKind: 'root', ownerRef: 'root', definitionRef: 'efficiency_class', definitionRevision: 1, revision: 1, categoryKey: 'electrical', purposes: ['display'], requirementCategoryCode: 'electrical' }))
  const evidence = [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'auto-clause', quote: '汽车电机能效等级为 IE3。' }]
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap-auto', caseId: 'case-auto', productLineId: 'product-auto', contextArtifactId: 'context-auto', status: 'open', input: featureGapSchema.parse({ category: 'alias', featureKey: 'efficiency_class', label: '能效等级 IE3', value: 'IE3', explanation: '已有汽车电机能效字段', evidence }) })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: gap.productLineId, caseId: gap.caseId, artifacts: { context: gap.contextArtifactId }, observations: [], input: { sourceReferences: evidence } })
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: gap.contextArtifactId, productLineId: gap.productLineId, payload: documentPayload({ model, familyId: '22222222-2222-4222-8222-222222222222', versionId: '33333333-3333-4333-8333-333333333333', version: '1', contentHash: 'auto-hash' }) })
  for (const entity of [OutboxEventEntity, LifecycleAgentExecutionEntity, FeatureChangeRequestEntity, ProductModelAdoptionEntity]) jest.spyOn(ds.getRepository(entity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([product])
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async options => options?.where && !Array.isArray(options.where) && options.where.kind === 'context' ? [context] : [])
  const source = Object.assign(new LifecycleSourceDocumentEntity(), { id: evidence[0].sourceId, snapshotRevision: 'R1', status: 'recognized' })
  const sourceFind = jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([source])
  const query = new FeatureEvolutionQueryService(new DocumentBomStore(ds), {} as RuntimeCapabilityRegistry)
  expect((await query.get(scope, gap.caseId)).gaps[0].featureMapping?.state).toBe('available')
  product.observations = [{ featureKey: 'efficiency_class', value: 'IE3', confidence: 0.9, evidence }]
  expect((await query.get(scope, gap.caseId)).gaps[0].featureMapping?.state).toBe('identified')
  gap.status = 'adopted'; gap.resolvedById = scope.userId; product.artifacts.features = 'features-auto'
  expect((await query.get(scope, gap.caseId)).gaps[0].featureMapping?.state).toBe('confirmed')
  source.snapshotRevision = 'R2'
  expect((await query.get(scope, gap.caseId)).gaps[0].featureMapping).toBeUndefined()
  expect(sourceFind).toHaveBeenCalledWith({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: gap.caseId } })
})

it('correlates every persisted candidate with the exact Case, product, gap and preparation attempt', async () => {
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([])
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap-auto', caseId: 'case-auto', productLineId: 'product-auto', status: 'proposed', draftAttempt: 1, requestId: 'new-request', input: featureGapSchema.parse({ category: 'enum_extension', label: 'Automotive motor protection', value: 'IP67', featureKey: 'protection', engineeringImpact: true, explanation: 'Source requires IP67', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'auto-chunk', quote: 'IP67' }] }) })
  const now = new Date('2026-09-01T10:00:00Z')
  const requests = [0, 1].map(attempt => Object.assign(new FeatureChangeRequestEntity(), { id: attempt ? 'new-request' : 'old-request', caseId: gap.caseId, productLineId: gap.productLineId, gapId: gap.id, attempt, baselineVersion: '1', baselineHash: 'auto-hash', candidate: {}, status: attempt ? 'pending' : 'withdrawn', createdAt: now, updatedAt: now }))
  const executions = [
    { id: 'wrong-product', productLineId: 'other-product', requestId: 'feature-evolution:gap-auto:1', status: 'failed' },
    { id: 'new-execution', productLineId: gap.productLineId, requestId: 'feature-evolution:gap-auto:1', status: 'succeeded' },
    { id: 'old-execution', productLineId: gap.productLineId, requestId: 'feature-evolution:gap-auto:0', status: 'succeeded' }
  ].map(item => Object.assign(new LifecycleAgentExecutionEntity(), { caseId: gap.caseId, operationId: gap.id, nodeKey: 'feature-model-draft', ...item }))
  const gapFind = jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  const executionFind = jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue(executions)
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue(requests)
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), {} as RuntimeCapabilityRegistry).get(scope, gap.caseId)
  expect(result.requests.map(item => [item.id, item.preparationExecutionId, item.attempt])).toEqual([['old-request', 'old-execution', 0], ['new-request', 'new-execution', 1]])
  expect(result.gaps[0].taskStatus).toBeNull() // Once submitted, the request owns progress.
  expect(gapFind).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: gap.caseId }) }))
  expect(executionFind).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: scope.tenantId, organizationId: scope.organizationId, caseId: gap.caseId, nodeKey: 'feature-model-draft' }) }))
})

it('keeps clarification resolution separate from a stale engineering plan resolution', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([])
  const input = featureGapSchema.parse({ category: 'clarification', label: '汽车电机颜色', value: '蓝色', explanation: '已通过原文专项调查澄清', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'color', quote: '外壳颜色为蓝色。' }] })
  const gaps = ['clarification', 'structure_change'].map(category => Object.assign(new ProductRequirementGapEntity(), { id: category, caseId: 'case', productLineId: 'product', status: 'resolved', resolutionArtifactId: 'resolution', input: { ...input, category } }))
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue(gaps)
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([Object.assign(new LifecycleCaseProductEntity(), { id: 'product', artifacts: { context: 'context' } })])
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([])
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), {} as RuntimeCapabilityRegistry).get({ tenantId: 'tenant', organizationId: 'org' }, 'case')
  expect(result.gaps.map(g => [g.input.category, g.status])).toEqual([['clarification', 'resolved'], ['structure_change', 'open']])
})

it('does not reload withdrawn feature changes from the evolution platform', async () => {
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([])
  const now = new Date('2026-09-01T10:00:00Z')
  const requests = [
    { id: 'withdrawn-request', status: 'withdrawn', platformChangeId: 'change-withdrawn' },
    { id: 'open-request', status: 'pending', platformChangeId: 'change-open' }
  ].map(item => Object.assign(new FeatureChangeRequestEntity(), { caseId: 'case-auto', productLineId: 'product-auto', gapId: 'gap-auto', attempt: 1, baselineVersion: '1', baselineHash: 'auto-hash', candidate: {}, createdAt: now, updatedAt: now, ...item }))
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue(requests)
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  const get = jest.fn(async () => ({ status: 'tested', updatedAt: now.toISOString(), failureReasons: [], evaluation: null, approval: null, receipt: null }))
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), { require: () => ({ get }) } as unknown as RuntimeCapabilityRegistry).get(scope, 'case-auto')
  expect(get).toHaveBeenCalledTimes(1)
  expect(get).toHaveBeenCalledWith(expect.objectContaining({ changeId: 'change-open' }))
  expect(result.requests.find(item => item.id === 'withdrawn-request')?.status).toBe('withdrawn')
})

it('returns proposals and submission failures even before a candidate or Assistant execution exists', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([])
  const now = new Date('2026-09-23T10:00:00Z')
  const proposal = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机涂装颜色', value: '蓝色', explanation: '模型尚无颜色字段', suggestion: '补充涂装颜色定义',
    evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'color', quote: '汽车电机外壳颜色为蓝色' }] })
  const requests = [null, 'queue unavailable'].map((submissionError, attempt) => Object.assign(new FeatureChangeRequestEntity(), {
    id: `request-${attempt}`, caseId: 'case-auto', productLineId: 'product-auto', gapId: 'gap-auto', attempt, baselineVersion: '1', baselineHash: 'frozen',
    status: 'pending', candidate: null, candidateHash: null, proposal, submissionError, createdAt: now, updatedAt: now
  }))
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue(requests)
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), {} as RuntimeCapabilityRegistry).get({ tenantId: 'tenant-auto', organizationId: 'org-auto' }, 'case-auto')
  expect(result.requests[0]).toMatchObject({ proposal, candidate: null, preparationExecutionId: null, status: 'pending', failureReasons: [] })
  expect(result.requests[1]).toMatchObject({ proposal, candidate: null, status: 'failed', failureReasons: ['queue unavailable'] })
})


it('identifies submitted rule feedback from its scoped artifact, not the display reason', async () => {
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto' }
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([])
  const input = featureGapSchema.parse({ category: 'alias', featureKey: 'auto_color', label: '汽车电机颜色', value: 'blue', explanation: '原文名称需映射', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'color', quote: '汽车电机颜色为蓝色' }] })
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue(['submitted', 'other'].map(id => Object.assign(new ProductRequirementGapEntity(), { id, caseId: 'case-auto', productLineId: 'product-auto', status: 'open', input, resolutionReason: 'User reason' })))
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue([])
  const findFeedback = jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue([Object.assign(new DocumentBomArtifactEntity(), { payload: { gapId: 'submitted' } })])
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), {} as RuntimeCapabilityRegistry).get(scope, 'case-auto')
  expect(result.gaps.map(gap => gap.ruleFeedbackSubmitted)).toEqual([true, false])
  expect(findFeedback).toHaveBeenCalledWith({ where: { ...scope, caseId: 'case-auto', kind: 'rule_feedback' } })
})


it('isolates an unavailable evolution provider from product Studio data', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  for (const entity of [OutboxEventEntity, ProductRequirementGapEntity, LifecycleAgentExecutionEntity, ProductModelAdoptionEntity]) jest.spyOn(ds.getRepository(entity), 'find').mockResolvedValue([])
  const now = new Date()
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue([Object.assign(new FeatureChangeRequestEntity(), { id: 'request-auto', caseId: 'case-auto', productLineId: 'product-auto', gapId: 'gap-auto', attempt: 0, baselineVersion: '1', baselineHash: 'frozen', status: 'drafted', platformChangeId: 'change-auto', createdAt: now, updatedAt: now })])
  const api = { require: () => ({ get: async () => { throw new Error('Provider unavailable') } }) } as unknown as RuntimeCapabilityRegistry
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), api).get({ tenantId: 'tenant-auto', organizationId: 'org-auto' }, 'case-auto')
  expect(result.requests[0]).toMatchObject({ status: 'drafted', statusError: 'Provider unavailable', failureReasons: [] })
})

it('uses the active request and its ChatKit reference without inheriting an older dispatch failure', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const now = new Date('2026-09-28T10:00:00Z')
  const proposal = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机颜色', value: '蓝色', explanation: '添加颜色', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'color', quote: '汽车电机颜色为蓝色' }] })
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap-auto', caseId: 'case-auto', productLineId: 'product-auto', contextArtifactId: 'context-auto', status: 'proposed', draftAttempt: 4, requestId: 'current-auto', input: proposal })
  jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'find').mockResolvedValue([
    Object.assign(new OutboxEventEntity(), { id: 'old-dispatch', caseId: gap.caseId, aggregateId: gap.productLineId, status: 'failed', payload: { contextId: gap.contextArtifactId, gapId: gap.id, automatic: false, dispatchError: 'Evolution cannot proceed: identity_mismatch' }, createdAt: now, updatedAt: now })
  ])
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(ProductModelAdoptionEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue([Object.assign(new FeatureChangeRequestEntity(), { id: gap.requestId, caseId: gap.caseId, productLineId: gap.productLineId, gapId: gap.id, attempt: 4, status: 'tested', platformChangeId: 'EVO-auto', baselineVersion: '1', baselineHash: 'baseline', createdAt: now, updatedAt: now })])
  const executionConversation = { conversationId: 'conversation-auto', threadId: 'thread-auto', executionId: 'execution-auto' }
  const get = jest.fn(async () => ({ status: 'test_failed', updatedAt: now.toISOString(), failureReasons: [], executionConversation }))
  const result = await new FeatureEvolutionQueryService(new DocumentBomStore(ds), { require: () => ({ get }) } as unknown as RuntimeCapabilityRegistry).get({ tenantId: 'tenant-auto', organizationId: 'org-auto' }, gap.caseId)
  expect(result.gaps[0]).toMatchObject({ taskError: null, taskStatus: null })
  expect(result.requests[0]).toMatchObject({ status: 'test_failed', failureReasons: [], executionConversation })
})
