jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import {
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import { assertSourceTypeAllowed, InquiryLifecycleService } from './inquiry-lifecycle.service'
import type { LifecycleStore } from '../../core/lifecycle-store.service'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'

describe('InquiryLifecycleService template source gate', () => {
  it('accepts contract and BOM evidence while rejecting unrelated source types for the technical-notice template', () => {
    const caseEntity = { flowTemplateKey: 'technical_notice_bom_change' } as LifecycleCaseEntity
    expect(() => assertSourceTypeAllowed(caseEntity, 'technical_notice')).not.toThrow()
    expect(() => assertSourceTypeAllowed(caseEntity, 'contract')).not.toThrow()
    expect(() => assertSourceTypeAllowed(caseEntity, 'bom')).not.toThrow()
    expect(() => assertSourceTypeAllowed(caseEntity, 'drawing')).toThrow('requires a technical notice')
  })
})

describe('InquiryLifecycleService draft baseline ensure', () => {
  it('reuses the current draft baseline without checking a stale revision or creating another version', async () => {
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      stage: 'difference_review',
      status: 'reviewing',
      revision: 9
    } as LifecycleCaseEntity
    const baseline = {
      id: caseEntity.baselineId,
      caseId: caseEntity.id,
      revision: 1,
      status: 'draft'
    } as RequirementBaselineEntity
    const caseRepository = { findOne: jest.fn(async () => caseEntity) }
    const baselineRepository = { findOne: jest.fn(async () => baseline), count: jest.fn(), create: jest.fn(), save: jest.fn() }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === LifecycleCaseEntity) return caseRepository
        if (entity === RequirementBaselineEntity) return baselineRepository
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const store = {
      transaction: jest.fn(async (work: (entityManager: EntityManager) => Promise<unknown>) => work(manager)),
      assertActionAvailable: jest.fn(),
      replay: jest.fn(),
      aggregate: jest.fn(),
      saveAggregate: jest.fn(),
      record: jest.fn()
    } as unknown as LifecycleStore
    const service = new InquiryLifecycleService(store, new FlowTemplateRegistry(), {} as never, {} as never)

    const result = await service.ensureDraftBaseline({
      caseId: caseEntity.id,
      expectedRevision: 1,
      changeSummary: 'Ensure the current neutral draft baseline',
      idempotencyKey: 'ensure-neutral-baseline-1',
      scope
    })

    expect(result).toMatchObject({
      baselineId: baseline.id,
      caseRevision: 9,
      disposition: 'existing_active',
      nextAction: 'start_requirement_extraction'
    })
    expect(store.aggregate).not.toHaveBeenCalled()
    expect(baselineRepository.save).not.toHaveBeenCalled()
    expect(store.record).not.toHaveBeenCalled()
  })
})

describe('InquiryLifecycleService requirement candidate upsert', () => {
  it('overwrites the stable baseline requirement key without asserting or advancing the Case revision', async () => {
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      stage: 'difference_review',
      status: 'reviewing',
      revision: 12
    } as LifecycleCaseEntity
    const baseline = { id: caseEntity.baselineId, caseId: caseEntity.id, status: 'draft' } as RequirementBaselineEntity
    const existing = {
      id: '33333333-3333-4333-8333-333333333333',
      caseId: caseEntity.id,
      baselineId: caseEntity.baselineId,
      requirementKey: 'bearing_de',
      normalizedValue: 'old'
    } as RequirementItemEntity
    const requirementRepository = {
      findOne: jest.fn(async () => existing),
      create: jest.fn((input: object) => input as RequirementItemEntity),
      save: jest.fn(async (input: RequirementItemEntity) => input)
    }
    const baselineRepository = { findOne: jest.fn(async () => baseline) }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === RequirementBaselineEntity) return baselineRepository
        if (entity === RequirementItemEntity) return requirementRepository
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const store = {
      transaction: jest.fn(async (work: (entityManager: EntityManager) => Promise<unknown>) => work(manager)),
      assertActionAvailable: jest.fn(),
      replay: jest.fn(async () => undefined),
      requireCase: jest.fn(async () => caseEntity),
      aggregate: jest.fn(() => { throw new Error('Case aggregate must not be touched') }),
      saveAggregate: jest.fn(),
      receipt: jest.fn((_case, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId: caseEntity.id, revision: caseEntity.revision,
        status, stage: caseEntity.stage, changedIds
      })),
      record: jest.fn(async () => undefined)
    } as unknown as LifecycleStore
    const service = new InquiryLifecycleService(store, new FlowTemplateRegistry())

    const result = await service.upsertRequirement({
      caseId: caseEntity.id,
      baselineId: caseEntity.baselineId!,
      requirementKey: 'bearing_de',
      category: 'mechanical_structure',
      rawValue: '6318/C3',
      normalizedValue: '6318/C3',
      status: 'candidate',
      riskLevel: 'low',
      confidence: 0.95,
      evidence: [{ sourceType: 'technical_agreement', evidenceText: 'DE bearing 6318/C3' }],
      changeSummary: '覆盖 DE 轴承候选',
      idempotencyKey: 'requirement-bearing-de-1',
      scope: { tenantId: 'tenant-1' }
    })

    expect(store.aggregate).not.toHaveBeenCalled()
    expect(store.saveAggregate).not.toHaveBeenCalled()
    expect(requirementRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: existing.id,
      normalizedValue: '6318/C3'
    }))
    expect(result.revision).toBe(12)
    expect(store.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      eventType: 'RequirementUpdated',
      payload: { changeSummary: '覆盖 DE 轴承候选' }
    }))
  })
})

