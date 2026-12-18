import { sourceProductRows, selectProductRows, autoProductRows, assertProductRowIdentity, projectSourceRows, productRowIdsForWrite } from './product-source-rows'
import { assertProductEvidenceScope } from './product-evidence-scope'
import { productCoverage } from './product-coverage'
import { assertNoticeInformation, productEvidenceId } from './product-evidence'
import type { DocumentProductInput, DocumentEvidence } from './contracts'

// Neutral automotive fixture: repeated series must not collapse independent product lines.
const text = `| 序号 | 型号 | 机座号 | 功率 | 极数 | 数量 |
| --- | --- | --- | --- | --- | --- |
| 1 | EV-A | A100 | 8 | 4 | 2 |
| 2 | EV-A | A120 | 12 | 6 | 3 |
| 3 | EV-A | A140 | 20 | 8 | 1 |
| 4 | EV-A | A160 | 25 | 10 | 4 |
备注：电机颜色为灰色。
第3项产品工作制为 S1。
所有产品防护等级为 IP54。`
const source = { id: '10000000-0000-4000-8000-000000000001', revision: 'r1', chunks: [{ id: 'c1', page: 1, text }] }
const rows = sourceProductRows(source)
const product: DocumentProductInput = { lineNo: '3', name: '汽车驱动电机', model: 'EV-A', orderQuantity: 1, unit: 'SET', sourceReferences: [{ sourceId: source.id, sourceRevision: 'r1', chunkId: 'c1', quote: text }], rawExtraction: selectProductRows([source], [rows[2].rowId], '3') }
const evidence = (quote: string, productScope: DocumentEvidence['productScope']): DocumentEvidence => ({ sourceId: source.id, sourceRevision: 'r1', chunkId: 'c1', quote, productScope })

it.each(['\n', '\r\n'])('projects wrapped contract headers and cells without changing source evidence (%j)', newline => {
  const contract = [
    '| 序号 | 型号 | 机座号 | 买受人',
    '序列号 | 旋转方向 | 数量 / 交货期 | 数量 / 交货期 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| 序号 | 型号 | 机座号 | 买受人',
    '序列号 | 旋转方向 | 订货',
    '数量(台) | 交货时间 |',
    ...[1, 2, 3, 4].flatMap(n => [
      `| ${n} | EV-A | A${n}00 | AUTO-ORDER-${n} | 从轴伸端看`,
      `顺时针 | ${n} | 2026/11/30 |`
    ]),
    '| 合计 | | | | | 10 | |',
    '合同条款：汽车驱动电机按约定交付。'
  ].join(newline)
  const result = projectSourceRows({ ...source, chunks: [{ id: 'contract', text: contract }] })
  expect(result.rows.map(row => row.lineNo)).toEqual(['1', '2', '3', '4'])
  expect(result.unprojected).toEqual([])
  expect(new Set(result.rows.map(row => row.tableId)).size).toBe(1)
  for (const row of result.rows) {
    expect(contract.slice(row.start, row.end)).toBe(row.quote)
    expect(row.cells).toHaveLength(7)
    expect(row.cells[3].columnPath).toEqual(['买受人序列号'])
    expect(row.cells[5].columnPath).toEqual(['数量 / 交货期', '订货数量(台)'])
    expect(row.cells[4].quote).toBe(`从轴伸端看${newline}顺时针`)
    expect(row.cells[4].rawValue).toBe(`从轴伸端看${newline}顺时针`)
    expect(row.quote).not.toContain('合计')
  }
})

it('does not join a new pipe row or separate prose onto an unclosed physical row', () => {
  const contract = '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 2\n| 2 | AUTO-MOTOR-002 | 3 |\n\n汽车合同条款 | 说明 |'
  const result = projectSourceRows({ ...source, chunks: [{ id: 'contract', text: contract }] })
  expect(result.rows.map(row => row.lineNo)).toEqual(['1', '2'])
  expect(result.rows[0].quote).toBe('| 1 | AUTO-MOTOR-001 | 2')
  expect(result.rows[1].quote).toBe('| 2 | AUTO-MOTOR-002 | 3 |')
})

