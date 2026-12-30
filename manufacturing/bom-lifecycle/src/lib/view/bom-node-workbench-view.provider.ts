import { isPublicWorkbenchOnly } from './public-visitor-context'
import { assertPanel, publicEntry, publicManifests } from './public-workbench'
import { CaseProjectService } from '../application/core/case-project/case-project.service'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { XpertResolvedViewHostContext, XpertViewQuery, XpertViewActionRequest,
  XpertRemoteComponentViewSchema, XpertExtensionViewManifest } from '@xpert-ai/contracts'
import { ViewExtensionProvider, renderRemoteReactIframeHtml, type IXpertViewExtensionProvider, type XpertViewFileActionFile, type XpertViewProviderRuntime } from '@xpert-ai/plugin-sdk'
import { BomLifecycleFlowViewProvider } from './bom-lifecycle-flow-view.provider'
import { BOM_LIFECYCLE_FLOW_VIEW_KEY, BOM_LIFECYCLE_PLUGIN_NAME } from '../constants'
import { BOM_NODE_WORKBENCH_KEY, BOM_NODE_WORKBENCH_PROVIDER, BOM_NODE_WORKBENCH_ENTRY } from './bom-node-workbench.constants'

/** Same governed domain operations, independent entry without the legacy swimlane canvas. */
@Injectable()
@ViewExtensionProvider(BOM_NODE_WORKBENCH_PROVIDER)
export class BomNodeWorkbenchViewProvider implements IXpertViewExtensionProvider {
  constructor(@Inject(BomLifecycleFlowViewProvider) private readonly flow: Pick<BomLifecycleFlowViewProvider,
    'supports' | 'getViewManifests' | 'getViewData' | 'executeViewAction' | 'executeViewFileAction'>,
    @Optional() private readonly caseProjects?: CaseProjectService) {}
  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' && this.flow.supports(context) }
  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!this.supports(context)) return []
    if (isPublicWorkbenchOnly(context)) return publicManifests(context, slot, 'nodes')
    return this.flow.getViewManifests(context, slot).map(manifest => ({ ...manifest,
      key: BOM_NODE_WORKBENCH_KEY, title: { en_US: 'BOM workspaces', zh_Hans: 'BOM 业务工作台' },
      description: { en_US: 'Case creation, master data and node workspaces for Project pipelines.', zh_Hans: '项目流水线的场景创建、主数据与节点工作台。' },
      workbench: { openMode: 'on-demand' as const, menu: { enabled: true, order: 12 } },
      source: { provider: BOM_NODE_WORKBENCH_PROVIDER, plugin: BOM_LIFECYCLE_PLUGIN_NAME },
      view: { type: 'remote_component' as const, runtime: 'react' as const, protocolVersion: 1,
        component: { isolation: 'iframe' as const, entry: BOM_NODE_WORKBENCH_ENTRY }, dataSource: { mode: 'platform' as const } }
    }))
  }
  getViewData(context: XpertResolvedViewHostContext, viewKey: string, query: XpertViewQuery, runtime?: XpertViewProviderRuntime) {
    this.assertView(context, viewKey)
    if (isPublicWorkbenchOnly(context)) assertPanel(context, viewKey, 'nodes')
    return runtime !== undefined
      ? this.flow.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, query, runtime)
      : this.flow.getViewData(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, query)
  }
  executeViewAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest) {
    this.assertView(context, viewKey)
    return this.flow.executeViewAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, actionKey, request)
  }
  executeViewFileAction(context: XpertResolvedViewHostContext, viewKey: string, actionKey: string, request: XpertViewActionRequest, file: XpertViewFileActionFile) {
    this.assertView(context, viewKey)
    return this.flow.executeViewFileAction(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, actionKey, request, file)
  }
  async getRemoteComponentEntry(context: XpertResolvedViewHostContext, viewKey: string, component: XpertRemoteComponentViewSchema['component']) {
    this.assertView(context, viewKey)
    if (isPublicWorkbenchOnly(context)) return publicEntry(context, viewKey, 'nodes', component)
    if (component.entry !== BOM_NODE_WORKBENCH_ENTRY) throw new Error('Unsupported BOM workspace component')
    const root = join(__dirname, '..', 'remote-components', BOM_NODE_WORKBENCH_ENTRY)
    const require = createRequire(__filename)
    const [appScript, appCss, reactUmd, reactDomUmd] = await Promise.all([
      readFile(join(root, 'app.js'), 'utf8'), readFile(join(root, 'app.css'), 'utf8'),
      readFile(join(dirname(require.resolve('react/package.json')), 'umd/react.production.min.js'), 'utf8'),
      readFile(join(dirname(require.resolve('react-dom/package.json')), 'umd/react-dom.production.min.js'), 'utf8')
    ])
    return { html: renderRemoteReactIframeHtml({ title: 'BOM workspaces', lang: 'zh-Hans', appScript, appCss, reactUmd, reactDomUmd }), contentType: 'text/html; charset=utf-8' as const }
  }
  private assertView(context: XpertResolvedViewHostContext, key: string) {
    if (key !== BOM_NODE_WORKBENCH_KEY || !this.supports(context)) throw new Error('Unsupported BOM workspace view')
  }
}
