import { createHash } from 'node:crypto'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { Injectable } from '@nestjs/common'
import { FinanceStore, type FinanceScope } from './platform/index.js'
import {
  SopHandoffProvider,
  type ErpSopHandoffDomainReference,
  type ErpSopHandoffEnvelope,
  type ErpSopHandoffExecutionReceipt,
  type ErpSopHandoffEvidenceReference,
  type ErpSopHandoffProviderContext,
  type ErpSopHandoffProviderHandler
} from '@xpert-ai/erp-xpert-runtime'

export const FINANCE_POSTING_PREVIEW_HANDOFF = 'finance.posting-preview@1'

const FINANCE_POSTING_PREVIEW_DESCRIPTOR = {
  schemaVersion: 1 as const,
  capabilityRef: FINANCE_POSTING_PREVIEW_HANDOFF,
  inputSchemaRef: 'erp.finance.posting-preview-input@1',
  outputSchemaRef: 'erp.finance.posting-preview-result@1',
  actions: ['accept', 'execute', 'inspect', 'cancel'] as const
}

type ValidatedInput = {
  envelope: ErpSopHandoffEnvelope
  actorScope: FinanceScope
  ledger: ErpSopHandoffDomainReference
  period: ErpSopHandoffDomainReference
  source: ErpSopHandoffDomainReference
  evidence: ErpSopHandoffEvidenceReference[]
}

@Injectable()
@SopHandoffProvider(FINANCE_POSTING_PREVIEW_HANDOFF)
export class FinanceSopHandoffProvider implements ErpSopHandoffProviderHandler {
  readonly descriptor = FINANCE_POSTING_PREVIEW_DESCRIPTOR

  constructor(private readonly store: FinanceStore) {}

  async accept(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    this.assertTarget(context.envelope)
    this.validateReferences(context.envelope)
    return this.receipt(context.envelope, 'accepted')
  }

  async execute(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    const input = await this.readInput(context)
    const book = (await this.store.list(input.actorScope, true)).find((candidate) => candidate.id === input.ledger.id)
    if (!book) return this.failure(context.envelope, 'FINANCE_LEDGER_NOT_FOUND')
    if (Number(input.ledger.revision) !== book.revision || Number(input.period.revision) !== book.revision)
      return this.failure(context.envelope, 'FINANCE_LEDGER_REVISION_CONFLICT')

    const periodId = periodIdFromReference(input.period, book.id)
    const period = book.periods.find((candidate) => candidate.id === periodId)
    if (!period) return this.failure(context.envelope, 'FINANCE_PERIOD_NOT_FOUND')
    if (!book.active) return this.blocked(context.envelope, 'FINANCE_LEDGER_INACTIVE')
    if (period.status !== 'open') return this.blocked(context.envelope, 'FINANCE_PERIOD_NOT_OPEN')

    return this.completed(context.envelope, [input.source, input.ledger, input.period], input.evidence)
  }

