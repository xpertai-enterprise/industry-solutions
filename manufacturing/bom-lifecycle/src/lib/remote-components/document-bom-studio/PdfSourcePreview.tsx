import * as React from 'react'
import {
  Add01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  LocateFixedIcon,
  MinusSignIcon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Input } from '@xpert-ai/plugin-shadcn-ui'
import { getDocument, PDFWorker, TextLayer, type PDFDocumentProxy, type PDFDocumentLoadingTask } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'
import { locatePreviewQuote } from '../../document-bom/original-evidence'
import { DocumentSearch, useDocumentSearch } from './DocumentSearch'
import type { StudioI18n } from './i18n'
import type { DocumentTextSegment } from '../../document-bom/document-search'
import { highlightOriginalQuote, scrollToEvidence } from './preview-dom'
import { startPdfRenderSession } from './pdf-render-session'
import { installReadableStreamAsyncIteratorPolyfill } from './readable-stream-async-iterator'

installReadableStreamAsyncIteratorPolyfill()

export function PdfSourcePreview({ blob, quote, originalPage, request, i18n, fileMeta }: { blob: Blob; quote: string; originalPage?: number; request: number; i18n: StudioI18n; fileMeta?: React.ReactNode }) {
  const [pdf, setPdf] = React.useState<PDFDocumentProxy>(); const [pageNumber, setPageNumber] = React.useState(1)
  const [zoom, setZoom] = React.useState(100); const [width, setWidth] = React.useState(600)
  const [status, setStatus] = React.useState('正在打开 PDF 原文件…'); const [error, setError] = React.useState('')
  const [seek, setSeek] = React.useState(0)
  const containerRef = React.useRef<HTMLDivElement>(null); const pageRef = React.useRef<HTMLDivElement>(null)
  const [segments, setSegments] = React.useState<DocumentTextSegment[]>([])
  const [indexing, setIndexing] = React.useState(false)
  const search = useDocumentSearch(segments)
  React.useEffect(() => { search.setQuery('') }, [quote, request])
  // Layout redraws must not replay an already completed evidence navigation.
  const navigation = React.useMemo(() => ({}), [pdf, pageNumber, quote, seek, request, search.query, search.active?.start])
  const revealedNavigation = React.useRef<object>()
  const textCache = React.useRef(new Map<number, string>())
  React.useEffect(() => {
    const port = new PdfWorker(); const worker = PDFWorker.create({ port }); let active = true
    let task: PDFDocumentLoadingTask | undefined
    const loading = blob.arrayBuffer().then((buffer) => {
      if (!active) return undefined
      task = getDocument({ data: new Uint8Array(buffer), worker, useSystemFonts: true, useWasm: false })
      return task.promise
    })
    textCache.current.clear(); setError(''); setPdf(undefined)
    void loading.then((document) => { if (active && document) { setPdf(document); setPageNumber(1); setStatus('') } }).catch((reason: Error) => { if (active) setError(reason.message) })
    return () => {
      active = false
      const disposeWorker = () => { worker.destroy(); port.terminate() }
      if (task) void task.destroy().catch(() => undefined).finally(disposeWorker)
      else disposeWorker()
    }
  }, [blob])
  React.useEffect(() => {
    if (!pdf) return
    let active = true; setIndexing(true); setSegments([])
    void (async () => {
      const result: DocumentTextSegment[] = []
      for (let number = 1; number <= pdf.numPages; number++) {
        if (!active) return
        const page = await pdf.getPage(number); const content = await page.getTextContent()
        if (!active) return
        const text = content.items.map((item) => 'str' in item ? item.str : '').join('')
        textCache.current.set(number, text); result.push({ id: String(number), text })
      }
      if (active) setSegments(result)
    })().catch((reason: Error) => { if (active) setStatus(reason.message) }).finally(() => { if (active) setIndexing(false) })
    return () => { active = false }
  }, [pdf])
  React.useEffect(() => {
    if (search.active) { setPageNumber(Number(search.active.segmentId)); setSeek((value) => value + 1) }
  }, [search.active?.segmentId, search.active?.start, search.request])
  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(() => setWidth(Math.max(240, container.clientWidth - 24)))
    observer.observe(container); return () => observer.disconnect()
  }, [])
  React.useEffect(() => {
    if (!pdf || !quote) return
    let active = true
    setStatus('正在原文件中查找证据…')
    void (async () => {
      const pages = originalPage ? [originalPage] : Array.from({ length: pdf.numPages }, (_, index) => index + 1)
      const found: Array<{ page: number; complete: boolean }> = []
      for (const number of pages) {
        if (!active) return
        if (number < 1 || number > pdf.numPages) continue
        let content = textCache.current.get(number)
        if (content === undefined) {
          const page = await pdf.getPage(number); const text = await page.getTextContent()
          if (!active) return
          content = text.items.map((item) => 'str' in item ? item.str : '').join('')
          textCache.current.set(number, content)
        }
        const location = locatePreviewQuote(content, quote)
        if (location.matches.length) found.push({ page: number, complete: location.complete })
      }
      if (!active) return
      const complete = found.filter(location => location.complete)
      const locations = complete.length ? complete : found
      if (locations.length) {
        const pages = locations.map(location => location.page).join('、')
        setPageNumber(locations[0].page); setSeek((value) => value + 1)
        setStatus(complete.length ? `原文证据位于第 ${pages} 页${locations.length > 1 ? '，存在多处匹配，请核对上下文' : ''}` : `已定位第 ${pages} 页的部分原文；引文与 PDF 文字层不完全一致，请核对高亮片段和解析文本。`)
      }
      else { if (originalPage && originalPage <= pdf.numPages) setPageNumber(originalPage); setStatus(originalPage ? `已打开来源第 ${originalPage} 页，未找到可高亮的完整引文；请对照解析文本核查。` : '原文件未检索到完整引文，可能是扫描件或解析顺序不同。可切换“解析文本”对照，未推定原始页码。') }
    })().catch((reason: Error) => { if (active) setStatus(`证据查找未完成：${reason.message}`) })
    return () => { active = false }
  }, [pdf, quote, originalPage, request])
  React.useEffect(() => {
    const host = pageRef.current
    if (!host) return
    if (!pdf) { host.replaceChildren(); return }
    setError('')
    const stagedPage = document.createElement('div')
    let text: HTMLDivElement
    const session = startPdfRenderSession({
      prepare: async () => {
        const page = await pdf.getPage(pageNumber)
        const content = await page.getTextContent()
        return { page, content }
      },
      render: ({ page, content }, track) => {
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width * zoom / 100 })
        const canvas = document.createElement('canvas'); text = document.createElement('div'); text.className = 'textLayer'
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.ceil(viewport.width * pixelRatio); canvas.height = Math.ceil(viewport.height * pixelRatio)
        canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`
        stagedPage.style.width = `${viewport.width}px`; stagedPage.style.height = `${viewport.height}px`
        stagedPage.style.setProperty('--total-scale-factor', String(viewport.scale))
        stagedPage.append(canvas, text)
        const rendering = page.render({ canvas, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] })
        track({ promise: rendering.promise, cancel: () => rendering.cancel() })
        const layer = new TextLayer({ textContentSource: content, container: text, viewport })
        track({ promise: layer.render(), cancel: () => layer.cancel() })
      },
      onReady: () => {
        // Keep the previous page and its scroll extent until both new layers are ready.
        host.style.cssText = stagedPage.style.cssText
        host.replaceChildren(...stagedPage.childNodes)
        const localMatches = search.matches.filter((match) => match.segmentId === String(pageNumber))
        const match = highlightOriginalQuote(text, quote, { query: search.query, index: localMatches.findIndex((match) => match === search.active) })
        if (containerRef.current && revealedNavigation.current !== navigation) {
          revealedNavigation.current = navigation
          scrollToEvidence(containerRef.current, match.element)
        }
      },
      onError: (reason) => setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => session.cancel()
  }, [pdf, pageNumber, width, zoom, quote, seek, request, search.query, search.active?.start, navigation])
  return <div className="flex min-h-0 flex-1 flex-col" data-testid="original-pdf-preview">
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b py-1"><div className="min-w-40 flex-1"><DocumentSearch search={search} i18n={i18n} loading={indexing} /></div>
      <Button variant="ghost" size="icon" className="size-7" aria-label="上一页" disabled={!pdf || pageNumber <= 1} onClick={() => setPageNumber((number) => number - 1)}><Icon icon={ArrowLeft01Icon} className="size-4" /></Button>
      <Input className="h-7 w-14 text-center text-xs" aria-label="PDF 页码" type="number" min={1} max={pdf?.numPages ?? 1} value={pageNumber} onChange={(event) => { const number = Number(event.target.value); if (pdf && Number.isInteger(number) && number >= 1 && number <= pdf.numPages) setPageNumber(number) }} /><span className="text-xs">/ {pdf?.numPages ?? '—'}</span>
      <Button variant="ghost" size="icon" className="size-7" aria-label="下一页" disabled={!pdf || pageNumber >= pdf.numPages} onClick={() => setPageNumber((number) => number + 1)}><Icon icon={ArrowRight01Icon} className="size-4" /></Button>
      <Button variant="ghost" size="icon" className="ml-auto size-7" aria-label="缩小" disabled={zoom <= 50} onClick={() => setZoom((value) => value - 25)}><Icon icon={MinusSignIcon} className="size-3" /></Button><span className="text-xs">{zoom}%</span><Button variant="ghost" size="icon" className="size-7" aria-label="放大" disabled={zoom >= 200} onClick={() => setZoom((value) => value + 25)}><Icon icon={Add01Icon} className="size-3" /></Button>
      {quote && <Button variant="ghost" size="icon" className="size-7" aria-label="重新定位证据" title="重新定位证据" onClick={() => { search.setQuery(''); const locations = [...textCache.current].map(([page, value]) => ({ page, ...locatePreviewQuote(value, quote) })).filter(location => location.matches.length); const location = locations.find(location => location.complete) ?? locations[0]; if (location) setPageNumber(location.page); setSeek((value) => value + 1) }}><Icon icon={LocateFixedIcon} className="size-4" /></Button>}
      {fileMeta}
    </div>
    {!indexing && search.query && !segments.some((segment) => segment.text.trim()) && <p role="status" className="p-2 text-xs text-muted-foreground">{i18n.t('noOriginalSearchText')}</p>}
    {status && <p role="status" className="shrink-0 px-2 py-1 text-xs text-muted-foreground">{status}</p>}
    {error && <p role="alert" className="p-3 text-sm text-destructive">PDF 预览失败：{error}</p>}
    <div ref={containerRef} className="original-pdf-viewport min-h-0 min-w-0 flex-1 overflow-auto bg-muted/30 p-3"><div ref={pageRef} className="original-pdf-page relative mx-auto bg-white shadow-sm" data-page-number={pageNumber} /></div>
  </div>
}
