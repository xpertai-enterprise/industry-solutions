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

describe('PBOM package import action', () => {
  const versionId = '22222222-2222-4222-8222-222222222222'
  const requestId = '11111111-1111-4111-8111-111111111111'
  const pkg = {
    format: 'pbom-object-features' as const,
    schemaVersion: 2 as const,
    binding: { versionId: '33333333-3333-4333-8333-333333333333', contentHash: 'legacy-hash' },
    root: {
      rootExternalKey: 'AUTO-MOTOR-1',
      itemNumber: 'AUTO-MOTOR-1',
      name: '汽车电动机 1',
      version: '1',
      productFamily: 'AUTO',
      sourceType: 'upload' as const,
      sourceSystem: 'workbook'
    },
    nodes: [{ nodeKey: 'root', level: 0, sortIndex: 0, itemNumber: 'AUTO-MOTOR-1', name: '汽车电动机', quantity: 1, unit: 'EA', attributes: {} }],
    features: [],
    candidates: []
  }

  it('forwards targetSuperBomVersionId and returns importedRootIds without synchronous domain indexing', async () => {
    const importObjectPackage = jest.fn(async () => ({ roots: [{ id: 'root-a' }, { id: 'root-b' }], replayed: false }))
    const indexLibrary = jest.fn(async () => ({ indexedRootCount: 2, unchangedCount: 0, warnings: [] }))
    const getStatus = jest.fn(async () => ({ layers: [{ key: 'domain', connected: true, knowledgebaseId: 'kb-domain' }] }))
    const provider = new BomPbomLibraryViewProvider(
      { importObjectPackage } as never,
      {} as never,
      { indexLibrary } as never,
      { getStatus } as never
    )

    const result = await provider.executeViewAction(
      {
        hostType: 'agent',
        hostId: 'xpert-1',
        workspaceId: 'ws-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        hostState: { agent: { key: 'Agent_BaseDataAdministrator', connections: [{ type: 'knowledgebase', id: 'kb-domain' }] } }
      } as never,
      'bom_lifecycle_pbom_library',
      'import_pbom_object_package',
      { input: { requestId, targetSuperBomVersionId: versionId, package: pkg } } as never
    )

    expect(importObjectPackage).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      { requestId, targetSuperBomVersionId: versionId, package: pkg }
    )
    expect(indexLibrary).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      success: true,
      refresh: true,
      data: { roots: [{ id: 'root-a' }, { id: 'root-b' }], importedRootIds: ['root-a', 'root-b'] }
    })
  })

  it('returns localized errors when package import fails and handles batch/default domain indexing options', async () => {
    const importObjectPackage = jest.fn(async () => { throw new Error('所选超级 BOM 版本不存在或未发布') })
    const indexLibrary = jest.fn(async () => ({ indexedRootCount: 2, unchangedCount: 0, warnings: [] }))
    const getStatus = jest.fn(async () => ({ layers: [{ key: 'domain', connected: true, knowledgebaseId: 'kb-domain' }] }))
    const provider = new BomPbomLibraryViewProvider(
      { importObjectPackage } as never,
      {} as never,
      { indexLibrary } as never,
      { getStatus } as never
    )
    const context = {
      hostType: 'agent',
      hostId: 'xpert-1',
      workspaceId: 'ws-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      hostState: { agent: { key: 'Agent_BaseDataAdministrator', connections: [{ type: 'knowledgebase', id: 'kb-domain' }] } }
    } as never

    const failed = await provider.executeViewAction(context, 'bom_lifecycle_pbom_library', 'import_pbom_object_package', {
      input: { requestId, targetSuperBomVersionId: versionId, package: pkg }
    } as never)
    expect(failed).toEqual({
      success: false,
      message: { en_US: '所选超级 BOM 版本不存在或未发布', zh_Hans: '所选超级 BOM 版本不存在或未发布' }
    })

    const rootIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
    const batchIndex = await provider.executeViewAction(context, 'bom_lifecycle_pbom_library', 'index_pbom_domain_knowledge', {
      input: { rootIds, force: false }
    } as never)
    expect(batchIndex).toMatchObject({ success: true, data: { projectionIndex: { indexedRootCount: 2 } } })
    expect(indexLibrary).toHaveBeenLastCalledWith(expect.objectContaining({ rootIds, force: false }))

    const fullRebuild = await provider.executeViewAction(context, 'bom_lifecycle_pbom_library', 'index_pbom_domain_knowledge', {
      input: {}
    } as never)
    expect(fullRebuild).toMatchObject({ success: true, data: { projectionIndex: { indexedRootCount: 2 } } })
    expect(indexLibrary).toHaveBeenLastCalledWith(expect.objectContaining({ rootIds: undefined, force: true }))
  })
})
