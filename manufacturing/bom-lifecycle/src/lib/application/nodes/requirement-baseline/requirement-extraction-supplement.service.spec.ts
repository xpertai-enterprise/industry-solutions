jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { buildRequirementExtractionContract, contractSnapshotToJson } from '../../../domain/requirement-extraction'
import {
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementObservationEntity
} from '../../../infrastructure/entities'
import { RequirementExtractionSupplementService } from './requirement-extraction-supplement.service'

describe('RequirementExtractionSupplementService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const caseId = '11111111-1111-4111-8111-111111111111'
  const baselineId = '22222222-2222-4222-8222-222222222222'
  const baseRunId = '33333333-3333-4333-8333-333333333333'
  const sourceA = '44444444-4444-4444-8444-444444444444'
  const sourceB = '55555555-5555-4555-8555-555555555555'

  it('creates an immutable child run, inherits observations and keeps the base run active', async () => {
    const baseline = {
      id: baselineId, caseId, status: 'draft', activeExtractionRunId: baseRunId
    } as RequirementBaselineEntity
    const baseRun = {
      id: baseRunId, caseId, baselineId, contractId: '66666666-6666-4666-8666-666666666666',
      requestId: 'base-request', status: 'completed', kind: 'initial', sequence: 1, diagnostics: {}
    } as RequirementExtractionRunEntity
    const childRun = {
      ...baseRun,
      id: '77777777-7777-4777-8777-777777777777',
      createdAt: new Date(),
      requestId: 'supplement-request',
      status: 'collecting',
      kind: 'supplemental',
      baseRunId,
      rootRunId: baseRunId,
      sequence: 2,
      targetRequirementKeys: ['power_factor'],
      targetSourceDocumentIds: [sourceA],
      supplementReason: 'missing'
    } as RequirementExtractionRunEntity
    const contract = {
      id: baseRun.contractId,
      snapshot: contractSnapshotToJson(buildRequirementExtractionContract('automotive.motor'))
    } as RequirementExtractionContractEntity
    const observation = {
      id: '88888888-8888-4888-8888-888888888888', runId: baseRunId, caseId, baselineId,
      sourceDocumentId: sourceB, observationKey: 'rated-power', rawAttribute: '额定功率',
      suggestedRequirementKey: 'rated_power', mappedRequirementKey: 'rated_power', rawValue: 160,
      scopeId: 'case', polarity: 'asserted', status: 'mapped', evidence: { sourceType: 'inquiry_form', evidenceText: '额定功率 160 kW' }
    } as RequirementObservationEntity
    const sourceStates = [sourceA, sourceB].map((sourceDocumentId, index) => ({
      id: `99999999-9999-4999-8999-99999999999${index}`,
      runId: baseRunId, caseId, baselineId, sourceDocumentId, sourceName: `source-${index + 1}`,
      status: 'completed', observationCount: index, retrievalAttemptCount: 1, successfulRetrievalCount: 1,
      searchedRequirementKeys: ['rated_power'], gapSearchAttemptCount: 0, gapSearchRequirementKeys: [],
      changeSummary: 'completed', completedAt: new Date()
    })) as RequirementExtractionSourceEntity[]

    const baselineRepository = { findOne: jest.fn(async () => baseline), save: jest.fn(async (value) => value) }
    const runRepository = {
      findOne: jest.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(baseRun)
        .mockResolvedValueOnce(baseRun),
      find: jest.fn(async () => []),
      create: jest.fn((value) => value),
      save: jest.fn(async () => childRun)
    }
    const observationRepository = {
      find: jest.fn(async () => [observation]), create: jest.fn((value) => value), save: jest.fn(async (value) => value)
    }
    const sourceStateRepository = {
      find: jest.fn(async () => sourceStates), create: jest.fn((value) => value), save: jest.fn(async (value) => value)
    }
    const repositories = new Map<Function, unknown>([
      [RequirementBaselineEntity, baselineRepository],
      [RequirementExtractionRunEntity, runRepository],
      [RequirementExtractionContractEntity, { findOne: jest.fn(async () => contract) }],
      [LifecycleSourceDocumentEntity, { find: jest.fn(async () => [{ id: sourceA }, { id: sourceB }]) }],
      [RequirementObservationEntity, observationRepository],
      [RequirementExtractionSourceEntity, sourceStateRepository]
    ])
    const manager = { getRepository: (entity: Function) => repositories.get(entity) }
    const store = {
      assertActionAvailable: jest.fn(),
      requireCase: jest.fn(async () => ({ id: caseId, baselineId, stage: 'difference_review' })),
      transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager)
    }
    const service = new RequirementExtractionSupplementService(store as never)

    const result = await service.startSupplement({
      caseId, baselineId, baseRunId, requestId: 'supplement-request',
      targetRequirementKeys: ['power_factor'], sourceDocumentIds: [sourceA], reason: 'missing',
      changeSummary: '针对性补提功率因数', scope
    })

    expect(result).toMatchObject({
      runId: childRun.id,
      baseRunId,
      sequence: 2,
      disposition: 'created',
      created: true,
      resumable: true,
      inheritedObservationCount: 1,
      inheritedSourceCount: 1
    })
    expect(baseline.activeExtractionRunId).toBe(baseRunId)
    expect(observationRepository.save).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ runId: childRun.id, provenance: 'inherited', originObservationId: observation.id })
    ]))
    expect(sourceStateRepository.save).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ sourceDocumentId: sourceB, status: 'completed' })
    ]))
  })

  it('returns the authoritative pending supplemental run and reports immutable target gaps', async () => {
    const baseline = {
      id: baselineId, caseId, status: 'draft', activeExtractionRunId: baseRunId
    } as RequirementBaselineEntity
    const pendingRun = {
      id: '77777777-7777-4777-8777-777777777777',
      caseId,
      baselineId,
      contractId: '66666666-6666-4666-8666-666666666666',
      requestId: 'pending-request',
      status: 'collecting',
      kind: 'supplemental',
      baseRunId,
      rootRunId: baseRunId,
      sequence: 2,
      targetRequirementKeys: ['power_factor'],
      targetSourceDocumentIds: [sourceA],
      supplementReason: 'missing',
      createdAt: new Date()
    } as RequirementExtractionRunEntity
    const baselineRepository = { findOne: jest.fn(async () => baseline) }
    const runRepository = {
      findOne: jest.fn(async () => null),
      find: jest.fn(async () => [pendingRun])
    }
    const repositories = new Map<Function, unknown>([
      [RequirementBaselineEntity, baselineRepository],
      [RequirementExtractionRunEntity, runRepository]
    ])
    const manager = { getRepository: (entity: Function) => repositories.get(entity) }
    const store = {
      assertActionAvailable: jest.fn(),
      requireCase: jest.fn(async () => ({ id: caseId, baselineId, stage: 'difference_review' })),
      transaction: (work: (value: typeof manager) => Promise<unknown>) => work(manager)
    }
    const service = new RequirementExtractionSupplementService(store as never)

    const result = await service.startSupplement({
      caseId,
      baselineId,
      baseRunId,
      requestId: 'different-request',
      targetRequirementKeys: ['power_factor', 'shaft_extension_spec'],
      sourceDocumentIds: [sourceA, sourceB],
      reason: 'user_requested',
      changeSummary: '继续补提轴伸与功率因数',
      scope
    })

    expect(result).toMatchObject({
      runId: pendingRun.id,
      disposition: 'existing_pending',
      created: false,
      resumed: true,
      resumable: false,
      uncoveredTargetRequirementKeys: ['shaft_extension_spec'],
      uncoveredSourceDocumentIds: [sourceB]
    })
    expect(result.nextAction).toContain('Do not write uncovered targets')
    expect(runRepository.findOne).toHaveBeenCalledTimes(1)
  })
})
