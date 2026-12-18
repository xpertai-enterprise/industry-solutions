import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  CheckmarkCircle02Icon,
  CloudUploadIcon,
  DatabaseIcon,
  Loading02Icon,
  RefreshCwIcon,
  ScanSearchIcon,
  ShieldAlertIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
const REQUEST_TIMEOUT_MS = 30_000

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }
interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  locale?: string
  theme?: JsonValue
}
interface Pending {
  resolve: (message: HostMessage) => void
  reject: (error: Error) => void
  timeoutId: number
}

const HOST_THEME_TOKEN_MAP = {
  fontFamily: '--xui-font-family',
  colorBackground: '--xui-color-background',
  colorForeground: '--xui-color-foreground',
  colorCard: '--xui-color-card',
  colorCardForeground: '--xui-color-card-foreground',
  colorPopover: '--xui-color-popover',
  colorPopoverForeground: '--xui-color-popover-foreground',
  colorMuted: '--xui-color-muted',
  colorMutedForeground: '--xui-color-muted-foreground',
  colorBorder: '--xui-color-border',
  colorInput: '--xui-color-input',
  colorPrimary: '--xui-color-primary',
  colorPrimaryForeground: '--xui-color-primary-foreground',
  colorSecondary: '--xui-color-secondary',
  colorSecondaryForeground: '--xui-color-secondary-foreground',
  colorAccent: '--xui-color-accent',
  colorAccentForeground: '--xui-color-accent-foreground',
  colorRing: '--xui-color-ring',
  colorDestructive: '--xui-color-destructive',
  colorSuccess: '--xui-color-success',
  colorWarning: '--xui-color-warning',
  colorInfo: '--xui-color-info',
  radiusSm: '--xui-radius-sm',
  radiusMd: '--xui-radius-md',
  radiusLg: '--xui-radius-lg',
  fontSizeXs: '--xui-font-size-xs',
  fontSizeSm: '--xui-font-size-sm',
  fontSizeMd: '--xui-font-size-md',
  fontSizeLg: '--xui-font-size-lg',
  fontSizeControl: '--xui-font-size-control',
  fontSizeButton: '--xui-font-size-button',
  fontSizeTable: '--xui-font-size-table',
  controlHeight: '--xui-control-height',
  buttonHeight: '--xui-button-height',
  buttonHeightSm: '--xui-button-height-sm'
} as const

let instanceId: string | null = null
let sequence = 0
let initialize: (() => void) | undefined
const pending = new Map<string, Pending>()

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    document.documentElement.lang = typeof message.locale === 'string' ? message.locale : 'zh-Hans'
    applyHostTheme(message.theme)
    initialize?.()
    post('resize', { height: Math.max(document.body.scrollHeight, 720), viewportBound: true })
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const pendingRequest = pending.get(message.requestId)
  if (!pendingRequest) return
  window.clearTimeout(pendingRequest.timeoutId)
  pending.delete(message.requestId)
  if (message.type === 'error') pendingRequest.reject(new Error(message.message ?? 'Remote request failed'))
  else pendingRequest.resolve(message)
})

function post(type: string, body: JsonObject = {}): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*')
}

function request(type: string, body: JsonObject): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('请求超时，请检查平台连接后重试。'))
    }, REQUEST_TIMEOUT_MS)
    pending.set(requestId, { resolve, reject, timeoutId })
    post(type, { requestId, ...body })
  })
}

