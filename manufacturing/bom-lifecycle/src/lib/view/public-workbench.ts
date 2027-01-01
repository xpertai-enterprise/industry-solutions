import { BadRequestException } from '@nestjs/common'
import type { XpertExtensionViewManifest, XpertRemoteComponentViewSchema, XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import {
  BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY, BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY,
  BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY, BOM_QUOTATION_REMOTE_ENTRY_KEY,
  AGENT_WORKBENCH_FIXED_SLOT, AGENT_WORKBENCH_MAIN_SLOT, BOM_CASE_DOCUMENTS_FEATURE, BOM_COMMERCIAL_FEATURE,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_KEY, BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY, BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_LIFECYCLE_WORKBENCH_FEATURE, BOM_PBOM_LIBRARY_VIEW_KEY, BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY,
  BOM_QUOTATION_VIEW_KEY, BOM_QUOTATION_VIEW_PROVIDER_KEY
} from '../constants'
import { DOCUMENT_CENTER_ICON, LIFECYCLE_FLOW_ICON, PBOM_LIBRARY_ICON, QUOTATION_ICON } from '../ui/module-icons'
import { BOM_NODE_WORKBENCH_ENTRY, BOM_NODE_WORKBENCH_KEY, BOM_NODE_WORKBENCH_PROVIDER } from './bom-node-workbench.constants'
import { isPublicWorkbenchOnly, supportsShowcaseViewHost } from './public-visitor-context'
import { loadRemoteComponent } from './master-data-view.helpers'

const publicPanelTitles = {
  documents: { zh_Hans: '资料中心', en_US: 'Document Center' },
  flow: { zh_Hans: '全流程泳道', en_US: 'Lifecycle Flow' },
  nodes: { zh_Hans: 'BOM 业务工作台', en_US: 'BOM Workspaces' },
  pbom: { zh_Hans: 'PBOM 库', en_US: 'PBOM Library' },
  quotation: { zh_Hans: '成本报价', en_US: 'Costing & Quotation' }
} as const
type PublicPanel = keyof typeof publicPanelTitles

const panels = {
  documents: { entry: BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY, key: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, provider: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY, feature: BOM_CASE_DOCUMENTS_FEATURE, order: 10, icon: DOCUMENT_CENTER_ICON },
  flow: { entry: BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY, key: BOM_LIFECYCLE_FLOW_VIEW_KEY, provider: BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY, feature: BOM_LIFECYCLE_WORKBENCH_FEATURE, order: 11, icon: LIFECYCLE_FLOW_ICON },
  nodes: { entry: BOM_NODE_WORKBENCH_ENTRY, key: BOM_NODE_WORKBENCH_KEY, provider: BOM_NODE_WORKBENCH_PROVIDER, feature: BOM_LIFECYCLE_WORKBENCH_FEATURE, order: 12, icon: LIFECYCLE_FLOW_ICON },
  pbom: { entry: BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY, key: BOM_PBOM_LIBRARY_VIEW_KEY, provider: BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY, feature: BOM_LIFECYCLE_WORKBENCH_FEATURE, order: 34, icon: PBOM_LIBRARY_ICON },
  quotation: { entry: BOM_QUOTATION_REMOTE_ENTRY_KEY, key: BOM_QUOTATION_VIEW_KEY, provider: BOM_QUOTATION_VIEW_PROVIDER_KEY, feature: BOM_COMMERCIAL_FEATURE, order: 36, icon: QUOTATION_ICON }
} as const

function available(context: XpertResolvedViewHostContext, panel: PublicPanel) {
  return isPublicWorkbenchOnly(context) && supportsShowcaseViewHost(context, { publicSummary: true }) &&
    context.capabilities?.features?.includes(panels[panel].feature) === true
}

/** Keep the registered provider and view key. Do not inherit commands or file access from a member manifest. */
export function publicManifests(context: XpertResolvedViewHostContext, slot: string, panel: PublicPanel): XpertExtensionViewManifest[] {
  if (![AGENT_WORKBENCH_MAIN_SLOT, AGENT_WORKBENCH_FIXED_SLOT].some(key => key === slot) || !available(context, panel)) return []
  const { key, entry, provider, order, feature, icon } = panels[panel]
  const title = publicPanelTitles[panel]
  return [{
    key, slot, order, icon, title, hostType: 'agent', refreshable: true, access: { publicVisitor: 'allow' },
    activation: { requiredFeatures: [feature] }, source: { provider, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
    workbench: { fixed: true, openMode: 'on-demand', menu: { enabled: true, label: title, icon, order } },
    view: { type: 'remote_component', runtime: 'react', protocolVersion: 1, component: { isolation: 'iframe', entry }, dataSource: { mode: 'platform' } },
    dataSource: { mode: 'platform', cache: { enabled: false }, querySchema: {
      supportsPagination: true, supportsParameters: true, supportsSearch: true, supportsSelection: true
    } },
    ...(panel === 'documents' ? { fileAccess: { purposes: ['preview' as const] } } : {}),
    actions: []
  }]
}

export function assertPanel(context: XpertResolvedViewHostContext, key: string, panel: PublicPanel) {
  if (!available(context, panel) || key !== panels[panel].key) throw new BadRequestException('public_view_unavailable')
}

export function publicEntry(context: XpertResolvedViewHostContext, key: string, panel: PublicPanel, component: XpertRemoteComponentViewSchema['component']) {
  const { entry } = panels[panel]
  if (!available(context, panel) || key !== panels[panel].key || component.entry !== entry) {
    throw new BadRequestException('public_view_unavailable')
  }
  return loadRemoteComponent(entry, publicPanelTitles[panel].en_US, { publicWorkbenchOnly: true, preview: panel === 'documents' })
}
