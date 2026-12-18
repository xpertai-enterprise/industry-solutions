import { Inject, Injectable } from '@nestjs/common'
import type { IIntegration } from '@xpert-ai/contracts'
import {
  INTEGRATION_PERMISSION_SERVICE_TOKEN,
  type IntegrationPermissionService,
  type PluginContext
} from '@xpert-ai/plugin-sdk'
import { DomainRuleViolation } from '../../../domain/errors'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../../tokens'

const BAIDU_OCR_PROVIDER = 'baidu-ocr'

export interface OcrIntegrationSummary {
  id: string
  name: string
  provider: typeof BAIDU_OCR_PROVIDER
}

@Injectable()
export class OcrIntegrationCatalogService {
  private permissionService?: IntegrationPermissionService

  constructor(
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT)
    private readonly pluginContext: PluginContext
  ) {}

  async listBaiduOcrConnections(): Promise<OcrIntegrationSummary[]> {
    const service = this.integrationPermissionService()
    const find = service.findAllWithInheritance?.bind(service) ?? service.findAll.bind(service)
    const result = await find<IIntegration>({
      where: { provider: BAIDU_OCR_PROVIDER },
      select: { id: true, name: true, provider: true },
      order: { name: 'ASC' }
    })
    return (result.items ?? [])
      .filter((item) => item.provider === BAIDU_OCR_PROVIDER && Boolean(item.id))
      .map((item) => ({
        id: item.id as string,
        name: item.name || item.slug || (item.id as string),
        provider: BAIDU_OCR_PROVIDER
      }))
  }

  async requireBaiduOcrConnection(integrationId?: string | null) {
    const id = integrationId?.trim()
    if (!id) {
      throw new DomainRuleViolation(
        'baidu_ocr_connection_required',
        '请选择百度 OCR 连接；如列表为空，请先由管理员在 Xpert 集成管理中配置 Baidu OCR'
      )
    }
    const connection = (await this.listBaiduOcrConnections()).find((item) => item.id === id)
    if (!connection) {
      throw new DomainRuleViolation(
        'baidu_ocr_connection_invalid',
        '所选百度 OCR 连接不存在或不属于当前组织，请刷新后重新选择'
      )
    }
    return connection
  }

  private integrationPermissionService() {
    if (!this.permissionService) {
      this.permissionService = this.pluginContext.resolve<unknown, IntegrationPermissionService>(
        INTEGRATION_PERMISSION_SERVICE_TOKEN
      )
    }
    return this.permissionService
  }
}
