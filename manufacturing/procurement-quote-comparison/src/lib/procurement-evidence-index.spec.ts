import { describe, expect, it } from 'vitest'
import { ERP_EVIDENCE_INDEX_SCHEMA_VERSION, createErpEntityRef, erpEvidenceIndexEntrySchema, erpEvidenceRefSchema, erpScopeSchema } from '@xpert-ai/erp-core'
import { ProcurementEvidenceIndex } from './procurement-evidence-index.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-1', organizationId: 'org-1', projectId: 'project-1' })
const source = createErpEntityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-1', revision: 2, scope })
const entry = erpEvidenceIndexEntrySchema.parse({
  schemaVersion: ERP_EVIDENCE_INDEX_SCHEMA_VERSION,
  indexId: 'index-1',
  scope,
  subject: source,
  evidence: erpEvidenceRefSchema.parse({
    schemaVersion: 'erp.evidence.v1',
    evidenceId: 'evidence-1',
    source,
    kind: 'decision',
    contentHash: 'sha256-evidence-1',
    sourceRevision: 2,
  }),
  resolverRef: 'procurement.comparison_evidence@1',
  objectKey: 'case-1~2',
  visibility: 'scoped',
  indexedAt: '2026-01-02T03:04:05.000Z',
})

describe('ProcurementEvidenceIndex', () => {
  it('keeps the App ownership boundary and delegates permission checks', async () => {
    const index = new ProcurementEvidenceIndex((candidate, actor) => candidate.evidence.source.id === 'case-1' && actor.userId === 'buyer-1')
    index.upsert(entry)
    await expect(index.lookup({ scope, limit: 10 }, { userId: 'buyer-1' })).resolves.toMatchObject({ entries: [entry], deniedCount: 0 })
    await expect(index.lookup({ scope, limit: 10 }, { userId: 'other-user' })).resolves.toMatchObject({ entries: [], deniedCount: 1 })
  })

  it('rejects evidence owned by another App', () => {
    const index = new ProcurementEvidenceIndex()
    const foreign = erpEvidenceIndexEntrySchema.parse({
      ...entry,
      evidence: {
        ...entry.evidence,
        source: createErpEntityRef({ ...source, plugin: 'finance' }),
      },
    })
    expect(() => index.upsert(foreign)).toThrow(/only accepts Procurement evidence/i)
  })
})
