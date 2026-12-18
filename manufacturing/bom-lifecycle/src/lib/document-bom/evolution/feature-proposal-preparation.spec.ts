jest.mock('@xpert-ai/plugin-sdk', () => ({ EvolutionTargetProviderStrategy: () => () => undefined,
  createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
jest.mock('../runtime/document-product.service', () => ({ assertDocumentEvidence: jest.fn(async () => undefined) }))
import type { EvolutionChangeOperation } from '@xpert-ai/contracts'
import type { SuperBomService } from '../../application/capabilities/master-data/super-bom.service'
import { LifecycleSourceDocumentEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { emptySuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { documentHash, type DocumentBomStore } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity } from './entities'
import { featureChangeCandidateSchema, featureGapSchema } from './contracts'
import { superBomContentHash } from './feature-candidate'
import { SuperBomFeatureEvolutionProvider } from './super-bom-feature.provider'
import type { FeatureCandidateGenerationService } from './feature-candidate-generation.service'

function harness() {
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'automotive', name: '汽车电机', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ revision: 1, definitionRevision: 1, definitionRef: 'protection', key: 'protection', name: '防护等级',
    categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'enum', options: [{ value: 'IP54' }], ownerKind: 'root', ownerRef: 'root' }))
  const baseline = { id: 'base-auto', familyId: 'family-auto', status: 'published', model, contentHash: superBomContentHash(model) }
  const product = { id: 'product-auto', caseId: 'case-auto', input: { model: 'AUTO-MOTOR-001', lineNo: '1' }, changeIntents: [], observations: [] as unknown[], artifacts: { context: 'context-auto' } }
  const proposal = featureGapSchema.parse({ label: '防护等级', category: 'enum_extension', featureKey: 'protection', value: 'IP67', explanation: '汽车电机要求 IP67',
    evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'auto-chunk', quote: '汽车电机防护等级 IP67' }] })
  const request = Object.assign(new FeatureChangeRequestEntity(), { id: 'request-auto', caseId: product.caseId, productLineId: product.id, gapId: 'gap-auto', familyId: baseline.familyId, baselineVersionId: baseline.id,
    baselineHash: baseline.contentHash, evidence: proposal.evidence, proposal, status: 'pending', candidate: null, candidateHash: null,
    engineeringInputs: { product: product.input, intents: product.changeIntents }, observations: [], observationHash: documentHash([]) })
  const draft = { id: 'draft-auto', familyId: baseline.familyId, baseVersionId: baseline.id, status: 'draft', revision: 1, model: JSON.parse(JSON.stringify(model)), evolutionRequestId: request.id }
  let created = false
  const save = jest.fn(async (value: unknown) => value)
  const manager = { getRepository: (entity: unknown) => {
    if (entity === FeatureChangeRequestEntity) return { findOne: async () => request, save }
    if (entity === SuperBomVersionEntity) return { findOneByOrFail: async ({ id }: { id: string }) => id === baseline.id ? baseline : draft, findOneBy: async () => created ? draft : null, save }
    if (entity === LifecycleCaseProductEntity) return { findOneByOrFail: async () => product }
    if (entity === DocumentBomArtifactEntity) return { findOneByOrFail: async () => ({ payload: { versionId: baseline.id, contentHash: request.baselineHash } }) }
    if (entity === LifecycleSourceDocumentEntity) return { findOneByOrFail: async () => ({ name: '汽车电机技术要求', knowledgebaseId: 'kb-auto', knowledgeDocumentId: 'document-auto' }) }
    throw new Error('Unexpected repository')
  } }
  const store = { dataSource: { manager, transaction: async (fn: (manager: unknown) => unknown) => fn(manager) }, requireCase: async () => ({ caseEntity: {}, documentCase: {} }) } as unknown as DocumentBomStore
  const createDraft = jest.fn(async () => { created = true; return { version: draft } })
  const saveModel = jest.fn(async () => ({ version: { revision: draft.revision + 1 } }))
  const candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'protection', options: [{ value: 'IP67', label: 'IP67' }], bindings: [] })
  const generate = jest.fn(async () => ({ candidate, generation: { copilotId: 'copilot-auto', model: 'automotive-test-model', promptHash: 'prompt' } }))
  const provider = new SuperBomFeatureEvolutionProvider(store, { createDraft, saveModel } as unknown as SuperBomService, undefined, { generate } as unknown as FeatureCandidateGenerationService)
  const scope = { type: 'organization', key: 'org-auto', dimensions: { productFamily: baseline.familyId } }
  const operation = { context: { tenantId: 'tenant-auto', organizationId: 'org-auto', targetId: 'bom.super_bom_features', scope, actor: { actorType: 'system', actorId: 'engineer-auto' } },
    change: { changeId: 'EVO-auto', requestId: request.id, scope, baseline: { resourceId: baseline.id, hash: baseline.contentHash, version: '1' }, candidateInput: { proposalHash: documentHash(proposal) },
      evidence: proposal.evidence.map(item => ({ kind: 'document', subjectKey: `${product.caseId}:${product.id}`, uri: `document:${item.sourceId}`, version: item.sourceRevision, hash: documentHash({ quote: item.quote }),
        locator: { sourceId: item.sourceId, fragmentId: item.chunkId, quoteHash: documentHash({ quote: item.quote }) } })) } } as EvolutionChangeOperation
  return { provider, operation, generate, candidate, request, product, baseline, draft, save, saveModel, createDraft }
}

