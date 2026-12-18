import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  IPluginConfigResolver,
  PLUGIN_CONFIG_RESOLVER_TOKEN,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import {
  BOM_ONTOLOGY_BASE_IRI,
  BOM_ONTOLOGY_MANIFEST,
  BOM_ONTOLOGY_RESOURCE_ID,
  buildBomOntologyDefinitionDraft,
  type BomOntologyDefinitionStatus
} from '../domain/bom-ontology'
import type { LifecycleScope } from '../domain/types'
import { resolveBomLifecycleConfig, type BomLifecyclePluginConfig } from '../bom-lifecycle.config'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'

const DEFINITION_NAME = '统一 BOM 生命周期本体'
const DEFINITION_DESCRIPTION = 'BOM Lifecycle 插件统一维护的 BOM 抽象语义定义。业务场景实例按场景子图增量发布到同一组织级数据集，权威业务数据与大体量证据保留在 BOM Lifecycle 插件中。'

interface OntologyDefinitionCounts {
  entityTypes: number
  relationTypes: number
  actionTypes: number
  instances: number
  relations: number
}

interface RemoteDefinitionSummary {
  id: string
  resourceId: string
  draftRevision: number
  publishedRevision?: number | null
  currentVersionNo?: number
  updatedAt?: string
  publishedAt?: string | null
}

interface RemoteDefinitionList { items: RemoteDefinitionSummary[] }
interface RemoteVersionSummary {
  versionNo: number
  semanticVersion: string
  status: 'publishing' | 'published' | 'failed'
  publishedAt?: string | null
}
interface RemoteVersionList { items: RemoteVersionSummary[] }
interface RemoteValidation {
  valid: boolean
  issues?: Array<{ severity: 'error' | 'warning'; path?: string; message: string }>
}
interface RemoteReference {
  definitionId: string
  resourceId: string
  versionNo: number
  semanticVersion: string
}

export interface DataXpertOntologySyncResult {
  changed: boolean
  operation: 'already_current' | 'created_and_published' | 'updated_and_published'
  status: BomOntologyDefinitionStatus
  definitionId: string
  versionNo: number
  semanticVersion: string
  snapshotId: string
  graphVersion: string
  ontologyId: string
}

/** Data-Xpert adapter using the exact ontology-definition lifecycle of the original BOM plugin. */
@Injectable()
export class DataXpertOntologyClient {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  configuration(scope?: Pick<LifecycleScope, 'organizationId'>) {
    const config = this.resolveConfig(scope)
    return {
      enabled: config.ontologySystemEnabled,
      configured: config.ontologySystemEnabled && Boolean(config.dataXpertApiBaseUrl),
      apiBaseUrl: config.dataXpertApiBaseUrl
    }
  }

  async getDefinitionStatus(scope: LifecycleScope): Promise<BomOntologyDefinitionStatus> {
    const configuration = this.configuration(scope)
    if (!configuration.enabled) return this.statusBase(false, 'disabled')
    if (!configuration.configured) return this.statusBase(false, 'unconfigured')
    const current = await this.resolveReference(scope)
    if (current) {
      return {
        ...this.statusBase(true, 'current'),
        definitionId: current.definitionId,
        currentVersionNo: current.versionNo,
        currentSemanticVersion: current.semanticVersion,
        versionStatus: 'published'
      }
    }
    const existing = await this.findDefinition(scope)
    if (!existing) return this.statusBase(true, 'missing')
    const versions = await this.listDefinitionVersions(scope, existing.id)
    const target = versions.items.find((item) => item.semanticVersion === BOM_ONTOLOGY_MANIFEST.version.semanticVersion)
    if (target?.status === 'publishing' || target?.status === 'failed') {
      return this.statusFromDefinition(existing, target, target.status)
    }
    const latest = versions.items.find((item) => item.status === 'published')
    return this.statusFromDefinition(existing, latest, latest ? 'outdated' : 'draft')
  }

