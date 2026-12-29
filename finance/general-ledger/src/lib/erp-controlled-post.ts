import {
  assertErpScopeWithin,
  erpControlledCommandSchema,
  erpIdSchema,
  erpScopeSchema,
  ErpCoreError,
  type ErpControlledCommand,
  type ErpScope,
} from '@xpert-ai/erp-core'
import type { FinanceStore, FinanceResult, FinanceScope } from './platform/index.js'

export const FINANCE_CONTROLLED_POST_OPERATION = 'finance.post@1' as const

export type FinanceControlledPostRequest = {
  command: ErpControlledCommand
  entityId: string
  periodId: string
  voucherIds: readonly string[]
  locale?: 'zh-CN' | 'en-US'
}

function hostErpScope(scope: FinanceScope): ErpScope {
  return erpScopeSchema.parse({ tenantId: scope.tenantId, organizationId: scope.organizationId })
}

/**
 * Executes the Finance-owned `post` domain command after the Core controlled
 * command bridge has supplied human confirmation and approval evidence.
 * Finance remains the only owner of role checks, CAS updates, receipts, and
 * ledger mutation. This adapter only maps the stable ERP envelope to the
 * existing Finance command input.
 */
export async function executeFinanceControlledPost(
  store: Pick<FinanceStore, 'act'>,
  scope: FinanceScope,
  input: FinanceControlledPostRequest,
): Promise<FinanceResult> {
  const command = erpControlledCommandSchema.parse(input.command)
  if (command.operationRef !== FINANCE_CONTROLLED_POST_OPERATION) {
    throw new ErpCoreError('unsupported_operation', `Finance does not execute ${command.operationRef} as controlled post`)
  }
  assertErpScopeWithin(hostErpScope(scope), command.scope)
  if (command.target.plugin !== 'finance' || command.target.kind !== 'ledger') {
    throw new ErpCoreError('invalid_reference', 'Finance controlled post requires a Finance ledger target')
  }
  if (command.target.revision !== command.expectedRevision) {
    throw new ErpCoreError('revision_conflict', 'Finance controlled post target revision must match expectedRevision', {
      expectedRevision: String(command.expectedRevision),
      actualRevision: command.target.revision === undefined ? 'missing' : String(command.target.revision),
    })
  }
  const entityId = erpIdSchema.parse(input.entityId)
  const periodId = erpIdSchema.parse(input.periodId)
  if (input.voucherIds.length === 0) {
    throw new ErpCoreError('invalid_reference', 'Finance controlled post requires at least one voucher')
  }
  const voucherIds = input.voucherIds.map((id) => erpIdSchema.parse(id))

  return store.act(scope, 'runCommand', {
    requestId: command.idempotencyKey,
    bookId: command.target.id,
    entityId,
    periodId,
    expectedRevision: command.expectedRevision,
    command: { type: 'post', ids: voucherIds },
    ...(input.locale ? { locale: input.locale } : {}),
  })
}
