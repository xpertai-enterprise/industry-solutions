import { DrawingAttributeDefinition, DrawingMaterialCharacteristic } from './drawing-material.entities'
import { DrawingRuleEngineService } from './drawing-rule-engine.service'

function characteristic(input: Partial<DrawingMaterialCharacteristic>): DrawingMaterialCharacteristic {
  return Object.assign(new DrawingMaterialCharacteristic(), {
    documentId: 'document-1',
    runId: 'run-1',
    categoryCode: 'lead_wire_assembly',
    registryVersion: '1.0.0',
    attributeCode: 'segment.length',
    normalizedValue: { kind: 'dimension', value: 10, unit: 'mm' },
    displayValue: '10 mm',
    status: 'validated',
    origin: 'direct',
    sourceObservationIds: [],
    ...input
  })
}

function definition(rules: DrawingAttributeDefinition['rules']): DrawingAttributeDefinition {
  return Object.assign(new DrawingAttributeDefinition(), {
    categoryCode: 'lead_wire_assembly',
    version: '1.0.0',
    code: 'wire.total_length',
    label: '总长',
    valueType: 'dimension',
    required: false,
    active: true,
    aliases: [],
    rules,
    origin: 'builtin'
  })
}

describe('DrawingRuleEngineService', () => {
  const service = new DrawingRuleEngineService()

  it('derives a controlled sum and marks its evidence sources', () => {
    const result = service.evaluate(
      [
        definition([
          {
            type: 'derive',
            operation: 'sum',
            sources: ['segment[1].length', 'segment[2].length'],
            target: 'wire.total_length',
            unit: 'mm'
          }
        ])
      ],
      [
        characteristic({ id: 'c1', componentPath: 'segment[1]', sourceObservationIds: ['o1'] }),
        characteristic({
          id: 'c2',
          componentPath: 'segment[2]',
          normalizedValue: { kind: 'dimension', value: 15, unit: 'mm' },
          sourceObservationIds: ['o2']
        })
      ]
    )
    expect(result.derived).toEqual([
      expect.objectContaining({
        attributeCode: 'wire.total_length',
        value: { kind: 'dimension', value: 25, unit: 'mm' },
        sourceObservationIds: ['o1', 'o2']
      })
    ])
  })

  it('reports a sum mismatch without overwriting the target', () => {
    const result = service.evaluate(
      [
        definition([
          {
            type: 'sum',
            sources: ['segment[1].length', 'segment[2].length'],
            target: 'wire.total_length',
            tolerance: 1,
            message: '尺寸链与总长不一致'
          }
        ])
      ],
      [
        characteristic({ id: 'c1', componentPath: 'segment[1]' }),
        characteristic({ id: 'c2', componentPath: 'segment[2]' }),
        characteristic({
          id: 'target',
          attributeCode: 'wire.total_length',
          componentPath: undefined,
          normalizedValue: { kind: 'dimension', value: 30, unit: 'mm' }
        })
      ]
    )
    expect(result.violations).toEqual([expect.objectContaining({ message: '尺寸链与总长不一致' })])
    expect(result.derived).toEqual([])
  })
})
