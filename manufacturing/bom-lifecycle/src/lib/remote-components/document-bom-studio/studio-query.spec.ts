import type { JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { shouldOpenStudioHost, shouldRefreshStudioData, studioStatusNeedsReload, studioStatusResponseSchema, studioWorkInProgress, type StudioWatchStatus } from './studio-query'

const loadedCaseId = 'case-1'
function query(caseId: string, tab: string): JsonObject {
  return { selectionId: caseId, parameters: { productLineId: 'product-1', tab } }
}

describe('studio view query refresh', () => {
  it('keeps the loaded case when only the studio step changes', () => {
    expect(shouldRefreshStudioData(loadedCaseId, query(loadedCaseId, 'bom'))).toBe(false)
  })

  it('does not ask the host to reload when the open case only changes step or product', () => {
    expect(shouldOpenStudioHost(loadedCaseId, loadedCaseId)).toBe(false)
    expect(shouldOpenStudioHost(loadedCaseId, 'case-2')).toBe(true)
    expect(shouldOpenStudioHost(undefined, loadedCaseId)).toBe(true)
  })

  it('refreshes an idle same-case host event so a newly started external task becomes visible', () => {
    const idle = { productIntake: null, sources: [{ id: 'source-1', status: 'recognized' }], executions: [] }
    expect(studioWorkInProgress(idle)).toBe(false)
    expect(shouldRefreshStudioData(loadedCaseId, query(loadedCaseId, 'bom'), 'host-event')).toBe(true)
    expect(shouldRefreshStudioData(loadedCaseId, query(loadedCaseId, 'bom'))).toBe(false)
  })

  it('polls task status without reloading the Case until the task finishes', () => {
    const loaded: StudioWatchStatus = { products: [{ id: 'product-1', phase: 'features_draft', revision: 2 }], sources: [{ id: 'source-1', status: 'recognized' }], productIntake: null, executions: [{ status: 'running' }] }
    const stillRunning: StudioWatchStatus = { ...loaded, executions: [{ status: 'running' }] }
    const finished: StudioWatchStatus = { ...loaded, executions: [{ status: 'succeeded' }] }
    expect(studioWorkInProgress(loaded)).toBe(true)
    expect(studioStatusNeedsReload(loaded, stillRunning)).toBe(false)
    expect(studioStatusNeedsReload(loaded, finished)).toBe(true)
    expect(studioWorkInProgress({ ...loaded, executions: [] })).toBe(false)
  })

  it('reloads when the host opens another case or drops the current selection', () => {
    expect(shouldRefreshStudioData(loadedCaseId, query('case-2', 'sources'))).toBe(true)
    expect(shouldRefreshStudioData(loadedCaseId, { parameters: { tab: 'bom' } })).toBe(true)
    expect(shouldRefreshStudioData(undefined, query(loadedCaseId, 'sources'))).toBe(true)
  })

  it.each(['recognized', 'failed'])('reloads when a processing source becomes %s and stops polling once settled', (status) => {
    const loaded: StudioWatchStatus = { products: [], sources: [{ id: 'source-1', status: 'processing' }], productIntake: null, executions: [] }
    const next = { ...loaded, sources: [{ id: 'source-1', status }] }
    expect(studioWorkInProgress(loaded)).toBe(true)
    expect(studioStatusNeedsReload(loaded, loaded)).toBe(false)
    expect(studioStatusNeedsReload(loaded, next)).toBe(true)
    expect(studioWorkInProgress(next)).toBe(false)
  })

  it('preserves a failure reason and reloads when the reason changes', () => {
    const loaded = { products: [], sources: [{ id: 'source-1', status: 'failed', processMessage: 'Temporary failure' }], productIntake: null, executions: [] }
    const next = studioStatusResponseSchema.parse({ ...loaded, sources: [{ id: 'source-1', status: 'failed', processMessage: '404 Unsupported embedding model' }] })
    expect(next.sources[0].processMessage).toBe('404 Unsupported embedding model')
    expect(studioStatusNeedsReload(loaded, next)).toBe(true)
  })
})