it.each([true, false])('accepts a standalone header before split rows (repeated header: %s)', repeated => {
  const header = '| 序号 | 型号 | 数量 |'
  const split = { ...source, chunks: [
    { id: 'header', text: header },
    { id: 'first', text: `${repeated ? header + '\n' : ''}| 1 | AUTO-MOTOR-001 | 2 |` },
    { id: 'middle', text: '| 2 | AUTO-MOTOR-002 | 2 |\n| 3 | AUTO-MOTOR-003 | 2 |' },
    { id: 'last', text: '| 4 | AUTO-MOTOR-004 | 2 |' }
  ] }
  const result = projectSourceRows(split)
  expect(result.rows.map(row => row.lineNo)).toEqual(['1', '2', '3', '4'])
  expect(result.unprojected).toEqual([])
  expect(new Set(result.rows.map(row => row.tableId)).size).toBe(1)
  expect(result.rows[3].cells[1].columnPath).toEqual(['型号'])
})

it('still reports a nonnumeric product body after a header as unprojected', () => {
  const result = projectSourceRows({ ...source, chunks: [{ id: 'reference', text: '| 序号 | 型号 | 数量 |\n| 见附表 | 汽车产品见附表 | 见附表 |' }] })
  expect(result.rows).toEqual([])
  expect(result.unprojected).toEqual([expect.objectContaining({ reason: 'product_row_not_projected', rowCount: 1 })])
})

it.each([true, false])('ignores non-product grids after a total and recognizes the next explicit table (split total: %s)', splitTotal => {
  const head = '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 2 |'
  const total = '| 合计 人民币金额（大写）：贰仟元整 | 2 |'
  const projected = projectSourceRows({ ...source, chunks: [
    { id: 'products', text: head + (splitTotal ? '' : '\n' + total) },
    ...(splitTotal ? [{ id: 'total', text: total }] : []),
    { id: 'numeric-clause', text: '| 12个月为汽车电机质保期，按协议提供维修服务。 | 合同条款 | 说明 |' },
    { id: 'clause-fragment', text: '| 00000 | 第三条：汽车订单交付条件及联系信息。 | 第三条：汽车订单交付条件及联系信息。 |' },
    { id: 'clauses', text: '| 第二条：质量要求 | 按技术协议执行 | 合同条款 |' },
    { id: 'signature', text: '| 买方签章 | 卖方签章 | 日期 | 签章位置 |' },
    { id: 'next-products', text: '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车转向电机 | AUTO-STEER-001 | 1 |' }
  ] })
  expect(projected.rows.map(r => r.cells[2].rawValue)).toEqual(['AUTO-MOTOR-001', 'AUTO-STEER-001'])
  expect(projected.unprojected.every(r => r.reason === 'fragment_before_any_table')).toBe(true)
  expect(projected.rows[1].tableId).not.toBe(projected.rows[0].tableId)
})

it.each(['same-block', 'next-block', 'next-chunk', 'after-footer'])('retains numbered product rows after a grouped total: %s', layout => {
  const header = '| 序号 | 产品名称 | 型号 | 数量(台) |'
  const row = (n: number) => `| ${n} | 汽车驱动电机 | AUTO-MOTOR-${n} | 2 |`
  const first = [header, row(1), row(2), '| 合计（第一批） | | | 4 |'].join('\n')
  const rest = [row(3), row(4)].join('\n')
  const chunks = layout === 'same-block' || layout === 'next-block'
    ? [{ id: 'products', text: first + (layout === 'next-block' ? '\n\n' : '\n') + rest }]
    : [{ id: 'products', text: first },
      ...(layout === 'after-footer' ? [{ id: 'footer', text: '| 买方签章 | 卖方签章 | 日期 | 签章位置 |' }] : []),
      { id: 'continuation', text: rest }]
  const projected = projectSourceRows({ ...source, chunks })
  expect(projected.rows.map(r => r.lineNo)).toEqual(['1', '2', '3', '4'])
  expect(new Set(projected.rows.map(r => r.tableId)).size).toBe(1)
  expect(projected.unprojected).toEqual([])
  for (const row of projected.rows) expect(chunks.find(c => c.id === row.chunkId)!.text.slice(row.start, row.end)).toBe(row.quote)
})

