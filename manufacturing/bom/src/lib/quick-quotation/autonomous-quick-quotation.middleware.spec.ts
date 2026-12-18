jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' },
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
import { ChatMessageEventTypeEnum } from '@xpert-ai/contracts'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES,
  BOM_QUICK_QUOTATION_FEATURE
} from '../constants'
import type { QuickQuotationCostingService } from './quick-quotation-costing.service'
import type { QuickQuotationExcelService } from './quick-quotation-excel.service'
import type { QuickQuotationProjectService } from './quick-quotation-project.service'
import type { QuickQuotationSourceUploadService } from './quick-quotation-source-upload.service'
import { BomAutonomousQuickQuotationMiddleware } from './autonomous-quick-quotation.middleware'
import type { SuperBomService } from './super-bom.service'

const context = {
  tenantId: 'tenant-1',
  organizationId: 'org-1',
  userId: 'user-1',
  xpertId: 'xpert-1',
  conversationId: 'conversation-1',
  runtime: {
    capabilities: {
      get: jest.fn(),
      require: jest.fn()
    }
  }
} as unknown as IAgentMiddlewareContext

function createMiddleware() {
  return new BomAutonomousQuickQuotationMiddleware(
    {} as SuperBomService,
    {} as QuickQuotationProjectService,
    {} as QuickQuotationCostingService,
    {} as QuickQuotationExcelService,
    {} as QuickQuotationSourceUploadService
  )
}

describe('BomAutonomousQuickQuotationMiddleware', () => {
  beforeEach(() => {
    jest.mocked(dispatchCustomEvent).mockClear()
  })

  it('pairs the autonomous tools with the Quick Quotation Workbench view feature', async () => {
    const middleware = createMiddleware()
    const result = await Promise.resolve(middleware.createMiddleware({}, context))

    expect(middleware.meta).toMatchObject({
      name: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
      features: [
        BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
        BOM_QUICK_QUOTATION_FEATURE
      ]
    })
    expect(result.name).toBe(BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME)
    expect(result.tools?.map((tool) => tool.name)).toEqual([...BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES])
  })

  it('reports audited mutations as running and successful Agent steps', async () => {
    const result = await Promise.resolve(createMiddleware().createMiddleware({}, context))
    const request = {
      toolCall: {
        id: 'call-1',
        name: 'bom_auto_quick_quotation_create_project',
        args: { familyId: 'family-1' }
      }
    }

    await result.wrapToolCall?.(request as never, jest.fn(async () => 'ok') as never)

    expect(dispatchCustomEvent).toHaveBeenCalledTimes(2)
    expect(dispatchCustomEvent).toHaveBeenNthCalledWith(
      1,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({
        toolset: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
        tool: 'bom_auto_quick_quotation_create_project',
        title: 'Quick Quotation: create project',
        status: 'running',
        input: {}
      })
    )
    expect(dispatchCustomEvent).toHaveBeenNthCalledWith(
      2,
      ChatMessageEventTypeEnum.ON_TOOL_MESSAGE,
      expect.objectContaining({ status: 'success' })
    )
  })
})
