jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import {
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity,
  RequirementObservationEntity
} from '../../../infrastructure/entities'
import { buildRequirementExtractionContract, type RequirementVisualExtractionRule } from '../../../domain/requirement-extraction'
import {
  evidenceAgentContextForRun,
  RequirementExtractionService,
  visualExtractionEvidenceLocator
} from './requirement-extraction.service'

describe('RequirementExtractionService idempotency', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const caseId = '11111111-1111-4111-8111-111111111111'
  const baselineId = '22222222-2222-4222-8222-222222222222'
  const runId = '33333333-3333-4333-8333-333333333333'

  it('records only the frozen visual rule identity in an Observation evidence locator', () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const rule: RequirementVisualExtractionRule = {
      id: `visual_rule_${'a'.repeat(64)}`,
      featureKey: 'frame_radius',
      sourceKind: 'drawing_characteristic',
      sourceAttributeCode: '壳体基准圆',
      sourceCategoryCode: '外形图',
      priority: 5,
      locator: {
        scope: '汽车驱动电机外形图',
        reference: '输出轴中心',
        target: '从中心向外第二个完整同心圆',
        measurement: 'radius',
        unit: 'mm'
      }
    }

    const locator = visualExtractionEvidenceLocator({ pageRegion: 'A-A' }, rule, {
      ...contract,
      superBomVersionId: 'super-bom-version-5',
      superBomContentHash: 'f'.repeat(64)
    })

    expect(locator).toEqual({
      pageRegion: 'A-A',
      visualExtractionRule: {
        id: rule.id,
        featureKey: 'frame_radius',
        superBomVersionId: 'super-bom-version-5',
        superBomContentHash: 'f'.repeat(64)
      }
    })
    expect(JSON.stringify(locator)).not.toContain('从中心向外第二个完整同心圆')
  })

  it('binds an evidence-producing child execution to the persisted Assistant conversation', () => {
    expect(evidenceAgentContextForRun({
      toolName: 'bom_lifecycle_upsert_requirement_observation',
      agentKey: 'Agent_RequirementEvidenceSpecialist',
      threadId: 'thread-1',
      executionId: 'child-execution-1',
      rootExecutionId: 'root-execution-1',
      toolCallId: 'tool-call-1'
    }, ' conversation-1 ')).toEqual({
      toolName: 'bom_lifecycle_upsert_requirement_observation',
      agentKey: 'Agent_RequirementEvidenceSpecialist',
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'child-execution-1',
      rootExecutionId: 'root-execution-1',
      toolCallId: 'tool-call-1'
    })
  })

  it('keeps no_result as diagnostics instead of persisting a null Observation', async () => {
    const store = { transaction: jest.fn() }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never)

    await expect(service.upsertObservation({
      caseId,
      baselineId,
      runId,
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      observationKey: 'null-no-result-1',
      rawAttribute: 'flange_register_radius',
      rawValue: null,
      polarity: 'asserted',
      evidence: { sourceType: 'technical_agreement', evidenceText: 'No explicit value found' },
      changeSummary: 'Do not persist an empty Observation',
      scope
    })).rejects.toMatchObject({ code: 'observation_value_required' })
    expect(store.transaction).not.toHaveBeenCalled()
  })

  it('reuses the current non-terminal initial Run for a different request', async () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const existingRun = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'existing-request',
      status: 'collecting',
      kind: 'initial',
      mode: 'production',
      targetRequirementKeys: [],
      targetSourceDocumentIds: [],
      diagnostics: {},
      createdAt: new Date('2026-01-02T00:00:00Z')
    } as RequirementExtractionRunEntity
    const baseline = { id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity
    const runRepository = {
      findOne: jest.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null),
      find: jest.fn(async () => [existingRun]),
      save: jest.fn()
    }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => baseline) }
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementExtractionContractEntity) return {
          findOne: jest.fn(async () => ({ id: existingRun.contractId, snapshot: contract } as RequirementExtractionContractEntity))
        }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = {
      transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager),
      assertActionAvailable: jest.fn(),
      requireCase: jest.fn(async () => ({ id: caseId, baselineId, stage: 'difference_review', productFamily: 'automotive.motor' }))
    }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never)

    const result = await service.beginExtraction({
      caseId,
      baselineId,
      requestId: 'new-request',
      scope
    })

    expect(result).toMatchObject({ disposition: 'existing_active', run: { id: runId } })
    expect(runRepository.save).not.toHaveBeenCalled()
  })

  it('supersedes only the exact current supplemental Run selected for restart', async () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const supplementalRun = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'supplement-request',
      status: 'collecting',
      kind: 'supplemental',
      mode: 'production',
      baseRunId: '55555555-5555-4555-8555-555555555555',
      sequence: 2,
      targetRequirementKeys: ['power_factor'],
      targetSourceDocumentIds: [],
      diagnostics: {},
      createdAt: new Date('2026-01-02T00:00:00Z')
    } as RequirementExtractionRunEntity
    const baseline = {
      id: baselineId,
      caseId,
      status: 'draft',
      activeExtractionRunId: supplementalRun.baseRunId
    } as RequirementBaselineEntity
    const runRepository = {
      findOne: jest.fn(async () => supplementalRun),
      find: jest.fn(async () => [supplementalRun]),
      save: jest.fn(async (value) => value)
    }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => baseline) }
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementExtractionContractEntity) return {
          findOne: jest.fn(async () => ({ id: supplementalRun.contractId, snapshot: contract } as RequirementExtractionContractEntity))
        }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never, {} as never)

    const result = await service.supersedeRun({
      caseId,
      baselineId,
      runId,
      changeSummary: 'User confirmed exact supplemental restart',
      scope
    })

    expect(result).toMatchObject({
      disposition: 'superseded',
      run: { id: runId, kind: 'supplemental', mode: 'production', status: 'superseded' }
    })
    expect(runRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: runId,
      status: 'superseded',
      failureMessage: 'Superseded by an explicit user restart.'
    }))
  })

  it('rejects a stale restart selector instead of superseding a newer supplemental Run', async () => {
    const selectedRun = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'selected-request',
      status: 'collecting',
      kind: 'supplemental',
      mode: 'production',
      targetRequirementKeys: ['power_factor'],
      targetSourceDocumentIds: [],
      diagnostics: {},
      createdAt: new Date('2026-01-02T00:00:00Z')
    } as RequirementExtractionRunEntity
    const newerRun = {
      ...selectedRun,
      id: '55555555-5555-4555-8555-555555555555',
      requestId: 'newer-request',
      createdAt: new Date('2026-01-03T00:00:00Z')
    } as RequirementExtractionRunEntity
    const baseline = { id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity
    const runRepository = {
      findOne: jest.fn(async () => selectedRun),
      find: jest.fn(async () => [newerRun, selectedRun]),
      save: jest.fn()
    }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => baseline) }
        if (entity === RequirementExtractionRunEntity) return runRepository
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never, {} as never)

    await expect(service.supersedeRun({
      caseId,
      baselineId,
      runId,
      changeSummary: 'Reject stale restart selector',
      scope
    })).rejects.toMatchObject({ code: 'extraction_run_restart_stale' })
    expect(runRepository.save).not.toHaveBeenCalled()
  })

  it('automatically and idempotently starts an exact source retrieval', async () => {
    const sourceDocumentId = '44444444-4444-4444-8444-444444444444'
    const run = {
      id: runId,
      caseId,
      baselineId,
      status: 'collecting'
    } as RequirementExtractionRunEntity
    const source = {
      id: sourceDocumentId,
      caseId,
      name: '汽车驱动电机技术协议.pdf',
      status: 'recognized',
      sourceType: 'technical_agreement',
      knowledgebaseId: '55555555-5555-4555-8555-555555555555',
      knowledgeDocumentId: 'knowledge-document-1',
      snapshotRevision: 'revision-1',
      recognitionConfidence: 0.96
    } as LifecycleSourceDocumentEntity
    const sourceState = {
      id: '66666666-6666-4666-8666-666666666666',
      runId,
      caseId,
      baselineId,
      sourceDocumentId,
      status: 'collecting',
      observationCount: 0,
      retrievalAttemptCount: 0,
      successfulRetrievalCount: 0
    } as RequirementExtractionSourceEntity
    const runRepository = { findOne: jest.fn(async () => run) }
    const baselineRepository = { findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity)) }
    const sourceRepository = { findOne: jest.fn(async () => source) }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return baselineRepository
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === LifecycleSourceDocumentEntity) return sourceRepository
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const sourceStates = {
      find: jest.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sourceState),
      begin: jest.fn(async () => sourceState),
      requireSearchable: jest.fn(async () => sourceState)
    }
    const service = new RequirementExtractionService(store as never, {} as never, sourceStates as never)
    const input = {
      caseId,
      baselineId,
      runId,
      sourceDocumentId,
      changeSummary: '检索汽车驱动电机技术协议中的额定参数',
      scope
    }

    const first = await service.getSourceRetrievalBoundary(input)
    const replay = await service.getSourceRetrievalBoundary(input)

    expect(first).toMatchObject({ sourceDocumentId, knowledgeDocumentId: 'knowledge-document-1', sourceStatus: 'collecting' })
    expect(replay).toMatchObject({ sourceDocumentId, knowledgeDocumentId: 'knowledge-document-1', sourceStatus: 'collecting' })
    expect(sourceStates.begin).toHaveBeenCalledTimes(1)
    expect(sourceStates.requireSearchable).toHaveBeenCalledTimes(2)
  })

  it('keeps explicit source finalization as a zero-observation fallback', async () => {
    const sourceDocumentId = '44444444-4444-4444-8444-444444444444'
    const contractId = '77777777-7777-4777-8777-777777777777'
    const fullContract = buildRequirementExtractionContract('automotive.motor')
    const contract = { ...fullContract, fields: fullContract.fields.filter((field) => field.key === 'rated_power') }
    const run = {
      id: runId,
      caseId,
      baselineId,
      contractId,
      status: 'collecting',
      kind: 'initial',
      targetRequirementKeys: []
    } as RequirementExtractionRunEntity
    const source = {
      id: sourceDocumentId,
      caseId,
      name: '无电机参数命中的通用规范.pdf',
      status: 'recognized'
    } as LifecycleSourceDocumentEntity
    const collectingState = {
      id: '66666666-6666-4666-8666-666666666666',
      runId,
      caseId,
      baselineId,
      sourceDocumentId,
      status: 'collecting',
      observationCount: 0,
      searchedRequirementKeys: ['rated_power']
    } as RequirementExtractionSourceEntity
    const completedState = { ...collectingState, status: 'completed' } as RequirementExtractionSourceEntity
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity)) }
        if (entity === RequirementExtractionRunEntity) return { findOne: jest.fn(async () => run) }
        if (entity === LifecycleSourceDocumentEntity) return { findOne: jest.fn(async () => source) }
        if (entity === RequirementExtractionContractEntity) return {
          findOne: jest.fn(async () => ({ id: contractId, snapshot: contract } as RequirementExtractionContractEntity))
        }
        if (entity === RequirementObservationEntity) return { count: jest.fn(async () => 0) }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const sourceStates = {
      find: jest.fn(async () => collectingState),
      complete: jest.fn(async () => completedState)
    }
    const service = new RequirementExtractionService(store as never, {} as never, sourceStates as never)

    const result = await service.finalizeSource({
      caseId,
      baselineId,
      runId,
      sourceDocumentId,
      changeSummary: '该通用规范没有可保存的电机参数观察项，完成来源提取',
      scope
    })

    expect(sourceStates.complete).toHaveBeenCalledWith(manager, expect.objectContaining({
      runId,
      sourceDocumentId,
      observationCount: 0
    }))
    expect(result).toMatchObject({ status: 'completed', observationCount: 0 })
  })

  it('defers source finalization requested by a bounded group until exact coverage is complete', async () => {
    const sourceDocumentId = '44444444-4444-4444-8444-444444444445'
    const contractId = '77777777-7777-4777-8777-777777777778'
    const fullContract = buildRequirementExtractionContract('automotive.motor')
    const contract = { ...fullContract, fields: fullContract.fields.filter((field) => field.key === 'rated_power') }
    const run = {
      id: runId,
      caseId,
      baselineId,
      contractId,
      status: 'collecting',
      kind: 'initial',
      targetRequirementKeys: []
    } as RequirementExtractionRunEntity
    const source = { id: sourceDocumentId, caseId, name: '受控来源.pdf', status: 'recognized' } as LifecycleSourceDocumentEntity
    const collectingState = {
      id: '66666666-6666-4666-8666-666666666667',
      runId,
      caseId,
      baselineId,
      sourceDocumentId,
      status: 'collecting',
      observationCount: 0,
      searchedRequirementKeys: []
    } as RequirementExtractionSourceEntity
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity)) }
        if (entity === RequirementExtractionRunEntity) return { findOne: jest.fn(async () => run) }
        if (entity === LifecycleSourceDocumentEntity) return { findOne: jest.fn(async () => source) }
        if (entity === RequirementExtractionContractEntity) return {
          findOne: jest.fn(async () => ({ id: contractId, snapshot: contract } as RequirementExtractionContractEntity))
        }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const sourceStates = {
      find: jest.fn(async () => collectingState),
      complete: jest.fn()
    }
    const service = new RequirementExtractionService(store as never, {} as never, sourceStates as never)

    const result = await service.finalizeSource({
      caseId,
      baselineId,
      runId,
      sourceDocumentId,
      changeSummary: '局部分组尝试完成来源',
      scope
    })

    expect(sourceStates.complete).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      status: 'collecting',
      coverageComplete: false,
      finalizationDeferred: true,
      remainingRequirementKeys: ['rated_power']
    })
  })

  it('does not fail a whole source after any successful exact retrieval', async () => {
    const sourceDocumentId = '44444444-4444-4444-8444-444444444446'
    const run = {
      id: runId,
      caseId,
      baselineId,
      status: 'collecting'
    } as RequirementExtractionRunEntity
    const source = {
      id: sourceDocumentId,
      caseId,
      name: '受控来源.pdf',
      status: 'recognized'
    } as LifecycleSourceDocumentEntity
    const sourceState = {
      id: '66666666-6666-4666-8666-666666666668',
      runId,
      caseId,
      baselineId,
      sourceDocumentId,
      status: 'collecting',
      retrievalAttemptCount: 2,
      successfulRetrievalCount: 1,
      searchedRequirementKeys: ['rated_power']
    } as RequirementExtractionSourceEntity
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return {
          findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity))
        }
        if (entity === RequirementExtractionRunEntity) return { findOne: jest.fn(async () => run) }
        if (entity === LifecycleSourceDocumentEntity) return { findOne: jest.fn(async () => source) }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const sourceStates = {
      find: jest.fn(async () => sourceState),
      fail: jest.fn()
    }
    const service = new RequirementExtractionService(store as never, {} as never, sourceStates as never)

    await expect(service.reportSourceFailure({
      caseId,
      baselineId,
      runId,
      sourceDocumentId,
      errorCode: 'empty_field_query',
      message: 'A later field query returned no hits',
      changeSummary: 'Do not fail a readable governed source',
      scope
    })).rejects.toMatchObject({ code: 'source_failure_not_allowed_after_successful_retrieval' })
    expect(sourceStates.fail).not.toHaveBeenCalled()
  })

  it('returns the current candidate result when resolution is repeated', async () => {
    const run = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'extract-auto-motor-1',
      status: 'review_ready',
      diagnostics: {},
      createdAt: new Date('2026-01-01T00:00:00Z')
    } as RequirementExtractionRunEntity
    const runRepository = {
      findOne: jest.fn(async () => run),
      update: jest.fn()
    }
    const observationRepository = { count: jest.fn(async () => 2) }
    const candidateRepository = {
      find: jest.fn(async () => [
        { status: 'candidate' },
        { status: 'candidate' }
      ] as RequirementCandidateEntity[])
    }
    const conflictRepository = { count: jest.fn(async () => 0) }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity)) }
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementObservationEntity) return observationRepository
        if (entity === RequirementCandidateEntity) return candidateRepository
        if (entity === RequirementConflictGroupEntity) return conflictRepository
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never)

    const result = await service.resolveCandidates({
      caseId,
      baselineId,
      runId,
      changeSummary: '重复解析汽车驱动电机候选',
      scope
    })

    expect(result).toMatchObject({
      runId,
      status: 'review_ready',
      ready: true,
      replayed: true,
      observationCount: 2,
      candidateCount: 2,
      conflictCount: 0
    })
    expect(runRepository.update).not.toHaveBeenCalled()
  })

  it('returns delegation_required and does not claim candidate resolution while coverage is missing', async () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const run = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'coverage-gate-1',
      status: 'collecting',
      kind: 'initial',
      targetRequirementKeys: [],
      createdAt: new Date('2026-01-02T00:00:00Z')
    } as RequirementExtractionRunEntity
    const runRepository = {
      findOne: jest.fn()
        .mockResolvedValueOnce(run)
        .mockResolvedValueOnce(null),
      update: jest.fn()
    }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return {
          findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity))
        }
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementExtractionContractEntity) return {
          findOne: jest.fn(async () => ({ id: run.contractId, snapshot: contract } as RequirementExtractionContractEntity))
        }
        if (entity === LifecycleSourceDocumentEntity) return {
          find: jest.fn(async () => [{
            id: '55555555-5555-4555-8555-555555555555', caseId, sourceType: 'inquiry_form', createdAt: new Date()
          } as LifecycleSourceDocumentEntity])
        }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const sourceStates = { list: jest.fn(async () => []) }
    const delegation = {
      build: jest.fn(() => ({
        groups: [{
          targetRequirementKeys: ['rated_power'],
          sourceDocumentIds: ['55555555-5555-4555-8555-555555555555'],
          reason: 'coverage_missing',
          maxSearchCalls: 2,
          maxVisualCalls: 0,
          maxSourceDocuments: 1
        }],
        remainingPairCount: 1,
        targetRequirementKeys: ['rated_power']
      }))
    }
    const service = new RequirementExtractionService(
      store as never, {} as never, sourceStates as never, {} as never, undefined, delegation as never
    )

    const result = await service.resolveCandidates({
      caseId, baselineId, runId, changeSummary: 'Resolve only after exact-source coverage', scope
    })

    expect(result).toMatchObject({
      status: 'delegation_required',
      remainingPairCount: 1,
      nextAction: 'delegate_specialist'
    })
    expect(runRepository.update).not.toHaveBeenCalled()
  })

  it('rejects late extraction writes after the requirement baseline is locked', async () => {
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) {
          return { findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'locked' } as RequirementBaselineEntity)) }
        }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never)

    await expect(service.upsertObservation({
      caseId,
      baselineId,
      runId,
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      observationKey: 'late-write-1',
      rawAttribute: 'rated_power',
      rawValue: 150,
      polarity: 'asserted',
      evidence: { sourceType: 'technical_agreement', evidenceText: '150 kW' },
      changeSummary: 'Late Agent write after baseline lock',
      scope
    })).rejects.toMatchObject({
      code: 'requirement_baseline_locked',
      message: 'Requirement baseline is locked and no longer accepts extraction updates'
    })
  })

  it('rejects every late write from a superseded Run', async () => {
    const supersededRun = {
      id: runId, caseId, baselineId, status: 'superseded', createdAt: new Date('2026-01-01T00:00:00Z')
    } as RequirementExtractionRunEntity
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementBaselineEntity) return {
          findOne: jest.fn(async () => ({ id: baselineId, caseId, status: 'draft' } as RequirementBaselineEntity))
        }
        if (entity === RequirementExtractionRunEntity) return { findOne: jest.fn(async () => supersededRun) }
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never)

    await expect(service.upsertObservation({
      caseId,
      baselineId,
      runId,
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      observationKey: 'late-superseded-write-1',
      rawAttribute: 'rated_power',
      rawValue: 150,
      polarity: 'asserted',
      evidence: { sourceType: 'technical_agreement', evidenceText: '150 kW' },
      changeSummary: 'Late write from a superseded neutral test Run',
      scope
    })).rejects.toMatchObject({ code: 'extraction_run_superseded' })
  })

  it('finalizes a test run without activating or materializing it', async () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const run = {
      id: runId,
      caseId,
      baselineId,
      contractId: '44444444-4444-4444-8444-444444444444',
      requestId: 'test-run-1',
      status: 'review_ready',
      mode: 'test',
      diagnostics: {},
      createdAt: new Date('2026-01-01T00:00:00Z')
    } as RequirementExtractionRunEntity
    const baseline = { id: baselineId, caseId, status: 'draft', activeExtractionRunId: undefined } as RequirementBaselineEntity
    const runRepository = { findOne: jest.fn(async () => run), save: jest.fn(async (value: RequirementExtractionRunEntity) => value) }
    const contractRepository = { findOne: jest.fn(async () => ({ id: run.contractId, snapshot: contract } as RequirementExtractionContractEntity)) }
    const baselineRepository = { findOne: jest.fn(async () => baseline), save: jest.fn() }
    const emptyFindRepository = { find: jest.fn(async () => []) }
    const manager = {
      getRepository: (entity: Function) => {
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementExtractionContractEntity) return contractRepository
        if (entity === RequirementBaselineEntity) return baselineRepository
        if ([RequirementObservationEntity, RequirementCandidateEntity, RequirementConflictGroupEntity, RequirementItemEntity, LifecycleSourceDocumentEntity, RequirementExtractionSourceEntity].includes(entity as never)) return emptyFindRepository
        throw new Error(`Unexpected repository ${entity.name}`)
      }
    }
    const store = { transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager) }
    const activation = { activateCompletedRun: jest.fn() }
    const service = new RequirementExtractionService(store as never, {} as never, {} as never, activation as never)

    const result = await service.finalizeExtraction({
      caseId,
      baselineId,
      runId,
      changeSummary: 'Finalize isolated neutral test extraction',
      scope
    })

    expect(result).toMatchObject({ mode: 'test', status: 'completed', effective: false, nextAction: 'promote_or_discard' })
    expect(activation.activateCompletedRun).not.toHaveBeenCalled()
    expect(baselineRepository.save).not.toHaveBeenCalled()
    expect(baseline.activeExtractionRunId).toBeUndefined()
  })
})
