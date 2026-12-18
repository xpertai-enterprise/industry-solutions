jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import { DataSource } from 'typeorm'
import { ProductRequirementGapEntity } from './entities'
import { featureGapSchema } from './contracts'
import { persistProductGap } from './feature-gap.service'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentTransaction } from '../runtime/document-bom.store'
import { emptySuperBomModel } from '../../domain/super-bom-model'
import { projectRequirementGroups } from './requirement-groups'
import { studioEvolutionSchema } from './ui-contracts'

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const input = featureGapSchema.parse({ label: '汽车电机颜色', category: 'new_feature', value: '蓝色', explanation: '合同规定涂装颜色', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'color-1', quote: '汽车电机外壳为蓝色' }] })
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'existing', caseId: 'case', productLineId: 'product', contextArtifactId: 'context', status: 'proposed', requestId: 'request', signature: 'legacy-signature', input })
  const repo = ds.getRepository(ProductRequirementGapEntity)
  const rows = [gap]
  const find = jest.spyOn(repo, 'find').mockResolvedValue(rows)
  const save = jest.spyOn(repo, 'save').mockImplementation(async row => Object.assign(new ProductRequirementGapEntity(), row))
  jest.spyOn(repo, 'create').mockImplementation(row => Object.assign(new ProductRequirementGapEntity(), row))
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'findOneByOrFail').mockResolvedValue(Object.assign(new DocumentBomArtifactEntity(), { id: 'context', payload: { model: emptySuperBomModel(), versionId: "22222222-2222-4222-8222-222222222222", familyId: "33333333-3333-4333-8333-333333333333", contentHash: "model-hash", version: "1" } }))
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(LifecycleSourceDocumentEntity), 'findOne').mockResolvedValue(Object.assign(new LifecycleSourceDocumentEntity(), { snapshotRevision: 'R1', status: 'recognized' }))
  jest.spyOn(ds.getRepository(DocumentBomSourceSnapshotEntity), 'findOne').mockResolvedValue(Object.assign(new DocumentBomSourceSnapshotEntity(), { snapshot: { chunks: ['color-1', 'color-2'].map(id => ({ id, text: input.evidence[0].quote })) } }))
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: 'product', caseId: 'case', artifacts: { context: 'context' }, input: { sourceReferences: input.evidence }, observations: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: 'case' }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, agentKey: 'Agent_BomEngineer', surface: 'view', features: [] } }
  return { tx, rows, gap, input, find, save }
}

it('reuses the legacy requirement ID and draft link when another chunk repeats it, and is idempotent', async () => {
  const f = fixture(), input = { ...f.input, evidence: [{ ...f.input.evidence[0], chunkId: 'color-2' }] }
  const result = await persistProductGap(f.tx, input)
  expect(result).toMatchObject({ id: 'existing', status: 'proposed', requestId: 'request', signature: 'legacy-signature' })
  expect(result.input.evidence.map(e => e.chunkId)).toEqual(['color-1', 'color-2'])
  await persistProductGap(f.tx, input)
  expect(f.save).toHaveBeenCalledTimes(1)
  expect(f.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'existing', input: result.input }))
  expect(f.save.mock.calls[0][0].requestId).toBeUndefined()
  expect(f.save.mock.calls[0][0].status).toBeUndefined()
  expect(f.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant', organizationId: 'org', caseId: 'case', productLineId: 'product' }) }))
})

it('creates a separate requirement for a conflicting value', async () => {
  const f = fixture()
  const result = await persistProductGap(f.tx, { ...f.input, value: '红色' })
  expect(result.id).not.toBe(f.gap.id)
  expect(f.gap.input.value).toBe('蓝色')
})

it('rejects a fully understood clarification at the agent persistence boundary and accepts its concrete category', async () => {
  const f = fixture()
  f.rows.length = 0
  f.tx.actor.surface = 'agent'
  f.tx.actor.execution = { caseId: 'case', productLineId: 'product', operationId: 'extract-auto', nodeKey: 'product-features' }
  const detail = { subject: '汽车电机外壳', condition: '适用于全部汽车电机', applicability: 'applies' as const,
    strength: 'mandatory' as const, relation: 'standalone' as const, relatedClause: '合同涂装条款', constraint: '蓝色', unresolved: [] }
  await expect(persistProductGap(f.tx, { ...f.input, category: 'clarification', detail })).rejects.toMatchObject({ code: 'clear_requirement_category_required' })
  expect(f.save).not.toHaveBeenCalled()
  const result = await persistProductGap(f.tx, { ...f.input, detail })
  expect(result.input).toMatchObject({ category: 'new_feature', detail })
})

it('projects one historical duplicate group with all evidence and original request IDs intact', () => {
  const f = fixture(), other = Object.assign(new ProductRequirementGapEntity(), f.gap, { id: 'duplicate', requestId: 'request-2', input: { ...f.input, evidence: [{ ...f.input.evidence[0], chunkId: 'color-2' }] } })
  const evolution = studioEvolutionSchema.parse({ gaps: [f.gap, other].map(g => ({ ...g, taskError: null, taskStatus: null, resolutionReason: null })), requests: [], adoptions: [] })
  const result = projectRequirementGroups(evolution, [f.gap, other])
  expect(result.gaps).toHaveLength(1)
  expect(result.gaps[0].mergedGapIds).toEqual(['existing', 'duplicate'])
  expect(result.gaps[0].input.evidence).toHaveLength(2)
  expect(evolution.gaps).toHaveLength(2)
  expect(other.requestId).toBe('request-2')
})
