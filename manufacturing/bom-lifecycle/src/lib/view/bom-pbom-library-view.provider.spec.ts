jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: { currentUserId: () => 'admin-auto', currentTenantId: () => 'tenant-auto', getOrganizationId: () => 'org-auto', hasPermission: jest.fn(() => true) },
  ViewExtensionProvider: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: class WorkspaceFilesRuntimeCapability {},
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>PBOM Library</body></html>')
}))

import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { BomPbomLibraryViewProvider } from './bom-pbom-library-view.provider'
import { AGENT_WORKBENCH_FIXED_SLOT, BOM_PBOM_LIBRARY_FEATURE, BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES } from '../constants'

describe('BomPbomLibraryViewProvider', () => {
  it('allows the remote PBOM library to open related business pages', () => {
    const provider = new BomPbomLibraryViewProvider(
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    const manifests = provider.getViewManifests({ hostType: 'agent' } as never, AGENT_WORKBENCH_FIXED_SLOT)

    expect(manifests[0].clientCommands).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: WORKBENCH_NAVIGATION_OPEN_COMMAND })
    ]))
    expect(manifests[0].activation?.requiredFeatures).toEqual([BOM_PBOM_LIBRARY_FEATURE])
    expect(manifests[0].hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual(BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES)
    expect(manifests[0].actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'preview_pbom_super_bom_rebind' }),
      expect.objectContaining({ key: 'rebind_pbom_super_bom_version' }),
      expect.objectContaining({ key: 'add_pbom_feature', inputSchema: expect.objectContaining({ required: ['rootId', 'expectedRevision', 'featureKey', 'value'] }) })
    ]))
  })

  it('previews a governed Super BOM version change without refreshing the View', async () => {
    const previewSuperBomRebind = jest.fn(async () => ({ canCommit: true, disposition: 'create_new_revision' }))
    const provider = new BomPbomLibraryViewProvider(
      { previewSuperBomRebind } as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await provider.executeViewAction(
      { hostType: 'agent', tenantId: 'tenant-1', organizationId: 'org-1' } as never,
      'bom_lifecycle_pbom_library',
      'preview_pbom_super_bom_rebind',
      { input: { rootId: '11111111-1111-4111-8111-111111111111', targetSuperBomVersionId: '22222222-2222-4222-8222-222222222222' } } as never
    )

    expect(previewSuperBomRebind).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222'
    )
    expect(result).toMatchObject({ success: true, refresh: false, data: { canCommit: true } })
  })
})

describe('PBOM overview query', () => {
  it('forwards organization scope and filter/pagination to the aggregate service', async () => {
    const overview = jest.fn(async () => ({ summary: { roots: 240 }, items: [], total: 0 }))
    const provider = new BomPbomLibraryViewProvider({ overview } as never, {} as never, {} as never, {} as never)
    const result = await provider.getViewData(
      { hostType: 'agent', tenantId: 'tenant-1', organizationId: 'org-1' } as never,
      'bom_lifecycle_pbom_library',
      { page: 2, pageSize: 10, parameters: { table: 'overview', productFamily: '汽车电动机', sourceSystem: 'ERP', missingOnly: 'true' } }
    )
    expect(overview).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }), {
      page: 2, pageSize: 10, productFamily: '汽车电动机', sourceSystem: 'ERP', missingOnly: true
    })
    expect(result).toMatchObject({ item: { summary: { roots: 240 } }, meta: { table: 'overview' } })
  })
})

