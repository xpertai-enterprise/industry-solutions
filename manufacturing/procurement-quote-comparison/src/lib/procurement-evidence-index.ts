import { ErpCoreError, type ErpEvidenceAccessPolicy, type ErpEvidenceIndexEntry, type ErpEvidenceIndexQuery, type ErpEvidenceIndexResult } from '@xpert-ai/erp-core'
import { InMemoryErpEvidenceIndex } from '@xpert-ai/erp-xpert-runtime'

export type ProcurementEvidenceAccessPolicy = ErpEvidenceAccessPolicy

/** App-owned boundary around the shared evidence index contract. */
export class ProcurementEvidenceIndex {
  private readonly store = new InMemoryErpEvidenceIndex()

  constructor(private readonly canRead: ProcurementEvidenceAccessPolicy = () => true) {}

  upsert(entry: ErpEvidenceIndexEntry): void {
    if (entry.evidence.source.plugin !== 'procurement') {
      throw new ErpCoreError('invalid_reference', 'Procurement evidence index only accepts Procurement evidence')
    }
    this.store.upsert(entry)
  }

  lookup(
    query: ErpEvidenceIndexQuery,
    actor: { userId: string; assistantId?: string; sessionId?: string },
  ): Promise<ErpEvidenceIndexResult> {
    return this.store.lookup(query, actor, this.canRead)
  }
}
