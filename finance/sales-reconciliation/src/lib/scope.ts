import { IsNull, type FindOptionsWhere } from 'typeorm'
import type { ReconciliationScope } from './types'

export type ScopeColumns = {
  tenantId?: string | null
  organizationId?: string | null
}

export function scopeColumns(scope: ReconciliationScope): ScopeColumns {
  return {
    tenantId: normalize(scope.tenantId),
    organizationId: normalize(scope.organizationId)
  }
}

export function scopeWhere<T extends ScopeColumns>(
  scope: ReconciliationScope
): FindOptionsWhere<T> {
  return {
    tenantId: normalize(scope.tenantId) ?? IsNull(),
    organizationId: normalize(scope.organizationId) ?? IsNull()
  } as FindOptionsWhere<T>
}

export function scopeKey(scope: ReconciliationScope) {
  return `${normalize(scope.tenantId) ?? 'system'}:${normalize(scope.organizationId) ?? 'global'}`
}

function normalize(value?: string | null) {
  const text = `${value ?? ''}`.trim()
  return text || null
}
