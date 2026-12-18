import { WORKBENCH_ASSISTANT_PROJECT_TARGET, WORKBENCH_ASSISTANT_CONVERSATION_TARGET, WORKBENCH_EXTENSION_VIEW_TARGET, WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { invokeClientCommand, objectValue, responseRoot, stringValue } from './bridge'
import type { ExecutionReference, JsonObject, ModuleKey } from './types'

const modules: ModuleKey[] = ['overview', 'details', 'customers', 'exceptions', 'rules', 'runs']
export function viewState(query: JsonObject) {
  const parameters = objectValue(query['parameters'])
  const tab = stringValue(parameters?.['tab'])
  return { batchId: stringValue(query['selectionId']), tab: modules.includes(tab as ModuleKey) ? tab as ModuleKey : 'overview' as const }
}
export async function navigateView(viewKey: string, batchId: string, tab: ModuleKey) {
  if (!viewKey) throw new Error('View navigation is unavailable')
  await checkedCommand({ target: WORKBENCH_EXTENSION_VIEW_TARGET, viewKey, selectionId: batchId, parameters: { tab } })
}
export async function openProject(projectId: string, viewKey: string, batchId: string, tab: ModuleKey) {
  await checkedCommand({ target: WORKBENCH_ASSISTANT_PROJECT_TARGET, projectId, view: { viewKey, selectionId: batchId, parameters: { tab } } })
}
export async function openExecution(execution: ExecutionReference) {
  if (!execution.conversationId) return
  await checkedCommand({ target: WORKBENCH_ASSISTANT_CONVERSATION_TARGET, ...execution })
}
async function checkedCommand(payload: JsonObject) {
  const result = responseRoot(await invokeClientCommand(WORKBENCH_NAVIGATION_OPEN_COMMAND, payload))
  if (result['success'] === false || result['error']) {
    throw new Error(stringValue(result['message']) || stringValue(result['code']) || 'Navigation failed')
  }
}
