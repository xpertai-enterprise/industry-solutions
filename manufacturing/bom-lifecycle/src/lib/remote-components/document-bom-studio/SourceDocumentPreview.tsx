import { PagedSourceText } from './PagedSourceText'
import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  FileTextIcon,
  Loading02Icon,
  LocateFixedIcon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioEvidence, StudioSource } from '../../document-bom/contracts'
import { resolveEvidenceLocation } from '../../document-bom/source-preview'
import { sourceFailureReason, sourceParseState, type SourceParseState } from './source-parse-state'
import type { StudioI18n } from './i18n'
import { OriginalFilePreview } from './OriginalFilePreview'
import { DocumentSearch, useDocumentSearch } from './DocumentSearch'
import { SourceMarkdown } from './SourceMarkdown'

function ParseStateNotice({ state, failureReason }: { state: Exclude<SourceParseState, 'ready'>; failureReason?: string }) {
  return <div role={state === 'failed' ? 'alert' : 'status'} className="min-h-0 flex-1 overflow-y-auto p-6" data-testid={state === 'parsing' ? 'source-preview-parsing' : 'source-preview-failed'}>
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center gap-2 text-center">
      {state === 'parsing' ? <Icon icon={Loading02Icon} className="size-6 animate-spin text-muted-foreground" /> : <Icon icon={AlertCircleIcon} className="size-6 text-destructive" />}
      <p className="text-sm font-medium">{state === 'parsing' ? '来源正在解析' : '来源解析失败'}</p>
      {state === 'failed' && <p className="w-full whitespace-pre-wrap text-sm text-destructive [overflow-wrap:anywhere]">{sourceFailureReason(failureReason)}</p>}
      <p className="text-xs leading-6 text-muted-foreground">{state === 'parsing' ? '解析完成后自动加载原文件与解析文本，无需手动刷新。' : '请根据失败原因检查知识库的模型或解析配置，再重试处理。'}</p>
    </div>
  </div>
}

