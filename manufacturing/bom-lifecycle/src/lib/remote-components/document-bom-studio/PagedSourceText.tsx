import * as React from 'react'
import { Button, Input } from '@xpert-ai/plugin-shadcn-ui'
import { studioSourceTextSchema } from '../../document-bom/runtime/studio-read-contracts'
import type { StudioEvidence, StudioSource } from '../../document-bom/contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { SourceMarkdown } from './SourceMarkdown'
import type { StudioI18n } from './i18n'

export function PagedSourceText({ caseId, source, evidence, request, i18n }: { caseId: string; source: StudioSource; evidence?: StudioEvidence; request: number; i18n: StudioI18n }) {
  const [page, setPage] = React.useState(1), [search, setSearch] = React.useState('')
  const [query, setQuery] = React.useState(''), [error, setError] = React.useState('')
  const [data, setData] = React.useState<ReturnType<typeof studioSourceTextSchema.parse>>()
  const [locate, setLocate] = React.useState(true)
  React.useEffect(() => { setLocate(true); setPage(1); setQuery(''); setSearch('') }, [source.id, evidence?.anchor?.blockId, request])
  React.useEffect(() => {
    const revision = evidence?.sourceRevision ?? source.revision ?? source.originalFile?.revision
    if (!revision || revision === 'unprocessed') { setData(undefined); setError('来源尚未完成解析，正文暂不可用。'); return }
    let cancelled = false
    setError('')
    void remoteBridge.requestData({ selectionId: caseId, page, search: query, parameters: { table: 'studio_source_text', sourceId: source.id, revision, ...(locate && evidence?.anchor ? { chunkId: evidence.anchor.blockId } : {}) } }).then(response => {
      if (!cancelled) { setData(studioSourceTextSchema.parse(response['item'])); setError('') }
    }).catch(() => { if (!cancelled) { setData(undefined); setError(query ? i18n.t('studioSearchFailed') : '来源正文加载失败，请稍后重试。') } })
    return () => { cancelled = true }
  }, [caseId, source.id, source.revision, source.originalFile?.revision, evidence?.sourceRevision, evidence?.anchor?.blockId, page, query, locate, request])
  const changePage = (next: number) => { setLocate(false); setPage(next) }
  return <div className="flex min-h-0 flex-1 flex-col">
    <form className="flex shrink-0 gap-2 py-2" onSubmit={event => { event.preventDefault(); setLocate(false); setPage(1); setQuery(search) }}><Input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索整份来源正文" aria-label="搜索整份来源正文" /><Button type="submit" variant="outline">搜索</Button></form>
    <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!data && !error && <p role="status" className="text-sm text-muted-foreground">正在加载来源正文…</p>}
      {data?.chunks.map(chunk => {
        const quote = evidence?.anchor?.blockId === chunk.id ? i18n.localize(evidence.anchor.quote) : ''
        const start = quote ? chunk.text.indexOf(quote) : -1
        return <article key={chunk.id} className="rounded border bg-card p-4"><p className="mb-2 text-xs text-muted-foreground">{chunk.page ? `原文第 ${chunk.page} 页` : '解析正文'}</p><SourceMarkdown content={chunk.text} matches={[]} evidence={start >= 0 ? { start, end: start + quote.length } : undefined} /></article>
      })}
      {data && !data.chunks.length && <p className="text-sm text-muted-foreground">没有匹配的正文。</p>}
    </div>
    {data && <div className="flex shrink-0 items-center justify-between gap-2 border-t py-2"><Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => changePage(data.page - 1)}>上一页</Button><span className="text-xs">第 {data.page} 页 · 共 {data.total} 个分块</span><Button variant="outline" size="sm" disabled={data.page * data.pageSize >= data.total} onClick={() => changePage(data.page + 1)}>下一页</Button></div>}
  </div>
}
