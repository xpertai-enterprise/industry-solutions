import { assertMasterDataManage, canManageMasterData } from '../application/core/master-data-access'
import { COMPONENT_SUBSTITUTION_ICON as ICON } from '../ui/module-icons'
import { Injectable } from '@nestjs/common'
import type { IconDefinition, XpertExtensionViewManifest, XpertRemoteComponentEntry, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext, XpertViewActionRequest, XpertViewActionResult, XpertViewDataResult, XpertViewQuery } from '@xpert-ai/contracts'
import { ViewExtensionProvider, type IXpertViewExtensionProvider, type XpertViewProviderRuntime } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MUTATION_TOOL_NAMES,
  BOM_COMPONENT_SUBSTITUTION_POLICY_REMOTE_ENTRY_KEY,
  BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY,
  BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_PLUGIN_NAME
} from '../constants'
import { ComponentSubstitutionPolicyService } from '../technical-notice/application/component-substitution-policy.service'
import { failure, loadRemoteComponent, parameter, scopeFromContext, success } from './master-data-view.helpers'
import { toolCompletedHostEvents } from './tool-completed-host-events'


const jsonObjectSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
const draftSchema = z.object({
  productFamilyKey: z.string().trim().min(1).max(160),
  superBomVersionFrom: z.string().trim().max(80).optional(),
  superBomVersionTo: z.string().trim().max(80).optional(),
  sourceMaterialNo: z.string().trim().max(160).optional(),
  materialClass: z.string().trim().max(160).optional(),
  componentRole: z.string().trim().max(160).optional(),
  nodeType: z.string().trim().max(160).optional(),
  featureConditions: jsonObjectSchema.default({}),
  targetMaterialNo: z.string().trim().min(1).max(160),
  targetMaterialName: z.string().trim().max(300).optional(),
  priority: z.number().int().min(0).max(1_000_000).default(100),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().optional(),
  autoBindAllowed: z.boolean().default(false),
  evidence: z.array(jsonObjectSchema).max(20).default([])
}).strict()

