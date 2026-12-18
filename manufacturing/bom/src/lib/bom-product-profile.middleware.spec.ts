jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import type { BomMaterialItemService } from './bom-material-item.service'
import { BomProductProfileAdminMiddleware, BomProductProfileUseMiddleware } from './bom-product-profile.middleware'
import { BOM_PRODUCT_PROFILE_ADMIN_FEATURE, BOM_PRODUCT_PROFILE_USE_FEATURE } from './constants'

const middlewareContext: IAgentMiddlewareContext = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  xpertId: 'assistant-1'
}

function materialServiceDouble(service: unknown): BomMaterialItemService {
  return service as BomMaterialItemService
}

describe('BomProductProfileMiddleware', () => {
  beforeEach(() => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-1')
  })

  it('exposes product profile admin tools and feature', async () => {
    const middleware = new BomProductProfileAdminMiddleware(materialServiceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta.features).toContain(BOM_PRODUCT_PROFILE_ADMIN_FEATURE)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([
      'bom_upsert_manual_product_profile',
      'bom_update_product_profile_text_field'
    ])
  })

  it('exposes product profile use tools and feature', async () => {
    const middleware = new BomProductProfileUseMiddleware(materialServiceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta.features).toContain(BOM_PRODUCT_PROFILE_USE_FEATURE)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual(['bom_get_product_profile_context'])
  })

  it('upserts a manual BOM product profile from the admin Agent tool', async () => {
    const materialItemService = {
      upsertManualProductProfile: jest.fn(async () => ({
        id: 'profile-1',
        profileKey: 'manual:YBX4-355M2-10:132kW',
        title: 'YBX4-355M2-10WTHF2 132kW',
        profileSource: 'manual',
        status: 'active',
        productCode: 'YBX4',
        itemNumber: 'NJXX26-018',
        version: 'v1',
        profileVersion: 1,
        basicProfileText: '型号 YBX4，机座 355M2，10极，132kW，WF2。'
      }))
    }
    const middleware = new BomProductProfileAdminMiddleware(materialServiceDouble(materialItemService))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const profileTool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_manual_product_profile')

    const raw = await profileTool?.invoke({
      profileKey: 'manual:YBX4-355M2-10:132kW',
      title: 'YBX4-355M2-10WTHF2 132kW',
      productCode: 'YBX4',
      itemNumber: 'NJXX26-018',
      version: 'v1',
      basicProfileText: '型号 YBX4，机座 355M2，10极，132kW，WF2。',
      relationProfileText: '根节点包含轴承和接线盒。',
      sourceNote: '人工维护'
    })
    const result = JSON.parse(String(raw))

    expect(materialItemService.upsertManualProductProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        profileKey: 'manual:YBX4-355M2-10:132kW',
        basicProfileText: '型号 YBX4，机座 355M2，10极，132kW，WF2。',
        relationProfileText: '根节点包含轴承和接线盒。',
        sourceNote: '人工维护'
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        productProfileId: 'profile-1',
        profileSource: 'manual',
        status: 'active',
        basicProfileTextLength: expect.any(Number),
        relationProfileTextLength: expect.any(Number)
      })
    )
  })

  it('updates one product profile text field from the admin Agent tool', async () => {
    const materialItemService = {
      updateProductProfileTextField: jest.fn(async () => ({
        id: 'profile-1',
        profileKey: 'manual:YBX4',
        title: 'YBX4 画像',
        profileSource: 'manual',
        status: 'active',
        profileVersion: 3,
        tableProfileText: '层级 | 组件 | 特征',
        summary: 'YBX4 画像'
      }))
    }
    const middleware = new BomProductProfileAdminMiddleware(materialServiceDouble(materialItemService))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const profileTool = agentMiddleware.tools?.find((item) => item.name === 'bom_update_product_profile_text_field')

    const raw = await profileTool?.invoke({
      profileId: 'profile-1',
      field: 'tableProfileText',
      value: '层级 | 组件 | 特征',
      sourceNote: '分段维护'
    })
    const result = JSON.parse(String(raw))

    expect(materialItemService.updateProductProfileTextField).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        profileId: 'profile-1',
        field: 'tableProfileText',
        value: '层级 | 组件 | 特征',
        sourceNote: '分段维护'
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        productProfileId: 'profile-1',
        field: 'tableProfileText',
        fieldTextLength: expect.any(Number)
      })
    )
  })

  it('reads manual BOM product profile context from the use Agent tool', async () => {
    const materialItemService = {
      getProductProfileContext: jest.fn(async () => ({
        profiles: [
          {
            profileId: 'profile-1',
            profileKey: 'manual:YBX4-355M2-10:132kW',
            profileSource: 'manual',
            status: 'active',
            contextText: '# BomProductProfile 1\n型号 YBX4，机座 355M2，10极，132kW，WF2。'
          }
        ],
        contextText: '# BomProductProfile 1\n型号 YBX4，机座 355M2，10极，132kW，WF2。'
      }))
    }
    const middleware = new BomProductProfileUseMiddleware(materialServiceDouble(materialItemService))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const contextTool = agentMiddleware.tools?.find((item) => item.name === 'bom_get_product_profile_context')

    const raw = await contextTool?.invoke({
      profileKey: 'manual:YBX4-355M2-10:132kW',
      query: 'YBX4 132kW'
    })
    const result = JSON.parse(String(raw))

    expect(materialItemService.getProductProfileContext).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        profileKey: 'manual:YBX4-355M2-10:132kW',
        query: 'YBX4 132kW'
      })
    )
    expect(result.profileCount).toBe(1)
    expect(result.contextText).toContain('BomProductProfile')
  })

})
