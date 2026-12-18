jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: { currentUserId: () => 'admin-auto', currentTenantId: () => 'tenant-auto', getOrganizationId: () => 'org-auto', hasPermission: jest.fn(() => true) },
  ViewExtensionProvider: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: class WorkspaceFilesRuntimeCapability {},
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'XPERT_PLUGIN_CONFIG_RESOLVER',
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Master Data</body></html>')
}))

import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_MATERIAL_PRICE_FEATURE,
  BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES,
  BOM_ONTOLOGY_SYNC_VIEW_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES,
  BOM_SUPER_BOM_FEATURE,
  BOM_SUPER_BOM_MUTATION_TOOL_NAMES
} from '../constants'
import { BomMaterialPriceViewProvider } from './bom-material-price-view.provider'
import { BomOntologySyncViewProvider } from './bom-ontology-sync-view.provider'
import { BomPbomLibraryViewProvider } from './bom-pbom-library-view.provider'
import { BomSuperBomViewProvider } from './bom-super-bom-view.provider'
import { BomMaterialCatalogViewProvider } from './bom-material-catalog-view.provider'
import { BomComponentSubstitutionPolicyViewProvider } from './bom-component-substitution-policy-view.provider'
import { BomLifecycleApplicationManagementViewProvider } from './bom-lifecycle-application-management-view.provider'
import { RequestContext } from '@xpert-ai/plugin-sdk'

const ontologyEnabledResolver = { resolve: () => ({ ontologySystemEnabled: true }) }

describe('master-data View capability gates', () => {
  beforeEach(() => jest.mocked(RequestContext.hasPermission).mockReturnValue(true))

  it.each([BomSuperBomViewProvider, BomPbomLibraryViewProvider, BomMaterialPriceViewProvider, BomOntologySyncViewProvider,
    BomMaterialCatalogViewProvider, BomComponentSubstitutionPolicyViewProvider, BomLifecycleApplicationManagementViewProvider])('denies ordinary users at every implemented entry of %p', async Provider => {
    jest.mocked(RequestContext.hasPermission).mockReturnValue(false)
    const provider = Object.create(Provider.prototype)
    const context = { hostType: 'agent', tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }
    expect(provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)).toEqual([])
    for (const method of ['getViewData', 'executeViewAction', 'executeViewFileAction', 'resolveViewFile', 'getRemoteComponentEntry']) {
      if (typeof provider[method] === 'function') await expect(provider[method](context, 'view', {}, {})).rejects.toThrow('Evolution management permission')
    }
  })

  it.each([
    [new BomOntologySyncViewProvider({} as never, ontologyEnabledResolver as never), BOM_ONTOLOGY_SYNC_FEATURE, BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES],
    [new BomSuperBomViewProvider({} as never, {} as never), BOM_SUPER_BOM_FEATURE, BOM_SUPER_BOM_MUTATION_TOOL_NAMES],
    [new BomPbomLibraryViewProvider({} as never, {} as never, {} as never, {} as never), BOM_PBOM_LIBRARY_FEATURE, BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES],
    [new BomMaterialPriceViewProvider({} as never), BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES]
  ])('activates only on its middleware feature and forwards mutation completions', (provider, feature, toolNames) => {
    const manifest = provider.getViewManifests({ hostType: 'agent' } as never, AGENT_WORKBENCH_FIXED_SLOT)[0]
    expect(manifest.activation?.requiredFeatures).toEqual([feature])
    expect(manifest.hostEvents?.subscriptions?.[0]).toMatchObject({
      event: 'assistant.tool.completed',
      filter: { sources: ['chatkit'], toolNames },
      action: { type: 'forward' }
    })
  })

  it('hides the ontology sync View and fails closed when the ontology system switch is disabled', async () => {
    const provider = new BomOntologySyncViewProvider({} as never, { resolve: () => ({ ontologySystemEnabled: false }) } as never)
    const context = { hostType: 'agent', organizationId: 'organization-a' } as never
    expect(provider.getViewManifests(context, AGENT_WORKBENCH_MAIN_SLOT)).toEqual([])
    expect(provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)).toEqual([])
    await expect(provider.getViewData(context, BOM_ONTOLOGY_SYNC_VIEW_KEY, {} as never)).resolves.toEqual({
      meta: { errorCode: 'data_xpert_disabled' }
    })
  })
})
