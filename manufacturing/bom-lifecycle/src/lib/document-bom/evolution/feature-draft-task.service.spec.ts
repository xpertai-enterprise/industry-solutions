import type { FeatureProposalService } from './feature-proposal.service'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, AssistantTaskRuntimeCapability: 'tasks', MANAGED_QUEUE_SERVICE_TOKEN: 'queue', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import type { ManagedQueueService, PluginContext, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { buildFeatureDraftPrompt, FeatureDraftTaskService } from './feature-draft-task.service'
import type { DocumentBomStore } from '../runtime/document-bom.store'
import { assertDocumentAuthority } from '../runtime/document-bom.store'
import type { DocumentActor } from '../runtime/contracts'
import { DOCUMENT_ACTION_SCHEMAS } from '../runtime/actions'
import { DOCUMENT_BOM_ENGINEERING_FEATURE } from '../runtime/capability-contracts'
import { LifecycleCaseProductEntity, DocumentBomArtifactEntity } from '../runtime/document-bom.entities'
import { emptySuperBomModel, parseSuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'

it('delivers a queued proposal to Evolution without starting an Assistant task', async () => {
  const gap = { id: 'gap-auto', caseId: 'case-auto', requestId: 'request-auto', status: 'proposed', draftAttempt: 0 }
  const update = jest.fn()
  const store = { dataSource: { getRepository: (entity: unknown) => entity === ProductRequirementGapEntity ? { findOneByOrFail: async () => gap }
    : entity === FeatureChangeRequestEntity ? { update } : { findOneBy: async () => null } } } as unknown as DocumentBomStore
  const submit = jest.fn(async () => ({ requestId: gap.requestId }))
  const requireCapability = jest.fn()
  const service = new FeatureDraftTaskService(store, {} as ManagedQueueService, {} as PluginContext, { require: requireCapability } as unknown as RuntimeCapabilityRegistry, { submit } as unknown as FeatureProposalService)
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'engineer-auto' }
  await service.start(scope, gap.id)
  expect(submit).toHaveBeenCalledWith(scope, gap.id)
  expect(requireCapability).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: gap.requestId }), { submissionError: null })
  submit.mockRejectedValueOnce(new Error('delivery failed'))
  await expect(service.start(scope, gap.id)).rejects.toThrow('delivery failed')
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ id: gap.requestId }), { submissionError: 'delivery failed' })
})

it('supervises an already running legacy task without submitting a second proposal', async () => {
  const gap = { id: 'gap-auto', caseId: 'case-auto', status: 'open', draftAttempt: 0 }
  const store = { dataSource: { getRepository: () => ({ findOneByOrFail: async () => gap, findOneBy: async () => ({ executorXpertId: 'legacy-admin-auto' }) }) } } as unknown as DocumentBomStore
  const submit = jest.fn()
  const service = new FeatureDraftTaskService(store, {} as ManagedQueueService, {} as PluginContext, {} as RuntimeCapabilityRegistry, { submit } as unknown as FeatureProposalService)
  const reconcile = jest.spyOn(service, 'reconcile').mockResolvedValue()
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'engineer-auto' }
  await service.start(scope, gap.id)
  expect(reconcile).toHaveBeenCalledWith(scope, gap.id, 0, 0)
  expect(submit).not.toHaveBeenCalled()
})

