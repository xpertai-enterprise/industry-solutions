import { RequestContext } from '@xpert-ai/plugin-sdk'
import {
  DATA_XPERT_SERVICE_TOKEN_ENV,
  dataXpertRequestHeaders,
  resolveDataXpertAccessToken
} from './data-xpert-request-headers'

describe('dataXpertRequestHeaders', () => {
  const initialServiceToken = process.env[DATA_XPERT_SERVICE_TOKEN_ENV]

  afterEach(() => {
    jest.restoreAllMocks()
    if (initialServiceToken === undefined) delete process.env[DATA_XPERT_SERVICE_TOKEN_ENV]
    else process.env[DATA_XPERT_SERVICE_TOKEN_ENV] = initialServiceToken
  })

  it('includes the explicit organization and optional tenant scope', () => {
    expect(
      dataXpertRequestHeaders('token-1', {
        tenantId: 'tenant-1',
        organizationId: 'org-1'
      })
    ).toEqual({
      Authorization: 'Bearer token-1',
      'content-type': 'application/json',
      'tenant-id': 'tenant-1',
      'organization-id': 'org-1'
    })
  })

  it('rejects a blank organization rather than relying on a default', () => {
    expect(() =>
      dataXpertRequestHeaders('token-1', {
        tenantId: 'tenant-1',
        organizationId: '  '
      })
    ).toThrow('current organization context is required')
  })

  it('prefers the interactive request OIDC token over the service credential', () => {
    jest.spyOn(RequestContext, 'currentToken').mockReturnValue('interactive-token')
    process.env[DATA_XPERT_SERVICE_TOKEN_ENV] = 'service-token'

    expect(resolveDataXpertAccessToken()).toBe('interactive-token')
  })

  it('uses the configured service credential for background agent runs', () => {
    jest.spyOn(RequestContext, 'currentToken').mockReturnValue(null)
    process.env[DATA_XPERT_SERVICE_TOKEN_ENV] = 'Bearer service-token'

    expect(resolveDataXpertAccessToken()).toBe('service-token')
  })

  it('explains the required environment variable when neither credential exists', () => {
    jest.spyOn(RequestContext, 'currentToken').mockReturnValue(null)
    delete process.env[DATA_XPERT_SERVICE_TOKEN_ENV]

    expect(() => resolveDataXpertAccessToken()).toThrow(DATA_XPERT_SERVICE_TOKEN_ENV)
  })
})