@Injectable()
@ViewExtensionProvider(BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY)
export class BomComponentSubstitutionPolicyViewProvider implements IXpertViewExtensionProvider {
  constructor(private readonly policies: ComponentSubstitutionPolicyService) {}

  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!canManageMasterData()) return []

    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [{
      key: BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY,
      title: { en_US: 'Component Substitution Policies', zh_Hans: '组件替代规则' },
      description: { en_US: 'Govern immutable published rules used to resolve replacement materials.', zh_Hans: '治理用于解析目标物料的不可变已发布替代规则。' },
      icon: ICON,
      hostType: 'agent',
      slot,
      order: fixed ? 36 : 26,
      refreshable: true,
      activation: { requiredFeatures: [BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE] },
      ...(fixed ? { workbench: { fixed: true, menu: { enabled: true, label: { en_US: 'Substitution Policies', zh_Hans: '组件替代规则' }, order: 36, icon: ICON } } } : {}),
      source: { provider: BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry: BOM_COMPONENT_SUBSTITUTION_POLICY_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
      dataSource: { mode: 'platform', querySchema: { supportsPagination: false, supportsSearch: true, supportsSelection: true, supportsParameters: true }, cache: { enabled: false } },
      hostEvents: toolCompletedHostEvents('component-substitution-policy', BOM_COMPONENT_SUBSTITUTION_POLICY_MUTATION_TOOL_NAMES),
      actions: [
        { key: 'refresh', label: { en_US: 'Refresh', zh_Hans: '刷新' }, actionType: 'refresh', placement: 'toolbar' },
        { key: 'create_policy_draft', label: { en_US: 'Create draft', zh_Hans: '新建草稿' }, actionType: 'invoke', placement: 'toolbar' },
        { key: 'update_policy_draft', label: { en_US: 'Save draft', zh_Hans: '保存草稿' }, actionType: 'invoke', placement: 'row' },
        { key: 'preflight_policy', label: { en_US: 'Run preflight', zh_Hans: '执行预检' }, actionType: 'invoke', placement: 'row' },
        { key: 'publish_policy', label: { en_US: 'Publish', zh_Hans: '发布' }, actionType: 'invoke', placement: 'row' },
        { key: 'retire_policy', label: { en_US: 'Retire', zh_Hans: '停用' }, actionType: 'invoke', placement: 'row' },
        { key: 'derive_policy_draft', label: { en_US: 'Derive draft', zh_Hans: '派生新草稿' }, actionType: 'invoke', placement: 'row' }
      ]
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, _runtime?: XpertViewProviderRuntime): Promise<XpertViewDataResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    if (parameter(query, 'table') === 'policy_options') return { item: await this.policies.options(scope, parameter(query, 'productFamilyKey')) }
    if (parameter(query, 'table') === 'policy_materials') return { items: await this.policies.materials(scope,
      z.string().trim().min(1).max(160).parse(parameter(query, 'productFamilyKey')), query.search?.slice(0, 80), parameter(query, 'materialNo'), z.enum(['source', 'target']).default('target').parse(parameter(query, 'usage'))) }
    const status = parameter(query, 'status')
    const normalizedStatus = ['draft', 'published', 'retired'].includes(status ?? '') ? status as 'draft' | 'published' | 'retired' : undefined
    const items = await this.policies.list({ scope: scopeFromContext(context), status: normalizedStatus, productFamilyKey: parameter(query, 'productFamilyKey') })
    return { items, total: items.length, meta: { table: 'component_substitution_policies' } }
  }

  async executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest): Promise<XpertViewActionResult> {
    assertMasterDataManage()

    if (viewKey !== BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY) return failure('不支持的 View')
    const scope = scopeFromContext(context)
    const input = request.input as Record<string, unknown> | undefined
    try {
      if (actionKey === 'refresh') return success('组件替代规则已刷新')
      if (actionKey === 'create_policy_draft') return success('组件替代规则草稿已创建', await this.policies.createDraft({ ...draftSchema.parse(input), scope }))
      const id = z.string().uuid().parse(input?.['id'])
      if (actionKey === 'update_policy_draft') return success('组件替代规则草稿已保存', await this.policies.updateDraft({ ...draftSchema.parse(input?.['draft']), id, expectedRevision: positiveInt(input?.['expectedRevision']), scope }))
      if (actionKey === 'preflight_policy') return success('组件替代规则预检已完成', await this.policies.preflight({ id, scope }))
      if (actionKey === 'publish_policy') {
        if (input?.['confirmed'] !== true) throw new Error('发布前必须显式确认')
        return success('组件替代规则已发布', await this.policies.publish({ id, expectedRevision: positiveInt(input?.['expectedRevision']), scope }))
      }
      if (actionKey === 'retire_policy') {
        if (input?.['confirmed'] !== true) throw new Error('停用前必须显式确认')
        return success('组件替代规则已停用', await this.policies.retire({ id, expectedRevision: positiveInt(input?.['expectedRevision']), reason: z.string().trim().min(3).max(2_000).parse(input?.['reason']), scope }))
      }
      if (actionKey === 'derive_policy_draft') return success('已派生新的组件替代规则草稿', await this.policies.deriveDraft({ id, scope }))
      return failure('不支持的组件替代规则操作')
    } catch (error) { return failure(error) }
  }

  async getRemoteComponentEntry(_context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']): Promise<XpertRemoteComponentEntry> {
    assertMasterDataManage()

    if (viewKey !== BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY || component.entry !== BOM_COMPONENT_SUBSTITUTION_POLICY_REMOTE_ENTRY_KEY) return { html: 'Unsupported component', contentType: 'text/html; charset=utf-8' }
    return loadRemoteComponent(BOM_COMPONENT_SUBSTITUTION_POLICY_REMOTE_ENTRY_KEY, 'Component Substitution Policies')
  }
}

function positiveInt(value: unknown) { return z.number().int().positive().parse(value) }
