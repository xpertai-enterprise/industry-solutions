jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: object) => target,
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
import {
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_TOOL_NAMES
} from '../constants'
import { BomSuperBomLibraryMiddleware } from './super-bom-library.middleware'
import type { QuickQuotationScope } from './quick-quotation.types'
import type {
  SuperBomService,
  SuperBomVersionModelDto,
  SuperBomVersionModelInput
} from './super-bom.service'

const middlewareContext: IAgentMiddlewareContext = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  xpertId: 'assistant-1'
}

const dispatchCustomEventMock = dispatchCustomEvent as jest.MockedFunction<typeof dispatchCustomEvent>

function serviceDouble(service: object): SuperBomService {
  return service as SuperBomService
}

function model(overrides: Partial<SuperBomVersionModelDto> = {}): SuperBomVersionModelDto {
  return {
    family: {
      id: 'family-1',
      code: 'motor',
      name: 'Motor',
      status: 'active'
    },
    version: {
      id: 'version-1',
      familyId: 'family-1',
      version: '1.1.0',
      status: 'draft',
      revision: 3
    },
    features: [
      {
        id: 'feature-1',
        versionId: 'version-1',
        key: 'platform',
        name: 'Platform',
        valueType: 'enum',
        required: true,
        matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' },
        position: 0,
        options: [
          {
            id: 'option-1',
            featureId: 'feature-1',
            code: 's51',
            label: 'S51',
            value: 'S51',
            position: 0,
            active: true
          }
        ]
      }
    ],
    featureBindings: [],
    nodes: [
      {
        id: 'node-1',
        versionId: 'version-1',
        nodeKey: 'motor_root',
        nodeType: 'assembly',
        description: 'Motor structure',
        quantity: 1,
        unit: 'PC',
        baseIncluded: true,
        position: 0
      }
    ],
    rules: [],
    ...overrides
  }
}

