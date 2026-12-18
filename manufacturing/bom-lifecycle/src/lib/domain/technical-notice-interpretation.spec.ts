import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import {
  buildTechnicalNoticeInterpretationContract,
  technicalNoticeChangeIntentSchema,
  technicalNoticeItemPayloadSchema
} from './technical-notice-interpretation'

describe('technical-notice interpretation contract', () => {
  it('projects product-specific root and component Features from the frozen Super BOM model', () => {
    const contract = buildTechnicalNoticeInterpretationContract({
      familyKey: 'AUTO_DRIVE_UNIT',
      versionId: '11111111-1111-4111-8111-111111111111',
      version: '2.0.0',
      contentHash: 'super-bom-content-hash',
      model: superBomFixture({
        requirementCategories: [{ code: 'engineering', name: 'Engineering' }],
        features: [
          {revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'supply_voltage', definitionRevision: 1, ownerRef: 'root',
            key: 'supply_voltage', name: 'Supply voltage', requirementCategoryCode: 'engineering',
            valueType: 'number', unit: 'V', aliases: ['system voltage'], required: true,
            ownerKind: 'root', matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }
          },
          {revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'bearing_grade', definitionRevision: 1,
            key: 'bearing_grade', name: 'Bearing grade', requirementCategoryCode: 'engineering',
            valueType: 'string', required: false, ownerKind: 'component_role', ownerRef: 'bearing',
            matchPolicy: { mode: 'semantic', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }
          }
        ],
        featureBindings: [{
          featureKey: 'supply_voltage', sourceKind: 'document_attribute', sourceAttributeCode: 'voltage',
          priority: 10, confirmationPolicy: 'manual'
        }],
        nodes: [], rules: []
      })
    })

    expect(contract.featureContracts).toEqual([
      expect.objectContaining({ featureKey: 'supply_voltage', ownerKind: 'root', unit: 'V', aliases: ['system voltage'] }),
      expect.objectContaining({ featureKey: 'bearing_grade', ownerKind: 'component_role', ownerRef: 'bearing' })
    ])
    expect(contract.featureContracts[0].sourceBindings).toEqual([
      expect.objectContaining({ sourceAttributeCode: 'voltage', priority: 10 })
    ])
    expect(contract.operationTypes).toEqual([
      'add_component', 'remove_component', 'replace_component', 'update_quantity',
      'update_component_attribute', 'update_root_attribute', 'move_component'
    ])
  })

  it('rejects a component Feature without a governed owner key', () => {
    expect(() => buildTechnicalNoticeInterpretationContract({
      familyKey: 'AUTO_DRIVE_UNIT',
      versionId: '11111111-1111-4111-8111-111111111111',
      version: '2.0.0',
      contentHash: 'super-bom-content-hash',
      model: superBomFixture({
        requirementCategories: [{ code: 'engineering', name: 'Engineering' }],
        features: [{revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'bearing_grade', definitionRevision: 1,
          key: 'bearing_grade', name: 'Bearing grade', requirementCategoryCode: 'engineering',
          valueType: 'string', ownerKind: 'component_role'
        }],
        featureBindings: [], nodes: [], rules: []
      })
    })).toThrow()
  })

  it('rejects semantically incomplete BOM operation payloads before they reach the compiler', () => {
    const incompleteReplacement = technicalNoticeItemPayloadSchema.safeParse({
      kind: 'clause',
      value: {
        rawText: 'Replace the cooling fan.',
        operationType: 'replace_component',
        sourceComponent: { componentRole: 'cooling_fan' }
      }
    })
    const completeQuantityUpdate = technicalNoticeItemPayloadSchema.safeParse({
      kind: 'clause',
      value: {
        rawText: 'Update cooling fan quantity to two.',
        operationType: 'update_quantity',
        sourceComponent: { componentRole: 'cooling_fan' },
        quantity: 2
      }
    })

    expect(incompleteReplacement.success).toBe(false)
    expect(completeQuantityUpdate.success).toBe(true)
  })

  it.each([
    ['add_component', { destinationParent: { materialNumber: 'AUTO-DRIVE-ROOT' }, replacementMaterial: { materialNumber: 'AUTO-FAN-002' } }],
    ['remove_component', { sourceComponent: { materialNumber: 'AUTO-FAN-001' } }],
    ['replace_component', { sourceComponent: { materialNumber: 'AUTO-FAN-001' }, replacementMaterial: { materialNumber: 'AUTO-FAN-002' } }],
    ['move_component', { sourceComponent: { materialNumber: 'AUTO-SENSOR-001' }, destinationParent: { componentRole: 'control_module' } }],
    ['update_quantity', { sourceComponent: { materialNumber: 'AUTO-BOLT-001' }, quantity: 8 }],
    ['update_component_attribute', { sourceComponent: { componentRole: 'fastener' }, featureKey: 'material_grade', newValue: '10.9' }],
    ['update_root_attribute', { featureKey: 'system_voltage', newValue: 800 }]
  ])('accepts the current unambiguous reference contract for %s', (operationType, fields) => {
    expect(technicalNoticeChangeIntentSchema.safeParse({
      operationType,
      rawText: `Neutral automotive ${operationType} instruction`,
      ...fields
    }).success).toBe(true)
  })

  it('rejects a root attribute change carrying a component reference', () => {
    expect(technicalNoticeChangeIntentSchema.safeParse({
      operationType: 'update_root_attribute',
      sourceComponent: { materialNumber: 'AUTO-FAN-001' },
      featureKey: 'system_voltage',
      newValue: 800,
      rawText: 'Update drive unit voltage.'
    }).success).toBe(false)
  })
})
