import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME
} from './constants'
import { BomReviewWorkbenchMiddleware } from './bom-review-workbench.middleware'

describe('BomReviewWorkbenchMiddleware', () => {
  it('activates only the review workbench and contributes no quotation tools', async () => {
    const middleware = new BomReviewWorkbenchMiddleware()

    expect(middleware.meta.name).toBe(BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_REVIEW_WORKBENCH_CAPABILITY])

    await expect(
      Promise.resolve(middleware.createMiddleware({}, {} as IAgentMiddlewareContext))
    ).resolves.toEqual({
      name: BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
      tools: []
    })
  })
})
