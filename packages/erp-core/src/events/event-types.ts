import { z } from 'zod'

export const erpEventTypeSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/)
  .brand<'ErpEventType'>()

export type ErpEventType = z.infer<typeof erpEventTypeSchema>

export const erpEventVersionSchema = z
  .string()
  .trim()
  .regex(/^v?\d+(?:\.\d+){0,2}$/)
  .brand<'ErpEventVersion'>()

export type ErpEventVersion = z.infer<typeof erpEventVersionSchema>

export const ERP_EVENT_TYPES = {
  documentSubmitted: 'erp.document.submitted',
  documentApproved: 'erp.document.approved',
  documentPosted: 'erp.document.posted',
  approvalDecided: 'erp.approval.decided',
  actionRequested: 'erp.action.requested',
  actionCompleted: 'erp.action.completed',
} as const satisfies Record<string, string>