it('retains HTML rows following an English grand total', () => {
  const projected = projectSourceRows({ ...source, chunks: [{ id: 'html', text: '<table><tr><th>No.</th><th>Model</th><th>Quantity</th></tr><tr><td>1</td><td>AUTO-MOTOR-001</td><td>2</td></tr><tr><td colspan="3">Grand total: 2</td></tr><tr><td>2</td><td>AUTO-MOTOR-002</td><td>3</td></tr></table>' }] })
  expect(projected.rows.map(r => r.lineNo)).toEqual(['1', '2'])
  expect(projected.unprojected).toEqual([])
})

it.each(['| 1 | AUTO-MOTOR-002 | 2 |', '| 2 | AUTO-MOTOR-002 |', '| 2? | AUTO-MOTOR-002 | 2 |', '| 2? | AUTO-MOTOR-002 |', '| 90000 | AUTO-MOTOR-002 |', '| 2 | AUTO-MOTOR-002 | 第三条：技术要求 | 2 |'])('reports ambiguous numbered continuations after a total: %s', continuation => {
  const projected = projectSourceRows({ ...source, chunks: [
    { id: 'products', text: '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 2 |\n| 总计 | | 2 |' },
    { id: 'continuation', text: continuation }
  ] })
  expect(projected.rows.map(r => r.lineNo)).toEqual(['1'])
  expect(projected.unprojected).toHaveLength(1)
  expect(projected.unprojected[0].reason).not.toBe('fragment_before_any_table')
})

it('keeps page subtotals from closing a product table or blocking its continuation', () => {
  const projected = projectSourceRows({ ...source, chunks: [
    { id: 'first', text: '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 2 |' },
    { id: 'subtotal', text: '| 小计 | 2 |' },
    { id: 'last', text: '| 2 | AUTO-MOTOR-002 | 3 |' }
  ] })
  expect(projected.rows.map(r => r.lineNo)).toEqual(['1', '2'])
  expect(projected.rows[1].tableId).toBe(projected.rows[0].tableId)
  expect(projected.unprojected).toEqual([])
})

it('retains every original cell with immutable row identity and revision', () => {
  expect(rows).toHaveLength(4)
  expect(rows[2].cells.map(c => c.rawValue)).toEqual(['3', 'EV-A', 'A140', '20', '8', '1'])
  expect(rows[2].cells[2].columnPath).toEqual(['机座号'])
  expect(text.slice(rows[2].start, rows[2].end)).toBe(rows[2].quote)
  expect(sourceProductRows(source)).toEqual(rows)
  expect(sourceProductRows({ ...source, revision: 'r2' })[2].rowId).not.toBe(rows[2].rowId)
  expect(autoProductRows([source], product)).toEqual(product.rawExtraction)
})

it('reassociates only the same literal source row across snapshot revisions', () => {
  const current = sourceProductRows({ ...source, revision: 'r2' })
  expect(productRowIdsForWrite([rows[0]], current)).toEqual([rows[0].rowId, current[0].rowId])
  for (const changed of [
    { ...current[0], sourceId: 'another-source' },
    { ...current[0], chunkId: 'another-table' },
    { ...current[0], start: current[0].start + 1 },
    { ...current[0], quote: current[0].quote.replace('EV-A', 'EV-B') },
    current[1]
  ]) expect(productRowIdsForWrite([rows[0]], [changed])).toEqual([rows[0].rowId])
})

it('rejects foreign rows, model/quantity mixing and ambiguous legacy association', () => {
  expect(() => selectProductRows([source], [rows[0].rowId], '3')).toThrow('does not belong')
  expect(() => assertProductRowIdentity(product.rawExtraction!, { ...product, model: 'EV-B' })).toThrow('model')
  expect(() => assertProductRowIdentity(product.rawExtraction!, { ...product, orderQuantity: 3 })).toThrow('quantity')
  expect(autoProductRows([source, { ...source, id: '10000000-0000-4000-8000-000000000002' }], product)).toBeUndefined()
})

