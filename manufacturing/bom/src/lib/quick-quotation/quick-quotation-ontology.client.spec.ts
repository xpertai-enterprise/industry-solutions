jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER',
  RequestContext: {
    currentToken: jest.fn(),
  },
}));

import { RequestContext } from '@xpert-ai/plugin-sdk';
import type {
  BomOntologyPublishRequest,
  BomOntologyPublishResponse,
} from './quick-quotation-ontology.types';
import { QuickQuotationOntologyClient } from './quick-quotation-ontology.client';

describe('QuickQuotationOntologyClient organization isolation', () => {
  const initialServiceToken = process.env.DATA_XPERT_SERVICE_TOKEN;
  const payload = {
    sourcePlugin: '@xpert-ai/plugin-bom',
  } as BomOntologyPublishRequest;
  const published = {
    resourceId: 'bom-quick-quotation-dataset',
    partitionKey: 'project-1',
    snapshotId: 'snapshot-1',
  } as BomOntologyPublishResponse;
  const definition = {
    definitionId: '20fbeb02-dc8b-4d5e-bf11-177a17dbfdcc',
    resourceId: 'bom-quick-quotation-ontology',
    semanticVersion: '1.1.1',
    versionNo: 1,
  };
  const configResolver = {
    resolve: jest.fn(() => ({
      apiBaseUrl: 'http://data-xpert.test',
      timeoutMs: 5000,
    })),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.DATA_XPERT_SERVICE_TOKEN;
    (RequestContext.currentToken as jest.Mock).mockReturnValue('oidc-token');
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(definition), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(published), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (initialServiceToken === undefined) delete process.env.DATA_XPERT_SERVICE_TOKEN;
    else process.env.DATA_XPERT_SERVICE_TOKEN = initialServiceToken;
  });

  it('publishes with the selected tenant and organization headers', async () => {
    const client = new QuickQuotationOntologyClient(configResolver as never);

    await expect(
      client.publish(
        {
          tenantId: ' tenant-wolong ',
          organizationId: ' org-wolong ',
        },
        'bom-quick-quotation-dataset',
        'project-1',
        payload,
      ),
    ).resolves.toEqual(published);

    expect(configResolver.resolve).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ organizationId: ' org-wolong ' }),
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      'http://data-xpert.test/api/uose/ontology-definitions/resolve-reference?resourceId=bom-quick-quotation-ontology&semanticVersion=1.1.1',
      expect.objectContaining({
        method: 'GET',
        headers: {
          Authorization: 'Bearer oidc-token',
          'content-type': 'application/json',
          'tenant-id': 'tenant-wolong',
          'organization-id': 'org-wolong',
        },
      }),
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'http://data-xpert.test/api/uose/business-ontology/resources/bom-quick-quotation-dataset/partitions/project-1/publish',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer oidc-token',
          'content-type': 'application/json',
          'tenant-id': 'tenant-wolong',
          'organization-id': 'org-wolong',
        },
        body: JSON.stringify({
          sourcePlugin: '@xpert-ai/plugin-bom',
          definitionRef: {
            definitionId: '20fbeb02-dc8b-4d5e-bf11-177a17dbfdcc',
            semanticVersion: '1.1.1',
          },
        }),
      }),
    );
  });

  it('publishes from a background agent with the configured service token', async () => {
    (RequestContext.currentToken as jest.Mock).mockReturnValue(null);
    process.env.DATA_XPERT_SERVICE_TOKEN = 'background-service-token';
    const client = new QuickQuotationOntologyClient(configResolver as never);

    await client.publish(
      { tenantId: 'tenant-wolong', organizationId: 'org-wolong' },
      'bom-quick-quotation-dataset',
      'project-1',
      payload,
    );

    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer background-service-token',
          'organization-id': 'org-wolong',
        }),
      }),
    );
  });

  it('fails closed instead of publishing to the token default organization', async () => {
    const client = new QuickQuotationOntologyClient(configResolver as never);

    await expect(
      client.publish(
        {
          tenantId: 'tenant-wolong',
        },
        'bom-quick-quotation-dataset',
        'project-1',
        payload,
      ),
    ).rejects.toThrow('current organization context is required');

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('fails before instance publication when the pinned definition version is unavailable', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response('definition not found', {
        status: 404,
        headers: { 'content-type': 'text/plain' },
      }),
    );
    const client = new QuickQuotationOntologyClient(configResolver as never);

    await expect(
      client.publish(
        {
          tenantId: 'tenant-wolong',
          organizationId: 'org-wolong',
        },
        'bom-quick-quotation-dataset',
        'project-1',
        payload,
      ),
    ).rejects.toThrow(
      "Published BOM ontology definition 'bom-quick-quotation-ontology@1.1.1' could not be resolved",
    );

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('creates, validates and publishes the reusable definition in the selected organization', async () => {
    const summary = {
      id: definition.definitionId,
      resourceId: definition.resourceId,
      name: '统一 BOM 快速报价本体',
      draftRevision: 1,
      publishedRevision: null,
      currentVersionNo: 0,
      counts: {
        entityTypes: 0,
        relationTypes: 0,
        actionTypes: 0,
        instances: 0,
        relations: 0,
      },
      createdAt: '2026-07-31T08:00:00.000Z',
      updatedAt: '2026-07-31T08:00:00.000Z',
      draft: {
        entityTypes: [],
        relationTypes: [],
        actionTypes: [],
        dataBindings: [],
        instances: [],
        relations: [],
        layout: { entityTypePositions: {}, instancePositions: {} },
      },
    };
    const updated = { ...summary, draftRevision: 2 };
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(jsonResponse({ items: [] }))
      .mockResolvedValueOnce(jsonResponse(summary))
      .mockResolvedValueOnce(jsonResponse(updated))
      .mockResolvedValueOnce(
        jsonResponse({
          revision: 2,
          valid: true,
          counts: {
            entityTypes: 15,
            relationTypes: 19,
            actionTypes: 0,
            instances: 0,
            relations: 0,
          },
          issues: [],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          definition: {
            ...updated,
            publishedRevision: 2,
            currentVersionNo: 1,
            publishedAt: '2026-07-31T08:01:00.000Z',
          },
          version: {
            id: 'version-1',
            versionNo: 1,
            semanticVersion: '1.1.1',
            status: 'published',
            sourceRevision: 2,
            snapshotId: 'snapshot-definition-1',
            graphVersion: 'graph-1',
            ontologyId: 'ontology-1',
            createdAt: '2026-07-31T08:01:00.000Z',
            publishedAt: '2026-07-31T08:01:00.000Z',
          },
          snapshot: {
            resourceId: definition.resourceId,
            snapshotId: 'snapshot-definition-1',
            graphVersion: 'graph-1',
            ontologyId: 'ontology-1',
            counts: {
              entityTypes: 15,
              relationTypes: 19,
              actionTypes: 0,
              instances: 0,
              relations: 0,
              triples: 3921,
            },
          },
        }),
      );
    const client = new QuickQuotationOntologyClient(configResolver as never);

    const result = await client.syncDefinition(
      {
        tenantId: 'tenant-wolong',
        organizationId: 'org-wolong',
      },
      { confirmOverwrite: false },
    );

    expect(result).toEqual(
      expect.objectContaining({
        changed: true,
        operation: 'created_and_published',
        semanticVersion: '1.1.1',
        snapshotId: 'snapshot-definition-1',
      }),
    );
    expect(global.fetch).toHaveBeenCalledTimes(6);
    for (const call of (global.fetch as jest.Mock).mock.calls) {
      expect(call[1]).toEqual(
        expect.objectContaining({
          headers: expect.objectContaining({
            'tenant-id': 'tenant-wolong',
            'organization-id': 'org-wolong',
          }),
        }),
      );
    }
    const updateRequest = (global.fetch as jest.Mock).mock
      .calls[3][1] as RequestInit;
    const updateBody = JSON.parse(String(updateRequest.body)) as {
      draft: {
        entityTypes: unknown[];
        relationTypes: unknown[];
        instances: unknown[];
      };
    };
    expect(updateBody.draft.entityTypes).toHaveLength(15);
    expect(updateBody.draft.relationTypes).toHaveLength(19);
    expect(updateBody.draft.instances).toEqual([]);
  });

  it('is idempotent when the pinned definition version is already published', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(jsonResponse(definition));
    const client = new QuickQuotationOntologyClient(configResolver as never);

    const result = await client.syncDefinition(
      {
        tenantId: 'tenant-wolong',
        organizationId: 'org-wolong',
      },
      { confirmOverwrite: false },
    );

    expect(result).toEqual(
      expect.objectContaining({
        changed: false,
        operation: 'already_current',
        definitionId: definition.definitionId,
        semanticVersion: '1.1.1',
      }),
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('requires explicit confirmation before replacing an existing draft', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              id: definition.definitionId,
              resourceId: definition.resourceId,
              name: 'BOM ontology',
              draftRevision: 3,
              currentVersionNo: 0,
              counts: {
                entityTypes: 1,
                relationTypes: 0,
                actionTypes: 0,
                instances: 0,
                relations: 0,
              },
              createdAt: '2026-07-31T08:00:00.000Z',
              updatedAt: '2026-07-31T08:00:00.000Z',
            },
          ],
        }),
      );
    const client = new QuickQuotationOntologyClient(configResolver as never);

    await expect(
      client.syncDefinition(
        {
          tenantId: 'tenant-wolong',
          organizationId: 'org-wolong',
        },
        { confirmOverwrite: false },
      ),
    ).rejects.toThrow('Confirm overwrite');

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