function ExtractedSourcePreview({ sources, sourceId, evidence, request = 0, i18n, preview = true, parseState = 'ready' }: {
  sources: StudioSource[]; sourceId?: string; evidence?: StudioEvidence; request?: number; i18n: StudioI18n; preview?: boolean; parseState?: SourceParseState
}) {
  const requestedSource = evidence?.sourceId ?? sourceId ?? sources[0]?.id
  const requestedPage = evidence?.page ?? 1
  const [location, setLocation] = React.useState({ sourceId: requestedSource, page: requestedPage })
  const [seek, setSeek] = React.useState(0)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const evidenceRef = React.useRef<HTMLDivElement>(null)
  const target = evidence ? resolveEvidenceLocation(sources, evidence, i18n.localize) : undefined
  const source = sources.find((item) => item.id === location.sourceId)
  const page = source?.previewPages.find((item) => item.number === location.page)
  const searchSegments = React.useMemo(() => source?.previewPages.flatMap((page) => page.blocks.map((block) => ({ id: `${page.number}:${block.id}`, text: i18n.localize(block.text) }))) ?? [], [source, i18n])
  const search = useDocumentSearch(searchSegments)
  const targetHere = target?.status === 'located' && target.source.id === source?.id && target.page.number === page?.number

  React.useEffect(() => {
    search.setQuery('')
    setLocation({ sourceId: requestedSource, page: requestedPage })
    setSeek((value) => value + 1)
  }, [requestedSource, requestedPage, evidence?.anchor?.blockId, request])
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const container = containerRef.current
      const element = evidenceRef.current
      if (!container) return
      if (element && targetHere) {
        const top = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
        container.scrollTo({ top: Math.max(0, top - Math.min(100, container.clientHeight / 4)), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      } else container.scrollTo({ top: 0, behavior: 'auto' })
    })
    return () => cancelAnimationFrame(frame)
  }, [location.sourceId, location.page, evidence?.anchor?.blockId, request, seek, targetHere])

  React.useEffect(() => {
    if (!search.active || !source) return
    setLocation({ sourceId: source.id, page: Number(search.active.segmentId.split(':')[0]) })
  }, [search.active?.segmentId, search.active?.start, search.request])
  React.useEffect(() => {
    if (!search.query) return
    const frame = requestAnimationFrame(() => {
      const match = containerRef.current?.querySelector<HTMLElement>('[data-search-active="true"]')
      match?.scrollIntoView({ block: 'center', behavior: 'auto' })
    })
    return () => cancelAnimationFrame(frame)
  }, [location.page, search.active?.segmentId, search.active?.start, search.request])
  const locate = () => { search.setQuery(''); setLocation({ sourceId: requestedSource, page: requestedPage }); setSeek((value) => value + 1) }
  const pageIndex = source?.previewPages.findIndex((item) => item.number === location.page) ?? -1
  const selectPage = (number: number) => { setLocation((current) => ({ ...current, page: number })); setSeek((value) => value + 1) }

  return <div className="flex min-h-0 flex-1 flex-col" data-testid="source-document-preview">
    <div className="shrink-0 space-y-2 border-b py-3">

      {source && <div className="flex flex-wrap items-center gap-1.5"><div className="min-w-40 flex-1"><DocumentSearch search={search} i18n={i18n} /></div>
        <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={pageIndex <= 0} aria-label={i18n.t('previousPage')} onClick={() => selectPage(source.previewPages[pageIndex - 1].number)}><Icon icon={ArrowLeft01Icon} className="size-4" /></Button>
        <Select value={page ? String(page.number) : ''} onValueChange={(value) => selectPage(Number(value))}><SelectTrigger className="h-8 min-w-24 flex-1 text-xs" aria-label={i18n.t('documentPosition')}><SelectValue placeholder={i18n.t('pageMissing')} /></SelectTrigger><SelectContent>{source.previewPages.map((item) => <SelectItem value={String(item.number)} key={item.number}>{i18n.localize(item.label)}</SelectItem>)}</SelectContent></Select>
        <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={pageIndex < 0 || pageIndex >= source.previewPages.length - 1} aria-label={i18n.t('nextPage')} onClick={() => selectPage(source.previewPages[pageIndex + 1].number)}><Icon icon={ArrowRight01Icon} className="size-4" /></Button>
        {target?.status === 'located' && <Button variant="outline" size="sm" className="h-8 shrink-0 px-2 text-xs" onClick={locate}><Icon icon={LocateFixedIcon} className="size-3.5" />{i18n.t('locateEvidence')}</Button>}
      </div>}
      {evidence && <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{targetHere ? i18n.t('evidenceLocated') : target?.status === 'located' ? i18n.t('returnToEvidence') : i18n.t('evidenceUnavailable')}</p>}
    </div>
    {parseState !== 'ready' ? <ParseStateNotice state={parseState} failureReason={source?.processMessage} /> : <div ref={containerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/20 p-3" data-testid="source-page-scroll">
      {!source || !page ? <p role="alert" className="rounded-lg border bg-background p-5 text-sm text-muted-foreground">{i18n.t(!source ? 'sourceMissing' : 'pageMissing')}</p> : <article className="min-h-[560px] rounded-sm border bg-card px-5 py-6 shadow-sm sm:px-7" data-source-id={source.id} data-page-number={page.number}>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-xs text-muted-foreground"><span>{i18n.t('sourceTextPreview')}</span><span>{i18n.localize(page.label)}</span></div>
        {page.blocks.map((block) => {
          const active = targetHere && target.block.id === block.id
          const content = i18n.localize(block.text)
          const segmentId = `${page.number}:${block.id}`
          const highlighted = <SourceMarkdown content={content} matches={search.matches.filter((match) => match.segmentId === segmentId)} active={search.active} evidence={!search.query && active ? { start: target.start, end: target.end } : undefined} />
          return <div key={block.id} ref={active ? evidenceRef : undefined} data-source-block={block.id} data-evidence-active={active || undefined}
            className={cn('mb-5 border-l-2 border-transparent px-3 py-2 text-sm leading-8 transition-colors motion-reduce:transition-none', active && 'border-primary bg-primary/5', block.kind === 'heading' && 'text-lg font-semibold')}>
            {highlighted}
          </div>
        })}
        <p className="mt-10 border-t pt-4 text-xs leading-6 text-muted-foreground">{preview ? i18n.t('sampleNotice') : '来源文件解析正文。高亮内容与受控分块、原文及来源版本对应；无页码文档按正文定位。'}</p>
      </article>}
    </div>}
  </div>
}

