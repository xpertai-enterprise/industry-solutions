import { z } from 'zod'
import { erpActorSchema, type ErpActor } from '../actor.js'
import { erpApprovalDecisionSchema, type ErpApprovalDecision } from './decision.js'
import { erpConfirmationSchema, type ErpConfirmation } from './confirmation.js'
import { erpEvidenceRefSchema, type ErpEvidenceRef } from '../evidence/evidence-ref.js'
import { erpEntityRefSchema, type ErpEntityRef } from '../refs/entity-ref.js'
import { ErpCoreError } from '../errors/error-codes.js'
import { erpAgentActionIntentSchema, type ErpAgentActionIntent } from '../actions/agent-action-intent.js'
import { erpContractRefSchema, erpIdSchema, erpRevisionSchema, erpTimestampSchema, type ErpId } from '../ids.js'
import { erpScopeSchema, sameErpScope } from '../scope.js'

export const ERP_CONTROLLED_COMMAND_SCHEMA_VERSION = 'erp.controlled-command.v1' as const

export const erpControlledCommandSchema = z
  .object({
    schemaVersion: z.literal(ERP_CONTROLLED_COMMAND_SCHEMA_VERSION),
    commandId: erpIdSchema,
    actionId: erpIdSchema,
    operationRef: erpContractRefSchema,
    scope: erpScopeSchema,
    target: erpEntityRefSchema,
    expectedRevision: erpRevisionSchema,
    idempotencyKey: z.string().trim().min(1).max(512),
    requestedBy: erpActorSchema,
    approvedBy: erpActorSchema,
    approvalDecisionId: erpIdSchema,
    confirmationId: erpIdSchema,
    approvalEvidence: z.array(erpEvidenceRefSchema).min(1),
    issuedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (!sameErpScope(value.scope, value.target.scope)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['target', 'scope'], message: 'Controlled command target must use the command scope' })
    }
    if (value.target.revision !== undefined && value.target.revision !== value.expectedRevision) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['target', 'revision'], message: 'Controlled command target revision must match expectedRevision' })
    }
  })

export type ErpControlledCommand = z.infer<typeof erpControlledCommandSchema>

export type ErpControlledCommandBridgeInput = {
  action: ErpAgentActionIntent
  approval: ErpApprovalDecision
  confirmation: ErpConfirmation
  currentRevision: number
  commandId: ErpId | string
  idempotencyKey: string
  issuedAt: string
}

function sameEntity(left: ErpEntityRef, right: ErpEntityRef): boolean {
  return (
    left.plugin === right.plugin &&
    left.kind === right.kind &&
    left.id === right.id &&
    left.revision === right.revision &&
    sameErpScope(left.scope, right.scope)
  )
}

function requireHumanConfirmation(confirmation: ErpConfirmation): asserts confirmation is ErpConfirmation & { state: 'human_confirmed'; confirmationId: ErpId; confirmedBy: ErpActor } {
  if (confirmation.state !== 'human_confirmed' || !confirmation.confirmationId || !confirmation.confirmedBy) {
    throw new ErpCoreError('confirmation_required', 'A human-confirmed approval is required before a controlled command can run')
  }
}

/**
 * Converts a revision-bound, human-approved Agent action into a command that a
 * domain Plugin may execute. This function has no side effects and preserves
 * the approval evidence exactly.
 */
export function bridgeErpApprovalToControlledCommand(input: ErpControlledCommandBridgeInput): ErpControlledCommand {
  const action = erpAgentActionIntentSchema.parse(input.action)
  const approval = erpApprovalDecisionSchema.parse(input.approval)
  const confirmation = erpConfirmationSchema.parse(input.confirmation)

  if (action.mode !== 'execute') {
    throw new ErpCoreError('unsupported_operation', 'Only execute Agent actions can become controlled commands')
  }
  if (!action.target || action.expectedRevision === undefined) {
    throw new ErpCoreError('invalid_reference', 'Controlled commands require an action target and expected revision')
  }
  requireHumanConfirmation(confirmation)
  if (approval.decision !== 'approve') {
    throw new ErpCoreError('not_authorized', 'Only an approved human decision can authorize a controlled command')
  }
  if (!sameEntity(action.target, approval.target)) {
    throw new ErpCoreError('invalid_reference', 'Approval target does not match the requested action target')
  }
  if (approval.expectedRevision !== action.expectedRevision || input.currentRevision !== action.expectedRevision) {
    throw new ErpCoreError('revision_conflict', 'Approval revision does not match the current target revision', {
      expectedRevision: String(action.expectedRevision),
      actualRevision: String(input.currentRevision),
    })
  }
  if (approval.evidence.length === 0) {
    throw new ErpCoreError('missing_evidence', 'Approved controlled commands require decision evidence')
  }

  return erpControlledCommandSchema.parse({
    schemaVersion: ERP_CONTROLLED_COMMAND_SCHEMA_VERSION,
    commandId: input.commandId,
    actionId: action.actionId,
    operationRef: action.operation,
    scope: action.scope,
    target: action.target,
    expectedRevision: action.expectedRevision,
    idempotencyKey: input.idempotencyKey,
    requestedBy: action.requestedBy,
    approvedBy: approval.decidedBy,
    approvalDecisionId: approval.decisionId,
    confirmationId: confirmation.confirmationId,
    approvalEvidence: [...approval.evidence],
    issuedAt: input.issuedAt,
  })
}
