import { createDocumentCaseSchema } from './contracts'

describe('createDocumentCaseSchema customerCode', () => {
  const base = { kind: 'contract' as const, caseNo: 'CASE-001', title: '示例 Case', operationId: 'operation-0001' }
  it.each(['CUST-001', '示例电机客户', '客户_01', 'SUPPLIER-2026-01'])('accepts %s', (customerCode) => {
    expect(createDocumentCaseSchema.safeParse({ ...base, customerCode }).success).toBe(true)
  })
  it.each([['   '], ['CUST 001'], ['客户/001'], ['A'.repeat(81)]])('rejects customerCode "%s"', (customerCode) => {
    expect(createDocumentCaseSchema.safeParse({ ...base, customerCode }).success).toBe(false)
  })
})
