import { evidenceRefs } from './evidence-refs'
import { isCompactExtractionAction } from './agent-extraction-inputs'
import { sourceProductRows } from './product-source-rows'
jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined }, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
jest.mock('./middleware-policy', () => ({ documentMiddlewarePolicy: jest.fn(async () => null), legacyNodeMiddlewareToolNames: jest.fn(async () => null) }))
jest.mock('./product-intake-rows', () => ({ ...jest.requireActual('./product-intake-rows'), claimIntakeBatch: jest.fn() }))
jest.mock('./product-identification-store', () => ({ loadProductIdentification: jest.fn() }))
jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))
import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { ToolMessage } from '@langchain/core/messages'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { ChatMessageEventTypeEnum } from '@xpert-ai/contracts'
import { DataSource } from 'typeorm'
import { productEvidenceId } from './product-evidence'
import { DocumentMiddlewareTools } from './document.middleware'
import { DocumentBomStore } from './document-bom.store'
import { documentMiddlewarePolicy } from './middleware-policy'
import { claimIntakeBatch } from './product-intake-rows'
import { loadProductIdentification } from './product-identification-store'
import { identifyProductScope } from './product-identification'
import { productIntakeBatch } from './product-row-intake'
import { documentStageToolNames } from './capability-contracts'
import { z } from 'zod/v3'
import { createDocumentBomPreview } from '../preview'
import { studioRuntimeSchema } from './ui-contracts'
import { DocumentBomCaseEntity } from './document-bom.entities'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import type { DocumentMutationReceipt } from './contracts'
const context = { tenantId: 'tenant', organizationId: 'org', userId: 'user', agentKey: 'Agent_InquiryEngineer' }
const builder = () => new DocumentMiddlewareTools({ execute: jest.fn() }, { get: jest.fn() }, { read: jest.fn() }, new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} })), { list: jest.fn() })
afterEach(() => { jest.mocked(documentMiddlewarePolicy).mockReset(); jest.mocked(dispatchCustomEvent).mockClear(); jest.mocked(claimIntakeBatch).mockReset(); jest.mocked(loadProductIdentification).mockReset() })
it('commits valid component proposals on both sides of a malformed item and exposes only draft tools', async () => {
  const caseId = '10000000-0000-4000-8000-000000000001', productLineId = '20000000-0000-4000-8000-000000000001'
  const sourceId = '30000000-0000-4000-8000-000000000001'
  const evidence = [{ sourceId, sourceRevision: 'R1', chunkId: 'clause', quote: '汽车电机温度传感器' }]
  const snapshot = createDocumentBomPreview('contract')
  const runtime = studioRuntimeSchema.parse({ productsConfirmed: true, caseRevision: 1, completed: false, sources: [], contexts: [], cases: [], permissions: [], products: [{ id: productLineId, revision: 1, phase: 'matched', input: { lineNo: '1', name: '汽车电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'EA', sourceReferences: evidence }, artifacts: {}, observations: [], changeIntents: [], extractionComplete: true, featureContract: [], materialRequests: [] }] })
  const store = new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} }))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { kind: 'contract' }) })
  snapshot.products[0].id = productLineId
  snapshot.products[0].candidates = [{ ...snapshot.products[0].candidates[0], admission: 'passed',
    structureComparison: { version: 'pbom-structure-v1', status: 'evaluated', score: 100, targets: 10, aligned: 10, missing: 0, extra: 0, unknown: 0, relationshipChanges: 0, quantityChanges: 0, fullMatch: true,
      mappings: Array.from({length:10},(_,i)=>({target:`target-${i}`,candidate:`mapped-${i}`,status:'aligned' as const,differences:[]})),detailsTruncated:false,warnings:[] },
    graphSearch: { status:'available',truncated:false,warnings:[],sources:[],entities:[{id:'full-graph-must-stay-out',name:'Neutral fixture',type:'component'}],relations:[],evidencePaths:[] } }]
  const otherProductId = '20000000-0000-4000-8000-000000000002'
  runtime.products.push({ ...runtime.products[0], id: otherProductId, input: { ...runtime.products[0].input, lineNo: '2' } })
  let revision = 1
  const execute = jest.fn(async (..._args: Parameters<import('./document-runtime.service').DocumentRuntimeService['execute']>): Promise<DocumentMutationReceipt> => ({ caseId, productLineId, revision: ++revision, caseRevision: revision, status: 'component_change_draft', blockers: [] }))
  const tools = await new DocumentMiddlewareTools({ execute }, { get: jest.fn(async () => ({ item: snapshot, runtime })) }, { read: jest.fn() }, store, { list: jest.fn() }).build({ ...context, agentKey: 'Agent_BomEngineer' }, 'engineering', { nodeKey: 'product-change-review' })
  expect(tools.tools!.map(t => t.name).sort()).toEqual(documentStageToolNames('product-change-review').sort())
  expect(tools.tools!.some(t => /approve|lock/.test(t.name))).toBe(false)
  const read = tools.tools!.find(t => t.name === 'bom_lifecycle_document_context')!, write = tools.tools!.find(t => t.name === 'bom_lifecycle_document_put_component_changes')!
  const config = { configurable: { context: { documentBomExecution: { caseId, productLineId, operationId: 'component-execution', nodeKey: 'product-change-review' } } } }
  const currentContext = await read.invoke({ type: 'tool_call', name: read.name, id: 'read', args: { caseId } }, config)
  expect(JSON.stringify(currentContext)).toContain(productLineId)
  expect(JSON.stringify(currentContext)).not.toContain(otherProductId)
  expect(JSON.stringify(currentContext)).toContain('referenceMatching')
  expect(JSON.stringify(currentContext)).toContain('mapped-7')
  expect(JSON.stringify(currentContext)).not.toContain('mapped-8')
  expect(JSON.stringify(currentContext)).not.toContain('full-graph-must-stay-out')
  await expect(read.invoke({ type: 'tool_call', name: read.name, id: 'wrong-product', args: { caseId, productLineId: otherProductId } }, config)).rejects.toThrow('current product execution')
  const proposal = { id: 'sensor-a', title: '汽车测温组件', searchId: sourceId, type: 'add_component', targetNodeKey: 'root', materialName: '汽车温度传感器', quantity: 6, unit: 'EA', baseline: 'unknown', rationale: '原组件是否存在需要进一步核实。', unresolved: ['安装尺寸待核实'], evidence }
  const result = await write.invoke({ type: 'tool_call', name: write.name, id: 'batch', args: { caseId, productLineId, proposals: [proposal, { ...proposal, id: 'sensor-bad', quantity: -1 }, { ...proposal, id: 'sensor-b' }], changeSummary: '分批保存汽车测温组件' } }, config)
  expect(execute).toHaveBeenCalledTimes(2)
  expect(execute.mock.calls.map(call => call[2].expectedRevision)).toEqual([1, 2])
  expect(JSON.stringify(result)).toContain('failed')
  expect(JSON.stringify(result)).toContain('sensor-b')
})
it('constructs only the configured node tools, before a model handler exists', async () => {
  const runtime = await builder().build(context, 'intake', { nodeKey: 'document-products' })
  expect(runtime.tools?.map((tool) => tool.name).sort()).toEqual(documentStageToolNames('document-products').sort())
  expect(runtime.tools?.every((tool) => tool.verboseParsingErrors)).toBe(true)
  const write = runtime.tools?.find((tool) => tool.name === 'bom_lifecycle_upsert_case_product')
  expect(write?.schema).toBeInstanceOf(z.ZodObject)
  if (write?.schema instanceof z.ZodObject) {
    expect(Object.keys(write.schema.shape)).toEqual(['caseId', 'product', 'changeSummary'])
  }
})
it('removes model-authored revision fields from every engineering write while retaining product identity', async () => {
  const runtime = await builder().build({ ...context, agentKey: 'Agent_BomEngineer' }, 'engineering', {})
  for (const tool of runtime.tools ?? []) {
    if (tool.schema instanceof z.ZodObject && !['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source', 'bom_lifecycle_document_requirement_scan', 'bom_lifecycle_document_reference_tree', 'bom_lifecycle_document_query_conflict_experiences'].includes(tool.name)) {
      expect(tool.schema.shape).not.toHaveProperty('operationId')
      expect(tool.schema.shape).not.toHaveProperty('expectedRevision')
      expect(tool.schema.shape.productLineId.isOptional()).toBe(false)
      const summary = tool.schema.shape.changeSummary
      expect(summary.safeParse('保存汽车电机防护等级').success).toBe(true)
      expect(summary.safeParse(undefined).success).toBe(isCompactExtractionAction(tool.name.replace('bom_lifecycle_document_', '')) || tool.name === 'bom_lifecycle_document_review_source_chunk')
      for (const invalid of ['', '  ', 'a'.repeat(1001)]) expect(summary.safeParse(invalid).success).toBe(false)
    } else if (tool.schema instanceof z.ZodObject) {
      expect(tool.schema.shape).not.toHaveProperty('changeSummary')
    }
  }
})
it('exposes independent discovery and coverage writes only to product extraction', async () => {
  for (const nodeKey of ['product-features', 'product-feature-investigation', 'product-pbom-match'] as const) {
    const runtime = await builder().build({ ...context, agentKey: 'Agent_BomEngineer' }, 'engineering', { nodeKey })
    for (const name of ['bom_lifecycle_document_requirement_scan', 'bom_lifecycle_document_review_source_chunk']) {
      expect(runtime.tools?.some(tool => tool.name === name)).toBe(nodeKey === 'product-features')
    }
  }
})
it('prefers persisted execution configuration and rejects a conflicting static profile', async () => {
  jest.mocked(documentMiddlewarePolicy).mockResolvedValue({ caseId: 'case', productLineId: undefined, operationId: 'operation', nodeKey: 'product-pbom-match', allowedAgentToolNames: documentStageToolNames('product-pbom-match') })
  const runtime = await builder().build({ ...context, agentKey: 'Agent_BomEngineer' }, 'engineering', {})
  expect(runtime.tools?.map((tool) => tool.name).sort()).toEqual(documentStageToolNames('product-pbom-match').sort())
  await expect(builder().build(context, 'intake', { nodeKey: 'document-products' })).rejects.toThrow('does not match')
})

