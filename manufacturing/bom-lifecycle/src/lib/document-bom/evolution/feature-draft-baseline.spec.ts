import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ EvolutionTargetProviderStrategy: () => () => undefined,
  createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import { createHash } from 'node:crypto'
import { documentHash } from '../runtime/document-bom.store'
import type { EvolutionChangeOperation } from '@xpert-ai/contracts'
import type { SuperBomService } from '../../application/capabilities/master-data/super-bom.service'
import { SuperBomVersionEntity } from '../../infrastructure/entities'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import type { DocumentBomStore } from '../runtime/document-bom.store'
import { featureChangeCandidateSchema } from './contracts'
import { superBomContentHash } from './feature-candidate'
import { SuperBomFeatureEvolutionProvider } from './super-bom-feature.provider'

function setup() {
  const completeModel = superBomFixture({ requirementCategories: [{ code: 'automotive', name: 'Automotive motor' }], features: [
    {revision: 1, categoryKey: 'automotive', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: 'Protection', requirementCategoryCode: 'automotive', valueType: 'enum', options: [{ value: 'IP54' }] }
  ], nodes: [], rules: [] })
  const { featureUsages: _defaultedUsages, ...model } = completeModel
  const publishedHash = createHash('sha256').update(JSON.stringify(model)).digest('hex')
  const baseline = { id: 'base', familyId: 'family', status: 'published', model, contentHash: publishedHash }
  const draft = { id: 'draft', familyId: 'family', baseVersionId: 'base', status: 'draft', revision: 1, evolutionRequestId: 'request', model: JSON.parse(JSON.stringify(model)) }
  const request = { id: 'request', familyId: 'family', baselineVersionId: 'base', baselineHash: publishedHash, evidence: [], candidate: featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'protection', options: [{ value: 'IP67', label: 'IP67' }], bindings: [] }) }
  const persistedRequest = { ...request, candidateHash: documentHash(request.candidate) }
  const save = jest.fn(async (value: unknown) => value)
  const manager = { getRepository: (entity: unknown) => entity === SuperBomVersionEntity
    ? { findOneByOrFail: async ({ id }: { id: string }) => id === 'base' ? baseline : draft, findOneBy: async () => draft, save }
    : { save } }
  const store = { dataSource: { manager, transaction: async (fn: (manager: unknown) => unknown) => fn(manager) } } as unknown as DocumentBomStore
  const saveModel = jest.fn(async () => ({ version: { revision: draft.revision + 1 } }))
  const provider = new SuperBomFeatureEvolutionProvider(store, { saveModel } as unknown as SuperBomService)
  jest.spyOn(provider as never, 'request' as never).mockResolvedValue(persistedRequest as never)
  jest.spyOn(provider as never, 'sourceState' as never).mockResolvedValue({} as never)
  const operation = { context: { tenantId: 'tenant', organizationId: 'org', targetId: 'bom.super_bom_features', scope: { type: 'organization', key: 'org' }, actor: { actorId: 'test' } }, change: { changeId: 'EVO-TEST', baseline: { resourceId: 'base', hash: publishedHash, version: '1' } } } as EvolutionChangeOperation
  return { baseline, draft, request, save, saveModel, prepare: () => provider.prepare(operation) }
}

it('initializes an unchanged clone even when parsing adds defaults to the published model', async () => {
  const h = setup(), before = JSON.stringify(h.baseline)
  expect(superBomContentHash(parseSuperBomModel(h.baseline.model))).not.toBe(h.baseline.contentHash)
  await h.prepare()
  expect(h.saveModel).toHaveBeenCalledTimes(1)
  expect(h.draft.model.featureDefinitions[0].options.map((item: { value: string }) => item.value)).toEqual(['IP54', 'IP67'])
  expect(JSON.stringify(h.baseline)).toBe(before)
})

it('returns the same prepared candidate on retry without incrementing the draft again', async () => {
  const h = setup(), first = await h.prepare(), second = await h.prepare()
  expect(second.artifact.hash).toBe(first.artifact.hash)
  expect(h.saveModel).toHaveBeenCalledTimes(1)
  expect(h.draft.revision).toBe(2)
})

it.each(['model', 'revision', 'baseVersion', 'publishedHash'])('rejects a changed %s rather than overwriting it', async (field) => {
  const h = setup()
  if (field === 'model') h.draft.model.featureDefinitions[0].name = 'Edited automotive feature'
  if (field === 'revision') h.draft.revision = 2
  if (field === 'baseVersion') h.draft.baseVersionId = 'another-base'
  if (field === 'publishedHash') h.baseline.contentHash = 'changed-release'
  await expect(h.prepare()).rejects.toThrow()
  expect(h.saveModel).not.toHaveBeenCalled()
  expect(h.save).not.toHaveBeenCalled()
})
