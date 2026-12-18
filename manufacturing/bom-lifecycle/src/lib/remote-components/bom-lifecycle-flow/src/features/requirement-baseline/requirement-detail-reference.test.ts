import { requirementDetailParameters, selectedRequirementRow } from './requirement-detail-reference'

describe('requirement detail reference', () => {
  const persisted = {
    id: '11111111-1111-4111-8111-111111111111',
    requirementId: '11111111-1111-4111-8111-111111111111',
    scopeId: 'case',
    fieldKey: 'rated_voltage'
  }
  const missing = {
    id: 'missing:case:contract_info',
    requirementId: null,
    scopeId: 'case',
    fieldKey: 'contract_info'
  }

  it('uses the stable field selector for persisted and virtual rows', () => {
    expect(requirementDetailParameters(persisted)).toEqual({ scopeId: 'case', fieldKey: 'rated_voltage' })
    expect(requirementDetailParameters(missing)).toEqual({ scopeId: 'case', fieldKey: 'contract_info' })
  })

  it('never promotes a virtual row id to requirementId', () => {
    expect(requirementDetailParameters({ id: 'missing:case:contract_info' })).toBeUndefined()
  })

  it('keeps the selected list identity separate from the detail selector', () => {
    expect(selectedRequirementRow([persisted, missing], 'missing:case:contract_info')).toBe(missing)
    expect(selectedRequirementRow([persisted, missing], 'unknown')).toBe(persisted)
  })

  it('opens the highest-priority blocker when nothing is selected', () => {
    const blocker = { ...missing, isBlocking: true, status: 'missing' }
    expect(selectedRequirementRow([persisted, blocker], '')).toBe(blocker)
  })
})