it('queues a persisted proposal without requiring the discovering Assistant connection', async () => {
  const gap = { id: 'gap', status: 'open', caseId: 'case', productLineId: 'product', requesterAgentKey: 'Agent_BomEngineer', draftAttempt: 2, input: { category: 'new_feature' } }
  const update = jest.fn()
  const store = { dataSource: { getRepository: () => ({ findOneByOrFail: async () => gap, findOneBy: async () => null, update }) } } as unknown as DocumentBomStore
  const enqueue = jest.fn()
  const service = new FeatureDraftTaskService(store, { enqueue } as unknown as ManagedQueueService, { scopeKey: 'system:global' } as PluginContext, {} as RuntimeCapabilityRegistry, { reserve: jest.fn(async () => ({ id: 'proposal-auto' })) } as unknown as FeatureProposalService)
  const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'reviewer', xpertId: 'orchestrator' }, agentKey: 'Agent_LifecycleOrchestrator', surface: 'view', features: [DOCUMENT_BOM_ENGINEERING_FEATURE] }
  await service.schedule(actor, gap.id)
  expect(update).not.toHaveBeenCalled()
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ payload: { gapId: gap.id, attempt: 2 }, jobId: 'bom-feature-draft-gap-2' }))
})
it('requires an explicit uncovered-requirement review at the extraction action boundary', () => {
  const input = { caseId: '11111111-1111-4111-8111-111111111111', productLineId: '22222222-2222-4222-8222-222222222222', expectedRevision: 1, operationId: 'operation-001', sourceIds: ['33333333-3333-4333-8333-333333333333'] }
  expect(() => DOCUMENT_ACTION_SCHEMAS.finish_extraction.parse(input)).toThrow('uncoveredRequirements')
  expect(DOCUMENT_ACTION_SCHEMAS.finish_extraction.parse({ ...input, uncoveredRequirements: [] }).sourceIds).toEqual(input.sourceIds)
})
it('skips automatic drafts for a valid warning but still honors an explicit preparation request', async () => {
  const evidence = [{ sourceId: 'auto-source', sourceRevision: 'r1', chunkId: 'chunk1', quote: '汽车电机 IP67' }]
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'motor', name: '汽车电机', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: '防护等级', requirementCategoryCode: 'motor', valueType: 'enum', options: [{ value: 'IP54' }], optionValidation: 'warn' }))
  const parsed = parseSuperBomModel(model)
  const gap = { id: 'gap', caseId: 'case', productLineId: 'product', xpertId: 'engineering', requesterAgentKey: 'Agent_BomEngineer', status: 'open', input: { category: 'enum_extension', featureKey: 'protection', value: 'IP67', evidence } }
  const product = { id: 'product', artifacts: { context: 'context' }, observations: [{ featureKey: 'protection', value: 'IP67', confidence: 1, evidence }] }
  const context = { payload: { versionId: '11111111-1111-4111-8111-111111111111', familyId: '22222222-2222-4222-8222-222222222222', contentHash: 'frozen', version: '1', model: JSON.parse(JSON.stringify(parsed)) as typeof parsed } }
  const update = jest.fn(), enqueue = jest.fn()
  const store = { dataSource: { getRepository: (entity: unknown) => ({ findOneByOrFail: async () => entity === LifecycleCaseProductEntity ? product : entity === DocumentBomArtifactEntity ? context : gap, findOneBy: async () => null, update }) } } as unknown as DocumentBomStore
  const service = new FeatureDraftTaskService(store, { enqueue } as unknown as ManagedQueueService, { scopeKey: 'system:global' } as PluginContext, {} as RuntimeCapabilityRegistry, { reserve: jest.fn(async () => ({ id: 'proposal-auto' })) } as unknown as FeatureProposalService)
  const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'reviewer', xpertId: 'orchestrator' }, agentKey: 'Agent_LifecycleOrchestrator', surface: 'view', features: [DOCUMENT_BOM_ENGINEERING_FEATURE] }
  await service.schedule(actor, gap.id, true)
  expect(enqueue).not.toHaveBeenCalled()
  await service.schedule(actor, gap.id)
  expect(enqueue).toHaveBeenCalledTimes(1)
})
it('lists existing category codes and forbids placeholder units in the draft prompt', () => {
  const prompt = buildFeatureDraftPrompt({ gapId: '11111111-1111-4111-8111-111111111111', categoryCodes: ['auxiliary', 'marking', 'unresolved'] })
  expect(prompt).toContain('auxiliary, marking, unresolved')
  expect(prompt).toMatch(/omit feature\.unit/i)
  expect(prompt).toMatch(/do not invent category codes/i)
})

it.each(['promote_requirement_gap', 'dismiss_requirement_gap', 'publish_feature_change', 'reject_feature_change', 'adopt_feature_model', 'retry_feature_draft'])('never grants %s to an Agent tool', (action) => {
  const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, agentKey: 'Agent_BomEngineer', surface: 'agent', features: [DOCUMENT_BOM_ENGINEERING_FEATURE] }
  expect(() => assertDocumentAuthority(actor, action)).toThrow('human View decision')
})

it('does not reserve or enqueue an unsupported automatic proposal', async () => {
  const gap = { id: 'gap-auto', status: 'open', input: { category: 'new_feature', value: null, evidence: [{ sourceId: 'source-auto', quote: '汽车电机冷却方式待确认' }] } }
  const reserve = jest.fn(), enqueue = jest.fn()
  const service = new FeatureDraftTaskService({ dataSource: { getRepository: () => ({ findOneByOrFail: async () => gap }) } } as unknown as DocumentBomStore,
    { enqueue } as unknown as ManagedQueueService, {} as PluginContext, {} as RuntimeCapabilityRegistry, { reserve } as unknown as FeatureProposalService)
  await service.queueGap({ tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }, gap.id, true)
  expect(reserve).not.toHaveBeenCalled()
  expect(enqueue).not.toHaveBeenCalled()
})
