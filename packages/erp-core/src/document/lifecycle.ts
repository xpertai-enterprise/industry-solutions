import { z } from 'zod'
import { ErpCoreError } from '../errors/error-codes.js'

export const erpLifecycleStatusSchema = z.enum([
  'draft',
  'submitted',
  'in_review',
  'approved',
  'rejected',
  'posted',
  'completed',
  'cancelled',
  'reversed',
])

export type ErpLifecycleStatus = z.infer<typeof erpLifecycleStatusSchema>

export const erpLifecycleTransitionSchema = z
  .object({
    from: erpLifecycleStatusSchema,
    to: erpLifecycleStatusSchema,
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .strict()

export type ErpLifecycleTransition = z.infer<typeof erpLifecycleTransitionSchema>

const transitions: Readonly<Record<ErpLifecycleStatus, readonly ErpLifecycleStatus[]>> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['in_review', 'approved', 'rejected', 'cancelled'],
  in_review: ['approved', 'rejected', 'submitted'],
  approved: ['posted', 'completed', 'cancelled'],
  rejected: ['submitted', 'cancelled'],
  posted: ['completed', 'reversed'],
  completed: ['reversed'],
  cancelled: [],
  reversed: [],
}

export function canTransitionErpLifecycle(
  from: ErpLifecycleStatus,
  to: ErpLifecycleStatus,
): boolean {
  return transitions[from].includes(to)
}

export function transitionErpLifecycle(
  from: ErpLifecycleStatus,
  to: ErpLifecycleStatus,
): ErpLifecycleStatus {
  if (!canTransitionErpLifecycle(from, to)) {
    throw new ErpCoreError(
      'invalid_transition',
      `ERP lifecycle cannot transition from ${from} to ${to}`,
      { from, to },
    )
  }

  return to
}