it('generates and persists a candidate inside the Provider, then reuses it on a prepare retry', async () => {
  const h = harness(), before = JSON.stringify(h.baseline)
  const first = await h.provider.prepare(h.operation)
  const second = await h.provider.prepare(h.operation)
  expect(h.generate).toHaveBeenCalledTimes(1)
  expect(h.createDraft).toHaveBeenCalledTimes(1)
  expect(h.saveModel).toHaveBeenCalledTimes(1)
  expect(second.artifact.hash).toBe(first.artifact.hash)
  expect(h.request).toMatchObject({ candidate: h.candidate, candidateHash: documentHash(h.candidate), status: 'drafted', platformChangeId: 'EVO-auto', generation: { model: 'automotive-test-model' } })
  expect(h.draft.model.featureDefinitions[0].options).toEqual([{ value: 'IP54' }, { value: 'IP67', label: 'IP67' }])
  expect(JSON.stringify(h.baseline)).toBe(before)
  expect(h.request.receipt).toBeUndefined()
})

it('keeps legacy submitted candidates usable without invoking the new generator', async () => {
  const h = harness(); h.request.proposal = null; h.request.candidate = h.candidate; h.request.candidateHash = documentHash(h.candidate)
  await h.provider.prepare(h.operation)
  expect(h.generate).not.toHaveBeenCalled()
  expect(h.saveModel).toHaveBeenCalledTimes(1)
})

it.each(['proposal', 'observations', 'baseline', 'evidence'])('rejects changed %s before invoking generation', async field => {
  const h = harness()
  if (field === 'proposal') h.request.proposal!.suggestion = 'changed'
  if (field === 'observations') h.product.observations.push({ featureKey: 'protection', value: 'IP54' })
  if (field === 'baseline') h.baseline.contentHash = 'changed'
  if (field === 'evidence') h.operation.change.evidence = []
  await expect(h.provider.prepare(h.operation)).rejects.toThrow()
  expect(h.generate).not.toHaveBeenCalled()
  expect(h.createDraft).not.toHaveBeenCalled()
})

it('revalidates evidence context after the model call before saving or creating any draft', async () => {
  const h = harness()
  h.generate.mockImplementationOnce(async () => {
    h.product.observations.push({ featureKey: 'protection', value: 'IP54' })
    return { candidate: h.candidate, generation: { copilotId: 'copilot-auto', model: 'automotive-test-model', promptHash: 'prompt' } }
  })
  await expect(h.provider.prepare(h.operation)).rejects.toThrow('Feature extraction changed')
  expect(h.save).not.toHaveBeenCalled()
  expect(h.createDraft).not.toHaveBeenCalled()
  expect(h.request.candidate).toBeNull()
})
