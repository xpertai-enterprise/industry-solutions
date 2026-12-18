import { AutonomousDrawingMaterialService } from './autonomous-drawing-material.service'
import { resolveDrawingCropPlan } from './drawing-extraction-plan'
import sharp from 'sharp'

describe('AutonomousDrawingMaterialService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

  it('persists a chat attachment and queues its run in an isolated background conversation', async () => {
    const extraction = {
      beginExtraction: jest.fn(async () => ({
        document: { id: 'document-1', format: 'pdf' },
        run: { id: 'run-1', documentId: 'document-1', status: 'queued' }
      })),
      attachFileUnderstanding: jest.fn(async () => undefined),
      listRunsByIds: jest.fn(async () => [{
        id: 'run-1',
        status: 'queued',
        observationCount: 0,
        characteristicCount: 0,
        issueCount: 0
      }])
    }
    const queue = { enqueueDispatch: jest.fn(async () => undefined) }
    const request = {
      createRequest: jest.fn(async () => ({
        request: { id: 'request-1' },
        items: [{ id: 'item-1' }]
      })),
      bindRun: jest.fn(async () => undefined),
      completeRun: jest.fn(async () => undefined),
      failItem: jest.fn(async () => undefined),
      getRequestItems: jest.fn(async () => processingRequestItems())
    }
    const workspaceFiles = {
      readRuntimeBuffer: jest.fn(async () => ({
        buffer: Buffer.from('pdf'),
        name: 'drawing.pdf',
        mimeType: 'application/pdf',
        size: 3,
        reference: { source: 'platform.workspace.files', filePath: 'inbox/drawing.pdf', originalName: 'drawing.pdf' }
      })),
      writeRuntimeBuffer: jest.fn(async () => ({
        filePath: 'files/drawing-material/source/drawing.pdf',
        workspacePath: '/workspace/files/drawing-material/source/drawing.pdf',
        size: 3,
        reference: { source: 'platform.workspace.files', filePath: 'files/drawing-material/source/drawing.pdf' }
      })),
      understandFile: jest.fn(async () => ({ id: 'understood-1', fileAssetId: 'asset-1' }))
    }
    const service = new AutonomousDrawingMaterialService(
      extraction as never,
      {} as never,
      {} as never,
      queue as never,
      request as never
    )

    await service.submit(
      ['/workspace/inbox/drawing.pdf'],
      scope,
      { ...scope, xpertId: 'xpert-1', conversationId: 'original-conversation' },
      workspaceFiles as never
    )

    expect(extraction.beginExtraction).toHaveBeenCalledTimes(1)
    expect(request.createRequest).toHaveBeenCalledWith(scope, expect.objectContaining({
      completionMode: 'agent_poll'
    }))
    expect(workspaceFiles.understandFile).toHaveBeenCalledWith(expect.objectContaining({
      parseMode: 'deep',
      runInline: false
    }))
    expect(queue.enqueueDispatch).toHaveBeenCalledWith(expect.objectContaining({
      documentId: 'document-1',
      runId: 'run-1',
      xpertId: 'xpert-1',
      mode: 'autonomous_drawing_material',
      autonomousRequestId: 'request-1',
      autonomousRequestItemId: 'item-1'
    }), scope)
    expect(queue.enqueueDispatch.mock.calls[0][0]).not.toHaveProperty('conversationId')
  })

  it('queries request progress with requestId and reconciles its child runs', async () => {
    const requestItems = {
      request: { id: 'request-1', status: 'processing' },
      items: [{ runId: 'run-1' }],
      summary: processingSummary(),
      itemDtos: [{
        ordinal: 1,
        fileName: 'drawing.pdf',
        status: 'queued',
        runId: 'run-1',
        characteristicCount: 0,
        issueCount: 0
      }]
    }
    const request = {
      getRequestItems: jest.fn(async () => requestItems)
    }
    const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
    const extraction = {
      listRunsByIds: jest.fn(async () => [{
        id: 'run-1',
        status: 'queued',
        observationCount: 0,
        characteristicCount: 0,
        issueCount: 0
      }])
    }
    const service = new AutonomousDrawingMaterialService(
      extraction as never,
      {} as never,
      {} as never,
      queue as never,
      request as never
    )

    await expect(service.getRequest('request-1', 'items', 1, 10, scope)).resolves.toMatchObject({
      requestId: 'request-1',
      status: 'processing',
      progress: '0/1',
      items: [{ runId: 'run-1', fileName: 'drawing.pdf' }],
      nextAction: 'wait_for_automatic_completion'
    })
    expect(queue.reconcileRuns).toHaveBeenCalledWith(['run-1'], scope)
    expect(extraction.listRunsByIds).toHaveBeenCalledWith(['run-1'], scope)
  })

  it('returns immediately when the request is already terminal', async () => {
    const request = {
      getRequestItems: jest.fn(async () => terminalRequestItems())
    }
    const extraction = {
      listRunsByIds: jest.fn(async () => [{
        id: 'run-1',
        status: 'validated',
        observationCount: 5,
        characteristicCount: 5,
        issueCount: 0
      }])
    }
    const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
    const service = new AutonomousDrawingMaterialService(
      extraction as never,
      {} as never,
      {} as never,
      queue as never,
      request as never
    )

    await expect(service.waitRequest('request-1', 'previous-cursor', scope)).resolves.toMatchObject({
      code: 'drawing_request_terminal',
      terminal: true,
      progress: '1/1',
      results: { validated: 1, needsReview: 0, skipped: 0, failed: 0 },
      totals: { characteristics: 5, issues: 0 },
      nextAction: 'reply_summary'
    })
    expect(queue.reconcileRuns).toHaveBeenCalledTimes(1)
  })

  it('summarizes multiple queued, active, and terminal drawings in one compact wait result', async () => {
    const statuses = [
      'queued',
      'processing',
      'processing',
      'processing',
      'validated',
      'needs_review',
      'unsupported',
      'failed'
    ] as const
    const runStatuses = [
      'queued',
      'classifying',
      'extracting',
      'finalizing',
      'validated',
      'needs_review',
      'unsupported',
      'failed'
    ] as const
    const itemDtos = statuses.map((status, index) => ({
      ordinal: index + 1,
      fileName: `drawing-${index + 1}.pdf`,
      status,
      runId: `run-${index + 1}`,
      characteristicCount: status === 'validated' ? 5 : 0,
      issueCount: status === 'needs_review' ? 1 : 0,
      ...(status === 'failed' ? { errorCode: 'assistant_failed', errorMessage: 'Assistant failed' } : {})
    }))
    const summary = {
      ...processingSummary(),
      totalCount: 8,
      completedCount: 4,
      queuedCount: 1,
      processingCount: 3,
      validatedCount: 1,
      needsReviewCount: 1,
      unsupportedCount: 1,
      failedCount: 1,
      characteristicCount: 5,
      issueCount: 1,
      reviewItems: [{ fileName: 'drawing-6.pdf', issueCount: 1, summary: '1 个问题待复核' }],
      failedFiles: [{
        fileName: 'drawing-8.pdf',
        errorCode: 'assistant_failed',
        errorMessage: 'Assistant failed'
      }]
    }
    const request = {
      getRequestItems: jest.fn(async () => ({
        request: { id: 'request-1', status: 'processing' },
        items: itemDtos.map((item) => ({ runId: item.runId })),
        summary,
        itemDtos
      }))
    }
    const extraction = {
      listRunsByIds: jest.fn(async (runIds: string[]) => runIds.map((id, index) => ({
        id,
        status: runStatuses[index],
        observationCount: index,
        characteristicCount: index === 4 ? 5 : 0,
        issueCount: index === 5 ? 1 : 0
      })))
    }
    const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
    const service = new AutonomousDrawingMaterialService(
      extraction as never,
      {} as never,
      {} as never,
      queue as never,
      request as never
    )

    await expect(service.waitRequest('request-1', 'stale-cursor', scope)).resolves.toMatchObject({
      changed: true,
      terminal: false,
      progress: '4/8',
      stages: { queued: 1, classifying: 1, extracting: 1, finalizing: 1 },
      results: { validated: 1, needsReview: 1, skipped: 1, failed: 1 },
      nextAction: 'wait_again'
    })
    expect(extraction.listRunsByIds).toHaveBeenCalledTimes(1)
    expect(extraction.listRunsByIds).toHaveBeenCalledWith(
      Array.from({ length: 8 }, (_, index) => `run-${index + 1}`),
      scope
    )
  })

  it('wakes early when a child run stage changes and uses one batch run query per check', async () => {
    jest.useFakeTimers()
    try {
      let runStatus: 'queued' | 'extracting' = 'queued'
      const requestItems = processingRequestItems()
      const request = { getRequestItems: jest.fn(async () => requestItems) }
      const extraction = {
        listRunsByIds: jest.fn(async (runIds: string[]) => runIds.map((id) => ({
          id,
          status: runStatus,
          observationCount: runStatus === 'extracting' ? 1 : 0,
          characteristicCount: 0,
          issueCount: 0
        })))
      }
      const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
      const service = new AutonomousDrawingMaterialService(
        extraction as never,
        {} as never,
        {} as never,
        queue as never,
        request as never
      )
      const initial = await service.getRequest('request-1', 'summary', 1, 10, scope)
      const pending = service.waitRequest('request-1', initial.cursor, scope)
      await Promise.resolve()
      runStatus = 'extracting'
      await jest.advanceTimersByTimeAsync(2_000)

      await expect(pending).resolves.toMatchObject({
        code: 'drawing_request_changed',
        changed: true,
        terminal: false,
        stages: { queued: 0, classifying: 0, extracting: 1, finalizing: 0 },
        nextAction: 'wait_again'
      })
      expect(extraction.listRunsByIds.mock.calls.every(([ids]) => ids.length === 1)).toBe(true)
    } finally {
      jest.useRealTimers()
    }
  })

  it('returns changed=false after 45 seconds and reconciles only at entry and timeout', async () => {
    jest.useFakeTimers()
    try {
      const requestItems = processingRequestItems()
      const request = { getRequestItems: jest.fn(async () => requestItems) }
      const extraction = {
        listRunsByIds: jest.fn(async () => [{
          id: 'run-1',
          status: 'queued',
          observationCount: 0,
          characteristicCount: 0,
          issueCount: 0
        }])
      }
      const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
      const service = new AutonomousDrawingMaterialService(
        extraction as never,
        {} as never,
        {} as never,
        queue as never,
        request as never
      )
      const initial = await service.getRequest('request-1', 'summary', 1, 10, scope)
      queue.reconcileRuns.mockClear()
      const pending = service.waitRequest('request-1', initial.cursor, scope)
      await jest.advanceTimersByTimeAsync(45_000)

      await expect(pending).resolves.toMatchObject({
        code: 'drawing_request_wait_timeout',
        changed: false,
        terminal: false,
        nextAction: 'wait_again'
      })
      expect(queue.reconcileRuns).toHaveBeenCalledTimes(2)
    } finally {
      jest.useRealTimers()
    }
  })

  it('stops an in-flight wait when the Agent execution is cancelled', async () => {
    const requestItems = processingRequestItems()
    const request = { getRequestItems: jest.fn(async () => requestItems) }
    const extraction = {
      listRunsByIds: jest.fn(async () => [{
        id: 'run-1',
        status: 'queued',
        observationCount: 0,
        characteristicCount: 0,
        issueCount: 0
      }])
    }
    const queue = { reconcileRuns: jest.fn(async () => ({ changedCount: 0 })) }
    const service = new AutonomousDrawingMaterialService(
      extraction as never,
      {} as never,
      {} as never,
      queue as never,
      request as never
    )
    const initial = await service.getRequest('request-1', 'summary', 1, 10, scope)
    const controller = new AbortController()
    const pending = service.waitRequest('request-1', initial.cursor, scope, controller.signal)
    await new Promise<void>((resolve) => setImmediate(resolve))
    controller.abort()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('explains requestId and runId misuse instead of returning a generic not-found error', async () => {
    const extraction = {
      getRunById: jest.fn(async () => { throw new Error('Drawing extraction run was not found') })
    }
    const request = { requestExists: jest.fn(async () => true) }
    const service = createService(extraction, request)

    await expect(service.getRun('request-1', 'summary', 1, 10, scope)).rejects.toThrow(
      /requestId, not a runId.*get_request/i
    )
  })

  it('maps crop-local evidence and persists the model-reported evidence metadata', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'shock_absorbing_ring',
        cropInspections: {}
      })),
      upsertObservation: jest.fn(async (input) => ({
        attributeCode: input.attributeCode,
        mappingStatus: 'mapped'
      })),
      recordCropInspection: jest.fn(async () => undefined)
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'rated_voltage' }] }))
    })

    const result = await service.saveObservation(
      'run-1',
      'title',
      {
        attributeCode: 'rated_voltage',
        rawValue: '220 V',
        evidenceText: '额定电压 220 V',
        rawUnit: 'V',
        confidence: 0.97,
        componentPath: null
      },
      [1, 0.1, 0.2, 0.2, 0.1, 1],
      scope
    )

    expect(extraction.upsertObservation).toHaveBeenCalledWith(expect.objectContaining({
      documentId: 'document-1',
      runId: 'run-1',
      rawAttributeName: 'rated_voltage',
      rawValue: '220 V',
      rawUnit: 'V',
      evidenceText: '额定电压 220 V',
      method: 'vlm_transcription',
      confidence: 0.97,
      polarity: 'positive',
      occurrenceIndex: 1,
    }), scope)
    const savedBox = extraction.upsertObservation.mock.calls[0][0].box
    expect(savedBox.x).toBeCloseTo(0.415)
    expect(savedBox.y).toBeCloseTo(0.776)
    expect(savedBox.width).toBeCloseTo(0.13)
    expect(savedBox.height).toBeCloseTo(0.028)
    expect(extraction.recordCropInspection).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      scope,
      expect.objectContaining({ crop: 'title', outcome: 'observations_saved', observationCount: 1 })
    )
    expect(result).toMatchObject({ mappingStatus: 'mapped', savedCount: 1 })
  })

  it('does not overwrite a crop observation audit with a later empty marker', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        cropInspections: {
          lead_parts_rows_1_3: {
            crop: 'lead_parts_rows_1_3',
            outcome: 'observations_saved',
            observationCount: 1
          }
        }
      })),
      recordCropInspection: jest.fn()
    }
    const service = createService(extraction)

    await expect(service.recordEmptyCrop(
      'run-1',
      'lead_parts_rows_1_3',
      'no_clear_evidence',
      scope
    )).resolves.toMatchObject({ outcome: 'observations_saved', emptyInspectionIgnored: true, savedCount: 1 })
    expect(extraction.recordCropInspection).not.toHaveBeenCalled()
  })

  it('writes every prepared page into its own run-and-page directory', async () => {
    const source = await sharp({
      create: { width: 120, height: 80, channels: 3, background: '#ffffff' }
    }).png().toBuffer()
    const extraction = {
      getRunById: jest.fn(async () => ({ id: 'run-1', documentId: 'document-1', status: 'classifying' })),
      savePageOrientation: jest.fn(async () => undefined),
      savePageAssemblyPartsLayout: jest.fn(async () => undefined)
    }
    const writeRuntimeBuffer = jest.fn(async (input) => ({
      workspacePath: `/workspace/${input.folder}/${input.fileName}`
    }))
    const workspaceFiles = {
      readRuntimeBuffer: jest.fn(async () => ({ buffer: source })),
      writeRuntimeBuffer
    }
    const service = createService(extraction)

    const result = await service.preparePage(
      'run-1',
      2,
      '/workspace/pages/page-2.png',
      scope,
      workspaceFiles as never
    )

    expect(writeRuntimeBuffer).toHaveBeenCalledTimes(16)
    expect(writeRuntimeBuffer.mock.calls.every(
      ([input]) => input.folder === 'drawing-material/run-1/page-0002'
    )).toBe(true)
    expect(result.uprightPath).toContain('/drawing-material/run-1/page-0002/')
    expect(result.crops).toHaveLength(14)
  })

  it('returns one complete missing-crop list before calling the existing finalize service', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        pageOrientations: { '1': { page: 1 } },
        cropInspections: { title: { outcome: 'observations_saved' } }
      })),
      finalize: jest.fn()
    }
    const service = createService(extraction)

    await expect(service.finalize('run-1', scope)).rejects.toThrow(
      /"missingCrops":\["lead_parts_rows_1_3","lead_parts_rows_4_6","lead_wiring","requirements","geometry"\]/
    )
    expect(extraction.finalize).not.toHaveBeenCalled()
  })

  it('ends the request item immediately when classification is ambiguous', async () => {
    const needsReview = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'needs_review',
      categoryCode: 'lead_wire_assembly',
      pageOrientations: { '1': { page: 1 } },
      characteristicCount: 0,
      issueCount: 1
    }
    const extraction = {
      getRunById: jest.fn(async () => ({ id: 'run-1', documentId: 'document-1' })),
      saveClassification: jest.fn(async () => ({ run: needsReview, targets: [] }))
    }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = createService(extraction, request)

    const result = await service.classify(
      'run-1',
      'M-001',
      'lead_wire_assembly',
      'MATERIAL NO. M-001',
      [1, 0.7, 0.8, 0.2, 0.1, 1],
      0.6,
      scope
    )

    expect(result).toMatchObject({ status: 'needs_review', blockingIssues: ['classification_ambiguous'] })
    expect(request.completeRun).toHaveBeenCalledWith(scope, needsReview)
  })

  it('excludes ambiguous generic segment targets from autonomous lead-wire extraction', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'extracting',
      categoryCode: 'lead_wire_assembly',
      pageOrientations: { '1': { page: 1 } }
    }
    const target = {
      label: '字段',
      required: false,
      valueType: 'string',
      componentType: undefined,
      defaultUnit: undefined,
      preciseLocation: undefined,
      imageLookupMethod: undefined
    }
    const extraction = {
      getRunById: jest.fn(async () => run),
      saveClassification: jest.fn(async () => ({
        run,
        targets: [
          { ...target, code: 'segment.length', componentType: 'segment' },
          { ...target, code: 'connector.pin_count', componentType: 'connector' },
          { ...target, code: 'connector.model', componentType: 'connector' },
          { ...target, code: 'control_mode' },
          { ...target, code: 'notes' },
          { ...target, code: 'wire.special_requirement' },
          { ...target, code: 'wire.specification' }
        ]
      }))
    }
    const service = createService(extraction)

    const result = await service.classify(
      'run-1',
      'M-001',
      'lead_wire_assembly',
      'MATERIAL NO. M-001',
      [1, 0.7, 0.8, 0.2, 0.1, 1],
      0.98,
      scope
    )

    expect(result.targetCount).toBe(1)
    expect(result.targets.map((item) => item.code)).toEqual(['wire.specification'])
    expect(result.cropPlan).toContain('lead_parts_rows_1_3')
  })

  it('rejects a generic segment observation even when an autonomous model invents a label', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        cropInspections: {}
      })),
      upsertObservation: jest.fn()
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'segment.length' }] }))
    })

    await expect(service.saveObservation(
      'run-1',
      'geometry',
      {
        attributeCode: 'segment.length',
        rawValue: 'A=30±2',
        evidenceText: 'A=30±2',
        rawUnit: 'mm',
        confidence: 0.98,
        componentPath: 'segment[1]'
      },
      [1, 0.1, 0.1, 0.2, 0.1, 1],
      scope
    )).rejects.toThrow(/not an allowed autonomous target/)
    expect(extraction.upsertObservation).not.toHaveBeenCalled()
  })

  it('rejects a terminal or sleeve model masquerading as a lead-wire specification', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        cropInspections: {}
      })),
      upsertObservation: jest.fn()
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'wire.specification' }] }))
    })

    await expect(service.saveObservation(
      'run-1',
      'lead_parts_rows_4_6',
      {
        attributeCode: 'wire.specification',
        rawValue: 'JST SVH-21T-P1.1或TE 1123721-1',
        evidenceText: '端子 JST SVH-21T-P1.1或TE 1123721-1',
        rawUnit: null,
        confidence: 0.98,
        componentPath: 'segment[4]'
      },
      [1, 0.1, 0.1, 0.2, 0.1, 1],
      scope
    )).rejects.toThrow(/must be read from crop 'lead_parts_rows_1_3'/)
    expect(extraction.upsertObservation).not.toHaveBeenCalled()
  })

  it('rejects copying the No.1 wire specification onto another component row', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        cropInspections: {}
      })),
      upsertObservation: jest.fn()
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'wire.specification' }] }))
    })

    await expect(service.saveObservation(
      'run-1',
      'lead_parts_rows_1_3',
      {
        attributeCode: 'wire.specification',
        rawValue: 'UL1430 AWG22',
        evidenceText: '明细表第2行对应规格 UL1430 AWG22',
        rawUnit: null,
        confidence: 0.98,
        componentPath: 'segment[2]'
      },
      [1, 0.1, 0.1, 0.2, 0.1, 1],
      scope
    )).rejects.toThrow(/only to the printed No\.1 wire row/)
    expect(extraction.upsertObservation).not.toHaveBeenCalled()
  })

  it('rejects local component dimensions masquerading as the root lead-wire total length', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        cropInspections: {}
      })),
      upsertObservation: jest.fn()
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'wire.total_length' }] }))
    })

    await expect(service.saveObservation(
      'run-1',
      'geometry',
      {
        attributeCode: 'wire.total_length',
        rawValue: '30±2',
        evidenceText: '30±2',
        rawUnit: 'mm',
        confidence: 0.98,
        componentPath: 'segment[1]'
      },
      [1, 0.1, 0.1, 0.2, 0.1, 1],
      scope
    )).rejects.toThrow(/root-only autonomous lead-wire target/)
    expect(extraction.upsertObservation).not.toHaveBeenCalled()
  })

  it('rejects an unlabeled local dimension even when it is submitted as a root total length', async () => {
    const extraction = {
      getRunById: jest.fn(async () => ({
        id: 'run-1',
        documentId: 'document-1',
        status: 'extracting',
        categoryCode: 'lead_wire_assembly',
        cropInspections: {}
      })),
      upsertObservation: jest.fn()
    }
    const service = createService(extraction, {}, {
      getTargets: jest.fn(async () => ({ targets: [{ code: 'wire.total_length' }] }))
    })

    await expect(service.saveObservation(
      'run-1',
      'geometry',
      {
        attributeCode: 'wire.total_length',
        rawValue: 'A=30±2',
        evidenceText: '几何视图中标注的引线分段尺寸 A=30±2',
        rawUnit: 'mm',
        confidence: 0.98,
        componentPath: null
      },
      [1, 0.1, 0.1, 0.2, 0.1, 1],
      scope
    )).rejects.toThrow(/must explicitly identify an overall or total length/)
    expect(extraction.upsertObservation).not.toHaveBeenCalled()
  })

  it('uses the existing business skip and closes the request item when no material number is visible', async () => {
    const skipped = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'skipped',
      characteristicCount: 0,
      issueCount: 0
    }
    const extraction = {
      getRunById: jest.fn(async () => ({ id: 'run-1', documentId: 'document-1' })),
      skipWithoutMaterialNumber: jest.fn(async () => skipped)
    }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = createService(extraction, request)

    await expect(service.skip('run-1', 1, '标题栏没有物料号字段', scope)).resolves.toMatchObject({
      status: 'skipped',
      reason: 'material_number_missing'
    })
    expect(extraction.skipWithoutMaterialNumber).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      scope,
      '标题栏没有物料号字段'
    )
    expect(request.completeRun).toHaveBeenCalledWith(scope, skipped)
  })

  it('uses the deterministic assembly layout and closes a validated run through request tracking', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'extracting',
      categoryCode: 'motor_assembly_bom',
      pageOrientations: { '1': { page: 1, assemblyPartsLayout: 'single_right' } },
      cropInspections: {
        title: { outcome: 'observations_saved' },
        assembly_parts_right: { outcome: 'observations_saved' }
      }
    }
    const validated = { ...run, status: 'validated', characteristicCount: 8, issueCount: 0 }
    const extraction = {
      getRunById: jest.fn(async () => run),
      finalize: jest.fn(async () => ({ run: validated, characteristicCount: 8, issueCount: 0 }))
    }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = createService(extraction, request)

    await expect(service.finalize('run-1', scope)).resolves.toEqual(expect.objectContaining({
      status: 'validated',
      characteristicCount: 8,
      blockingIssues: []
    }))
    expect(request.completeRun).toHaveBeenCalledWith(scope, validated)
  })

  it('keeps category-specific crop plans bounded and deterministic', () => {
    expect(resolveDrawingCropPlan('lead_wire_assembly')).toEqual([
      'title',
      'lead_parts_rows_1_3',
      'lead_parts_rows_4_6',
      'lead_wiring',
      'requirements',
      'geometry'
    ])
    expect(resolveDrawingCropPlan('motor_assembly_bom', 'stacked_left')).toEqual([
      'title',
      'assembly_parts_top',
      'assembly_parts_bottom'
    ])
    expect(resolveDrawingCropPlan('motor_assembly_bom', 'single_right')).toEqual(['title', 'assembly_parts_right'])
  })
})

