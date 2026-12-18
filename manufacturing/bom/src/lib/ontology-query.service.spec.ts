jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER',
  RequestContext: {
    currentToken: jest.fn()
  }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import { OntologyQueryService } from './ontology-query.service'

describe('OntologyQueryService', () => {
  const initialServiceToken = process.env.DATA_XPERT_SERVICE_TOKEN
  const scope = {
    tenantId: ' tenant-wolong ',
    organizationId: ' org-wolong '
  }
  const configResolver = {
    resolve: jest.fn(() => ({
      apiBaseUrl: 'http://data-xpert.test',
      timeoutMs: 5000
    }))
  }

  beforeEach(() => {
    jest.clearAllMocks()
    delete process.env.DATA_XPERT_SERVICE_TOKEN
    ;(RequestContext.currentToken as jest.Mock).mockReturnValue('oidc-token')
  })

  afterEach(() => {
    jest.restoreAllMocks()
    if (initialServiceToken === undefined) delete process.env.DATA_XPERT_SERVICE_TOKEN
    else process.env.DATA_XPERT_SERVICE_TOKEN = initialServiceToken
  })

  it('queries generic ontology entities with current organization isolation', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        resourceId: 'bom-quotation-qq-001',
        snapshotId: 'snapshot-1',
        graphVersion: 'graph-1',
        items: [],
        resolution: { status: 'not_found', scoreGap: null }
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    const service = new OntologyQueryService(configResolver as never)

    await service.queryEntities(scope, {
      resourceId: 'bom-quotation-qq-001',
      intent: 'Read quotation project',
      entityTypeCode: 'quotation_project',
      limit: 5
    })

    expect(configResolver.resolve).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ organizationId: ' org-wolong ' })
    )
    expect(global.fetch).toHaveBeenCalledWith(
      'http://data-xpert.test/api/uose/agent-tools/query-entities',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer oidc-token',
          'content-type': 'application/json',
          'tenant-id': 'tenant-wolong',
          'organization-id': 'org-wolong'
        }
      })
    )
    const request = (global.fetch as jest.Mock).mock.calls[0]?.[1] as RequestInit
    expect(JSON.parse(String(request.body))).toMatchObject({
      resourceId: 'bom-quotation-qq-001',
      intent: 'Read quotation project',
      scope: {
        entityTypeCode: 'quotation_project',
        limit: 5
      }
    })
  })

  it('queries ontology from a background agent with the configured service token', async () => {
    ;(RequestContext.currentToken as jest.Mock).mockReturnValue(null)
    process.env.DATA_XPERT_SERVICE_TOKEN = 'background-service-token'
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        resourceId: 'bom-quotation-qq-001',
        snapshotId: 'snapshot-1',
        graphVersion: 'graph-1',
        items: [],
        resolution: { status: 'not_found', scoreGap: null }
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    )
    const service = new OntologyQueryService(configResolver as never)

    await service.queryEntities(scope, {
      resourceId: 'bom-quotation-qq-001',
      intent: 'Read quotation project'
    })

    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer background-service-token',
          'organization-id': 'org-wolong'
        })
      })
    )
  })

  it('fails closed when current organization context is missing', async () => {
    global.fetch = jest.fn()
    const service = new OntologyQueryService(configResolver as never)

    await expect(service.queryEntities(
      { tenantId: 'tenant-wolong' },
      {
        resourceId: 'bom-quotation-qq-001',
        intent: 'Read quotation project'
      }
    )).rejects.toThrow('current organization context is required')
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('blocks stale or incomplete semantic state before quotation', async () => {
    const service = new OntologyQueryService(configResolver as never)
    jest.spyOn(service, 'queryEntities')
      .mockResolvedValueOnce(queryResult('quotation_project', 'project-1', {
        revision: 6
      }))
      .mockResolvedValueOnce(queryResult('product_feature', 'feature-1', {
        status: 'conflict'
      }))
      .mockResolvedValueOnce(queryResult('technical_bom_revision', 'technical-1', {
        status: 'locked',
        validation_error_count: 0
      }))
      .mockResolvedValueOnce(queryResult('costing_revision', 'costing-1', {
        status: 'locked',
        unpriced_count: 2
      }))

    const result = await service.evaluateQuotationQualityGate(
      { tenantId: 'tenant-wolong', organizationId: 'org-wolong' },
      {
        resourceId: 'bom-quotation-qq-001',
        project: {
          id: 'project-1',
          revision: 7,
          technicalBom: { id: 'technical-1' }
        } as never,
        costing: { id: 'costing-1' } as never
      }
    )

    expect(result.passed).toBe(false)
    expect(result.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'snapshot_stale', status: 'blocked' }),
      expect.objectContaining({ code: 'feature_conflict', status: 'blocked' }),
      expect.objectContaining({ code: 'costing_not_ready', status: 'blocked' })
    ]))
  })
})

function queryResult(
  entityTypeCode: string,
  externalKey: string,
  attributes: Record<string, string | number>
) {
  return {
    resourceId: 'bom-quotation-qq-001',
    snapshotId: 'snapshot-1',
    graphVersion: 'graph-1',
    items: [{
      entityId: `${entityTypeCode}-id`,
      entityTypeCode,
      externalKey,
      label: externalKey,
      score: 1,
      attributes
    }],
    resolution: { status: 'unique' as const, scoreGap: 1 }
  }
}
