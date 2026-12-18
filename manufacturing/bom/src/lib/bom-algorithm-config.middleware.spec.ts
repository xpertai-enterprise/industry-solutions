jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target
}))

import { BomAlgorithmConfigAdminMiddleware } from './bom-algorithm-config.middleware'
import {
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME
} from './constants'

describe('BomAlgorithmConfigAdminMiddleware', () => {
  it('exposes the algorithm config admin feature without adding tools', () => {
    const middleware = new BomAlgorithmConfigAdminMiddleware()

    expect(middleware.meta).toMatchObject({
      name: BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
      features: [BOM_ALGORITHM_CONFIG_ADMIN_FEATURE]
    })
    expect(middleware.createMiddleware({}, {} as any)).toEqual({
      name: BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
      tools: []
    })
  })
})