it('reassociates unique literal rows when explicitly adopting pre-split evidence', () => {
  const current = sourceProductRows({ ...source, revision: 'parsed-r1', chunks: source.chunks.map(chunk => ({ ...chunk, id: `parsed-${chunk.id}`, text: 'Automotive source\n' + chunk.text })) })
  const canonical = { sourceIds: new Set([source.id]), savedRows: rows }
  expect(productRowIdsForWrite([rows[0]], current)).toEqual([rows[0].rowId])
  expect(productRowIdsForWrite([rows[0]], current, canonical)).toEqual([rows[0].rowId, current[0].rowId])
  expect(productRowIdsForWrite([rows[0]], [current[0], { ...current[0], rowId: 'duplicate-table' }], canonical)).toEqual([rows[0].rowId])
  expect(productRowIdsForWrite([rows[0]], current, { ...canonical, savedRows: [...rows, rows[0]] })).toEqual([rows[0].rowId])
  const changed = { ...current[0], cells: current[0].cells.map((cell, i) => i === 1 ? { ...cell, rawValue: 'Changed' } : cell) }
  expect(productRowIdsForWrite([rows[0]], [changed], canonical)).toEqual([rows[0].rowId])
  const completeHeaders = { ...current[0], cells: current[0].cells.map(cell => ({ ...cell, columnPath: ['Automotive specifications', ...cell.columnPath] })) }
  expect(productRowIdsForWrite([rows[0]], [completeHeaders], canonical)).toEqual([rows[0].rowId, current[0].rowId])
  const conflictingHeaders = { ...rows[0], cells: rows[0].cells.map(cell => ({ ...cell, columnPath: ['Different assembly', ...cell.columnPath] })) }
  expect(productRowIdsForWrite([conflictingHeaders], [completeHeaders], { ...canonical, savedRows: [conflictingHeaders] })).toEqual([rows[0].rowId])
})

it('explains model-column mistakes so intake can correct the same product without changing row ownership', () => {
  for (const model of ['A140', 'EV-A A140']) {
    expect(() => assertProductRowIdentity(product.rawExtraction!, { ...product, model })).toThrow('Source model values: ["EV-A"]')
  }
  expect(() => assertProductRowIdentity(product.rawExtraction!, product)).not.toThrow()
})

it('repairs a legacy combined model using its exact equipment tag and ordinal, never an unrelated cell', () => {
  const tagged = { ...source, chunks: [{ id: 'tagged', text: '| 序号 | 型号 | 机座号 | 位号 |\n| 1 | EV-A | A100 | DRIVE-1 |\n| 2 | EV-A | A140 | DRIVE-2 |' }] }
  const legacy = { lineNo: '2', model: 'EV-A A140', equipmentTag: 'DRIVE-2' }
  expect(autoProductRows([tagged], legacy)?.rows).toEqual([sourceProductRows(tagged)[1]])
  expect(autoProductRows([tagged], { ...legacy, equipmentTag: 'DRIVE-1' })).toBeUndefined()
  expect(autoProductRows([tagged], { ...legacy, equipmentTag: 'A140' })).toBeUndefined()
  expect(autoProductRows([tagged], { ...legacy, equipmentTag: undefined })).toBeUndefined()
  expect(autoProductRows([tagged, { ...tagged, id: '10000000-0000-4000-8000-000000000002' }], legacy)).toBeUndefined()
})

