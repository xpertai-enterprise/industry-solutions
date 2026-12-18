import { resolveCustomSelectionCandidate, type CreateCaseSelectionOption } from './create-case-options'

describe('CreateCaseDialog customer/project code selection', () => {
  const options: CreateCaseSelectionOption[] = [{ value: 'CUST-002', label: 'CUST-002' }]

  it('offers a trimmed new code when no existing option matches', () => {
    expect(resolveCustomSelectionCandidate('  CUST-001  ', options, true)).toBe('CUST-001')
  })

  it('does not duplicate an existing code or enable custom values for product families', () => {
    expect(resolveCustomSelectionCandidate('cust-002', options, true)).toBe('')
    expect(resolveCustomSelectionCandidate('AUTO-MOTOR-001', [], false)).toBe('')
  })
})
