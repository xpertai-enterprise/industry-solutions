import { RequestContext } from '@xpert-ai/plugin-sdk'

export type DataXpertRequestScope = {
  tenantId?: string | null
  organizationId?: string | null
}

export const DATA_XPERT_SERVICE_TOKEN_ENV = 'DATA_XPERT_SERVICE_TOKEN'

/**
 * Resolve the actor token used for outbound data-xpert requests.
 *
 * Interactive Workbench requests keep using the current user's OIDC token.
 * Background channels such as DingTalk, scheduled automations and managed
 * agent runs do not have an inbound HTTP Authorization header, so they may use
 * an explicitly configured, organization-authorized service credential.
 */
export function resolveDataXpertAccessToken(): string {
  const requestToken = normalizeBearerToken(RequestContext.currentToken())
  if (requestToken) return requestToken

  const serviceToken = normalizeBearerToken(process.env[DATA_XPERT_SERVICE_TOKEN_ENV])
  if (serviceToken) return serviceToken

  throw new Error(
    `data-xpert access token is not available; authenticate the request or configure ${DATA_XPERT_SERVICE_TOKEN_ENV}`
  )
}

export function dataXpertRequestHeaders(
  token: string,
  scope: DataXpertRequestScope
): Record<string, string> {
  const organizationId = normalizeScopeId(scope.organizationId)
  if (!organizationId) {
    throw new Error('current organization context is required for data-xpert requests')
  }

  const tenantId = normalizeScopeId(scope.tenantId)
  return {
    Authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    ...(tenantId ? { 'tenant-id': tenantId } : {}),
    'organization-id': organizationId
  }
}

function normalizeScopeId(value?: string | null): string | undefined {
  const normalized = value?.trim()
  return normalized || undefined
}

function normalizeBearerToken(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().replace(/^Bearer\s+/i, '').trim()
  return normalized || undefined
}
