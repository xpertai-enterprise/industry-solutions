jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: { id: 'capabilities' } }))
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'node:crypto'
import { evidenceRefs, resolveEvidenceRefs, slimClauseRefs } from './evidence-refs'
import { selectProductRows, sourceProductRows } from './product-source-rows'
import { budgetPage, MAX_READ_CHARS, slimRowView } from './source-read-views'
import { DocumentSourceService } from './document-source.service'
import { DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity } from './document-bom.entities'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentBomStore } from './document-bom.store'
import type { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import type { DocumentActor } from './contracts'

const sourceId = '10000000-0000-4000-8000-000000000001'
const caseId = '10000000-0000-4000-8000-000000000002'
const revision = 'a'.repeat(64)
const revisionless = { id: sourceId, revision, chunks: [
  { id: 'table-chunk', page: 3, text: '<table><tr><th>序号</th><th>设备型号</th><th>数量（台）</th></tr><tr><td>1</td><td>YE4-100L1-4</td><td>2</td></tr><tr><td>2</td><td>YBX4-200L-4</td><td>1</td></tr></table>' },
  { id: 'prose-chunk', page: 4, text: '技术条款：供货电机的电压、防护等级、安装方式等具体参数特征以现场测绘、双方确认的为准。' }
] }

describe('slim read views', () => {
  it('returns raw values and resolvable identifiers without leaking raw quotes into the payload', () => {
    const { tables, rows } = slimRowView(revisionless)
    expect(tables).toHaveLength(1)
    expect(tables[0].headers).toEqual([['序号'], ['设备型号'], ['数量（台）']])
    expect(rows.map(row => row.lineNo)).toEqual(['1', '2'])
    expect(rows[0].cells).toEqual(['1', 'YE4-100L1-4', '2'])
    expect(rows[0].cellRefIds).toHaveLength(3)
    expect(rows[0].cellRefIds.every(id => /^[a-f0-9]{64}$/.test(id))).toBe(true)
    const payload = JSON.stringify({ tables, rows })
    expect(payload).not.toContain('<td')
    expect(payload).not.toContain('inheritedFrom')
    expect(payload).not.toContain('"quote"')
  })

  it('keeps rowId and cellRefIds identical to the write-time catalog and row selection', () => {
    const { rows } = slimRowView(revisionless)
    const persisted = sourceProductRows(revisionless)
    expect(rows.map(row => row.rowId)).toEqual(persisted.map(row => row.rowId))
    const resolved = resolveEvidenceRefs(rows[0].cellRefIds.map(refId => ({ refId })), [revisionless])
    expect(resolved).toHaveLength(3)
    expect(resolved.every(evidence => evidence.productScope?.kind === 'row' && evidence.productScope.rowId === rows[0].rowId)).toBe(true)
    expect(() => selectProductRows([revisionless], [rows[0].rowId], '1')).not.toThrow()
    // Every delivered refId is a current catalog member; stale or invented IDs still fail at write time.
    const catalog = new Set(evidenceRefs([revisionless]).map(ref => ref.refId))
    expect(rows.flatMap(row => row.cellRefIds).every(id => catalog.has(id))).toBe(true)
  })

  it('previews clause references without shipping their full text', () => {
    const long = { id: sourceId, revision, chunks: [{ id: 'long-chunk', page: 9, text: '技术条款：' + '供货电机的电压、防护等级、安装方式等具体参数特征应当以现场测绘并经双方书面确认的结果为准，任何单方检测记录不得替代双方确认文件。'.repeat(3) }] }
    const full = evidenceRefs([long]).filter(ref => ref.kind === 'clause')
    expect(full.length).toBeGreaterThan(0)
    expect(full[0].text.length).toBeGreaterThan(120)
    const refs = slimClauseRefs(long)
    expect(refs.map(ref => ref.refId)).toEqual(full.map(ref => ref.refId))
    expect(refs[0].preview).toHaveLength(120)
    expect(refs[0].preview).not.toEqual(full[0].text)
    // Table wrapper fragments are selection noise and never become clause previews.
    const mixed = slimClauseRefs(revisionless)
    expect(mixed.every(ref => !/^<\/?\w*$/.test(ref.preview.trim()))).toBe(true)
    expect(mixed.every(ref => ref.preview.length <= 120)).toBe(true)
  })

  it('budget paging withholds whole items and always delivers one', () => {
    const items = Array.from({ length: 5 }, (_, index) => ({ index, text: 'x'.repeat(30) }))
    const small = (item: { text: string }) => item.text.length
    const first = budgetPage(items, 0, 10, small, 100)
    expect(first.items).toHaveLength(3)
    expect(first.truncated).toBe(true)
    const second = budgetPage(items, 3, 10, small, 100)
    expect(second.items.map(item => item.index)).toEqual([3, 4])
    expect(second.truncated).toBe(false)
    // A lone oversized item is still delivered whole; read() adds its own oversized flag on top.
    const huge = budgetPage([{ index: 0, text: 'x'.repeat(MAX_READ_CHARS + 1) }], 0, 10, small, MAX_READ_CHARS)
    expect(huge.items).toHaveLength(1)
    expect(huge.truncated).toBe(false)
  })
})

describe('document_read_source views', () => {
  const agent: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_InquiryEngineer', features: ['bom_lifecycle.workbench'], surface: 'agent', execution: { caseId, productLineId: randomUUID(), nodeKey: 'document-products', operationId: 'op-1' } }
  function fixture(loadResult: unknown[] = [{ id: sourceId, caseId, snapshotRevision: revision, name: 'contract.docx', sourceType: 'contract' }], snapshotChunks: { id: string; page?: number; text: string }[] = revisionless.chunks) {
    const find = jest.fn().mockResolvedValue(loadResult)
    const insertValues = jest.fn().mockReturnValue({ orIgnore: () => ({ execute: async () => undefined }) })
    const repos = new Map<unknown, unknown>([
      [LifecycleSourceDocumentEntity, { find }],
      [DocumentBomSourceSnapshotEntity, { findOneByOrFail: jest.fn().mockResolvedValue({ sourceRevision: revision, snapshot: { chunks: snapshotChunks } }) }],
      [DocumentBomSourceReadEntity, { createQueryBuilder: () => ({ insert: () => ({ values: insertValues }) }) }]
    ])
    const store = { requireCase: jest.fn().mockResolvedValue({ documentCase: { productsConfirmed: false } }), dataSource: { manager: { getRepository: () => ({ existsBy: async () => false }) }, getRepository: (entity: unknown) => repos.get(entity) } } as unknown as DocumentBomStore
    const built = new DocumentSourceService(store, {} as CaseKnowledgeScopeService, { require: () => ({}) } as unknown as RuntimeCapabilityRegistry)
    return { service: built, find, insertValues }
  }
  const query = (view: 'text' | 'rows' | 'refs', offset = 0, limit = 100) => ({ offset, limit, view })

  it('accepts the full tool input shape: identity fields ride along without failing the view budget parse', async () => {
    const { service } = fixture()
    // The document-products tool passes its complete validated input through, exactly as
    // document.middleware.ts does: sources.read(actor, input.caseId, input.sourceId, input).
    const result = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, { caseId, sourceId, view: 'text', offset: 0, limit: 1 })))
    expect(result.chunks).toHaveLength(1)
    expect(result.total).toBe(2)
  })

  it('text view pages chunks with budget metadata and registers delivered reads', async () => {
    const { service, insertValues } = fixture()
    const result = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, query('text', 0, 1))))
    expect(result.total).toBe(2)
    expect(result.chunks).toHaveLength(1)
    expect(result.chunks[0].text).toContain('<table')
    expect(result.chunks[0].evidenceReference).toMatchObject({ sourceId, chunkId: 'table-chunk', page: 3 })
    expect(result.nextOffset).toBe(1)
    expect(result.truncated).toBe(true)
    expect(insertValues).toHaveBeenCalledTimes(1)
  })

  it('marks a single oversized chunk instead of shipping it, and does not register it as read', async () => {
    const { service, insertValues } = fixture(undefined, [{ id: 'big-chunk', page: 1, text: 'x'.repeat(MAX_READ_CHARS + 10) }])
    const result = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, query('text', 0, 10))))
    expect(result.chunkTooLarge).toEqual(['big-chunk'])
    expect(result.chunks[0].oversized).toBe(true)
    expect(result.chunks[0].text).toBeUndefined()
    expect(result.nextOffset).toBe(1)
    expect(result.truncated).toBe(true)
    expect(insertValues).not.toHaveBeenCalled()
  })

  it('rows view pages by row with nextOffset and omits chunk text', async () => {
    const { service } = fixture()
    const page = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, query('rows', 0, 1))))
    expect(page.total).toBe(2)
    expect(page.rows).toHaveLength(1)
    expect(page.rows[0].lineNo).toBe('1')
    expect(page.tables[0].headers).toEqual([['序号'], ['设备型号'], ['数量（台）']])
    expect(JSON.stringify(page)).not.toContain('<td')
    expect(page.nextOffset).toBe(1)
    expect(page.chunks).toMatchObject([{ chunkId: 'table-chunk', evidenceReference: { page: 3 } }])
    const last = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, query('rows', 1, 1))))
    expect(last.rows[0].lineNo).toBe('2')
    expect(last.nextOffset).toBeNull()
    expect(last.truncated).toBe(false)
  })

  it('refs view previews clauses for citation without full text', async () => {
    const longProse = [{ id: 'long-chunk', page: 9, text: '技术条款：' + '供货电机的电压、防护等级、安装方式等具体参数特征应当以现场测绘并经双方书面确认的结果为准，任何单方检测记录不得替代双方确认文件。'.repeat(3) }]
    const { service } = fixture([{ id: sourceId, caseId, snapshotRevision: revision, name: 'contract.docx', sourceType: 'contract' }], longProse)
    const result = JSON.parse(JSON.stringify(await service.read(agent, caseId, sourceId, query('refs', 0, 100))))
    expect(result.total).toBeGreaterThan(0)
    expect(result.refs.every((ref: { preview: string; refId: string }) => ref.preview.length <= 120 && /^[a-f0-9]{64}$/.test(ref.refId))).toBe(true)
    expect(result.refs[0].preview).toHaveLength(120)
    // The full clause stays server-side; resolution still returns the original quote for validation.
    const resolved = resolveEvidenceRefs(result.refs.slice(0, 1).map((ref: { refId: string }) => ({ refId: ref.refId, applicability: 'product' })), [{ id: sourceId, revision, chunks: longProse }])
    expect(resolved[0].quote.trim().length).toBeGreaterThan(120)
  })

  it('falls back to a full refresh only when the requested source has no snapshot', async () => {
    const pending = [{ id: sourceId, caseId, snapshotRevision: null, name: 'new.docx', sourceType: 'contract', knowledgeDocumentId: null }]
    const { service, find } = fixture(pending)
    await expect(service.read(agent, caseId, sourceId, query('text'))).rejects.toThrow('Wait for this Case source to finish processing')
    expect(find).toHaveBeenCalledTimes(3) // Initial lookup, refresh input, then the adopted database state.
  })
})
