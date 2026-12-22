import * as React from 'react'
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Input } from '@xpert-ai/plugin-shadcn-ui'
import { findDocumentMatches, type DocumentTextSegment } from '../../document-bom/document-search'
import type { StudioI18n } from './i18n'

export function useDocumentSearch(segments: readonly DocumentTextSegment[]) {
  const [query, setQuery] = React.useState('')
  const [cursor, setCursor] = React.useState(0)
  const [request, setRequest] = React.useState(0)
  const matches = React.useMemo(() => findDocumentMatches(segments, query), [segments, query])
  const index = matches.length ? cursor % matches.length : 0
  return { query, matches, index, active: matches[index], request,
    setQuery: (value: string) => { setQuery(value); setCursor(0); setRequest((value) => value + 1) },
    move: (step: number) => { setCursor((index + step + matches.length) % (matches.length || 1)); setRequest((value) => value + 1) }
  }
}
export function DocumentSearch({ search, i18n, loading = false }: { search: ReturnType<typeof useDocumentSearch>; i18n: StudioI18n; loading?: boolean }) {
  return <div role="search" aria-label={i18n.t('findInDocument')} className="flex min-w-0 items-center gap-0.5" data-testid="document-search">
    <div className="relative min-w-24 flex-1"><Icon icon={Search01Icon} aria-hidden="true" className="pointer-events-none absolute left-2 top-2 size-3.5 text-muted-foreground" /><Input type="search" className="h-8 w-full min-w-24 pl-7 pr-1 text-xs" aria-label={i18n.t('findInDocument')} placeholder={i18n.t('findInDocument')} value={search.query} onChange={(event) => search.setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); search.move(event.shiftKey ? -1 : 1) } else if (event.key === 'Escape') search.setQuery('') }} /></div>
    {search.query && <><span role="status" aria-live="polite" className="shrink-0 px-1 text-xs tabular-nums text-muted-foreground">{loading ? i18n.t('searching') : search.matches.length ? `${search.index + 1}/${search.matches.length}` : i18n.t('noSearchMatches')}</span><Button variant="ghost" size="icon" className="size-7 shrink-0" title={i18n.t('previousMatch')} aria-label={i18n.t('previousMatch')} disabled={loading || !search.matches.length} onClick={() => search.move(-1)}><Icon icon={ArrowUp01Icon} className="size-3.5" /></Button><Button variant="ghost" size="icon" className="size-7 shrink-0" title={i18n.t('nextMatch')} aria-label={i18n.t('nextMatch')} disabled={loading || !search.matches.length} onClick={() => search.move(1)}><Icon icon={ArrowDown01Icon} className="size-3.5" /></Button><Button variant="ghost" size="icon" className="size-7 shrink-0" title={i18n.t('clearSearch')} aria-label={i18n.t('clearSearch')} onClick={() => search.setQuery('')}><Icon icon={Cancel01Icon} className="size-3" /></Button></>}
  </div>
}
