import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Injectable } from '@nestjs/common'
import type {
  IconDefinition,
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  ViewExtensionProvider,
  renderRemoteReactIframeHtml,
  type IXpertViewExtensionProvider
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY,
  BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY,
  BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE
} from '../../constants'
import { readPackageFile, remoteView, unsupportedEntry } from '../../view-extension.helpers'
import { MaterialImportService } from '../ingestion/material-import.service'
import { MaterialIndexQueueService } from '../indexing/material-index-queue.service'
import type { MaterialScope } from '../contracts'
import { MaterialGovernanceQueryService } from './material-governance-query.service'
import { MaterialCatalogService } from '../catalog/material-catalog.service'
import { MaterialOntologyProjectionQueueService } from '../projection/material-ontology-projection-queue.service'

const ACTIONS = new Set([
  'refresh',
  'resolve_field_mappings',
  'approve_source_record',
  'review_ontology_proposal',
  'reindex_canonical_materials',
  'sync_material_ontology_to_uose'
])

const actionInputSchema = {
  type: 'object',
  properties: {
    sourceRecordId: { type: 'string' },
    canonicalMaterialId: { type: 'string' },
    allowMaterialNoCollision: { type: 'boolean' },
    baseRevision: { type: 'number' },
    decisionsJson: { type: 'string' },
    confirm: { type: 'boolean' },
    proposalId: { type: 'string' },
    accept: { type: 'boolean' }
  }
} satisfies JsonSchemaObjectType

const VIEW_ICON = {
  type: 'svg',
  value: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>',
  alt: 'Material Governance'
} satisfies IconDefinition

