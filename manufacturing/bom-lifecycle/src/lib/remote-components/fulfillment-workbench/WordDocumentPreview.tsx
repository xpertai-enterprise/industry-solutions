import * as React from 'react'
import {
  Add01Icon,
  Download01Icon,
  FileTextIcon,
  Loading02Icon,
  MinusSignIcon,
  RefreshCwIcon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button } from '@xpert-ai/plugin-shadcn-ui'
import { renderAsync } from 'docx-preview'
import { createFulfillmentI18n, type FulfillmentLocale } from './i18n'

export interface PreviewDocument {
  blob: Blob
  fileName: string
}

interface WordDocumentPreviewProps {
  artifactExists: boolean
  documentKey: string
  draftVersion: number
  sourceVersion?: number
  refreshVersion?: number
  locale: FulfillmentLocale
  requestDocument: () => Promise<PreviewDocument>
}

type PreviewState = 'empty' | 'loading' | 'ready' | 'error'

export function WordDocumentPreview({ artifactExists, documentKey, draftVersion, sourceVersion = draftVersion, refreshVersion = 0, locale, requestDocument }: WordDocumentPreviewProps) {
  const i18n = React.useMemo(() => createFulfillmentI18n(locale), [locale])
  const hostRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLDivElement>(null)
  const requestRef = React.useRef(requestDocument)
  const [document, setDocument] = React.useState<PreviewDocument>()
  const [state, setState] = React.useState<PreviewState>('empty')
  const [error, setError] = React.useState('')
  const [zoom, setZoom] = React.useState(100)
  const [viewportWidth, setViewportWidth] = React.useState(0)
  const [naturalSize, setNaturalSize] = React.useState({ width: 0, height: 0 })
  const [renderedDraftVersion, setRenderedDraftVersion] = React.useState(0)
  requestRef.current = requestDocument

  const loadPreview = React.useCallback(async () => {
    if (!artifactExists) return undefined
    setState('loading')
    setError('')
    try {
      const next = await requestRef.current()
      setDocument(next)
      setRenderedDraftVersion(sourceVersion)
      return next
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setState('error')
      return undefined
    }
  }, [artifactExists, sourceVersion])

  React.useEffect(() => {
    setDocument(undefined)
    setNaturalSize({ width: 0, height: 0 })
    setState(artifactExists ? 'loading' : 'empty')
    setError('')
    if (artifactExists && documentKey) void loadPreview()
  }, [artifactExists, documentKey, refreshVersion])

  React.useEffect(() => {
    const host = hostRef.current
    if (!document || !host) return
    let active = true
    host.replaceChildren()
    void (async () => {
      try {
        await renderAsync(document.blob, host, undefined, {
          breakPages: true,
          className: 'docx',
          experimental: true,
          ignoreFonts: false,
          ignoreHeight: false,
          ignoreLastRenderedPageBreak: true,
          ignoreWidth: false,
          inWrapper: true,
          renderChanges: false,
          renderComments: false,
          renderEndnotes: true,
          renderFooters: true,
          renderFootnotes: true,
          renderHeaders: true,
          useBase64URL: true
        })
        if (!active) return
        const pages = Array.from(host.querySelectorAll<HTMLElement>('section.docx'))
        prepareRenderedPages(pages)
        const wrapper = host.querySelector<HTMLElement>('.docx-wrapper')
        setNaturalSize({
          width: Math.max(1, ...pages.map((page) => page.offsetWidth), wrapper?.scrollWidth ?? 0),
          height: Math.max(1, wrapper?.scrollHeight ?? 0, host.scrollHeight)
        })
        setState('ready')
      } catch (caught) {
        if (!active) return
        setError(caught instanceof Error ? caught.message : String(caught))
        setState('error')
      }
    })()
    return () => { active = false; host.replaceChildren() }
  }, [document])

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const update = () => setViewportWidth(canvas.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  const download = async () => {
    const next = document ?? await loadPreview()
    if (!next) return
    const url = URL.createObjectURL(next.blob)
    const link = window.document.createElement('a')
    link.href = url
    link.download = next.fileName
    link.rel = 'noopener noreferrer'
    window.document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }

  const stale = state === 'ready' && renderedDraftVersion !== draftVersion
  const fitScale = naturalSize.width && viewportWidth ? Math.min(1.25, Math.max(0.1, (viewportWidth - 24) / naturalSize.width)) : 1
  const effectiveScale = fitScale * zoom / 100
  return <section className="min-w-0 overflow-hidden xl:sticky xl:top-0" data-testid="word-document-preview">
    <header className="border-b pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 whitespace-nowrap text-base font-semibold"><Icon icon={FileTextIcon} className="size-4" aria-hidden="true"/>{i18n.t('preview.title')}</h2>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge variant="outline">{i18n.t('preview.controlledVersion')}</Badge>
            {state === 'ready' ? <Badge variant={stale ? 'secondary' : 'default'}>{i18n.t(stale ? 'preview.stale' : 'preview.current')}</Badge> : null}
            {document?.fileName ? <span className="max-w-[220px] truncate text-xs text-muted-foreground" title={document.fileName}>{document.fileName}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border bg-background">
            <Button size="icon" variant="ghost" aria-label={i18n.t('preview.zoomOut')} disabled={zoom <= 60} onClick={() => setZoom((value) => Math.max(60, value - 10))}><Icon icon={MinusSignIcon} className="size-4" aria-hidden="true"/></Button>
            <span className="w-14 text-center text-xs tabular-nums">{zoom}%</span>
            <Button size="icon" variant="ghost" aria-label={i18n.t('preview.zoomIn')} disabled={zoom >= 100} onClick={() => setZoom((value) => Math.min(100, value + 10))}><Icon icon={Add01Icon} className="size-4" aria-hidden="true"/></Button>
          </div>
          <Button size="sm" variant="outline" disabled={!artifactExists || state === 'loading'} onClick={() => void loadPreview()}><Icon icon={RefreshCwIcon} className={`size-4 ${state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true"/>{document ? i18n.t('preview.refresh') : i18n.t('preview.generate')}</Button>
          <Button size="sm" variant="outline" disabled={!artifactExists || state === 'loading'} onClick={() => void download()}><Icon icon={Download01Icon} className="size-4" aria-hidden="true"/>{i18n.t('preview.download')}</Button>
        </div>
      </div>
    </header>
    <div>
      <div ref={canvasRef} className="relative h-[calc(100vh-180px)] min-h-[640px] overflow-x-hidden overflow-y-auto bg-muted/40 p-3" aria-label={i18n.t('preview.pageCanvas')}>
        {!artifactExists ? <PreviewMessage icon={<Icon icon={FileTextIcon} className="size-9"/>} title={i18n.t('preview.emptyTitle')} description={i18n.t('preview.emptyDescription')}/> : null}
        {state === 'loading' ? <PreviewMessage icon={<Icon icon={Loading02Icon} className="size-8 animate-spin"/>} title={i18n.t('preview.loading')}/> : null}
        {state === 'error' ? <PreviewMessage icon={<Icon icon={FileTextIcon} className="size-9"/>} title={i18n.t('preview.error')} description={error}><Button size="sm" variant="outline" onClick={() => void loadPreview()}>{i18n.t('preview.retry')}</Button></PreviewMessage> : null}
        <div className="relative mx-auto" data-testid="word-document-fit-wrapper" style={{ width: naturalSize.width ? naturalSize.width * effectiveScale : '100%', height: naturalSize.height ? naturalSize.height * effectiveScale : 1 }}>
          <div
            ref={hostRef}
            className={`absolute left-0 top-0 origin-top-left transition-opacity [&_.docx-wrapper]:!bg-transparent [&_.docx-wrapper]:!p-0 [&_section.docx]:mx-auto [&_section.docx]:max-w-none [&_section.docx]:!shadow-none ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`}
            style={{ width: naturalSize.width || 'max-content', transform: `scale(${effectiveScale})` }}
          />
        </div>
      </div>
    </div>
  </section>
}

function prepareRenderedPages(pages: HTMLElement[]) {
  const pageCount = pages.length
  pages.forEach((page, index) => {
    page.style.removeProperty('padding')
    const pageNumber = Array.from(page.querySelectorAll<HTMLParagraphElement>('p')).find((paragraph) =>
      /^第\s*页\s*\/\s*共\s*页$/.test(paragraph.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    )
    if (pageNumber) pageNumber.textContent = `第 ${index + 1} 页 / 共 ${pageCount} 页`
  })
}

function PreviewMessage({ icon, title, description, children }: { icon: React.ReactNode; title: string; description?: string; children?: React.ReactNode }) {
  return <div className="absolute inset-0 z-10 grid place-items-center p-8 text-center"><div className="max-w-sm text-muted-foreground"><div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl border bg-background">{icon}</div><p className="font-medium text-foreground">{title}</p>{description ? <p className="mt-1 text-sm">{description}</p> : null}{children ? <div className="mt-4">{children}</div> : null}</div></div>
}
