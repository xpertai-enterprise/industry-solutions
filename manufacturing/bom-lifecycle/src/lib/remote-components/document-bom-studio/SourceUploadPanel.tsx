import { publicWorkbenchOnly as readOnly } from '../bom-lifecycle-flow/src/bridge'
import { StudioStatusBadge } from './StudioStatusBadge'
import * as React from 'react'
import { z } from 'zod/v3'
import {
  Add01Icon,
  ArrowRight02Icon,
  Cancel01Icon,
  FileAddIcon,
  Loading02Icon,
  RefreshCwIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import type { DocumentBomSourceType } from '../../document-bom/contracts'
import { sourceStatusLabel, type StudioI18n } from './i18n'
import { sourceFailureReason } from './source-parse-state'
import { SourceDocumentActions } from './SourceDocumentActions'
import { productsReferenceSource, sourceDeletionBlocker, type SourceReferencedProduct } from '../../document-bom/runtime/source-deletion-policy'
import { sourceUploadFailureSummary, sourceUploadReadiness } from './source-upload-state'

const optionsResponse = z.object({ data: z.object({ options: z.object({
  fileType: z.string(), processor: z.string(), defaultProcessor: z.string(),
  integrationRequired: z.boolean(), selectedIntegrationId: z.string().optional(),
  providers: z.array(z.object({ name: z.string(), label: z.record(z.string()), integrationProvider: z.string().optional() })),
  integrations: z.array(z.object({ id: z.string(), name: z.string(), provider: z.string() }))
}) }) })
type ProcessingOptions = z.infer<typeof optionsResponse>['data']['options']
export interface SourceUploadSelection { sourceType: DocumentBomSourceType; processor: string; transformerIntegration?: string }
interface Props {
  caseId: string; sourceTypes: readonly DocumentBomSourceType[]; busy: boolean; disabled: boolean; i18n: StudioI18n
  sources: Array<{ id: string; name: string; status: string; processMessage?: string; sourceType?: string }>
  frozen?: boolean
  products: readonly SourceReferencedProduct[]
  taskRunning: boolean
  onContinue?: () => void
  onUpload: (file: File, selection: SourceUploadSelection) => Promise<boolean>
  onInspect: (id: string) => void
  onRetry?: (id: string) => Promise<boolean>
  onDelete?: (id: string) => Promise<boolean>
  sourceActionError?: string
  checkResponse: (response: JsonObject) => void
}

export function SourceUploadPanel({ caseId, sourceTypes, busy, disabled, frozen = false, sources, products, taskRunning, onUpload, onInspect, onRetry, onDelete, onContinue, sourceActionError, i18n, checkResponse }: Props) {
  const t = (zh_Hans: string, en_US: string) => i18n.localize({ zh_Hans, en_US })
  const id = React.useId()
  const [adding, setAdding] = React.useState(sources.length === 0)
  const [sourceType, setSourceType] = React.useState<DocumentBomSourceType>(sourceTypes[0])
  const [file, setFile] = React.useState<File>()
  const [options, setOptions] = React.useState<ProcessingOptions>()
  const [integration, setIntegration] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const input = React.useRef<HTMLInputElement>(null)
  const request = React.useRef(0)
  const fileName = file?.name
  const resolve = React.useCallback(async (name: string, processor?: string) => {
    const version = ++request.current
    setLoading(true); setError(''); setOptions(undefined); setIntegration('')
    try {
      const result = await remoteBridge.executeAction('get_source_processing_options', { caseId, fileName: name, ...(processor ? { processor } : {}) })
      if (version !== request.current) return
      checkResponse(result)
      const next = optionsResponse.parse(result).data.options
      setOptions(next); setIntegration(next.selectedIntegrationId ?? '')
    } catch (reason) { if (version === request.current) setError(reason instanceof Error ? reason.message : i18n.t('processingOptionsFailed')) }
    finally { if (version === request.current) setLoading(false) }
  }, [caseId, checkResponse, i18n])
  React.useEffect(() => {
    if (fileName) void resolve(fileName)
    else { setOptions(undefined); setIntegration(''); setLoading(false); setError('') }
    return () => { request.current++ }
  }, [fileName, resolve])
  const selectFile = async (next?: File) => {
    if (!next) return
    if (!next.size || next.size > 100 * 1024 * 1024) { setError(i18n.t('sourceFileSize')); return }
    setFile(next)
  }
  const upload = async () => {
    if (!file || !options) return
    const success = await onUpload(file, { sourceType, processor: options.processor,
      ...(integration ? { transformerIntegration: integration } : {}) })
    if (success) { setFile(undefined); setAdding(false) }
  }
  const readiness = sourceUploadReadiness(sources)
  const provider = options?.providers.find(item => item.name === options.processor)
  const engineLabel = provider ? i18n.localize({ zh_Hans: provider.label['zh_Hans'] ?? provider.label['en_US'] ?? provider.name, en_US: provider.label['en_US'] ?? provider.name }) : ''
  const nextHint = !readiness.total ? t('添加来源资料，解析完成后继续。', 'Add source documents and wait for processing to finish.')
    : readiness.failed ? t(`有 ${readiness.failed} 份资料解析失败，请重试或删除。`, `${readiness.failed} source(s) failed. Retry or remove them.`)
      : readiness.processing ? t(`正在处理 ${readiness.processing} 份资料，完成后自动更新。`, `Processing ${readiness.processing} source(s). Status updates automatically.`)
        : readiness.unknown ? t('部分资料状态待确认，请刷新状态后继续。', 'Some source statuses are unconfirmed. Refresh before continuing.')
          : t('资料已就绪，可以进入产品明细。', 'Sources are ready. Continue to product lines.')
  return <section className="min-w-0 rounded-xl border" aria-label={i18n.t('sourceUpload')}>
    {!readOnly && <header className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-medium">{t('来源资料', 'Source documents')}</h3><Button size="sm" disabled={busy || disabled} aria-expanded={adding} aria-controls={`${id}-upload`} onClick={() => setAdding(value => !value)}><Icon icon={Add01Icon} className="size-4" />{t('添加资料', 'Add documents')}</Button></div>
      <p className="text-xs text-muted-foreground">{t('上传本次 Case 的资料，用于识别产品和提取要求。', 'Upload documents for this Case to identify products and extract requirements.')}</p>
      {readiness.total > 0 && <p className="text-xs text-muted-foreground" role="status">{t(`共 ${readiness.total} 份 · 已就绪 ${readiness.ready} 份`, `${readiness.total} source(s) · ${readiness.ready} ready`)}{readiness.failed > 0 && <span className="ml-2 text-destructive">{t(`失败 ${readiness.failed} 份`, `${readiness.failed} failed`)}</span>}{readiness.processing > 0 && <span className="ml-2">{t(`处理中 ${readiness.processing} 份`, `${readiness.processing} processing`)}</span>}</p>}
    </header>}
    {!readOnly && adding && <div id={`${id}-upload`} className="studio-edit-form mx-4 mb-4 min-w-0 space-y-4 rounded-lg bg-muted/40 p-4">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2"><Label htmlFor={`${id}-type`}>{i18n.t('sourceType')}</Label><Select value={sourceType} disabled={busy || disabled} onValueChange={value => { const next = sourceTypes.find(type => type === value); if (next) setSourceType(next) }}><SelectTrigger id={`${id}-type`}><SelectValue /></SelectTrigger><SelectContent>{sourceTypes.map(value => <SelectItem key={value} value={value}>{i18n.t(value)}</SelectItem>)}</SelectContent></Select></div>
        <div className="min-w-0 space-y-2"><Label htmlFor={`${id}-choose`}>{t('文件', 'File')}</Label><input ref={input} type="file" className="hidden" onChange={event => { void selectFile(event.target.files?.[0]); event.target.value = '' }} /><Button id={`${id}-choose`} variant="outline" disabled={busy || disabled} onClick={() => input.current?.click()}><Icon icon={FileAddIcon} className="size-4" />{i18n.t(file ? 'replaceSourceFile' : 'selectSourceFile')}</Button></div>
      </div>
      {file ? <div className="flex min-w-0 items-start gap-2 text-sm"><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{file.name}</span><Button size="icon" variant="ghost" className="size-7 shrink-0" disabled={busy || disabled} aria-label={i18n.t('clearSourceFile')} onClick={() => setFile(undefined)}><Icon icon={Cancel01Icon} className="size-3.5" /></Button></div> : <p className="text-xs text-muted-foreground">{t('单个文件不超过 100 MB。', 'Each file must be no larger than 100 MB.')}</p>}
      {loading && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin" />{i18n.t('loadingParserOptions')}</p>}
      {file && options && <details className="min-w-0 text-sm"><summary className="cursor-pointer text-muted-foreground [overflow-wrap:anywhere]">{t('解析设置', 'Processing settings')} · {options.processor === options.defaultProcessor && t('系统默认：', 'Default: ')}{engineLabel}</summary><div className="mt-3 min-w-0 space-y-2 p-1"><Label htmlFor={`${id}-engine`}>{i18n.t('parserEngine')}</Label><Select value={options.processor} disabled={loading || busy || disabled} onValueChange={value => { if (fileName) void resolve(fileName, value) }}><SelectTrigger id={`${id}-engine`}><SelectValue /></SelectTrigger><SelectContent>{options.providers.map(item => <SelectItem key={item.name} value={item.name}>{i18n.localize({ zh_Hans: item.label['zh_Hans'] ?? item.label['en_US'] ?? item.name, en_US: item.label['en_US'] ?? item.name })}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">{t('按文件类型和知识库配置预选，需要时可手动更换。', 'Preselected from the file type and knowledge base settings. Change it when needed.')}</p></div></details>}
      {file && options?.integrationRequired && <div className="space-y-2"><Label htmlFor={`${id}-integration`}>{t('识别服务连接', 'Processing service connection')}</Label><Select value={integration} disabled={busy || disabled || loading} onValueChange={setIntegration}><SelectTrigger id={`${id}-integration`}><SelectValue placeholder={i18n.t(options.integrations.length ? 'selectIntegration' : 'noAvailableIntegration')} /></SelectTrigger><SelectContent>{options.integrations.map(connection => <SelectItem key={connection.id} value={connection.id}>{connection.name}</SelectItem>)}</SelectContent></Select>{!options.integrations.length && <p role="alert" className="text-xs text-destructive">{i18n.t('configureParserIntegration')}</p>}</div>}
      {error && <div role="alert" className="flex min-w-0 items-center gap-2 text-sm text-destructive"><span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>{file && <Button variant="ghost" size="icon" disabled={busy || disabled || loading} aria-label={i18n.t('retryParserOptions')} onClick={() => { if (fileName) void resolve(fileName) }}><Icon icon={RefreshCwIcon} className="size-4" /></Button>}</div>}
      <div className="flex flex-wrap gap-2"><Button disabled={!file || busy || disabled || loading || !options || (options.integrationRequired && !integration)} onClick={() => void upload()}><Icon icon={Upload01Icon} className="size-4" />{t('上传并解析', 'Upload and process')}</Button><Button variant="ghost" disabled={busy} onClick={() => { setFile(undefined); setError(''); setAdding(false) }}>{t('取消', 'Cancel')}</Button></div>
    </div>}
    {sources.map(source => {
      const ready = ['recognized', 'reviewed'].includes(source.status)
      const type = sourceTypes.find(value => value === source.sourceType)
      const deleteBlocker = sourceDeletionBlocker({ status: source.status, referenced: productsReferenceSource(products, source.id), productsConfirmed: frozen, taskRunning })
      return <article key={source.id} className="min-w-0 space-y-2 border-t p-4 text-sm">
        <div className="flex items-start justify-between gap-3"><button className="min-w-0 text-left font-medium hover:underline [overflow-wrap:anywhere]" onClick={() => onInspect(source.id)}>{source.name}</button><StudioStatusBadge status={source.status}>{source.status === 'recognized' ? t('解析完成', 'Processing complete') : sourceStatusLabel(i18n, source.status)}</StudioStatusBadge></div>
        <p className="text-xs text-muted-foreground">{type ? i18n.t(type) : source.sourceType ?? i18n.t('other')}{ready && ` · ${t('可用于产品识别', 'Ready for product identification')}`}</p>
        {source.status === 'failed' && <><p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{i18n.localize(sourceUploadFailureSummary(source.processMessage))}</p><details><summary className="cursor-pointer text-xs text-muted-foreground">{t('技术详情', 'Technical details')}</summary><p className="mt-2 select-text whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs leading-6 text-muted-foreground [overflow-wrap:anywhere]">{sourceFailureReason(source.processMessage)}</p></details></>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {ready && <Button variant="link" size="sm" className="h-auto px-0" onClick={() => onInspect(source.id)}>{t('查看文件', 'View file')}<Icon icon={ArrowRight02Icon} className="size-3.5" /></Button>}
          <SourceDocumentActions name={source.name} busy={busy} disabled={disabled || taskRunning} deleteBlockReason={deleteBlocker ? i18n.localize(deleteBlocker) : undefined} error={sourceActionError} onRetry={source.status === 'failed' && onRetry ? () => onRetry(source.id) : undefined} onDelete={onDelete ? () => onDelete(source.id) : undefined} i18n={i18n} />
        </div>
      </article>
    })}
    {!readOnly && <footer className="space-y-3 border-t p-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm" role="status">{nextHint}</p>{onContinue && <Button size="sm" disabled={busy || !readiness.canContinue} onClick={onContinue}>{t('下一步：产品明细', 'Next: product lines')}<Icon icon={ArrowRight02Icon} className="size-4" /></Button>}</div><p className="text-xs text-muted-foreground">{frozen ? t('产品清单已确认，来源资料已锁定，可以继续查看文件。', 'The product list is confirmed. Sources are locked and remain available for viewing.') : disabled ? t('当前助手没有修改来源资料的权限。', 'This assistant cannot modify source documents.') : t('确认产品清单后，来源资料将锁定。', 'Sources will be locked after the product list is confirmed.')}</p></footer>}
  </section>
}
