import { z } from 'zod'
import {
  erpIdSchema,
  erpRevisionSchema,
  erpTimestampSchema,
} from '../ids.js'
import {
  ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
} from '../version.js'
import {
  erpPipelineExecutionReceiptSchema,
  type ErpPipelineExecutionReceipt,
} from './execution-receipt.js'

export const erpPipelineRecoveryActionSchema = z.enum(['inspect', 'replay', 'cancel', 'return'])
export type ErpPipelineRecoveryAction = z.infer<typeof erpPipelineRecoveryActionSchema>

export const erpPipelineRecoveryStateSchema = z.enum([
  'succeeded',
  'failed',
  'cancelled',
  'returned',
  'stale_revision',
  'unknown',
])
export type ErpPipelineRecoveryState = z.infer<typeof erpPipelineRecoveryStateSchema>

export const erpPipelineRecoveryResolutionSchema = z.enum([
  'no_action',
  'inspection_required',
  'replay_allowed',
  'replay_blocked',
  'cancel_requested',
  'return_requested',
])
export type ErpPipelineRecoveryResolution = z.infer<typeof erpPipelineRecoveryResolutionSchema>

export const erpPipelineRecoveryRequestSchema = z
  .object({
    schemaVersion: z.literal(ERP_PIPELINE_RECOVERY_SCHEMA_VERSION),
    recoveryId: erpIdSchema,
    recoveryRoundId: erpIdSchema,
    receipt: erpPipelineExecutionReceiptSchema,
    action: erpPipelineRecoveryActionSchema,
    inspected: z.boolean(),
    currentRevision: erpRevisionSchema.optional(),
    observedAt: erpTimestampSchema,
  })
  .strict()

export type ErpPipelineRecoveryRequest = z.infer<typeof erpPipelineRecoveryRequestSchema>

export const erpPipelineRecoveryPlanSchema = z
  .object({
    schemaVersion: z.literal(ERP_PIPELINE_RECOVERY_SCHEMA_VERSION),
    recoveryId: erpIdSchema,
    receiptId: erpIdSchema,
    idempotencyKey: z.string().trim().min(1).max(512),
    originalRoundId: erpIdSchema,
    recoveryRoundId: erpIdSchema,
    state: erpPipelineRecoveryStateSchema,
    resolution: erpPipelineRecoveryResolutionSchema,
    allowed: z.boolean(),
    requiresHumanIntervention: z.boolean(),
    preserveHistory: z.literal(true),
    replayIdempotencyKey: z.string().trim().min(1).max(512).optional(),
    reason: z.string().trim().min(1).max(1000),
    observedAt: erpTimestampSchema,
  })
  .strict()

export type ErpPipelineRecoveryPlan = z.infer<typeof erpPipelineRecoveryPlanSchema>

function subjectRevision(receipt: ErpPipelineExecutionReceipt): number | undefined {
  const subject = receipt.subject
  if (!subject) return undefined
  if ('expectedRevision' in subject) return subject.expectedRevision
  return subject.revision
}

function recoveryState(receipt: ErpPipelineExecutionReceipt, currentRevision?: number): ErpPipelineRecoveryState {
  const expectedRevision = subjectRevision(receipt)
  if (expectedRevision !== undefined && currentRevision !== undefined && expectedRevision !== currentRevision) {
    return 'stale_revision'
  }
  switch (receipt.status) {
    case 'succeeded':
      return 'succeeded'
    case 'failed':
      return 'failed'
    case 'cancelled':
      return 'cancelled'
    case 'pending':
    case 'running':
    case 'unknown':
      return 'unknown'
  }
}

/**
 * Produces a side-effect-free recovery decision for one execution receipt.
 * Project Pipeline remains the owner of cancellation, replay, and execution
 * history. This function never changes a receipt and never invokes a Plugin.
 */
export function planErpPipelineRecovery(input: ErpPipelineRecoveryRequest): ErpPipelineRecoveryPlan {
  const request = erpPipelineRecoveryRequestSchema.parse(input)
  const state = recoveryState(request.receipt, request.currentRevision)
  let resolution: ErpPipelineRecoveryResolution = 'no_action'
  let allowed = true
  let requiresHumanIntervention = false
  let reason = 'The receipt is terminal and no recovery action is required.'
  let replayIdempotencyKey: string | undefined

  if (request.action === 'inspect') {
    if (state === 'unknown') {
      requiresHumanIntervention = true
      reason = 'The outcome is uncertain. Inspect the business state before deciding the next action.'
    } else if (state === 'stale_revision') {
      requiresHumanIntervention = true
      reason = 'The receipt is bound to an older revision. Refresh the current subject before any replay.'
    } else {
      reason = `Receipt inspection completed for ${state}.`
    }
  } else if (request.action === 'replay') {
    if (!request.inspected) {
      resolution = 'inspection_required'
      allowed = false
      requiresHumanIntervention = true
      reason = 'Replay is blocked until the business state and receipt are inspected.'
    } else if (state === 'failed') {
      resolution = 'replay_allowed'
      replayIdempotencyKey = request.receipt.idempotencyKey
      reason = 'The failed operation may be replayed with the original idempotency key after inspection.'
    } else {
      resolution = 'replay_blocked'
      allowed = false
      requiresHumanIntervention = state === 'unknown' || state === 'stale_revision'
      reason = state === 'succeeded'
        ? 'A succeeded receipt is immutable and must not be replayed.'
        : state === 'cancelled'
          ? 'A cancelled receipt must start a new Project Pipeline round.'
          : state === 'stale_revision'
            ? 'Replay is blocked until the subject revision is refreshed.'
            : 'The uncertain outcome must be resolved by human inspection before a new round.'
    }
  } else if (request.action === 'cancel') {
    if (state === 'unknown' || state === 'stale_revision') {
      resolution = 'cancel_requested'
      requiresHumanIntervention = true
      reason = 'Cancellation can be requested, but the uncertain business outcome remains visible for human resolution.'
    } else if (state === 'succeeded' || state === 'cancelled' || state === 'returned') {
      allowed = false
      reason = `A ${state} receipt cannot be cancelled again.`
    } else {
      resolution = 'cancel_requested'
      reason = 'Project Pipeline may record a cancellation request for this non-terminal receipt.'
    }
  } else if (request.action === 'return') {
    if (state === 'succeeded' || state === 'cancelled' || state === 'returned') {
      allowed = false
      reason = `A ${state} receipt cannot be returned without a new domain review.`
    } else {
      resolution = 'return_requested'
      requiresHumanIntervention = true
      reason = 'The operation is returned for human review. The original receipt and round remain immutable.'
    }
  }

  return erpPipelineRecoveryPlanSchema.parse({
    schemaVersion: ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
    recoveryId: request.recoveryId,
    receiptId: request.receipt.receiptId,
    idempotencyKey: request.receipt.idempotencyKey,
    originalRoundId: request.receipt.execution.roundId,
    recoveryRoundId: request.recoveryRoundId,
    state,
    resolution,
    allowed,
    requiresHumanIntervention,
    preserveHistory: true,
    ...(replayIdempotencyKey ? { replayIdempotencyKey } : {}),
    reason,
    observedAt: request.observedAt,
  })
}