it.each([false, true])('uses LangChain call envelopes for successive evidence updates with native host context: %s', async nativeHostContext => {
  const caseId = '10000000-0000-4000-8000-000000000001'
  const productLineId = '20000000-0000-4000-8000-000000000001'
  const sourceId = '30000000-0000-4000-8000-000000000001'
  const source = { id: sourceId, revision: 'source-v1', name: '汽车电机合同', status: 'recognized', chunks: [{ id: 'contract-1', text: '| 序号 | 型号 | 数量 | 位号 |\n| 10 | AUTO-MOTOR-001 | 2 | AUTO-TAG-001 |' }, { id: 'agreement-2', text: '电机防护等级 IP67' }] }
  const evidenceIds = source.chunks.map((chunk) => productEvidenceId(sourceId, source.revision, chunk))
  const snapshot = createDocumentBomPreview('contract')
  snapshot.case.id = caseId; snapshot.case.revision = 4
  const store = new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} }))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { kind: 'contract' }) })
  let revision = 0
  const execute = jest.fn(async (..._args: Parameters<import('./document-runtime.service').DocumentRuntimeService['execute']>): Promise<DocumentMutationReceipt> => ({ caseId, productLineId, revision: ++revision, caseRevision: 4 + revision, status: 'identified', blockers: [] }))
  const intakeScope = identifyProductScope({ kind: 'contract', sources: [source], products: [] })
  jest.mocked(claimIntakeBatch).mockResolvedValue({ scope: intakeScope, batch: productIntakeBatch(intakeScope, caseId, 'node-execution-001'), rowRevisions: Object.fromEntries(intakeScope.rows.map(row => [row.rowId, 2])) })
  const builder = new DocumentMiddlewareTools({ execute }, { get: jest.fn(async () => ({ item: snapshot, runtime: studioRuntimeSchema.parse({ productsConfirmed: false, caseRevision: 4, completed: false, products: [], sources: [source], contexts: [], cases: [], permissions: [] }) })) }, { read: jest.fn() }, store, { list: jest.fn() })
  const middleware = await builder.build(context, 'intake', { nodeKey: 'document-products' })
  const read = middleware.tools!.find((tool) => tool.name === 'bom_lifecycle_document_context')!
  const write = middleware.tools!.find((tool) => tool.name === 'bom_lifecycle_upsert_case_product')!
  const config = { ...(nativeHostContext ? { context: { sandbox: null } } : {}), configurable: { context: { documentBomExecution: { caseId, operationId: 'node-execution-001', nodeKey: 'document-products' } } } }
  await read.invoke({ type: 'tool_call', name: read.name, id: 'read-1', args: { caseId } }, config)
  const product = { lineNo: '10', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 2, unit: 'SET', equipmentTag: 'AUTO-TAG-001', rowIds: [sourceProductRows(source)[0].rowId], evidenceIds: [evidenceIds[0]], quotes: ['汽车驱动电机', '不存在的关键词'] }
  await write.invoke({ type: 'tool_call', name: write.name, id: 'write-1', args: { caseId, product, changeSummary: '保存汽车驱动电机产品行' } }, config)
  await write.invoke({ type: 'tool_call', name: write.name, id: 'write-2', args: { caseId, product: { ...product, evidenceIds }, changeSummary: '补充汽车驱动电机来源证据' } }, config)
  expect(execute.mock.calls[0][2].product).not.toHaveProperty('evidenceIds')
  expect(execute.mock.calls[0][2].product).not.toHaveProperty('quotes')
  expect(execute.mock.calls[0][2].product).toMatchObject({ sourceReferences: [{ quote: source.chunks[0].text, location: { mode: 'chunk' } }] })
  expect(execute).toHaveBeenNthCalledWith(1, expect.anything(), 'upsert_product', expect.objectContaining({ expectedRevision: 4, operationId: expect.stringMatching(/^[a-f0-9]{64}$/) }))
  expect(execute).toHaveBeenNthCalledWith(2, expect.anything(), 'upsert_product', expect.objectContaining({ expectedRevision: 1, productLineId, product: expect.objectContaining({ equipmentTag: 'AUTO-TAG-001', sourceReferences: expect.arrayContaining([expect.objectContaining({ chunkId: 'agreement-2' })]) }) }))
  expect(execute.mock.calls.every((call) => !('changeSummary' in call[2]))).toBe(true)
  await write.invoke({ type: 'tool_call', name: write.name, id: 'write-2', args: { caseId, product: { ...product, evidenceIds }, changeSummary: '重试保存汽车驱动电机来源' } }, config)
  expect(execute.mock.calls[2][0].agentRequestHash).toBe(execute.mock.calls[1][0].agentRequestHash)
  expect(execute.mock.calls[2][2].operationId).toBe(execute.mock.calls[1][2].operationId)
})