function App(): React.ReactElement {
  const [ready, setReady] = React.useState(false)
  const [data, setData] = React.useState<JsonObject>()
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await request('requestData', { query: {} })
      const root = responseRoot(response)
      setData(objectValue(root['item']))
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    initialize = () => setReady(true)
    post('ready')
    return () => { initialize = undefined }
  }, [])
  React.useEffect(() => { if (ready) void load() }, [ready, load])

  async function reviewMappings(record: JsonObject) {
    const proposals = objectArray(record['proposals'])
    const reviewRequired = proposals.filter((item) => stringValue(item['status']) === 'review_required')
    if (!reviewRequired.length) return
    await executeGovernanceAction('resolve_field_mappings', {
      sourceRecordId: stringValue(record['id']),
      baseRevision: numberValue(record['revision']),
      decisionsJson: JSON.stringify(reviewRequired.map((proposal) => ({
        sourceField: stringValue(proposal['sourceField']),
        accept: true
      })))
    }, '字段映射建议已接受，仍需发布来源身份映射。')
  }

  async function publishSource(record: JsonObject, identityTarget?: string) {
    const canonicalMaterialId = identityTarget && identityTarget !== '__new__' ? identityTarget : undefined
    const createDistinct = identityTarget === '__new__'
    await executeGovernanceAction('approve_source_record', {
      sourceRecordId: stringValue(record['id']),
      baseRevision: numberValue(record['revision']),
      ...(canonicalMaterialId ? { canonicalMaterialId } : {}),
      ...(createDistinct ? { allowMaterialNoCollision: true } : {})
    }, canonicalMaterialId
      ? '来源记录已归并到选定的 Canonical Material。'
      : createDistinct
        ? '来源记录已确认为同号异物，并创建独立 Canonical Material。'
        : '来源记录已发布为新的 Canonical Material。')
  }

  async function reviewOntologyProposal(proposal: JsonObject, accept: boolean) {
    await executeGovernanceAction('review_ontology_proposal', {
      proposalId: stringValue(proposal['id']),
      baseRevision: numberValue(proposal['revision']),
      accept
    }, accept ? '本体提议已接受到下一发布版本待办。' : '本体提议已拒绝。')
  }

  async function executeGovernanceAction(actionKey: string, input: JsonObject, successMessage: string) {
    setLoading(true)
    setError('')
    try {
      const response = await request('executeAction', { actionKey, input })
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(readMessage(result['message']) || '治理操作失败')
      post('notify', { level: 'success', message: successMessage })
      await load()
    } catch (cause) {
      setError(errorText(cause))
      setLoading(false)
    }
  }

  const ontology = objectValue(data?.['ontology'])
  const indexSummary = objectValue(data?.['indexSummary'])
  const ontologyProposals = objectArray(data?.['ontologyProposals'])
  const importReviews = objectArray(data?.['importReviews'])
  const pendingSourceRecords = importReviews.reduce(
    (total, batch) => total + objectArray(batch['records']).length,
    0
  )

  return <main className="min-h-screen bg-background p-3 text-foreground">
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3">
      <header className="flex flex-col gap-3 border-b pb-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <Badge variant="outline" className="gap-1.5">
            <Icon icon={DatabaseIcon} className="size-3.5" aria-hidden="true" />
            企业物料治理中台
          </Badge>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">企业物料主数据与本体治理</h1>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">
              统一图纸、ERP、SAP、PLM 与 Excel 来源物料，审核标准化结果和 Canonical 身份，不处理报价价格决策。
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" disabled={loading} onClick={() => void executeGovernanceAction(
            'sync_material_ontology_to_uose',
            { confirm: true },
            '物料本体定义与 Canonical 实例投影任务已入队。'
          )}>
            {loading ? <Icon icon={Loading02Icon} className="animate-spin" /> : <Icon icon={CloudUploadIcon} />}
            发布本体空间读模型
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void executeGovernanceAction(
            'reindex_canonical_materials',
            { confirm: true },
            'Canonical Material 三视图向量索引重建任务已入队。'
          )}>
            <Icon icon={ScanSearchIcon} />重建向量索引
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
            <Icon icon={RefreshCwIcon} className={loading ? 'animate-spin' : ''} />刷新
          </Button>
        </div>
      </header>

      {error && <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">
        <Icon icon={ShieldAlertIcon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </div>}

      {!data && loading ? <LoadingOverview /> : <>
        <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5" aria-label="物料治理概览">
          <Metric label="本体版本" value={stringValue(ontology?.['version']) || '未发布'} hint="当前发布版本" />
          <Metric label="待标准化记录" value={String(pendingSourceRecords)} hint="来源记录与图纸物料" />
          <Metric label="待治理批次" value={String(importReviews.length)} hint="来源 Staging" />
          <Metric label="本体变更提议" value={String(ontologyProposals.length)} hint="等待版本治理" />
          <Metric
            label="向量视图"
            value={`${numberValue(indexSummary?.['indexed'])}/${numberValue(indexSummary?.['expectedViews'])}`}
            hint={indexStatusHint(indexSummary)}
          />
        </section>

        <OntologyProposalSection
          proposals={ontologyProposals}
          loading={loading}
          onReview={reviewOntologyProposal}
        />

        <SourceGovernanceSection
          batches={importReviews}
          loading={loading}
          onReviewMappings={reviewMappings}
          onPublishSource={publishSource}
        />
      </>}
    </div>
  </main>
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <Card className="gap-0 rounded-lg py-0 shadow-none">
    <CardContent className="p-3">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>
    </CardContent>
  </Card>
}

