import { createCaseAttempt } from './case-creation-attempt'

it('reuses the operation id on a failed creation retry, including reordered fields', () => {
  const attempt = createCaseAttempt()
  expect(attempt.id({ caseNo: 'AUTO-001', title: '汽车电机' })).toBe(attempt.id({ title: '汽车电机', caseNo: 'AUTO-001' }))
})
it('keeps edited submissions distinct and retains the original retry id when returning to it', () => {
  const attempt = createCaseAttempt(), first = attempt.id({ caseNo: 'AUTO-001' })
  expect(attempt.id({ caseNo: 'AUTO-002' })).not.toBe(first)
  expect(attempt.id({ caseNo: 'AUTO-001' })).toBe(first)
  attempt.clear()
  expect(attempt.id({ caseNo: 'AUTO-001' })).not.toBe(first)
})
