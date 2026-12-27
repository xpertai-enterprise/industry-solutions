import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { XpertTool, XpertToolProvider, type XpertBusinessToolContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  assertErpRevision,
  assertErpScopeWithin,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpPostingPreviewSchema,
  erpScopeSchema,
  type ErpEntityRef,
  type ErpScope
} from '@xpert-ai/erp-core'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { buildPostingPreview, readExternalDocument } from './erp-adapter.js'
import { FinanceStore, type FinanceScope } from './platform/index.js'

const financeReadInputSchema = z.object({ reference: erpEntityRefSchema }).strict()
const financeReadOutputSchema = z
  .object({
    source: erpEntityRefSchema,
    scope: erpScopeSchema,
    value: z.unknown()
  })
  .strict()

const postingLineInputSchema = z
  .object({
    lineId: z.string().trim().min(1).max(256),
    accountCode: z.string().trim().min(1).max(64),
    direction: z.enum(['debit', 'credit']),
    amountFen: z.number().int().safe().positive(),
    description: z.string().trim().min(1).max(1000),
    evidence: z.array(erpEvidenceRefSchema).default([])
  })
  .strict()

const financePostingPreviewInputSchema = z
  .object({
    ledger: erpEntityRefSchema,
    periodId: z.string().trim().min(1).max(32),
    source: erpEntityRefSchema,
    lines: z.array(postingLineInputSchema).min(1).max(500),
    evidence: z.array(erpEvidenceRefSchema).default([]),
    previewId: z.string().trim().min(1).max(256).optional(),
    createdAt: z.string().datetime({ offset: true }).optional()
  })
  .strict()

function coreScope(context: XpertBusinessToolContext): ErpScope {
  if (!context.organizationId) throw new ForbiddenException('ERP_ORGANIZATION_REQUIRED')
  return erpScopeSchema.parse({
    tenantId: context.tenantId,
    organizationId: context.organizationId,
    ...(context.workspaceId ? { workspaceId: context.workspaceId } : {}),
    ...(context.projectId ? { projectId: context.projectId } : {})
  })
}

function financeScope(context: XpertBusinessToolContext): FinanceScope {
  if (!context.organizationId) throw new ForbiddenException('ERP_ORGANIZATION_REQUIRED')
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId,
    userId: context.principal.userId ?? context.principal.id
  }
}

function bookIdFromReference(reference: ErpEntityRef): string {
  if (reference.plugin !== 'finance') throw new ErpCoreError('invalid_reference', 'Reference is not owned by Finance')
  if (reference.kind === 'ledger') return reference.id
  const [bookId] = reference.id.split(':')
  if (!bookId) throw new ErpCoreError('invalid_reference', 'Finance reference does not contain a ledger id')
  return bookId
}

@Injectable()
@XpertToolProvider({
  provider: 'finance_erp_tools',
  componentKey: 'finance-erp-tools',
  name: 'Finance ERP read-only tools',
  description: 'Read Finance ERP references and prepare review-only posting previews.',
})
export class FinanceErpTools {
  constructor(private readonly store: FinanceStore) {}

  @XpertTool({
    name: 'finance_erp_read_reference',
    title: 'Read a Finance ERP reference',
    description: 'Read an authorized Finance ledger, accounting period, or voucher projection without changing the ledger.',
    inputSchema: financeReadInputSchema,
    outputSchema: financeReadOutputSchema,
    middleware: false,
    mcp: {
      behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
      requiredContext: ['tenant', 'organization', 'principal', 'execution'],
      visibility: ['model', 'app']
    }
  })
  async readReference(input: z.infer<typeof financeReadInputSchema>, context: XpertBusinessToolContext) {
    const erpScope = coreScope(context)
    const scope = financeScope(context)
    assertErpScopeWithin(erpScope, input.reference.scope)
    const bookId = bookIdFromReference(input.reference)
    const book = (await this.store.list(scope, true)).find((candidate) => candidate.id === bookId)
    if (!book) throw new NotFoundException('ERP_FINANCE_REFERENCE_NOT_FOUND')
    const result = readExternalDocument(book, input.reference, erpScope)
    if (!result) throw new NotFoundException('ERP_FINANCE_REFERENCE_NOT_FOUND')
    return financeReadOutputSchema.parse(result)
  }

  @XpertTool({
    name: 'finance_erp_build_posting_preview',
    title: 'Build a Finance posting preview',
    description: 'Prepare a balanced, review-only Finance posting preview from an authorized ledger and external source reference.',
    inputSchema: financePostingPreviewInputSchema,
    outputSchema: erpPostingPreviewSchema,
    middleware: false,
    mcp: {
      behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
      requiredContext: ['tenant', 'organization', 'principal', 'execution'],
      visibility: ['model', 'app']
    }
  })
  async buildPostingPreview(
    input: z.infer<typeof financePostingPreviewInputSchema>,
    context: XpertBusinessToolContext
  ) {
    const erpScope = coreScope(context)
    const scope = financeScope(context)
    if (input.ledger.plugin !== 'finance' || input.ledger.kind !== 'ledger') {
      throw new ErpCoreError('invalid_reference', 'Posting preview requires a Finance ledger reference')
    }
    assertErpScopeWithin(erpScope, input.ledger.scope)
    const book = (await this.store.list(scope, true)).find((candidate) => candidate.id === input.ledger.id)
    if (!book) throw new NotFoundException('ERP_FINANCE_LEDGER_NOT_FOUND')
    if (input.ledger.revision !== undefined) assertErpRevision(input.ledger.revision, book.revision)
    return erpPostingPreviewSchema.parse(
      buildPostingPreview({
        book,
        scope: erpScope,
        periodId: input.periodId,
        source: input.source,
        lines: input.lines,
        evidence: input.evidence,
        previewId: input.previewId,
        createdAt: input.createdAt
      })
    )
  }
}
