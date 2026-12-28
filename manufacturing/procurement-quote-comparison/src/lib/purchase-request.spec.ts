import { describe, expect, it } from 'vitest'
import { erpScopeSchema } from '@xpert-ai/erp-core'
import {
  PURCHASE_REQUEST_SCHEMA_VERSION,
  canTransitionPurchaseRequest,
  createPurchaseRequestRef,
  parsePurchaseRequest,
  transitionPurchaseRequest,
} from './purchase-request.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-1', organizationId: 'org-1', projectId: 'project-1' })

function request() {
  return parsePurchaseRequest({
    schemaVersion: PURCHASE_REQUEST_SCHEMA_VERSION,
    requestId: 'request-1',
    requestNo: 'PR-2026-001',
    scope,
    requester: { userId: 'user-1', assistantId: 'purchase-request-assistant' },
    department: '研发中心',
    title: '办公电脑更新',
    status: 'draft',
    revision: 0,
    lines: [
      {
        lineId: 'line-1',
        itemName: '笔记本电脑',
        specification: '32GB RAM',
        quantity: { value: '10', unitId: 'unit:piece' },
        budget: { amount: '80000.00', currency: 'CNY' },
        requiredBy: '2026-06-30',
      },
    ],
    evidence: [],
    createdAt: '2026-01-02T03:04:05.000Z',
    updatedAt: '2026-01-02T03:04:05.000Z',
  })
}

describe('Purchase Request contract', () => {
  it('parses a scoped request and produces a stable ERP reference', () => {
    const value = request()
    const ref = createPurchaseRequestRef(value)
    expect(ref).toMatchObject({ plugin: 'procurement', kind: 'purchase-request', id: 'request-1', revision: 0, displayNumber: 'PR-2026-001' })
  })

  it('allows the request state machine and rejects a direct approval from draft', () => {
    expect(canTransitionPurchaseRequest('draft', 'submitted')).toBe(true)
    expect(canTransitionPurchaseRequest('draft', 'approved')).toBe(false)
    expect(transitionPurchaseRequest('in_review', 'approved')).toBe('approved')
    expect(() => transitionPurchaseRequest('draft', 'approved')).toThrow(/cannot transition/i)
  })
})
