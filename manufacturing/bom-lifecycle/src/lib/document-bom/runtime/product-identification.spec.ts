import { compareLineNo, identifyProductScope } from './product-identification'
import { sourceProductRows } from './product-source-rows'
import { productIntakeBatch, restoreProductRow } from './product-row-intake'
import { productRowsWriteSchema } from './product-identification-contracts'

const sourceId = '30000000-0000-4000-8000-000000000001'
it('blocks identification when a numbered product-like fragment precedes the first usable header', () => {
  const f = fixture(1)
  f.source.chunks.unshift({ id: 'missing-header', text: '| 1 | 汽车驱动电机 | AUTO-MOTOR-009 | 3 |' })
  const scope = identifyProductScope({ ...f.input, products: [] })
  expect(scope.summary).toMatchObject({ status: 'needs_attention', canConfirm: false, nextAction: 'resolve_issues' })
  expect(scope.summary.blockers).toContain('product_rows_unprojected')
})
function fixture(count: number, complete = false) {
  const header = '| 序号 | 产品名称 | 型号 | 数量(台) |'
  const data = (n: number) => `| ${n} | 汽车驱动电机 | AUTO-MOTOR-${n} | 1 |`
  const source = { id: sourceId, sourceType: 'contract', name: '示例汽车合同', revision: 'r1', status: 'recognized',
    chunks: Array.from({ length: Math.ceil(count / 13) }, (_,i) => ({ id: `chunk-${i}`, text: `${i ? '' : header + '\n'}${Array.from({ length: Math.min(13, count - i * 13) }, (_,j) => data(i * 13 + j + 1)).join('\n')}` })) }
  if (complete) source.chunks = [{ id: 'parsed-table', text: source.chunks.map(chunk => chunk.text).join('\n') }]
  const rows = sourceProductRows(source)
  const products = rows.map((row,index) => ({ id: `product-${index}`, input: restoreProductRow(row) }))
  return { source, rows, products, input: { kind: 'contract', sources: [source], products } }
}

it('completes an ordinary ten-row order in one read and one minimal submission', () => {
  const f = fixture(10), before = identifyProductScope({ ...f.input, products: [] })
  const batch = productIntakeBatch(before, 'case', 'execution')
  expect(batch.rows).toHaveLength(10)
  expect(productRowsWriteSchema.parse({ batchRef: batch.batchRef, rowIds: batch.rows.map(r => r.rowId) })).toEqual({ batchRef: batch.batchRef, rowIds: f.rows.map(r => r.rowId) })
  expect(identifyProductScope(f.input).summary).toMatchObject({ canConfirm: true, status: 'ready_for_review', totalRows: 10, assignedRows: 10, pendingRows: 0 })
  expect(f.products[0].input).toMatchObject({ name: '汽车驱动电机', model: 'AUTO-MOTOR-1', unit: '台', orderQuantity: 1 })
})

it.each([false, true])('batches all 347 rows without cutting rows (complete table: %s)', complete => {
  const f = fixture(347, complete)
  expect(f.source.chunks).toHaveLength(complete ? 1 : 27)
  expect(f.rows).toHaveLength(347)
  const partial = identifyProductScope({ ...f.input, products: f.products.slice(0,20) })
  expect(partial.summary).toMatchObject({ canConfirm: false, status: 'in_progress', pendingRows: 327, assignedRows: 20, nextAction: 'read_next_batch' })
  const next = productIntakeBatch(partial, 'case', 'execution')
  expect(next.rows.map(r => r.lineNo)).toEqual(Array.from({ length: 20 }, (_,i) => String(i+21)))
  let saved = 0, batches = 0
  while (saved < f.rows.length) {
    const scope = identifyProductScope({ ...f.input, products: f.products.slice(0,saved) })
    saved += productIntakeBatch(scope, 'case', 'execution').rows.length
    batches++
  }
  expect(batches).toBe(18)
  expect(identifyProductScope(f.input).summary.canConfirm).toBe(true)
})

it('includes a wholly unclaimed table and source, without forcing supplementary drawings into the scope', () => {
  const f = fixture(1), another = { ...f.source, id: '30000000-0000-4000-8000-000000000002' }
  const supplementary = { ...another, id: '30000000-0000-4000-8000-000000000003', sourceType: 'drawing', status: 'parsing' }
  expect(identifyProductScope({ ...f.input, sources: [f.source, another, supplementary] }).summary).toMatchObject({ totalRows: 2, assignedRows: 1, pendingRows: 1, canConfirm: false, unreadableSourceCount: 0 })
  const twoTables = { ...f.source, chunks: [...f.source.chunks, { ...f.source.chunks[0], id: 'table-2' }] }
  expect(identifyProductScope({ ...f.input, sources: [twoTables] }).summary.pendingRows).toBe(1)
})

