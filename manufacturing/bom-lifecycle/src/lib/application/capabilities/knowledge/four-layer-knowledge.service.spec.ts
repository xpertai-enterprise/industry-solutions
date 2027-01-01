jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  KnowledgebaseRuntimeCapability: { key: 'platform.knowledgebase' },
  KnowledgebaseProvisioningRuntimeCapability: { key: 'platform.knowledgebase.provisioning' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN')
}))

import { BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME } from '../../../constants'
import { FourLayerKnowledgeService } from './four-layer-knowledge.service'

const middlewareProviders = [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME]

describe('FourLayerKnowledgeService', () => {
  it('preserves existing KB configuration and connections and continues after one missing layer fails', async () => {
    const existing = { id: 'kb-source', key: 'source', name: 'Automotive source', description: 'User parser settings', documentNum: 2, chunkNum: 8 }
    const provisioning = {
      ensure: jest.fn(async ({ knowledgebases }: { knowledgebases: Array<{ key: string }> }) => {
        const key = knowledgebases[0].key
        if (key === 'domain') throw new Error('Domain creation denied')
        return { knowledgebases: [{ ...existing, id: `kb-${key}`, key, operation: 'created' }] }
      }),
      connectAgent: jest.fn(async ({ knowledgebaseIds }: { knowledgebaseIds: string[] }) => ({ knowledgebaseIds }))
    }
    const service = new FourLayerKnowledgeService({ require: (capability: { key: string }) =>
      capability.key === 'platform.knowledgebase' ? { list: async () => [existing] } : provisioning } as never)
    const result = await service.initialize({ middlewareProviders, workspaceId: 'workspace-auto', xpertId: 'xpert-auto', agentKey: 'Agent_BomEngineer', connectedKnowledgebaseIds: ['kb-source'] })
    expect(provisioning.ensure.mock.calls.flatMap(([input]) => input.knowledgebases.map(item => item.key))).toEqual(['requirement', 'domain', 'experience'])
    expect(provisioning.connectAgent).toHaveBeenCalledWith(expect.objectContaining({ knowledgebaseIds: ['kb-requirement', 'kb-experience'] }))
    expect(provisioning.connectAgent.mock.calls[0][0]).not.toHaveProperty('retrievals.kb-source')
    expect(result).toMatchObject({ state: 'partial', provisionedCount: 3, connectedCount: 3 })
    expect(result.layers.find(item => item.key === 'domain')?.error).toBe('Domain creation denied')
    expect(result.layers.find(item => item.key === 'source')).toMatchObject({ name: 'Automotive source', documentNum: 2, connected: true })
  })

  it('does no writes for ready knowledgebases', async () => {
    const layers = ['source', 'requirement', 'domain', 'experience'].map(key => ({ id: `kb-${key}`, key, name: key }))
    const provisioning = { ensure: jest.fn(), connectAgent: jest.fn() }
    const service = new FourLayerKnowledgeService({ require: (capability: { key: string }) =>
      capability.key === 'platform.knowledgebase' ? { list: async () => layers } : provisioning } as never)
    expect((await service.initialize({ middlewareProviders, workspaceId: 'workspace-auto', xpertId: 'xpert-auto', agentKey: 'Agent_BomEngineer', connectedKnowledgebaseIds: layers.map(item => item.id) })).state).toBe('ready')
    expect(provisioning.ensure).not.toHaveBeenCalled()
    expect(provisioning.connectAgent).not.toHaveBeenCalled()
  })
  it('provisions missing layers without taking ownership of Agent retrieval settings', async () => {
    const knowledgebases = ['source', 'requirement', 'domain', 'experience'].map((key) => ({
      id: `kb-${key}`,
      key,
      name: `KB ${key}`,
      description: '',
      operation: 'created' as const,
      documentNum: 0,
      chunkNum: 0
    }))
    const provisioning = {
      ensure: jest.fn(async (input: { knowledgebases: Array<{ key: string }> }) => ({ namespace: 'bom_lifecycle_four_layer', workspaceId: 'workspace-1', knowledgebases: knowledgebases.filter(item => input.knowledgebases.some(spec => spec.key === item.key)) })),
      connectAgent: jest.fn(async () => ({
        xpertId: 'xpert-1', agentKey: 'Agent_LifecycleOrchestrator',
        knowledgebaseIds: knowledgebases.map((item) => item.id), addedKnowledgebaseIds: knowledgebases.map((item) => item.id)
      }))
    }
    const service = new FourLayerKnowledgeService({ require: jest.fn((capability: { key: string }) => capability.key === 'platform.knowledgebase' ? { list: jest.fn(async () => []) } : provisioning) } as never)

    await service.initialize({ middlewareProviders,
      workspaceId: 'workspace-1',
      xpertId: 'xpert-1',
      agentKey: 'Agent_LifecycleOrchestrator',
      connectedKnowledgebaseIds: []
    })

    expect(provisioning.ensure).toHaveBeenCalledWith(expect.objectContaining({
      inheritEmbeddingModel: true,
      knowledgebases: expect.arrayContaining([
        expect.objectContaining({ key: 'domain', graphRag: { enabled: true } })
      ])
    }))
    const requestedSpecs = provisioning.ensure.mock.calls.flatMap(([input]) => input.knowledgebases)
    expect(requestedSpecs).toHaveLength(4)
    for (const spec of requestedSpecs.filter((item) => item.key !== 'domain')) {
      expect(spec).not.toHaveProperty('graphRag')
    }

    const input = provisioning.connectAgent.mock.calls[0]?.[0]
    expect(input).not.toHaveProperty('retrievals')
  })

  it('repairs a missing Agent connection without reprovisioning managed knowledgebases', async () => {
    const knowledgebases = ['source', 'requirement', 'domain', 'experience'].map((key) => ({
      id: `kb-${key}`,
      key,
      name: `KB ${key}`,
      description: '',
      documentNum: 0,
      chunkNum: 0
    }))
    const knowledgebaseApi = { list: jest.fn(async () => knowledgebases) }
    const provisioning = {
      ensure: jest.fn(),
      connectAgent: jest.fn(async () => ({
        xpertId: 'xpert-1', agentKey: 'Agent_LifecycleOrchestrator',
        knowledgebaseIds: knowledgebases.map((item) => item.id),
        addedKnowledgebaseIds: knowledgebases.map((item) => item.id)
      }))
    }
    const service = new FourLayerKnowledgeService({
      require: jest.fn((capability: { key?: string } | string) =>
        typeof capability === 'object' && capability.key === 'platform.knowledgebase'
          ? knowledgebaseApi
          : provisioning)
    } as never)

    const status = await service.ensureAgentConnected({ middlewareProviders,
      workspaceId: 'workspace-1',
      xpertId: 'xpert-1',
      agentKey: 'Agent_LifecycleOrchestrator',
      connectedKnowledgebaseIds: []
    })

    expect(provisioning.ensure).not.toHaveBeenCalled()
    expect(provisioning.connectAgent).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: 'workspace-1',
      xpertId: 'xpert-1',
      agentKey: 'Agent_LifecycleOrchestrator',
      knowledgebaseIds: knowledgebases.map((item) => item.id)
    }))
    expect(status.state).toBe('ready')
    expect(status.connectedCount).toBe(4)
  })
})

