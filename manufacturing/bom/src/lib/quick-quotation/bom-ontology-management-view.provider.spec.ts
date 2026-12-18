import type {
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY,
  BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE
} from '../constants'
import { BomOntologyManagementViewProvider } from './bom-ontology-management-view.provider'
import type { QuickQuotationOntologyClient } from './quick-quotation-ontology.client'

describe('BomOntologyManagementViewProvider', () => {
  const context = {
    hostType: 'agent',
    tenantId: 'tenant-wolong',
    organizationId: 'org-wolong',
    userId: 'admin-1',
    hostId: 'bom-admin-assistant',
    locale: 'zh-Hans'
  } as unknown as XpertResolvedViewHostContext

  it('publishes one admin-scoped ontology management Remote View', () => {
    const provider = createProvider()
    const manifest = provider.getViewManifests(
      context,
      AGENT_WORKBENCH_FIXED_SLOT
    )[0]

    expect(manifest).toMatchObject({
      key: BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
      activation: { requiredFeatures: [BOM_SUPER_BOM_LIBRARY_FEATURE] },
      view: {
        component: { entry: BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY }
      }
    })
    expect(manifest.actions?.map((action) => action.key)).toEqual([
      'refresh',
      'sync_quick_quotation_ontology_definition',
      'export_quick_quotation_ontology_template'
    ])
    expect(manifest.clientCommands?.map((command) => command.key)).toEqual([
      'workbench.file.download'
    ])
  })

  it('loads definition status in the current organization', async () => {
    const getDefinitionStatus = jest.fn().mockResolvedValue({
      apiConfigured: true,
      state: 'current',
      resourceId: 'bom-quick-quotation-ontology',
      semanticVersion: '1.1.1',
      baseIri: 'https://xpert.ai/ontology/bom/quick-quotation/1.1#',
      counts: { entityTypes: 15, relationTypes: 19, actionTypes: 0 }
    })
    const provider = createProvider({ getDefinitionStatus })

    const result = await provider.getViewData(
      context,
      BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
      {} as XpertViewQuery
    )

    expect(getDefinitionStatus).toHaveBeenCalledWith({
      tenantId: 'tenant-wolong',
      organizationId: 'org-wolong',
      userId: 'admin-1'
    })
    expect(result.item).toEqual(expect.objectContaining({ state: 'current' }))
  })

  it('exports portable templates and forwards explicit overwrite confirmation', async () => {
    const syncDefinition = jest.fn().mockResolvedValue({
      changed: false,
      semanticVersion: '1.1.1'
    })
    const provider = createProvider({ syncDefinition })

    const exported = await provider.executeViewAction(
      context,
      BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
      'export_quick_quotation_ontology_template',
      { input: { format: 'turtle' } } as XpertViewActionRequest
    )
    const synced = await provider.executeViewAction(
      context,
      BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
      'sync_quick_quotation_ontology_definition',
      { input: { confirmOverwrite: true } } as XpertViewActionRequest
    )

    expect(exported.success).toBe(true)
    expect(exported.data).toEqual({
      artifact: expect.objectContaining({
        fileName: 'bom-quick-quotation-ontology-1.1.1.ttl',
        mediaType: 'text/turtle'
      })
    })
    expect(syncDefinition).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-wolong' }),
      { confirmOverwrite: true }
    )
    expect(synced.success).toBe(true)
  })
})

function createProvider(
  overrides: Partial<QuickQuotationOntologyClient> = {}
): BomOntologyManagementViewProvider {
  return new BomOntologyManagementViewProvider(
    overrides as QuickQuotationOntologyClient
  )
}