it('does not let omitted or stale row references turn the entire table invisible', () => {
  const f = fixture(2)
  const missing = identifyProductScope({ ...f.input, products: f.products.map(p => ({ ...p, input: { ...p.input, rawExtraction: undefined } })) })
  expect(missing.summary.blockers).toEqual(expect.arrayContaining(['product_rows_missing', 'product_table_rows_unassigned']))
  expect(missing.summary.pendingRows).toBe(2)
  expect(identifyProductScope({ ...f.input, sources: [{ ...f.source, revision: 'r2' }] }).summary.blockers).toContain('product_rows_stale')
})

it('keeps evidence-only notices compatible and requires explicit source review for prose contracts', () => {
  const f = fixture(1), prose = { ...f.source, chunks: [{ id: 'prose', text: '采购汽车驱动电机一台。' }] }
  const products = f.products.map(p => ({ ...p, input: { ...p.input, rawExtraction: undefined } }))
  const input = { kind: 'contract', sources: [prose], products }
  const unresolved = identifyProductScope(input)
  expect(unresolved.summary.blockers).toContain('product_scope_unverified')
  const scopeReview = { fingerprint: unresolved.summary.fingerprint, excludedTableIds: [], excludedRowIds: [], reviewedSourceIds: [sourceId], reason: '已核对全文产品范围', reviewedBy: 'user', reviewedAt: new Date().toISOString() }
  expect(identifyProductScope({ ...input, scopeReview }).summary.canConfirm).toBe(true)
  expect(identifyProductScope({ ...input, kind: 'technical_notice' }).summary.canConfirm).toBe(true)
  expect(identifyProductScope({ ...input, scopeReview, sources: [{ ...prose, revision: 'r2' }] }).summary.canConfirm).toBe(false)
})

it('counts human exclusions without treating unsubmitted rows as excluded', () => {
  const f = fixture(3), input = { ...f.input, products: f.products.slice(0,2) }
  const { summary } = identifyProductScope(input)
  const scopeReview = { fingerprint: summary.fingerprint, excludedTableIds: [], excludedRowIds: [f.rows[2].rowId], reviewedSourceIds: [], reason: '第三行属于组件说明', reviewedBy: 'user', reviewedAt: new Date().toISOString() }
  expect(identifyProductScope({ ...input, scopeReview }).summary).toMatchObject({ totalRows: 3, assignedRows: 2, excludedRows: 1, pendingRows: 0, canConfirm: true })
  expect(identifyProductScope({ ...f.input, scopeReview }).summary.blockers).toContain('product_excluded_row_assigned')
})

it('rejects redundant payload fields and refuses to invent missing units or ambiguous numbers', () => {
  const f = fixture(1), batch = productIntakeBatch(identifyProductScope({ ...f.input, products: [] }), 'case', 'execution')
  expect(productRowsWriteSchema.safeParse({ batchRef: batch.batchRef, rowIds: [f.rows[0].rowId], caseId: 'case', product: {} }).success).toBe(false)
  const noUnit = { ...f.rows[0], cells: f.rows[0].cells.map(c => ({ ...c, columnPath: c.columnPath.map(h => h.replace('(台)', '')) })) }
  expect(() => restoreProductRow(noUnit)).toThrow('unit')
  const badQuantity = { ...f.rows[0], cells: f.rows[0].cells.map((c,i) => i === 3 ? { ...c, rawValue: '1,000' } : c) }
  expect(() => restoreProductRow(badQuantity)).toThrow('unambiguous')
})

it('blocks malformed numbered rows rather than silently reducing the denominator', () => {
  const f = fixture(1)
  f.source.chunks[0].text += '\n| 2 | 汽车驱动电机 |'
  expect(identifyProductScope(f.input).summary.blockers).toContain('product_rows_unprojected')
})

it.each([false, true])('requires all product rows following a grouped total before confirmation (split: %s)', split => {
  const f = fixture(4), lines = f.source.chunks[0].text.split('\n')
  const first = [...lines.slice(0, 3), '| 合计（第一批） | | | 2 |'].join('\n')
  const rest = lines.slice(3).join('\n')
  f.source.chunks = split ? [{ id: 'first', text: first }, { id: 'rest', text: rest }] : [{ id: 'products', text: first + '\n' + rest }]
  const rows = sourceProductRows(f.source)
  const products = rows.map((row, index) => ({ id: `product-${index}`, input: restoreProductRow(row) }))
  const partial = identifyProductScope({ ...f.input, products: products.slice(0, 2) })
  expect(partial.summary).toMatchObject({ canConfirm: false, totalRows: 4, assignedRows: 2, pendingRows: 2 })
  expect(productIntakeBatch(partial, 'case', 'execution').rows.map(r => r.lineNo)).toEqual(['3', '4'])
  expect(identifyProductScope({ ...f.input, products }).summary).toMatchObject({ canConfirm: true, totalRows: 4, assignedRows: 4, pendingRows: 0 })
})

