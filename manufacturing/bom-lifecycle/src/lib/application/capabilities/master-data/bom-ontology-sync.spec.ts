jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'XPERT_PLUGIN_CONFIG_RESOLVER',
  RequestContext: { currentToken: () => undefined, currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { BomOntologySyncService } from './bom-ontology-sync.service'
import { DataXpertOntologyClient } from '../../../infrastructure/data-xpert-ontology.client'
import type { LifecycleScope } from '../../../domain/types'

const scope = { tenantId: 'tenant-1', organizationId: 'org-1' } as LifecycleScope

function resolver(config: Record<string, unknown>) {
  return { resolve: () => config }
}

describe('ontology system switch', () => {
  const fetchSpy = jest.fn()
  beforeAll(() => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchSpy)
  })
  afterAll(() => {
    jest.spyOn(globalThis, 'fetch').mockRestore()
  })
  afterEach(() => fetchSpy.mockClear())

  describe('DataXpertOntologyClient fails closed while disabled', () => {
    it('reports a disabled configuration and status without any outbound call', async () => {
      const client = new DataXpertOntologyClient(
        resolver({ ontologySystemEnabled: false, dataXpertApiBaseUrl: 'https://data-xpert.example' }) as never
      )
      expect(client.configuration(scope)).toEqual({
        enabled: false,
        configured: false,
        apiBaseUrl: 'https://data-xpert.example'
      })
      await expect(client.getDefinitionStatus(scope)).resolves.toMatchObject({
        apiConfigured: false,
        state: 'disabled'
      })
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('treats a missing resolver as disabled', async () => {
      const client = new DataXpertOntologyClient()
      expect(client.configuration(scope)).toMatchObject({ enabled: false, configured: false })
      await expect(client.getDefinitionStatus(scope)).resolves.toMatchObject({ state: 'disabled' })
    })

    it('still distinguishes enabled-but-unconfigured from disabled', async () => {
      const client = new DataXpertOntologyClient(resolver({ ontologySystemEnabled: true }) as never)
      expect(client.configuration(scope)).toEqual({ enabled: true, configured: false, apiBaseUrl: undefined })
      await expect(client.getDefinitionStatus(scope)).resolves.toMatchObject({ state: 'unconfigured' })
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })

  describe('BomOntologySyncService records a disabled run without calling Data-Xpert', () => {
    it('synchronize short-circuits with a disabled run', async () => {
      const runs: Array<Record<string, unknown>> = []
      const syncRepository = {
        create: (values: Record<string, unknown>) => ({ ...values }),
        save: async (values: Record<string, unknown>) => {
          runs.push(values)
          return values
        },
        find: async () => []
      }
      const definitionRepository = {
        create: (values: Record<string, unknown>) => ({ ...values }),
        save: async (values: Record<string, unknown>) => values,
        findOne: async () => undefined
      }
      const service = new BomOntologySyncService(
        definitionRepository as never,
        syncRepository as never,
        new DataXpertOntologyClient(resolver({ ontologySystemEnabled: false }) as never)
      )
      const result = await service.synchronize(scope, { confirmOverwrite: false })
      expect(result.run.status).toBe('disabled')
      expect(result.run.operation).toBe('ontology_system_disabled')
      expect(result.run.errorMessage).toContain('ontologySystemEnabled')
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('getWorkbench surfaces the disabled target status', async () => {
      const syncRepository = {
        create: (values: Record<string, unknown>) => ({ ...values }),
        save: async (values: Record<string, unknown>) => values,
        find: async () => []
      }
      const definitionRepository = {
        create: (values: Record<string, unknown>) => ({ ...values }),
        save: async (values: Record<string, unknown>) => values,
        findOne: async () => undefined
      }
      const service = new BomOntologySyncService(
        definitionRepository as never,
        syncRepository as never,
        new DataXpertOntologyClient(resolver({ ontologySystemEnabled: false }) as never)
      )
      const workbench = await service.getWorkbench(scope)
      expect(workbench.target).toMatchObject({ enabled: false, configured: false, status: { state: 'disabled' } })
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })
})
