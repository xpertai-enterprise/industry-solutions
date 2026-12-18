jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import {
  LifecycleCaseEntity,
  RequirementBaselineEntity,
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  RequirementExtractionRunEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import { RequirementExtractionActivationService } from './requirement-extraction-activation.service'

describe('RequirementExtractionActivationService', () => {
  it('promotes a completed test run only after the explicit human action and keeps the Case stage unchanged', async () => {
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      stage: 'difference_review',
      status: 'reviewing',
      revision: 4
    } as LifecycleCaseEntity
    const baseline = {
      id: caseEntity.baselineId,
      caseId: caseEntity.id,
      revision: 1,
      status: 'draft'
    } as RequirementBaselineEntity
    const run = {
      id: '33333333-3333-4333-8333-333333333333',
      caseId: caseEntity.id,
      baselineId: baseline.id,
      contractId: '44444444-4444-4444-8444-444444444444',
      mode: 'test',
      status: 'completed',
      diagnostics: {}
    } as RequirementExtractionRunEntity
    const candidate = {
      id: '55555555-5555-4555-8555-555555555555',
      scopeKey: 'tenant-1:org-1',
      runId: run.id,
      caseId: caseEntity.id,
      baselineId: baseline.id,
      scopeId: 'case',
      requirementKey: 'rated_power',
      category: 'electrical_performance',
      rawValues: [150],
      normalizedValue: 150,
      unit: 'kW',
      status: 'candidate',
      riskLevel: 'medium',
      decisionConfidence: 0.94,
      confidenceBreakdown: {},
      evidence: [{ sourceType: 'technical_agreement', evidenceText: 'Rated power 150 kW' }],
      active: true
    } as RequirementCandidateEntity
    const caseRepository = { findOne: jest.fn(async () => caseEntity) }
    const baselineRepository = { findOne: jest.fn(async () => baseline), save: jest.fn(async (value) => value) }
    const runRepository = { findOne: jest.fn(async () => run), save: jest.fn(async (value) => value) }
    const candidateRepository = { find: jest.fn(async () => [candidate]) }
    const conflictRepository = { find: jest.fn(async () => [] as RequirementConflictGroupEntity[]) }
    const requirementRepository = {
      find: jest.fn(async () => [] as RequirementItemEntity[]),
      create: jest.fn((value: object) => value as RequirementItemEntity),
      save: jest.fn(async (value) => value)
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === LifecycleCaseEntity) return caseRepository
        if (entity === RequirementBaselineEntity) return baselineRepository
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementCandidateEntity) return candidateRepository
        if (entity === RequirementConflictGroupEntity) return conflictRepository
        if (entity === RequirementItemEntity) return requirementRepository
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const aggregate = { assertRevision: jest.fn(), touch: jest.fn() }
    const savedCase = { ...caseEntity, revision: 5 }
    const store = {
      transaction: jest.fn(async (work: (entityManager: EntityManager) => Promise<unknown>) => work(manager)),
      replay: jest.fn(async () => undefined),
      aggregate: jest.fn(() => aggregate),
      saveAggregate: jest.fn(async () => savedCase),
      receipt: jest.fn(() => ({
        aggregateType: 'RequirementExtractionRun',
        aggregateId: run.id,
        caseId: caseEntity.id,
        revision: 5,
        status: 'active',
        stage: caseEntity.stage,
        changedIds: [baseline.id, run.id]
      })),
      record: jest.fn(async () => undefined)
    }
    const service = new RequirementExtractionActivationService(store as never)

    const result = await service.promote({
      caseId: caseEntity.id,
      baselineId: baseline.id,
      runId: run.id,
      expectedRevision: 4,
      idempotencyKey: 'promote-neutral-test-run-1',
      changeSummary: 'Promote the reviewed neutral test extraction result',
      scope
    })

    expect(aggregate.assertRevision).toHaveBeenCalledWith(4)
    expect(aggregate.touch).toHaveBeenCalledTimes(1)
    expect(baseline.activeExtractionRunId).toBe(run.id)
    expect(run.promotedAt).toBeInstanceOf(Date)
    expect(requirementRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      requirementKey: 'rated_power',
      extractionRunId: run.id,
      status: 'candidate'
    }))
    expect(savedCase.stage).toBe('difference_review')
    expect(result).toMatchObject({ extractionRunId: run.id, mode: 'test', effective: true, disposition: 'promoted' })
  })

  it('rejects late activation from an older completed Run', async () => {
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
    const baseline = {
      id: '22222222-2222-4222-8222-222222222222',
      caseId: '11111111-1111-4111-8111-111111111111',
      status: 'draft',
      activeExtractionRunId: '55555555-5555-4555-8555-555555555555'
    } as RequirementBaselineEntity
    const oldRun = {
      id: '33333333-3333-4333-8333-333333333333',
      caseId: baseline.caseId,
      baselineId: baseline.id,
      kind: 'initial',
      status: 'completed',
      createdAt: new Date('2026-01-01T00:00:00Z')
    } as RequirementExtractionRunEntity
    const activeRun = {
      id: baseline.activeExtractionRunId,
      caseId: baseline.caseId,
      baselineId: baseline.id,
      status: 'completed',
      createdAt: new Date('2026-01-02T00:00:00Z')
    } as RequirementExtractionRunEntity
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => baseline) }
        if (entity === LifecycleCaseEntity) return { findOne: jest.fn(async () => ({ id: baseline.caseId, baselineId: baseline.id })) }
        if (entity === RequirementExtractionRunEntity) return { findOne: jest.fn(async () => activeRun) }
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const service = new RequirementExtractionActivationService({} as never)

    await expect(service.activateCompletedRun(manager, oldRun, scope, 'Late activation')).rejects.toMatchObject({
      code: 'extraction_run_obsolete'
    })
  })
})
