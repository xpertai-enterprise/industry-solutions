jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_ONTOLOGY_TOOL_NAMES
} from '../constants'
import { BomQuickQuotationMiddleware } from './quick-quotation.middleware'

describe('BomQuickQuotationMiddleware', () => {
  it('activates the Workbench and exposes ontology tools to its current assistant', () => {
    const middleware = new BomQuickQuotationMiddleware(
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    const context = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1'
    } as unknown as IAgentMiddlewareContext

    expect(middleware.meta.name).toBe(BOM_QUICK_QUOTATION_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_QUICK_QUOTATION_FEATURE])
    expect(middleware.createMiddleware({}, context)).toEqual({
      name: BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
      tools: expect.arrayContaining(
        BOM_QUICK_QUOTATION_ONTOLOGY_TOOL_NAMES.map((name) =>
          expect.objectContaining({ name })
        )
      )
    })
  })
})
