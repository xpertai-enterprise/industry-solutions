import type { EntityManager } from 'typeorm'
import { LifecycleSourceDocumentEntity, RequirementItemEntity } from '../infrastructure/entities'
import { BomEvolutionEventService } from './bom-evolution-event.service'
import type { BomEvolutionOutboxService } from './bom-evolution-outbox.service'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`
}))

describe('BOM Evolution Learning Event adapter', () => {
  it('writes only redacted OCR routing metadata to the dedicated Evolution Outbox', async () => {
    const append = jest.fn().mockResolvedValue(undefined)
    const service = new BomEvolutionEventService({ append } as unknown as BomEvolutionOutboxService)
    const source = Object.assign(new LifecycleSourceDocumentEntity(), {
      id: '11111111-1111-4111-8111-111111111111',
      caseId: '22222222-2222-4222-8222-222222222222',
      status: 'recognized' as const,
      processorType: 'baidu-paddleocr-vl',
      recognitionProvider: 'baidu-ocr',
      recognitionConfidence: 0.96,
      knowledgeDocumentId: 'AUTO-MOTOR-001',
      contentHash: 'document-fingerprint-only'
    })

    await service.ocrOutcome({} as EntityManager, {
      source,
      caseId: source.caseId,
      idempotencyKey: 'CASE-001:ocr-outcome',
      scope: { tenantId: 'tenant-automotive', organizationId: 'org-automotive' }
    })

    expect(append).toHaveBeenCalledTimes(1)
    const event = append.mock.calls[0]?.[1]?.event
    expect(event).toMatchObject({
      targetId: 'bom.ocr_routing_policy',
      classification: 'confidential',
      redactionStatus: 'redacted',
      scope: { type: 'organization', key: 'org-automotive' }
    })
    expect(JSON.stringify(event)).not.toContain('customer')
    expect(JSON.stringify(event)).not.toContain('contract')
  })
})

it('does not invent a capability version for a review without a pinned extraction bundle', async () => {
  const append = jest.fn()
  const service = new BomEvolutionEventService({ append } as unknown as BomEvolutionOutboxService)
  await service.requirementReviewed({} as EntityManager, { item: Object.assign(new RequirementItemEntity(), { caseId: 'CASE-001', requirementKey: 'motor_power' }),
    before: {}, reasonCode: 'accepted', reviewMode: 'individual', idempotencyKey: 'REVIEW-1', scope: {} })
  expect(append).not.toHaveBeenCalled()
})