it('rejects other products before conflict detection, including a forged scope label', () => {
  expect(() => assertProductEvidenceScope(product, evidence('20', { kind: 'row', rowId: rows[2].rowId }), source)).not.toThrow()
  expect(() => assertProductEvidenceScope(product, evidence('12', { kind: 'row', rowId: rows[1].rowId }), source)).toThrow('another product line')
  const outside = evidence('12', { kind: 'row', rowId: rows[2].rowId })
  assertProductEvidenceScope(product, outside, source)
  expect(outside.rowAssociation?.code).toBe('quote_outside_row')
  const unscoped = evidence('20', undefined)
  assertProductEvidenceScope(product, unscoped, source)
  expect(unscoped.rowAssociation?.code).toBe('scope_unspecified')
  const unlinked = evidence('20', { kind: 'row', rowId: rows[2].rowId })
  assertProductEvidenceScope({ ...product, rawExtraction: undefined }, unlinked, source)
  expect(unlinked.rowAssociation?.code).toBe('row_unlinked')
  expect(() => assertProductEvidenceScope(product, evidence('12', { kind: 'clause', scopeChunkId: 'c1', scopeQuote: '所有产品防护等级为 IP54。', applicability: 'all_products', rationale: '公共条款核对' }), source)).toThrow('Table values')
})

it('records uncertain clause wording while rejecting foreign tables and explicit other product lines', () => {
  const scope = { kind: 'clause' as const, scopeChunkId: 'c1', scopeQuote: '备注：电机颜色为灰色。', tableId: rows[2].tableId, applicability: 'all_products' as const, rationale: '当前产品表的公共备注' }
  expect(() => assertProductEvidenceScope(product, evidence('电机颜色为灰色', scope), source)).not.toThrow()
  expect(() => assertProductEvidenceScope(product, evidence('电机颜色为灰色', { ...scope, tableId: 'f'.repeat(64) }), source)).toThrow('applicability')
  expect(() => assertProductEvidenceScope(product, evidence('S1', { ...scope, scopeQuote: '第3项产品工作制为 S1。', applicability: 'product' }), source)).not.toThrow()
  expect(() => assertProductEvidenceScope({ ...product, lineNo: '2' }, evidence('S1', { ...scope, scopeQuote: '第3项产品工作制为 S1。', applicability: 'product' }), source)).toThrow('Scope must identify')
  expect(() => assertProductEvidenceScope({ ...product, lineNo: '2' }, evidence('S1', { ...scope, scopeQuote: '第3项产品工作制为 S1。' }), source)).toThrow('Scope must identify')
  const unrelated = evidence('S1', { ...scope, scopeQuote: '所有产品防护等级为 IP54。' })
  expect(() => assertProductEvidenceScope(product, unrelated, source)).not.toThrow()
  expect(unrelated.clauseRecord?.scopeAssessment).toBe('unverified')
  const stale = evidence('20', { kind: 'row', rowId: rows[2].rowId })
  assertProductEvidenceScope(product, stale, { ...source, revision: 'r2' })
  expect(stale.rowAssociation?.code).toBe('row_stale')
})

it('records separated keywords and unmatched quotes without changing submitted wording', () => {
  const scope = { kind: 'clause' as const, scopeChunkId: 'c1', scopeQuote: '备注 / 灰色 / 电机颜色', tableId: rows[2].tableId, applicability: 'all_products' as const, rationale: '当前产品表的公共备注' }
  const split = evidence('电机颜色 / 灰色', scope)
  assertProductEvidenceScope(product, split, source)
  expect(split).toMatchObject({ quote: '电机颜色 / 灰色', clauseRecord: { policy: 'record_only', value: { status: 'keywords' }, scope: { status: 'keywords' } } })
  const unmatched = evidence('未匹配的颜色要求', { ...scope, scopeQuote: '未匹配的范围描述' })
  unmatched.clauseRecord = split.clauseRecord
  assertProductEvidenceScope(product, unmatched, source)
  expect(unmatched.clauseRecord).toMatchObject({ value: { status: 'unmatched' }, scope: { status: 'unmatched' }, scopeAssessment: 'unverified' })
  expect(() => assertProductEvidenceScope(product, evidence('12 / A120', scope), source)).toThrow('Table values')
  expect(() => assertProductEvidenceScope(product, evidence('灰色', { ...scope, scopeChunkId: 'missing' }), source)).toThrow('existing scope chunk')
})