  async synchronize(scope: LifecycleScope, input: { confirmOverwrite: boolean }): Promise<DataXpertOntologySyncResult> {
    const current = await this.resolveReference(scope)
    if (current) {
      return {
        changed: false,
        operation: 'already_current',
        status: await this.getDefinitionStatus(scope),
        definitionId: current.definitionId,
        versionNo: current.versionNo,
        semanticVersion: current.semanticVersion,
        snapshotId: '',
        graphVersion: '',
        ontologyId: ''
      }
    }

    const existing = await this.findDefinition(scope)
    if (existing && !input.confirmOverwrite) {
      throw new Error('Data-Xpert 中已存在 BOM 本体草稿；请明确确认覆盖后再同步')
    }
    if (existing) {
      const versions = await this.listDefinitionVersions(scope, existing.id)
      const duplicate = versions.items.find((item) => item.semanticVersion === BOM_ONTOLOGY_MANIFEST.version.semanticVersion)
      if (duplicate) {
        throw new Error(`BOM 本体语义版本 ${duplicate.semanticVersion} 已存在，状态为 ${duplicate.status}；请先发布新的模板版本`)
      }
    }

    const session = this.session(scope)
    const definition = existing ?? await this.request(session, '/uose/ontology-definitions', {
      method: 'POST',
      body: JSON.stringify({
        resourceId: BOM_ONTOLOGY_RESOURCE_ID,
        name: DEFINITION_NAME,
        description: DEFINITION_DESCRIPTION,
        templateKey: 'blank'
      })
    }) as RemoteDefinitionSummary
    const updated = await this.request(session, `/uose/ontology-definitions/${encodeURIComponent(definition.id)}/draft`, {
      method: 'PUT',
      body: JSON.stringify({
        expectedRevision: definition.draftRevision,
        name: DEFINITION_NAME,
        description: DEFINITION_DESCRIPTION,
        draft: buildBomOntologyDefinitionDraft()
      })
    }) as RemoteDefinitionSummary
    const validation = await this.request(session, `/uose/ontology-definitions/${encodeURIComponent(definition.id)}/validate`, {
      method: 'POST'
    }) as RemoteValidation
    if (!validation.valid) {
      const details = (validation.issues ?? []).filter((item) => item.severity === 'error').slice(0, 3)
        .map((item) => `${item.path ?? '$'}: ${item.message}`).join('; ')
      throw new Error(`Data-Xpert 本体校验失败${details ? `：${details}` : ''}`)
    }
    const published = await this.request(session, `/uose/ontology-definitions/${encodeURIComponent(definition.id)}/publish`, {
      method: 'POST',
      body: JSON.stringify({
        expectedRevision: updated.draftRevision,
        semanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion,
        releaseNotes: BOM_ONTOLOGY_MANIFEST.version.notes
      })
    }) as {
      definition: RemoteDefinitionSummary
      version: RemoteVersionSummary
      snapshot: { snapshotId: string; graphVersion: string; ontologyId: string }
    }
    return {
      changed: true,
      operation: existing ? 'updated_and_published' : 'created_and_published',
      status: this.statusFromDefinition(published.definition, published.version, 'current'),
      definitionId: published.definition.id,
      versionNo: published.version.versionNo,
      semanticVersion: published.version.semanticVersion,
      snapshotId: published.snapshot.snapshotId,
      graphVersion: published.snapshot.graphVersion,
      ontologyId: published.snapshot.ontologyId
    }
  }

  private async resolveReference(scope: LifecycleScope): Promise<RemoteReference | undefined> {
    const session = this.session(scope)
    const query = new URLSearchParams({
      resourceId: BOM_ONTOLOGY_RESOURCE_ID,
      semanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion
    })
    return await this.request(session, `/uose/ontology-definitions/resolve-reference?${query}`, { method: 'GET' }, true) as RemoteReference | undefined
  }

  private async findDefinition(scope: LifecycleScope): Promise<RemoteDefinitionSummary | undefined> {
    const session = this.session(scope)
    const query = new URLSearchParams({ query: BOM_ONTOLOGY_RESOURCE_ID })
    const list = await this.request(session, `/uose/ontology-definitions?${query}`, { method: 'GET' }) as RemoteDefinitionList
    return list.items?.find((item) => item.resourceId === BOM_ONTOLOGY_RESOURCE_ID)
  }

