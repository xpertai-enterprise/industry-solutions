import { ForbiddenException, Injectable } from '@nestjs/common'
import { XpertTool, XpertToolProvider, type XpertBusinessToolContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  erpApprovalDecisionSchema,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpRevisionSchema,
  erpSopHandoffSchema,
  erpTimestampSchema,
  type ErpScope
} from '@xpert-ai/erp-core'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { toErpFinancePostingHandoff } from './erp-adapter.js'
import {
  erpScopeFromProcurementContext,
  procurementErpProjectionSchema,
  readProcurementErpProjection
} from './erp-projection.js'
import { ProcurementQuoteComparisonService } from './procurement-quote-comparison.service.js'
import type { ProcurementScope } from './types.js'

const projectionInputSchema = z
  .object({
    caseId: z.string().trim().min(1).max(256),
    revision: erpRevisionSchema
  })
  .strict()

const handoffInputSchema = z
  .object({
    caseId: z.string().trim().min(1).max(256),
    revision: erpRevisionSchema,
    decision: erpApprovalDecisionSchema,
    ledger: erpEntityRefSchema,
    handoffId: erpIdSchema,
    correlationId: erpIdSchema,
    evidence: z.array(erpEvidenceRefSchema).default([]),
    createdAt: erpTimestampSchema
  })
  .strict()

function procurementScope(context: XpertBusinessToolContext): ProcurementScope {
  if (!context.organizationId) throw new ForbiddenException('ERP_ORGANIZATION_REQUIRED')
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId,
    workspaceId: context.workspaceId ?? null,
    projectId: context.projectId ?? null,
    userId: context.principal.userId ?? context.principal.id,
    assistantId: context.xpertId ?? null,
    conversationId: context.conversationId ?? null,
    threadId: context.threadId ?? null
  }
}

@Injectable()
@XpertToolProvider({
  provider: 'procurement_erp_tools',
  componentKey: 'procurement-erp-tools',
  name: 'Procurement ERP read-only tools',
  description: 'Read scoped quote comparison projections and prepare approved Finance handoffs.',
})
export class ProcurementErpTools {
  constructor(private readonly service: ProcurementQuoteComparisonService) {}

  @XpertTool({
    name: 'procurement_erp_read_projection',
    title: 'Read a Procurement ERP projection',
    description: 'Read an authorized comparison case projection without exposing raw quote contents or changing procurement data.',
    inputSchema: projectionInputSchema,
    outputSchema: procurementErpProjectionSchema,
    middleware: false,
    mcp: {
      behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
      requiredContext: ['tenant', 'organization', 'principal', 'execution'],
      visibility: ['model', 'app']
    }
  })
  async readProjection(input: z.infer<typeof projectionInputSchema>, context: XpertBusinessToolContext) {
    const scope = procurementScope(context)
    const erpScope = erpScopeFromProcurementContext(scope)
    return procurementErpProjectionSchema.parse(
      await readProcurementErpProjection(this.service, scope, erpScope, input.caseId, input.revision)
    )
  }

  @XpertTool({
    name: 'procurement_erp_prepare_finance_handoff',
    title: 'Prepare an approved Finance handoff',
    description: 'Serialize an existing human-approved Procurement decision into the standard Finance SOP handoff. This tool does not approve the decision.',
    inputSchema: handoffInputSchema,
    outputSchema: erpSopHandoffSchema,
    middleware: false,
    mcp: {
      behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
      requiredContext: ['tenant', 'organization', 'principal', 'execution'],
      visibility: ['model', 'app']
    }
  })
  async prepareFinanceHandoff(
    input: z.infer<typeof handoffInputSchema>,
    context: XpertBusinessToolContext
  ) {
    const scope = procurementScope(context)
    const erpScope: ErpScope = erpScopeFromProcurementContext(scope)
    const projection = await readProcurementErpProjection(this.service, scope, erpScope, input.caseId, input.revision)
    if (input.decision.target.id !== projection.case.id || input.decision.expectedRevision !== projection.case.expectedRevision) {
      throw new ErpCoreError('revision_conflict', 'Approval decision does not match the current Procurement case revision')
    }
    if (input.decision.decision !== 'approve') {
      throw new ErpCoreError('invalid_transition', 'Finance handoff requires an approved supplier decision')
    }
    if (!projection.recommendation) {
      throw new ErpCoreError('invalid_reference', 'Finance handoff requires a Procurement recommendation')
    }
    if (input.ledger.plugin !== 'finance' || input.ledger.kind !== 'ledger') {
      throw new ErpCoreError('invalid_reference', 'Finance handoff requires a Finance ledger target')
    }
    return erpSopHandoffSchema.parse(
      toErpFinancePostingHandoff({
        source: projection.case,
        ledger: input.ledger,
        scope: erpScope,
        expectedRevision: input.revision,
        correlationId: input.correlationId,
        handoffId: input.handoffId,
        evidence: input.evidence,
        createdAt: input.createdAt
      })
    )
  }
}