function createService(extraction: object, request: object = {}, registry: object = {}) {
  return new AutonomousDrawingMaterialService(
    extraction as never,
    registry as never,
    {} as never,
    {} as never,
    request as never
  )
}

function processingSummary() {
  return {
    requestId: 'request-1',
    status: 'processing' as const,
    totalCount: 1,
    completedCount: 0,
    queuedCount: 1,
    processingCount: 0,
    validatedCount: 0,
    needsReviewCount: 0,
    skippedCount: 0,
    unsupportedCount: 0,
    failedCount: 0,
    characteristicCount: 0,
    issueCount: 0,
    reviewItems: [],
    failedFiles: []
  }
}

function processingRequestItems() {
  return {
    request: { id: 'request-1', status: 'processing' as const },
    items: [{ runId: 'run-1' }],
    summary: processingSummary(),
    itemDtos: [{
      ordinal: 1,
      fileName: 'drawing.pdf',
      status: 'queued' as const,
      runId: 'run-1',
      characteristicCount: 0,
      issueCount: 0
    }]
  }
}

function terminalRequestItems() {
  return {
    request: { id: 'request-1', status: 'completed' as const },
    items: [{ runId: 'run-1' }],
    summary: {
      ...processingSummary(),
      status: 'completed' as const,
      completedCount: 1,
      queuedCount: 0,
      validatedCount: 1,
      characteristicCount: 5
    },
    itemDtos: [{
      ordinal: 1,
      fileName: 'drawing.pdf',
      status: 'validated' as const,
      runId: 'run-1',
      characteristicCount: 5,
      issueCount: 0
    }]
  }
}
