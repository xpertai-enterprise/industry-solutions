jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import type { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import type { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { BOM_QUICK_QUOTATION_SOURCE_FEATURE } from '../constants'
import {
  BomQuickQuotationSourceMiddleware,
  createQuickQuotationSourceExtractionTools
} from './quick-quotation-source.middleware'

describe('quick quotation source extraction middleware', () => {
  const sourceId = '4bc05b94-fc67-487c-bac8-e169892198fe'
  const executionId = '26b244fc-9b02-49eb-a4c7-7c98ce9c595e'
  const observation = {
    rawAttributeName: 'Effective lead wire count',
    attributeCode: 'external.attribute',
    rawValue: '3',
    evidenceText: 'Terminals 1, 3 and 5 contain visible lead wires.',
    confidence: 0.95,
    page: 1,
    box: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
    region: 'terminal table',
    method: 'vlm_semantic' as const,
    occurrenceIndex: 1,
    polarity: 'positive' as const
  }

  function createTool() {
    const intakeService = {} as unknown as QuickQuotationSourceIntakeService
    const materialBridge = {
      upsertObservations: jest.fn(async () => ({
        observationCount: 1,
        unknownAttributeCodes: []
      }))
    } as unknown as QuickQuotationSourceMaterialBridgeService
    const tools = createQuickQuotationSourceExtractionTools(materialBridge, intakeService, {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1'
    })
    const upsertTool = tools.find((tool) => tool.name === 'bom_upsert_quick_quotation_source_observations')
    if (!upsertTool) throw new Error('Quick quotation observation tool was not registered')
    return { materialBridge, upsertTool }
  }

  it('uses the source-extraction feature without activating the Quick Quotation Workbench', () => {
    const middleware = new BomQuickQuotationSourceMiddleware(
      {} as QuickQuotationSourceMaterialBridgeService,
      {} as QuickQuotationSourceIntakeService
    )

    expect(middleware.meta.features).toEqual([BOM_QUICK_QUOTATION_SOURCE_FEATURE])
  })

  it('describes observations as a native JSON array and rejects JSON-encoded strings', async () => {
    const { materialBridge, upsertTool } = createTool()

    expect(upsertTool.description).toContain('native JSON array')
    await expect(upsertTool.invoke({
      sourceId,
      executionId,
      observations: JSON.stringify([observation])
    })).rejects.toThrow(/Expected array|received string|native.*array/i)
    expect(materialBridge.upsertObservations).not.toHaveBeenCalled()
  })

  it('accepts native observation arrays and forwards them without serialization', async () => {
    const { materialBridge, upsertTool } = createTool()

    const response = await upsertTool.invoke({ sourceId, executionId, observations: [observation] })

    expect(materialBridge.upsertObservations).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      sourceId,
      executionId,
      [observation]
    )
    expect(JSON.parse(String(response))).toEqual(expect.objectContaining({
      observationCount: 1,
      unknownAttributeCodes: []
    }))
  })
})