@Injectable()
@ViewExtensionProvider(BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY)
export class MaterialGovernanceViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly queryService: MaterialGovernanceQueryService,
    private readonly catalogService: MaterialCatalogService,
    private readonly importService: MaterialImportService,
    private readonly indexQueue: MaterialIndexQueueService,
    private readonly projectionQueue: MaterialOntologyProjectionQueueService
  ) {}

  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
      title: { en_US: 'Material Governance', zh_Hans: '物料治理' },
      description: {
        en_US: 'Standardize source materials, resolve canonical identities and govern the published enterprise ontology.',
        zh_Hans: '标准化来源物料、审核 Canonical 身份并治理已发布的企业物料本体。'
      },
      icon: VIEW_ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 24 : 14,
      refreshable: true,
      activation: { requiredFeatures: [BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE] },
      ...(fixed ? {
        workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Material Governance', zh_Hans: '物料治理' }, order: 24, icon: VIEW_ICON } }
      } : {}),
      source: { provider: BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY, plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME },
      view: remoteView(BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY),
      dataSource: {
        mode: 'platform',
        querySchema: { supportsPagination: false, supportsSearch: false, supportsParameters: false },
        cache: { enabled: false }
      },
      actions: [
        viewAction('refresh', 'Refresh', '刷新', 'refresh', 'ri-refresh-line'),
        viewAction('resolve_field_mappings', 'Resolve Field Mappings', '审核字段映射', 'invoke', 'ri-git-merge-line'),
        viewAction('approve_source_record', 'Publish Source Mapping', '发布来源映射', 'invoke', 'ri-shield-check-line'),
        viewAction('review_ontology_proposal', 'Review Ontology Proposal', '审核本体提议', 'invoke', 'ri-git-pull-request-line'),
        viewAction('reindex_canonical_materials', 'Reindex Canonical Materials', '重建标准物料索引', 'invoke', 'ri-refresh-line'),
        viewAction('sync_material_ontology_to_uose', 'Publish Ontology Read Model', '发布本体空间读模型', 'invoke', 'ri-share-forward-line')
      ]
    }]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (viewKey !== BOM_MATERIAL_GOVERNANCE_VIEW_KEY || component.entry !== BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY) return unsupportedEntry()
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(__dirname, '..', '..', 'remote-components', BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY, 'app.js'), 'utf8'),
      readFile(join(__dirname, '..', '..', 'remote-components', BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY, 'app.css'), 'utf8'),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({
        title: 'Material Governance',
        lang: 'zh-Hans',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, _query: XpertViewQuery): Promise<XpertViewDataResult> {
    if (viewKey !== BOM_MATERIAL_GOVERNANCE_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    await this.catalogService.ensureBaseline(scope)
    const item = await this.queryService.getWorkbench(scope)
    return {
      item,
      summary: {
        ontologyVersion: item.ontology?.version ?? 'unpublished',
        pendingImportBatches: item.importReviews.length,
        pendingSourceRecords: item.importReviews.reduce((total, batch) => total + batch.records.length, 0)
      },
      meta: { generatedAt: new Date().toISOString() }
    }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_MATERIAL_GOVERNANCE_VIEW_KEY || !ACTIONS.has(actionKey)) return { success: false, message: message('Unsupported material governance action', '不支持的物料治理操作') }
    const scope = scopeFromContext(context)
    if (actionKey === 'refresh') return { success: true, refresh: true, message: message('Material governance data refreshed', '物料治理数据已刷新') }
    try {
      if (actionKey === 'resolve_field_mappings') {
        const decisions = parseMappingDecisions(requiredString(request, 'decisionsJson'))
        const data = await this.importService.resolveFieldMappings(
          scope,
          requiredString(request, 'sourceRecordId'),
          requiredInteger(request, 'baseRevision'),
          decisions
        )
        return { success: true, refresh: true, message: message('Source field mappings reviewed', '来源字段映射已审核'), data: allowSourceRecord(data) }
      }
      if (actionKey === 'approve_source_record') {
        const data = await this.importService.approveSourceRecord(scope, requiredString(request, 'sourceRecordId'), {
          baseRevision: requiredInteger(request, 'baseRevision'),
          canonicalMaterialId: optionalString(request, 'canonicalMaterialId'),
          allowMaterialNoCollision: request.input?.['allowMaterialNoCollision'] === true
        })
        return { success: true, refresh: true, message: message('Source-to-canonical mapping published', '来源到标准物料映射已发布'), data: allowSourceRecord(data) }
      }
      if (actionKey === 'review_ontology_proposal') {
        const data = await this.catalogService.reviewChangeProposal(
          scope,
          requiredString(request, 'proposalId'),
          requiredInteger(request, 'baseRevision'),
          request.input?.['accept'] === true
        )
        return {
          success: true,
          refresh: true,
          message: message('Ontology proposal reviewed for a future release', '本体提议已审核并进入后续版本待办'),
          data: { id: data.id, status: data.status, revision: data.revision }
        }
      }
      if (actionKey === 'sync_material_ontology_to_uose') {
        requireConfirmation(request)
        return {
          success: true,
          refresh: false,
          message: message('Material ontology read model published', '物料本体空间读模型已发布'),
          data: await this.projectionQueue.publishInteractive(scope, { confirmDefinitionOverwrite: true })
        }
      }
      requireConfirmation(request)
      return {
        success: true,
        refresh: true,
        message: message('Canonical material reindex queued', '标准物料重建索引任务已入队'),
        data: await this.indexQueue.enqueueAll(scope, context.hostId)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Material governance action failed'
      return { success: false, refresh: false, message: message(detail, detail) }
    }
  }
}

function viewAction(
  key: string,
  en: string,
  zh: string,
  actionType: 'refresh' | 'invoke',
  icon: string
): NonNullable<XpertExtensionViewManifest['actions']>[number] {
  return {
    key,
    label: { en_US: en, zh_Hans: zh },
    actionType,
    icon,
    placement: 'toolbar',
    ...(actionType === 'invoke' ? { inputSchema: actionInputSchema } : {})
  }
}

function message(en_US: string, zh_Hans: string) {
  return { en_US, zh_Hans }
}

function scopeFromContext(context: XpertResolvedViewHostContext): MaterialScope {
  return { tenantId: context.tenantId, organizationId: context.organizationId ?? undefined, userId: context.userId }
}

function requiredString(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} is required`)
  return value.trim()
}

function optionalString(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function optionalNumber(request: XpertViewActionRequest, key: string) {
  const value = request.input?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function requiredInteger(request: XpertViewActionRequest, key: string) {
  const value = optionalNumber(request, key)
  if (!value || !Number.isInteger(value) || value < 1) throw new Error(`${key} must be a positive integer`)
  return value
}

function requireConfirmation(request: XpertViewActionRequest) {
  if (request.input?.['confirm'] !== true) throw new Error('Explicit confirmation is required')
}

function parseMappingDecisions(value: string): Array<{ sourceField: string; accept: boolean }> {
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 100) throw new Error('decisionsJson must contain 1 to 100 decisions')
  return parsed.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Each mapping decision must be an object')
    const sourceField = (item as Record<string, unknown>)['sourceField']
    const accept = (item as Record<string, unknown>)['accept']
    if (typeof sourceField !== 'string' || !sourceField.trim() || typeof accept !== 'boolean') throw new Error('Mapping decision requires sourceField and accept')
    return { sourceField: sourceField.trim(), accept }
  })
}

function allowSourceRecord(value: Awaited<ReturnType<MaterialImportService['approveSourceRecord']>>) {
  return { id: value.id, externalKey: value.externalKey, mappingStatus: value.mappingStatus, materialMasterId: value.materialMasterId, revision: value.revision }
}
