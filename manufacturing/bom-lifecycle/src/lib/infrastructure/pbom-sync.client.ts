import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  IPluginConfigResolver,
  PLUGIN_CONFIG_RESOLVER_TOKEN,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { resolveBomLifecycleConfig, type BomLifecyclePluginConfig } from '../bom-lifecycle.config'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import type { LifecycleScope } from '../domain/types'

const scalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
const jsonSchema: z.ZodType<unknown> = z.lazy(() => z.union([scalarSchema, z.array(jsonSchema), z.record(jsonSchema)]))
const snapshotSchema = z.object({
  rootExternalKey: z.string().trim().min(1).max(180),
  itemNumber: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(300),
  description: z.string().max(10000).optional(),
  version: z.string().trim().min(1).max(80).default('1'),
  sourceSystem: z.string().trim().min(1).max(120),
  sourceRevision: z.string().trim().max(160).optional(),
  superBomVersionId: z.string().uuid(),
  nodes: z.array(z.object({
    nodeKey: z.string().trim().min(1).max(180),
    parentNodeKey: z.string().trim().max(180).optional(),
    level: z.number().int().min(0).max(50),
    sortIndex: z.number().int().min(0).default(0),
    itemNumber: z.string().trim().min(1).max(160),
    name: z.string().trim().min(1).max(300),
    description: z.string().max(10000).optional(),
    quantity: z.number().positive(),
    unit: z.string().trim().min(1).max(40),
    version: z.string().trim().max(80).optional(),
    referenceDesignator: z.string().max(300).optional(),
    material: z.string().max(300).optional(),
    dimension: z.string().max(300).optional(),
    remark: z.string().max(10000).optional(),
    attributes: z.record(jsonSchema).default({})
  })).min(1).max(20000),
  features: z.array(z.object({
    featureKey: z.string().trim().min(1).max(160),
    featureName: z.string().trim().min(1).max(240),
    normalizedValue: jsonSchema,
    unit: z.string().trim().max(40).optional()
  })).max(1000).default([])
}).strict()

const responseSchema = z.object({ items: z.array(snapshotSchema).max(5000), nextCursor: z.string().optional() })

export type PbomSyncSnapshot = z.infer<typeof snapshotSchema>

@Injectable()
export class PbomSyncClient {
  constructor(
    @Optional() @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  configuration(scope: LifecycleScope) {
    const config = this.resolveConfig(scope)
    return { configured: Boolean(config.pbomSyncApiBaseUrl), apiBaseUrl: config.pbomSyncApiBaseUrl }
  }

  async fetchSnapshots(scope: LifecycleScope): Promise<PbomSyncSnapshot[]> {
    const config = this.resolveConfig(scope)
    const base = config.pbomSyncApiBaseUrl?.trim().replace(/\/+$/, '')
    if (!base) throw new Error('pbom_sync_not_configured')
    const token = normalizeToken(RequestContext.currentToken()) || normalizeToken(process.env['PBOM_SYNC_SERVICE_TOKEN'])
    if (!token) throw new Error('pbom_sync_access_token_unavailable')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.pbomSyncTimeoutMs)
    try {
      const response = await fetch(`${base}/pbom/snapshots`, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(scope.organizationId ? { 'organization-id': scope.organizationId } : {}),
          ...(scope.tenantId ? { 'tenant-id': scope.tenantId } : {})
        }
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`PBOM 同步接口 HTTP ${response.status}${detail ? `：${detail.slice(0, 500)}` : ''}`)
      }
      return responseSchema.parse(await response.json()).items
    } catch (error) {
      if (controller.signal.aborted) throw new Error(`PBOM 同步请求在 ${config.pbomSyncTimeoutMs}ms 后超时`)
      throw error
    } finally { clearTimeout(timeout) }
  }

  private resolveConfig(scope: LifecycleScope) {
    const value = this.configResolver?.resolve<BomLifecyclePluginConfig>(BOM_LIFECYCLE_PLUGIN_NAME, {
      organizationId: scope.organizationId,
      defaults: {}
    })
    return resolveBomLifecycleConfig(value)
  }
}

function normalizeToken(value: unknown) {
  if (typeof value !== 'string') return undefined
  return value.trim().replace(/^Bearer\s+/i, '').trim() || undefined
}
