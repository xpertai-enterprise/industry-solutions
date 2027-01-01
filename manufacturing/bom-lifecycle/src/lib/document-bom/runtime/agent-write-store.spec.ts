jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { DocumentBomStore } from './document-bom.store'
import { DocumentAgentWrites } from './agent-writes'
import { DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, OutboxEventEntity } from '../../infrastructure/entities'
import type { DocumentActor } from './contracts'
import { ToolMessage } from '@langchain/core/messages'
import { tool } from '@langchain/core/tools'
import { z } from 'zod/v3'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { documentToolFailureGuard } from './document-tool-failures'

function fixture(existing = true) {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const store = new DocumentBomStore(ds)
  const caseEntity = Object.assign(new LifecycleCaseEntity(), { id: 'case', revision: 4 })
  const documentCase = Object.assign(new DocumentBomCaseEntity(), { caseId: 'case', revision: 4, productsConfirmed: false })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: 'product-001', caseId: 'case', revision: existing ? 1 : 0, lineNo: '10', phase: 'identified', artifacts: {}, blockers: [] })
  const operations: DocumentBomOperationEntity[] = []
  jest.spyOn(ds, 'transaction').mockImplementation(async (isolationOrWork, work) => typeof isolationOrWork === 'function' ? isolationOrWork(ds.manager) : work!(ds.manager))
  jest.spyOn(store, 'requireCase').mockResolvedValue({ caseEntity, documentCase })
  const products = ds.getRepository(LifecycleCaseProductEntity)
  jest.spyOn(products, 'findOne').mockResolvedValue(product); jest.spyOn(products, 'find').mockResolvedValue([product])
  jest.spyOn(products, 'save').mockImplementation(async () => product)
  jest.spyOn(ds.getRepository(DocumentBomCaseEntity), 'save').mockImplementation(async () => documentCase)
  jest.spyOn(ds.getRepository(ProductIntakeTaskEntity), 'findOneBy').mockResolvedValue(null)
  jest.spyOn(ds.getRepository(LifecycleCaseEntity), 'save').mockImplementation(async () => caseEntity)
  const op = ds.getRepository(DocumentBomOperationEntity)
  jest.spyOn(op, 'findOne').mockImplementation(async (options) => {
    const where = Array.isArray(options.where) ? options.where[0] : options.where
    return operations.find((item) => item.operationId === where?.operationId && item.productScope === where?.productScope) ?? null
  })
  jest.spyOn(op, 'create').mockImplementation((value) => Object.assign(new DocumentBomOperationEntity(), value))
  jest.spyOn(op, 'save').mockImplementation(async (value) => { const result = Object.assign(new DocumentBomOperationEntity(), value); operations.push(result); return result })
  const session = new DocumentAgentWrites(); session.observe('case', 4, existing ? [{ id: product.id, revision: 1, lineNo: '10' }] : [], true)
  const actor: DocumentActor = { surface: 'agent', agentKey: 'Agent_InquiryEngineer', features: ['bom_lifecycle.document_intake'], scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, execution: { caseId: 'case', nodeKey: 'document-products', operationId: 'execution-001' } }
  const input = { caseId: 'case', product: { lineNo: '10', name: '汽车驱动电机' } }
  const work = jest.fn(async (tx: import('./document-bom.store').DocumentTransaction) => { tx.product = product; return { status: 'identified' } })
  const execution = Object.assign(new LifecycleAgentExecutionEntity(), { ...actor.execution, agentKey: actor.agentKey, status: 'running', executionId: 'host-run-1' })
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(execution)
  const write = () => session.write(actor, 'upsert_product', input, 'call-001', (writeActor, canonical) => store.mutate(writeActor, 'upsert_product', canonical, work))
  return { store, session, actor, input, write, work, product, documentCase, operations, execution }
}

it('persists the confirmed feature version without scheduling a background PBOM match, including on replay', async () => {
  const { store, product, actor } = fixture()
  const human: DocumentActor = { surface: 'view', scope: actor.scope, agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }
  const events = store.dataSource.getRepository(OutboxEventEntity)
  jest.spyOn(events, 'create').mockImplementation(value => Object.assign(new OutboxEventEntity(), value))
  const publish = jest.spyOn(events, 'save').mockImplementation(async value => Object.assign(new OutboxEventEntity(), value))
  product.artifacts.context = 'context-1'
  const confirm = () => store.mutate(human, 'confirm_features', { caseId: product.caseId, productLineId: product.id,
    expectedRevision: 1, operationId: 'confirm-operation' }, async () => {
    product.phase = 'features_confirmed'
    product.artifacts.features = 'features-1'
    return { status: product.phase, artifactId: product.artifacts.features }
  })
  const receipt = await confirm()
  expect(receipt).toMatchObject({ status: 'features_confirmed', artifactId: 'features-1', revision: 2 })
  expect(await confirm()).toEqual(receipt)
  expect(publish).not.toHaveBeenCalledWith(expect.objectContaining({ eventType: 'document.reference_match.requested' }))
})

