import type { XpertResolvedViewHostContext, XpertViewQuery } from '@xpert-ai/contracts'
import { BOM_MATERIAL_GOVERNANCE_VIEW_KEY } from '../../constants'
import { MaterialGovernanceViewProvider } from './material-governance-view.provider'

describe('MaterialGovernanceViewProvider', () => {
  it('publishes the fresh-system baseline before reading the governance workbench', async () => {
    const getWorkbench = jest.fn().mockResolvedValue({
      ontology: { version: '1.0.0' },
      ontologyProposals: [],
      importReviews: []
    })
    const ensureBaseline = jest.fn().mockResolvedValue({ version: '1.0.0' })
    const provider = new MaterialGovernanceViewProvider(
      { getWorkbench } as never,
      { ensureBaseline } as never,
      {} as never,
      {} as never,
      {} as never
    )
    const context = {
      hostType: 'agent',
      hostId: 'agent-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1'
    } as XpertResolvedViewHostContext

    const result = await provider.getViewData(
      context,
      BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
      {} as XpertViewQuery
    )

    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
    expect(ensureBaseline).toHaveBeenCalledWith(scope)
    expect(getWorkbench).toHaveBeenCalledWith(scope)
    expect(ensureBaseline.mock.invocationCallOrder[0]).toBeLessThan(getWorkbench.mock.invocationCallOrder[0])
    expect(result.summary).toEqual({
      ontologyVersion: '1.0.0',
      pendingImportBatches: 0,
      pendingSourceRecords: 0
    })
  })
})
