jest.mock('@xpert-ai/plugin-sdk', () => ({
  INTEGRATION_PERMISSION_SERVICE_TOKEN: 'XPERT_PLUGIN_INTEGRATION_PERMISSION_SERVICE'
}))

import { INTEGRATION_PERMISSION_SERVICE_TOKEN } from '@xpert-ai/plugin-sdk'
import { OcrIntegrationCatalogService } from './ocr-integration-catalog.service'

describe('OcrIntegrationCatalogService', () => {
  const findAllWithInheritance = jest.fn(async () => ({
    items: [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Baidu OCR Production', slug: 'baidu-prod', provider: 'baidu-ocr', options: { apiKey: 'must-not-leak' } },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Other', slug: 'other', provider: 'other', options: { secret: 'must-not-leak' } }
    ],
    total: 2
  }))
  const pluginContext = {
    resolve: jest.fn((token) => {
      if (token !== INTEGRATION_PERMISSION_SERVICE_TOKEN) throw new Error('unexpected token')
      return { findAll: findAllWithInheritance, findAllWithInheritance }
    })
  }

  beforeEach(() => jest.clearAllMocks())

  it('lists only safe metadata for Baidu OCR connections', async () => {
    const service = new OcrIntegrationCatalogService(pluginContext as never)
    await expect(service.listBaiduOcrConnections()).resolves.toEqual([
      { id: '11111111-1111-4111-8111-111111111111', name: 'Baidu OCR Production', provider: 'baidu-ocr' }
    ])
    expect(pluginContext.resolve).toHaveBeenCalledWith(INTEGRATION_PERMISSION_SERVICE_TOKEN)
    expect(findAllWithInheritance).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: 'baidu-ocr' },
      select: { id: true, name: true, provider: true }
    }))
  })

  it('fails before document creation when a selected connection is unavailable', async () => {
    const service = new OcrIntegrationCatalogService(pluginContext as never)
    await expect(service.requireBaiduOcrConnection()).rejects.toMatchObject({ code: 'baidu_ocr_connection_required' })
    await expect(service.requireBaiduOcrConnection('33333333-3333-4333-8333-333333333333'))
      .rejects.toMatchObject({ code: 'baidu_ocr_connection_invalid' })
  })
})