describe('InquiryLifecycleService source document batch registration', () => {
  it('skips already linked documents and advances the Case revision once for the batch', async () => {
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      stage: 'inquiry_draft',
      status: 'draft',
      revision: 3,
      flowTemplateKey: 'full_lifecycle',
      flowTemplateVersion: 3
    } as LifecycleCaseEntity
    const sourceRepository = {
      find: jest.fn(async () => [{ knowledgeDocumentId: 'document-1' } as LifecycleSourceDocumentEntity]),
      create: jest.fn((input: object) => input as LifecycleSourceDocumentEntity),
      save: jest.fn(async (input: LifecycleSourceDocumentEntity) => ({ ...input, id: 'source-2' }))
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === LifecycleSourceDocumentEntity) return sourceRepository
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const aggregate = {
      assertRevision: jest.fn(),
      transition: jest.fn()
    }
    const savedCase = { ...caseEntity, stage: 'evidence_processing', revision: 4 } as LifecycleCaseEntity
    const store = {
      transaction: jest.fn(async (work: (entityManager: EntityManager) => Promise<unknown>) => work(manager)),
      assertActionAvailable: jest.fn((entity: LifecycleCaseEntity, key: string) => new FlowTemplateRegistry().assertActionAvailable(entity.flowTemplateKey, entity.flowTemplateVersion, key)),
      replay: jest.fn(async () => undefined),
      requireCase: jest.fn(async () => caseEntity),
      aggregate: jest.fn(() => aggregate),
      saveAggregate: jest.fn(async () => savedCase),
      receipt: jest.fn((_case, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId: savedCase.id, revision: savedCase.revision,
        status, stage: savedCase.stage, changedIds
      })),
      record: jest.fn(async () => undefined)
    } as unknown as LifecycleStore
    const service = new InquiryLifecycleService(store, new FlowTemplateRegistry(), {} as never, {} as never)

    const result = await service.registerSources({
      caseId: caseEntity.id,
      expectedRevision: 3,
      changeSummary: 'Link every controlled document in the selected catalog',
      idempotencyKey: 'link-all-source-documents-001',
      scope: { tenantId: 'tenant-1' },
      sources: [{
        sourceType: 'technical_agreement', name: 'agreement.pdf', knowledgebaseId: 'kb-1', knowledgeDocumentId: 'document-1'
      }, {
        sourceType: 'drawing', name: 'drawing.pdf', knowledgebaseId: 'kb-1', knowledgeDocumentId: 'document-2'
      }]
    })

    expect(aggregate.assertRevision).toHaveBeenCalledWith(3)
    expect(aggregate.transition).toHaveBeenCalledWith('evidence_processing')
    expect(sourceRepository.save).toHaveBeenCalledTimes(1)
    expect(sourceRepository.save).toHaveBeenCalledWith(expect.objectContaining({ knowledgeDocumentId: 'document-2' }))
    expect(store.saveAggregate).toHaveBeenCalledTimes(1)
    expect(store.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      eventType: 'SourceDocumentBatchRegistered',
      payload: expect.objectContaining({ requestedCount: 2, linkedCount: 1, skippedCount: 1 })
    }))
    expect(result).toMatchObject({ revision: 4, changedIds: ['source-2'] })
  })
})

