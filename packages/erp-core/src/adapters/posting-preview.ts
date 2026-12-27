import { z } from 'zod'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpIdSchema, erpTimestampSchema } from '../ids.js'
import { erpMoneySchema } from '../money.js'

export const erpPostingDirectionSchema = z.enum(['debit', 'credit'])
export type ErpPostingDirection = z.infer<typeof erpPostingDirectionSchema>

export const erpPostingLineSchema = z
  .object({
    lineId: erpIdSchema,
    account: erpEntityRefSchema,
    direction: erpPostingDirectionSchema,
    amount: erpMoneySchema,
    description: z.string().trim().min(1).max(1000),
    evidence: z.array(erpEvidenceRefSchema),
  })
  .strict()

export type ErpPostingLine = z.infer<typeof erpPostingLineSchema>

export const erpPostingPreviewSchema = z
  .object({
    previewId: erpIdSchema,
    source: erpEntityRefSchema,
    ledger: erpEntityRefSchema,
    status: z.enum(['ready', 'blocked']),
    lines: z.array(erpPostingLineSchema),
    debitTotal: erpMoneySchema,
    creditTotal: erpMoneySchema,
    issues: z.array(z.string().trim().min(1).max(1000)),
    evidence: z.array(erpEvidenceRefSchema),
    createdAt: erpTimestampSchema,
  })
  .strict()

export type ErpPostingPreview = z.infer<typeof erpPostingPreviewSchema>

export function isErpPostingPreviewBalanced(preview: ErpPostingPreview): boolean {
  return (
    preview.debitTotal.currency === preview.creditTotal.currency &&
    preview.debitTotal.amount === preview.creditTotal.amount
  )
}