it.each([false, true])('preserves host retrieval settings with stale caller IDs; missing layer=%s', async missingLayer => {
  const allLayers = ['source', 'requirement', 'domain', 'experience'].map(key => ({
    id: `kb-${key}`, key, name: `Automotive ${key}`, description: `[xpert-managed:bom_lifecycle_four_layer;workspace:workspace-auto;key:${key}]`
  }))
  const customPolicy = {
    mode: 'hybrid', allowAgentFilter: true,
    fixedFilter: { kind: 'condition', field: 'metadata.customerCode', operator: 'eq', value: { kind: 'literal', value: 'CUST-001' } },
    graph: { maxDepth: 3, maxNodes: 24 }, topK: 7, score: 0.7
  }
  let hostRetrievals = { 'kb-source': customPolicy, 'kb-domain': { mode: 'graph', graph: { maxDepth: 2, maxNodes: 12 } } }
  const before = structuredClone(hostRetrievals)
  const hostIds = new Set(['kb-source', 'kb-domain', 'ordinary-library'])
  const provisioning = {
    ensure: jest.fn(async () => ({ knowledgebases: [allLayers[3]] })),
    // Matches ConnectAgentKnowledgebasesHandler: merge supplied retrieval entries into the current settings.
    connectAgent: jest.fn(async (input: { knowledgebaseIds: string[]; retrievals?: Record<string, unknown> }) => {
      hostRetrievals = { ...hostRetrievals, ...input.retrievals }
      input.knowledgebaseIds.forEach(id => hostIds.add(id))
      return { knowledgebaseIds: [...hostIds] }
    })
  }
  const service = new FourLayerKnowledgeService({ require: (capability: { key: string }) => capability.key === 'platform.knowledgebase'
    ? { list: async () => missingLayer ? allLayers.slice(0, 3) : allLayers } : provisioning } as never)
  const status = await service.initialize({ workspaceId: 'workspace-auto', xpertId: 'xpert-auto', agentKey: 'Agent_BomEngineer', middlewareProviders,
    connectedKnowledgebaseIds: [] })
  expect(status).toMatchObject({ state: 'ready', connectionGuardReady: true, connectedCount: 4 })
  expect(hostRetrievals).toEqual(before)
  expect(hostRetrievals['kb-source']).toBe(customPolicy)
  expect(hostIds.has('ordinary-library')).toBe(true)
  expect(provisioning.connectAgent.mock.calls[0][0]).not.toHaveProperty('retrievals')
  expect(provisioning.ensure).toHaveBeenCalledTimes(missingLayer ? 1 : 0)
})

