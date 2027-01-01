import { z } from 'zod'
import {
  ErpCoreError,
  erpArtifactNamespaceSchema,
  erpContractRefSchema,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpKindSchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  isErpScopeWithin,
  sameErpScope,
  type ErpEntityRef,
  type ErpEvidenceRef,
  type ErpScope,
} from '@xpert-ai/erp-core'
import type {
  ErpSopHandoffDomainReference,
  ErpSopHandoffEnvelope,
  ErpSopHandoffEvidenceReference,
} from '@xpert-ai/erp-xpert-runtime'

/** Shared transport envelope used by the Purchase cross-App handoffs. */
export const purchaseHandoffEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(1),
    handoffId: erpIdSchema,
    correlationId: erpIdSchema,
    causationId: erpIdSchema.optional(),
    idempotencyKey: erpIdSchema,
    scope: erpScopeSchema,
    templateRef: erpContractRefSchema,
    stepKey: erpKindSchema,
    source: z
      .object({
        appKey: erpArtifactNamespaceSchema,
        roleKey: erpKindSchema,
        reference: z
          .object({ type: erpKindSchema, id: erpIdSchema, revision: z.union([erpRevisionSchema, erpIdSchema]) })
          .strict(),
        revision: erpRevisionSchema,
      })
      .strict(),
    target: z
      .object({
        appKey: erpArtifactNamespaceSchema,
        roleKey: erpKindSchema,
        capabilityRef: erpContractRefSchema,
      })
      .strict(),
    input: z
      .object({
        schemaRef: erpContractRefSchema,
        references: z
          .array(z.object({ type: erpKindSchema, id: erpIdSchema, revision: z.union([erpRevisionSchema, erpIdSchema]) }).strict())
          .min(1),
        evidence: z.array(z.object({ kind: erpKindSchema, ref: erpIdSchema, digest: z.string().trim().min(8).max(256).optional() }).strict()),
      })
      .strict(),
    approval: z
      .object({
        decisionId: erpIdSchema,
        decision: z.enum(['approved', 'rejected']),
        actorRef: erpIdSchema,
        revision: z.union([erpRevisionSchema, erpIdSchema]),
        decidedAt: erpTimestampSchema,
        evidence: z.array(z.object({ kind: erpKindSchema, ref: erpIdSchema, digest: z.string().trim().min(8).max(256).optional() }).strict()).min(1),
      })
      .strict()
      .optional(),
    status: z.enum(['requested', 'accepted', 'blocked', 'completed', 'rejected', 'cancelled']),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()

export type PurchaseHandoffEnvelope = z.infer<typeof purchaseHandoffEnvelopeSchema>

export type PurchaseHandoffEnvelopeInput = {
  handoffId: string
  correlationId: string
  causationId?: string
  idempotencyKey: string
  scope: ErpScope
  stepKey: string
  sourceReference: ErpSopHandoffDomainReference
  sourceRevision: number
  sourceRole: string
  targetAppKey: string
  targetRole: string
  capabilityRef: string
  schemaRef: string
  references: readonly ErpSopHandoffDomainReference[]
  evidence: readonly ErpEvidenceRef[]
  approvalEvidence: readonly ErpEvidenceRef[]
  approvedBy?: { userId: string }
  decidedAt?: string
  createdAt: string
  updatedAt: string
}

/**
 * Builds the platform SOP handoff envelope while leaving the domain payload
 * owned by the Purchase App. No target App is called by this function.
 */
export function createPurchaseHandoffEnvelope(input: PurchaseHandoffEnvelopeInput): ErpSopHandoffEnvelope {
  const scope = erpScopeSchema.parse(input.scope)
  const evidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  const approvalEvidence = input.approvalEvidence.map((item) => erpEvidenceRefSchema.parse(item))
  if (evidence.length === 0) throw new ErpCoreError('missing_evidence', 'Purchase handoff requires source evidence')
  if (approvalEvidence.length === 0 || !approvalEvidence.some((item) => item.kind === 'decision')) {
    throw new ErpCoreError('missing_evidence', 'Purchase handoff requires Purchase Order decision evidence')
  }
  for (const item of [...evidence, ...approvalEvidence]) {
    if (!isErpScopeWithin(scope, item.source.scope) || !sameErpScope(scope, item.source.scope)) {
      throw new ErpCoreError('scope_mismatch', 'Purchase handoff evidence scope must exactly match the source scope')
    }
  }
  const decidedAt = erpTimestampSchema.parse(input.decidedAt ?? input.updatedAt)
  const approvalDecision = approvalEvidence.find((item) => item.kind === 'decision')!
  const envelope = {
    schemaVersion: 1 as const,
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    ...(input.causationId === undefined ? {} : { causationId: input.causationId }),
    idempotencyKey: input.idempotencyKey,
    scope,
    templateRef: 'procurement.purchase_to_pay@1.0.0',
    stepKey: input.stepKey,
    source: {
      appKey: 'procurement',
      roleKey: input.sourceRole,
      reference: input.sourceReference,
      revision: input.sourceRevision,
    },
    target: {
      appKey: input.targetAppKey,
      roleKey: input.targetRole,
      capabilityRef: input.capabilityRef,
    },
    input: {
      schemaRef: input.schemaRef,
      references: [...input.references],
      evidence: evidence.map(toHandoffEvidence),
    },
    approval: {
      decisionId: approvalDecision.evidenceId,
      decision: 'approved' as const,
      actorRef: input.approvedBy?.userId ?? 'purchase-order-approval',
      revision: input.sourceRevision,
      decidedAt,
      evidence: approvalEvidence.map(toHandoffEvidence),
    },
    status: 'requested',
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  }
  return purchaseHandoffEnvelopeSchema.parse(envelope) as ErpSopHandoffEnvelope
}

export function toHandoffEvidence(item: ErpEvidenceRef): ErpSopHandoffEvidenceReference {
  return { kind: item.kind, ref: item.evidenceId, ...(item.contentHash ? { digest: item.contentHash } : {}) }
}

export function assertExactScope(scope: ErpScope, candidate: ErpScope, message: string): void {
  if (!isErpScopeWithin(scope, candidate) || !sameErpScope(scope, candidate)) {
    throw new ErpCoreError('scope_mismatch', message)
  }
}

export function assertReferenceScope(scope: ErpScope, reference: { scope: ErpScope }, message: string): void {
  assertExactScope(scope, reference.scope, message)
}

export function assertEvidenceScopes(scope: ErpScope, evidence: readonly ErpEvidenceRef[], message: string): void {
  for (const item of evidence) assertExactScope(scope, item.source.scope, message)
}

export function assertUniquePurchaseHandoffKeys(handoffs: readonly { idempotencyKey: string }[]): void {
  const seen = new Set<string>()
  for (const handoff of handoffs) {
    if (seen.has(handoff.idempotencyKey)) {
      throw new ErpCoreError('duplicate_action', 'Purchase handoff idempotency key is already present', {
        idempotencyKey: handoff.idempotencyKey,
      })
    }
    seen.add(handoff.idempotencyKey)
  }
}

export function samePurchaseEntity(left: ErpEntityRef, right: ErpEntityRef): boolean {
  return (
    left.plugin === right.plugin &&
    left.kind === right.kind &&
    left.id === right.id &&
    left.revision === right.revision &&
    sameErpScope(left.scope, right.scope)
  )
}

export function parsePurchaseHandoffEnvelope(input: unknown): PurchaseHandoffEnvelope {
  return purchaseHandoffEnvelopeSchema.parse(input)
}