it('retains merged header paths and validates inherited cells without copying another row', () => {
  const html = '<table><tr><th rowspan="2">序号</th><th rowspan="2">型号</th><th colspan="2">主接线盒</th></tr><tr><th>进线方式</th><th>位置</th></tr><tr><td>1</td><td rowspan="2">EV-A</td><td>单口</td><td>右侧</td></tr><tr><td>2</td><td>双口</td><td>左侧</td></tr></table>'
  const s = { ...source, chunks: [{ id: 'html', text: html }] }, r = sourceProductRows(s)
  expect(r).toHaveLength(2)
  expect(r[1].cells[2].columnPath).toEqual(['主接线盒', '进线方式'])
  expect(r[1].cells[1].rawValue).toBe('EV-A')
  expect(r[1].cells[1].inheritedFrom?.quote).toContain('右侧')
  const p = { ...product, lineNo: '2', rawExtraction: selectProductRows([s], [r[1].rowId], '2') }
  expect(() => assertProductEvidenceScope(p, { ...evidence('EV-A', { kind: 'row', rowId: r[1].rowId }), chunkId: 'html' }, s)).not.toThrow()
  const outside = { ...evidence('右侧', { kind: 'row', rowId: r[1].rowId }), chunkId: 'html' }
  assertProductEvidenceScope(p, outside, s)
  expect(outside.rowAssociation?.code).toBe('quote_outside_row')
})

it('reports omitted table rows and duplicate assignments, without guessing rows from OCR prose', () => {
  const sources = [{ ...source, name: '汽车电机合同', status: 'recognized' }]
  const coverage = productCoverage({ sources, products: [{ id: 'p3', input: product }] }, { requireRows: true, availableRows: rows })
  expect(coverage.unassignedRows.map(r => r.lineNo)).toEqual(['1', '2', '4'])
  expect(coverage.blockers).toContain('product_table_rows_unassigned')
  expect(coverage.status).toBe('needs_attention')
  expect(productCoverage({ sources, products: [{ id: 'p3', input: product }, { id: 'other', input: product }] }).duplicateRows).toEqual([rows[2].rowId])
  expect(sourceProductRows({ ...source, chunks: [{ id: 'ocr', text: '汽车电机 EV-A 8 4 EV-A 12 6' }] })).toEqual([])
})

it('authenticates notice targets and before/after separately, allowing absent order quantity', () => {
  const clause = '组件泵A由 M1 更换为 M2，调整后数量2。'
  const notice = { ...source, chunks: [{ id: 'n1', text: clause }] }
  const input: DocumentProductInput = { ...product, orderQuantity: null, rawExtraction: undefined,
    noticeInformation: { schemaVersion: 1, changes: [{ id: 'n-1', target: '泵A', action: 'replace', before: 'M1', after: 'M2', quantityMeaning: 'target_total', evidenceId: productEvidenceId(source.id, 'r1', notice.chunks[0]), quote: clause }] } }
  expect(() => assertNoticeInformation(input, [notice])).not.toThrow()
  expect(() => assertNoticeInformation({ ...input, noticeInformation: { schemaVersion: 1, changes: [{ ...input.noticeInformation!.changes[0], after: 'M3' }] } }, [notice])).toThrow('Copy after')
  expect(() => assertNoticeInformation({ ...input, sourceReferences: [] }, [notice])).toThrow('unavailable ID')
})

