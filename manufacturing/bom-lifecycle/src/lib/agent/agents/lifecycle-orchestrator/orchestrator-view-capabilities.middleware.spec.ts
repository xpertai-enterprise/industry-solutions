jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import {
  BOM_COMMERCIAL_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_FULFILLMENT_FEATURE,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
} from '../../../constants'
import { OrchestratorViewCapabilitiesMiddleware } from './orchestrator-view-capabilities.middleware'

describe('OrchestratorViewCapabilitiesMiddleware', () => {
  it('publishes business-view Features without exposing any Agent tool', () => {
    const strategy = new OrchestratorViewCapabilitiesMiddleware()
    const middleware = strategy.createMiddleware({}, {} as never)
    if (middleware instanceof Promise) throw new Error('Expected synchronous middleware construction')

    expect(strategy.meta).toMatchObject({
      name: BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
      features: [
        'bom_lifecycle.document_intake', 'bom_lifecycle.document_engineering',
        BOM_SALES_INQUIRY_FEATURE,
        BOM_REQUIREMENT_BASELINE_FEATURE,
        BOM_PBOM_CONFIGURATION_FEATURE,
        BOM_ENGINEERING_FEATURE,
        BOM_COMMERCIAL_FEATURE
      ]
    })
    expect(middleware.name).toBe(BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME)
    expect(middleware.tools).toEqual([])
    expect(strategy.meta.features).not.toContain(BOM_FULFILLMENT_FEATURE)
    expect(Object.keys(strategy.meta.featureLabels)).toEqual(strategy.meta.features)
    for (const label of Object.values(strategy.meta.featureLabels)) {
      expect(label.en_US).toBeTruthy()
      expect(label.zh_Hans).toBeTruthy()
    }
    expect(middleware.wrapModelCall).toEqual(expect.any(Function))
  })
})