it('uses real store revision and receipt logic to rerun Case R4/product R1 and replay once', async () => {
  const f = fixture(); const first = await f.write(); const duplicate = await f.write()
  expect(first).toMatchObject({ productLineId: f.product.id, revision: 2, caseRevision: 5 })
  expect(duplicate).toEqual(first); expect(f.work).toHaveBeenCalledTimes(1)
  expect(f.operations).toHaveLength(1); expect(f.product.revision).toBe(2)
  expect(f.store.requireCase).toHaveBeenCalledWith(expect.anything(), 'case', f.actor.scope, true)
})

it('replays a new-line save across session reconstruction without creating another product', async () => {
  const f = fixture(false); const first = await f.write()
  const recovered = new DocumentAgentWrites(); recovered.observe('case', 5, [{ id: f.product.id, revision: 1, lineNo: '10' }], true)
  const retry = await recovered.write(f.actor, 'upsert_product', f.input, 'call-001', (actor, canonical) => f.store.mutate(actor, 'upsert_product', canonical, f.work))
  expect(retry).toEqual(first); expect(f.work).toHaveBeenCalledTimes(1); expect(f.operations).toHaveLength(1)
})

it('rejects concurrent human edits before invoking the mutation and succeeds after explicit reread', async () => {
  const f = fixture(); f.product.revision = 2; f.documentCase.revision = 5
  await expect(f.write()).rejects.toMatchObject({ code: 'document_revision_conflict' })
  expect(f.work).not.toHaveBeenCalled(); expect(f.operations).toHaveLength(0)
  f.session.observe('case', 5, [{ id: f.product.id, revision: 2, lineNo: '10' }], true)
  await expect(f.write()).resolves.toMatchObject({ revision: 3 })
})

it('rejects reuse of an operation ID with changed business input', async () => {
  const f = fixture(); await f.write()
  await expect(f.session.write(f.actor, 'upsert_product', { ...f.input, product: { ...f.input.product, name: '汽车驱动电机改型' } }, 'call-001', (actor, canonical) => f.store.mutate(actor, 'upsert_product', canonical, f.work))).rejects.toMatchObject({ code: 'operation_id_conflict' })
  expect(f.work).toHaveBeenCalledTimes(1)
})

it('retains View revision protection and rejects Agent writes for another product node', async () => {
  const f = fixture()
  await expect(f.store.mutate({ ...f.actor, surface: 'view' }, 'upsert_product', { ...f.input, productLineId: f.product.id, expectedRevision: 4, operationId: 'view-operation-001' }, f.work)).rejects.toMatchObject({ code: 'document_revision_conflict' })
  await expect(f.session.write({ ...f.actor, execution: { ...f.actor.execution!, nodeKey: 'product-features' } }, 'upsert_product', f.input, 'call-001', (actor, canonical) => f.store.mutate(actor, 'upsert_product', canonical, f.work))).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
  expect(f.work).not.toHaveBeenCalled()
})

