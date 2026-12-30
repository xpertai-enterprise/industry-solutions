import * as React from 'react'
import type { StudioBomNode } from '../../document-bom/contracts'
import { studioTreePageSchema } from '../../document-bom/runtime/studio-tree-page'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'

export interface LazyBomVersion { caseId: string; productLineId: string; artifactId: string; planArtifactId?: string; total: number; globalIssues?: string[] }
export function mergeBomNodes(current: readonly StudioBomNode[], incoming: readonly StudioBomNode[]) {
  const merged = new Map(current.map(node => [node.key, node]))
  incoming.forEach(node => merged.set(node.key, node))
  return [...merged.values()]
}

export function useLazyBomTree(initial: StudioBomNode[], version?: LazyBomVersion) {
  const [loaded, setLoaded] = React.useState(initial)
  const [search, setSearch] = React.useState('')
  const [results, setResults] = React.useState<ReturnType<typeof studioTreePageSchema.parse>>()
  const [globalIssues, setGlobalIssues] = React.useState(version?.globalIssues ?? [])
  const [error, setError] = React.useState<'' | 'studioSearchFailed' | 'bomLoadFailed' | 'bomVersionChanged'>('')
  const [loading, setLoading] = React.useState(false)
  const pages = React.useRef(new Map<string, number>())
  const generation = React.useRef(0)
  React.useEffect(() => { generation.current++; setLoaded(initial); setResults(undefined); setGlobalIssues(version?.globalIssues ?? []); setSearch(''); pages.current.clear(); setError(''); setLoading(false) }, [initial, version?.artifactId, version?.planArtifactId])
  const fetch = async (parentKey: string | undefined, query: string | undefined, page: number) => {
    if (!version || loading) return
    const observed = generation.current
    setLoading(true); setError('')
    try {
      const raw = await remoteBridge.requestData({ selectionId: version.caseId, page, ...(query ? { search: query } : {}), parameters: { table: 'studio_bom_tree', productLineId: version.productLineId, artifactId: version.artifactId, ...(version.planArtifactId ? { planArtifactId: version.planArtifactId } : {}), ...(parentKey ? { parentKey } : {}) } })
      const response = studioTreePageSchema.parse(raw['item'])
      if (observed !== generation.current) return
      if (response.artifactId !== version.artifactId) {
        setResults(undefined)
        setError('bomVersionChanged')
        return
      }
      setGlobalIssues(response.globalIssues)
      if (query) { setLoaded(current => mergeBomNodes(current, response.nodes)); setResults(response) }
      else { setLoaded(current => mergeBomNodes(current, response.nodes)); setResults(current => current ? { ...current, nodes: mergeBomNodes(current.nodes, response.nodes) } : current); pages.current.set(parentKey ?? '', page) }
    } catch {
      if (observed !== generation.current) return
      if (query) setResults(undefined)
      setError(query ? 'studioSearchFailed' : 'bomLoadFailed')
    } finally { if (observed === generation.current) setLoading(false) }
  }
  return { nodes: version ? results?.nodes ?? loaded : initial, loading, error, search, results, globalIssues,
    searchAll: (value: string, page = 1) => {
      const query = value.trim()
      if (loading && query) return
      setSearch(query)
      if (query) return void fetch(undefined, query, page)
      generation.current++
      setLoading(false)
      setResults(undefined)
      setError('')
    },
    load: (key: string) => fetch(key, undefined, (pages.current.get(key) ?? 0) + 1),
    remaining: (key: string) => Math.max(0, (loaded.find(node => node.key === key)?.childCount ?? 0) - loaded.filter(node => node.parentKey === key).length)
  }
}
