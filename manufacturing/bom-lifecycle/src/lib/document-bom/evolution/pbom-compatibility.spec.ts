import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { PbomFeatureValueEntity, PbomNodeEntity, PbomRootEntity } from '../../infrastructure/entities'
import { projectReferenceBom } from './pbom-compatibility'
import type { EntityManager } from 'typeorm'

const model = parseSuperBomModel(superBomFixture({ sourceEvidence: [], requirementCategories: [{ code: 'motor', name: 'Motor' }], features: [
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'rated_power', name: 'Power', valueType: 'number', unit: 'kW', requirementCategoryCode: 'motor' },
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'string', requirementCategoryCode: 'motor' }
], nodes: [], rules: [], featureBindings: [] }))
const root = Object.assign(new PbomRootEntity(), { id: 'AUTO-ROOT-1', contentHash: 'root-hash', itemNumber: 'AUTO-MOTOR-001', version: 'TEST-1.0' })
function fixture(attributes: object, values: object[] = []) {
  const node = Object.assign(new PbomNodeEntity(), { nodeKey: 'root', parentNodeKey: null, quantity: 1, attributes })
  const manager = { getRepository: (entity: unknown) => ({ find: async () => entity === PbomFeatureValueEntity ? values : [node] }) } as unknown as EntityManager
  return { manager, node }
}
it('keeps unknown reference values unknown instead of filling in contract targets', async () => {
  const { manager, node } = fixture({})
  const result = await projectReferenceBom(manager, {}, root, { id: 'new-model', contentHash: 'model-hash' }, model)
  expect(result.values).toEqual([])
  expect(result.missingFeatureKeys).toEqual(['rated_power', 'cooling'])
  expect(node.quantity).toBe(1)
  expect(root.version).toBe('TEST-1.0')
})
it('requires independent reference units and records exact PBOM provenance', async () => {
  const { manager } = fixture({ rated_power: 150, cooling: 'liquid' })
  const result = await projectReferenceBom(manager, {}, root, { id: 'new-model', contentHash: 'model-hash' }, model)
  expect(result.missingFeatureKeys).toEqual(['rated_power'])
  expect(result.values[0]).toMatchObject({ featureKey: 'cooling', value: 'liquid', source: 'pbom_root_attribute', evidenceRef: expect.stringContaining('root-hash') })
})
it('changes the immutable projection identity when either reference or target model changes', async () => {
  const { manager } = fixture({ rated_power: 150, rated_power_unit: 'kW' })
  const a = await projectReferenceBom(manager, {}, root, { id: 'model', contentHash: 'A' }, model)
  const b = await projectReferenceBom(manager, {}, root, { id: 'model', contentHash: 'B' }, model)
  const c = await projectReferenceBom(manager, {}, { ...root, contentHash: 'new-root' }, { id: 'model', contentHash: 'A' }, model)
  expect(new Set([a.contentHash, b.contentHash, c.contentHash]).size).toBe(3)
  expect(a.values[0].value).toBe(150)
})