function LoadingOverview() {
  return <div className="space-y-3" aria-label="正在加载物料治理数据">
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {[0, 1, 2, 3, 4].map((item) => <Card className="gap-0 rounded-lg py-0 shadow-none" key={item}>
        <CardContent className="space-y-2 p-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-3 w-32" />
        </CardContent>
      </Card>)}
    </div>
    <Skeleton className="h-44 w-full rounded-lg" />
    <Skeleton className="h-56 w-full rounded-lg" />
  </div>
}

function OntologyProposalSection({
  proposals,
  loading,
  onReview
}: {
  proposals: JsonObject[]
  loading: boolean
  onReview: (proposal: JsonObject, accept: boolean) => Promise<void>
}) {
  return <Card className="gap-0 rounded-lg py-0 shadow-none">
    <CardHeader className="flex grid-cols-none flex-row items-start gap-2 border-b px-4 py-3">
      <Icon icon={ShieldAlertIcon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="space-y-0.5">
        <CardTitle className="text-sm">本体变更提议</CardTitle>
        <p className="text-xs leading-5 text-muted-foreground">
          未知字段只形成提议；接受后仍需由管理员更新 Manifest 并发布新本体版本。
        </p>
      </div>
    </CardHeader>
    <CardContent className="p-0">
      {!proposals.length ? <Empty text="当前没有待审核的本体变更提议。" /> : <Table variant="sm">
        <TableHeader>
          <TableRow className="bg-muted/50">
            <TableHead>类型</TableHead>
            <TableHead>建议代码</TableHead>
            <TableHead>基础版本</TableHead>
            <TableHead className="min-w-72">提议内容</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{proposals.map((proposal, index) => <TableRow key={stringValue(proposal['id']) || index}>
          <TableCell><Badge variant="secondary">{stringValue(proposal['proposalType']) || 'unknown'}</Badge></TableCell>
          <TableCell><code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{stringValue(proposal['proposedCode']) || '—'}</code></TableCell>
          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
            {stringValue(proposal['baseOntologyVersion']) || '—'} · R{numberValue(proposal['revision'])}
          </TableCell>
          <TableCell className="max-w-xl text-xs leading-5">{displayValue(proposal['payload'])}</TableCell>
          <TableCell>
            <div className="flex justify-end gap-1.5">
              <Button size="xs" variant="outline" disabled={loading} onClick={() => void onReview(proposal, false)}>拒绝</Button>
              <Button size="xs" disabled={loading} onClick={() => void onReview(proposal, true)}>接受到版本待办</Button>
            </div>
          </TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </CardContent>
  </Card>
}

function SourceGovernanceSection({
  batches,
  loading,
  onReviewMappings,
  onPublishSource
}: {
  batches: JsonObject[]
  loading: boolean
  onReviewMappings: (record: JsonObject) => Promise<void>
  onPublishSource: (record: JsonObject, identityTarget?: string) => Promise<void>
}) {
  return <Card className="gap-0 rounded-lg py-0 shadow-none">
    <CardHeader className="flex grid-cols-none flex-row items-start gap-2 border-b px-4 py-3">
      <Icon icon={DatabaseIcon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="space-y-0.5">
        <CardTitle className="text-sm">来源数据治理</CardTitle>
        <p className="text-xs leading-5 text-muted-foreground">
          原始数据保持不可变，字段映射与 Canonical 归并通过明确的人工动作审核。
        </p>
      </div>
    </CardHeader>
    <CardContent className="p-3">
      {!batches.length ? <Empty text="当前没有待治理的导入批次。" /> : <div className="grid gap-3 xl:grid-cols-2">
        {batches.map((batch, index) => <SourceBatch
          batch={batch}
          loading={loading}
          onReviewMappings={onReviewMappings}
          onPublishSource={onPublishSource}
          key={stringValue(batch['id']) || index}
        />)}
      </div>}
    </CardContent>
  </Card>
}

function SourceBatch({
  batch,
  loading,
  onReviewMappings,
  onPublishSource
}: {
  batch: JsonObject
  loading: boolean
  onReviewMappings: (record: JsonObject) => Promise<void>
  onPublishSource: (record: JsonObject, identityTarget?: string) => Promise<void>
}) {
  const records = objectArray(batch['records'])
  return <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-none">
    <CardHeader className="flex grid-cols-none flex-row items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2.5">
      <div className="min-w-0">
        <CardTitle className="truncate text-xs">{stringValue(batch['sourceKind']) || 'unknown'} · {stringValue(batch['id'])}</CardTitle>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{records.length} 条来源记录</p>
      </div>
      <Badge variant="outline">{stringValue(batch['status']) || 'unknown'}</Badge>
    </CardHeader>
    <CardContent className="space-y-2 p-2">
      {records.map((record, index) => <SourceRecord
        record={record}
        loading={loading}
        onReviewMappings={onReviewMappings}
        onPublishSource={onPublishSource}
        key={stringValue(record['id']) || index}
      />)}
    </CardContent>
  </Card>
}

function SourceRecord({
  record,
  loading,
  onReviewMappings,
  onPublishSource
}: {
  record: JsonObject
  loading: boolean
  onReviewMappings: (record: JsonObject) => Promise<void>
  onPublishSource: (record: JsonObject, identityTarget?: string) => Promise<void>
}) {
  const proposals = objectArray(record['proposals'])
  const fields = objectArray(record['fields'])
  const fieldByName = new Map(fields.map((item) => [stringValue(item['field']), item['sample']]))
  const pendingCount = proposals.filter((item) => stringValue(item['status']) === 'review_required').length
  const canPublish = pendingCount === 0 && stringValue(record['mappingStatus']) !== 'mapped'
  const identityCandidates = objectArray(record['identityCandidates'])

  return <Card className="gap-0 rounded-md py-0 shadow-none">
    <CardHeader className="flex grid-cols-none flex-row items-start justify-between gap-2 border-b px-3 py-2.5">
      <div className="min-w-0">
        <CardTitle className="truncate text-xs">{stringValue(record['externalKey']) || '—'}</CardTitle>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {stringValue(record['sourceObject']) || '—'} · R{numberValue(record['revision'])} · {stringValue(record['mappingStatus']) || 'unknown'}
        </p>
      </div>
      <Badge variant={pendingCount > 0 ? 'secondary' : 'outline'}>{pendingCount} 待映射</Badge>
    </CardHeader>
    <CardContent className="space-y-2.5 p-2.5">
      {proposals.length > 0 && <div className="overflow-hidden rounded-md border">
        <Table variant="sm">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>来源字段</TableHead>
              <TableHead>标准目标</TableHead>
              <TableHead>样例值</TableHead>
              <TableHead className="text-right">置信度</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{proposals.slice(0, 12).map((proposal, index) => <TableRow key={`${stringValue(proposal['sourceField'])}:${index}`}>
            <TableCell><code className="font-mono text-[11px]">{stringValue(proposal['sourceField']) || '—'}</code></TableCell>
            <TableCell className="text-xs">
              {stringValue(proposal['targetKind'])}:{stringValue(proposal['targetCode'])}
              <div className="mt-0.5 text-[11px] text-muted-foreground">{stringValue(proposal['status'])}</div>
            </TableCell>
            <TableCell className="max-w-44 truncate text-xs">{displayValue(fieldByName.get(stringValue(proposal['sourceField'])))}</TableCell>
            <TableCell className="text-right text-xs tabular-nums">{percent(proposal['confidence'])}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>}

      {pendingCount > 0 && <Button size="xs" disabled={loading} onClick={() => void onReviewMappings(record)}>
        <Icon icon={CheckmarkCircle02Icon} />接受全部待审建议
      </Button>}

      {canPublish && <IdentityDecision
        record={record}
        candidates={identityCandidates}
        loading={loading}
        onPublishSource={onPublishSource}
      />}
    </CardContent>
  </Card>
}

function IdentityDecision({
  record,
  candidates,
  loading,
  onPublishSource
}: {
  record: JsonObject
  candidates: JsonObject[]
  loading: boolean
  onPublishSource: (record: JsonObject, identityTarget?: string) => Promise<void>
}) {
  return <div className="rounded-md border bg-muted/20 p-2.5">
    {candidates.length > 0 ? <div className="space-y-2">
      <div>
        <div className="text-xs font-medium">检测到相同物料号，请明确身份决策</div>
        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">物料号相同不会自动归并；“同号异物”必须由治理人员显式确认。</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {candidates.map((candidate, index) => <Button
          size="xs"
          variant="outline"
          disabled={loading}
          key={stringValue(candidate['id']) || index}
          onClick={() => void onPublishSource(record, stringValue(candidate['id']))}
        >
          <Icon icon={DatabaseIcon} />归并到 {stringValue(candidate['materialNo'])} · {stringValue(candidate['materialName']) || '未命名'} · R{numberValue(candidate['canonicalRevision'])}
        </Button>)}
        <Button size="xs" variant="outline" disabled={loading} onClick={() => void onPublishSource(record, '__new__')}>
          确认为同号异物并新建
        </Button>
      </div>
    </div> : <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] text-muted-foreground">未发现相同物料号，可创建新的 Canonical Material。</p>
      <Button size="xs" disabled={loading} onClick={() => void onPublishSource(record)}>
        <Icon icon={DatabaseIcon} />创建 Canonical Material
      </Button>
    </div>}
  </div>
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-md border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">{text}</div>
}

function applyHostTheme(theme: JsonValue | undefined): void {
  const object = objectValue(theme)
  const mode = typeof theme === 'string' ? theme : stringValue(object?.['mode'])
  const dark = mode === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'

  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (remoteUi && typeof remoteUi === 'object') {
    const applyTheme = Reflect.get(remoteUi, 'applyTheme')
    if (typeof applyTheme === 'function') Reflect.apply(applyTheme, remoteUi, [theme])
  }

  const tokens = objectValue(object?.['tokens'])
  if (tokens) {
    Object.entries(HOST_THEME_TOKEN_MAP).forEach(([token, cssVariable]) => {
      const value = tokens[token]
      if (typeof value === 'string' && value.trim()) {
        document.documentElement.style.setProperty(cssVariable, value.trim())
      }
    })
  }
  installShadcnThemeVars({ density: 'compact' })
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function objectArray(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' ? value : 0 }
function percent(value: JsonValue | undefined): string { return `${Math.round(numberValue(value) * 100)}%` }
function indexStatusHint(summary: JsonObject | undefined): string {
  const failed = numberValue(summary?.['failed'])
  const notConfigured = numberValue(summary?.['notConfigured'])
  const pending = numberValue(summary?.['pending'])
  if (failed > 0) return `${failed} 个视图失败`
  if (notConfigured > 0) return `${notConfigured} 个视图未配置`
  if (pending > 0) return `${pending} 个视图处理中`
  return 'Canonical Material 三视图'
}
function errorText(value: unknown): string { return value instanceof Error ? value.message : '操作失败' }
function responseRoot(message: HostMessage): JsonObject { return objectValue(message['data']) ?? objectValue(message['result']) ?? message }
function readMessage(value: JsonValue | undefined): string {
  return stringValue(value) || stringValue(objectValue(value)?.['zh_Hans']) || stringValue(objectValue(value)?.['en_US'])
}
function displayValue(value: JsonValue | undefined): string {
  return value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
}

createRoot(document.getElementById('root')!).render(<App />)