it.each([{ providers: [] }, { providers: ['custom_middleware'] }])('does not initialize or connect an Agent without a guarded provider: %j', async ({ providers }) => {
  const layers = ['source', 'requirement', 'domain', 'experience'].map(key => ({ id: `kb-${key}`, key, name: `Automotive ${key}` }))
  const provisioning = { ensure: jest.fn(), connectAgent: jest.fn() }
  const service = new FourLayerKnowledgeService({ require: (capability: { key: string }) => capability.key === 'platform.knowledgebase'
    ? { list: async () => layers } : provisioning } as never)
  const status = await service.initialize({ workspaceId: 'workspace-auto', xpertId: 'xpert-auto', agentKey: 'Custom_Agent', middlewareProviders: providers,
    connectedKnowledgebaseIds: layers.map(layer => layer.id) })
  expect(status).toMatchObject({ state: 'partial', connectionGuardReady: false })
  expect(status.layers.every(layer => layer.error?.startsWith('knowledge_guard_required:'))).toBe(true)
  expect(provisioning.ensure).not.toHaveBeenCalled()
  expect(provisioning.connectAgent).not.toHaveBeenCalled()
})

describe('FourLayerKnowledgeService.getStatus with guard inspection', () => {
  it('returns not_initialized with connectionGuardReady=true without requesting provisioning capability', async () => {
    const requireCapability = jest.fn((capability: { key: string }) => {
      if (capability.key === 'platform.knowledgebase') return { list: jest.fn(async () => []) }
      throw new Error('403 Forbidden: provisioning capability is unavailable in ReadData')
    })
    const service = new FourLayerKnowledgeService({ require: requireCapability } as never)

    const status = await service.getStatus('workspace-auto', ['kb-source'], middlewareProviders)

    expect(status).toMatchObject({
      state: 'not_initialized',
      connectionGuardReady: true,
      workspaceId: 'workspace-auto',
      provisionedCount: 0,
      connectedCount: 0
    })
    expect(status.layers).toHaveLength(4)
    expect(status.layers.every((layer) => !layer.error)).toBe(true)
    expect(requireCapability).toHaveBeenCalledTimes(1)
    expect(requireCapability).toHaveBeenCalledWith({ key: 'platform.knowledgebase' })
  })

  it.each([{ providers: [] }, { providers: ['custom_middleware'] }])(
    'reports partial with connectionGuardReady=false for unguarded providers %j without requesting provisioning capability',
    async ({ providers }) => {
      const layers = ['source', 'requirement', 'domain', 'experience'].map((key) => ({
        id: `kb-${key}`,
        key,
        name: `Automotive ${key}`
      }))
      const requireCapability = jest.fn((capability: { key: string }) => {
        if (capability.key === 'platform.knowledgebase') return { list: jest.fn(async () => layers) }
        throw new Error('403 Forbidden: provisioning capability is unavailable in ReadData')
      })
      const service = new FourLayerKnowledgeService({ require: requireCapability } as never)

      const status = await service.getStatus('workspace-auto', layers.map((layer) => layer.id), providers)

      expect(status).toMatchObject({ state: 'partial', connectionGuardReady: false })
      expect(status.layers.every((layer) => layer.error?.startsWith('knowledge_guard_required:'))).toBe(true)
      expect(requireCapability).toHaveBeenCalledTimes(1)
      expect(requireCapability).toHaveBeenCalledWith({ key: 'platform.knowledgebase' })
    }
  )
})
