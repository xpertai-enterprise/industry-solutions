import * as React from 'react'
import type { JsonObject } from '../bridge'
import { requestTable } from './data'
import type { RemoteTableState } from './contracts'

const EMPTY_STATE: RemoteTableState = { items: [], total: 0, page: 1, pageSize: 20, loading: true, error: false }

export function useRemoteTable(table: string, caseId: string, initialPageSize = 20, parameters: JsonObject = {}) {
  const [state, setState] = React.useState<RemoteTableState>({ ...EMPTY_STATE, pageSize: initialPageSize })
  const [search, setSearch] = React.useState('')
  const parametersRef = React.useRef(parameters)
  parametersRef.current = parameters
  const parametersKey = JSON.stringify(parameters)

  const load = React.useCallback(async (nextPage = state.page, nextSearch = search) => {
    if (!caseId) return
    setState((current) => ({ ...current, loading: true, error: false }))
    try {
      const result = await requestTable(table, caseId, nextPage, state.pageSize, nextSearch, parametersRef.current)
      setState({ ...result, loading: false, error: false })
    } catch {
      setState((current) => ({ ...current, loading: false, error: true }))
    }
  }, [caseId, parametersKey, search, state.page, state.pageSize, table])

  React.useEffect(() => { void load(1, search) }, [caseId, parametersKey, table])

  return {
    ...state,
    search,
    setSearch,
    refresh: () => load(state.page, search),
    searchNow: () => load(1, search),
    next: () => load(Math.min(Math.max(1, Math.ceil(state.total / state.pageSize)), state.page + 1), search),
    previous: () => load(Math.max(1, state.page - 1), search)
  }
}
