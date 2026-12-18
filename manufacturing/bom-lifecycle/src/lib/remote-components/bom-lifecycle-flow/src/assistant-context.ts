import { numberValue, stringValue, type JsonObject } from './bridge'

export const BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY = 'bomLifecycleFlow'

export function buildBomLifecycleAssistantContext(
  caseId: string,
  selectedCase: JsonObject | undefined,
  overview: JsonObject | undefined,
  selection: { viewKey?: string; selectedNodeId?: string; activeWorkspaceId?: string } = {}
): JsonObject {
  const currentOverview = stringValue(overview?.['id']) === caseId ? overview : undefined
  const currentCase = currentOverview ?? selectedCase ?? {}
  const caseNo = stringValue(currentCase['caseNo'])
  const title = stringValue(currentCase['title'])
  const customerCode = stringValue(currentCase['customerCode'])
  const productFamily = stringValue(currentCase['productFamily'])
  const stage = stringValue(currentCase['stage'])
  const status = stringValue(currentCase['status'])
  const revision = numberValue(currentCase['revision'])
  const selectedNodeId = selection.selectedNodeId?.trim() ?? ''
  const activeWorkspaceId = selection.activeWorkspaceId?.trim() ?? ''
  const viewKey = selection.viewKey?.trim() || 'bom_lifecycle_flow'

  return {
    key: BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY,
    env: {
      bomLifecycleCaseId: caseId,
      ...(caseNo ? { bomLifecycleCaseNo: caseNo } : {})
    },
    context: {
      currentCase: {
        caseId,
        ...(caseNo ? { caseNo } : {}),
        ...(title ? { title } : {}),
        ...(customerCode ? { customerCode } : {}),
        ...(productFamily ? { productFamily } : {}),
        ...(stage ? { stage } : {}),
        ...(status ? { status } : {}),
        ...(revision > 0 ? { revision } : {})
      },
      currentView: {
        viewKey,
        ...(selectedNodeId ? { selectedNodeId } : {}),
        ...(activeWorkspaceId ? { activeWorkspaceId } : {})
      }
    }
  }
}

export function clearBomLifecycleAssistantContext(): JsonObject {
  return { key: BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY, clear: true }
}
