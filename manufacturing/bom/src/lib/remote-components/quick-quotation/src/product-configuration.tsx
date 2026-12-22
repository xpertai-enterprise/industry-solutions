import * as React from 'react'
import {
  Alert02Icon,
  ArrowRight02Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  CloudUploadIcon,
  ExternalLinkIcon,
  FileSearchIcon,
  FileTextIcon,
  Link02Icon,
  Loading02Icon,
  MessageSquareTextIcon,
  RefreshCwIcon,
  SaveIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  StopCircleIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'

type Locale = RemoteLocale
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }

interface ProductConfigurationProps {
  detail: JsonObject
  locale: Locale
  busy: boolean
  readOnly?: boolean
  onLinkDrawing: () => void
  onRefreshDrawing: (drawingDocumentId: string) => Promise<void>
  onStopSource: (sourceId: string) => Promise<void>
  onRestartSource: (sourceId: string) => Promise<void>
  onOpenSource: (sourceId: string) => Promise<void>
  onOpenExecution: (source: JsonObject) => Promise<void>
  onOpenEvidence: (fact: JsonObject) => Promise<void>
  onUploadSource: (file: File, sourceDocumentType: string) => Promise<void>
  onReviewFact: (fact: JsonObject, decision: 'accept' | 'reject' | 'override', value?: JsonValue) => Promise<void>
  onReviewFacts: (facts: JsonObject[]) => Promise<void>
  onSave: (configuration: JsonObject) => Promise<void>
}

const COPY = defineRemoteMessages({
  'en-US': {
    title: 'Product configuration', version: 'Configuration model', completion: 'Required completion',
    feature: 'Feature', input: 'Configured value', value: 'Value', source: 'Current source', state: 'State', required: 'Required',
    optional: 'Optional', choose: 'Choose an option', unset: 'Not configured', yes: 'Yes', no: 'No',
    link: 'Link drawing', save: 'Save product configuration', dirty: 'Unsaved changes', saved: 'Matches saved configuration',
    empty: 'The selected Super BOM version does not define any product Features.', conflict: 'Conflicting source values',
    manual: 'Manual configuration', missingRequired: 'Complete all required Features before saving.',
    type: 'Type', modelHint: 'The form is generated from the immutable Super BOM version pinned to this quotation project.',
    upload: 'Upload source', uploadTitle: 'Upload configuration source', uploadDescription: 'Drawings and images enter structured extraction; Excel and text agreements are mapped through versioned FeatureBindings.',
    sourceType: 'Source type', file: 'File', drawing: 'Drawing', agreement: 'Technical agreement', excel: 'Excel', image: 'Image', other: 'Other',
    sources: 'Source documents', candidates: 'Source candidates', evidence: 'Evidence', actions: 'Actions', accept: 'Accept', acceptAll: 'Accept all clear candidates', reject: 'Reject', override: 'Use form value', refreshSource: 'Refresh extracted facts', openSource: 'View original', viewExecution: 'View execution', executionDuration: 'Elapsed', openEvidence: 'Open evidence preview', stopSource: 'Stop', restartSource: 'Reparse', stoppedSource: 'stopped', stoppedSourceHelp: 'Image extraction was stopped manually.', noCandidates: 'No active source candidates.', processingCandidates: 'Image extraction is still running; candidates will refresh automatically.', uploading: 'Uploading…',
    featureHelp: 'Only confirmed values are used by structure rules and Standard PBOM matching.', supportTitle: 'Source evidence and review', supportHelp: 'A document is evidence, a candidate is a proposed value, and a confirmed Feature is the effective configuration.',
    sourceStep: '1. Source documents', sourceStepHelp: 'Original files and traceable evidence; they never overwrite configuration directly.', candidateStep: '2. Source candidates', candidateStepHelp: 'Values extracted through versioned FeatureBindings; review is required before use.', featureStep: '3. Product Features', featureStepHelp: 'Accepted candidates or saved manual values become the authoritative configuration.',
    sourceEmpty: 'No source documents yet', sourceEmptyHelp: 'You can configure Features manually, or upload a drawing, agreement, Excel file, or image to extract candidates.', candidateEmptyHelp: 'Candidates appear here after a source is processed. Accepting one writes it to the corresponding Feature.', confirmed: 'confirmed', sourceCount: 'documents', candidateCount: 'candidates', drawingImportHelp: 'Import evidence-backed candidate values from a drawing', configured: 'Configured', cancel: 'Cancel', syncFeatures: 'Sync product features', materialReviewHint: 'Material observations and review issues are owned by Drawing Material. Review and deliver them in Drawing Feature Extraction.', observations: 'observations', characteristics: 'characteristics', issues: 'issues', readOnly: 'This locked project is read-only.'
  },
  'zh-Hans': {
    title: '产品配置', version: '配置模型', completion: '必填完成度',
    feature: '产品特征', input: '配置值', value: '值', source: '当前来源', state: '状态', required: '必填',
    optional: '选填', choose: '请选择', unset: '未配置', yes: '是', no: '否',
    link: '关联图纸', save: '保存产品配置', dirty: '存在未保存修改', saved: '与已保存配置一致',
    empty: '当前超级 BOM 版本尚未定义产品 Features。', conflict: '来源值存在冲突',
    manual: '人工配置', missingRequired: '请先完成所有必填 Features。',
    type: '类型', modelHint: '表单由当前报价项目固定引用的、不可变超级 BOM 发布版本动态生成。',
    upload: '上传资料', uploadTitle: '上传配置资料', uploadDescription: '图纸和图片进入结构化抽取；Excel 和文本协议仅通过版本化 FeatureBindings 映射。',
    sourceType: '资料类型', file: '文件', drawing: '图纸', agreement: '技术协议', excel: 'Excel', image: '图片', other: '其他',
    sources: '来源资料', candidates: '来源候选', evidence: '证据', actions: '操作', accept: '接受', acceptAll: '批量接受无冲突候选', reject: '拒绝', override: '采用表单值', refreshSource: '刷新抽取事实', openSource: '查看原件', viewExecution: '查看执行', executionDuration: '耗时', openEvidence: '打开证据预览', stopSource: '停止', restartSource: '重新解析', stoppedSource: '已停止', stoppedSourceHelp: '图片解析已由人工停止。', noCandidates: '当前没有待处理来源候选。', processingCandidates: '图片正在后台识别，完成后会自动刷新来源候选。', uploading: '上传中…',
    featureHelp: '只有已确认的值才会参与结构规则计算与标准 PBOM 匹配。', supportTitle: '来源依据与候选审核', supportHelp: '资料是证据，候选是建议值，确认后的产品特征才是生效配置。',
    sourceStep: '1. 来源资料', sourceStepHelp: '保存原始文件与可追溯证据，不会直接覆盖配置。', candidateStep: '2. 来源候选', candidateStepHelp: '按版本化 FeatureBindings 抽取映射，审核前不生效。', featureStep: '3. 产品特征', featureStepHelp: '接受候选或保存人工值后，成为权威配置。',
    sourceEmpty: '尚无来源资料', sourceEmptyHelp: '可直接人工配置，也可上传图纸、技术协议、Excel 或图片抽取候选。', candidateEmptyHelp: '资料处理完成后，候选会出现在这里；接受后才写入对应产品特征。', confirmed: '已确认', sourceCount: '份资料', candidateCount: '个候选', drawingImportHelp: '从图纸识别结果导入带证据的候选配置值', configured: '已配置', cancel: '取消', syncFeatures: '同步产品特征', materialReviewHint: '完整观察值与审核问题由“图纸特性提取”统一管理，请在那里审核并交付物料特性。', observations: '观察值', characteristics: '物料特性', issues: '审核问题', readOnly: '当前项目已锁定，只能查看。'
  }
})

