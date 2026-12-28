import { applyDecorators, Injectable, SetMetadata } from '@nestjs/common'

/** Stable metadata keys consumed by Xpert's SopHandoffProviderRegistry. */
export const SOP_HANDOFF_PROVIDER_METADATA = 'SOP_HANDOFF_PROVIDER'
export const STRATEGY_METADATA = 'XPERT_STRATEGY_META_KEY'

export type ErpSopHandoffActor = {
  tenantId: string
  organizationId?: string | null
  userId: string
}

export type ErpSopHandoffScope = {
  tenantId: string
  organizationId?: string
  workspaceId?: string
  projectId?: string
}

export type ErpSopHandoffDomainReference = {
  type: string
  id: string
  revision: string | number
}

export type ErpSopHandoffEvidenceReference = {
  kind: string
  ref: string
  digest?: string
}

export type ErpSopHandoffEnvelope = {
  schemaVersion: 1
  handoffId: string
  correlationId: string
  causationId?: string
  idempotencyKey: string
  scope: ErpSopHandoffScope
  templateRef: string
  stepKey: string
  source: {
    appKey: string
    roleKey: string
    reference: ErpSopHandoffDomainReference
    revision: number
  }
  target: {
    appKey: string
    roleKey: string
    capabilityRef: string
  }
  input: {
    schemaRef: string
    references: ErpSopHandoffDomainReference[]
    evidence: ErpSopHandoffEvidenceReference[]
  }
  approval?: {
    decisionId: string
    decision: 'approved' | 'rejected'
    actorRef: string
    revision: string | number
    decidedAt: string
    evidence: ErpSopHandoffEvidenceReference[]
  }
  status: string
  createdAt: string
  updatedAt: string
}

export type ErpSopHandoffExecutionReceipt =
  | {
      schemaVersion: 1
      status: 'accepted'
      handoffId: string
      receiptId: string
      attempt: number
      occurredAt: string
    }
  | {
      schemaVersion: 1
      status: 'completed'
      handoffId: string
      receiptId: string
      attempt: number
      occurredAt: string
      outputs: ErpSopHandoffDomainReference[]
      evidence: ErpSopHandoffEvidenceReference[]
      digest: string
    }
  | {
      schemaVersion: 1
      status: 'blocked' | 'failed' | 'retrying' | 'rejected' | 'cancelled' | 'expired'
      handoffId: string
      receiptId: string
      attempt: number
      occurredAt: string
      code: string
      message?: string
    }

export type ErpSopHandoffDescriptor = {
  schemaVersion: 1
  capabilityRef: string
  inputSchemaRef: string
  outputSchemaRef?: string
  actions: readonly ('accept' | 'execute' | 'inspect' | 'cancel')[]
}

export type ErpSopHandoffProviderContext = {
  envelope: ErpSopHandoffEnvelope
  idempotencyKey: string
  actor?: ErpSopHandoffActor
}

export interface ErpSopHandoffProviderHandler {
  readonly descriptor: ErpSopHandoffDescriptor
  accept(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt>
  execute(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt>
  inspect(context: ErpSopHandoffProviderContext, receiptId?: string): Promise<ErpSopHandoffExecutionReceipt | null>
  cancel?(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt>
}

/**
 * Registers a real SOP Handoff Provider through the stable Nest strategy metadata.
 * This keeps plugins built against the current released SDK compatible with the
 * host registry while the new SDK surface is being published.
 */
export const SopHandoffProvider = (capabilityRef: string): ClassDecorator =>
  applyDecorators(
    Injectable(),
    SetMetadata(SOP_HANDOFF_PROVIDER_METADATA, capabilityRef),
    SetMetadata(STRATEGY_METADATA, SOP_HANDOFF_PROVIDER_METADATA)
  )
