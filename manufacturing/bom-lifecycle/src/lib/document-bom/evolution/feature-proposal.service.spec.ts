jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', EvolutionChangeRuntimeCapability: 'evolution' }))
jest.mock('../runtime/document-product.service', () => ({ assertDocumentEvidence: jest.fn(async () => undefined) }))
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { FeatureProposalService } from './feature-proposal.service'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { SuperBomVersionEntity } from '../../infrastructure/entities'
import { emptySuperBomModel } from '../../domain/super-bom-model'
import type { DocumentBomStore } from '../runtime/document-bom.store'

function harness() {
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'engineer-auto' }
  const gap = { id: 'gap-auto', caseId: 'case-auto', productLineId: 'product-auto', contextArtifactId: 'context-auto', status: 'open', draftAttempt: 0, requestId: undefined as string | undefined,
    input: { category: 'new_feature', label: '汽车电机涂装颜色', value: '蓝色', explanation: '建议记录涂装颜色', evidence: [{ sourceId: 'source-auto', sourceRevision: 'R1', chunkId: 'color', quote: '汽车电机涂装颜色为蓝色' }] } }
  const product = { id: gap.productLineId, caseId: gap.caseId, artifacts: { context: gap.contextArtifactId }, input: { lineNo: '1', model: 'AUTO-MOTOR-001' }, observations: [], changeIntents: [] }
  const baseline = { id: '11111111-1111-4111-8111-111111111111', familyId: '22222222-2222-4222-8222-222222222222', contentHash: 'baseline', version: '1', status: 'published' }
  const context = { id: gap.contextArtifactId, payload: { versionId: baseline.id, familyId: baseline.familyId, version: '1', contentHash: baseline.contentHash, model: emptySuperBomModel() } }
  const requests: FeatureChangeRequestEntity[] = []
  const save = jest.fn(async (request: FeatureChangeRequestEntity) => { if (!request.id) { request.id = 'request-auto'; requests.push(request) } return request })
  const requestRepository = { findOneByOrFail: async () => requests[0], findOneBy: async () => requests[0] ?? null, find: async () => requests, save, update: jest.fn(async (_where: unknown, value: Partial<FeatureChangeRequestEntity>) => Object.assign(requests[0], value)) }
  const manager = { query: jest.fn(), getRepository: (entity: unknown) => {
    if (entity === ProductRequirementGapEntity) return { findOneByOrFail: async () => gap, findOne: async () => gap, save: async () => gap }
    if (entity === FeatureChangeRequestEntity) return requestRepository
    if (entity === LifecycleCaseProductEntity) return { findOneByOrFail: async () => product }
    if (entity === DocumentBomArtifactEntity) return { findOneByOrFail: async () => context }
    if (entity === SuperBomVersionEntity) return { findOneByOrFail: async () => baseline }
    throw new Error('Unexpected repository')
  } }
  const store = { dataSource: { manager, getRepository: manager.getRepository, transaction: async (work: (manager: unknown) => unknown) => work(manager) }, requireCase: jest.fn(async () => ({ caseEntity: { id: gap.caseId, projectProvisioningXpertId: 'assistant-auto', workspaceProjectId: 'project-auto' }, documentCase: { productsConfirmed: true } })) } as unknown as DocumentBomStore
  const prepare = jest.fn(async () => { expect(requests[0].candidate).toBeNull(); return { changeId: 'EVO-auto', status: 'preparing' } })
  const service = new FeatureProposalService(store, { require: () => ({ prepare }) } as unknown as RuntimeCapabilityRegistry)
  return { scope, gap, product, baseline, requests, service, prepare, save }
}

it('accepts an evidence-backed suggestion before a candidate exists without an Assistant connection', async () => {
  const h = harness()
  await expect(h.service.submit(h.scope, h.gap.id)).resolves.toEqual({ requestId: 'request-auto', platformChangeId: 'EVO-auto', status: 'preparing' })
  expect(h.requests[0]).toMatchObject({ proposal: h.gap.input, candidate: null, candidateHash: null, baselineHash: 'baseline', createdById: h.scope.userId })
  expect(h.prepare).toHaveBeenCalledWith(expect.objectContaining({ targetId: 'bom.super_bom_features', sourceKind: 'business_evidence', requestId: 'request-auto', executionContext: { xpertId: 'assistant-auto', projectId: 'project-auto', title: h.gap.input.label, input: expect.stringContaining('汽车电机涂装颜色为蓝色') } }))
  expect(h.gap.requestId).toBe('request-auto')
})

it('reuses the durable request when delivery to Evolution is retried', async () => {
  const h = harness()
  h.prepare.mockRejectedValueOnce(new Error('temporary delivery failure'))
  await expect(h.service.submit(h.scope, h.gap.id)).rejects.toThrow('temporary delivery failure')
  await h.service.submit(h.scope, h.gap.id)
  expect(h.requests).toHaveLength(1)
  expect(h.prepare.mock.calls.map(args => args[0])).toHaveLength(2)
})

it('rejects a changed model baseline before creating a proposal', async () => {
  const h = harness(); h.baseline.contentHash = 'changed'
  await expect(h.service.submit(h.scope, h.gap.id)).rejects.toThrow()
  expect(h.save).not.toHaveBeenCalled(); expect(h.prepare).not.toHaveBeenCalled()
})
