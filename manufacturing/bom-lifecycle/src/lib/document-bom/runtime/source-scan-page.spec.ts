import { sourceScanPage, SCAN_BATCH_CHARS } from './source-scan-page'
import { evidenceRefs, resolveEvidenceRefs } from './evidence-refs'
import { sourceProductRows } from './product-source-rows'
import type { LifecycleCaseProductEntity } from './document-bom.entities'

const sourceId = '10000000-0000-4000-8000-000000000001'
const sourceRevision = 'auto-r1'
function fixture(texts: string[]) {
  const snapshot = { sourceId, sourceRevision, snapshot: { chunks: texts.map((text, i) => ({ id: `auto-chunk-${i}`, text })) } }
  const source = { id: sourceId, revision: sourceRevision, chunks: snapshot.snapshot.chunks }
  const product = { input: { lineNo: '1', sourceReferences: [{ sourceId, sourceRevision }] } } as Pick<LifecycleCaseProductEntity, 'input'>
  const pending = snapshot.snapshot.chunks.map((c, offset) => ({ sourceId, sourceRevision, chunkId: c.id, offset }))
  return { source, product, pending, snapshot }
}

it('binds text and every writable citation to chunk identity despite different text/ref offsets', () => {
  const f = fixture(Array.from({ length: 26 }, (_, i) => Array.from({ length: i % 7 + 1 }, (_, j) => `汽车电机第 ${i} 章测试要求 ${j}`).join('\n')))
  const page = sourceScanPage(f.product, f.pending.slice(14), [f.snapshot], 20)
  expect(page.items).toHaveLength(6)
  expect(page.items[0].offset).toBe(14)
  expect(page.chars).toBeLessThanOrEqual(SCAN_BATCH_CHARS)
  for (const item of page.items) {
    expect(item.evidenceRefs.length).toBeGreaterThan(0)
    for (const ref of item.evidenceRefs) {
      expect(ref.chunkId).toBe(item.chunkId)
      expect(item.text).toContain(ref.text)
      expect(resolveEvidenceRefs([{ refId: ref.refId, applicability: 'product' }], [f.source])[0]).toMatchObject({ sourceId, chunkId: item.chunkId, sourceRevision })
    }
  }
  expect(evidenceRefs([f.source])[14].chunkId).not.toBe(page.items[0].chunkId)
})

it('never counts a truncated or unavailable chunk as delivered', () => {
  const f = fixture(['汽车说明'.repeat(SCAN_BATCH_CHARS), '', '汽车电机防护要求 IP67'])
  const page = sourceScanPage(f.product, f.pending, [f.snapshot], 6)
  expect(page.items.map(i => i.chunkId)).toEqual(['auto-chunk-2'])
  expect(page.blockedChunks.map(c => c.reason)).toEqual(['chunk_exceeds_scan_budget', 'source_chunk_unavailable'])
  expect(sourceScanPage(f.product, f.pending, [], 6).items).toEqual([])
})

it('keeps table cell refs restricted to the assigned product row', () => {
  const f = fixture(['| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 2 |\n| 2 | AUTO-MOTOR-002 | 4 |'])
  const rows = sourceProductRows(f.source)
  expect(rows).toHaveLength(2)
  f.product.input.rawExtraction = { rows: [rows[0]] }
  const refs = sourceScanPage(f.product, f.pending, [f.snapshot], 6).items[0].evidenceRefs
  expect(refs.some(r => r.kind === 'row')).toBe(true)
  expect(refs.filter(r => r.kind === 'row').every(r => r.rowId === rows[0].rowId)).toBe(true)
  expect(refs.some(r => r.text.includes('AUTO-MOTOR-002'))).toBe(false)
})

it('delivers a complete single-page contract whose text and citations exceed the old 24000-character batch limit', () => {
  const text = Array.from({ length: 80 }, (_, i) => `汽车电机合同第${i + 1}条：${'合同约定的包装交付与验收要求。'.repeat(8)}`).join('\n')
  const f = fixture([text])
  const page = sourceScanPage(f.product, f.pending, [f.snapshot], 6)
  expect(page.items).toHaveLength(1)
  expect(page.items[0].text).toBe(text)
  expect(page.blockedChunks).toEqual([])
  expect(page.chars).toBeGreaterThan(24_000)
  expect(page.chars).toBeLessThanOrEqual(SCAN_BATCH_CHARS)
  for (const ref of page.items[0].evidenceRefs) expect(resolveEvidenceRefs([{ refId: ref.refId, applicability: 'all_products' }], [f.source])[0].quote).toBe(ref.text)
})
