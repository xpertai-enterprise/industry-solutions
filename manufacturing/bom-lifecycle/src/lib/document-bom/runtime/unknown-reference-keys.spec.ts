import { unknownReferenceFeatureKeys } from './plan-review'

it('selects root features whose reference value is still unrecorded', () => {
  const keys = unknownReferenceFeatureKeys({
    observations: [{ featureKey: 'cool_method', value: 'IC411' }, { featureKey: 'model', value: 'YBX5' }, { featureKey: 'color', value: null }],
    rootFeatureKeys: new Set(['cool_method', 'color']),
    referenceValues: [{ featureKey: 'model', normalizedValue: 'YBX5' }],
    reviewedUnknownKeys: new Set(['freq'])
  })
  expect(keys).toEqual(['cool_method'])
})
