import { buildTechnicalNoticeChangeProjection, type TechnicalNoticeRequirement } from './technical-notice-change-projection'

describe('technical-notice-change-v1 projection', () => {
  const nodes = [
    { nodeKey: 'ROOT', itemNumber: 'AUTO-MOTOR-001', name: 'Automotive motor', quantity: 1, unit: 'EA', attributes: {} },
    { nodeKey: 'BEARING', parentNodeKey: 'ROOT', itemNumber: 'AUTO-BEARING-001', name: 'Bearing', quantity: 2, unit: 'EA', attributes: { grade: 'A' } }
  ]

  it('maps replacement and quantity changes to exactly one PBOM node', () => {
    const result = buildTechnicalNoticeChangeProjection({
      pbomNodes: nodes,
      requirements: scope('change-001', {
        change_action: 'replace', target_item_number: 'AUTO-BEARING-001', replacement_item_number: 'AUTO-BEARING-002', quantity: 4, reason: 'Durability update'
      })
    })
    expect(result.algorithmVersion).toBe('technical-notice-change-v1')
    expect(result.differences[0]).toMatchObject({ differenceType: 'replace', affectedNodeKeys: ['BEARING'], requiresNewMaterial: false })
    expect(result.differences[0].resolution).toMatchObject({ materialNo: 'AUTO-BEARING-002', quantity: 4, sourceMode: 'technical_notice_change' })
  })

  it('keeps missing and ambiguous targets as blocking conflicts', () => {
    const duplicated = [...nodes, { ...nodes[1], nodeKey: 'BEARING-ALT' }]
    const result = buildTechnicalNoticeChangeProjection({ pbomNodes: duplicated, requirements: scope('change-002', { change_action: 'remove', target_item_number: 'AUTO-BEARING-001' }) })
    expect(result.blockerCount).toBe(1)
    expect(result.differences[0]).toMatchObject({ differenceType: 'conflict', ruleCode: 'change_target_ambiguous' })
  })

  it('reports zero changes when the notice has no effective delta', () => {
    const result = buildTechnicalNoticeChangeProjection({ pbomNodes: nodes, requirements: scope('change-003', { change_action: 'update', target_item_number: 'AUTO-BEARING-001', quantity: 2 }) })
    expect(result.differenceCount).toBe(0)
  })

  it.each([
    ['remove', { change_action: 'remove', target_item_number: 'AUTO-BEARING-001' }, 'remove'],
    ['update', { change_action: 'update', target_item_number: 'AUTO-BEARING-001', quantity: 3 }, 'update'],
    ['add', { change_action: 'add', target_item_number: 'AUTO-MOTOR-001', replacement_item_name: 'Temperature sensor', quantity: 1 }, 'add']
  ])('materializes a confirmed %s change', (_label, values, differenceType) => {
    const result = buildTechnicalNoticeChangeProjection({ pbomNodes: nodes, requirements: scope(`change-${_label}`, values) })
    expect(result.differences[0]?.differenceType).toBe(differenceType)
    if (differenceType === 'add') expect(result.newMaterialCount).toBe(1)
  })
})

function scope(scopeId: string, values: Record<string, string | number>): TechnicalNoticeRequirement[] {
  return Object.entries(values).map(([requirementKey, normalizedValue], index) => ({
    id: `${scopeId}-${index}`,
    scopeId,
    requirementKey,
    normalizedValue,
    status: 'confirmed',
    confidence: .95,
    evidence: [{ sourceType: 'technical_notice', evidenceText: `${requirementKey}: ${normalizedValue}` }]
  }))
}