  private async listDefinitionVersions(scope: LifecycleScope, definitionId: string): Promise<RemoteVersionList> {
    const session = this.session(scope)
    return await this.request(session, `/uose/ontology-definitions/${encodeURIComponent(definitionId)}/versions`, { method: 'GET' }) as RemoteVersionList
  }

  private statusBase(apiConfigured: boolean, state: BomOntologyDefinitionStatus['state']): BomOntologyDefinitionStatus {
    return {
      apiConfigured,
      state,
      resourceId: BOM_ONTOLOGY_RESOURCE_ID,
      semanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion,
      baseIri: BOM_ONTOLOGY_BASE_IRI,
      counts: ontologyCounts()
    }
  }

  private statusFromDefinition(
    definition: RemoteDefinitionSummary,
    version: RemoteVersionSummary | undefined,
    state: BomOntologyDefinitionStatus['state']
  ): BomOntologyDefinitionStatus {
    return {
      ...this.statusBase(true, state),
      definitionId: definition.id,
      draftRevision: definition.draftRevision,
      publishedRevision: definition.publishedRevision,
      currentVersionNo: definition.currentVersionNo,
      currentSemanticVersion: version?.semanticVersion,
      versionStatus: version?.status,
      updatedAt: definition.updatedAt,
      publishedAt: version?.publishedAt ?? definition.publishedAt
    }
  }

  private session(scope: LifecycleScope) {
    const config = this.resolveConfig(scope)
    if (!config.ontologySystemEnabled) throw new Error('data_xpert_disabled')
    const configured = config.dataXpertApiBaseUrl?.trim().replace(/\/+$/, '')
    if (!configured) throw new Error('data_xpert_not_configured')
    const token = normalizeToken(RequestContext.currentToken()) || normalizeToken(process.env['DATA_XPERT_SERVICE_TOKEN'])
    if (!token) throw new Error('data_xpert_access_token_unavailable')
    if (!scope.organizationId?.trim()) throw new Error('organization_context_required')
    const base = configured.endsWith('/api') ? configured : `${configured}/api`
    return {
      base,
      timeoutMs: config.dataXpertTimeoutMs,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'organization-id': scope.organizationId,
        ...(scope.tenantId ? { 'tenant-id': scope.tenantId } : {})
      }
    }
  }

  private async request(
    session: ReturnType<DataXpertOntologyClient['session']>,
    path: string,
    init: RequestInit,
    allowNotFound = false
  ): Promise<unknown> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), session.timeoutMs)
    try {
      const response = await fetch(`${session.base}${path}`, { ...init, headers: session.headers, signal: controller.signal })
      if (allowNotFound && response.status === 404) return undefined
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`Data-Xpert HTTP ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ''}`)
      }
      return await response.json()
    } catch (error) {
      if (controller.signal.aborted) throw new Error(`Data-Xpert 请求在 ${session.timeoutMs}ms 后超时`)
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  private resolveConfig(scope?: Pick<LifecycleScope, 'organizationId'>) {
    const value = this.configResolver?.resolve<BomLifecyclePluginConfig>(BOM_LIFECYCLE_PLUGIN_NAME, {
      organizationId: scope?.organizationId,
      defaults: {}
    })
    return resolveBomLifecycleConfig(value)
  }
}

function ontologyCounts(): OntologyDefinitionCounts {
  return {
    entityTypes: BOM_ONTOLOGY_MANIFEST.entityTypes.length,
    relationTypes: BOM_ONTOLOGY_MANIFEST.relationTypes.length,
    actionTypes: BOM_ONTOLOGY_MANIFEST.actionTypes.length,
    instances: 0,
    relations: 0
  }
}

function normalizeToken(value: unknown) {
  if (typeof value !== 'string') return undefined
  return value.trim().replace(/^Bearer\s+/i, '').trim() || undefined
}