describe('InquiryLifecycleService requirement baseline locking', () => {
  it('locks the completed snapshot and fails unfinished supplemental extraction in the same transaction', async () => {
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
    const caseId = '11111111-1111-4111-8111-111111111111'
    const baselineId = '22222222-2222-4222-8222-222222222222'
    const activeRunId = '33333333-3333-4333-8333-333333333333'
    const supplementRunId = '44444444-4444-4444-8444-444444444444'
    const caseEntity = {
      id: caseId,
      baselineId,
      stage: 'difference_review',
      status: 'reviewing',
      revision: 7,
      versionBundle: {}
    } as LifecycleCaseEntity
    const baseline = {
      id: baselineId,
      caseId,
      revision: 2,
      status: 'draft',
      changeSummary: 'Current requirement baseline',
      activeExtractionRunId: activeRunId
    } as RequirementBaselineEntity
    const item = {
      id: '55555555-5555-4555-8555-555555555555',
      caseId,
      baselineId,
      extractionRunId: activeRunId,
      requirementKey: 'rated_power',
      category: 'electrical_performance',
      rawValue: 150,
      normalizedValue: 150,
      unit: 'kW',
      status: 'candidate',
      riskLevel: 'medium',
      confidence: 0.94,
      confidenceBand: 'high',
      evidence: [{ sourceType: 'technical_agreement', evidenceText: 'Rated power 150 kW' }]
    } as RequirementItemEntity
    const activeRun = {
      id: activeRunId,
      caseId,
      baselineId,
      status: 'completed',
      diagnostics: { blockingIssues: [] }
    } as RequirementExtractionRunEntity
    const supplementRun = {
      id: supplementRunId,
      caseId,
      baselineId,
      kind: 'supplemental',
      status: 'collecting',
      diagnostics: {}
    } as RequirementExtractionRunEntity
    const baselineRepository = {
      findOne: jest.fn(async () => baseline),
      save: jest.fn(async (input: RequirementBaselineEntity) => input)
    }
    const requirementRepository = {
      find: jest.fn(async () => [item]),
      save: jest.fn(async (input: RequirementItemEntity) => input)
    }
    const runRepository = {
      findOne: jest.fn(async () => activeRun),
      find: jest.fn(async () => [supplementRun]),
      save: jest.fn(async (input: RequirementExtractionRunEntity[]) => input)
    }
    const sourceStateRepository = { update: jest.fn(async () => ({ affected: 1 })) }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === RequirementBaselineEntity) return baselineRepository
        if (entity === RequirementItemEntity) return requirementRepository
        if (entity === RequirementExtractionRunEntity) return runRepository
        if (entity === RequirementExtractionSourceEntity) return sourceStateRepository
        throw new Error('Unexpected repository')
      })
    } as unknown as EntityManager
    const aggregate = {
      assertRevision: jest.fn(),
      bindVersions: jest.fn(),
      transition: jest.fn()
    }
    const savedCase = { ...caseEntity, stage: 'baseline_locked', status: 'locked', revision: 8 } as LifecycleCaseEntity
    const store = {
      transaction: jest.fn(async (work: (entityManager: EntityManager) => Promise<unknown>) => work(manager)),
      assertActionAvailable: jest.fn(),
      replay: jest.fn(async () => undefined),
      requireCase: jest.fn(async () => caseEntity),
      aggregate: jest.fn(() => aggregate),
      saveAggregate: jest.fn(async () => savedCase),
      receipt: jest.fn((_case, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId, revision: savedCase.revision, status, stage: savedCase.stage, changedIds
      })),
      record: jest.fn(async () => undefined)
    } as unknown as LifecycleStore
    const featureSnapshots = {
      buildLockedBaselineSnapshot: jest.fn(async () => ({
        id: '66666666-6666-4666-8666-666666666666',
        revision: 1,
        contentHash: 'feature-snapshot-hash'
      }))
    }
    const service = new InquiryLifecycleService(store, new FlowTemplateRegistry(), {} as never, featureSnapshots as never)

    const result = await service.lockBaseline({
      caseId,
      baselineId,
      expectedRevision: 7,
      changeSummary: 'Lock the current completed extraction snapshot',
      idempotencyKey: 'lock-baseline-1',
      scope
    })

    expect(supplementRun).toMatchObject({
      status: 'failed',
      failureMessage: 'Supplemental extraction was stopped because the requirement baseline was locked.'
    })
    expect(supplementRun.diagnostics).toMatchObject({ termination: { code: 'baseline_locked' } })
    expect(runRepository.save).toHaveBeenCalledWith([supplementRun])
    expect(sourceStateRepository.update).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ status: 'failed', errorCode: 'baseline_locked' })
    )
    expect(baseline).toMatchObject({ status: 'locked' })
    expect(item).toMatchObject({ status: 'confirmed', reviewedById: 'user-1' })
    expect(result.changedIds).toEqual([baselineId, supplementRunId])
    expect(store.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      eventType: 'RequirementBaselineLocked',
      payload: expect.objectContaining({
        terminatedSupplementCount: 1,
        terminatedSupplementIds: [supplementRunId]
      })
    }))
  })
})
