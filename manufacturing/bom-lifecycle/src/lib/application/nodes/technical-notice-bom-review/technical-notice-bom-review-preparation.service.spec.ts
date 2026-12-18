jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { LifecycleCaseEntity, PbomRootEntity, PbomSelectionEntity } from '../../../infrastructure/entities'
import {
  BomChangePlanEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity
} from '../../../technical-notice/infrastructure/technical-notice.entities'
import { TechnicalNoticeBomReviewPreparationService } from './technical-notice-bom-review-preparation.service'

describe('TechnicalNoticeBomReviewPreparationService', () => {
  const scope = {
    tenantId: 'tenant-automotive',
    organizationId: 'organization-automotive',
    xpertId: 'assistant-bom-engineer',
    userId: 'user-bom-engineer'
  }

  it('requires the already frozen exact PBOM, freezes interpretation, compiles once, and replays idempotently', async () => {
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      revision: 5,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    const interpretation = {
      id: '22222222-2222-4222-8222-222222222222',
      caseId: caseEntity.id,
      revision: 3,
      status: 'review_ready'
    }
    let selection: Record<string, unknown> | undefined = {
      id: '33333333-3333-4333-8333-333333333333',
      caseId: caseEntity.id,
      rootId: '44444444-4444-4444-8444-444444444444',
      selectionMode: 'auto_best_eligible'
    }
    let plan: Record<string, unknown> | undefined
    let replayed: Record<string, unknown> | undefined

    const manager = {
      getRepository: jest.fn((entity) => ({
        findOne: jest.fn(async () => {
          if (entity === LifecycleCaseEntity) return caseEntity
          if (entity === TechnicalNoticeInterpretationEntity) return interpretation
          if (entity === PbomSelectionEntity) return selection
          if (entity === BomChangePlanEntity) return plan
          return undefined
        })
      }))
    }
    const store = {
      transaction: jest.fn(async (work) => work(manager)),
      replay: jest.fn(async (_manager, operationId) => operationId === 'prepare-auto-review-001' ? replayed : undefined),
      assertActionAvailable: jest.fn(),
      aggregate: jest.fn(() => ({
        assertRevision: (expected: number) => {
          if (expected !== caseEntity.revision) throw new Error('stale revision')
        }
      })),
      requireCase: jest.fn(async () => caseEntity),
      receipt: jest.fn(() => ({
        aggregateId: String(plan?.['id']),
        caseId: caseEntity.id,
        revision: caseEntity.revision,
        status: String(plan?.['status'])
      })),
      record: jest.fn(async (_manager, event) => {
        replayed = event.receipt
      })
    }
    const interpretations = {
      confirm: jest.fn(async () => {
        interpretation.status = 'confirmed'
        interpretation.revision += 1
        caseEntity.revision += 1
      })
    }
    const pbomSelection = {
      runMatch: jest.fn(async () => {
        selection = {
          id: '33333333-3333-4333-8333-333333333333',
          caseId: caseEntity.id,
          rootId: '44444444-4444-4444-8444-444444444444',
          selectionMode: 'auto_best_eligible'
        }
        caseEntity.revision += 1
      })
    }
    const plans = {
      compile: jest.fn(async () => {
        plan = {
          id: '55555555-5555-4555-8555-555555555555',
          caseId: caseEntity.id,
          status: 'review_ready',
          conflictCount: 0,
          interpretationId: interpretation.id,
          pbomSelectionId: selection?.['id'],
          selectedPbomRevisionId: '66666666-6666-4666-8666-666666666666',
          selectedPbomContentHash: 'automotive-pbom-content-hash',
          contentHash: 'automotive-change-plan-content-hash'
        }
        caseEntity.revision += 1
      })
    }
    const service = new TechnicalNoticeBomReviewPreparationService(
      store as never,
      { manager } as never,
      interpretations as never,
      pbomSelection as never,
      plans as never
    )
    const command = {
      caseId: caseEntity.id,
      expectedCaseRevision: 5,
      operationId: 'prepare-auto-review-001',
      scope
    }

    const first = await service.prepare(command)
    const replay = await service.prepare(command)

    expect(first).toEqual(replay)
    expect(interpretations.confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmationMode: 'system_preparation' }))
    expect(pbomSelection.runMatch).not.toHaveBeenCalled()
    expect(plans.compile).toHaveBeenCalledTimes(1)
    expect(store.record).toHaveBeenCalledWith(manager, expect.objectContaining({ eventType: 'TechnicalNoticeBomReviewPrepared' }))
  })

  it('does not freeze an identity baseline when the extracted PBOM identifier has no exact active root', async () => {
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      revision: 5,
      flowTemplateKey: 'technical_notice_bom_change',
      flowTemplateVersion: 5
    }
    const interpretation = {
      id: '22222222-2222-4222-8222-222222222222',
      caseId: caseEntity.id,
      revision: 2,
      status: 'draft',
      contractSnapshot: {
        superBomSnapshot: { versionId: '77777777-7777-4777-8777-777777777777' }
      }
    }
    const identityItems = [
      {
        itemKey: 'target_bom_number',
        payload: { kind: 'identity', value: { field: 'target_bom_number', rawValue: 'MODEL-X', normalizedValue: 'MODEL-X' } }
      }
    ]
    const roots = [
      {
        id: '44444444-4444-4444-8444-444444444444',
        itemNumber: 'PBOM-100',
        version: 'R2',
        revision: 2,
        name: 'Automotive traction motor'
      }
    ]
    const manager = {
      getRepository: jest.fn((entity) => ({
        findOne: jest.fn(async () => {
          if (entity === LifecycleCaseEntity) return caseEntity
          if (entity === TechnicalNoticeInterpretationEntity) return interpretation
          if (entity === PbomSelectionEntity || entity === BomChangePlanEntity) return undefined
          return undefined
        }),
        find: jest.fn(async () => {
          if (entity === TechnicalNoticeInterpretationItemEntity) return identityItems
          if (entity === PbomRootEntity) return roots
          return []
        })
      }))
    }
    const store = {
      transaction: jest.fn(async (work) => work(manager)),
      replay: jest.fn(async () => undefined),
      assertActionAvailable: jest.fn()
    }
    const interpretations = { freezeReferenceIdentitySnapshot: jest.fn() }
    const pbomSelection = { runMatch: jest.fn() }
    const service = new TechnicalNoticeBomReviewPreparationService(
      store as never,
      { manager } as never,
      interpretations as never,
      pbomSelection as never,
      {} as never
    )

    await expect(service.freezeReferencePbom({
      targetId: interpretation.id,
      operationId: 'freeze-reference-pbom-001',
      changeSummary: 'Freeze exact governed PBOM',
      scope
    })).rejects.toThrow(/PBOM-100@R2/)

    expect(interpretations.freezeReferenceIdentitySnapshot).not.toHaveBeenCalled()
    expect(pbomSelection.runMatch).not.toHaveBeenCalled()
  })
})
