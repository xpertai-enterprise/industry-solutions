import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  IPluginConfigResolver,
  PLUGIN_CONFIG_RESOLVER_TOKEN
} from '@xpert-ai/plugin-sdk'
import {
  BomDocumentIntakePluginConfig,
  resolveBomDocumentIntakePluginConfig
} from '../../bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  dataXpertRequestHeaders,
  resolveDataXpertAccessToken
} from '../../data-xpert-request-headers'
import type {
  BomOntologyPublishRequest,
  BomOntologyPublishResponse,
  BomOntologyReferencedPublishRequest,
  BomOntologyResolvedDefinitionReference
} from '../../ontology-projection.types'
import {
  BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
  BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST,
  buildMaterialOntologyDefinitionDraft
} from '../catalog/material-ontology-definition'
import type { MaterialScope } from '../contracts'

const DEFINITION_NAME = '企业物料本体'
const DEFINITION_DESCRIPTION =
  'BOM 插件统一维护的企业物料定义。Canonical Material 及其分类、属性、来源映射、价格条件和已确认关系作为可重建读模型发布到 UOSE。'

type OntologyDefinitionCounts = {
  entityTypes: number
  relationTypes: number
  actionTypes: number
  instances: number
  relations: number
}

type OntologyDefinitionSummary = {
  id: string
  resourceId: string
  draftRevision: number
}

type OntologyDefinitionDetail = OntologyDefinitionSummary & {
  draft: ReturnType<typeof buildMaterialOntologyDefinitionDraft>
}

type OntologyDefinitionListResponse = { items: OntologyDefinitionSummary[] }

type OntologyDefinitionVersionSummary = {
  versionNo: number
  semanticVersion: string
  status: 'publishing' | 'published' | 'failed'
}

type OntologyDefinitionVersionListResponse = {
  items: OntologyDefinitionVersionSummary[]
}

type OntologyValidationResponse = {
  valid: boolean
  counts: OntologyDefinitionCounts
  issues: Array<{
    severity: 'error' | 'warning'
    path: string
    message: string
  }>
}

type OntologyDefinitionPublishResponse = {
  definition: OntologyDefinitionDetail
  version: OntologyDefinitionVersionSummary
  snapshot: {
    snapshotId: string
    graphVersion: string
    ontologyId: string
  }
}

export type MaterialOntologyDefinitionSyncReceipt = {
  changed: boolean
  operation: 'already_current' | 'created_and_published' | 'updated_and_published'
  definitionId: string
  versionNo: number
  semanticVersion: string
  snapshotId?: string
  graphVersion?: string
  ontologyId?: string
}

