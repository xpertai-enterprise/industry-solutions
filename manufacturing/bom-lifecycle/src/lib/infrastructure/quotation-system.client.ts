import { Inject, Injectable, Optional } from '@nestjs/common'
import { IPluginConfigResolver, PLUGIN_CONFIG_RESOLVER_TOKEN, RequestContext } from '@xpert-ai/plugin-sdk'
import { resolveBomLifecycleConfig, type BomLifecyclePluginConfig } from '../bom-lifecycle.config'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import type { PricingPort } from '../domain/ports'
import type { JsonObject, LifecycleScope } from '../domain/types'

/**
 * Anti-corruption adapter for the future enterprise quotation system.
 * Without an endpoint it deliberately returns a placeholder result and never
 * creates a fake external quotation id.
 */
@Injectable()
export class QuotationSystemClient implements PricingPort {
  constructor(
    @Optional() @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  configuration(scope: LifecycleScope) {
    const apiBaseUrl = this.config(scope).quotationSystemApiBaseUrl
    return { configured: Boolean(apiBaseUrl), mode: apiBaseUrl ? 'external' as const : 'placeholder' as const, system: 'enterprise-quotation-system', ...(apiBaseUrl ? { apiBaseUrl } : {}) }
  }

  async requestPrices(input: JsonObject, scope: LifecycleScope) {
    return this.post('/price-requests', input, scope, 'externalRequestId')
  }

  async submitQuotation(input: JsonObject, scope: LifecycleScope) {
    return this.post('/quotations', input, scope, 'externalQuotationId')
  }

  async testConnection(scope: LifecycleScope) {
    const configuration = this.configuration(scope)
    if (!configuration.configured) return { configured: false, status: 'placeholder', system: configuration.system, message: '报价系统尚未配置；适配器占位已就绪' }
    await this.fetch('/health', { method: 'GET' }, scope)
    return { configured: true, status: 'available', system: configuration.system, message: '报价系统连接可用' }
  }

  private async post(path: string, input: JsonObject, scope: LifecycleScope, idKey: 'externalRequestId' | 'externalQuotationId') {
    const configuration = this.configuration(scope)
    if (!configuration.configured) return { configured: false, status: 'placeholder', system: configuration.system, message: '报价系统尚未配置，未发送任何外部请求' }
    const response = await this.fetch(path, { method: 'POST', body: JSON.stringify(input) }, scope)
    const payload = await response.json() as Record<string, unknown>
    const id = typeof payload[idKey] === 'string' ? payload[idKey].trim() : ''
    if (!id) throw new Error(`报价系统响应缺少 ${idKey}`)
    return { configured: true, status: typeof payload['status'] === 'string' ? payload['status'] : 'submitted', system: configuration.system, [idKey]: id }
  }

  private async fetch(path: string, init: RequestInit, scope: LifecycleScope) {
    const config = this.config(scope)
    const base = config.quotationSystemApiBaseUrl?.trim().replace(/\/+$/, '')
    if (!base) throw new Error('quotation_system_not_configured')
    const token = normalizeToken(RequestContext.currentToken()) || normalizeToken(process.env['QUOTATION_SYSTEM_SERVICE_TOKEN'])
    if (!token) throw new Error('quotation_system_access_token_unavailable')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.quotationSystemTimeoutMs)
    try {
      const response = await fetch(`${base}${path}`, {
        ...init, signal: controller.signal,
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json', ...(scope.organizationId ? { 'organization-id': scope.organizationId } : {}), ...(scope.tenantId ? { 'tenant-id': scope.tenantId } : {}) }
      })
      if (!response.ok) throw new Error(`报价系统接口 HTTP ${response.status}：${(await response.text().catch(() => '')).slice(0, 500)}`)
      return response
    } catch (error) {
      if (controller.signal.aborted) throw new Error(`报价系统请求在 ${config.quotationSystemTimeoutMs}ms 后超时`)
      throw error
    } finally { clearTimeout(timeout) }
  }

  private config(scope: LifecycleScope) {
    const value = this.configResolver?.resolve<BomLifecyclePluginConfig>(BOM_LIFECYCLE_PLUGIN_NAME, { organizationId: scope.organizationId, defaults: {} })
    return resolveBomLifecycleConfig(value)
  }
}

function normalizeToken(value: unknown) { return typeof value === 'string' ? value.trim().replace(/^Bearer\s+/i, '').trim() || undefined : undefined }
