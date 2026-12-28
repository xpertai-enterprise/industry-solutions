import { describe, expect, it } from 'vitest'
import { PURCHASE_RFQ_SOP, purchaseRfqStageForTransition, validatePurchaseRfqSop } from './purchase-rfq.js'

describe('Purchase RFQ roles and SOP', () => {
  it('maps each SOP role to an Assistant and keeps approval human-confirmed', () => {
    const sop = validatePurchaseRfqSop(PURCHASE_RFQ_SOP)
    expect(new Set(sop.roles.map((role) => role.key))).toEqual(new Set(['requester', 'buyer', 'approver', 'reviewer']))
    expect(new Set(sop.assistants.map((assistant) => assistant.role))).toEqual(new Set(['requester', 'buyer', 'approver', 'reviewer']))
    expect(sop.stages.find((stage) => stage.key === 'approve-request')).toMatchObject({
      requiresHumanApproval: true,
      evidenceKinds: expect.arrayContaining(['decision']),
    })
  })

  it('hands an approved Purchase Request to Quote Comparison through a declared SOP stage', () => {
    const stage = purchaseRfqStageForTransition('approved', 'converted_to_rfq')
    expect(stage).toMatchObject({
      key: 'open-rfq',
      role: 'buyer',
      handoff: { targetApp: 'procurement-quote-comparison', targetSop: 'procurement.quote_to_ledger@1' },
    })
  })
})
