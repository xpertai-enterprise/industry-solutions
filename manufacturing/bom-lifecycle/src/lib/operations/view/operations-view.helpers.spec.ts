import { operationsScope, supportsOperationsHost } from './operations-view.helpers'

describe('operations view authorization', () => {
  const expectedAgent = 'Agent_CaseOperationsManager'
  const feature = 'bom_lifecycle.case_operations'
  const base = {
    hostType: 'agent', tenantId: 'tenant-neutral', organizationId: 'org-neutral', userId: 'user-neutral', hostId: 'assistant-neutral',
    hostState: { agent: { key: expectedAgent } }, capabilities: { features: [feature] }
  } as never

  it('requires organization scope, exact primary Agent and the dedicated Feature together', () => {
    expect(supportsOperationsHost(base, expectedAgent, feature)).toBe(true)
    expect(supportsOperationsHost({ ...base, organizationId: undefined } as never, expectedAgent, feature)).toBe(false)
    expect(supportsOperationsHost({ ...base, hostState: { agent: { key: 'Agent_LifecycleOrchestrator' } } } as never, expectedAgent, feature)).toBe(false)
    expect(supportsOperationsHost({ ...base, capabilities: { features: [] } } as never, expectedAgent, feature)).toBe(false)
  })

  it('does not treat a child Agent as the current primary Agent', () => {
    expect(supportsOperationsHost({
      ...base,
      hostState: { agent: { key: 'Agent_LifecycleOrchestrator', availableAgents: [{ key: expectedAgent }] } }
    } as never, expectedAgent, feature)).toBe(false)
  })

  it('builds a current-organization scope and rejects missing organization context', () => {
    expect(operationsScope(base)).toEqual({ tenantId: 'tenant-neutral', organizationId: 'org-neutral', userId: 'user-neutral', xpertId: 'assistant-neutral' })
    expect(() => operationsScope({ ...base, organizationId: undefined } as never)).toThrow('operations_scope_required')
  })
})
