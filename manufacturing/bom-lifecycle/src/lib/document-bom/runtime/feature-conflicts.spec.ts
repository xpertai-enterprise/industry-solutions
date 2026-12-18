jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { recordDocumentFeatureConflicts } from './document-product.service'
import type { DocumentTransaction } from './document-bom.store'

it('reclassifies conflicting aliases before dedicated analysis without changing enum requests or another context', async () => {
  const gap = (category: string, contextArtifactId = 'current') => ({ input: { featureKey: 'motor_sensor', category }, contextArtifactId, status: 'open' })
  const alias = gap('alias'), normalization = gap('normalization'), enumeration = gap('enum_extension'), otherContext = gap('alias', 'other')
  const save = jest.fn()
  const tx = { actor: { scope: { tenantId: 'tenant', organizationId: 'org' } }, documentCase: { productsConfirmed: true }, product: { id: 'product', caseId: 'case', artifacts: { context: 'current' }, observations: ['NONE','PTC'].map(value => ({ featureKey: 'motor_sensor', value, confidence: 1, evidence: [] })) }, manager: { getRepository: () => ({ find: async () => [alias, normalization, enumeration, otherContext], save }) } } as unknown as DocumentTransaction
  await recordDocumentFeatureConflicts(tx)
  expect(alias.input.category).toBe('source_conflict')
  expect(normalization.input.category).toBe('source_conflict')
  expect(enumeration.input.category).toBe('enum_extension')
  expect(otherContext.input.category).toBe('alias')
  expect(save).toHaveBeenCalledTimes(2)
  const missing = { input: { featureKey: 'motor_sensor', category: 'source_conflict' }, contextArtifactId: 'current', status: 'open' }
  tx.product!.observations = []
  jest.spyOn(tx.manager, 'getRepository').mockReturnValue({ find: async () => [missing] } as never)
  expect(await recordDocumentFeatureConflicts(tx)).toEqual(['conflict_values_missing:motor_sensor'])
  missing.status = 'adopted'
  expect(await recordDocumentFeatureConflicts(tx)).toEqual([])
})
