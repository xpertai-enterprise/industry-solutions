import { DRAWING_CATEGORY_SEEDS } from '../drawing-material/drawing-registry.seeds'
import type {
  DrawingAttributeObservation,
  DrawingMaterialCharacteristic
} from '../drawing-material/drawing-material.entities'
import type { QuickQuoteFeatureSourceBinding } from './quick-quotation.entities'
import { drawingFactValue } from './quick-quotation-project.helpers'
import {
  isRootScopedDrawingCharacteristic,
  resolveCharacteristicEvidenceLocation,
  resolveImageFeatureBinding
} from './quick-quotation-source-material-bridge.service'

describe('QuickQuotationSourceMaterialBridgeService', () => {
  it('seeds complete terminal and nameplate observations independently of product feature mappings', () => {
    const category = DRAWING_CATEGORY_SEEDS.find((item) => item.code === 'motor_wiring_nameplate')
    const codes = new Set(category?.attributes.map((item) => item.code))

    expect(category).toBeDefined()
    expect([...codes]).toEqual(expect.arrayContaining([
      'lead_wire_count',
      'circuit_mode',
      'terminal.position',
      'terminal.color',
      'terminal.function',
      'terminal.wire_present',
      'insulation_class',
      'pole_count',
      'rated_power',
      'rated_voltage',
      'rated_speed',
      'protection_grade',
      'duty_type'
    ]))
  })

  it('prefers the canonical drawing_characteristic binding while keeping document_attribute compatibility', () => {
    const bindings = [
      binding({
        id: 'legacy',
        sourceKind: 'document_attribute',
        sourceAttributeCode: 'lead_wire_count',
        featureKey: 'legacy_feature',
        priority: 1
      }),
      binding({
        id: 'canonical',
        sourceKind: 'drawing_characteristic',
        sourceCategoryCode: 'motor_wiring_nameplate',
        sourceAttributeCode: 'lead_wire_count',
        featureKey: 'lead_wire_count',
        priority: 100
      })
    ]
    const characteristic = {
      categoryCode: 'motor_wiring_nameplate',
      attributeCode: 'lead_wire_count'
    } as DrawingMaterialCharacteristic

    expect(resolveImageFeatureBinding(bindings, characteristic)?.id).toBe('canonical')
  })

  it('does not project complete material observations without an explicit FeatureBinding', () => {
    const characteristic = {
      categoryCode: 'motor_wiring_nameplate',
      attributeCode: 'terminal.color'
    } as DrawingMaterialCharacteristic

    expect(resolveImageFeatureBinding([], characteristic)).toBeUndefined()
  })

  it('never flattens a component-scoped characteristic into a product fact even when a binding exists', () => {
    expect(isRootScopedDrawingCharacteristic({ componentPath: 'terminal[1]' })).toBe(false)
    expect(isRootScopedDrawingCharacteristic({ componentPath: '  ' })).toBe(true)
    expect(isRootScopedDrawingCharacteristic({})).toBe(true)
  })

  it('maps all seven whole-machine attributes generically and normalizes dimensions to numeric candidates', () => {
    const values: Array<[string, DrawingMaterialCharacteristic['normalizedValue'], string | number]> = [
      ['rated_voltage', { kind: 'dimension', value: 220, unit: 'V' }, 220],
      ['rated_power', { kind: 'dimension', value: 120, unit: 'W' }, 120],
      ['pole_count', { kind: 'string', value: '4P' }, '4P'],
      ['protection_grade', { kind: 'string', value: 'IP44' }, 'IP44'],
      ['rated_speed', { kind: 'dimension', value: 1350, unit: 'rpm' }, 1350],
      ['duty_type', { kind: 'string', value: 'S1' }, 'S1'],
      ['insulation_class', { kind: 'enum', code: 'B', label: 'B 级' }, 'B']
    ]
    const bindings = values.map(([attributeCode], index) => binding({
      id: `binding-${attributeCode}`,
      featureKey: attributeCode,
      sourceAttributeCode: attributeCode,
      sourceCategoryCode: 'motor_wiring_nameplate',
      priority: 60 + index * 10
    }))

    for (const [attributeCode, normalizedValue, expected] of values) {
      const characteristic = Object.assign({
        categoryCode: 'motor_wiring_nameplate',
        attributeCode,
        normalizedValue,
        displayValue: String(expected)
      }) as DrawingMaterialCharacteristic
      expect(resolveImageFeatureBinding(bindings, characteristic)?.featureKey).toBe(attributeCode)
      expect(drawingFactValue(characteristic)).toBe(expected)
    }
  })

  it('projects a direct observation location into quick quotation evidence', () => {
    const observations = new Map([
      ['observation-1', observation({
        page: 1,
        evidenceText: '线路模式 L',
        locator: {
          sourceType: 'image',
          page: 1,
          coordinateSpace: 'image_normalized_0_1',
          box: { x: 0.2, y: 0.3, width: 0.1, height: 0.05 }
        }
      })]
    ])

    expect(resolveCharacteristicEvidenceLocation(
      { sourceObservationIds: ['observation-1'] },
      observations
    )).toEqual({
      page: 1,
      evidenceText: '线路模式 L',
      box: { x: 0.2, y: 0.3, width: 0.1, height: 0.05 }
    })
  })

  it('unions same-page observation boxes for a derived characteristic', () => {
    const observations = new Map([
      ['observation-1', observation({
        page: 1,
        evidenceText: '端子 1: U',
        locator: {
          sourceType: 'image',
          page: 1,
          coordinateSpace: 'image_normalized_0_1',
          box: { x: 0.2, y: 0.3, width: 0.1, height: 0.05 }
        }
      })],
      ['observation-2', observation({
        page: 1,
        evidenceText: '端子 3: V',
        locator: {
          sourceType: 'image',
          page: 1,
          coordinateSpace: 'image_normalized_0_1',
          box: { x: 0.25, y: 0.4, width: 0.2, height: 0.1 }
        }
      })]
    ])

    expect(resolveCharacteristicEvidenceLocation(
      { sourceObservationIds: ['observation-1', 'observation-2'] },
      observations
    )).toEqual({
      page: 1,
      evidenceText: '端子 1: U\n端子 3: V',
      box: { x: 0.2, y: 0.3, width: 0.25, height: 0.2 }
    })
  })
})

function binding(input: Partial<QuickQuoteFeatureSourceBinding>): QuickQuoteFeatureSourceBinding {
  return {
    id: input.id,
    versionId: 'version-1',
    featureKey: input.featureKey ?? 'feature',
    sourceKind: input.sourceKind ?? 'drawing_characteristic',
    sourceCategoryCode: input.sourceCategoryCode ?? '',
    sourceAttributeCode: input.sourceAttributeCode ?? 'attribute',
    priority: input.priority ?? 100,
    confirmationPolicy: 'manual',
    active: true
  } as QuickQuoteFeatureSourceBinding
}

function observation(
  input: Pick<DrawingAttributeObservation, 'page' | 'locator' | 'evidenceText'>
): Pick<DrawingAttributeObservation, 'page' | 'locator' | 'evidenceText'> {
  return input
}
