jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, createRuntimeCapability: (id: string) => ({ id }) }))
import { DocumentRuntimeService } from './document-runtime.service'
import type { DocumentActor, DocumentMutationReceipt } from './contracts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const input = { caseId: id(1), productLineId: id(2), expectedRevision: 1, operationId: 'automotive-resolution', gapId: id(3), investigationId: id(4), requirementIndex: 0, decision: 'clarified', reason: '原文已明确汽车电机外壳颜色为蓝色。', requirement: { category: 'new_feature', label: '外壳颜色', value: '蓝色' } }
const actor: DocumentActor = { scope: { tenantId: id(5), organizationId: id(6), userId: id(7) }, surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }

it('returns the committed human resolution without waiting for background dispatch', async () => {
  const receipt: DocumentMutationReceipt = { caseId: id(1), productLineId: id(2), revision: 2, caseRevision: 3, status: 'features_draft', blockers: [] }
  const resolve = jest.fn(async () => receipt), scheduleProduct = jest.fn(async () => undefined)
  const runtime: DocumentRuntimeService = Object.assign(Object.create(DocumentRuntimeService.prototype), { gaps: { resolve }, drafts: { scheduleProduct }, sources: { refresh: jest.fn(async () => undefined) } })
  await expect(runtime.execute(actor, 'resolve_requirement_gap', input)).resolves.toEqual(receipt)
  expect(scheduleProduct).not.toHaveBeenCalled()
  scheduleProduct.mockClear(); resolve.mockRejectedValueOnce(new Error('requirement_still_ambiguous'))
  await expect(runtime.execute(actor, 'resolve_requirement_gap', input)).rejects.toThrow('requirement_still_ambiguous')
  expect(scheduleProduct).not.toHaveBeenCalled()
})
