import {
  claimErpOutboxRecord,
  createErpOutboxRecord,
  markErpOutboxFailed,
  markErpOutboxPublished,
  type ErpOutboxFailure,
  type ErpOutboxRecord,
  type ErpOutboxRecordInput,
} from '@xpert-ai/erp-core'

/** Process-local reference store used by contract tests and local acceptance. */
export class InMemoryErpOutbox {
  private readonly records = new Map<string, ErpOutboxRecord>()

  append(input: ErpOutboxRecordInput): ErpOutboxRecord {
    const record = createErpOutboxRecord(input)
    if (this.records.has(record.outboxId)) throw new Error(`Duplicate ERP outbox id: ${record.outboxId}`)
    this.records.set(record.outboxId, record)
    return record
  }

  claimNext(now: string): ErpOutboxRecord | undefined {
    const candidate = [...this.records.values()]
      .filter((record) => record.status === 'pending' || record.status === 'retryable')
      .filter((record) => new Date(record.availableAt).getTime() <= new Date(now).getTime())
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0]
    if (!candidate) return undefined
    const claimed = claimErpOutboxRecord(candidate, now)
    this.records.set(claimed.outboxId, claimed)
    return claimed
  }

  markPublished(outboxId: string, now: string): ErpOutboxRecord {
    const record = this.get(outboxId)
    const published = markErpOutboxPublished(record, now)
    this.records.set(outboxId, published)
    return published
  }

  markFailed(outboxId: string, failure: ErpOutboxFailure, now: string): ErpOutboxRecord {
    const record = this.get(outboxId)
    const failed = markErpOutboxFailed(record, failure, now)
    this.records.set(outboxId, failed)
    return failed
  }

  inspect(status?: ErpOutboxRecord['status']): readonly ErpOutboxRecord[] {
    return [...this.records.values()].filter((record) => !status || record.status === status)
  }

  inspectByCorrelation(correlationId: string): readonly ErpOutboxRecord[] {
    return [...this.records.values()].filter((record) => record.event.correlationId === correlationId)
  }

  private get(outboxId: string): ErpOutboxRecord {
    const record = this.records.get(outboxId)
    if (!record) throw new Error(`ERP outbox record not found: ${outboxId}`)
    return record
  }
}
