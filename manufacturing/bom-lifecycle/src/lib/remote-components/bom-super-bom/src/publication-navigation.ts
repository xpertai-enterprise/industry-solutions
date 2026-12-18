import { WORKBENCH_AGENT_EVOLUTION_CHANGE_TARGET, type WorkbenchNavigationOpenPayload } from '@xpert-ai/contracts'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export function publicationNavigation(version: JsonObject | undefined, loaded: JsonObject | undefined):
  { kind: 'ordinary' } | { kind: 'unlinked' } | { kind: 'reviewed'; payload: WorkbenchNavigationOpenPayload } {
  if (typeof version?.['evolutionRequestId'] !== 'string' || !version['evolutionRequestId'].trim()) return { kind: 'ordinary' }
  const changeId = loaded?.['evolutionChangeId']
  if (typeof changeId !== 'string' || !changeId.trim() || loaded?.['id'] !== version?.['id'] || loaded?.['evolutionRequestId'] !== version?.['evolutionRequestId']) return { kind: 'unlinked' }
  return { kind: 'reviewed', payload: { target: WORKBENCH_AGENT_EVOLUTION_CHANGE_TARGET, changeId } }
}