  async inspect(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt | null> {
    return this.execute(context)
  }

  async cancel(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    this.assertTarget(context.envelope)
    return this.failure(context.envelope, 'SOP_HANDOFF_CANCELLED', 'cancelled')
  }

  private async readInput(context: ErpSopHandoffProviderContext): Promise<ValidatedInput> {
    const envelope = this.assertTarget(context.envelope)
    if (envelope.input.schemaRef !== this.descriptor.inputSchemaRef)
      throw new ErpCoreError('validation_failed', 'Finance Handoff input schema is unsupported')
    const actor = context.actor ?? requestActor()
    if (!actor?.tenantId || !actor.userId || actor.tenantId !== envelope.scope.tenantId)
      throw new ErpCoreError('not_authorized', 'Finance Handoff requires the trusted Pipeline actor')
    if (!envelope.scope.organizationId || actor.organizationId !== envelope.scope.organizationId)
      throw new ErpCoreError('scope_mismatch', 'Finance Handoff organization does not match the Pipeline actor')
    const ledger = requiredReference(envelope.input.references, 'ledger')
    const period = requiredReference(envelope.input.references, 'accounting-period')
    return {
      envelope,
      actorScope: {
        tenantId: actor.tenantId,
        organizationId: actor.organizationId,
        userId: actor.userId
      },
      ledger,
      period,
      source: envelope.source.reference,
      evidence: envelope.input.evidence
    }
  }

  private assertTarget(envelope: ErpSopHandoffEnvelope) {
    if (envelope.target.appKey !== 'finance' || envelope.target.capabilityRef !== this.descriptor.capabilityRef)
      throw new ErpCoreError('invalid_reference', 'Finance Handoff target capability does not match this Provider')
    return envelope
  }

  private validateReferences(envelope: ErpSopHandoffEnvelope) {
    if (envelope.input.schemaRef !== this.descriptor.inputSchemaRef)
      throw new ErpCoreError('validation_failed', 'Finance Handoff input schema is unsupported')
    requiredReference(envelope.input.references, 'ledger')
    requiredReference(envelope.input.references, 'accounting-period')
  }

  private receipt(envelope: ErpSopHandoffEnvelope, status: 'accepted'): ErpSopHandoffExecutionReceipt {
    return {
      schemaVersion: 1,
      status,
      handoffId: envelope.handoffId,
      receiptId: deterministicUuid(`${envelope.handoffId}:accepted`),
      attempt: 1,
      occurredAt: envelope.updatedAt
    }
  }

  private completed(
    envelope: ErpSopHandoffEnvelope,
    outputs: ErpSopHandoffDomainReference[],
    evidence: ErpSopHandoffEvidenceReference[]
  ): ErpSopHandoffExecutionReceipt {
    return {
      schemaVersion: 1,
      status: 'completed',
      handoffId: envelope.handoffId,
      receiptId: deterministicUuid(`${envelope.handoffId}:completed`),
      attempt: 1,
      occurredAt: envelope.updatedAt,
      outputs,
      evidence,
      digest: digest({ envelope, outputs, evidence })
    }
  }

  private blocked(envelope: ErpSopHandoffEnvelope, code: string): ErpSopHandoffExecutionReceipt {
    return this.failure(envelope, code, 'blocked')
  }

  private failure(
    envelope: ErpSopHandoffEnvelope,
    code: string,
    status: 'blocked' | 'failed' | 'cancelled' = 'failed'
  ): ErpSopHandoffExecutionReceipt {
    return {
      schemaVersion: 1,
      status,
      handoffId: envelope.handoffId,
      receiptId: deterministicUuid(`${envelope.handoffId}:${status}:${code}`),
      attempt: 1,
      occurredAt: envelope.updatedAt,
      code
    }
  }
}

function requiredReference(references: ErpSopHandoffDomainReference[], type: string) {
  const reference = references.find((candidate) => candidate.type === type)
  if (!reference?.id || reference.revision === undefined)
    throw new ErpCoreError('invalid_reference', `Finance Handoff requires a ${type} reference`)
  return reference
}

function periodIdFromReference(reference: ErpSopHandoffDomainReference, bookId: string) {
  const prefix = `${bookId}:`
  if (!reference.id.startsWith(prefix)) throw new ErpCoreError('invalid_reference', 'Finance period reference is malformed')
  const periodId = reference.id.slice(prefix.length)
  if (!periodId || periodId.includes(':')) throw new ErpCoreError('invalid_reference', 'Finance period reference is malformed')
  return periodId
}

function requestActor() {
  const tenantId = RequestContext.currentTenantId()
  const userId = RequestContext.currentUserId()
  const organizationId = RequestContext.getOrganizationId()
  return tenantId && userId ? { tenantId, userId, organizationId } : undefined
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function deterministicUuid(value: string) {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32).split('')
  hex[12] = '4'
  hex[16] = ['8', '9', 'a', 'b'][Number.parseInt(hex[16], 16) % 4]
  return `${hex.slice(0, 8).join('')}-${hex.slice(8, 12).join('')}-${hex.slice(12, 16).join('')}-${hex
    .slice(16, 20)
    .join('')}-${hex.slice(20).join('')}`
}