describe('BomSuperBomLibraryMiddleware', () => {
  beforeEach(() => {
    dispatchCustomEventMock.mockClear()
  })

  it('pairs the Super BOM Library feature with its dedicated staged Agent tools', async () => {
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta).toMatchObject({
      name: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
      features: [BOM_SUPER_BOM_LIBRARY_FEATURE]
    })
    expect(agentMiddleware.name).toBe(BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((tool) => tool.name)).toEqual([...BOM_SUPER_BOM_LIBRARY_TOOL_NAMES])
    expect(agentMiddleware.tools?.every((tool) => tool.verboseParsingErrors)).toBe(true)
  })

  it('upserts one Feature while preserving its separately managed options', async () => {
    const current = model()
    const saved = model({ version: { ...current.version, revision: 4 } })
    const service = {
      getVersionModel: jest.fn(async () => current),
      replaceVersionModel: jest.fn(async () => saved)
    }
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble(service))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_super_bom_feature')

    const raw = await tool?.invoke({
      versionId: 'version-1',
      expectedRevision: 3,
      feature: {
        key: 'platform',
        name: 'Product platform',
        valueType: 'enum',
        required: true,
        matchPolicy: { mode: 'exact', requiredForMatch: true, missingPolicy: 'block', weight: 2 },
        position: 1
      },
      changeSummary: '更新产品平台特征'
    })
    const result = JSON.parse(String(raw))

    expect(service.replaceVersionModel).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }),
      'version-1',
      expect.objectContaining({
        expectedRevision: 3,
        features: [expect.objectContaining({
          key: 'platform',
          name: 'Product platform',
          options: [expect.objectContaining({ code: 's51', value: 'S51' })]
        })]
      })
    )
    expect(result).toEqual(expect.objectContaining({ versionId: 'version-1', revision: 4, featureKey: 'platform' }))
  })

  it('uses source bindings as data and does not add product-specific middleware branches', async () => {
    const current = model()
    const service = {
      getVersionModel: jest.fn(async () => current),
      replaceVersionModel: jest.fn(async (
        _scope: QuickQuotationScope,
        _versionId: string,
        input: SuperBomVersionModelInput
      ) => model({
        version: { ...current.version, revision: 4 },
        featureBindings: [{
          id: 'binding-1',
          versionId: 'version-1',
          ...input.featureBindings[0]
        }]
      }))
    }
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble(service))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_super_bom_feature_binding')

    await tool?.invoke({
      versionId: 'version-1',
      expectedRevision: 3,
      binding: {
        featureKey: 'platform',
        sourceKind: 'drawing_characteristic',
        sourceCategoryCode: 'motor_assembly',
        sourceAttributeCode: 'customer_feature_code',
        confirmationPolicy: 'manual'
      },
      changeSummary: '配置图纸特征来源绑定'
    })

    expect(service.replaceVersionModel).toHaveBeenCalledWith(
      expect.any(Object),
      'version-1',
      expect.objectContaining({
        featureBindings: [expect.objectContaining({
          featureKey: 'platform',
          sourceCategoryCode: 'motor_assembly',
          sourceAttributeCode: 'customer_feature_code'
        })]
      })
    )
  })

  it('blocks a stale staged write before replacing the draft model', async () => {
    const service = {
      getVersionModel: jest.fn(async () => model()),
      replaceVersionModel: jest.fn()
    }
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble(service))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_super_bom_node')

    await expect(tool?.invoke({
      versionId: 'version-1',
      expectedRevision: 2,
      node: { nodeKey: 'stator_assembly', nodeType: 'assembly', description: 'Stator assembly' },
      changeSummary: '新增定子结构角色'
    })).rejects.toThrow('revision conflict')
    expect(service.replaceVersionModel).not.toHaveBeenCalled()
  })

  it('validates and publishes with the observed revision', async () => {
    const current = model()
    const published = model({ version: { ...current.version, status: 'published', revision: 3 } })
    const service = {
      getVersionModel: jest.fn(async () => current),
      validateVersion: jest.fn(async () => current),
      publishVersion: jest.fn(async () => published)
    }
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble(service))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const tool = agentMiddleware.tools?.find((item) => item.name === 'bom_publish_super_bom_version')

    const raw = await tool?.invoke({
      versionId: 'version-1',
      expectedRevision: 3,
      changeSummary: '发布电机超级 BOM 1.1.0'
    })
    const result = JSON.parse(String(raw))

    expect(service.validateVersion).toHaveBeenCalledWith(expect.any(Object), 'version-1')
    expect(service.publishVersion).toHaveBeenCalledWith(expect.any(Object), 'version-1', 3)
    expect(result).toEqual(expect.objectContaining({ versionId: 'version-1', status: 'published' }))
  })

  it('publishes exact change summaries as running and completed tool events', async () => {
    const middleware = new BomSuperBomLibraryMiddleware(serviceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const request = {
      toolCall: {
        id: 'call-1',
        name: 'bom_upsert_super_bom_node',
        args: {
          versionId: 'version-1',
          node: { nodeKey: 'stator_assembly' },
          changeSummary: '新增定子结构角色'
        }
      }
    }

    const result = await agentMiddleware.wrapToolCall?.(request as never, jest.fn(async () => 'ok') as never)

    expect(result).toBe('ok')
    expect(dispatchCustomEventMock).toHaveBeenCalledTimes(2)
    expect(dispatchCustomEventMock).toHaveBeenNthCalledWith(
      1,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({
        category: 'Tool',
        type: ChatMessageStepCategory.Program,
        toolset: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
        tool: 'bom_upsert_super_bom_node',
        title: '新增定子结构角色',
        message: '新增定子结构角色',
        status: 'running',
        input: {
          versionId: 'version-1',
          nodeKey: 'stator_assembly',
          changeSummary: '新增定子结构角色'
        }
      })
    )
    expect(dispatchCustomEventMock).toHaveBeenNthCalledWith(
      2,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({ status: 'success', title: '新增定子结构角色' })
    )
  })
})
