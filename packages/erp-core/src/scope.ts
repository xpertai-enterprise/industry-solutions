import { z } from 'zod'
import { erpIdSchema } from './ids.js'
import { ErpCoreError } from './errors/error-codes.js'

export const erpScopeSchema = z
  .object({
    tenantId: erpIdSchema,
    organizationId: erpIdSchema,
    workspaceId: erpIdSchema.optional(),
    projectId: erpIdSchema.optional(),
  })
  .strict()

export type ErpScope = z.infer<typeof erpScopeSchema>

export function sameErpScope(left: ErpScope, right: ErpScope): boolean {
  return (
    left.tenantId === right.tenantId &&
    left.organizationId === right.organizationId &&
    left.workspaceId === right.workspaceId &&
    left.projectId === right.projectId
  )
}

export function isErpScopeWithin(parent: ErpScope, candidate: ErpScope): boolean {
  if (parent.tenantId !== candidate.tenantId || parent.organizationId !== candidate.organizationId) {
    return false
  }

  if (parent.workspaceId !== undefined && parent.workspaceId !== candidate.workspaceId) {
    return false
  }

  if (parent.projectId !== undefined && parent.projectId !== candidate.projectId) {
    return false
  }

  return true
}

/**
 * Enforces the scope boundary before a cross-plugin read or command.
 *
 * The boolean helper above is useful for schema refinements. Callers that
 * need a stable, machine-readable failure should use this guard instead.
 */
export function assertErpScopeWithin(parent: ErpScope, candidate: ErpScope): void {
  if (!isErpScopeWithin(parent, candidate)) {
    throw new ErpCoreError('scope_mismatch', 'ERP scope does not contain the requested scope', {
      parentTenantId: parent.tenantId,
      parentOrganizationId: parent.organizationId,
      candidateTenantId: candidate.tenantId,
      candidateOrganizationId: candidate.organizationId,
    })
  }
}
