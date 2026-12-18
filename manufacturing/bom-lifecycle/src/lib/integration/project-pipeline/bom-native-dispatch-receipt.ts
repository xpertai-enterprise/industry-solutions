import type { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'

/** Native IDs may be reserved before dispatch; only a runtime receipt makes them linkable. */
export function hasBomNativeDispatchReceipt(row: Pick<LifecycleAgentExecutionEntity, 'taskId' | 'status'>): boolean {
  return Boolean(row.taskId) || ['running', 'succeeded', 'interrupted'].includes(row.status)
}

/** Clear only the pre-dispatch sentinel once a receipt exists; preserve domain/runtime diagnostics. */
export function bomExecutionError(row: Pick<LifecycleAgentExecutionEntity, 'taskId' | 'status' | 'errorMessage'>): string | null {
  return row.errorMessage === 'dispatch_receipt_pending' && hasBomNativeDispatchReceipt(row)
    ? null : row.errorMessage ?? null
}
