import * as React from 'react'
import { WORKBENCH_ASSISTANT_CONVERSATION_TARGET, WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import {
  Alert02Icon,
  ArrowLeft02Icon,
  CheckmarkCircle02Icon,
  ClipboardPasteIcon,
  FileImageIcon,
  FileQuestionMarkIcon,
  FileTextIcon,
  InfoIcon,
  Loading02Icon,
  PlayIcon,
  SaveIcon,
  SearchXIcon,
  Upload01Icon,
  ZoomInIcon,
  ZoomOutIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge, Button, Card, CardContent, Input, Select, SelectContent, SelectItem, cn,
  SelectTrigger, SelectValue, Textarea
} from '@xpert-ai/plugin-shadcn-ui'
import {
  objectValue, remoteBridge, stringValue, type JsonObject
} from '../../bom-lifecycle-flow/src/bridge'
import {
  actionResponseMessage, DRAWING_SOURCE_ACCEPT, drawingRuleExecutionHistory, drawingRuleExecutionRecord,
  drawingRuleForm, drawingSourceFile, hasConfiguredDrawingRule, drawingRuleTrialResult, measurementLabels,
  measurementPrefix, measurementUnit, validateDrawingSourceFile, type DrawingRuleExecutionRecord,
  type DrawingRuleForm, type DrawingRuleTrialResult, type DrawingSourceFile, type DrawingSourceOrigin
} from './extraction-rule-view'
import { loadWorkspacePreview, releaseWorkspacePreview } from './workspace-preview'

type TrialViewState =
  | { phase: 'running' }
  | { phase: 'complete'; result: DrawingRuleTrialResult }
  | { phase: 'failed'; message: string }

export function DrawingRuleEditor({ binding, feature, versionId, editable, onBack, onSave }: {
  binding: JsonObject
  feature?: JsonObject
  versionId: string
  editable: boolean
  onBack: () => void
  onSave: (binding: JsonObject) => void
}) {
  const [form, setForm] = React.useState<DrawingRuleForm>(() => drawingRuleForm(binding))
  const [sourceFile, setSourceFile] = React.useState<DrawingSourceFile | undefined>(() => drawingSourceFile(binding))
  const [previewUrl, setPreviewUrl] = React.useState('')
  const [previewBusy, setPreviewBusy] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)
  const [zoom, setZoom] = React.useState(100)
  const [trial, setTrial] = React.useState<TrialViewState>()
  const [executionHistory, setExecutionHistory] = React.useState<DrawingRuleExecutionRecord[]>([])
  const [historyBusy, setHistoryBusy] = React.useState(false)
  const [historyError, setHistoryError] = React.useState('')
  const [error, setError] = React.useState('')
  const [fileError, setFileError] = React.useState('')
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const pasteTargetRef = React.useRef<HTMLDivElement>(null)
  const trialGenerationRef = React.useRef(0)
  const historyGenerationRef = React.useRef(0)
  const featureKey = stringValue(binding['featureKey'])

  React.useEffect(() => {
    setForm(drawingRuleForm(binding))
    setSourceFile(drawingSourceFile(binding))
    setPreviewUrl('')
    setZoom(100)
    trialGenerationRef.current += 1
    setTrial(undefined)
    setExecutionHistory([])
    setHistoryError('')
    setError('')
    setFileError('')
  }, [binding])

  React.useEffect(() => () => { trialGenerationRef.current += 1 }, [])

  const acceptExecution = React.useCallback((value: unknown) => {
    const execution = drawingRuleExecutionRecord(value as never)
    if (!execution) return
    setExecutionHistory((current) => [...current.filter((item) => item.id !== execution.id), execution]
      .sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt)))
  }, [])

  const loadExecutionHistory = React.useCallback(async (silent = false) => {
    if (!versionId || !featureKey) return
    const generation = historyGenerationRef.current + 1
    historyGenerationRef.current = generation
    if (!silent) setHistoryBusy(true)
    try {
      const response = await remoteBridge.executeAction('run_super_bom_drawing_rule_trial', {
        operation: 'history', versionId, featureKey
      })
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '无法读取试运行记录。'))
      if (historyGenerationRef.current !== generation) return
      const records = drawingRuleExecutionHistory(objectValue(response['data'])?.['executions'])
      setExecutionHistory(records)
      setHistoryError('')
    } catch (cause) {
      if (historyGenerationRef.current === generation) setHistoryError(message(cause, '无法读取试运行记录。'))
    } finally {
      if (!silent && historyGenerationRef.current === generation) setHistoryBusy(false)
    }
  }, [featureKey, versionId])

  React.useEffect(() => {
    void loadExecutionHistory()
    return () => { historyGenerationRef.current += 1 }
  }, [loadExecutionHistory])

  const hasActiveExecution = executionHistory.some((item) => (
    ['queued', 'running', 'unknown'].includes(item.status) || item.status === 'succeeded' && !item.resultStatus
  ))
  React.useEffect(() => {
    if (!hasActiveExecution) return
    const interval = window.setInterval(() => void loadExecutionHistory(true), 2_000)
    return () => window.clearInterval(interval)
  }, [hasActiveExecution, loadExecutionHistory])

  React.useEffect(() => {
    if (!sourceFile) {
      setPreviewUrl('')
      setPreviewBusy(false)
      return
    }
    let active = true
    let objectUrl = ''
    setPreviewUrl('')
    setPreviewBusy(true)
    setFileError('')
    void remoteBridge.requestFileAccess(sourceFile.fileKey, versionId || stringValue(binding['featureKey']), 'preview')
      .then(async (grant) => {
        const url = stringValue(grant['url'])
        if (!url) throw new Error('图纸资料预览地址不可用。')
        objectUrl = await loadWorkspacePreview(url)
        if (!active) {
          releaseWorkspacePreview(objectUrl)
          objectUrl = ''
          return
        }
        setPreviewUrl(objectUrl)
      })
      .catch((cause) => {
        if (active) setFileError(message(cause, '图纸资料暂时无法预览。'))
      })
      .finally(() => { if (active) setPreviewBusy(false) })
    return () => {
      active = false
      if (objectUrl) releaseWorkspacePreview(objectUrl)
    }
  }, [binding, sourceFile, versionId])

  const set = (key: keyof DrawingRuleForm, value: string) => {
    trialGenerationRef.current += 1
    setForm((current) => ({ ...current, [key]: value })); setTrial(undefined); setError('')
  }
  const validate = () => {
    if (!sourceFile) {
      setError('请先上传图片或 PDF，或者粘贴一张截图。')
      return false
    }
    if (!form.scope.trim() || !form.reference.trim() || !form.target.trim()) {
      setError('请完整填写图纸范围、定位参照和目标位置。')
      return false
    }
    setError('')
    return true
  }
  const test = async () => {
    if (!validate() || !sourceFile) return
    const generation = trialGenerationRef.current + 1
    trialGenerationRef.current = generation
    setTrial({ phase: 'running' })
    setError('')
    try {
      const exampleValue = Number(form.exampleValue)
      const started = await remoteBridge.executeAction('run_super_bom_drawing_rule_trial', {
        operation: 'start',
        versionId,
        featureKey: stringValue(binding['featureKey']),
        sourceFile: {
          fileKey: sourceFile.fileKey,
          name: sourceFile.name,
          mimeType: sourceFile.mimeType,
          size: sourceFile.size,
          source: sourceFile.source
        },
        rule: {
          scope: form.scope.trim(),
          reference: form.reference.trim(),
          target: form.target.trim(),
          measurement: form.measurement,
          unit: form.unit.trim() || measurementUnit(form.measurement),
          ...(form.exampleValue.trim() && Number.isFinite(exampleValue) ? { expectedValue: exampleValue } : {})
        }
      })
      if (started['success'] !== true) throw new Error(actionResponseMessage(started, '图纸规则试运行启动失败。'))
      let state = objectValue(started['data'])
      acceptExecution(state?.['execution'])
      const trialId = stringValue(state?.['trialId'])
      let task = objectValue(state?.['task'])
      if (!trialId || !task) throw new Error('平台未返回有效的图纸识别任务。')

      for (let attempt = 0; attempt < 120; attempt += 1) {
        await wait(attempt === 0 ? 800 : 1_500)
        if (trialGenerationRef.current !== generation) return
        const response = await remoteBridge.executeAction('run_super_bom_drawing_rule_trial', {
          operation: 'status', trialId, task
        })
        if (response['success'] !== true) throw new Error(actionResponseMessage(response, '图纸规则试运行失败。'))
        state = objectValue(response['data'])
        acceptExecution(state?.['execution'])
        const result = drawingRuleTrialResult(state)
        if (result) {
          setTrial({ phase: 'complete', result })
          remoteBridge.notify(result.status === 'matched' ? 'success' : result.status === 'failed' ? 'error' : 'info', trialNotice(result))
          void loadExecutionHistory(true)
          return
        }
        task = objectValue(state?.['task']) ?? task
      }
      throw new Error('图纸识别等待超时，请稍后重试。')
    } catch (cause) {
      if (trialGenerationRef.current !== generation) return
      const text = message(cause, '图纸规则试运行失败。')
      setTrial({ phase: 'failed', message: text })
      remoteBridge.notify('error', text)
      void loadExecutionHistory(true)
    }
  }
  const save = () => {
    if (!validate() || !sourceFile) return
    const currentLocator = objectValue(binding['drawingLocator'])
    const exampleValue = Number(form.exampleValue)
    const geometry = objectValue(currentLocator?.['geometry'])
    onSave({
      ...binding,
      drawingLocator: {
        scope: form.scope.trim(),
        reference: form.reference.trim(),
        target: form.target.trim(),
        measurement: form.measurement,
        ...(form.exampleValue.trim() && Number.isFinite(exampleValue) ? { exampleValue } : {}),
        unit: form.unit.trim() || measurementUnit(form.measurement),
        ...(geometry ? { geometry } : {}),
        sourceFile: {
          fileKey: sourceFile.fileKey,
          name: sourceFile.name,
          mimeType: sourceFile.mimeType,
          size: sourceFile.size,
          source: sourceFile.source
        }
      }
    })
  }

  const uploadSource = async (file: File, source: DrawingSourceOrigin) => {
    if (!editable) return
    setFileError('')
    setError('')
    try {
      validateDrawingSourceFile(file)
      setUploading(true)
      const response = await remoteBridge.executeFileAction('upload_super_bom_drawing_source', file, {
        versionId,
        featureKey: stringValue(binding['featureKey']),
        source
      })
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '图纸资料上传失败。'))
      const descriptor = objectValue(objectValue(response['data'])?.['file'])
      const uploaded = drawingSourceFile({ drawingLocator: { sourceFile: descriptor } })
      if (!uploaded) throw new Error('平台未返回有效的图纸资料引用。')
      setSourceFile(uploaded)
      setZoom(100)
      trialGenerationRef.current += 1
      setTrial(undefined)
      remoteBridge.notify('success', source === 'clipboard' ? '截图已粘贴并上传' : '图纸资料已上传')
    } catch (cause) {
      const text = message(cause, '图纸资料上传失败。')
      setFileError(text)
      remoteBridge.notify('error', text)
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const pasteScreenshot = (event: React.ClipboardEvent<HTMLElement>) => {
    if (!editable) return
    const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith('image/'))
    if (!image) return
    event.preventDefault()
    const extension = image.type === 'image/jpeg' ? 'jpg' : image.type.split('/')[1] || 'png'
    const screenshot = new File([image], `粘贴截图.${extension}`, { type: image.type, lastModified: image.lastModified })
    void uploadSource(screenshot, 'clipboard')
  }

  const dropSource = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    const file = event.dataTransfer.files[0]
    if (file) void uploadSource(file, 'upload')
  }

  const featureName = stringValue(feature?.['name']) || stringValue(binding['featureKey'])
  const configured = hasConfiguredDrawingRule(binding)
  const imagePreview = sourceFile?.mimeType.startsWith('image/') === true

  return <div className="grid gap-4" onPaste={pasteScreenshot}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={onBack}><Icon icon={ArrowLeft02Icon} className="size-4"/>返回提取规则</Button>
        <div><div className="flex items-center gap-2"><h3 className="font-semibold">{featureName}</h3><Badge variant="outline">图纸</Badge></div><p className="text-xs text-muted-foreground">{featureKey} · 图纸取值规则</p></div>
      </div>
      {!editable && <Badge variant="secondary">只读</Badge>}
    </div>

    <div className="grid min-h-[560px] gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="overflow-hidden shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {sourceFile?.mimeType === 'application/pdf' ? <Icon icon={FileTextIcon} aria-hidden="true" className="size-4 shrink-0 text-muted-foreground"/> : <Icon icon={FileImageIcon} aria-hidden="true" className="size-4 shrink-0 text-muted-foreground"/>}
            <div className="min-w-0"><p className="truncate text-sm font-medium">{sourceFile?.name || '图纸资料'}</p><p className="text-xs text-muted-foreground">{sourceFile ? `${sourceFile.mimeType === 'application/pdf' ? 'PDF' : '图片'} · ${formatBytes(sourceFile.size)}${sourceFile.source === 'clipboard' ? ' · 粘贴截图' : ''}` : '请上传文件或粘贴截图'}</p></div>
          </div>
          {editable && <div className="flex gap-2">
            <input ref={fileInputRef} className="sr-only" type="file" accept={DRAWING_SOURCE_ACCEPT} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadSource(file, 'upload') }}/>
            <Button size="sm" variant="outline" disabled={uploading} onClick={() => fileInputRef.current?.click()}>{uploading ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : <Icon icon={Upload01Icon} className="size-4"/>}{sourceFile ? '更换资料' : '上传资料'}</Button>
          </div>}
        </div>
        {sourceFile && <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-xs text-muted-foreground">{configured ? '已保存定位描述' : '请在右侧补充定位描述'}</span>
          <div className="flex items-center gap-1">
            <Button disabled={!imagePreview || !previewUrl} size="icon-sm" variant="ghost" aria-label="缩小图纸" onClick={() => setZoom((value) => Math.max(50, value - 25))}><Icon icon={ZoomOutIcon} className="size-4"/></Button>
            <span className="min-w-12 text-center text-xs tabular-nums">{zoom}%</span>
            <Button disabled={!imagePreview || !previewUrl} size="icon-sm" variant="ghost" aria-label="放大图纸" onClick={() => setZoom((value) => Math.min(200, value + 25))}><Icon icon={ZoomInIcon} className="size-4"/></Button>
          </div>
        </div>}
        <CardContent
          ref={pasteTargetRef}
          tabIndex={editable ? 0 : undefined}
          onDragOver={(event) => { if (editable) event.preventDefault() }}
          onDrop={dropSource}
          data-testid={sourceFile ? 'drawing-source-preview' : 'drawing-source-dropzone'}
          className="grid min-h-[500px] place-items-center overflow-auto bg-muted/20 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          aria-label={sourceFile ? `图纸资料预览：${sourceFile.name}` : '上传或粘贴图纸资料'}
        >
          {sourceFile ? previewBusy ? <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>正在加载图纸资料…</div> : previewUrl ? sourceFile.mimeType === 'application/pdf' ? <iframe className="h-[500px] w-full bg-background" src={previewUrl} title={`PDF 图纸：${sourceFile.name}`}/> : <img className="max-h-[720px] max-w-full object-contain transition-transform" src={previewUrl} alt={`图纸资料：${sourceFile.name}`} style={{ transform: `scale(${zoom / 100})` }}/> : <FileState title="图纸资料暂时无法预览" description={fileError || '请重新上传文件后再试。'}/> : <div role="status" className="mx-auto flex max-w-md flex-col items-center px-6 text-center">
            <div className="grid size-12 place-items-center rounded-full border bg-background text-muted-foreground"><Icon icon={FileQuestionMarkIcon} aria-hidden="true" className="size-6"/></div>
            <p className="mt-4 text-sm font-medium">{editable ? '上传图纸资料' : '未提供图纸资料'}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{editable ? '支持 PNG、JPG、WebP、GIF 或 PDF，最大 25 MB；也可以把截图直接粘贴到此区域。' : '当前规则没有保存图片、PDF 或截图。请在草稿版本中补充。'}</p>
            {editable && <div className="mt-4 flex flex-wrap justify-center gap-2"><Button onClick={() => fileInputRef.current?.click()}><Icon icon={Upload01Icon} className="size-4"/>选择文件</Button><Button variant="outline" onClick={() => { pasteTargetRef.current?.focus(); remoteBridge.notify('info', '请按 ⌘V 或 Ctrl+V 粘贴截图') }}><Icon icon={ClipboardPasteIcon} className="size-4"/>粘贴截图</Button></div>}
            {editable && <p className="mt-3 text-xs text-muted-foreground">也可以把文件拖放到这里</p>}
          </div>}
        </CardContent>
        {fileError && sourceFile && <div className="border-t px-3 py-2 text-sm text-destructive">{fileError}</div>}
      </Card>

      <div className="rounded-lg border bg-card">
        <div className="border-b px-4 py-3"><h3 className="font-semibold">怎样找到这个值</h3><p className="mt-1 text-xs text-muted-foreground">结合左侧上传的实际图纸，用业务语言描述目标。</p></div>
        <div className="grid gap-4 p-4">
          <RuleField label="图纸范围"><Input disabled={!editable} value={form.scope} onChange={(event) => set('scope', event.target.value)} placeholder="例如：外形图 · 驱动端视图"/></RuleField>
          <RuleField label="定位参照"><Input disabled={!editable} value={form.reference} onChange={(event) => set('reference', event.target.value)} placeholder="例如：输出轴中心"/></RuleField>
          <RuleField label="目标位置"><Textarea disabled={!editable} value={form.target} onChange={(event) => set('target', event.target.value)} placeholder="例如：从中心向外第 2 个同心圆"/></RuleField>
          <RuleField label="读取方式"><Select disabled={!editable} value={form.measurement} onValueChange={(value) => set('measurement', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{Object.entries(measurementLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></RuleField>
          <div className="grid grid-cols-[1fr_90px] gap-2"><RuleField label="预期结果（可选）"><Input disabled={!editable} type="number" step="any" value={form.exampleValue} onChange={(event) => set('exampleValue', event.target.value)} placeholder="仅用于比对"/></RuleField><RuleField label="单位"><Input disabled={!editable} value={form.unit} onChange={(event) => set('unit', event.target.value)}/></RuleField></div>

          <TrialExecutionHistory
            records={executionHistory}
            busy={historyBusy}
            error={historyError}
            onOpen={(execution) => void openExecution(execution)}
          />
          <TrialResult state={trial} expectedValue={form.exampleValue} measurement={form.measurement} unit={form.unit || measurementUnit(form.measurement)}/>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!sourceFile && fileError && <p className="text-sm text-destructive">{fileError}</p>}
          <div className="flex gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground"><Icon icon={InfoIcon} aria-hidden="true" className="mt-0.5 size-4 shrink-0"/><span>系统保存实际图纸文件引用和定位描述；不会生成或替换用户上传的图纸内容。</span></div>
        </div>
        <div className="flex justify-end gap-2 border-t p-4"><Button variant="outline" disabled={trial?.phase === 'running' || uploading} onClick={() => void test()}>{trial?.phase === 'running' ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : <Icon icon={PlayIcon} className="size-4"/>}{trial?.phase === 'running' ? '识别中…' : '试运行'}</Button><Button disabled={!editable || uploading} onClick={save}><Icon icon={SaveIcon} className="size-4"/>保存取值规则</Button></div>
      </div>
    </div>
  </div>

  async function openExecution(execution: DrawingRuleExecutionRecord) {
    if (!execution.conversationId) {
      remoteBridge.notify('info', '平台尚未返回可打开的会话记录')
      return
    }
    try {
      const result = await remoteBridge.invokeClientCommand(WORKBENCH_NAVIGATION_OPEN_COMMAND, {
        target: WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
        conversationId: execution.conversationId,
        ...(execution.threadId ? { threadId: execution.threadId } : {}),
        ...(execution.executionId ? { executionId: execution.executionId } : {})
      })
      if (result['success'] === false) throw new Error(stringValue(result['message']) || '无法打开平台执行记录。')
    } catch (cause) {
      remoteBridge.notify('error', message(cause, '无法打开平台执行记录。'))
    }
  }
}

function RuleField({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>
}

function FileState({ title, description }: { title: string; description: string }) {
  return <div role="status" className="mx-auto flex max-w-sm flex-col items-center px-6 text-center"><Icon icon={FileQuestionMarkIcon} aria-hidden="true" className="size-8 text-muted-foreground"/><p className="mt-3 text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{description}</p></div>
}

function TrialExecutionHistory({ records, busy, error, onOpen }: {
  records: DrawingRuleExecutionRecord[]
  busy: boolean
  error: string
  onOpen: (execution: DrawingRuleExecutionRecord) => void
}) {
  return <section className="rounded-lg border" aria-label="试运行执行记录">
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div>
        <p className="text-sm font-medium">执行记录</p>
        <p className="text-xs text-muted-foreground">每个圆点对应一次平台 Chat Task</p>
      </div>
      <div className="flex items-center gap-1" role="list" aria-label={`最近 ${records.length} 次试运行`}>
        {busy && !records.length && <Icon icon={Loading02Icon} className="size-4 animate-spin text-muted-foreground" aria-label="正在读取执行记录"/>}
        {!busy && !records.length && !error && <span className="text-xs text-muted-foreground">暂无记录</span>}
        {records.map((execution, index) => {
          const label = `第 ${index + 1} 次试运行，${executionStatusLabel(execution)}，${formatExecutionTime(execution.startedAt)}`
          return <span key={execution.id} role="listitem">
            <button
              type="button"
              className="group grid size-5 place-items-center rounded-full outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`${label}，在平台中打开执行记录`}
              title={label}
              disabled={!execution.conversationId}
              onClick={() => onOpen(execution)}
            >
              <span className={cn('size-2.5 rounded-full transition-transform group-hover:scale-125', executionDotTone(execution))} aria-hidden="true"/>
            </button>
          </span>
        })}
      </div>
    </div>
    {error && <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">{error}</p>}
  </section>
}

function executionStatusLabel(execution: DrawingRuleExecutionRecord) {
  if (execution.resultStatus === 'matched') return '找到候选'
  if (execution.resultStatus === 'ambiguous') return '多个候选'
  if (execution.resultStatus === 'not_found') return '未找到目标'
  if (execution.resultStatus === 'failed') return '识别失败'
  if (execution.status === 'queued') return '排队中'
  if (execution.status === 'running') return '执行中'
  if (execution.status === 'succeeded' && !execution.resultStatus) return '同步结果中'
  if (execution.status === 'succeeded') return '执行成功'
  if (execution.status === 'failed') return '执行失败'
  if (execution.status === 'interrupted') return '已中断'
  return '状态未知'
}

function executionDotTone(execution: DrawingRuleExecutionRecord) {
  if (execution.resultStatus === 'failed' || execution.status === 'failed' || execution.status === 'interrupted') {
    return 'bg-destructive'
  }
  if (execution.status === 'running') return 'bg-primary motion-safe:animate-pulse'
  if (execution.status === 'succeeded' && !execution.resultStatus) return 'bg-primary motion-safe:animate-pulse'
  if (execution.resultStatus === 'matched') return 'bg-primary'
  if (execution.resultStatus === 'ambiguous' || execution.resultStatus === 'not_found') return 'bg-muted-foreground'
  if (execution.status === 'queued') return 'border-2 border-primary bg-background'
  if (execution.status === 'succeeded') return 'bg-primary'
  return 'border-2 border-muted-foreground bg-background'
}

function formatExecutionTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).format(date)
}

function TrialResult({ state, expectedValue, measurement, unit }: {
  state?: TrialViewState
  expectedValue: string
  measurement: DrawingRuleForm['measurement']
  unit: string
}) {
  if (!state) return <div className="rounded-lg border bg-muted/30 p-3">
    <p className="text-xs text-muted-foreground">试运行结果</p>
    <p className="mt-1 text-sm font-medium">尚未试运行</p>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">系统会读取当前实际图纸，独立定位目标并返回候选值、证据与置信度；不会保存规则或修改产品特征。</p>
  </div>
  if (state.phase === 'running') return <div role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3">
    <div className="flex items-center gap-2 text-sm font-medium"><Icon icon={Loading02Icon} className="size-4 animate-spin text-primary"/>正在识别图纸</div>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">正在按图纸范围、定位参照和目标位置寻找尺寸；复杂 PDF 可能需要稍候。</p>
  </div>
  if (state.phase === 'failed') return <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
    <div className="flex items-center gap-2 text-sm font-medium text-destructive"><Icon icon={Alert02Icon} className="size-4"/>试运行失败</div>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">{state.message}</p>
  </div>

  const result = state.result
  if (result.status === 'matched' && result.candidate) {
    const expected = Number(expectedValue)
    const comparison = expectedValue.trim() && Number.isFinite(expected)
      ? Math.abs(expected - result.candidate.value) < 1e-9 ? '与预期结果一致' : `与预期结果 ${measurementPrefix(measurement)}${expectedValue} ${unit} 不一致`
      : ''
    return <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-medium"><Icon icon={CheckmarkCircle02Icon} className="size-4 text-primary"/>找到唯一候选</span><Confidence value={result.confidence}/></div>
      <p className="mt-2 text-xl font-semibold text-primary">{measurementPrefix(measurement)}{formatNumber(result.candidate.value)} {result.candidate.unit}</p>
      {comparison && <p className={`mt-1 text-xs ${comparison.includes('不一致') ? 'text-amber-700' : 'text-primary'}`}>{comparison}</p>}
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{result.message}</p>
      {result.candidate.derivation && <p className="mt-2 rounded-md bg-background/70 px-2 py-1.5 text-xs">换算依据：{result.candidate.derivation}</p>}
      <EvidenceList items={result.evidence}/>
    </div>
  }
  if (result.status === 'ambiguous') return <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-medium text-amber-900"><Icon icon={Alert02Icon} className="size-4"/>发现多个候选</span><Confidence value={result.confidence}/></div>
    <p className="mt-2 text-xs leading-5 text-amber-900/80">{result.message}</p>
    <div className="mt-2 flex flex-wrap gap-1.5">{result.alternatives.map((candidate, index) => <Badge key={`${candidate.value}-${candidate.unit}-${index}`} variant="outline">{measurementPrefix(measurement)}{formatNumber(candidate.value)} {candidate.unit}</Badge>)}</div>
    <EvidenceList items={result.evidence}/>
  </div>
  return <div className={`rounded-lg border p-3 ${result.status === 'failed' ? 'border-destructive/30 bg-destructive/5' : 'bg-muted/30'}`}>
    <div className="flex items-center gap-2 text-sm font-medium">{result.status === 'failed' ? <Icon icon={Alert02Icon} className="size-4 text-destructive"/> : <Icon icon={SearchXIcon} className="size-4 text-muted-foreground"/>}{result.status === 'failed' ? '识别失败' : '未找到目标值'}</div>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">{result.message}</p>
    <EvidenceList items={result.evidence}/>
  </div>
}

function Confidence({ value }: { value?: DrawingRuleTrialResult['confidence'] }) {
  if (!value) return null
  const label = value === 'high' ? '高置信' : value === 'medium' ? '中置信' : '低置信'
  return <Badge variant="outline">{label}</Badge>
}

function EvidenceList({ items }: { items: DrawingRuleTrialResult['evidence'] }) {
  if (!items.length) return null
  return <div className="mt-3 grid gap-2 border-t pt-2">{items.slice(0, 3).map((item, index) => <div key={`${item.page ?? 0}-${item.location}-${index}`} className="text-xs leading-5"><p className="font-medium">{item.page ? `第 ${item.page} 页 · ` : ''}{item.location}</p>{item.observedText && <p className="text-foreground/80">观察到：{item.observedText}</p>}<p className="text-muted-foreground">{item.rationale}</p></div>)}</div>
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

function message(value: unknown, fallback: string) {
  return value instanceof Error ? value.message : fallback
}

function trialNotice(result: DrawingRuleTrialResult) {
  if (result.status === 'matched') return '图纸中已找到唯一候选值'
  if (result.status === 'ambiguous') return '图纸中存在多个候选，请补充定位描述'
  if (result.status === 'not_found') return '图纸中未找到符合规则的目标值'
  return result.message
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)))
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds))
}
