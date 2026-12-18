import { productEvidenceId, resolveProductEvidence, agentProductInputSchema } from './product-evidence'
import { productCoverage } from './product-coverage'
import { documentProductInputSchema } from './contracts'
const sourceId = '10000000-0000-4000-8000-000000000001'
const table = '| 接收协议日期 |  | 协议号 | AUTO-AGREEMENT-001 | AUTO-AGREEMENT-001 |\n| 产品 | 汽车驱动电机 | AUTO-MOTOR-001 |\n| 数量 | 2 SET |'
const source = { id: sourceId, revision: 'r1', chunks: [{ id: 'auto-motor-row', text: table, page: 5 }] }
const evidenceId = productEvidenceId(sourceId, 'r1', source.chunks[0])
const product = { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 2, unit: 'SET' }
const resolve = (quotes?: string[]) => resolveProductEvidence({ evidenceIds: [evidenceId], quotes }, [source])[0]

describe('product evidence IDs and keyword locations', () => {
  it('accepts only IDs and optional keywords at the Agent boundary', () => {
    expect(agentProductInputSchema.parse({ ...product, evidenceIds: [evidenceId] })).not.toHaveProperty('sourceReferences')
    expect(agentProductInputSchema.safeParse({ ...product, sourceReferences: [{ sourceId, chunkId: 'auto-motor-row', sourceRevision: 'r1', quote: table }] }).success).toBe(false)
    expect(agentProductInputSchema.safeParse({ ...product, evidenceIds: [evidenceId], sourceReferences: [] }).success).toBe(false)
    expect(agentProductInputSchema.safeParse({ ...product, evidenceIds: [] }).success).toBe(false)
  })
  it('keeps order equipment identity separate from dynamic Super BOM features', () => {
    const input = agentProductInputSchema.parse({ ...product, equipmentTag: '  AUTO-TAG-001  ', evidenceIds: [evidenceId] })
    expect(input.equipmentTag).toBe('AUTO-TAG-001')
    const canonical = documentProductInputSchema.parse({ ...product, equipmentTag: input.equipmentTag, sourceReferences: [resolve()] })
    expect(canonical.equipmentTag).toBe('AUTO-TAG-001')
    expect(agentProductInputSchema.parse({ ...product, evidenceIds: [evidenceId] })).not.toHaveProperty('equipmentTag')
    expect(agentProductInputSchema.safeParse({ ...input, equipmentTag: '   ' }).success).toBe(false)
    expect(agentProductInputSchema.safeParse({ ...input, rated_power: 150 }).success).toBe(false)
    expect(agentProductInputSchema.safeParse({ ...input, frameSize: 'AUTO-FRAME-001' }).success).toBe(false)
  })
  it('locates non-contiguous table keywords and stores an unchanged enclosing substring', () => {
    const evidence = resolve(['协议号', 'AUTO-AGREEMENT-001'])
    expect(evidence.location).toMatchObject({ mode: 'keywords', matchedQuotes: ['协议号', 'AUTO-AGREEMENT-001'], unmatchedQuotes: [] })
    expect(evidence.quote).toBe('协议号 | AUTO-AGREEMENT-001 | AUTO-AGREEMENT-001')
    expect(table.slice(evidence.location!.start, evidence.location!.end)).toBe(evidence.quote)
    expect(documentProductInputSchema.parse({ ...product, sourceReferences: [evidence] }).sourceReferences[0]).toEqual(evidence)
  })
  it.each([undefined, [], ['不存在的要求'], ['协议号', '不存在的要求'], ['协议号 AUTO-AGREEMENT-001']])('falls back to the entire chunk for missing or incomplete keywords: %j', (quotes) => {
    const evidence = resolve(quotes)
    expect(evidence.quote).toBe(table)
    expect(evidence.location).toMatchObject({ mode: 'chunk', start: 0, end: table.length })
  })
  it('normalizes layout whitespace and full-width typography only for locating, never stored text', () => {
    const chunk = { id: 'layout', text: '前言\n功率：１５０  kW\n汽车\n驱动电机\n结尾' }
    const current = { ...source, chunks: [chunk] }
    const evidence = resolveProductEvidence({ evidenceIds: [productEvidenceId(sourceId, 'r1', chunk)], quotes: ['150kW', '汽车驱动电机'] }, [current])[0]
    expect(evidence.quote).toBe('１５０  kW\n汽车\n驱动电机')
    expect(evidence.location!.mode).toBe('keywords')
    expect(evidence).not.toHaveProperty('page')
  })
  it('does not fuzzy-match different engineering numbers', () => {
    expect(resolve(['3 SET']).location).toMatchObject({ mode: 'chunk', unmatchedQuotes: ['3 SET'] })
  })
  it.each([
    [], [{ ...source, revision: 'r2' }], [{ ...source, id: 'another-case-source' }],
    [{ ...source, chunks: [{ ...source.chunks[0], text: 'changed' }] }],
    [{ ...source, chunks: [{ ...source.chunks[0], page: 6 }] }]
  ])('rejects unavailable, cross-scope or stale evidence before using keywords', (...sources) => {
    expect(() => resolveProductEvidence({ evidenceIds: [evidenceId], quotes: [] }, sources)).toThrow('Read document_read_source for this Case again')
  })
  it('validates every ID, deduplicates identical IDs and resolves each chunk independently', () => {
    const second = { ...source, id: '10000000-0000-4000-8000-000000000002', chunks: [{ id: 'agreement', text: '汽车驱动电机，防护 IP67。' }] }
    const id2 = productEvidenceId(second.id, 'r1', second.chunks[0])
    const evidence = resolveProductEvidence({ evidenceIds: [evidenceId, id2, evidenceId], quotes: ['IP67'] }, [source, second])
    expect(evidence.map((item) => item.location!.mode)).toEqual(['chunk', 'keywords'])
    expect(evidence.map((item) => item.sourceId)).toEqual([sourceId, second.id])
    expect(() => resolveProductEvidence({ evidenceIds: [evidenceId, '0'.repeat(64)] }, [source])).toThrow('unavailable ID')
  })
  it('preserves full chunks beyond the former 8000-character quote limit, including whitespace', () => {
    const chunk = { id: 'large-table', text: '  ' + '| 汽车电机 | 150 kW |\n'.repeat(1000) + '  ' }
    const evidence = resolveProductEvidence({ evidenceIds: [productEvidenceId(sourceId, 'r1', chunk)] }, [{ ...source, chunks: [chunk] }])[0]
    expect(evidence.quote).toBe(chunk.text)
    expect(documentProductInputSchema.parse({ ...product, sourceReferences: [evidence] }).sourceReferences[0].quote).toBe(chunk.text)
  })
  it.each(['recognized', 'reviewed', 'parsing', 'failed'])('allows unassigned supplementary documents (%s) without blocking product confirmation', (status) => {
    const sources = [{ id: 'contract', name: '汽车电机合同', status: 'recognized' }, { id: 'agreement', name: '汽车电机技术协议', status }]
    const products = [{ id: 'motor', input: { sourceReferences: [{ sourceId: 'contract' }] } }]
    expect(productCoverage({ sources, products })).toMatchObject({ status: 'ready_for_review', blockers: [], unreadableSources: [], unassignedSources: [{ sourceId: 'agreement', name: '汽车电机技术协议' }] })
  })
  it('still blocks unreadable cited sources and an empty product manifest', () => {
    const sources = [{ id: 'contract', name: '汽车电机合同', status: 'parsing' }]
    const products = [{ id: 'motor', input: { sourceReferences: [{ sourceId: 'contract' }] } }]
    expect(productCoverage({ sources, products })).toMatchObject({ status: 'needs_attention', blockers: ['sources_not_ready'], unreadableSources: [{ sourceId: 'contract', name: '汽车电机合同' }] })
    expect(productCoverage({ sources: [], products: [] }).blockers).toEqual(['product_manifest_empty', 'source_package_empty'])
  })
})
