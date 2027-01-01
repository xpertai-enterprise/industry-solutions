import { BomNodeWorkbenchViewProvider } from './bom-node-workbench-view.provider'
import { BOM_NODE_WORKBENCH_KEY, BOM_NODE_WORKBENCH_ENTRY } from './bom-node-workbench.constants'
import { BOM_LIFECYCLE_FLOW_VIEW_KEY } from '../constants'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { supportsShowcaseViewHost } from './public-visitor-context'

it('exposes an independent entry while preserving the governed data, action and file boundaries', async () => {
  const domain = { supports: jest.fn().mockReturnValue(true), getViewManifests: jest.fn().mockReturnValue([{ key: BOM_LIFECYCLE_FLOW_VIEW_KEY, activation: { requiredFeatures: ['bom_lifecycle.workbench'] }, capabilities: { actions: ['read'] } }]),
    getViewData: jest.fn().mockResolvedValue({ items: [] }), executeViewAction: jest.fn().mockResolvedValue({ success: false, message: 'Permission denied' }), executeViewFileAction: jest.fn().mockResolvedValue({ success: false }) }
  const provider = new BomNodeWorkbenchViewProvider(domain)
  const context: XpertResolvedViewHostContext = { hostType: 'agent', hostId: 'assistant', tenantId: 'tenant', organizationId: 'org', userId: 'viewer' }
  const manifest = provider.getViewManifests(context, 'agent.workbench.main')[0]
  expect(manifest).toMatchObject({ key: BOM_NODE_WORKBENCH_KEY, activation: { requiredFeatures: ['bom_lifecycle.workbench'] }, view: { component: { entry: BOM_NODE_WORKBENCH_ENTRY } }, workbench: { openMode: 'on-demand' } })
  const query = { parameters: { caseId: 'case', table: 'flow_case' } }
  await provider.getViewData(context, BOM_NODE_WORKBENCH_KEY, query)
  expect(domain.getViewData).toHaveBeenCalledWith(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, query)
  const request = { input: { caseId: 'case' } }
  await expect(provider.executeViewAction(context, BOM_NODE_WORKBENCH_KEY, 'bind_master_data_context', request)).resolves.toMatchObject({ success: false })
  expect(domain.executeViewAction).toHaveBeenCalledWith(context, BOM_LIFECYCLE_FLOW_VIEW_KEY, 'bind_master_data_context', request)
  expect(() => provider.getViewData(context, 'foreign', query)).toThrow('Unsupported')
})

it('cannot re-expose the flow provider through its alternate entry on public summary links', () => {
  const domain = {
    supports: supportsShowcaseViewHost, getViewManifests: jest.fn(), getViewData: jest.fn(),
    executeViewAction: jest.fn(), executeViewFileAction: jest.fn()
  }
  const provider = new BomNodeWorkbenchViewProvider(domain)
  const context: XpertResolvedViewHostContext = {
    hostType: 'agent', hostId: 'assistant', tenantId: 'tenant', organizationId: 'org', userId: 'viewer',
    hostState: { restricted: true, publicProjectId: 'project', publicWorkbenchOnly: true }
  }
  expect(provider.supports(context)).toBe(false)
  expect(provider.getViewManifests(context, 'agent.workbench.main')).toEqual([])
  expect(() => provider.getViewData(context, BOM_NODE_WORKBENCH_KEY, {})).toThrow('Unsupported')
  expect(() => provider.executeViewAction(context, BOM_NODE_WORKBENCH_KEY, 'refresh', { input: {} })).toThrow('Unsupported')
  expect(domain.getViewManifests).not.toHaveBeenCalled()
  expect(domain.getViewData).not.toHaveBeenCalled()
  expect(domain.executeViewAction).not.toHaveBeenCalled()
})
