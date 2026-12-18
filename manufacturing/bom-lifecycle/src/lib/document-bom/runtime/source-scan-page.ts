import type { LifecycleCaseProductEntity, DocumentBomSourceSnapshotEntity } from './document-bom.entities'
import type { SourceCoverageState } from './source-coverage'
import { evidenceRefs } from './evidence-refs'

// Budget the complete tool payload: a single-page contract can include 19k text + 19k citation metadata.
export const SCAN_BATCH_CHARS = 48_000
export const SCAN_BATCH_SIZE = 6
export const SCAN_RUN_BATCHES = 6

/** Text and writable references share chunk identity; array offsets never cross view boundaries. */
export function sourceScanPage(product: Pick<LifecycleCaseProductEntity, 'input'>, pending: SourceCoverageState['pending'], snapshots: Pick<DocumentBomSourceSnapshotEntity, 'sourceId' | 'sourceRevision' | 'snapshot'>[], limit: number) {
  const catalogs = new Map(snapshots.map(s => {
    const source = { id: s.sourceId, revision: s.sourceRevision, chunks: s.snapshot.chunks }
    return [JSON.stringify([s.sourceId, s.sourceRevision]), evidenceRefs([source], product.input.rawExtraction?.rows ?? []).filter(r => r.text.replace(/<[^>]*>/g, '').trim().length > 0)]
  }))
  const items = []
  const blockedChunks: Array<{ sourceId: string; chunkId: string; reason: string }> = []
  let chars = 0
  for (const entry of pending) {
    const snapshot = snapshots.find(s => s.sourceId === entry.sourceId && s.sourceRevision === entry.sourceRevision)
    const chunk = snapshot?.snapshot.chunks.find(c => c.id === entry.chunkId)
    if (!chunk?.text.trim()) { blockedChunks.push({ sourceId: entry.sourceId, chunkId: entry.chunkId, reason: 'source_chunk_unavailable' }); continue }
    const item = { ...entry, text: chunk.text, ...(chunk.page ? { page: chunk.page } : {}), evidenceRefs: (catalogs.get(JSON.stringify([entry.sourceId, entry.sourceRevision])) ?? []).filter(r => r.chunkId === entry.chunkId) }
    const cost = JSON.stringify(item).length
    if (cost > SCAN_BATCH_CHARS) { blockedChunks.push({ sourceId: entry.sourceId, chunkId: entry.chunkId, reason: 'chunk_exceeds_scan_budget' }); continue }
    if (items.length >= Math.min(limit, SCAN_BATCH_SIZE) || chars + cost > SCAN_BATCH_CHARS) break
    items.push(item); chars += cost
  }
  return { items, blockedChunks, chars }
}