it('recovers through the actual guard and store when supplementing evidence, and permits A -> B -> A', async () => {
  const f = fixture()
  const schema = z.object({ caseId: z.string(), product: z.object({ lineNo: z.string(), name: z.string(), sourceReferences: z.array(z.string()) }) })
  let saved: z.infer<typeof schema>['product'] | undefined
  const write = tool(async (input, config) => {
    const callId = z.object({ toolCall: z.object({ id: z.string() }) }).parse(config).toolCall.id
    return JSON.stringify(await f.session.run(() => f.session.write(f.actor, 'upsert_product', input, callId,
      (actor, canonical) => f.store.mutate(actor, 'upsert_product', canonical, async (tx) => {
        saved = input.product
        return f.work(tx)
      }))))
  }, { name: 'bom_lifecycle_upsert_case_product', description: 'Save automotive product evidence', schema, verboseParsingErrors: true })
  const guard = documentToolFailureGuard([write])
  const call = (id: string, args: z.infer<typeof schema>) => {
    const request: Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0] = { tool: write, toolCall: { name: write.name, id, args }, state: { messages: [] }, runtime: { context: {} } }
    return guard(request, async (next) => write.invoke({ ...next.toolCall, type: 'tool_call' }))
  }
  const a = { ...f.input, product: { ...f.input.product, sourceReferences: ['contract-page-5'] } }
  const b = { ...a, product: { ...a.product, sourceReferences: ['contract-page-5', 'agreement-page-2'] } }
  const first = await call('call-a', a)
  expect(await call('call-a', a)).toEqual(first)
  expect(f.operations).toHaveLength(1)
  const conflict = await call('call-a', b)
  expect(conflict.content).toContain('operation_id_conflict')
  const supplemented = await call('call-b', b)
  expect(supplemented).toBeInstanceOf(ToolMessage)
  expect(supplemented).toMatchObject({ status: 'success' })
  expect(saved).toEqual(b.product)
  expect(f.product.revision).toBe(3)
  const returned = await call('call-a-again', a)
  expect(returned).toMatchObject({ status: 'success' })
  expect(saved).toEqual(a.product)
  expect(f.operations).toHaveLength(3)
  expect(f.product.revision).toBe(4)
  // A delayed transport replay must not undo B or advance the revision.
  await call('call-b', b)
  expect(saved).toEqual(a.product)
  expect(f.operations).toHaveLength(3)
  expect(f.product.revision).toBe(4)
})

it('recovers a committed write after the response is lost without repeating the mutation', async () => {
  const f = fixture()
  await expect(f.session.write(f.actor, 'upsert_product', f.input, 'call-lost-response', async (actor, canonical) => {
    await f.store.mutate(actor, 'upsert_product', canonical, f.work)
    throw new Error('response lost')
  })).rejects.toThrow('response lost')
  const recovered = new DocumentAgentWrites()
  recovered.observe('case', 5, [{ id: f.product.id, lineNo: '10', revision: 2 }], true)
  await expect(recovered.write(f.actor, 'upsert_product', f.input, 'call-lost-response',
    (actor, canonical) => f.store.mutate(actor, 'upsert_product', canonical, f.work))).resolves.toMatchObject({ revision: 2, caseRevision: 5 })
  expect(f.operations).toHaveLength(1)
  expect(f.work).toHaveBeenCalledTimes(1)
})

it('records a no-change receipt without advancing the product or Case revision', async () => {
  const f = fixture()
  f.work.mockResolvedValue({ status: 'already_recorded', changed: false })
  await expect(f.write()).resolves.toMatchObject({ revision: 1, caseRevision: 4, status: 'already_recorded' })
  expect(f.product.revision).toBe(1); expect(f.documentCase.revision).toBe(4); expect(f.operations).toHaveLength(1)
})


it.each(['succeeded', 'failed', 'interrupted', 'unknown'] as const)('rejects a late write when persisted execution is %s', async status => {
  const f = fixture(); f.execution.status = status
  await expect(f.write()).rejects.toMatchObject({ code: 'document_execution_inactive' })
  expect(f.work).not.toHaveBeenCalled()
})

it('allows the receipt-pending race only for the exact host execution', async () => {
  const f = fixture(); f.execution.status = 'unknown'; f.execution.errorMessage = 'dispatch_receipt_pending'
  f.actor.hostExecutionId = 'another-host-run'
  await expect(f.write()).rejects.toMatchObject({ code: 'document_execution_inactive' })
  f.actor.hostExecutionId = f.execution.executionId!
  await expect(f.write()).resolves.toMatchObject({ revision: 2 })
})

it('rejects a valid operation identity bound to another product or agent', async () => {
  const f = fixture(); f.execution.productLineId = 'other-product'
  await expect(f.write()).rejects.toMatchObject({ code: 'document_execution_inactive' })
  f.execution.productLineId = null; f.execution.agentKey = 'Agent_BomEngineer'
  await expect(f.write()).rejects.toMatchObject({ code: 'document_execution_inactive' })
  expect(f.work).not.toHaveBeenCalled()
})

it('can replay a committed receipt after task completion without writing again', async () => {
  const f = fixture(); const first = await f.write(); f.execution.status = 'succeeded'
  await expect(f.write()).resolves.toEqual(first)
  expect(f.work).toHaveBeenCalledTimes(1)
})