export function ProductConfiguration(props: ProductConfigurationProps) {
  const { detail, locale, busy, readOnly = false, onLinkDrawing, onRefreshDrawing, onStopSource, onRestartSource, onOpenSource, onOpenExecution, onOpenEvidence, onUploadSource, onReviewFact, onReviewFacts, onSave } = props
  const t = createRemoteI18n(COPY, locale).messages
  const features = React.useMemo(() => arrayObjects(detail['features']).sort((a, b) => numberValue(a['position']) - numberValue(b['position'])), [detail])
  const facts = React.useMemo(() => arrayObjects(detail['facts']), [detail])
  const baseline = React.useMemo(() => configurationFromFacts(features, facts), [features, facts])
  const baselineKey = React.useMemo(() => stableValue(baseline), [baseline])
  const [draft, setDraft] = React.useState<JsonObject>(baseline)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [uploadType, setUploadType] = React.useState('drawing')
  const [uploadFile, setUploadFile] = React.useState<File>()
  const [uploading, setUploading] = React.useState(false)

  React.useEffect(() => setDraft(baseline), [baselineKey])

  const required = features.filter((feature) => feature['required'] === true)
  const configuredRequired = required.filter((feature) => isConfigured(draft[stringValue(feature['key'])])).length
  const dirty = stableValue(draft) !== baselineKey
  const missingRequired = required.some((feature) => !isConfigured(draft[stringValue(feature['key'])]))
  const version = objectValue(detail['version'])
  const family = objectValue(detail['family'])
  const sources = arrayObjects(detail['sources'])
  const sourcesProcessing = sources.some((source) => stringValue(source['status']) === 'processing')
  const hasLiveExecution = sources.some((source) => {
    const material = objectValue(source['materialExtraction'])
    const state = sourceExecutionState(source, material)
    return state === 'queued' || state === 'running'
  })
  const [executionNow, setExecutionNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!hasLiveExecution) return
    setExecutionNow(Date.now())
    const timer = window.setInterval(() => setExecutionNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [hasLiveExecution])
  const confirmedFeatureCount = features.filter((feature) => isConfigured(baseline[stringValue(feature['key'])])).length
  const reviewFacts = facts.filter((fact) => {
    const status = stringValue(fact['status'])
    return status === 'candidate' || status === 'conflict'
  })
  const reviewCountByKey = new Map<string, number>()
  for (const fact of reviewFacts) {
    const key = stringValue(fact['key'])
    reviewCountByKey.set(key, (reviewCountByKey.get(key) ?? 0) + 1)
  }
  const batchReviewFacts = reviewFacts.filter((fact) =>
    stringValue(fact['status']) === 'candidate' && reviewCountByKey.get(stringValue(fact['key'])) === 1
  )

  const update = (key: string, value: JsonValue | undefined) => {
    if (readOnly) return
    setDraft((current) => {
      const next = { ...current }
      if (!isConfigured(value)) delete next[key]
      else next[key] = value
      return next
    })
  }

  return <div className="qq-config-stack">
    <Card className="qq-card qq-config-summary">
      <CardHeader className="qq-card-head">
        <CardTitle>{t.title}</CardTitle>
        <Badge variant="outline">{stringValue(family?.['code'])} · {stringValue(version?.['version'])}</Badge>
        <span className="qq-config-spacer"/>
        <Tooltip><TooltipTrigger asChild><Button size="sm" variant="outline" onClick={() => setUploadOpen(true)} disabled={busy || readOnly}><Icon icon={CloudUploadIcon} size={15}/>{t.upload}</Button></TooltipTrigger><TooltipContent>{readOnly ? t.readOnly : t.uploadDescription}</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button size="sm" variant="outline" onClick={onLinkDrawing} disabled={busy || readOnly}><Icon icon={Link02Icon} size={15}/>{t.link}</Button></TooltipTrigger><TooltipContent>{readOnly ? t.readOnly : t.drawingImportHelp}</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button size="sm" onClick={() => void onSave(draft)} disabled={busy || readOnly || !dirty || missingRequired}><Icon icon={SaveIcon} size={15}/>{t.save}</Button></TooltipTrigger><TooltipContent>{readOnly ? t.readOnly : missingRequired ? t.missingRequired : t.save}</TooltipContent></Tooltip>
      </CardHeader>
      <CardContent className="qq-config-overview">
        <div><span>{t.version}</span><strong>{stringValue(family?.['name']) || '—'} / {stringValue(version?.['version']) || '—'}</strong></div>
        <div><span>{t.completion}</span><strong>{configuredRequired}/{required.length}</strong></div>
        <div><span>{t.state}</span><strong className={dirty ? 'qq-warning-text' : ''}>{dirty ? t.dirty : t.saved}</strong></div>
        <p>{t.modelHint}</p>
      </CardContent>
    </Card>

    {missingRequired && dirty && <div className="qq-inline-warning"><Icon icon={Alert02Icon} size={15}/>{t.missingRequired}</div>}

    <Card className="qq-card qq-config-table-card">
      <CardHeader className="qq-card-head qq-config-section-head"><div><CardTitle>{t.feature}</CardTitle><span>{t.featureHelp}</span></div><Badge variant="outline">{confirmedFeatureCount}/{features.length} {t.confirmed}</Badge></CardHeader>
      <div className="qq-source-flow" role="list" aria-label={t.supportHelp}>
        <SourceFlowStep icon={<Icon icon={FileTextIcon} size={16}/>} title={t.sourceStep} description={t.sourceStepHelp} count={sources.length}/>
        <Icon icon={ArrowRight02Icon} className="qq-source-flow-arrow" size={16} aria-hidden="true"/>
        <SourceFlowStep icon={<Icon icon={FileSearchIcon} size={16}/>} title={t.candidateStep} description={t.candidateStepHelp} count={reviewFacts.length} alert={reviewFacts.some((fact) => stringValue(fact['status']) === 'conflict')}/>
        <Icon icon={ArrowRight02Icon} className="qq-source-flow-arrow" size={16} aria-hidden="true"/>
        <SourceFlowStep icon={<Icon icon={SlidersHorizontalIcon} size={16}/>} title={t.featureStep} description={t.featureStepHelp} count={confirmedFeatureCount}/>
      </div>
      {features.length === 0 ? <div className="qq-empty">{t.empty}</div> : <div className="qq-config-table-scroll"><Table variant="sm" className="qq-table qq-config-table">
        <TableHeader><TableRow><TableHead>{t.feature}</TableHead><TableHead>{t.input}</TableHead><TableHead>{t.source}</TableHead><TableHead>{t.state}</TableHead></TableRow></TableHeader>
        <TableBody>{features.map((feature) => {
          const key = stringValue(feature['key'])
          const featureFacts = facts.filter((fact) => stringValue(fact['key']) === key && stringValue(fact['status']) !== 'rejected')
          const conflict = featureFacts.some((fact) => stringValue(fact['status']) === 'conflict')
          const selectedFact = selectFact(featureFacts)
          return <TableRow key={stringValue(feature['id']) || key}>
            <TableCell className="qq-feature-cell">
              <strong>{stringValue(feature['name'])}</strong>
              <code>{key}</code>
              <span>{stringValue(feature['description'])}</span>
              <div><Badge variant={feature['required'] === true ? 'default' : 'outline'}>{feature['required'] === true ? t.required : t.optional}</Badge><Badge variant="secondary">{t.type}: {stringValue(feature['valueType'])}</Badge></div>
            </TableCell>
            <TableCell className="qq-config-control"><FeatureControl feature={feature} value={draft[key]} locale={locale} disabled={readOnly} onChange={(value) => update(key, value)}/></TableCell>
            <TableCell><span>{factSourceLabel(selectedFact, locale)}</span><div className="qq-muted qq-ellipsis">{stringValue(selectedFact?.['sourceReference'])}</div></TableCell>
            <TableCell>{conflict
              ? <Badge variant="destructive">{t.conflict}</Badge>
              : isConfigured(draft[key])
                ? <Badge variant="default"><Icon icon={CheckmarkCircle02Icon} size={12}/>{t.configured}</Badge>
                : <Badge variant="outline">{t.unset}</Badge>}
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table></div>}
    </Card>
    <Card className="qq-card qq-config-support-card">
      <CardHeader className="qq-card-head qq-config-section-head"><div><CardTitle>{t.supportTitle}</CardTitle><span>{t.supportHelp}</span></div><Badge variant={reviewFacts.some((fact) => stringValue(fact['status']) === 'conflict') ? 'destructive' : 'outline'}>{sources.length} {t.sourceCount} · {reviewFacts.length} {t.candidateCount}</Badge></CardHeader>
      <section className="qq-source-section" aria-labelledby="qq-source-documents-title">
        <div className="qq-source-section-head"><div><h3 id="qq-source-documents-title">{t.sources}</h3><p>{t.sourceStepHelp}</p></div><Badge variant="outline">{sources.length}</Badge></div>
        {sources.length === 0 ? <div className="qq-source-empty"><Icon icon={FileTextIcon} size={22}/><div><strong>{t.sourceEmpty}</strong><span>{t.sourceEmptyHelp}</span></div><Button size="sm" variant="outline" onClick={() => setUploadOpen(true)} disabled={busy || readOnly}><Icon icon={CloudUploadIcon} size={14}/>{t.upload}</Button></div> : <div className="qq-source-table-scroll"><Table variant="sm" className="qq-table qq-source-document-table"><TableHeader><TableRow><TableHead>{t.file}</TableHead><TableHead>{t.sourceType}</TableHead><TableHead>{t.state}</TableHead><TableHead>{t.evidence}</TableHead><TableHead>{t.actions}</TableHead></TableRow></TableHeader><TableBody>{sources.map((source) => {
        const drawingDocumentId = stringValue(source['drawingDocumentId'])
        const sourceId = stringValue(source['id'])
        const sourceType = stringValue(source['type'])
        const sourceStatus = stringValue(source['status'])
        const stopped = stringValue(source['errorCode']) === 'user_stopped'
        const material = objectValue(source['materialExtraction'])
        const executionState = sourceExecutionState(source, material)
        const executionDuration = formatExecutionDuration(source, material, executionState, executionNow)
        const executionStatus = executionStateLabel(executionState, locale)
        return <TableRow key={sourceId}><TableCell><strong>{stringValue(source['name'])}</strong>{material && <div className="qq-muted qq-wrap">{stringValue(material['categoryCode']) || '—'} · {t.observations} {numberValue(material['observationCount'])} · {t.characteristics} {numberValue(material['characteristicCount'])} · {t.issues} {numberValue(material['issueCount'])}</div>}</TableCell><TableCell>{sourceTypeLabel(sourceType, locale)}</TableCell><TableCell><Badge variant={sourceStatus === 'failed' ? 'destructive' : 'outline'}>{stopped ? t.stoppedSource : sourceStatusLabel(sourceStatus, locale)}</Badge>{material && <div className="qq-muted">{stringValue(material['status'])} · {stringValue(material['registryVersion'])}</div>}</TableCell><TableCell className="qq-wrap"><Button className="qq-evidence-link" size="sm" variant="link" disabled={busy} onClick={() => void onOpenSource(sourceId)}><Icon icon={ExternalLinkIcon} size={14}/>{t.openSource}</Button><div className="qq-muted"><code>{drawingDocumentId || stringValue(source['understoodFileId']) || '—'}</code></div><div className="qq-muted">{stopped ? t.stoppedSourceHelp : stringValue(source['errorMessage'])}</div>{material && <div className="qq-muted">{t.materialReviewHint}</div>}</TableCell><TableCell><div className="qq-row-actions qq-source-actions">{stringValue(material?.['conversationId']) && <Tooltip><TooltipTrigger asChild><Button className="qq-execution-button" data-execution-state={executionState} size="sm" variant="outline" disabled={busy} onClick={() => void onOpenExecution(source)}><ExecutionStateIcon state={executionState}/><span>{t.viewExecution}</span><span className="qq-execution-meta">{executionStatus} · {t.executionDuration} {executionDuration}</span></Button></TooltipTrigger><TooltipContent>{t.viewExecution} · {executionStatus} · {t.executionDuration} {executionDuration}</TooltipContent></Tooltip>}{drawingDocumentId && <Button size="sm" variant="outline" disabled={busy || readOnly} onClick={() => void onRefreshDrawing(sourceId)}><Icon icon={RefreshCwIcon} size={14}/>{t.syncFeatures}</Button>}{sourceType === 'image' && sourceStatus === 'processing' && <Button size="sm" variant="outline" disabled={busy || readOnly} onClick={() => void onStopSource(sourceId)}><Icon icon={SquareIcon} size={13}/>{t.stopSource}</Button>}{sourceType === 'image' && sourceStatus !== 'processing' && <Button size="sm" variant="outline" disabled={busy || readOnly} onClick={() => void onRestartSource(sourceId)}><Icon icon={RefreshCwIcon} size={14}/>{t.restartSource}</Button>}</div></TableCell></TableRow>
      })}</TableBody></Table></div>}
      </section>
      <section className="qq-source-section" aria-labelledby="qq-source-candidates-title">
        <div className="qq-source-section-head"><div><h3 id="qq-source-candidates-title">{t.candidates}</h3><p>{t.candidateStepHelp}</p></div><Badge variant={reviewFacts.some((fact) => stringValue(fact['status']) === 'conflict') ? 'destructive' : 'outline'}>{reviewFacts.length}</Badge><span className="qq-config-spacer"/>{batchReviewFacts.length > 1 && <Button size="sm" variant="outline" disabled={busy || readOnly} onClick={() => void onReviewFacts(batchReviewFacts)}><Icon icon={Tick02Icon} size={14}/>{t.acceptAll}</Button>}</div>
        {reviewFacts.length === 0 ? <div className="qq-source-empty">{sourcesProcessing ? <Icon icon={RefreshCwIcon} className="qq-spin" size={22}/> : <Icon icon={FileSearchIcon} size={22}/>}<div><strong>{sourcesProcessing ? t.processingCandidates : t.noCandidates}</strong><span>{sourcesProcessing ? t.candidateStepHelp : t.candidateEmptyHelp}</span></div></div> : <div className="qq-source-table-scroll"><Table variant="sm" className="qq-table qq-candidate-table"><TableHeader><TableRow><TableHead>{t.feature}</TableHead><TableHead>{t.value}</TableHead><TableHead>{t.source}</TableHead><TableHead>{t.evidence}</TableHead><TableHead>{t.actions}</TableHead></TableRow></TableHeader><TableBody>{reviewFacts.map((fact) => {
        const key = stringValue(fact['key'])
        const evidence = objectValue(fact['evidence'])
        const evidenceText = stringValue(evidence?.['evidenceText'])
        const canPreviewEvidence = Boolean(stringValue(evidence?.['documentId']))
        return <TableRow key={stringValue(fact['id'])}><TableCell><strong>{stringValue(features.find((feature) => stringValue(feature['key']) === key)?.['name']) || key}</strong><div className="qq-muted"><code>{key}</code></div></TableCell><TableCell>{displayValue(fact['value'])}<div><Badge variant={stringValue(fact['status']) === 'conflict' ? 'destructive' : 'outline'}>{factStatusLabel(stringValue(fact['status']), locale)}</Badge></div></TableCell><TableCell>{factSourceLabel(fact, locale)}<div className="qq-muted qq-ellipsis">{stringValue(fact['sourceReference'])}</div></TableCell><TableCell className="qq-wrap">{canPreviewEvidence ? <Tooltip><TooltipTrigger asChild><Button className="qq-evidence-link" size="sm" variant="link" disabled={busy} onClick={() => void onOpenEvidence(fact)}><Icon icon={FileSearchIcon} size={14}/><span>{evidenceText || t.openEvidence}</span><Icon icon={ExternalLinkIcon} size={12}/></Button></TooltipTrigger><TooltipContent>{t.openEvidence}</TooltipContent></Tooltip> : <span>{evidenceText || '—'}</span>}</TableCell><TableCell><div className="qq-row-actions"><Button size="sm" disabled={busy || readOnly} onClick={() => void onReviewFact(fact, 'accept')}><Icon icon={Tick02Icon} size={14}/>{t.accept}</Button><Button size="sm" variant="outline" disabled={busy || readOnly} onClick={() => void onReviewFact(fact, 'reject')}><Icon icon={Cancel01Icon} size={14}/>{t.reject}</Button><Button size="sm" variant="secondary" disabled={busy || readOnly || !isConfigured(draft[key])} onClick={() => void onReviewFact(fact, 'override', draft[key])}>{t.override}</Button></div></TableCell></TableRow>
      })}</TableBody></Table></div>}
      </section>
    </Card>
    <Dialog open={uploadOpen} onOpenChange={(open) => { if (open && readOnly) return; setUploadOpen(open); if (!open) setUploadFile(undefined) }}><DialogContent><DialogHeader><DialogTitle>{t.uploadTitle}</DialogTitle><DialogDescription>{t.uploadDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><div className="qq-field"><Label htmlFor="qq-source-type">{t.sourceType}</Label><Select value={uploadType} onValueChange={setUploadType} disabled={readOnly}><SelectTrigger id="qq-source-type"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="drawing">{t.drawing}</SelectItem><SelectItem value="technical_agreement">{t.agreement}</SelectItem><SelectItem value="excel">{t.excel}</SelectItem><SelectItem value="image">{t.image}</SelectItem><SelectItem value="other">{t.other}</SelectItem></SelectContent></Select></div><div className="qq-field"><Label htmlFor="qq-source-file">{t.file}</Label><Input id="qq-source-file" type="file" disabled={readOnly} onChange={(event) => setUploadFile(event.target.files?.[0])}/></div></div><DialogFooter><Button variant="outline" onClick={() => setUploadOpen(false)}>{t.cancel}</Button><Button disabled={!uploadFile || uploading || busy || readOnly} onClick={async () => {
      if (!uploadFile) return
      setUploading(true)
      try {
        await onUploadSource(uploadFile, uploadType)
        setUploadOpen(false)
        setUploadFile(undefined)
      } finally {
        setUploading(false)
      }
    }}><Icon icon={CloudUploadIcon} size={15}/>{uploading ? t.uploading : t.upload}</Button></DialogFooter></DialogContent></Dialog>
  </div>
}

type SourceExecutionState = 'queued' | 'running' | 'succeeded' | 'failed' | 'stopped' | 'unknown'

const EXECUTION_STATUS_LABELS: Readonly<Record<Locale, Readonly<Record<SourceExecutionState, string>>>> = {
  'en-US': { queued: 'Queued', running: 'Running', succeeded: 'Completed', failed: 'Failed', stopped: 'Stopped', unknown: 'Unknown' },
  'zh-Hans': { queued: '排队中', running: '运行中', succeeded: '已完成', failed: '执行失败', stopped: '已停止', unknown: '状态未知' }
}

function sourceExecutionState(source: JsonObject, material: JsonObject | undefined): SourceExecutionState {
  if (stringValue(source['errorCode']) === 'user_stopped') return 'stopped'
  const status = stringValue(material?.['status'])
  if (status === 'uploaded' || status === 'queued') return 'queued'
  if (status === 'classifying' || status === 'extracting' || status === 'finalizing') return 'running'
  if (status === 'validated' || status === 'needs_review' || status === 'skipped') return 'succeeded'
  if (status === 'failed' || status === 'unsupported') return 'failed'
  if (status === 'superseded') return 'stopped'
  return stringValue(source['status']) === 'processing' ? 'running' : 'unknown'
}

function executionStateLabel(state: SourceExecutionState, locale: Locale): string {
  return EXECUTION_STATUS_LABELS[locale][state]
}

function formatExecutionDuration(
  source: JsonObject,
  material: JsonObject | undefined,
  state: SourceExecutionState,
  now: number
): string {
  const startedAt = timestampValue(material?.['startedAt']) ?? timestampValue(source['createdAt'])
  if (startedAt === undefined) return '—'
  const terminal = state === 'succeeded' || state === 'failed' || state === 'stopped'
  const completedAt = timestampValue(material?.['completedAt'])
    ?? (terminal ? timestampValue(source['updatedAt']) : undefined)
  const elapsedSeconds = Math.max(0, Math.floor(((completedAt ?? now) - startedAt) / 1_000))
  const hours = Math.floor(elapsedSeconds / 3_600)
  const minutes = Math.floor((elapsedSeconds % 3_600) / 60)
  const seconds = elapsedSeconds % 60
  return hours > 0
    ? [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
    : [minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
}

function timestampValue(value: JsonValue | undefined): number | undefined {
  const timestamp = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isFinite(timestamp) ? timestamp : undefined
}

function ExecutionStateIcon({ state }: { state: SourceExecutionState }) {
  if (state === 'queued') return <Icon icon={Clock01Icon} size={14} aria-hidden="true"/>
  if (state === 'running') return <Icon icon={Loading02Icon} className="qq-spin" size={14} aria-hidden="true"/>
  if (state === 'succeeded') return <Icon icon={CheckmarkCircle02Icon} size={14} aria-hidden="true"/>
  if (state === 'failed') return <Icon icon={CancelCircleIcon} size={14} aria-hidden="true"/>
  if (state === 'stopped') return <Icon icon={StopCircleIcon} size={14} aria-hidden="true"/>
  return <Icon icon={MessageSquareTextIcon} size={14} aria-hidden="true"/>
}

function SourceFlowStep({ icon, title, description, count, alert = false }: { icon: React.ReactNode; title: string; description: string; count: number; alert?: boolean }) {
  return <div className="qq-source-flow-step" role="listitem" data-alert={alert || undefined}>
    <span className="qq-source-flow-icon">{icon}</span>
    <div><strong>{title}</strong><span>{description}</span></div>
    <Badge variant={alert ? 'destructive' : 'outline'}>{count}</Badge>
  </div>
}

function FeatureControl({ feature, value, locale, disabled = false, onChange }: { feature: JsonObject; value: JsonValue | undefined; locale: Locale; disabled?: boolean; onChange: (value: JsonValue | undefined) => void }) {
  const t = createRemoteI18n(COPY, locale).messages
  const key = stringValue(feature['key'])
  const type = stringValue(feature['valueType'])
  const options = arrayObjects(feature['options']).filter((option) => option['active'] !== false)
  if (type === 'enum') {
    const selected = isConfigured(value) ? stableValue(value) : '__unset__'
    return <Select value={selected} disabled={disabled} onValueChange={(token) => onChange(token === '__unset__' ? undefined : optionValue(options, token))}>
      <SelectTrigger aria-label={stringValue(feature['name'])}><SelectValue placeholder={t.choose}/></SelectTrigger>
      <SelectContent><SelectItem value="__unset__">{t.unset}</SelectItem>{options.map((option) => <SelectItem key={stringValue(option['id']) || stringValue(option['code'])} value={stableValue(option['value'])}>{stringValue(option['label'])}</SelectItem>)}</SelectContent>
    </Select>
  }
  if (type === 'boolean') {
    const selected = typeof value === 'boolean' ? String(value) : '__unset__'
    return <Select value={selected} disabled={disabled} onValueChange={(token) => onChange(token === '__unset__' ? undefined : token === 'true')}>
      <SelectTrigger aria-label={stringValue(feature['name'])}><SelectValue/></SelectTrigger>
      <SelectContent><SelectItem value="__unset__">{t.unset}</SelectItem><SelectItem value="true">{t.yes}</SelectItem><SelectItem value="false">{t.no}</SelectItem></SelectContent>
    </Select>
  }
  if (type === 'multi_enum') {
    const selected = Array.isArray(value) ? value.map(String) : []
    return <div className="qq-option-grid">{options.map((option) => {
      const optionString = String(option['value'] ?? '')
      const checked = selected.includes(optionString)
      return <div className="qq-checkbox-field" key={stringValue(option['id']) || stringValue(option['code'])}><Checkbox id={`${key}-${stringValue(option['code'])}`} checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true ? [...selected, optionString] : selected.filter((item) => item !== optionString))}/><Label htmlFor={`${key}-${stringValue(option['code'])}`}>{stringValue(option['label'])}</Label></div>
    })}</div>
  }
  if (type === 'number') return <Input type="number" step="any" disabled={disabled} value={typeof value === 'number' ? String(value) : ''} onChange={(event) => onChange(event.target.value === '' ? undefined : Number(event.target.value))}/>
  return <Input value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={(event) => onChange(event.target.value || undefined)}/>
}

function configurationFromFacts(features: JsonObject[], facts: JsonObject[]): JsonObject {
  const configuration: JsonObject = {}
  for (const feature of features) {
    const key = stringValue(feature['key'])
    const fact = selectFact(facts.filter((item) =>
      stringValue(item['key']) === key && stringValue(item['status']) === 'confirmed'
    ))
    if (fact && isConfigured(fact['value'])) configuration[key] = fact['value']
  }
  return configuration
}

function selectFact(facts: JsonObject[]): JsonObject | undefined {
  return facts.find((fact) => stringValue(fact['sourceType']) === 'manual' && stringValue(fact['status']) === 'confirmed')
    ?? facts.find((fact) => stringValue(fact['status']) === 'confirmed')
    ?? facts.find((fact) => stringValue(fact['status']) === 'conflict')
    ?? facts[0]
}

const SOURCE_LABELS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'en-US': { manual: 'manual', project_copy: 'inherited from project', drawing: 'drawing', image: 'image recognition', technical_agreement: 'technical agreement', excel: 'Excel', default_rule: 'default rule', derived_rule: 'derived rule' },
  'zh-Hans': { manual: '人工配置', project_copy: '继承自项目', drawing: '图纸识别', image: '图片识别', technical_agreement: '技术协议', excel: 'Excel', default_rule: '默认规则', derived_rule: '派生规则' }
}
const SOURCE_TYPE_LABELS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'en-US': { drawing: 'drawing', technical_agreement: 'technical agreement', excel: 'Excel', image: 'image', other: 'other' },
  'zh-Hans': { drawing: '图纸', technical_agreement: '技术协议', excel: 'Excel', image: '图片', other: '其他' }
}
const SOURCE_STATUS_LABELS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'en-US': { linked: 'linked', processing: 'processing', ready: 'ready', failed: 'failed' },
  'zh-Hans': { linked: '已关联', processing: '处理中', ready: '可审核', failed: '处理失败' }
}
const FACT_STATUS_LABELS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'en-US': { candidate: 'candidate', conflict: 'conflict', confirmed: 'confirmed', rejected: 'rejected' },
  'zh-Hans': { candidate: '待审核', conflict: '存在冲突', confirmed: '已确认', rejected: '已拒绝' }
}
const SOURCE_FALLBACK: Readonly<Record<Locale, (value: string) => string>> = {
  'en-US': (value) => value ? value.replaceAll('_', ' ') : '—',
  'zh-Hans': () => '—'
}