it('uses the same summary for owned mutation progress and leaves reads to localized metadata', async () => {
  jest.mocked(documentMiddlewarePolicy).mockResolvedValue({ caseId: '10000000-0000-4000-8000-000000000001', productLineId: '20000000-0000-4000-8000-000000000001', nodeKey: 'product-pbom-match', operationId: 'matching-execution', allowedAgentToolNames: documentStageToolNames('product-pbom-match') })
  const middleware = await builder().build(context, 'engineering', { nodeKey: 'product-pbom-match' })
  const write = middleware.tools!.find((tool) => tool.name === 'bom_lifecycle_document_match_pbom')!
  const read = middleware.tools!.find((tool) => tool.name === 'bom_lifecycle_document_context')!
  const args = { caseId: '10000000-0000-4000-8000-000000000001', productLineId: '20000000-0000-4000-8000-000000000001', changeSummary: '匹配汽车驱动电机参考 BOM' }
  const request: Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0] = { tool: write, toolCall: { name: write.name, id: 'match-call', args }, state: { messages: [] }, runtime: { context: {} } }
  const receipt = new ToolMessage({ tool_call_id: 'match-call', content: JSON.stringify({ status: 'matched', productLineId: args.productLineId }) })
  await middleware.wrapToolCall!(request, async () => receipt)
  expect(jest.mocked(dispatchCustomEvent).mock.calls.map(([event, payload]) => ({ event, payload }))).toEqual(['running', 'success'].map(status => ({ event: ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, payload: expect.objectContaining({ title: args.changeSummary, message: args.changeSummary, status, tool: write.name, input: { caseId: args.caseId, productLineId: args.productLineId } }) })))
  jest.mocked(dispatchCustomEvent).mockClear()
  await middleware.wrapToolCall!({ ...request, tool: read, toolCall: { id: 'read-call', name: read.name, args: { caseId: args.caseId } } }, async () => receipt)
  expect(read.metadata).toMatchObject({ toolName: { zh_Hans: '读取产品工程上下文' } })
  expect(dispatchCustomEvent).not.toHaveBeenCalled()
  const other = await builder().build(context, 'intake', {})
  await other.wrapToolCall!(request, call => middleware.wrapToolCall!(call, async () => receipt))
  expect(dispatchCustomEvent).toHaveBeenCalledTimes(2)
  jest.mocked(dispatchCustomEvent).mockClear()
  await middleware.wrapToolCall!(request, async () => { throw new Error('test domain failure') })
  expect(jest.mocked(dispatchCustomEvent).mock.calls.map(([, payload]) => payload.status)).toEqual(['running', 'fail'])
  jest.mocked(dispatchCustomEvent).mockRejectedValueOnce(new Error('event unavailable')).mockRejectedValueOnce(new Error('event unavailable'))
  await expect(middleware.wrapToolCall!(request, async () => receipt)).resolves.toBe(receipt)
})

