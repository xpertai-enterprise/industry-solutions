import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IPluginConfigResolver } from '@xpert-ai/plugin-sdk'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import axios from 'axios'
import type { BomDocumentIntakePluginConfig } from '../../bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  dataXpertRequestHeaders,
  resolveDataXpertAccessToken
} from '../../data-xpert-request-headers'
import type { MaterialSourceReadRequest } from '../contracts'

const PLUGIN_CONFIG_RESOLVER_TOKEN = 'XPERT_PLUGIN_CONFIG_RESOLVER'
const ALLOWED_READ_ACTIONS = new Set([
  'sap_odata.read_collection',
  'database.query_select',
  'database.preview_rows',
  'kingdee.query_bill'
])

@Injectable()
export class UoseMaterialSourceClient {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  async readRows(request: MaterialSourceReadRequest, defaults: {
    actionTypeCode: string
    entityTypeCode: string
    externalKeyField: string
    sourceObject: string
  }) {
    const options = request.options ?? {}
    const resourceId = requiredOption(options, 'resourceId')
    const entityRef = requiredOption(options, 'entityRef')
    const actionTypeCode = textOption(options, 'actionTypeCode') ?? defaults.actionTypeCode
    if (!ALLOWED_READ_ACTIONS.has(actionTypeCode)) throw new Error(`Material source action is not allowlisted: ${actionTypeCode}`)
    const config = this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(
      BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
      { organizationId: RequestContext.getOrganizationId() ?? undefined, defaults: {} }
    )
    const baseUrl = config?.apiBaseUrl?.trim()
    if (!baseUrl) throw new Error('data-xpert API base URL is required for UOSE material sources')
    const token = resolveDataXpertAccessToken()
    const scope = {
      tenantId: RequestContext.currentTenantId() ?? undefined,
      organizationId: RequestContext.getOrganizationId() ?? undefined
    }
    const queryOptions = parseJsonObject(textOption(options, 'queryOptionsJson'))
    const params = actionTypeCode === 'sap_odata.read_collection'
      ? { queryOptions: { ...queryOptions, ...(request.cursor ? { skiptoken: request.cursor } : {}) } }
      : { ...queryOptions, ...(request.cursor ? { cursor: request.cursor } : {}) }
    const response = await axios.post(
      `${normalizeApiBase(baseUrl)}/uose/agent-tools/execute-action`,
      {
        resourceId,
        actionTypeCode,
        target: {
          entityTypeCode: textOption(options, 'entityTypeCode') ?? defaults.entityTypeCode,
          entityRef
        },
        params
      },
      {
        timeout: 30_000,
        headers: dataXpertRequestHeaders(token, scope)
      }
    )
    const body = asObject(response.data)
    if (body['status'] !== 'SUCCEEDED') throw new Error(`UOSE material source read failed: ${readReasons(body).join('; ') || 'unknown error'}`)
    const effect = asObject(body['effect'])
    const data = effect['data']
    const rows = readRows(data)
    return {
      rows,
      sourceObject: textOption(options, 'sourceObject') ?? defaults.sourceObject,
      externalKeyField: textOption(options, 'externalKeyField') ?? defaults.externalKeyField,
      cursor: readCursor(data)
    }
  }
}

function normalizeApiBase(value: string) {
  const trimmed = value.replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
}

function requiredOption(options: Record<string, string | number | boolean>, key: string) {
  const value = textOption(options, key)
  if (!value) throw new Error(`Material source option ${key} is required`)
  return value
}

function textOption(options: Record<string, string | number | boolean>, key: string) {
  const value = options[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function parseJsonObject(value: string | undefined): Record<string, string | number | boolean> {
  if (!value) return {}
  const parsed: unknown = JSON.parse(value)
  const object = asObject(parsed)
  const result: Record<string, string | number | boolean> = {}
  for (const [key, item] of Object.entries(object)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') result[key] = item
  }
  return result
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function readRows(value: unknown): Record<string, string | number | boolean | null | Array<string | number | boolean | null>>[] {
  const object = asObject(value)
  const raw = Array.isArray(value) ? value : Array.isArray(object['value']) ? object['value'] : Array.isArray(object['rows']) ? object['rows'] : []
  return raw.flatMap((item) => {
    const source = asObject(item)
    const row: Record<string, string | number | boolean | null | Array<string | number | boolean | null>> = {}
    for (const [key, field] of Object.entries(source)) {
      if (field === null || typeof field === 'string' || typeof field === 'number' || typeof field === 'boolean') row[key] = field
      else if (Array.isArray(field)) row[key] = field.filter((entry): entry is string | number | boolean | null => entry === null || ['string', 'number', 'boolean'].includes(typeof entry))
    }
    return Object.keys(row).length ? [row] : []
  })
}

function readCursor(value: unknown) {
  const object = asObject(value)
  for (const key of ['nextCursor', 'cursor', '@odata.nextLink', 'odata.nextLink']) {
    const result = object[key]
    if (typeof result === 'string' && result.trim()) {
      if (key.includes('nextLink')) {
        try {
          const url = new URL(result, 'https://uose.local')
          return url.searchParams.get('$skiptoken') ?? url.searchParams.get('skiptoken') ?? result
        } catch {
          return result
        }
      }
      return result
    }
  }
  return undefined
}

function readReasons(value: Record<string, unknown>) {
  return Array.isArray(value['reasons']) ? value['reasons'].filter((item): item is string => typeof item === 'string') : []
}
