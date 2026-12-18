import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'

const scope = {
  tenantId: 'tenant-1',
  organizationId: 'organization-1',
  userId: 'user-1'
}

const project = {
  id: 'project-1',
  projectNo: 'QQ-2026-0001',
  name: 'Quotation test',
  customerName: 'Customer',
  quantity: 1,
  status: 'priced',
  revision: 3,
  superBomVersionId: 'super-bom-version-1',
  sources: [],
  facts: []
}

describe('QuickQuotationOntologyService', () => {
  it('bootstraps a missing reusable definition before publishing the project partition', async () => {
    const ontologyClient = {
      getDefinitionStatus: jest.fn(async () => ({ state: 'missing' })),
      syncDefinition: jest.fn(async () => ({ changed: true })),
      publish: jest.fn(async () => ({
        resourceId: 'bom-quick-quotation-dataset',
        partitionKey: 'project-1'
      }))
    }
    const service = new QuickQuotationOntologyService(
      { getProject: jest.fn(async () => project) } as never,
      {} as never,
      ontologyClient as never
    )

    await service.publish(scope, project.id)

    expect(ontologyClient.syncDefinition).toHaveBeenCalledWith(scope, {
      confirmOverwrite: false
    })
    expect(ontologyClient.syncDefinition.mock.invocationCallOrder[0])
      .toBeLessThan(ontologyClient.publish.mock.invocationCallOrder[0])
  })

  it('does not rewrite an already current reusable definition', async () => {
    const ontologyClient = {
      getDefinitionStatus: jest.fn(async () => ({ state: 'current' })),
      syncDefinition: jest.fn(),
      publish: jest.fn(async () => ({
        resourceId: 'bom-quick-quotation-dataset',
        partitionKey: 'project-1'
      }))
    }
    const service = new QuickQuotationOntologyService(
      { getProject: jest.fn(async () => project) } as never,
      {} as never,
      ontologyClient as never
    )

    await service.publish(scope, project.id)

    expect(ontologyClient.syncDefinition).not.toHaveBeenCalled()
    expect(ontologyClient.publish).toHaveBeenCalled()
  })
})
