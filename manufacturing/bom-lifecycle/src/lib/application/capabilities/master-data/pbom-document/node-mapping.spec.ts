import { restoreImportNodeMapping } from './node-mapping'
import { ownsPbomFeature } from '../../../../domain/pbom-feature-ownership'
import type { SuperBomFeature } from '../../../../domain/super-bom-model'

it('preserves saved component class and material ownership in an inherited delta draft', () => {
  const source = { nodeKey: 'drive-rotor', itemNumber: 'AUTO-ROTOR', name: '汽车驱动转子', quantity: 1, unit: 'EA',
    attributes: { objectClassRef: 'rotor', materialRef: 'rotor-material' } }
  const restored = restoreImportNodeMapping(source)
  for (const [ownerKind, ownerRef] of [['object_class', 'rotor'], ['material', 'rotor-material']] as const) {
    expect(ownsPbomFeature({ ownerKind, ownerRef } as SuperBomFeature, restored)).toBe(true)
  }
  expect(source).not.toHaveProperty('objectClassRef')
})

it('keeps an explicit revised mapping and does not infer ownership from the name or material number', () => {
  const source = { nodeKey: 'drive-rotor', itemNumber: 'AUTO-ROTOR', name: '汽车驱动转子', quantity: 1, unit: 'EA' }
  expect(restoreImportNodeMapping(source)).toEqual(source)
  expect(restoreImportNodeMapping({ ...source, objectClassRef: 'revised', attributes: { objectClassRef: 'original' } }).objectClassRef).toBe('revised')
})