it('removes engineering summaries before domain validation and retry hashing', async () => {
  const caseId = '10000000-0000-4000-8000-000000000001'
  const productLineId = '20000000-0000-4000-8000-000000000001'
  const sourceId = '30000000-0000-4000-8000-000000000001'
  const evidence = { sourceId, sourceRevision: 'v1', chunkId: 'chunk-1', quote: '汽车电机防护等级 IP67' }
  const source = { id: sourceId, revision: 'v1', name: '汽车电机合同', status: 'recognized', chunks: [{ id: 'chunk-1', text: evidence.quote }] }
  const snapshot = createDocumentBomPreview('contract')
  snapshot.case.id = caseId
  const state = studioRuntimeSchema.parse({ productsConfirmed: true, caseRevision: 4, completed: false, products: [{ id: productLineId, revision: 1, phase: 'features_draft', input: { lineNo: '10', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 2, unit: 'SET', sourceReferences: [evidence] }, artifacts: {}, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], terminology: [{canonicalTerm: '额定电压', aliases: ['电压等级']}], materialRequests: [] }], sources: [source], contexts: [], cases: [], permissions: [] })
  const store = new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} }))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { kind: 'contract' }) })
  const execute = jest.fn(async (...args: Parameters<import('./document-runtime.service').DocumentRuntimeService['execute']>): Promise<DocumentMutationReceipt> => {
    // Exercise the strict View/domain boundary, which must never receive progress metadata.
    const { DOCUMENT_ACTION_SCHEMAS } = await import('./actions')
    DOCUMENT_ACTION_SCHEMAS.put_feature.parse(args[2])
    return { caseId, productLineId, revision: 2, caseRevision: 5, status: 'feature_recorded_continue_coverage', blockers: [] }
  })
  const middleware = await new DocumentMiddlewareTools({ execute }, { get: jest.fn(async () => ({ item: snapshot, runtime: state })) }, { read: jest.fn() }, store, { list: jest.fn() }).build(context, 'engineering', { nodeKey: 'product-features' })
  const read = middleware.tools!.find(t => t.name === 'bom_lifecycle_document_context')!
  const write = middleware.tools!.find(t => t.name === 'bom_lifecycle_document_put_feature')!
  const config = { configurable: { context: { documentBomExecution: { caseId, productLineId, operationId: 'engineering-execution', nodeKey: 'product-features' } } } }
  const profile = await read.invoke({ type: 'tool_call', name: read.name, id: 'read-1', args: { caseId, productLineId } }, config)
  const profileText = profile instanceof ToolMessage ? String(profile.content) : String(profile)
  expect(profileText).toContain('额定电压')
  expect(profileText).toContain('电压等级')
  expect(JSON.parse(profileText).products[0].extractionProgress).toMatchObject({ optionalAbsentPolicy: 'no_result_receipt', unsearchedFeatureKeys: [] })
  expect(read.description).toContain('no_result evidence receipt')
  expect(read.description).not.toContain('omit absent optional fields')
  const input = { caseId, productLineId, observation: { featureKey: 'protection_grade', value: 'IP67', confidence: 0.95, evidence: [{ refId: evidenceRefs([source])[0].refId, applicability: 'product' }] } }
  for (const changeSummary of ['保存汽车电机防护等级', '重试保存汽车电机防护等级']) await write.invoke({ type: 'tool_call', name: write.name, id: 'write-1', args: { ...input, changeSummary } }, config)
  expect(execute).toHaveBeenCalledTimes(2)
  expect(execute.mock.calls[0][0].agentRequestHash).toBe(execute.mock.calls[1][0].agentRequestHash)
  expect(execute.mock.calls[0][2].operationId).toBe(execute.mock.calls[1][2].operationId)
})

