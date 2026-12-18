import {
  buildRequirementFieldDiagnostics,
  currentRequirementsForRun,
  historicalRequirementsForRun
} from './requirement-run-projection'

describe('requirement run projection', () => {
  it('keeps current Agent output and durable human decisions out of stale run counts', () => {
    const items = [
      { requirementKey: 'rated_voltage', scopeId: 'case', status: 'candidate' as const, extractionRunId: 'run-current' },
      { requirementKey: 'rotation_direction', scopeId: 'case', status: 'conflict' as const, extractionRunId: 'run-old' },
      { requirementKey: 'mounting', scopeId: 'case', status: 'confirmed' as const, extractionRunId: 'run-old' },
      { requirementKey: 'customer_note', scopeId: 'case', status: 'candidate' as const }
    ]

    expect(currentRequirementsForRun(items, 'run-current').map((item) => item.requirementKey)).toEqual([
      'rated_voltage', 'mounting', 'customer_note'
    ])
    expect(historicalRequirementsForRun(items, 'run-current').map((item) => item.requirementKey)).toEqual([
      'rotation_direction'
    ])
  })

  it('distinguishes validation failures, searched gaps and fields that never entered retrieval', () => {
    const diagnostics = buildRequirementFieldDiagnostics({
      runId: 'run-current',
      scopeIds: ['case'],
      fields: [
        { key: 'frame_size', name: '机座号', aliases: ['frame'] },
        { key: 'rated_voltage', name: '额定电压' },
        { key: 'terminal_box_position', name: '接线盒位置' },
        { key: 'rotation_direction', name: '旋转方向' }
      ],
      observations: [{
        status: 'invalid', scopeId: 'case', mappedRequirementKey: 'frame_size', rawAttribute: 'frame',
        validationMessage: 'Value is outside the published code set'
      }, {
        status: 'mapped', scopeId: 'case', mappedRequirementKey: 'rated_voltage', rawAttribute: '额定电压'
      }],
      sourceStates: [{ searchedRequirementKeys: ['rated_voltage', 'rotation_direction'], gapSearchRequirementKeys: ['frame_size'] }],
      requirements: [{
        requirementKey: 'rotation_direction', scopeId: 'case', status: 'conflict', extractionRunId: 'run-old'
      }]
    })

    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldKey: 'rated_voltage', status: 'mapped' }),
      expect.objectContaining({ fieldKey: 'frame_size', status: 'validation_failed' }),
      expect.objectContaining({ fieldKey: 'terminal_box_position', status: 'not_searched' }),
      expect.objectContaining({ fieldKey: 'rotation_direction', status: 'searched_no_evidence', historicalNotReproduced: true })
    ]))
  })

  it('projects only fields applicable to technical-notice identity and change scopes', () => {
    const diagnostics = buildRequirementFieldDiagnostics({
      contractVersion: 'technical-notice-change-v1',
      scopeIds: ['case', 'change-001'],
      fields: [
        { key: 'pbom_item_number', category: 'pbom_identity', applicability: 'case' },
        { key: 'change_action', category: 'notice_change', applicability: 'repeatable_change' }
      ],
      observations: [], sourceStates: [], requirements: []
    })

    expect(diagnostics.map((item) => `${item.scopeId}:${item.fieldKey}`)).toEqual([
      'case:pbom_item_number', 'change-001:change_action'
    ])
  })
})
