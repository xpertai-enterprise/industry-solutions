import { z } from 'zod/v3'
import { CASE_PROJECT_TABLE, OPEN_CASE_PROJECT_ACTION, caseProjectSelectionSchema, type CaseProjectSelection } from '../../domain/case-project'
import { remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'

export async function loadCaseProjectSelection(): Promise<CaseProjectSelection> {
  const response = await remoteBridge.requestData({ parameters: { table: CASE_PROJECT_TABLE } })
  return caseProjectSelectionSchema.parse(response['item'])
}

export async function openCaseProject(caseId: string, viewKey: string, parameters: JsonObject = {}, isCurrent: () => boolean = () => true) {
  if (!isCurrent()) return
  const response = await remoteBridge.executeAction(OPEN_CASE_PROJECT_ACTION, { caseId })
  if (!isCurrent()) return
  assertNavigationSuccess(response)
  const { projectId } = z.object({ projectId: z.string().uuid() }).parse(response['data'])
  // A View in this command makes the host open a separate Project tab; without one it switches the chat workspace and the current View tab follows.
  assertNavigationSuccess(await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.project', projectId }))
  if (!isCurrent()) return
  assertNavigationSuccess(await remoteBridge.invokeClientCommand('workbench.navigation.open', {
    target: 'workbench.view', viewKey, selectionId: caseId, parameters
  }))
}

/** The host Project wins over a URL selection carried over from another Project. */
export function projectCaseQuery(selection: CaseProjectSelection, query: JsonObject): JsonObject {
  if (!selection.projectId) return query
  if (!selection.case) return {}
  const parameters = query['parameters']
  const requested = query['selectionId'] ?? (parameters && typeof parameters === 'object' && !Array.isArray(parameters) ? parameters['caseId'] : undefined)
  return { selectionId: selection.case.id, ...(requested === selection.case.id && parameters ? { parameters } : {}) }
}

export function assertNavigationSuccess(response: JsonObject) {
  if (response['success'] !== false) return
  const message = response['message']
  const localized = message && typeof message === 'object' && !Array.isArray(message) ? message['zh_Hans'] ?? message['en_US'] : message
  throw new Error(typeof localized === 'string' ? localized : '项目切换失败，请重试。')
}