it('exposes atomic conflict capture only during extraction and explains that no final decision is required', async () => {
  const middleware = await builder().build(context, 'engineering', { nodeKey: 'product-features' })
  const tool = middleware.tools!.find(t => t.name === 'bom_lifecycle_document_put_feature_conflict')!
  expect(tool.description).toContain('You do NOT need to know which is correct')
  expect(tool.description).toContain('unresolved source_conflict')
  expect(documentStageToolNames('product-feature-conflict')).not.toContain(tool.name)
  expect(documentStageToolNames('product-pbom-match')).not.toContain(tool.name)
})

it('checks actual product rows without requiring all Case documents or chunks to be read or linked', async () => {
  const caseId = '10000000-0000-4000-8000-000000000001', productLineId = '20000000-0000-4000-8000-000000000001'
  const source = { id: '30000000-0000-4000-8000-000000000001', revision: 'r1', name: '汽车电机合同', status: 'recognized', chunks: [{ id: 'products', text: '| 序号 | 型号 | 数量 |\n| 1 | AUTO-MOTOR-001 | 1 |' }, { id: 'terms', text: '汽车电机包装要求' }] }
  const supplemental = { ...source, id: '30000000-0000-4000-8000-000000000002', name: '汽车电机图纸', sourceType: 'drawing', status: 'parsing' }
  const runtime = studioRuntimeSchema.parse({ productsConfirmed: false, caseRevision: 4, completed: false, sources: [source, supplemental], contexts: [], cases: [], permissions: [], products: [{ id: productLineId, revision: 1, phase: 'identified', input: { lineNo: '1', name: '汽车电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'SET', sourceReferences: [{ sourceId: source.id, sourceRevision: 'r1', chunkId: 'products', quote: source.chunks[0].text }], rawExtraction: { schemaVersion: 1, rows: sourceProductRows(source) } }, artifacts: {}, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], materialRequests: [] }] })
  const store = new DocumentBomStore(new DataSource({ type: 'postgres', driver: {} }))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity: Object.assign(new LifecycleCaseEntity(), { id: caseId }), documentCase: Object.assign(new DocumentBomCaseEntity(), { kind: 'contract' }) })
  const execute = jest.fn()
  jest.mocked(loadProductIdentification).mockImplementation(async () => identifyProductScope({ kind: 'contract', ...runtime }))
  const middleware = await new DocumentMiddlewareTools({ execute }, { get: jest.fn(async () => ({ item: createDocumentBomPreview('contract'), runtime })) }, { read: jest.fn() }, store, { list: jest.fn() }).build(context, 'intake', { nodeKey: 'document-products' })
  const check = middleware.tools!.find(t => t.name === 'bom_lifecycle_document_check_products')!
  const result = await check.invoke({ caseId })
  expect(JSON.parse(result)).toMatchObject({ status: 'ready_for_review', blockers: [], unassignedSourceCount: 1 })
  expect(execute).not.toHaveBeenCalled()
  runtime.products[0].input.rawExtraction = undefined
  expect(JSON.parse(await check.invoke({ caseId }))).toMatchObject({ status: 'in_progress', canConfirm: false, blockers: ['product_rows_missing', 'product_table_rows_unassigned'] })
})
