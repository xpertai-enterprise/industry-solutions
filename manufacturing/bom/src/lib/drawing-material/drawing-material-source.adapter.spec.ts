import { DrawingMaterialSourceAdapter } from './drawing-material-source.adapter'

describe('DrawingMaterialSourceAdapter', () => {
  it('converts a sealed drawing snapshot into portable ontology-staging envelopes with evidence references', () => {
    const adapter = new DrawingMaterialSourceAdapter()
    const envelopes = adapter.toEnvelopes({
      schemaVersion: 1,
      snapshotId: 'snapshot-1',
      batchId: 'batch-1',
      batchRevision: 3,
      batchName: '图纸标准化验收',
      confirmedAt: '2026-08-01T00:00:00.000Z',
      materials: [{
        materialNo: 'DWG-001',
        categoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING',
        registryVersion: '1.0.0',
        sourceDocumentIds: ['document-1'],
        sourceRunIds: ['run-1'],
        characteristics: [{
          attributeCode: 'nominal_diameter',
          displayValue: '6',
          normalizedValue: { kind: 'number', value: 6 },
          unit: 'mm',
          sourceCharacteristicIds: ['characteristic-1'],
          sourceObservationIds: ['observation-1']
        }]
      }]
    })

    expect(envelopes).toEqual([{
      sourceObject: 'drawing_batch_snapshot',
      externalKey: 'DWG-001',
      sourceRevision: 'snapshot-1:3',
      values: expect.objectContaining({
        material_no: 'DWG-001',
        primary_category: 'MECHANICAL_COMPONENT.RETAINING_RING',
        nominal_diameter: 6,
        nominal_diameter__unit: 'mm',
        source_document_ids: ['document-1'],
        source_run_ids: ['run-1']
      })
    }])
    expect(JSON.stringify(envelopes)).not.toContain('Buffer')
  })

  it('hands normalized motor values to ontology mapping instead of display text', () => {
    const adapter = new DrawingMaterialSourceAdapter()
    const [envelope] = adapter.toEnvelopes({
      schemaVersion: 1,
      snapshotId: 'snapshot-motor',
      batchId: 'batch-motor',
      batchRevision: 1,
      batchName: '电机标准化',
      confirmedAt: '2026-08-01T00:00:00.000Z',
      materials: [{
        materialNo: 'MOTOR-001',
        categoryCode: 'motor_wiring_nameplate',
        registryVersion: '1.0.0',
        sourceDocumentIds: ['document-1'],
        sourceRunIds: ['run-1'],
        characteristics: [
          characteristic('rated_voltage', 'DC 310 V', { kind: 'dimension', value: 310, unit: 'V' }),
          characteristic('rated_power', '310 W', { kind: 'dimension', value: 310, unit: 'W' }),
          characteristic('rated_speed', '850 rpm', { kind: 'dimension', value: 850, unit: 'rpm' }),
          characteristic('protection_grade', 'IP44', { kind: 'string', value: 'IP44' })
        ]
      }]
    })

    expect(envelope?.values).toMatchObject({
      rated_voltage: 310,
      rated_voltage__unit: 'V',
      rated_power: 310,
      rated_power__unit: 'W',
      rated_speed: 850,
      rated_speed__unit: 'rpm',
      protection_grade: 'IP44'
    })
  })
})

function characteristic(
  attributeCode: string,
  displayValue: string,
  normalizedValue: import('./drawing-material.types').DrawingNormalizedValue
) {
  return {
    attributeCode,
    displayValue,
    normalizedValue,
    sourceCharacteristicIds: [],
    sourceObservationIds: []
  }
}