it.each(['| 2 | 汽车驱动电机 |', '| 1 | 汽车驱动电机 | AUTO-MOTOR-2 | 1 |'])('blocks unprojectable product rows after a total: %s', continuation => {
  const f = fixture(1)
  f.source.chunks[0].text += '\n| 合计 | | | 1 |'
  f.source.chunks.push({ id: 'rest', text: continuation })
  const scope = identifyProductScope(f.input)
  expect(scope.summary.canConfirm).toBe(false)
  expect(scope.summary.blockers).toContain('product_rows_unprojected')
})

it('requires an explicit revision-bound exclusion for an appendix reference table', () => {
  const f = fixture(1)
  f.source.chunks.unshift({ id: 'reference', text: '| 序号 | 产品名称 | 数量 |\n| 见附表 | 见附表 | 见附表 |\n| 合计 | 汽车订单金额 | 100 |' })
  const scope = identifyProductScope(f.input)
  expect(scope.summary).toMatchObject({ assignedRows: 1, pendingRows: 0, canConfirm: false })
  expect(scope.unprojected).toHaveLength(1)
  const scopeReview = { fingerprint: scope.summary.fingerprint, excludedTableIds: [], excludedRowIds: [], reviewedSourceIds: [],
    excludedFragmentIds: [scope.unprojected[0].fragmentId], reason: '首页仅引用汽车产品附表及汇总金额', reviewedBy: 'user', reviewedAt: new Date().toISOString() }
  expect(identifyProductScope({ ...f.input, scopeReview }).summary.canConfirm).toBe(true)
  expect(identifyProductScope({ ...f.input, scopeReview: { ...scopeReview, excludedFragmentIds: [] } }).summary.canConfirm).toBe(false)
  expect(identifyProductScope({ ...f.input, scopeReview, sources: [{ ...f.source, revision: 'r2' }] }).summary.blockers).toContain('product_rows_unprojected')
  f.source.chunks[0].text += '\n| 待核对汽车产品 | AUTO-MOTOR-002 | 1 |'
  expect(identifyProductScope({ ...f.input, scopeReview }).summary.blockers).toContain('product_rows_unprojected')
})

it('keeps separate malformed fragments distinct and does not waive omitted valid rows', () => {
  const f = fixture(2)
  f.source.chunks[0].text += '\n| 3 | 汽车驱动电机 |\n| 4 | 汽车驱动电机 |'
  const scope = identifyProductScope(f.input)
  expect(new Set(scope.unprojected.map(f => f.fragmentId)).size).toBe(2)
  expect(scope.unprojected.map(fragment => f.source.chunks[0].text.slice(fragment.start, fragment.end))).toEqual(['| 3 | 汽车驱动电机 |', '| 4 | 汽车驱动电机 |'])
  const scopeReview = { fingerprint: scope.summary.fingerprint, excludedTableIds: [], excludedRowIds: [], reviewedSourceIds: [],
    excludedFragmentIds: [scope.unprojected[0].fragmentId], reason: '仅复核第一个汽车资料片段', reviewedBy: 'user', reviewedAt: new Date().toISOString() }
  expect(identifyProductScope({ ...f.input, scopeReview }).summary.blockers).toContain('product_rows_unprojected')
  const missing = identifyProductScope({ ...f.input, products: f.products.slice(0,1), scopeReview: { ...scopeReview, excludedFragmentIds: scope.unprojected.map(f => f.fragmentId) } })
  expect(missing.summary.blockers).toContain('product_table_rows_unassigned')
})

it('orders line numbers naturally for the workbench list instead of lexicographically', () => {
  const shuffled = ['100', '10', '99', '9', '1', '2', '11', 'A1', 'A2', '10']
  expect([...shuffled].sort(compareLineNo)).toEqual(['1', '2', '9', '10', '10', '11', '99', '100', 'A1', 'A2'])
  expect(compareLineNo('2', '10')).toBeLessThan(0)
  expect(compareLineNo('10', '10')).toBe(0)
})

it('summarizes all saved products across pages by distinct model and exact unit, including missing quantities', () => {
  const f = fixture(24)
  f.products.forEach(({input}, index) => {
    input.model = 'M' + index % 4
    if (index === 0) input.name = input.model
    if (index >= 21) {
      input.unit = '套'
      input.orderQuantity = index === 23 ? null : index === 21 ? 0.1 : 0.2
    }
  })
  expect(identifyProductScope(f.input).summary).toMatchObject({ productCount: 24, totals: {
    modelCount: 4, namesUsingModel: 1, unquantified: 1, quantities: [{unit:'台',quantity:'21'},{unit:'套',quantity:'0.3'}]
  } })
})
