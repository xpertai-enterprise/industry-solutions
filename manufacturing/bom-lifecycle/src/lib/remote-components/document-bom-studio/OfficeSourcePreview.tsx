import * as React from 'react'
import { Add01Icon, LocateFixedIcon, MinusSignIcon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import { renderAsync } from 'docx-preview'
import { read, type WorkBook } from 'xlsx'
import { safeEmbeddedImageSrc } from './embedded-image'
import { SheetWorkbookPreview } from './SheetWorkbookPreview'
import { DocumentSearch, useDocumentSearch } from './DocumentSearch'
import type { StudioI18n } from './i18n'
import { highlightOriginalQuote, scrollToEvidence, readPreviewText } from './preview-dom'

export function OfficeSourcePreview({ blob, kind, quote, request, i18n, fileMeta }: { blob: Blob; kind: 'docx' | 'sheet' | 'text'; quote: string; request: number; i18n: StudioI18n; fileMeta?: React.ReactNode }) {
  const viewport = React.useRef<HTMLDivElement>(null); const host = React.useRef<HTMLDivElement>(null)
  const [ready, setReady] = React.useState(0); const [error, setError] = React.useState(''); const [status, setStatus] = React.useState('正在加载原文件…')
  const [zoom, setZoom] = React.useState(100); const [sheet, setSheet] = React.useState(''); const [workbook, setWorkbook] = React.useState<WorkBook>()
  const [fit, setFit] = React.useState(1)
  const [searchText, setSearchText] = React.useState('')
  const segments = React.useMemo(() => [{ id: 'content', text: searchText }], [searchText])
  const search = useDocumentSearch(segments)
  React.useEffect(() => { search.setQuery('') }, [quote, request])
  React.useEffect(() => { if (host.current && ready) setSearchText(readPreviewText(host.current)) }, [ready])
  const [seek, setSeek] = React.useState(0)
  React.useEffect(() => {
    let active = true
    setError(''); setReady(0); setStatus('正在加载原文件…'); setWorkbook(undefined)
    void (async () => {
      if (kind === 'sheet') {
        const book = read(await blob.arrayBuffer(), { type: 'array', cellHTML: false, cellFormula: false })
        if (!active) return
        setWorkbook(book)
        return
      }
      const container = host.current
      if (!container) return
      const content = document.createElement('div')
      container.replaceChildren(content)
      if (kind === 'docx') {
        await renderAsync(blob, content, undefined, { className: 'source-docx', breakPages: true, ignoreLastRenderedPageBreak: false, renderAltChunks: false, useBase64URL: true })
        // Untrusted embedded HTML is disabled; retain only local embedded images and safe hyperlinks.
        content.querySelectorAll('script,iframe,object,embed').forEach((node) => node.remove())
        content.querySelectorAll('a').forEach((link) => { if (!/^(https?:|mailto:|#)/i.test(link.getAttribute('href') ?? '')) link.removeAttribute('href'); link.target = '_blank'; link.rel = 'noopener noreferrer' })
        content.querySelectorAll('img').forEach((image) => { const src = safeEmbeddedImageSrc(image.getAttribute('src')); if (src) image.setAttribute('src', src); else image.removeAttribute('src') })
      } else { const pre = document.createElement('pre'); pre.className = 'whitespace-pre-wrap break-words p-5 text-sm leading-7'; pre.textContent = await blob.text(); content.append(pre) }
      if (active) { setReady((value) => value + 1); setStatus('') }
    })().catch((reason: Error) => { if (active) { setError(reason.message); setStatus('') } })
    return () => { active = false; if (host.current) host.current.replaceChildren() }
  }, [blob, kind])
  React.useLayoutEffect(() => {
    if (!ready || !viewport.current || !host.current || kind !== 'docx') { setFit(1); return }
    const container = viewport.current; const content = host.current
    const update = () => { const width = Math.max(1, ...Array.from(content.querySelectorAll<HTMLElement>('section.source-docx')).map((page) => page.offsetWidth)); setFit(Math.min(1, (container.clientWidth - 24) / width)) }
    update(); const observer = new ResizeObserver(update); observer.observe(container)
    return () => observer.disconnect()
  }, [ready, kind])
  React.useEffect(() => {
    if (kind === 'sheet' || !ready || !host.current) return
    const result = highlightOriginalQuote(host.current, quote, { query: search.query, index: search.index })
    if (quote && !search.query) setStatus(result.count ? result.complete ? `已高亮原文 ${result.count} 处${result.count > 1 ? '，请核对上下文' : ''}` : '已高亮部分原文；引文与原文件不完全一致，请核对高亮片段和解析文本。' : '原文件中未找到完整引文。请切换解析文本对照核查。')
    else setStatus('')
    const frame = requestAnimationFrame(() => { if (viewport.current) scrollToEvidence(viewport.current, result.element) })
    return () => cancelAnimationFrame(frame)
  }, [ready, quote, request, seek, zoom, fit, search.query, search.index, search.request, kind])
  return <div className="flex min-h-0 flex-1 flex-col" data-testid={`original-${kind}-preview`}>
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b py-1"><div className="min-w-40 flex-1"><DocumentSearch search={search} i18n={i18n} /></div>
      {kind === 'docx' && <span className="hidden shrink-0 text-xs text-muted-foreground lg:inline">Word 原文排版 · 页码以原文件为准</span>}
      {kind === 'text' && <span className="hidden shrink-0 text-xs text-muted-foreground lg:inline">原始文本</span>}
      {kind !== 'sheet' && <Button variant="ghost" size="icon" className="ml-auto size-7" aria-label="缩小" disabled={zoom <= 50} onClick={() => setZoom((value) => value - 25)}><Icon icon={MinusSignIcon} className="size-3" /></Button>}
      {kind !== 'sheet' && <><span className="text-xs">{zoom}%</span><Button variant="ghost" size="icon" className="size-7" aria-label="放大" disabled={zoom >= 200} onClick={() => setZoom((value) => value + 25)}><Icon icon={Add01Icon} className="size-3" /></Button></>}
      {quote && kind !== 'sheet' && <Button variant="ghost" size="icon" className="size-7" aria-label="重新定位证据" onClick={() => { search.setQuery(''); setSeek((value) => value + 1) }}><Icon icon={LocateFixedIcon} className="size-4" /></Button>}
      {fileMeta}
    </div>
    {status && <p role="status" className="shrink-0 px-2 py-1 text-xs text-muted-foreground">{status}</p>}
    {error && <p role="alert" className="p-3 text-sm text-destructive">原文件预览失败：{error}</p>}
    {kind === 'sheet'
      ? workbook ? <SheetWorkbookPreview book={workbook} query={search.query} quote={quote} onStatus={setStatus} /> : null
      : <div ref={viewport} className="min-h-0 flex-1 overflow-auto bg-muted/30 p-3"><div ref={host} className="original-office-content bg-white text-black" style={{ zoom: fit * zoom / 100 }} /></div>}
  </div>
}
