import * as React from 'react'
import { z } from 'zod/v3'
import { Download01Icon, Loading02Icon, RefreshCwIcon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioEvidence, StudioSource } from '../../document-bom/contracts'
import { originalPreviewKind } from '../../document-bom/original-evidence'
import { publicWorkbenchOnly, remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'
import { loadSourcePreviewEngines } from './source-preview-loader'
import './original-file-preview.css'

const fileGrantSchema = z.object({ url: z.string().url(), fileName: z.string(), mimeType: z.string().optional() })
const FILE_CACHE_LIMIT = 3
const FILE_CACHE_MAX_BYTES = 20 * 1024 * 1024
/** Tab switches remount this preview; caching fetched blobs keeps revisits off the network. */
const fileCache = new Map<string, { blob: Blob; name: string; mime: string }>()
const cacheFile = (key: string, file: { blob: Blob; name: string; mime: string }) => {
  if (file.blob.size > FILE_CACHE_MAX_BYTES) return
  fileCache.delete(key)
  fileCache.set(key, file)
  while (fileCache.size > FILE_CACHE_LIMIT) fileCache.delete(fileCache.keys().next().value!)
}
/** Defer the expensive renderer mount so rapid stage-tab switches never start a conversion. */
const DEFER_RENDER_MS = 200

export function OriginalFilePreview({ source, caseId, evidence, request, i18n }: { source: Pick<StudioSource, 'id' | 'originalFile'>; caseId: string; evidence?: StudioEvidence; request: number; i18n: StudioI18n }) {
  const [file, setFile] = React.useState<{ blob: Blob; name: string; mime: string; url: string }>()
  const [error, setError] = React.useState(''); const [retry, setRetry] = React.useState(0)
  const [deferred, setDeferred] = React.useState(true)
  const [engines, setEngines] = React.useState<Window['BomLifecycleSourcePreview']>()
  const [engineError, setEngineError] = React.useState('')
  const fileKey = source.originalFile?.fileKey
  React.useEffect(() => {
    setDeferred(true)
    const timer = window.setTimeout(() => setDeferred(false), DEFER_RENDER_MS)
    return () => window.clearTimeout(timer)
  }, [fileKey, caseId, retry])
  React.useEffect(() => {
    if (!fileKey) return
    let active = true; let objectUrl: string | undefined
    const abort = new AbortController(); setFile(undefined); setError('')
    void (async () => {
      const cached = !publicWorkbenchOnly && fileCache.get(fileKey)
      if (cached) {
        if (!active) return
        objectUrl = URL.createObjectURL(cached.blob)
        setFile({ blob: cached.blob, name: cached.name, mime: cached.mime, url: objectUrl })
        return
      }
      const grant = fileGrantSchema.parse(await remoteBridge.requestFileAccess(fileKey, caseId, 'preview'))
      if (!active) return
      const response = await fetch(grant.url, { credentials: 'include', signal: abort.signal })
      if (!response.ok) throw new Error(`原文件读取失败 (${response.status})`)
      const blob = await response.blob()
      if (!active) return
      if (!publicWorkbenchOnly) cacheFile(fileKey, { blob, name: grant.fileName, mime: grant.mimeType ?? blob.type })
      objectUrl = URL.createObjectURL(blob)
      setFile({ blob, name: grant.fileName, mime: grant.mimeType ?? blob.type, url: objectUrl })
    })().catch((reason: Error) => { if (active) setError(reason.message) })
    return () => { active = false; abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [fileKey, caseId, retry])
  const staleEvidence = Boolean(evidence?.sourceRevision && evidence.sourceRevision !== source.originalFile?.revision)
  const quote = evidence && !staleEvidence && evidence.sourceId === source.id ? i18n.localize(evidence.anchor?.quote ?? evidence.excerpt) : ''
  const kind = file && !deferred ? originalPreviewKind(file.name, file.mime) : undefined
  const needsEngine = kind === 'pdf' || kind === 'docx' || kind === 'sheet' || kind === 'text'
  React.useEffect(() => {
    if (!needsEngine) return
    let active = true
    setEngineError('')
    void loadSourcePreviewEngines().then((loaded) => { if (active) setEngines(loaded) }).catch((reason: Error) => { if (active) setEngineError(reason.message) })
    return () => { active = false }
  }, [needsEngine])
  const download = () => { if (!file) return; const link = document.createElement('a'); link.href = file.url; link.download = file.name; link.click() }
  const fileMeta = file ? <><span className="shrink-0 text-xs text-muted-foreground">{originalPreviewKind(file.name, file.mime)?.toUpperCase()} · {(file.blob.size / 1024).toFixed(0)} KB</span>{!publicWorkbenchOnly && <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs" aria-label="下载原文件" onClick={download}><Icon icon={Download01Icon} className="size-3" />下载原文件</Button>}</> : undefined
  const loadedEngines = engines as NonNullable<Window['BomLifecycleSourcePreview']>
  return <div className="flex min-h-0 flex-1 flex-col">
    {staleEvidence && <p role="status" className="border-b p-2 text-xs text-destructive">此证据引用的是旧来源版本。当前显示最新原文件，已停止自动高亮，请重新提取并复核。</p>}
    {error || engineError ? <div role="alert" className="space-y-3 p-4 text-sm"><p>{error || engineError}</p><Button size="sm" variant="outline" onClick={() => { setEngineError(''); setRetry((value) => value + 1) }}><Icon icon={RefreshCwIcon} className="size-4" />重试</Button><p className="text-muted-foreground">可切换“解析文本”查看已有证据。</p></div> : !file || deferred || (needsEngine && !engines) ? <div role="status" className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin" />{needsEngine && !engines ? '正在加载原文件预览…' : '正在加载原文件…'}</div> : kind === 'pdf' ? <loadedEngines.PdfSourcePreview blob={file.blob} quote={quote} originalPage={evidence?.originalPage} request={request} i18n={i18n} fileMeta={fileMeta} /> : kind === 'docx' || kind === 'sheet' || kind === 'text' ? <loadedEngines.OfficeSourcePreview blob={file.blob} kind={kind} quote={quote} request={request} i18n={i18n} fileMeta={fileMeta} /> : kind === 'image' ? <><div className="flex shrink-0 items-center justify-between gap-2 border-b py-1 text-xs text-muted-foreground">{fileMeta}</div><div className="min-h-0 flex-1 overflow-auto p-3">{quote && <p className="mb-3 text-xs text-muted-foreground">已打开来源图片；当前证据未提供图像坐标，请对照解析文本。</p>}<img src={file.url} alt={file.name} className="max-w-full" /></div></> : <><div className="flex shrink-0 items-center justify-between gap-2 border-b py-1 text-xs text-muted-foreground">{fileMeta}</div><p className="p-4 text-sm text-muted-foreground">此文件格式暂不支持内嵌预览。请下载原文件，或切换“解析文本”。</p></>}
  </div>
}
