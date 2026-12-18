jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: object) => target,
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

jest.mock('@langchain/core/callbacks/dispatch', () => ({
  __esModule: true,
  dispatchCustomEvent: jest.fn(async () => undefined)
}))

import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { ChatMessageEventTypeEnum, ChatMessageStepCategory } from '@xpert-ai/contracts'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import type { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import type { BomMaterialItemService } from './bom-material-item.service'
import type { PbomUnderstandingService } from './pbom-understanding.service'
import { BomPbomLibraryMiddleware } from './bom-pbom-library.middleware'
import {
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_TOOL_NAMES
} from './constants'

const middlewareContext: IAgentMiddlewareContext = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  xpertId: 'assistant-1'
}

function materialServiceDouble(service: object): BomMaterialItemService {
  return service as BomMaterialItemService
}

function matcherServiceDouble(service: object): BomContractProductMatcherService {
  return service as BomContractProductMatcherService
}

function understandingServiceDouble(service: object): PbomUnderstandingService {
  return service as PbomUnderstandingService
}

const dispatchCustomEventMock = dispatchCustomEvent as jest.MockedFunction<typeof dispatchCustomEvent>

function importedProfileResult() {
  return {
    id: 'root-1',
    itemNumber: 'LWE_26G30029_019',
    aiProfile: { status: 'dispatched' },
    productProfile: {
      id: 'product-profile-1',
      status: 'pending',
      profileVersion: 1,
      fields: { model: 'YBX5' },
      basicAttributes: [{ key: 'model', label: '型号', value: 'YBX5' }],
      componentRows: [{ sourceItemId: 'row-1', roleKey: 'stator_assembly' }],
      componentFacts: [{ componentSystem: 'bearing', key: 'bearingBrand', value: 'SKF' }]
    }
  }
}

