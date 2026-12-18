import { IsNull, type FindOptionsWhere } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'

export function scopedColumns(scope: LifecycleScope) {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    scopeKey: lifecycleScopeKey(scope),
    createdById: scope.userId,
    xpertId: scope.xpertId,
    conversationId: scope.conversationId
  }
}

export function lifecycleScopeKey(scope: LifecycleScope) {
  return `${scope.tenantId ?? '_system'}:${scope.organizationId ?? '_global'}`
}

export function scopedWhere<T extends { tenantId?: string; organizationId?: string }>(
  scope: LifecycleScope,
  where: Omit<FindOptionsWhere<T>, 'tenantId' | 'organizationId'>
): FindOptionsWhere<T> {
  return {
    ...where,
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  } as FindOptionsWhere<T>
}
