jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { adoptAndAnalyze } from './adopt-and-analyze'
import type { DocumentActor, DocumentMutationReceipt } from './contracts'
import type { DocumentRuntimeService } from './document-runtime.service'
import type { DocumentExecutionService } from './document-execution.service'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor: DocumentActor = { scope: { tenantId: id(1), organizationId: id(2), userId: id(3) }, surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }
const input = { caseId: id(4), productLineId: id(5), expectedRevision: 7, operationId: 'auto-adopt', requestId: id(6) }
const receipt: DocumentMutationReceipt = { caseId: input.caseId, productLineId: input.productLineId, revision: 8, caseRevision: 2, status: 'model_adopted_reextraction_required', blockers: [] }
function harness() {
  const runtime = Object.create(null) as Pick<DocumentRuntimeService, 'execute'>
  const executions = Object.create(null) as Pick<DocumentExecutionService, 'startFromWorkbench' | 'workbenchRound'>
  runtime.execute = jest.fn().mockResolvedValue(receipt)
  executions.workbenchRound = jest.fn()
  executions.startFromWorkbench = jest.fn().mockResolvedValue({ id: 'execution-auto' })
  return { runtime, executions }
}
it('starts analysis with the committed adoption revision and stable operation identity', async () => {
  const h = harness(); await adoptAndAnalyze(h.runtime, h.executions, actor, input)
  expect(h.executions.startFromWorkbench).toHaveBeenCalledWith(actor, expect.objectContaining({ expectedRevision: 8, operationId: 'adopt-analysis:auto-adopt', workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY }))
})
it('reports successful adoption separately if extraction dispatch fails', async () => {
  const h = harness(); h.executions.startFromWorkbench = jest.fn().mockRejectedValue(new Error('Task unavailable'))
  await expect(adoptAndAnalyze(h.runtime, h.executions, actor, input)).resolves.toEqual({ receipt, followUp: { status: 'needs_extraction', error: 'Task unavailable' } })
  expect(h.runtime.execute).toHaveBeenCalledTimes(1)
})
it('does not start analysis after rejected adoption or unauthorized access', async () => {
  const h = harness(); h.runtime.execute = jest.fn().mockRejectedValue(new Error('baseline_stale'))
  await expect(adoptAndAnalyze(h.runtime, h.executions, actor, input)).rejects.toThrow('baseline_stale')
  expect(h.executions.startFromWorkbench).not.toHaveBeenCalled()
  await expect(adoptAndAnalyze(h.runtime, h.executions, { ...actor, features: [] }, input)).rejects.toThrow()
  expect(h.runtime.execute).toHaveBeenCalledTimes(1)
})
