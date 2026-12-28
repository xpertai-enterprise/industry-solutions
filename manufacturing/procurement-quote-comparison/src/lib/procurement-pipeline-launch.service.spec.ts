import {
  DefaultRuntimeCapabilityRegistry,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import { describe, expect, it, vi } from 'vitest'
import { ProcurementPipelineLaunchService } from './procurement-pipeline-launch.service.js'

describe('ProcurementPipelineLaunchService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'organization-1',
    workspaceId: null,
    projectId: null,
    userId: 'user-1'
  }

  function fixture() {
    const procurement = {
      getWorkbenchData: vi.fn().mockResolvedValue({
        item: {
          case: { id: 'case-1', title: '办公电脑采购', projectId: 'project-1', status: 'completed' },
          recommendation: { supplier: '供应商 A' }
        }
      })
    }
    const access = { assertEdit: vi.fn().mockResolvedValue({}) }
    const catalog = {
      bindings: vi.fn().mockResolvedValue({
        items: [
          {
            id: 'binding-1',
            configuration: {
              binding: {
                templateRef: 'procurement.quote_to_ledger@1.0.0',
                parameters: {
                  periodId: '2026-10',
                  ledgerId: 'ledger-1',
                  ledgerRevision: 3,
                  installedBy: 'admin'
                }
              }
            }
          }
        ],
        next: null
      })
    }
    const commands = {
      start: vi.fn().mockResolvedValue({ instanceId: 'instance-1', runId: 'run-1', roundId: 'round-1', revision: 1 })
    }
    const runtime = new DefaultRuntimeCapabilityRegistry()
      .register(ProjectAccessRuntimeCapability, access)
      .register(ProjectPipelineCatalogRuntimeCapability, catalog)
      .register(ProjectPipelineCommandsRuntimeCapability, commands)
    const service = new ProcurementPipelineLaunchService(procurement as never, runtime)
    return { service, procurement, access, catalog, commands }
  }

  it('starts the configured Finance handoff pipeline from a completed comparison case', async () => {
    const { service, access, catalog, commands } = fixture()

    const result = await service.initiateFinanceHandoff(scope, 'case-1')

    expect(result).toMatchObject({ projectId: 'project-1', triggerKey: 'procurement-finance-handoff:case-1:v0' })
    expect(access.assertEdit).toHaveBeenCalledWith({
      projectId: 'project-1',
      actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' }
    })
    expect(catalog.bindings).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'project-1' }),
      { protocol: 3, limit: 100 }
    )
    expect(commands.start).toHaveBeenCalledWith(
      {
        projectId: 'project-1',
        actor: { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' }
      },
      {
        bindingId: 'binding-1',
        triggerKey: 'procurement-finance-handoff:case-1:v0',
        title: '办公电脑采购 · 财务交接',
        context: { caseId: 'case-1', revision: 0, ledgerId: 'ledger-1', ledgerRevision: 3 }
      }
    )
  })

  it('keeps the trigger key stable across repeated workbench clicks', async () => {
    const { service, commands } = fixture()

    await service.initiateFinanceHandoff(scope, 'case-1')
    await service.initiateFinanceHandoff(scope, 'case-1')

    expect(commands.start.mock.calls.map((call) => call[1].triggerKey)).toEqual([
      'procurement-finance-handoff:case-1:v0',
      'procurement-finance-handoff:case-1:v0'
    ])
  })

  it('rejects when the comparison has no Project binding', async () => {
    const { service, procurement } = fixture()
    procurement.getWorkbenchData.mockResolvedValue({
      item: { case: { id: 'case-1', title: '采购', projectId: null }, recommendation: {} }
    })

    await expect(service.initiateFinanceHandoff(scope, 'case-1')).rejects.toThrow('PROCUREMENT_PROJECT_REQUIRED')
  })

  it('rejects when the comparison has no recommendation', async () => {
    const { service, procurement } = fixture()
    procurement.getWorkbenchData.mockResolvedValue({
      item: { case: { id: 'case-1', title: '采购', projectId: 'project-1' }, recommendation: null }
    })

    await expect(service.initiateFinanceHandoff(scope, 'case-1')).rejects.toThrow('PROCUREMENT_RECOMMENDATION_REQUIRED')
  })

  it('rejects when the Finance pipeline binding is absent', async () => {
    const { service, catalog } = fixture()
    catalog.bindings.mockResolvedValue({ items: [], next: null })

    await expect(service.initiateFinanceHandoff(scope, 'case-1')).rejects.toThrow('PROCUREMENT_PIPELINE_NOT_CONFIGURED')
  })
})