@Injectable()
export class MaterialOntologyUoseClient {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  async syncDefinition(
    scope: MaterialScope,
    options: { confirmOverwrite: boolean }
  ): Promise<MaterialOntologyDefinitionSyncReceipt> {
    return this.withApiSession(scope, async ({ apiBase, headers, signal }) => {
      const resolved = await this.tryResolveDefinitionReference(apiBase, headers, signal)
      if (resolved) {
        return {
          changed: false,
          operation: 'already_current',
          definitionId: resolved.definitionId,
          versionNo: resolved.versionNo,
          semanticVersion: resolved.semanticVersion
        }
      }

      const existing = await this.findDefinition(apiBase, headers, signal)
      if (existing && !options.confirmOverwrite) {
        throw new Error('Material ontology definition already exists. Explicit overwrite confirmation is required.')
      }
      if (existing) {
        const versions = await this.requestJson<OntologyDefinitionVersionListResponse>(
          `${apiBase}/uose/ontology-definitions/${encodeURIComponent(existing.id)}/versions`,
          { method: 'GET', headers, signal },
          'list material ontology definition versions'
        )
        const duplicate = versions.items.find((item) =>
          item.semanticVersion === BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.semanticVersion
        )
        if (duplicate && duplicate.status !== 'failed') {
          throw new Error(
            `Material ontology semantic version ${duplicate.semanticVersion} already exists with status '${duplicate.status}'`
          )
        }
      }

      const definition = existing ?? await this.requestJson<OntologyDefinitionDetail>(
        `${apiBase}/uose/ontology-definitions`,
        {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            resourceId: BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
            name: DEFINITION_NAME,
            description: DEFINITION_DESCRIPTION,
            templateKey: 'blank'
          })
        },
        'create material ontology definition'
      )
      const updated = await this.requestJson<OntologyDefinitionDetail>(
        `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/draft`,
        {
          method: 'PUT',
          headers,
          signal,
          body: JSON.stringify({
            expectedRevision: definition.draftRevision,
            name: DEFINITION_NAME,
            description: DEFINITION_DESCRIPTION,
            draft: buildMaterialOntologyDefinitionDraft()
          })
        },
        'update material ontology definition draft'
      )
      const validation = await this.requestJson<OntologyValidationResponse>(
        `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/validate`,
        { method: 'POST', headers, signal },
        'validate material ontology definition'
      )
      if (!validation.valid) {
        const errors = validation.issues
          .filter((item) => item.severity === 'error')
          .slice(0, 5)
          .map((item) => `${item.path}: ${item.message}`)
          .join('; ')
        throw new Error(`Material ontology definition validation failed${errors ? `: ${errors}` : ''}`)
      }
      const published = await this.requestJson<OntologyDefinitionPublishResponse>(
        `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/publish`,
        {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            expectedRevision: updated.draftRevision,
            semanticVersion: BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.semanticVersion,
            releaseNotes: BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.notes
          })
        },
        'publish material ontology definition'
      )
      return {
        changed: true,
        operation: existing ? 'updated_and_published' : 'created_and_published',
        definitionId: published.definition.id,
        versionNo: published.version.versionNo,
        semanticVersion: published.version.semanticVersion,
        snapshotId: published.snapshot.snapshotId,
        graphVersion: published.snapshot.graphVersion,
        ontologyId: published.snapshot.ontologyId
      }
    })
  }

  async publishPartition(
    scope: MaterialScope,
    resourceId: string,
    partitionKey: string,
    payload: BomOntologyPublishRequest
  ): Promise<BomOntologyPublishResponse> {
    return this.withApiSession(scope, async ({ apiBase, headers, signal }) => {
      const definition = await this.resolveDefinitionReference(apiBase, headers, signal)
      const { manifest: _manifest, ...projection } = payload
      const request: BomOntologyReferencedPublishRequest = {
        ...projection,
        definitionRef: {
          definitionId: definition.definitionId,
          semanticVersion: definition.semanticVersion
        }
      }
      return this.requestJson<BomOntologyPublishResponse>(
        `${apiBase}/uose/business-ontology/resources/${encodeURIComponent(resourceId)}/partitions/${encodeURIComponent(partitionKey)}/publish`,
        { method: 'POST', headers, signal, body: JSON.stringify(request) },
        'publish material ontology instances'
      )
    })
  }

  private async findDefinition(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal
  ) {
    const query = new URLSearchParams({ query: BOM_MATERIAL_ONTOLOGY_RESOURCE_ID })
    const response = await this.requestJson<OntologyDefinitionListResponse>(
      `${apiBase}/uose/ontology-definitions?${query.toString()}`,
      { method: 'GET', headers, signal },
      'list material ontology definitions'
    )
    return response.items.find((item) => item.resourceId === BOM_MATERIAL_ONTOLOGY_RESOURCE_ID)
  }

  private async tryResolveDefinitionReference(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal
  ): Promise<BomOntologyResolvedDefinitionReference | undefined> {
    const query = new URLSearchParams({
      resourceId: BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
      semanticVersion: BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.semanticVersion
    })
    const response = await fetch(
      `${apiBase}/uose/ontology-definitions/resolve-reference?${query.toString()}`,
      { method: 'GET', headers, signal }
    )
    if (response.status === 404) return undefined
    if (!response.ok) {
      const detail = await safeResponseText(response)
      throw new Error(`Resolve material ontology definition failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
    }
    return response.json() as Promise<BomOntologyResolvedDefinitionReference>
  }

  private async resolveDefinitionReference(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal
  ) {
    const resolved = await this.tryResolveDefinitionReference(apiBase, headers, signal)
    if (!resolved) {
      throw new Error(
        `Published material ontology definition '${BOM_MATERIAL_ONTOLOGY_RESOURCE_ID}@${BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.semanticVersion}' is unavailable`
      )
    }
    return resolved
  }

  private async withApiSession<T>(
    scope: MaterialScope,
    operation: (session: {
      apiBase: string
      headers: Record<string, string>
      signal: AbortSignal
    }) => Promise<T>
  ): Promise<T> {
    const config = this.resolveConfig(scope)
    const rawApiBase = config.apiBaseUrl?.trim().replace(/\/+$/, '')
    if (!rawApiBase) throw new Error('data-xpert API base URL is not configured')
    const apiBase = rawApiBase.endsWith('/api') ? rawApiBase : `${rawApiBase}/api`
    const token = resolveDataXpertAccessToken()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs)
    try {
      return await operation({
        apiBase,
        headers: dataXpertRequestHeaders(token, scope),
        signal: controller.signal
      })
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`data-xpert request timed out after ${config.timeoutMs} ms`)
      }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  private resolveConfig(scope: MaterialScope) {
    const pluginConfig = this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(
      BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
      { organizationId: scope.organizationId, defaults: {} }
    ) ?? {}
    return resolveBomDocumentIntakePluginConfig(pluginConfig)
  }

  private async requestJson<T>(url: string, init: RequestInit, operation: string): Promise<T> {
    const response = await fetch(url, init)
    if (!response.ok) {
      const detail = await safeResponseText(response)
      throw new Error(`${operation} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
    }
    return response.json() as Promise<T>
  }
}

async function safeResponseText(response: Response) {
  try {
    return (await response.text()).trim().slice(0, 500)
  } catch {
    return ''
  }
}
