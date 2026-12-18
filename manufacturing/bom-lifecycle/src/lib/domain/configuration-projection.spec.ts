import { emptySuperBomModel } from './super-bom-model'
import { buildConfigurationProjection } from './configuration-projection'

describe('configuration projection', () => {
  it('keeps PBOM immutable and emits only case-level differences', () => {
    const nodes = [{ nodeKey: 'ROOT', itemNumber: 'PBOM-1', name: 'Automotive traction motor', attributes: {} }]
    const result = buildConfigurationProjection({
      caseFeatures: [
        { featureKey: 'rated_power', featureName: '额定功率', normalizedValue: 315, confidence: 0.98, requiredForMatch: true, requirementIds: ['r1'], evidenceCount: 1 },
        { featureKey: 'heater', featureName: '防凝露加热器', normalizedValue: 'required', confidence: 0.94, requiredForMatch: false, requirementIds: ['r2'], evidenceCount: 1 }
      ],
      pbomFeatures: [{ featureKey: 'rated_power', featureName: '额定功率', normalizedValue: 315 }],
      pbomNodes: nodes,
      superBomModel: { ...emptySuperBomModel(), rules: [] }
    })

    expect(result.differences).toHaveLength(1)
    expect(result.differences[0]).toMatchObject({
      featureKey: 'heater', differenceType: 'update', requiresNewMaterial: false,
      resolution: expect.objectContaining({ effect: 'root_attribute', targetNodeKey: 'ROOT' })
    })
    expect(nodes).toEqual([{ nodeKey: 'ROOT', itemNumber: 'PBOM-1', name: 'Automotive traction motor', attributes: {} }])
  })

  it('changes material structure only when an active Super BOM rule declares it', () => {
    const result = buildConfigurationProjection({
      caseFeatures: [{ featureKey: 'heater', featureName: '防凝露加热器', normalizedValue: 'required', confidence: 0.94, requiredForMatch: false, requirementIds: ['r2'], evidenceCount: 1 }],
      pbomFeatures: [],
      pbomNodes: [{ nodeKey: 'ROOT', itemNumber: 'PBOM-1', name: 'Automotive traction motor', attributes: {} }],
      superBomModel: {
        ...emptySuperBomModel(),
        rules: [{ code: 'R-HEATER', name: '增加加热器', priority: 100, targetNodeKey: 'ROOT', action: 'include', condition: { featureKey: 'heater' }, active: true }]
      }
    })

    expect(result.differences[0]).toMatchObject({
      featureKey: 'heater', differenceType: 'add', requiresNewMaterial: true,
      resolution: expect.objectContaining({ effect: 'material_structure' })
    })
  })

  it('keeps an unruled match-required mismatch as a root technical-attribute update', () => {
    const result = buildConfigurationProjection({
      caseFeatures: [{ featureKey: 'rotation', featureName: '旋转方向', normalizedValue: 'CW/CCW', confidence: 0.73, requiredForMatch: true, requirementIds: [], evidenceCount: 0 }],
      pbomFeatures: [{ featureKey: 'rotation', featureName: '旋转方向', normalizedValue: 'CW' }],
      pbomNodes: [{ nodeKey: 'ROOT', itemNumber: 'PBOM-1', name: 'Automotive traction motor', attributes: {} }],
      superBomModel: { ...emptySuperBomModel(), rules: [] }
    })
    expect(result.blockerCount).toBe(0)
    expect(result.differences[0]).toMatchObject({
      differenceType: 'update', requiresNewMaterial: false,
      resolution: expect.objectContaining({ effect: 'root_attribute' })
    })
  })
})


it('omits format-only changes while retaining actual changes and original evidence', () => {
  const input = {
    caseFeatures: [
      { featureKey: 'thermal', featureName: '汽车电机热分级', normalizedValue: ' １５５（ Ｆ ） ', confidence: 1, requiredForMatch: true, requirementIds: ['r1'], evidenceCount: 2 },
      { featureKey: 'ratio', featureName: '汽车传动比', normalizedValue: '1.5', confidence: 1, requiredForMatch: true, requirementIds: ['r2'], evidenceCount: 1 }
    ],
    pbomFeatures: [
      { featureKey: 'thermal', featureName: '汽车电机热分级', normalizedValue: '155(F)' },
      { featureKey: 'ratio', featureName: '汽车传动比', normalizedValue: '1/5' }
    ],
    pbomNodes: [{ nodeKey: 'ROOT', itemNumber: 'AUTO-MOTOR-001', name: '汽车驱动电机', attributes: {} }],
    superBomModel: { ...emptySuperBomModel(), rules: [] }
  }
  const before = JSON.stringify(input)
  const result = buildConfigurationProjection(input)
  expect(result.differences).toHaveLength(1)
  expect(result.differences[0]).toMatchObject({ featureKey: 'ratio', pbomValue: '1/5', targetValue: '1.5', requirementIds: ['r2'], evidenceCount: 1 })
  expect(JSON.stringify(input)).toBe(before)
})
