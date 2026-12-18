jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { assertIntakeRowWrite, handoffIntakeRow, resolveIntakeRow, synchronizeIntakeRows } from './product-intake-rows'
import { identifyProductScope } from './product-identification'
import { sourceProductRows } from './product-source-rows'
import { restoreProductRow, productIntakeBatch } from './product-row-intake'
import type { DocumentActor } from './contracts'
import type { ProductIntakeRowState, ProductIntakeTaskState } from './product-identification-contracts'

const agent: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, surface: 'agent',
  agentKey: 'Agent_InquiryEngineer', features: ['bom_lifecycle.document_intake'], execution: { caseId: 'case', nodeKey: 'document-products', operationId: 'run-1' } }
const human: DocumentActor = { ...agent, surface: 'view', execution: undefined }
const row = (): ProductIntakeRowState => ({ sourceRevision: 'v1', status: 'automatic', revision: 2, executionOperationId: 'run-1' })

it('fences a late automatic save after handoff even when the agent rereads the new revision', () => {
  const current = row()
  expect(handoffIntakeRow(current, 'run-1', 'quantity_ambiguous')).toBe(true)
  expect(() => assertIntakeRowWrite(current, agent, current.revision, true)).toThrow('no longer owned')
  assertIntakeRowWrite(current, human, current.revision, true)
  resolveIntakeRow(current, 'product-1')
  expect(() => assertIntakeRowWrite(current, agent, current.revision, true)).toThrow('no longer owned')
  expect(current).toMatchObject({ status: 'resolved', productLineId: 'product-1', revision: 4 })
})

it('allows a human correction and an automatic write on different rows without aggregate revision conflicts', () => {
  const manual = row(), automatic = row()
  handoffIntakeRow(manual, 'run-1', 'unit_missing')
  assertIntakeRowWrite(manual, human, 3, true)
  resolveIntakeRow(manual, 'manual-product')
  expect(() => assertIntakeRowWrite(automatic, agent, 2, true)).not.toThrow()
  expect(() => assertIntakeRowWrite(automatic, human, 2, true)).toThrow('handed to human review')
})

it('rejects the second human save with the same row revision and preserves the first result', () => {
  const current = row()
  handoffIntakeRow(current, 'run-1', 'quantity_ambiguous')
  assertIntakeRowWrite(current, human, 3, true)
  resolveIntakeRow(current, 'product-1')
  expect(() => assertIntakeRowWrite(current, human, 3, true)).toThrow('Keep your correction')
  expect(current.productLineId).toBe('product-1')
})

it('counts a review handoff once and never releases another execution’s row', () => {
  const current = row()
  expect(handoffIntakeRow(current, 'run-2', 'unresolved')).toBe(false)
  expect(handoffIntakeRow(current, 'run-1', 'unresolved')).toBe(true)
  expect(handoffIntakeRow(current, 'run-1', 'unresolved')).toBe(false)
  expect(current.revision).toBe(3)
})

const source = { id: '30000000-0000-4000-8000-000000000001', sourceType: 'contract', name: '示例汽车合同', revision: 'v1', status: 'recognized',
  chunks: [{ id: 'products', text: '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 1 |\n| 2 | 汽车驱动电机 | AUTO-MOTOR-002 | 2 |' }] }

it('continues past a review row, still blocks whole-manifest confirmation, and resumes durably', () => {
  const rows = sourceProductRows(source)
  const rowStates: Record<string, ProductIntakeRowState> = { [rows[0].rowId]: { sourceRevision: 'v1', status: 'review', revision: 3, reason: 'quantity_ambiguous' } }
  const scope = identifyProductScope({ kind: 'contract', sources: [source], products: [], rowStates: JSON.parse(JSON.stringify(rowStates)) })
  expect(scope.summary).toMatchObject({ totalRows: 2, pendingRows: 2, reviewRows: 1, automaticRows: 1, canConfirm: false, nextAction: 'read_next_batch' })
  expect(productIntakeBatch(scope, 'case', 'run-2').rows.map(row => row.rowId)).toEqual([rows[1].rowId])
  const completeAutomatic = identifyProductScope({ kind: 'contract', sources: [source], products: [{ id: 'product-2', input: restoreProductRow(rows[1]) }], rowStates })
  expect(completeAutomatic.summary).toMatchObject({ assignedRows: 1, reviewRows: 1, nextAction: 'resolve_issues', canConfirm: false })
})

it('retains row ownership on reconciliation and separates identical display numbers in different source revisions', () => {
  const rows = sourceProductRows(source)
  const state = { rows: { [rows[0].rowId]: { ...row(), status: 'review' as const } } } as ProductIntakeTaskState
  synchronizeIntakeRows(state, rows, [])
  const original = state.rows![rows[0].rowId]
  synchronizeIntakeRows(state, rows, [])
  expect(state.rows![rows[0].rowId]).toBe(original)
  const revised = sourceProductRows({ ...source, revision: 'v2' })
  synchronizeIntakeRows(state, revised, [])
  expect(revised[0].rowId).not.toBe(rows[0].rowId)
  expect(state.rows![revised[0].rowId]).toMatchObject({ sourceRevision: 'v2', status: 'pending', revision: 1 })
})