describe('BomPbomLibraryMiddleware', () => {
  it('pairs the Standard PBOM feature with its dedicated Agent tools', async () => {
    const middleware = new BomPbomLibraryMiddleware(materialServiceDouble({}), matcherServiceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta).toMatchObject({
      name: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
      features: [BOM_PBOM_LIBRARY_FEATURE]
    })
    expect(agentMiddleware.name).toBe(BOM_PBOM_LIBRARY_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((tool) => tool.name)).toEqual([...BOM_PBOM_LIBRARY_TOOL_NAMES])
  })

  it('binds one Standard PBOM to an exact published Super BOM version with a compact result', async () => {
    const materialItemService = {
      bindProfileUnderstandingTarget: jest.fn(async () => ({
        understanding: {
          profile: {
            id: 'product-profile-1',
            rootId: 'root-1',
            profileVersion: 2
          },
          contract: {
            target: {
              versionId: 'super-version-1',
              version: '1.2.1'
            }
          },
          validation: {
            complete: false,
            missingFeatureKeys: ['rated_voltage'],
            missingRoleKeys: ['stator_assembly']
          }
        }
      }))
    }
    const middleware = new BomPbomLibraryMiddleware(
      materialServiceDouble(materialItemService),
      matcherServiceDouble({})
    )
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tool = agentMiddleware.tools?.find(
      (item) => item.name === 'bom_bind_imported_bom_to_super_bom_version'
    )

    const raw = await tool?.invoke({
      rootId: 'root-1',
      superBomVersionId: 'super-version-1',
      allowRebind: true,
      changeSummary: '绑定已发布 Super BOM 版本'
    })
    const result = JSON.parse(String(raw))

    expect(materialItemService.bindProfileUnderstandingTarget).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' }),
      {
        rootId: 'root-1',
        superBomVersionId: 'super-version-1',
        allowRebind: true
      }
    )
    expect(result).toEqual({
      rootId: 'root-1',
      productProfileId: 'product-profile-1',
      superBomVersionId: 'super-version-1',
      mappingComplete: false,
      missingFeatureKeys: ['rated_voltage'],
      missingRoleKeys: ['stator_assembly'],
      nextAction: 'Update the profile overview, fill only evidenced missing features and roles, then finalize the profile.'
    })
    expect(result).not.toHaveProperty('contract')
  })

  beforeEach(() => {
    dispatchCustomEventMock.mockClear()
  })

  it('writes an imported Standard PBOM product profile in small sequential stages', async () => {
    const materialItemService = {
      updateImportedBomProfile: jest.fn(async () => importedProfileResult()),
      upsertImportedBomProfileField: jest.fn(async () => importedProfileResult()),
      upsertImportedBomProfileBasicAttribute: jest.fn(async () => importedProfileResult()),
      upsertImportedBomProfileComponentRow: jest.fn(async () => importedProfileResult()),
      upsertImportedBomProfileComponentFact: jest.fn(async () => importedProfileResult())
    }
    const middleware = new BomPbomLibraryMiddleware(
      materialServiceDouble(materialItemService),
      matcherServiceDouble({})
    )
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tools = new Map(agentMiddleware.tools?.map((tool) => [tool.name, tool]))
    const raw = await tools.get('bom_update_imported_bom_profile')?.invoke({
      rootId: 'root-1',
      summary: 'YBX5 隔爆电机标准 PBOM',
      confidence: 0.95,
      changeSummary: '保存 PBOM 产品画像概要'
    })
    await tools.get('bom_upsert_imported_bom_profile_field')?.invoke({
      rootId: 'root-1',
      field: 'model',
      value: 'YBX5',
      changeSummary: '写入电机型号'
    })
    await tools.get('bom_upsert_imported_bom_profile_basic_attribute')?.invoke({
      rootId: 'root-1',
      attribute: { key: 'model_series', label: '电机系列', value: 'YBX5', evidenceText: 'YBX5-315M-8' },
      changeSummary: '写入电机系列属性'
    })
    await tools.get('bom_upsert_imported_bom_profile_component_row')?.invoke({
      rootId: 'root-1',
      row: { sourceItemId: 'row-1', roleKey: 'stator_assembly', roleCardinality: 'single' },
      changeSummary: '映射定子装配角色'
    })
    await tools.get('bom_upsert_imported_bom_profile_component_fact')?.invoke({
      rootId: 'root-1',
      fact: { sourceItemId: 'row-2', componentSystem: 'bearing', key: 'bearingBrand', value: 'SKF' },
      changeSummary: '写入轴承品牌事实'
    })
    await tools.get('bom_finalize_imported_bom_profile')?.invoke({
      rootId: 'root-1',
      confidence: 0.95,
      changeSummary: '完成 PBOM 产品画像'
    })
    const result = JSON.parse(String(raw))

    expect(materialItemService.updateImportedBomProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        rootId: 'root-1',
        productProfile: expect.objectContaining({ summary: 'YBX5 隔爆电机标准 PBOM' }),
        writeMode: 'merge',
        finalize: false
      })
    )
    expect(materialItemService.upsertImportedBomProfileField).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1' }),
      expect.objectContaining({ rootId: 'root-1', field: 'model', value: 'YBX5' })
    )
    expect(materialItemService.upsertImportedBomProfileBasicAttribute).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ attribute: expect.objectContaining({ key: 'model_series' }) })
    )
    expect(materialItemService.upsertImportedBomProfileComponentRow).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ row: expect.objectContaining({ roleKey: 'stator_assembly' }) })
    )
    expect(materialItemService.upsertImportedBomProfileComponentFact).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ fact: expect.objectContaining({ key: 'bearingBrand' }) })
    )
    expect(materialItemService.updateImportedBomProfile).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({ rootId: 'root-1', writeMode: 'merge', finalize: true })
    )
    expect(result).toEqual(
      expect.objectContaining({
        rootId: 'root-1',
        productProfileId: 'product-profile-1',
        basicAttributeCount: 1,
        componentRowCount: 1,
        componentFactCount: 1
      })
    )
  })

  it('requires changeSummary on every Standard PBOM tool input', async () => {
    const middleware = new BomPbomLibraryMiddleware(
      materialServiceDouble({ updateImportedBomProfile: jest.fn() }),
      matcherServiceDouble({})
    )
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    for (const tool of agentMiddleware.tools ?? []) {
      await expect(tool.invoke({})).rejects.toThrow()
    }
  })

  it('normalizes writes against the bound dynamic contract and blocks incomplete finalization', async () => {
    const materialItemService = {
      upsertImportedBomProfileBasicAttribute: jest.fn(async () => importedProfileResult()),
      upsertImportedBomProfileComponentRow: jest.fn(async () => importedProfileResult()),
      updateImportedBomProfile: jest.fn(async () => importedProfileResult())
    }
    const understandingService = {
      normalizeAttributeForBoundContract: jest.fn(async (_scope, _rootId, attribute) => ({
        ...attribute,
        key: 'dynamic_feature',
        normalizedValue: 'NORMALIZED'
      })),
      normalizeRoleForBoundContract: jest.fn(async (_scope, _rootId, row) => ({
        ...row,
        roleKey: 'dynamic_role',
        roleCardinality: 'single'
      })),
      validateAndPersist: jest.fn(async (_scope, _rootId, requireComplete) => {
        if (requireComplete) throw new Error('missing roles: another_dynamic_role')
        return { complete: false }
      })
    }
    const middleware = new BomPbomLibraryMiddleware(
      materialServiceDouble(materialItemService),
      matcherServiceDouble({}),
      understandingServiceDouble(understandingService)
    )
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tools = new Map(agentMiddleware.tools?.map((tool) => [tool.name, tool]))

    await tools.get('bom_upsert_imported_bom_profile_basic_attribute')?.invoke({
      rootId: 'root-1',
      attribute: { key: 'DYNAMIC_FEATURE', value: 'raw', source: 'root_name', status: 'confirmed' },
      changeSummary: '写入动态特征'
    })
    await tools.get('bom_upsert_imported_bom_profile_component_row')?.invoke({
      rootId: 'root-1',
      row: { sourceItemId: 'row-1', roleKey: 'DYNAMIC_ROLE', roleCardinality: 'repeatable' },
      changeSummary: '写入动态角色'
    })

    await expect(tools.get('bom_finalize_imported_bom_profile')?.invoke({
      rootId: 'root-1',
      changeSummary: '完成动态映射'
    })).rejects.toThrow('missing roles: another_dynamic_role')
    expect(materialItemService.upsertImportedBomProfileBasicAttribute).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        attribute: expect.objectContaining({
          key: 'dynamic_feature',
          normalizedValue: 'NORMALIZED',
          source: 'agent',
          status: 'pending'
        })
      })
    )
    expect(understandingService.normalizeAttributeForBoundContract).toHaveBeenCalledWith(
      expect.any(Object),
      'root-1',
      expect.objectContaining({ source: 'agent', status: 'pending' })
    )
    expect(materialItemService.upsertImportedBomProfileComponentRow).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ row: expect.objectContaining({ roleKey: 'dynamic_role', roleCardinality: 'single' }) })
    )
    expect(understandingService.validateAndPersist).toHaveBeenLastCalledWith(
      expect.any(Object),
      'root-1',
      true
    )
    expect(materialItemService.updateImportedBomProfile).not.toHaveBeenCalled()
  })

  it('publishes the exact changeSummary as running and success tool steps', async () => {
    const middleware = new BomPbomLibraryMiddleware(materialServiceDouble({}), matcherServiceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const handler = jest.fn(async () => 'ok')
    const request = {
      toolCall: {
        id: 'call-1',
        name: 'bom_upsert_imported_bom_profile_basic_attribute',
        args: {
          rootId: 'root-1',
          attribute: { key: 'rated_voltage', value: '660', evidenceText: '660V' },
          changeSummary: '写入额定电压属性'
        }
      }
    }

    const result = await agentMiddleware.wrapToolCall?.(request as never, handler as never)

    expect(result).toBe('ok')
    expect(dispatchCustomEventMock).toHaveBeenCalledTimes(2)
    expect(dispatchCustomEventMock).toHaveBeenNthCalledWith(
      1,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({
        category: 'Tool',
        type: ChatMessageStepCategory.Program,
        tool: 'bom_upsert_imported_bom_profile_basic_attribute',
        title: '写入额定电压属性',
        message: '写入额定电压属性',
        status: 'running',
        input: {
          rootId: 'root-1',
          attributeKey: 'rated_voltage',
          changeSummary: '写入额定电压属性'
        }
      })
    )
    expect(dispatchCustomEventMock).toHaveBeenNthCalledWith(
      2,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({ status: 'success', title: '写入额定电压属性' })
    )
  })

  it('publishes a failed tool step and rethrows business errors', async () => {
    const middleware = new BomPbomLibraryMiddleware(materialServiceDouble({}), matcherServiceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const handler = jest.fn(async () => {
      throw new Error('write failed')
    })
    const request = {
      toolCall: {
        id: 'call-2',
        name: 'bom_finalize_imported_bom_profile',
        args: { rootId: 'root-1', changeSummary: '完成 PBOM 产品画像' }
      }
    }

    await expect(agentMiddleware.wrapToolCall?.(request as never, handler as never)).rejects.toThrow('write failed')
    expect(dispatchCustomEventMock).toHaveBeenLastCalledWith(
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({ status: 'fail', error: 'write failed', title: '完成 PBOM 产品画像' })
    )
  })

  it('indexes Standard PBOM roots into the selected knowledgebase', async () => {
    const knowledgebase = {
      list: jest.fn(),
      search: jest.fn(),
      deleteChunks: jest.fn(),
      writeChunk: jest.fn()
    }
    const matcherService = {
      indexImportedBomsToKnowledgebase: jest.fn(async () => ({
        knowledgebaseId: 'kb-1',
        indexedRootCount: 2,
        chunkCount: 2,
        createdCount: 2,
        skippedCount: 0,
        warnings: []
      }))
    }
    const context = {
      ...middlewareContext,
      agentKey: 'agent-main',
      knowledgebaseIds: ['kb-1'],
      runtime: {
        capabilities: {
          get: jest.fn(() => knowledgebase)
        }
      }
    } as IAgentMiddlewareContext
    const middleware = new BomPbomLibraryMiddleware(
      materialServiceDouble({}),
      matcherServiceDouble(matcherService)
    )
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, context))
    const indexTool = agentMiddleware.tools?.find((tool) => tool.name === 'bom_index_imported_boms_to_knowledgebase')

    const raw = await indexTool?.invoke({
      knowledgebaseId: 'kb-1',
      limit: 2,
      chunkMode: 'root',
      changeSummary: '索引标准 PBOM 到报价知识库'
    })
    const result = JSON.parse(String(raw))

    expect(matcherService.indexImportedBomsToKnowledgebase).toHaveBeenCalledWith(
      expect.objectContaining({ knowledgebaseId: 'kb-1', limit: 2, chunkMode: 'root' }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-1'],
        knowledgebase: expect.objectContaining({
          search: expect.any(Function),
          deleteChunks: expect.any(Function),
          writeChunk: expect.any(Function)
        })
      })
    )
    expect(result).toEqual(expect.objectContaining({ knowledgebaseId: 'kb-1', chunkCount: 2 }))
  })
})
