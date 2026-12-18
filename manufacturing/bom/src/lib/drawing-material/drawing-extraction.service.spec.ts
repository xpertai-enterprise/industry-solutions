jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER_TOKEN',
  RequestContext: {
    currentTenantId: jest.fn(),
    getOrganizationId: jest.fn(),
    currentUserId: jest.fn()
  }
}))

import { DrawingExtractionService } from './drawing-extraction.service'
import {
  DrawingExtractionRun,
  DrawingMaterialCharacteristic
} from './drawing-material.entities'

describe('DrawingExtractionService crop inspections', () => {
  it('loads at most ten uniquely identified runs in one tenant-scoped query', async () => {
    const runRepository = { find: jest.fn(async () => []) }
    const service = new DrawingExtractionService(
      {} as never,
      {} as never,
      runRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    const ids = ['run-1', 'run-1', ...Array.from({ length: 12 }, (_, index) => `run-${index + 2}`)]

    await service.listRunsByIds(ids, {
      tenantId: 'tenant-1',
      organizationId: 'org-1'
    })

    expect(runRepository.find).toHaveBeenCalledTimes(1)
    const where = runRepository.find.mock.calls[0][0].where
    expect(where).toEqual(expect.objectContaining({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      id: expect.anything()
    }))
    expect(where.id.value).toEqual(Array.from({ length: 10 }, (_, index) => `run-${index + 1}`))
  })

  it('marks a recorded Assistant task as started for live duration reporting', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      current: true,
      status: 'queued'
    } as DrawingExtractionRun
    const document = { id: 'document-1', latestRunId: 'run-1', status: 'queued' }
    const runRepository = {
      findOne: jest.fn(async () => run),
      save: jest.fn(async (value: DrawingExtractionRun) => value)
    }
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value: object) => value)
    }
    const service = new DrawingExtractionService(
      {} as never,
      documentRepository as never,
      runRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await service.recordAssistantTask(
      'document-1',
      'run-1',
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      {
        taskId: 'task-1',
        conversationId: 'conversation-1',
        threadId: 'thread-1',
        executionId: 'execution-1',
        status: 'running'
      }
    )

    expect(result).toEqual(expect.objectContaining({
      status: 'classifying',
      startedAt: expect.any(Date),
      assistantConversationId: 'conversation-1',
      assistantExecutionId: 'execution-1'
    }))
    expect(document).toEqual(expect.objectContaining({ status: 'classifying' }))
  })

  it('registers raster images as queued Drawing Material sources instead of unsupported files', async () => {
    const documentRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => {
        value.id ??= 'document-1'
        return value
      })
    }
    const runRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => {
        value.id ??= 'run-1'
        return value
      })
    }
    const issueRepository = { create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
    const registryService = {
      getConfig: jest.fn(() => ({ enabled: true })),
      ensureSeeded: jest.fn(async () => undefined)
    }
    const service = new DrawingExtractionService(
      {} as never,
      documentRepository as never,
      runRepository as never,
      {} as never,
      {} as never,
      issueRepository as never,
      registryService as never,
      {} as never,
      {} as never
    )

    const started = await service.beginExtraction({
      fileName: 'case.jpg',
      mimeType: 'image/jpeg',
      size: 128,
      fileRef: { source: 'platform.workspace.files', filePath: 'files/case.jpg' } as never,
      sha256: 'sha-image'
    }, { tenantId: 'tenant-1', organizationId: 'org-1' })

    expect(started.document).toEqual(expect.objectContaining({ format: 'image', status: 'queued', latestRunId: 'run-1' }))
    expect(started.run).toEqual(expect.objectContaining({ status: 'queued', documentId: 'document-1' }))
    expect(issueRepository.save).not.toHaveBeenCalled()
  })

  it('persists an empty crop inspection without creating a fabricated observation', async () => {
    const existingTitleInspection = {
      crop: 'title' as const,
      outcome: 'observations_saved' as const,
      observationCount: 3,
      inspectedAt: '2026-07-14T07:00:00.000Z'
    }
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'extracting',
      cropInspections: { title: existingTitleInspection }
    } as DrawingExtractionRun
    const runRepository = {
      findOne: jest.fn(async () => run),
      save: jest.fn(async (value: DrawingExtractionRun) => value)
    }
    const service = new DrawingExtractionService(
      {} as never,
      {} as never,
      runRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    const inspection = await service.recordCropInspection(
      'document-1',
      'run-1',
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      {
        crop: 'geometry_section',
        outcome: 'no_clear_observations',
        observationCount: 0,
        noObservationReason: 'target_not_present'
      }
    )

    expect(inspection).toEqual(
      expect.objectContaining({
        crop: 'geometry_section',
        outcome: 'no_clear_observations',
        observationCount: 0,
        noObservationReason: 'target_not_present'
      })
    )
    expect(run.cropInspections.title).toEqual(existingTitleInspection)
    expect(run.cropInspections.geometry_section).toEqual(inspection)
    expect(runRepository.save).toHaveBeenCalledWith(run)
  })

  it('rejects crop inspection updates after extraction has reached a terminal state', async () => {
    const runRepository = {
      findOne: jest.fn(async () => ({ id: 'run-1', documentId: 'document-1', status: 'needs_review' }))
    }
    const service = new DrawingExtractionService(
      {} as never,
      {} as never,
      runRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    await expect(
      service.recordCropInspection(
        'document-1',
        'run-1',
        { tenantId: 'tenant-1', organizationId: 'org-1' },
        {
          crop: 'geometry_section',
          outcome: 'no_clear_observations',
          observationCount: 0,
          noObservationReason: 'target_not_present'
        }
      )
    ).rejects.toThrow('extracting drawing run is required')
  })

  it('marks a drawing without a material number as a successful terminal skip', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      current: true,
      status: 'classifying',
      observationCount: 0,
      characteristicCount: 0,
      issueCount: 0
    } as DrawingExtractionRun
    const document = { id: 'document-1', status: 'classifying', latestRunId: 'run-1' }
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value: object) => value)
    }
    const runRepository = {
      findOne: jest.fn(async () => run),
      save: jest.fn(async (value: DrawingExtractionRun) => value)
    }
    const service = new DrawingExtractionService(
      {} as never,
      documentRepository as never,
      runRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await service.skipWithoutMaterialNumber(
      'document-1',
      'run-1',
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      'The inspected title block has no material number.'
    )

    expect(result).toEqual(
      expect.objectContaining({ status: 'skipped', errorCode: 'material_number_missing', characteristicCount: 0 })
    )
    expect(result.completedAt).toBeInstanceOf(Date)
    expect(document).toEqual(expect.objectContaining({ status: 'skipped', latestRunId: 'run-1' }))
    expect(runRepository.save).toHaveBeenCalledWith(run)
    expect(documentRepository.save).toHaveBeenCalledWith(document)
  })

  it('finalizes an all-empty extraction into missing-required review issues', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'extracting',
      categoryCode: 'shock_absorbing_ring',
      registryVersion: '1.0.0',
      characteristicCount: 0,
      issueCount: 0,
      cropInspections: {
        geometry_section: {
          crop: 'geometry_section',
          outcome: 'no_clear_observations',
          observationCount: 0,
          noObservationReason: 'target_not_present',
          inspectedAt: '2026-07-14T08:00:00.000Z'
        }
      }
    } as DrawingExtractionRun
    const document = { id: 'document-1', status: 'extracting', latestRunId: 'run-1' }
    const runRepository = {
      findOne: jest.fn(async () => run),
      save: jest.fn(async (value: DrawingExtractionRun) => value)
    }
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value) => value)
    }
    const observationRepository = { find: jest.fn(async () => []) }
    const characteristicRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const issueRepository = {
      create: jest.fn((value) => ({ id: 'issue-1', ...value })),
      save: jest.fn(async (value) => value)
    }
    const dataSource = {
      transaction: jest.fn(async (callback) =>
        callback({
          getRepository: (entity) =>
            entity === DrawingMaterialCharacteristic ? characteristicRepository : issueRepository
        })
      )
    }
    const registryService = {
      listDefinitions: jest.fn(async () => [
        {
          code: 'inner_diameter',
          required: true,
          valueType: 'dimension',
          defaultUnit: 'mm'
        }
      ]),
      getConfig: jest.fn(() => ({ validationThreshold: 0.8 }))
    }
    const ruleEngineService = { evaluate: jest.fn(() => ({ derived: [], violations: [] })) }
    const service = new DrawingExtractionService(
      dataSource as never,
      documentRepository as never,
      runRepository as never,
      observationRepository as never,
      characteristicRepository as never,
      issueRepository as never,
      registryService as never,
      {} as never,
      ruleEngineService as never
    )

    const result = await service.finalize(
      'document-1',
      'run-1',
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'test-model'
    )

    expect(result).toEqual(expect.objectContaining({ characteristicCount: 0, issueCount: 1 }))
    expect(run.status).toBe('needs_review')
    expect(issueRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'missing_required',
        attributeCode: 'inner_diameter',
        observationIds: []
      })
    )
    expect(documentRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'needs_review', latestRunId: 'run-1' })
    )
  })
})
