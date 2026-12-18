jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DocumentAgentWrites } from './agent-writes'
import type { DocumentActor, DocumentMutation, DocumentMutationReceipt } from './contracts'
import { DomainRuleViolation } from '../../domain/errors'

const actor: DocumentActor = { surface: 'agent', agentKey: 'Agent_InquiryEngineer', features: [], scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, execution: { caseId: 'case', nodeKey: 'document-products', operationId: 'execution-001' } }
const input = { caseId: 'case', product: { lineNo: '10', name: '汽车驱动电机' } }
const product = { id: 'product-001', revision: 1, lineNo: '10' }
const receipt = (revision: number, caseRevision = 5): DocumentMutationReceipt => ({ caseId: 'case', productLineId: product.id, revision, caseRevision, status: 'identified', blockers: [] })

it('updates the existing line at product R1, not Case R4, without model-authored IDs or revisions', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 4, [product], true)
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(2))
  await session.write(actor, 'upsert_product', input, 'call-001', execute)
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({ agentRequestHash: expect.any(String) }), expect.objectContaining({ productLineId: product.id, expectedRevision: 1 }))
  await session.write(actor, 'upsert_product', input, 'call-002', execute)
  expect(execute.mock.calls[1][1]).toMatchObject({ productLineId: product.id, expectedRevision: 2 })
})

it('requires an observed full manifest before product writes and never reads the latest revision silently', async () => {
  const session = new DocumentAgentWrites(); const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(2))
  await expect(session.write(actor, 'upsert_product', input, 'call-001', execute)).rejects.toMatchObject({ code: 'document_context_required' })
  session.observe('case', 4, [product], false)
  await expect(session.write(actor, 'upsert_product', input, 'call-001', execute)).rejects.toMatchObject({ code: 'document_context_required' })
  expect(execute).not.toHaveBeenCalled()
})

it('creates a new line at Case revision and then resolves its stable ID on retry', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 4, [], true)
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(1))
  await session.write(actor, 'upsert_product', input, 'call-001', execute)
  await session.write(actor, 'upsert_product', input, 'call-001', execute)
  const [first, second] = execute.mock.calls
  expect(first[1]).toMatchObject({ expectedRevision: 4 }); expect(first[1]).not.toHaveProperty('productLineId')
  expect(second[1]).toMatchObject({ productLineId: product.id, expectedRevision: 1, operationId: first[1].operationId })
  expect(second[0].agentRequestHash).toBe(first[0].agentRequestHash)
  await session.write(actor, 'upsert_product', { ...input, product: { ...input.product, lineNo: '20' } }, 'call-020', execute)
  expect(execute.mock.calls[2][1].expectedRevision).toBe(5) // receipt replay did not increment the manifest
})

it('does not overwrite concurrent edits, and requires context refresh before retrying', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 4, [product], true)
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => { throw new DomainRuleViolation('document_revision_conflict', 'Current revision is 2') })
  await expect(session.write(actor, 'upsert_product', input, 'call-001', execute)).rejects.toMatchObject({ code: 'document_revision_conflict' })
  await expect(session.write(actor, 'upsert_product', input, 'call-001', execute)).rejects.toMatchObject({ code: 'document_context_required' })
  expect(execute).toHaveBeenCalledTimes(1)
  session.observe('case', 5, [{ ...product, revision: 2 }], true)
  const retry = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(3, 6))
  await session.write(actor, 'upsert_product', input, 'call-retry', retry)
  expect(retry.mock.calls[0][1].expectedRevision).toBe(2)
})

it('keeps old retry receipts from replacing a newer read snapshot', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 7, [{ ...product, revision: 4 }], true)
  await session.write(actor, 'upsert_product', input, 'call-001', async () => receipt(2))
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(5, 8))
  await session.write(actor, 'upsert_product', input, 'call-002', execute)
  expect(execute.mock.calls[0][1].expectedRevision).toBe(4)
})

it('keeps engineering mutations scoped to an observed product, with automatic revision progression', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 14, [{ ...product, revision: 8 }], false)
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(9, 15))
  await expect(session.write(actor, 'put_feature', { ...input, productLineId: 'foreign' }, 'call-001', execute)).rejects.toMatchObject({ code: 'product_line_not_found' })
  await session.write(actor, 'put_feature', { ...input, productLineId: product.id }, 'call-001', execute)
  expect(execute.mock.calls[0][1].expectedRevision).toBe(8)
})

it('namespaces retry keys per execution, but rejects cross-Case execution input', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 4, [product], true)
  const execute = jest.fn(async (_actor: DocumentActor, _input: DocumentMutation) => receipt(2))
  await session.write(actor, 'upsert_product', input, 'call-001', execute)
  await session.write({ ...actor, execution: { ...actor.execution!, operationId: 'execution-002' } }, 'upsert_product', input, 'call-001', execute)
  expect(execute.mock.calls[0][1].operationId).not.toBe(execute.mock.calls[1][1].operationId)
  await expect(session.write(actor, 'upsert_product', { ...input, caseId: 'foreign' }, 'call-001', execute)).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
})

it('serializes parallel model writes and recovers the queue after failure', async () => {
  const session = new DocumentAgentWrites(); const order: number[] = []
  const first = session.run(async () => { await Promise.resolve(); order.push(1); throw new Error('blocked') })
  const second = session.run(async () => { order.push(2); return 'saved' })
  await expect(first).rejects.toThrow('blocked'); await expect(second).resolves.toBe('saved')
  expect(order).toEqual([1, 2])
})

it('requires a runtime call identity instead of inventing a non-repeatable retry key', async () => {
  const session = new DocumentAgentWrites(); session.observe('case', 4, [product], true)
  const execute = jest.fn(async () => receipt(2))
  await expect(session.write(actor, 'upsert_product', input, '', execute)).rejects.toMatchObject({ code: 'document_tool_call_required' })
  expect(execute).not.toHaveBeenCalled()
})

it('does not create a duplicate when an existing line cannot be reassociated to current evidence', async () => {
  const session = new DocumentAgentWrites()
  session.observe('case', 4, [{ ...product, rowIds: ['old-row'], sourceAssociationUnresolved: true }], true)
  const execute = jest.fn(async () => receipt(2))
  await expect(session.write(actor, 'upsert_product', { ...input, product: { ...input.product, rowIds: ['new-row'] } }, 'new-call', execute)).rejects.toMatchObject({ code: 'product_source_association_required' })
  expect(execute).not.toHaveBeenCalled()
  session.observe('case', 4, [{ ...product, rowIds: ['old-row', 'new-row'] }], true)
  await session.write(actor, 'upsert_product', { ...input, product: { ...input.product, rowIds: ['new-row'] } }, 'retry-call', execute)
  expect(execute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ productLineId: product.id }))
})
