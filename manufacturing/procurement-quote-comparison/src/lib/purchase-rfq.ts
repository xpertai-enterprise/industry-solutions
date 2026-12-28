import { z } from 'zod'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { purchaseRequestStatusSchema, type PurchaseRequestStatus } from './purchase-request.js'

export const PURCHASE_RFQ_SOP_SCHEMA_VERSION = 'procurement.rfq-sop.v1' as const

export const purchaseRfqRoleSchema = z.enum(['requester', 'buyer', 'approver', 'reviewer'])
export type PurchaseRfqRole = z.infer<typeof purchaseRfqRoleSchema>

export const purchaseRfqStageSchema = z
  .object({
    key: z.string().trim().min(1).max(128),
    role: purchaseRfqRoleSchema,
    fromStatus: purchaseRequestStatusSchema,
    toStatus: purchaseRequestStatusSchema,
    requiresHumanApproval: z.boolean(),
    evidenceKinds: z.array(z.enum(['document', 'attachment', 'table_row', 'tool_output', 'decision'])).min(1),
    handoff: z
      .object({
        targetApp: z.string().trim().min(1).max(128),
        targetSop: z.string().trim().min(1).max(256),
      })
      .strict()
      .optional(),
  })
  .strict()

export type PurchaseRfqStage = z.infer<typeof purchaseRfqStageSchema>

export const purchaseRfqRoleDefinitionSchema = z
  .object({
    key: purchaseRfqRoleSchema,
    responsibilities: z.array(z.string().trim().min(1).max(512)).min(1),
    confirmationRequiredFor: z.array(z.string().trim().min(1).max(256)),
  })
  .strict()

export const purchaseRfqAssistantSchema = z
  .object({
    key: z.string().trim().min(1).max(128),
    role: purchaseRfqRoleSchema,
    capabilities: z.array(z.string().trim().min(1).max(256)).min(1),
  })
  .strict()

export const purchaseRfqSopSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_RFQ_SOP_SCHEMA_VERSION),
    sopKey: z.literal('procurement.rfq@1'),
    appKey: z.literal('purchase'),
    projectTypeKey: z.literal('purchase-request'),
    roles: z.array(purchaseRfqRoleDefinitionSchema).min(1),
    assistants: z.array(purchaseRfqAssistantSchema).min(1),
    stages: z.array(purchaseRfqStageSchema).min(1),
  })
  .strict()

export type PurchaseRfqSop = z.infer<typeof purchaseRfqSopSchema>

export const PURCHASE_RFQ_SOP: PurchaseRfqSop = purchaseRfqSopSchema.parse({
  schemaVersion: PURCHASE_RFQ_SOP_SCHEMA_VERSION,
  sopKey: 'procurement.rfq@1',
  appKey: 'purchase',
  projectTypeKey: 'purchase-request',
  roles: [
    { key: 'requester', responsibilities: ['state the business need', 'provide requirement evidence'], confirmationRequiredFor: [] },
    { key: 'buyer', responsibilities: ['validate the request', 'prepare and compare supplier quotes'], confirmationRequiredFor: ['open-rfq'] },
    { key: 'approver', responsibilities: ['approve or return the sourcing request'], confirmationRequiredFor: ['approve-request'] },
    { key: 'reviewer', responsibilities: ['review evidence and exceptions'], confirmationRequiredFor: ['close-exception'] },
  ],
  assistants: [
    { key: 'purchase-request-assistant', role: 'requester', capabilities: ['purchase_request.draft', 'purchase_request.submit'] },
    { key: 'purchase-rfq-assistant', role: 'buyer', capabilities: ['rfq.prepare', 'rfq.compare'] },
    { key: 'purchase-approval-assistant', role: 'approver', capabilities: ['rfq.prepare_approval'] },
    { key: 'purchase-review-assistant', role: 'reviewer', capabilities: ['rfq.review_evidence'] },
  ],
  stages: [
    { key: 'submit-request', role: 'requester', fromStatus: 'draft', toStatus: 'submitted', requiresHumanApproval: false, evidenceKinds: ['document'] },
    { key: 'review-request', role: 'buyer', fromStatus: 'submitted', toStatus: 'in_review', requiresHumanApproval: false, evidenceKinds: ['document', 'tool_output'] },
    { key: 'approve-request', role: 'approver', fromStatus: 'in_review', toStatus: 'approved', requiresHumanApproval: true, evidenceKinds: ['decision', 'document'] },
    {
      key: 'open-rfq',
      role: 'buyer',
      fromStatus: 'approved',
      toStatus: 'converted_to_rfq',
      requiresHumanApproval: true,
      evidenceKinds: ['decision', 'document'],
      handoff: { targetApp: 'procurement-quote-comparison', targetSop: 'procurement.quote_to_ledger@1' },
    },
  ],
})

export function validatePurchaseRfqSop(input: unknown): PurchaseRfqSop {
  const sop = purchaseRfqSopSchema.parse(input)
  const roles = new Set(sop.roles.map((role) => role.key))
  for (const assistant of sop.assistants) {
    if (!roles.has(assistant.role)) throw new ErpCoreError('invalid_reference', `RFQ Assistant role is not defined: ${assistant.role}`)
  }
  const assistantRoles = new Set(sop.assistants.map((assistant) => assistant.role))
  for (const stage of sop.stages) {
    if (!assistantRoles.has(stage.role)) throw new ErpCoreError('invalid_reference', `RFQ stage has no Assistant: ${stage.key}`)
    if (stage.requiresHumanApproval && !stage.evidenceKinds.includes('decision')) {
      throw new ErpCoreError('missing_evidence', `Human approval stage requires decision evidence: ${stage.key}`)
    }
  }
  return sop
}

export function purchaseRfqStageForTransition(from: PurchaseRequestStatus, to: PurchaseRequestStatus): PurchaseRfqStage | undefined {
  return PURCHASE_RFQ_SOP.stages.find((stage) => stage.fromStatus === from && stage.toStatus === to)
}
