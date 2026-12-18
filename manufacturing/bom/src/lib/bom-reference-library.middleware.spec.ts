jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import {
  BomReferenceLibraryAdminMiddleware,
  BomReferenceLibraryUseMiddleware
} from './bom-reference-library.middleware'
import {
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_USE_FEATURE,
  BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME
} from './constants'

describe('BomReferenceLibraryAdminMiddleware', () => {
  beforeEach(() => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-1')
  })

  it('exposes admin middleware metadata and tools', async () => {
    const middleware = new BomReferenceLibraryAdminMiddleware({} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )

    expect(middleware.meta.name).toBe(BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_REFERENCE_LIBRARY_ADMIN_FEATURE])
    expect(agentMiddleware.name).toBe(BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([
      'bom_create_reference_package',
      'bom_upsert_reference_source_document',
      'bom_upsert_reference_requirement',
      'bom_finalize_reference_package',
      'bom_reindex_reference_package_to_knowledgebase',
      'bom_report_reference_package_failure'
    ])
    expect(agentMiddleware.tools?.find((item) => item.name === 'bom_create_reference_package')?.description).toContain(
      'Knowledgebase source documents'
    )
    expect(
      agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_reference_requirement')?.description
    ).toContain('pending until an administrator confirms')
  })

  it('creates a reusable reference package from the admin tool', async () => {
    const referenceLibraryService = {
      createReferencePackage: jest.fn(async () => ({
        id: 'pkg-1',
        packageCode: '25C13087',
        version: 'v1',
        status: 'draft',
        active: false,
        boundProductProfileRootId: 'root-1',
        sourceDocumentCount: 0,
        requirementCount: 0
      }))
    }
    const middleware = new BomReferenceLibraryAdminMiddleware(referenceLibraryService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const createTool = agentMiddleware.tools?.find((item) => item.name === 'bom_create_reference_package')

    const raw = await createTool?.invoke({
      packageCode: '25C13087',
      customerName: '示例工业客户A有限公司',
      boundProductProfileRootId: 'root-1',
      sourceRootPath:
        '/Users/xpertai/Pro/architecture-docs/25C13087示例工业客户A有限公司合同新增_8909320260127092604'
    })
    const result = JSON.parse(String(raw))

    expect(referenceLibraryService.createReferencePackage).toHaveBeenCalledWith(
      expect.objectContaining({
        packageCode: '25C13087',
        customerName: '示例工业客户A有限公司',
        boundProductProfileRootId: 'root-1'
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      })
    )
    expect(result.packageId).toBe('pkg-1')
    expect(result.boundProductProfileRootId).toBe('root-1')
    expect(result.message).toContain('bom_upsert_reference_source_document')
  })

  it('reindexes a reference package into knowledgebase from the admin tool', async () => {
    const knowledgebase = {
      list: jest.fn(),
      search: jest.fn(),
      deleteChunks: jest.fn(),
      writeChunk: jest.fn()
    }
    const referenceLibraryService = {
      reindexReferencePackageToKnowledgebase: jest.fn(async () => ({
        knowledgebaseId: 'kb-1',
        packageId: 'pkg-1',
        packageCode: '25C13087',
        indexedRequirementCount: 3,
        chunkCount: 3,
        createdCount: 3,
        skippedCount: 0,
        deletedChunkCount: 1,
        warnings: []
      }))
    }
    const middleware = new BomReferenceLibraryAdminMiddleware(referenceLibraryService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-1'],
        runtime: {
          capabilities: {
            get: jest.fn(() => knowledgebase)
          }
        }
      } as any)
    )
    const reindexTool = agentMiddleware.tools?.find(
      (item) => item.name === 'bom_reindex_reference_package_to_knowledgebase'
    )

    const raw = await reindexTool?.invoke({
      packageId: 'pkg-1',
      knowledgebaseId: 'kb-1'
    })
    const result = JSON.parse(String(raw))

    expect(referenceLibraryService.reindexReferencePackageToKnowledgebase).toHaveBeenCalledWith(
      expect.objectContaining({
        packageId: 'pkg-1',
        knowledgebaseId: 'kb-1'
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-1'],
        knowledgebase
      })
    )
    expect(result.chunkCount).toBe(3)
    expect(result.deletedChunkCount).toBe(1)
  })
})

