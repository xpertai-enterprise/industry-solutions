import {
  evidenceIndexMatchesQuery,
  erpEvidenceIndexEntrySchema,
  erpEvidenceIndexQuerySchema,
  type ErpEvidenceAccessPolicy,
  type ErpEvidenceIndex,
  type ErpEvidenceIndexEntry,
  type ErpEvidenceIndexQuery,
  type ErpEvidenceIndexResult,
} from '@xpert-ai/erp-core'

/**
 * Reference implementation for tests and local development. Production Apps
 * should back the same contract with their own repository and authorization
 * policy instead of sharing this process-local store.
 */
export class InMemoryErpEvidenceIndex implements ErpEvidenceIndex {
  private readonly entries = new Map<string, ErpEvidenceIndexEntry>()

  constructor(initialEntries: readonly ErpEvidenceIndexEntry[] = []) {
    for (const entry of initialEntries) this.upsert(entry)
  }

  upsert(entry: ErpEvidenceIndexEntry): void {
    const parsed = erpEvidenceIndexEntrySchema.parse(entry)
    this.entries.set(parsed.indexId, parsed)
  }

  async lookup(
    input: ErpEvidenceIndexQuery,
    actor: { userId: string; assistantId?: string; sessionId?: string },
    policy: ErpEvidenceAccessPolicy,
  ): Promise<ErpEvidenceIndexResult> {
    const query = erpEvidenceIndexQuerySchema.parse(input)
    const candidates = [...this.entries.values()]
      .filter((entry) => evidenceIndexMatchesQuery(entry, query))
      .sort((left, right) => {
        const timestamp = right.indexedAt.localeCompare(left.indexedAt)
        return timestamp || right.indexId.localeCompare(left.indexId)
      })

    const cursorIndex = query.cursor ? candidates.findIndex((entry) => entry.indexId === query.cursor) : -1
    const page = candidates.slice(cursorIndex >= 0 ? cursorIndex + 1 : 0)
    const visible: ErpEvidenceIndexEntry[] = []
    let deniedCount = 0
    for (const entry of page) {
      if (await policy(entry, actor)) visible.push(entry)
      else deniedCount += 1
      if (visible.length === query.limit) break
    }

    const lastVisible = visible.at(-1)
    const lastCandidateIndex = lastVisible ? page.findIndex((entry) => entry.indexId === lastVisible.indexId) : -1
    const hasMore = lastCandidateIndex >= 0 && lastCandidateIndex < page.length - 1
    return {
      entries: visible,
      ...(hasMore && lastVisible ? { nextCursor: lastVisible.indexId } : {}),
      deniedCount,
    }
  }
}
