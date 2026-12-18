jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER',
  RequestContext: { currentToken: jest.fn() }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import type { BomOntologyPublishRequest, BomOntologyPublishResponse } from '../../ontology-projection.types'
import { MaterialOntologyUoseClient } from './material-ontology-uose.client'

describe('MaterialOntologyUoseClient', () => {
  const configResolver = {
    resolve: jest.fn(() => ({ apiBaseUrl: 'http://data-xpert.test', timeoutMs: 5_000 }))
  }

  beforeEach(() => {
    jest.clearAllMocks()
    ;(RequestContext.currentToken as jest.Mock).mockReturnValue('oidc-token')
  })

  afterEach(() => jest.restoreAllMocks())

  it('pins the published definition and preserves tenant/organization scope', async () => {
    const definition = {
      definitionId: '20fbeb02-dc8b-4d5e-bf11-177a17dbfdcc',
      resourceId: 'bom-material-ontology',
      semanticVersion: '1.3.0',
      versionNo: 2
    }
    const published = {
      resourceId: 'bom-material-master-dataset',
      partitionKey: 'canonical-materials',
      snapshotId: 'snapshot-1',
      graphVersion: 'graph-1',
      ontologyId: 'ontology-1',
      counts: { entities: 2, relations: 1, actions: 0, triples: 10 },
      warnings: []
    } satisfies BomOntologyPublishResponse
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(definition))
      .mockResolvedValueOnce(jsonResponse(published))
    const client = new MaterialOntologyUoseClient(configResolver as never)

    await expect(client.publishPartition(
      { tenantId: ' tenant-1 ', organizationId: ' org-1 ' },
      'bom-material-master-dataset',
      'canonical-materials',
      { sourcePlugin: 'bom' } as BomOntologyPublishRequest
    )).resolves.toEqual(published)

    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'http://data-xpert.test/api/uose/business-ontology/resources/bom-material-master-dataset/partitions/canonical-materials/publish',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer oidc-token',
          'content-type': 'application/json',
          'tenant-id': 'tenant-1',
          'organization-id': 'org-1'
        },
        body: JSON.stringify({
          sourcePlugin: 'bom',
          definitionRef: {
            definitionId: definition.definitionId,
            semanticVersion: '1.3.0'
          }
        })
      })
    )
  })

  it('fails closed when organization scope is absent', async () => {
    global.fetch = jest.fn()
    const client = new MaterialOntologyUoseClient(configResolver as never)

    await expect(client.publishPartition(
      { tenantId: 'tenant-1' },
      'bom-material-master-dataset',
      'canonical-materials',
      { sourcePlugin: 'bom' } as BomOntologyPublishRequest
    )).rejects.toThrow('current organization context is required')
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('retries the same semantic version when its previous publication failed', async () => {
    const definition = {
      id: '20fbeb02-dc8b-4d5e-bf11-177a17dbfdcc',
      resourceId: 'bom-material-ontology',
      draftRevision: 3
    }
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(jsonResponse({ items: [definition] }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ versionNo: 1, semanticVersion: '1.3.0', status: 'failed' }]
      }))
      .mockResolvedValueOnce(jsonResponse({ ...definition, draftRevision: 4, draft: {} }))
      .mockResolvedValueOnce(jsonResponse({
        valid: true,
        counts: { entityTypes: 6, relationTypes: 10, actionTypes: 0, instances: 0, relations: 0 },
        issues: []
      }))
      .mockResolvedValueOnce(jsonResponse({
        definition: { ...definition, draftRevision: 4, draft: {} },
        version: { versionNo: 1, semanticVersion: '1.3.0', status: 'published' },
        snapshot: { snapshotId: 'snapshot-1', graphVersion: 'graph-1', ontologyId: 'ontology-1' }
      }))
    const client = new MaterialOntologyUoseClient(configResolver as never)

    await expect(client.syncDefinition(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      { confirmOverwrite: true }
    )).resolves.toMatchObject({
      changed: true,
      operation: 'updated_and_published',
      semanticVersion: '1.3.0'
    })

    expect(global.fetch).toHaveBeenCalledTimes(6)
  })
})

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}
