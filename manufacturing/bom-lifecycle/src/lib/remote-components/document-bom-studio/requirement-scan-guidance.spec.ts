import { scanGuidance } from './requirement-scan-guidance'
import { studioExecutionSchema } from '../../document-bom/execution-history'
import { SOURCE_SCAN_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
const execution = studioExecutionSchema.parse({ id: 'run', productLineId: 'auto-product', operationId: 'operation', nodeKey: 'product-features', status: 'succeeded', errorMessage: null, executionId: null, conversationId: null, threadId: null, executorAssistantTemplateKey: null, createdAt: '2026-09-01', updatedAt: '2026-09-01', completedAt: '2026-09-01' })
it('does not treat field extraction or another product scan as this product source scan', () => {
  expect(scanGuidance([execution, { ...execution, productLineId: 'other', workflowKey: SOURCE_SCAN_WORKFLOW_KEY }], 'auto-product')).toEqual({ hint: 'guidanceScanNotStarted', running: false, started: false })
})
it.each(['queued', 'running', 'unknown'] as const)('disables repeat submission while %s', status => {
  expect(scanGuidance([{ ...execution, status, workflowKey: SOURCE_SCAN_WORKFLOW_KEY }], 'auto-product').running).toBe(true)
})
it('distinguishes failed from completed but incomplete coverage', () => {
  expect(scanGuidance([{ ...execution, status: 'failed', workflowKey: SOURCE_SCAN_WORKFLOW_KEY }], 'auto-product').hint).toBe('guidanceScanFailed')
  expect(scanGuidance([{ ...execution, workflowKey: SOURCE_SCAN_WORKFLOW_KEY }], 'auto-product').hint).toBe('guidanceScanIncomplete')
})
