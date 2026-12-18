import type { StudioExecution } from '../../document-bom/execution-history'
import { SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
import type { StudioI18n } from './i18n'
export function scanGuidance(executions: readonly StudioExecution[], productLineId: string): { hint: Parameters<StudioI18n['t']>[0]; running: boolean; started: boolean } {
  const last = executions.filter(item => item.productLineId === productLineId && [SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY].includes(item.workflowKey ?? '')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  if (!last) return { hint: 'guidanceScanNotStarted', running: false, started: false }
  if (['queued', 'running', 'unknown'].includes(last.status)) return { hint: 'guidanceScanRunning', running: true, started: true }
  return { hint: ['failed', 'interrupted'].includes(last.status) ? 'guidanceScanFailed' : 'guidanceScanIncomplete', running: false, started: true }
}