it('previews scoped drafts without adding them to the effective library and resolves completed drafts', async () => {
  const draft = {id:'AUTO-DRAFT',name:'汽车驱动电机',itemNumber:'AUTO-001',revision:2,sourceRevision:'DOC-1', nodes:[{nodeKey:'R'},{nodeKey:'R/M',parentNodeKey:'R'}],features:[{featureKey:'grade',value:'A'},{nodeKey:'R/M',featureKey:'grade',value:'B'}],issues:[]}
  const findOneByOrFail = jest.fn().mockResolvedValue(draft)
  const get = jest.fn().mockResolvedValue({root:{id:'AUTO-ROOT'}})
  const provider = new BomPbomLibraryViewProvider({get} as never,{} as never,{} as never,{} as never,undefined,{dataSource:{getRepository:()=>({findOneByOrFail})}} as never)
  const context = {hostType:'agent',tenantId:'tenant-1',organizationId:'org-1'} as never
  const query = {parameters:{table:'document_draft',draftId:'AUTO-DRAFT'}}
  const result = await provider.getViewData(context,'bom_lifecycle_pbom_library',query)
  expect(findOneByOrFail).toHaveBeenCalledWith(expect.objectContaining({id:'AUTO-DRAFT',tenantId:'tenant-1',organizationId:'org-1'}))
  expect(result).toMatchObject({item:{root:{id:'draft:AUTO-DRAFT',status:'draft'},nodes:[{level:0},{level:1}],features:[{normalizedValue:'A'}],nodeFeatures:[{normalizedValue:'B'}]}})
  findOneByOrFail.mockResolvedValue({...draft,resultRootId:'AUTO-ROOT'})
  expect(await provider.getViewData(context,'bom_lifecycle_pbom_library',query)).toEqual({item:{root:{id:'AUTO-ROOT'}}})
  await expect(provider.getViewData(context,'bom_lifecycle_pbom_library',{parameters:{table:'document_draft'}})).rejects.toThrow('草稿 ID')
})

describe('PBOM references from a business workbench', () => {
  const context = { hostType: 'agent', tenantId: 'tenant-1', organizationId: 'org-1', capabilities: { features: ['bom_lifecycle.workbench'] } }
  it('exposes the same library as read-only and loads the exact scoped revision', async () => {
    const get = jest.fn(async (_scope, id) => ({ root: { id, itemNumber: 'AUTO-MOTOR-001', revision: 3, version: 'TEST-1' } }))
    const provider = new BomPbomLibraryViewProvider({ get } as never, {} as never, {} as never, {} as never)
    const manifest = provider.getViewManifests(context as never, AGENT_WORKBENCH_FIXED_SLOT)[0]
    expect(manifest.activation?.requiredFeatures).toEqual(['bom_lifecycle.workbench'])
    expect(manifest.actions?.map(a => a.key)).toEqual(['refresh'])
    const result = await provider.getViewData(context as never, manifest.key, { parameters: { table: 'detail', rootId: 'auto-revision-3' } })
    expect(result).toMatchObject({ meta: { readOnly: true }, item: { root: { id: 'auto-revision-3', revision: 3, version: 'TEST-1' } } })
    expect(get).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }), 'auto-revision-3')
  })
  it('rejects forged mutation and file requests without reaching maintenance services', async () => {
    const saveFeatures = jest.fn(), importWorkbook = jest.fn()
    const provider = new BomPbomLibraryViewProvider({ saveFeatures } as never, { importWorkbook } as never, {} as never, {} as never)
    expect(await provider.executeViewAction(context as never, 'bom_lifecycle_pbom_library', 'save_pbom_object_features', { input: {} } as never)).toMatchObject({ success: false })
    expect(await provider.executeViewFileAction(context as never, 'bom_lifecycle_pbom_library', 'import_pbom_workbook', {} as never, {} as never)).toMatchObject({ success: false })
    expect(saveFeatures).not.toHaveBeenCalled(); expect(importWorkbook).not.toHaveBeenCalled()
  })
  it('retains the maintenance manifest when the host has its own PBOM capability', () => {
    const provider = new BomPbomLibraryViewProvider({} as never, {} as never, {} as never, {} as never)
    const manifest = provider.getViewManifests({ ...context, capabilities: { features: [...context.capabilities.features, BOM_PBOM_LIBRARY_FEATURE] } } as never, AGENT_WORKBENCH_FIXED_SLOT)[0]
    expect(manifest.activation?.requiredFeatures).toEqual([BOM_PBOM_LIBRARY_FEATURE])
    expect(manifest.actions).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'save_pbom_object_features' })]))
  })
})