describe('BomReferenceLibraryUseMiddleware', () => {
  beforeEach(() => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-1')
  })

  it('exposes use middleware metadata and tools', async () => {
    const middleware = new BomReferenceLibraryUseMiddleware({} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )

    expect(middleware.meta.name).toBe(BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_REFERENCE_LIBRARY_USE_FEATURE])
    expect(agentMiddleware.name).toBe(BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([
      'bom_search_reference_requirements',
      'bom_compare_contract_line_with_reference_package'
    ])
    expect(
      agentMiddleware.tools?.find((item) => item.name === 'bom_search_reference_requirements')?.description
    ).toContain('Do not ask users for Knowledgebase ids')
    expect(
      agentMiddleware.tools?.find((item) => item.name === 'bom_search_reference_requirements')?.description
    ).toContain('Include query whenever you need Knowledgebase fallback')
    expect(
      agentMiddleware.tools?.find((item) => item.name === 'bom_compare_contract_line_with_reference_package')
        ?.description
    ).toContain('save them later as pending requirements')
  })

  it('compares one contract product line from the use tool', async () => {
    const referenceLibraryService = {
      compareContractLineWithReferencePackage: jest.fn(async () => ({
        packageId: 'pkg-1',
        comparisonCount: 1,
        comparisons: [
          {
            requirementKey: 'bearing-brand',
            status: 'satisfied'
          }
        ]
      }))
    }
    const middleware = new BomReferenceLibraryUseMiddleware(referenceLibraryService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        xpertId: 'assistant-1',
        knowledgebaseIds: ['kb-should-not-leak']
      } as any)
    )
    const compareTool = agentMiddleware.tools?.find(
      (item) => item.name === 'bom_compare_contract_line_with_reference_package'
    )

    const raw = await compareTool?.invoke({
      packageId: 'pkg-1',
      product: {
        lineNo: 1,
        model: 'YBX4',
        technicalAttributes: [
          {
            key: 'bearingBrand',
            value: 'SKF',
            lineNo: 1
          }
        ]
      }
    })
    const result = JSON.parse(String(raw))

    expect(referenceLibraryService.compareContractLineWithReferencePackage).toHaveBeenCalledWith(
      expect.objectContaining({
        packageId: 'pkg-1',
        lineNo: 1,
        product: expect.objectContaining({
          model: 'YBX4',
          technicalAttributes: [
            expect.objectContaining({
              key: 'bearingBrand',
              value: 'SKF',
              lineNo: '1'
            })
          ]
        })
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.any(Object)
    )
    expect(result.comparisonCount).toBe(1)
  })

  it('searches reference requirements without leaking assistant knowledgebase ids into tool input', async () => {
    const referenceLibraryService = {
      searchReferenceRequirements: jest.fn(async () => ({
        requirements: [],
        knowledgebaseDocuments: [],
        warnings: [],
        total: 0
      }))
    }
    const middleware = new BomReferenceLibraryUseMiddleware(referenceLibraryService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        xpertId: 'assistant-1',
        knowledgebaseIds: ['kb-should-not-leak']
      } as any)
    )
    const searchTool = agentMiddleware.tools?.find((item) => item.name === 'bom_search_reference_requirements')

    await searchTool?.invoke({
      packageCode: '25C13087',
      query: '防爆电机 轴承'
    })

    expect(referenceLibraryService.searchReferenceRequirements).toHaveBeenCalledWith(
      expect.not.objectContaining({
        knowledgebaseIds: expect.any(Array)
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.any(Object)
    )
  })
})
