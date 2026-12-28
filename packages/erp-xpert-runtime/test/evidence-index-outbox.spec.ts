import { describe, expect, it } from 'vitest'
import {
  ERP_EVIDENCE_INDEX_SCHEMA_VERSION,
  ERP_EVENT_SCHEMA_VERSION,
  createErpEntityRef,
  erpEvidenceIndexEntrySchema,
  erpEvidenceRefSchema,
  erpEventEnvelopeSchema,
  erpIdSchema,
  erpScopeSchema,
} from '@xpert-ai/erp-core'
import { InMemoryErpEvidenceIndex } from '../src/evidence-index.js'
import { InMemoryErpOutbox } from '../src/outbox.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-1', organizationId: 'org-1', projectId: 'project-1' })
const source = createErpEntityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-1', revision: 2, scope })
const evidence = erpEvidenceRefSchema.parse({
  schemaVersion: 'erp.evidence.v1',
  evidenceId: 'evidence-1',
  source,
  kind: 'decision',
  contentHash: 'sha256-evidence-1',
  sourceRevision: 2,
})
const entry = erpEvidenceIndexEntrySchema.parse({
  schemaVersion: ERP_EVIDENCE_INDEX_SCHEMA_VERSION,
  indexId: 'index-1',
  scope,
  subject: source,
  evidence,
  resolverRef: 'procurement.comparison_evidence@1',
  objectKey: 'case-1~2',
  visibility: 'scoped' as const,
  indexedAt: '2026-01-02T03:04:05.000Z',
})

describe('ERP runtime evidence index and outbox references', () => {
  it('filters evidence through the App supplied policy without leaking denied rows', async () => {
    const index = new InMemoryErpEvidenceIndex([entry])
    const denied = await index.lookup({ scope, limit: 10 }, { userId: 'user-1' }, () => false)
    expect(denied.entries).toEqual([])
    expect(denied.deniedCount).toBe(1)

    const allowed = await index.lookup({ scope, limit: 10 }, { userId: 'user-1' }, (candidate, actor) => {
      return candidate.evidence.source.id === 'case-1' && actor.userId === 'user-1'
    })
    expect(allowed.entries).toHaveLength(1)
  })

  it('supports a retry then dead-letter inspection flow', () => {
    const outbox = new InMemoryErpOutbox()
    const event = erpEventEnvelopeSchema.parse({
      schemaVersion: ERP_EVENT_SCHEMA_VERSION,
      eventId: 'event-1',
      eventType: 'erp.approval.decided',
      eventVersion: '1',
      occurredAt: '2026-01-02T03:04:05.000Z',
      scope,
      actor: { userId: 'user-1' },
      aggregate: source,
      correlationId: 'correlation-1',
      payload: { decision: 'approve' },
      evidence: [evidence],
    })
    outbox.append({
      outboxId: erpIdSchema.parse('outbox-1'),
      event,
      maxAttempts: 1,
      availableAt: '2026-01-02T03:04:05.000Z',
      createdAt: '2026-01-02T03:04:05.000Z',
    })
    const claimed = outbox.claimNext('2026-01-02T03:04:06.000Z')!
    expect(claimed.status).toBe('publishing')
    const deadLetter = outbox.markFailed(
      claimed.outboxId,
      { code: 'unsupported_operation', message: 'broker unavailable', occurredAt: '2026-01-02T03:04:07.000Z' },
      '2026-01-02T03:04:07.000Z',
    )
    expect(outbox.inspect('dead_letter')).toEqual([deadLetter])
    expect(outbox.inspectByCorrelation('correlation-1')).toEqual([deadLetter])
  })
})
