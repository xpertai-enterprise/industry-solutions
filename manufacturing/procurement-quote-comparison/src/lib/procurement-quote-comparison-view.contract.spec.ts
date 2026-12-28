import { describe, expect, it } from 'vitest'
import { ProcurementQuoteComparisonViewProvider } from './procurement-quote-comparison-view.provider.js'
import { AGENT_WORKBENCH_SLOT, PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY } from './constants.js'

const context = (runtimeScope?: { projectId?: string }) => ({
  tenantId: 'tenant-1',
  organizationId: 'organization-1',
  userId: 'user-1',
  hostType: 'agent' as const,
  hostId: 'assistant-1',
  ...(runtimeScope ? { runtimeScope } : {}),
  slots: [{ key: AGENT_WORKBENCH_SLOT, mode: 'sections' as const }]
})

describe('Procurement Assistant Workbench contract', () => {
  it('publishes the Procurement view only in the Assistant Workbench slot', () => {
    const provider = new ProcurementQuoteComparisonViewProvider({} as never)

    const workbench = provider.getViewManifests(context(), AGENT_WORKBENCH_SLOT)
    const project = provider.getViewManifests(
      { ...context(), hostType: 'project' as const, hostId: 'project-1' },
      AGENT_WORKBENCH_SLOT
    )

    expect(workbench).toHaveLength(1)
    expect(workbench[0]).toMatchObject({
      key: PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY,
      hostType: 'agent',
      slot: AGENT_WORKBENCH_SLOT,
      workbench: { menu: { enabled: true } }
    })
    expect(project).toEqual([])
  })

  it('keeps projectId as Assistant Workbench runtime context', () => {
    const provider = new ProcurementQuoteComparisonViewProvider({
      getWorkbenchData: async () => ({ items: [], total: 0, summary: {} })
    } as never)
    expect(provider.supports(context({ projectId: 'project-1' }))).toBe(true)
    expect(provider.supports({ ...context({ projectId: 'project-1' }), hostType: 'project' as const })).toBe(false)
  })
})