function optionValue(options: JsonObject[], token: string): JsonValue | undefined { return options.find((option) => stableValue(option['value']) === token)?.['value'] }
function sourceLabel(value: string, locale: Locale): string {
  return SOURCE_LABELS[locale][value] ?? SOURCE_FALLBACK[locale](value)
}
function factSourceLabel(fact: JsonObject | undefined, locale: Locale): string {
  if (!fact) return '—'
  const sourceReferenceType = stringValue(fact['sourceReference']).split(':')[0]
  if (['drawing', 'technical_agreement', 'excel', 'image', 'other'].includes(sourceReferenceType)) {
    return sourceTypeLabel(sourceReferenceType, locale)
  }
  return sourceLabel(stringValue(fact['sourceType']), locale)
}
function sourceTypeLabel(value: string, locale: Locale): string {
  return SOURCE_TYPE_LABELS[locale][value] ?? value.replaceAll('_', ' ')
}
function sourceStatusLabel(value: string, locale: Locale): string {
  return SOURCE_STATUS_LABELS[locale][value] ?? value.replaceAll('_', ' ')
}
function factStatusLabel(value: string, locale: Locale): string {
  return FACT_STATUS_LABELS[locale][value] ?? value.replaceAll('_', ' ')
}
function displayValue(value: JsonValue | undefined): string { return Array.isArray(value) ? value.map(String).join(', ') : value === null || value === undefined ? '—' : String(value) }
function isConfigured(value: JsonValue | undefined): boolean { return value !== undefined && value !== null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && value.length === 0) }
function stableValue(value: JsonValue | undefined): string { return JSON.stringify(canonical(value)) }
function canonical(value: JsonValue | undefined): JsonValue | undefined { if (Array.isArray(value)) return value.map(canonical) as JsonValue[]; if (isObject(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) as JsonObject; return value }
function isObject(value: unknown): value is JsonObject { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
