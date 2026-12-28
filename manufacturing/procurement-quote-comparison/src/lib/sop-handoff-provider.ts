import { createHash } from 'node:crypto'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { Injectable } from '@nestjs/common'
import {
  SopHandoffProvider,
  type ErpSopHandoffDomainReference,
  type ErpSopHandoffEnvelope,
  type ErpSopHandoffExecutionReceipt,
  type ErpSopHandoffEvidenceReference,
  type ErpSopHandoffProviderContext,
  type ErpSopHandoffProviderHandler
} from '@xpert-ai/erp-xpert-runtime'
import { erpScopeFromProcurementContext, readProcurementErpProjection } from './erp-projection.js'
import { ProcurementQuoteComparisonService } from './procurement-quote-comparison.service.js'
import type { ProcurementScope } from './types.js'

export const PROCUREMENT_QUOTE_COMPARISON_HANDOFF = 'procurement.quote-comparison@1'

const PROCUREMENT_QUOTE_COMPARISON_DESCRIPTOR = {
  schemaVersion: 1 as const,
  capabilityRef: PROCUREMENT_QUOTE_COMPARISON_HANDOFF,
  inputSchemaRef: 'erp.procurement.quote-comparison-input@1',
  outputSchemaRef: 'erp.procurement.quote-comparison-result@1',
  actions: ['accept', 'execute', 'inspect', 'cancel'] as const
}

type ValidatedInput = {
  envelope: ErpSopHandoffEnvelope
  scope: ProcurementScope
  comparisonCase: ErpSopHandoffDomainReference
  evidence: ErpSopHandoffEvidenceReference[]
}

@Injectable()
@SopHandoffProvider(PROCUREMENT_QUOTE_COMPARISON_HANDOFF)
export class ProcurementSopHandoffProvider implements ErpSopHandoffProviderHandler {
  readonly descriptor = PROCUREMENT_QUOTE_COMPARISON_DESCRIPTOR

  constructor(private readonly service: ProcurementQuoteComparisonService) {}

  async accept(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    this.assertTarget(context.envelope)
    this.validateReferences(context.envelope)
    return this.receipt(context.envelope, 'accepted')
  }

  async execute(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    const input = this.readInput(context)
    if (input.envelope.approval?.decision !== 'approved')
      return this.blocked(input.envelope, 'PROCUREMENT_APPROVAL_REQUIRED')

    const erpScope = erpScopeFromProcurementContext(input.scope)
    const projection = await readProcurementErpProjection(
      this.service,
      input.scope,
      erpScope,
      input.comparisonCase.id,
      Number(input.comparisonCase.revision)
    )
    if (projection.case.revision !== Number(input.comparisonCase.revision))
      return this.failure(input.envelope, 'PROCUREMENT_CASE_REVISION_CONFLICT')
    if (projection.case.domainStatus === 'failed') return this.failure(input.envelope, 'PROCUREMENT_CASE_FAILED')

    const outputs = [input.comparisonCase]
    if (projection.recommendation)
      outputs.push({
        type: projection.recommendation.kind,
        id: projection.recommendation.id,
        revision: projection.recommendation.revision
      })
    return this.completed(input.envelope, outputs, input.evidence)
  }

  async inspect(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt | null> {
    return this.execute(context)
  }

  async cancel(context: ErpSopHandoffProviderContext): Promise<ErpSopHandoffExecutionReceipt> {
    this.assertTarget(context.envelope)
    return this.failure(context.envelope, 'SOP_HANDOFF_CANCELLED', 'cancelled')
  }

  private readInput(context: ErpSopHandoffProviderContext): ValidatedInput {
    const envelope = this.assertTarget(context.envelope)
    if (envelope.input.schemaRef !== this.descriptor.inputSchemaRef)
      throw new ErpCoreError('validation_failed', 'Procurement Handoff input schema is unsupported')
    const actor = context.actor
    if (!actor?.tenantId || !actor.userId || actor.tenantId !== envelope.scope.tenantId)
      throw new ErpCoreError('not_authorized', 'Procurement Handoff requires the trusted Pipeline actor')
    if (envelope.scope.organizationId && actor.organizationId !== envelope.scope.organizationId)
      throw new ErpCoreError('scope_mismatch', 'Procurement Handoff organization does not match the Pipeline actor')
    const comparisonCase = requiredReference(envelope.input.references, 'comparison-case')
    return {
      envelope,
      comparisonCase,
      evidence: envelope.input.evidence,
      scope: {
        tenantId: actor.tenantId,
        organizationId: actor.organizationId ?? null,
        workspaceId: envelope.scope.workspaceId ?? null,
        projectId: envelope.scope.projectId ?? null,
        userId: actor.userId
      }
    }
  }

  private assertTarget(envelope: ErpSopHandoffEnvelope) {
    if (envelope.target.appKey !== 'procurement' || envelope.target.capabilityRef !== this.descriptor.capabilityRef)
      throw new ErpCoreError('invalid_reference', 'Procurement Handoff target capability does not match this Provider')
    return envelope
  }

  private validateReferences(envelope: ErpSopHandoffEnvelope) {
    if (envelope.input.schemaRef !== this.descriptor.inputSchemaRef)
      throw new ErpCoreError('validation_failed', 'Procurement Handoff input schema is unsupported')
    requiredReference(envelope.input.references, 'comparison-case')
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
    throw new ErpCoreError('invalid_reference', `Procurement Handoff requires a ${type} reference`)
  return reference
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
