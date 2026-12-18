import { pipelineReturnFocusSchema } from '../../domain/pipeline-return-focus'
import { WORKBENCH_NAVIGATION_OPEN_COMMAND, WORKBENCH_PROJECT_PIPELINES_TARGET } from '@xpert-ai/contracts'
import { objectValue, remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { assertNavigationSuccess, loadCaseProjectSelection, openCaseProject } from './case-project-navigation'

/** Discard a return token if a business selector has moved to another Case. */
export function pipelineReturnParameters(caseId: string, query = remoteBridge.initialQuery()): JsonObject {
  const result = pipelineReturnFocusSchema.safeParse(objectValue(query['parameters']))
  return result.success && result.data.pipelineCaseId === caseId ? result.data : {}
}

export async function returnToProjectPipeline(caseId: string) {
  const focus = pipelineReturnFocusSchema.safeParse(pipelineReturnParameters(caseId))
  if (focus.success) {
    const { pipelineProjectId, pipelineCaseId: _caseId, ...parameters } = focus.data
    assertNavigationSuccess(await remoteBridge.invokeClientCommand(WORKBENCH_NAVIGATION_OPEN_COMMAND, {
      target: WORKBENCH_PROJECT_PIPELINES_TARGET, projectId: pipelineProjectId, ...parameters
    }))
    return
  }
  // Views that expose the governed Case protocol can resolve their own Project.
  const selection = await loadCaseProjectSelection()
  if (selection.case?.id === caseId && selection.projectId) {
    assertNavigationSuccess(await remoteBridge.invokeClientCommand(WORKBENCH_NAVIGATION_OPEN_COMMAND,
      { target: WORKBENCH_PROJECT_PIPELINES_TARGET, projectId: selection.projectId }))
  } else {
    await openCaseProject(caseId, 'platform.project-tasks__timeline', { initialTab: 'pipeline' })
  }
}