export function SourceDocumentPreview({ sources, sourceId, evidence, request = 0, i18n, preview = true, caseId, sourceStatuses }: {
  sources: StudioSource[]; sourceId?: string; evidence?: StudioEvidence; request?: number; i18n: StudioI18n; preview?: boolean; caseId?: string; sourceStatuses?: Record<string, string>
}) {
  const requested = evidence?.sourceId ?? sourceId ?? sources[0]?.id
  const [selected, setSelected] = React.useState(requested)
  const [mode, setMode] = React.useState<'original' | 'text'>('original')
  React.useEffect(() => { setSelected(requested); setMode('original') }, [requested, request])
  const source = sources.find((item) => item.id === selected) ?? sources[0]
  const native = Boolean(source?.originalFile && caseId && !preview)
  const parseState = sourceParseState(source ? sourceStatuses?.[source.id] : undefined)
  return <div className="flex min-h-0 flex-1 flex-col" data-testid="source-preview">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b py-2">
      <Select value={source?.id ?? ''} onValueChange={(id) => { setSelected(id); setMode('original') }}><SelectTrigger aria-label={i18n.t('sourceFile')} className="h-8 min-w-0 flex-1 text-xs"><Icon icon={FileTextIcon} className="size-4 shrink-0" /><SelectValue placeholder={i18n.t('sourceMissing')} /></SelectTrigger><SelectContent>{sources.map((item) => <SelectItem key={item.id} value={item.id}>{i18n.localize(item.name)}</SelectItem>)}</SelectContent></Select>
      {native && <div className="flex shrink-0 rounded-md bg-muted p-0.5" role="group" aria-label="预览方式">{(['original', 'text'] as const).map((value) => <Button key={value} size="sm" variant="ghost" className={cn('h-7 px-2 text-xs', mode === value && 'bg-background shadow-sm')} aria-pressed={mode === value} onClick={() => setMode(value)}>{value === 'original' ? '原文件' : '解析文本'}</Button>)}</div>}
    </div>
    {evidence?.sourceId === source?.id && evidence?.location && <div role="status" className="shrink-0 border-b py-2 text-xs text-muted-foreground" data-evidence-location={evidence.location.mode}>
      {i18n.t(evidence.location.mode === 'keywords' ? 'evidenceKeywordRange' : evidence.location.unmatchedQuotes.length ? 'evidenceChunkFallback' : 'evidenceWholeChunk')}
      {evidence.location.unmatchedQuotes.length > 0 && <span className="ml-2">{i18n.t('evidenceUnmatchedKeywords')}：{evidence.location.unmatchedQuotes.join(' · ')}</span>}
    </div>}
    {source && native && parseState !== 'ready' ? <ParseStateNotice state={parseState} failureReason={source.processMessage} /> : source && native && mode === 'original' ? <OriginalFilePreview key={source.id} source={source} caseId={caseId!} evidence={evidence?.sourceId === source.id ? evidence : undefined} request={request} i18n={i18n} /> : !preview && caseId && source && !source.previewPages.length ? <PagedSourceText key={source.id} caseId={caseId} source={source} evidence={evidence?.sourceId === source.id ? evidence : undefined} request={request} i18n={i18n} /> : <ExtractedSourcePreview key={source?.id} sources={source ? [source] : []} sourceId={source?.id} evidence={evidence?.sourceId === source?.id ? evidence : undefined} request={request} i18n={i18n} preview={preview} parseState={parseState} />}
  </div>
}
