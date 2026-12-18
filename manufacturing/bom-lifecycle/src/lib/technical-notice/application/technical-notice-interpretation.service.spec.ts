jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import {
  CaseFeatureSnapshotEntity,
  CaseMasterDataContextEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  PbomSelectionEntity,
  RequirementBaselineEntity,
  RequirementItemEntity
} from '../../infrastructure/entities'
import { LifecycleCaseAggregate } from '../../domain/lifecycle-case.aggregate'
import {
  BomChangePlanEntity,
  ComponentReferenceResolutionEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity,
  TechnicalNoticeOperationReceiptEntity
} from '../infrastructure/technical-notice.entities'
import { TechnicalNoticeInterpretationService } from './technical-notice-interpretation.service'

describe('TechnicalNoticeInterpretationService current notice mutations', () => {
  it('preserves out-of-contract notice Features as review diagnostics without delaying PBOM identity extraction', async () => {
    const interpretation = {
      id: '11111111-1111-4111-8111-111111111111',
      caseId: '22222222-2222-4222-8222-222222222222',
      revision: 1,
      current: true,
      status: 'draft',
      sourceDocumentIds: ['33333333-3333-4333-8333-333333333333'],
      contractSnapshot: {
        superBomSnapshot: { familyKey: 'AUTO_DRIVE_UNIT', versionId: '44444444-4444-4444-8444-444444444444', version: '2.2.1', contentHash: 'hash' },
        identityFields: ['target_bom_number'],
        operationTypes: [],
        nonBomCategories: [],
        evidenceContract: 'technical-notice-evidence',
        contractKind: 'technical-notice-interpretation',
        referenceResolutionContract: 'technical-notice-reference-resolution',
        featureContracts: [{
          featureKey: 'functional_safety_level', name: 'Functional safety level', ownerKind: 'root', valueType: 'enum',
          options: [{ code: 'ASIL_B', value: 'ASIL_B' }, { code: 'ASIL_C', value: 'ASIL_C' }], aliases: [],
          required: true, missingPolicy: 'block', matchPolicy: {}, sourceBindings: []
        }]
      },
      identityCount: 0,
      featureCount: 0,
      clauseCount: 0,
      nonBomCount: 0,
      sourceFailureCount: 0,
      blockerCount: 0,
      blockers: []
    }
    const savedItems: Array<Record<string, unknown>> = []
    const savedReceipts: Array<Record<string, unknown>> = []
    let itemSequence = 0
    const interpretationRepository = {
      findOne: jest.fn(async () => interpretation),
      save: jest.fn(async (entity) => entity)
    }
    const itemRepository = {
      findOne: jest.fn(async () => undefined),
      find: jest.fn(async () => savedItems),
      create: jest.fn((entity) => ({ id: `item-${++itemSequence}`, ...entity })),
      save: jest.fn(async (entity) => {
        savedItems.push(entity)
        return entity
      })
    }
    const receiptRepository = {
      findOne: jest.fn(async ({ where }: { where: { targetId: string; operationId: string } }) => savedReceipts.find((receipt) =>
        receipt['targetId'] === where.targetId && receipt['operationId'] === where.operationId
      )),
      find: jest.fn(async () => savedReceipts),
      create: jest.fn((entity) => entity),
      save: jest.fn(async (entity) => {
        savedReceipts.push(entity)
        return entity
      })
    }
    const sourceRepository = {
      find: jest.fn(async () => [{
        id: '33333333-3333-4333-8333-333333333333',
        sourceType: 'technical_notice',
        contentHash: 'source-hash'
      }])
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === TechnicalNoticeInterpretationEntity) return interpretationRepository
        if (entity === TechnicalNoticeInterpretationItemEntity) return itemRepository
        if (entity === TechnicalNoticeOperationReceiptEntity) return receiptRepository
        if (entity === LifecycleSourceDocumentEntity) return sourceRepository
        if (entity === PbomSelectionEntity) return { findOne: jest.fn(async () => ({ id: 'selected-pbom-1', current: true })) }
        throw new Error(`Unexpected repository ${String(entity)}`)
      })
    }
    const caseEntity = {
      id: interpretation.caseId,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    const store = {
      transaction: jest.fn(async (handler) => handler(manager)),
      requireCase: jest.fn(async () => caseEntity),
      record: jest.fn(async () => undefined),
      receipt: jest.fn(() => ({ status: 'recorded' }))
    }
    const service = new TechnicalNoticeInterpretationService(store as never, {} as never)
    const evidence = [{
      sourceDocumentId: '33333333-3333-4333-8333-333333333333',
      sourceType: 'technical_notice' as const,
      contentHash: 'source-hash',
      sourceBlockIds: [],
      evidenceText: 'Functional safety level ASIL_D',
      extractionMethod: 'text' as const
    }]

    const first = await service.put({
      targetId: interpretation.id,
      baseRevision: 1,
      action: 'notice_put_facts',
      operationId: 'notice-batch-first',
      changeSummary: 'Save target identity and ingress protection',
      items: [{
        clientItemId: 'identity-target-bom',
        item: { kind: 'identity', value: { field: 'target_bom_number', rawValue: 'AUTO-BOM-001', normalizedValue: 'AUTO-BOM-001' } },
        evidence
      }, {
        clientItemId: 'feature-functional-safety',
        item: { kind: 'feature', value: { featureKey: 'functional_safety_level', ownerType: 'root', rawValue: 'ASIL_D', normalizedValue: 'ASIL_D' } },
        evidence
      }],
      scope: {}
    })

    expect(first).toMatchObject({
      status: 'saved',
      revision: 2,
      acceptedCount: 2,
      rejectedCount: 0,
      results: [
        { clientItemId: 'identity-target-bom', status: 'created' },
        {
          clientItemId: 'feature-functional-safety',
          status: 'created',
          requiresReview: true,
          diagnostic: expect.objectContaining({
            code: 'feature_value_outside_super_bom_options',
            featureKey: 'functional_safety_level',
            receivedValue: 'ASIL_D'
          })
        }
      ]
    })
    expect(savedItems).toHaveLength(2)
    expect(savedItems.find((item) => item['kind'] === 'feature')).toMatchObject({ reviewStatus: 'conflict' })
    expect(store.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      payload: expect.objectContaining({ changeSummary: expect.any(String) })
    }))
  })

  it('rotates current baseline/PBOM pointers atomically and replays the same reparse generation', async () => {
    const caseEntity = {
      id: '22222222-2222-4222-8222-222222222222',
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5,
      stage: 'baseline_locked',
      revision: 4,
      baselineId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      pbomMatchRunId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      pbomSelectionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      selectedPbomRootId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      blockers: [],
      versionBundle: {
        requirementBaselineRevision: 1,
        caseFeatureSnapshotRevision: 1,
        pbomSelectionRevision: 1,
        pbomContentHash: 'old-pbom-hash',
        masterDataContextRevision: 1,
        superBomContentHash: 'super-bom-hash'
      }
    }
    const oldInterpretation = {
      id: '11111111-1111-4111-8111-111111111111', caseId: caseEntity.id, artifactRevision: 1,
      revision: 6, current: true, status: 'draft'
    }
    const oldPlan = { id: 'plan-1', caseId: caseEntity.id, current: true, status: 'review_ready' }
    const oldSelection = { id: caseEntity.pbomSelectionId, caseId: caseEntity.id, current: true }
    const oldResolution = { id: 'resolution-1', caseId: caseEntity.id, current: true }
    const interpretations: Array<Record<string, unknown>> = [oldInterpretation]
    let createdCount = 0
    const interpretationRepository = {
      findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => interpretations.find((item) =>
        (!where.id || item.id === where.id) && (!('current' in where) || item.current === where.current)
      )),
      find: jest.fn(async () => interpretations.filter((item) => item.current === true)),
      count: jest.fn(async () => interpretations.length),
      create: jest.fn((entity) => ({ id: `new-interpretation-${++createdCount}`, ...entity })),
      save: jest.fn(async (entity) => {
        const entries = Array.isArray(entity) ? entity : [entity]
        for (const entry of entries) {
          const index = interpretations.findIndex((item) => item.id === entry.id)
          if (index >= 0) interpretations[index] = entry
          else interpretations.push(entry)
        }
        return entity
      })
    }
    const planRepository = {
      findOne: jest.fn(async () => oldPlan),
      find: jest.fn(async () => oldPlan.current ? [oldPlan] : []),
      save: jest.fn(async (entity) => entity)
    }
    const selectionRepository = {
      find: jest.fn(async () => oldSelection.current ? [oldSelection] : []),
      save: jest.fn(async (entity) => entity)
    }
    const resolutionRepository = {
      find: jest.fn(async () => oldResolution.current ? [oldResolution] : []),
      save: jest.fn(async (entity) => entity)
    }
    const context = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      caseId: caseEntity.id,
      current: true,
      superBomVersionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      superBomVersion: '2.2.1',
      superBomContentHash: 'super-bom-hash'
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === LifecycleCaseEntity) return { findOne: jest.fn(async () => caseEntity), save: jest.fn(async (value) => value) }
        if (entity === TechnicalNoticeInterpretationEntity) return interpretationRepository
        if (entity === BomChangePlanEntity) return planRepository
        if (entity === PbomSelectionEntity) return selectionRepository
        if (entity === ComponentReferenceResolutionEntity) return resolutionRepository
        if (entity === CaseMasterDataContextEntity) return { findOne: jest.fn(async () => context) }
        if (entity === LifecycleSourceDocumentEntity) return { find: jest.fn(async () => [{ id: 'source-1', sourceType: 'technical_notice' }]) }
        if (entity === TechnicalNoticeInterpretationItemEntity) return { create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
        throw new Error(`Unexpected repository ${String(entity)}`)
      })
    }
    let replayReceipt: Record<string, unknown> | undefined
    const saveAggregate = jest.fn(async (_manager, entity, aggregate: LifecycleCaseAggregate) => {
      Object.assign(entity, aggregate.snapshot)
      return entity
    })
    const record = jest.fn(async (_manager, event) => {
      replayReceipt = event.receipt
    })
    const store = {
      transaction: jest.fn(async (handler) => handler(manager)),
      replay: jest.fn(async () => replayReceipt),
      requireCase: jest.fn(async () => caseEntity),
      aggregate: jest.fn((entity) => LifecycleCaseAggregate.restore(entity)),
      saveAggregate,
      record,
      receipt: jest.fn((entity, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId: entity.id, revision: entity.revision, status, stage: entity.stage, changedIds
      }))
    }
    const contractBuilder = {
      build: jest.fn(() => ({
        contentHash: 'contract-hash',
        contract: { featureContracts: [], identityFields: [], operationTypes: [], nonBomCategories: [] }
      }))
    }
    const service = new TechnicalNoticeInterpretationService(store as never, contractBuilder as never)
    const input = {
      caseId: caseEntity.id,
      expectedCaseRevision: 4,
      operationId: 'reparse-operation-1',
      rotateReferenceIdentitySnapshot: true,
      scope: {}
    }

    const first = await service.restart(input)
    const second = await service.restart(input)

    expect(first).toMatchObject({ targetId: 'new-interpretation-1', artifactRevision: 2 })
    expect(second).toMatchObject({ targetId: 'new-interpretation-1', artifactRevision: 2 })
    expect(caseEntity).toMatchObject({
      revision: 5,
      stage: 'difference_review',
      baselineId: undefined,
      pbomMatchRunId: undefined,
      pbomSelectionId: undefined,
      selectedPbomRootId: undefined,
      versionBundle: { masterDataContextRevision: 1, superBomContentHash: 'super-bom-hash' }
    })
    expect(oldInterpretation).toMatchObject({ current: false, status: 'superseded' })
    expect(oldPlan).toMatchObject({ current: false, status: 'superseded' })
    expect(oldSelection.current).toBe(false)
    expect(oldResolution.current).toBe(false)
    expect(saveAggregate).toHaveBeenCalledTimes(1)
    expect(interpretationRepository.create).toHaveBeenCalledTimes(1)
    expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      payload: expect.objectContaining({
        restart: expect.objectContaining({
          referenceIdentitySnapshotRotated: true,
          preservedArtifactPolicy: 'immutable_history'
        })
      })
    }))
  })

  it('rejects target identity drift as soon as a locked identity baseline exists, before PBOM selection', async () => {
    const interpretation = {
      id: '11111111-1111-4111-8111-111111111111',
      caseId: '22222222-2222-4222-8222-222222222222',
      revision: 2,
      current: true,
      status: 'draft',
      sourceDocumentIds: ['33333333-3333-4333-8333-333333333333'],
      contractSnapshot: { featureContracts: [] },
      identityCount: 1,
      featureCount: 0,
      clauseCount: 0,
      nonBomCount: 0,
      sourceFailureCount: 0,
      blockerCount: 0,
      blockers: []
    }
    const caseEntity = {
      id: interpretation.caseId,
      baselineId: '44444444-4444-4444-8444-444444444444',
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    const existingItems: Array<Record<string, unknown>> = [{
      id: 'identity-1', interpretationId: interpretation.id, caseId: interpretation.caseId,
      kind: 'identity', itemKey: 'target_bom_number',
      payload: { kind: 'identity', value: { field: 'target_bom_number', rawValue: 'OLD-BOM', normalizedValue: 'OLD-BOM' } },
      evidence: [], reviewStatus: 'candidate', revision: 1
    }]
    const itemRepository = {
      find: jest.fn(async () => existingItems),
      findOne: jest.fn(async () => existingItems[0]),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === TechnicalNoticeInterpretationEntity) return { findOne: jest.fn(async () => interpretation), save: jest.fn(async (value) => value) }
        if (entity === TechnicalNoticeInterpretationItemEntity) return itemRepository
        if (entity === TechnicalNoticeOperationReceiptEntity) return {
          findOne: jest.fn(async () => undefined),
          find: jest.fn(async () => []),
          create: jest.fn((value) => value),
          save: jest.fn(async (value) => value)
        }
        if (entity === PbomSelectionEntity) return { findOne: jest.fn(async () => undefined) }
        if (entity === RequirementBaselineEntity) return { findOne: jest.fn(async () => ({ id: caseEntity.baselineId, status: 'locked' })) }
        if (entity === CaseFeatureSnapshotEntity) return { findOne: jest.fn(async () => ({ id: 'snapshot-1', baselineId: caseEntity.baselineId, status: 'locked' })) }
        if (entity === RequirementItemEntity) return { find: jest.fn(async () => [{ requirementKey: 'pbom_item_number', normalizedValue: 'OLD-BOM' }]) }
        if (entity === LifecycleSourceDocumentEntity) return { find: jest.fn(async () => [{ id: interpretation.sourceDocumentIds[0], sourceType: 'technical_notice', contentHash: 'source-hash' }]) }
        throw new Error(`Unexpected repository ${String(entity)}`)
      })
    }
    const store = {
      transaction: jest.fn(async (handler) => handler(manager)),
      requireCase: jest.fn(async () => caseEntity),
      record: jest.fn(async () => undefined),
      receipt: jest.fn((entity, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId: entity.id, revision: entity.revision ?? 1,
        status, stage: entity.stage ?? 'difference_review', changedIds
      }))
    }
    const service = new TechnicalNoticeInterpretationService(store as never, {} as never)

    const result = await service.put({
      targetId: interpretation.id,
      action: 'notice_put_facts',
      operationId: 'identity-drift-attempt',
      changeSummary: 'Attempt to replace the already frozen target identity',
      items: [{
        clientItemId: 'identity-target-bom',
        item: { kind: 'identity', value: { field: 'target_bom_number', rawValue: 'NEW-BOM', normalizedValue: 'NEW-BOM' } },
        evidence: [{
          sourceDocumentId: interpretation.sourceDocumentIds[0], sourceType: 'technical_notice', contentHash: 'source-hash',
          sourceBlockIds: [], evidenceText: 'NEW-BOM', extractionMethod: 'text'
        }]
      }],
      scope: {}
    })

    expect(result).toMatchObject({
      status: 'rejected',
      acceptedCount: 0,
      rejectedCount: 1,
      results: [{ code: 'reference_pbom_identity_frozen', retryable: false }]
    })
    const versionResult = await service.put({
      targetId: interpretation.id,
      action: 'notice_put_facts',
      operationId: 'identity-version-drift-attempt',
      changeSummary: 'Attempt to add a version after the target identity was frozen',
      items: [{
        clientItemId: 'identity-target-bom-version',
        item: { kind: 'identity', value: { field: 'target_bom_version', rawValue: 'REV-2', normalizedValue: 'REV-2' } },
        evidence: [{
          sourceDocumentId: interpretation.sourceDocumentIds[0], sourceType: 'technical_notice', contentHash: 'source-hash',
          sourceBlockIds: [], evidenceText: 'REV-2', extractionMethod: 'text'
        }]
      }],
      scope: {}
    })
    expect(versionResult).toMatchObject({
      status: 'rejected',
      results: [{ code: 'reference_pbom_identity_frozen', retryable: false }]
    })
    expect(itemRepository.save).not.toHaveBeenCalled()
  })

  it('blocks every deep-extraction write until the reference PBOM is current', async () => {
    const interpretation = {
      id: '11111111-1111-4111-8111-111111111111',
      caseId: '22222222-2222-4222-8222-222222222222',
      revision: 1,
      current: true,
      status: 'draft',
      sourceDocumentIds: ['33333333-3333-4333-8333-333333333333'],
      contractSnapshot: { featureContracts: [] },
      identityCount: 0,
      featureCount: 0,
      clauseCount: 0,
      nonBomCount: 0,
      sourceFailureCount: 0,
      blockerCount: 0,
      blockers: []
    }
    const receiptRepository = {
      findOne: jest.fn(async () => undefined),
      find: jest.fn(async () => []),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const itemRepository = {
      find: jest.fn(async () => []),
      findOne: jest.fn(async () => undefined),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const caseEntity = {
      id: interpretation.caseId,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === TechnicalNoticeInterpretationEntity) return { findOne: jest.fn(async () => interpretation), save: jest.fn(async (value) => value) }
        if (entity === TechnicalNoticeInterpretationItemEntity) return itemRepository
        if (entity === TechnicalNoticeOperationReceiptEntity) return receiptRepository
        if (entity === PbomSelectionEntity) return { findOne: jest.fn(async () => undefined) }
        if (entity === LifecycleSourceDocumentEntity) return { find: jest.fn(async () => [{
          id: interpretation.sourceDocumentIds[0], sourceType: 'technical_notice', contentHash: 'source-hash'
        }]) }
        throw new Error(`Unexpected repository ${String(entity)}`)
      })
    }
    const store = {
      transaction: jest.fn(async (handler) => handler(manager)),
      requireCase: jest.fn(async () => caseEntity),
      record: jest.fn(async () => undefined),
      receipt: jest.fn((entity, aggregateType, aggregateId, status, changedIds) => ({
        aggregateType, aggregateId, caseId: entity.id, revision: entity.revision ?? 1,
        status, stage: entity.stage ?? 'difference_review', changedIds
      }))
    }
    const service = new TechnicalNoticeInterpretationService(store as never, {} as never)
    const evidence = [{
      sourceDocumentId: interpretation.sourceDocumentIds[0], sourceType: 'technical_notice' as const, contentHash: 'source-hash',
      sourceBlockIds: [], evidenceText: 'Functional safety level ASIL_C', extractionMethod: 'text' as const
    }]

    const featureResult = await service.put({
      targetId: interpretation.id,
      action: 'notice_put_facts',
      operationId: 'feature-before-pbom',
      changeSummary: 'Feature extraction must wait for reference PBOM',
      items: [{
        clientItemId: 'feature-functional-safety',
        item: { kind: 'feature', value: { featureKey: 'functional_safety_level', ownerType: 'root', rawValue: 'ASIL_C', normalizedValue: 'ASIL_C' } },
        evidence
      }],
      scope: {}
    })

    expect(featureResult).toMatchObject({
      status: 'rejected',
      results: [{ code: 'reference_pbom_required_before_features', retryable: false }]
    })
    await expect(service.put({
      targetId: interpretation.id,
      action: 'notice_put_change',
      operationId: 'change-before-pbom',
      changeSummary: 'BOM change extraction must wait for reference PBOM',
      items: [],
      scope: {}
    })).rejects.toMatchObject({ code: 'reference_pbom_required_before_deep_extraction' })
    expect(itemRepository.save).not.toHaveBeenCalled()
  })
})