it('stitches parser-split continuation chunks that resume without repeating the column header', () => {
  const header = '| 序号 | 设备名称 | 设备型号 | 功率 | 数量(台) |'
  const sep = '| --- | --- | --- | --- | --- |'
  const row = (n: number) => `| ${n} | #${n} 汽车驱动电机 | YE4-100L${n % 2 ? 1 : 2}-4 | 2.2kW | 1 |`
  const split = {
    id: '10000000-0000-4000-8000-000000000002', revision: 'r1',
    chunks: [
      { id: 'head', page: 25, text: `#### 附件二：供货明细表及分项报价\n\n${header}\n${sep}\n${[1, 2, 3, 4, 5, 6, 7, 8].map(row).join('\n')}` },
      // Real parser shape: the heading repeats, the table resumes on a data row, and the
      // separator line lands after the first continued row instead of a header.
      { id: 'cont', page: 26, text: `#### 附件二：供货明细表及分项报价\n\n${row(9)}\n${sep}\n${[10, 11].map(row).join('\n')}` }
    ]
  }
  const stitched = projectSourceRows(split)
  expect(stitched.rows.map(r => r.lineNo)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'])
  expect(new Set(stitched.rows.map(r => r.tableId)).size).toBe(1)
  expect(stitched.rows[10].cells.map(c => c.columnPath)).toEqual(stitched.rows[0].cells.map(c => c.columnPath))
  expect(stitched.unprojected).toEqual([])

  // A different table restarting its own 序号 column is a separate table, not a continuation.
  const spare = { id: split.id, revision: 'r1', chunks: [split.chunks[0], split.chunks[1], { id: 'spare', page: 27, text: '#### 附件三：备品备件\n\n| 序号 | 名称 | 数量 |\n| --- | --- | --- |\n| 1 | 手拉葫芦 | 2 |\n| 2 | 绝缘电阻测试仪 | 1 |' }] }
  const two = projectSourceRows(spare)
  expect(two.rows.map(r => r.lineNo)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '1', '2'])
  expect(two.rows[11].tableId).not.toBe(two.rows[0].tableId)
  expect(two.unprojected).toEqual([])
})

it('reports unattributable table fragments and blocks ready instead of dropping rows silently', () => {
  const header = '| 序号 | 设备名称 | 设备型号 | 功率 | 数量(台) |'
  const sep = '| --- | --- | --- | --- | --- |'
  const row = (n: number) => `| ${n} | #${n} 汽车驱动电机 | YE4-100L1-4 | 2.2kW | 1 |`
  const source = {
    id: '10000000-0000-4000-8000-000000000002', revision: 'r1',
    chunks: [
      { id: 'head', text: `${header}\n${sep}\n${[1, 2].map(row).join('\n')}` },
      // Three columns where the active table has five: attribution would be a guess.
      { id: 'odd', text: '| a | b | c |\n| 1 | 2 | 3 |' }
    ]
  }
  const { rows, unprojected } = projectSourceRows(source)
  expect(rows.map(r => r.lineNo)).toEqual(['1', '2'])
  expect(unprojected).toEqual([{ chunkId: 'odd', tableIndex: 0, rowCount: 2, reason: 'table_fragment_without_header', start: 0, end: source.chunks[1].text.length }])

  // A fragment whose ordinals restart cannot be a continuation either.
  const restart = projectSourceRows({ id: source.id, revision: 'r1', chunks: [source.chunks[0], { id: 'dup', text: row(1).replace('YE4-100L1-4', 'X') + '\n' + row(2).replace('YE4-100L1-4', 'X') }] })
  expect(restart.rows.map(r => r.lineNo)).toEqual(['1', '2'])
  expect(restart.unprojected).toEqual([expect.objectContaining({ chunkId: 'dup', reason: 'ordinal_conflict' })])

  // A signature/letterhead block before any projected table is not product-table content.
  const letterhead = projectSourceRows({ id: source.id, revision: 'r1', chunks: [{ id: 'sign', text: '| 甲 方 | 示例汽车客户 | 乙 方 | 示例汽车供应商 |\n| --- | --- | --- | --- |\n| 地 址 | 示例客户地址 | 地 址 | 示例供应商地址 |' }, source.chunks[0]] })
  expect(letterhead.rows.map(r => r.lineNo)).toEqual(['1', '2'])
  expect(letterhead.unprojected).toEqual([expect.objectContaining({ chunkId: 'sign', reason: 'fragment_before_any_table' })])
  expect(productCoverage({ sources: [{ ...source, name: '汽车电机合同', status: 'recognized' }], products: [] }, { availableRows: letterhead.rows, unprojectedRows: letterhead.unprojected }).blockers).not.toContain('product_rows_unprojected')

  const sources = [{ ...source, name: '汽车电机合同', status: 'recognized' }]
  const coverage = productCoverage({ sources, products: [] }, { availableRows: rows, unprojectedRows: unprojected })
  expect(coverage.status).toBe('needs_attention')
  expect(coverage.blockers).toContain('product_rows_unprojected')
})
