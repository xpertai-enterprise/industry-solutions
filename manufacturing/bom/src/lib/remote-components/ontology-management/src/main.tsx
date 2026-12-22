import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  CloudUploadIcon,
  DatabaseIcon,
  Download01Icon,
  FileCodeIcon,
  Loading02Icon,
  RefreshCwIcon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'
import { downloadTextArtifact } from '../../text-artifact-download'
import {
  createRemoteI18n,
  defineRemoteMessages,
  normalizeRemoteLocale,
  pickLocalizedText,
  type RemoteLocale
} from '../../i18n'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
const REQUEST_TIMEOUT_MS = 30_000
type Locale = RemoteLocale
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }
type BridgeValue = JsonValue | ArrayBuffer | BridgeObject | BridgeValue[]
interface BridgeObject { [key: string]: BridgeValue | undefined }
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

let instanceId: string | null = null
let sequence = 0
const pending = new Map<string, Pending>()
let initialize: ((locale: Locale) => void) | undefined

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeRemoteLocale(message.locale)
    document.documentElement.lang = locale
    applyTheme(message.theme)
    initialize?.(locale)
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const request = pending.get(message.requestId)
  if (!request) return
  window.clearTimeout(request.timeoutId)
  pending.delete(message.requestId)
  if (message.type === 'error') request.reject(new Error(message.message ?? 'Remote request failed'))
  else request.resolve(message)
})

function post(type: string, body: BridgeObject = {}): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*')
}

function request(type: string, body: BridgeObject): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('Request timed out. Check the Data Xpert connection and try again.'))
    }, REQUEST_TIMEOUT_MS)
    pending.set(requestId, { resolve, reject, timeoutId })
    post(type, { requestId, ...body })
  })
}

function requestData(): Promise<HostMessage> {
  return request('requestData', { query: {} })
}

function executeAction(actionKey: string, input: JsonObject = {}): Promise<HostMessage> {
  return request('executeAction', { actionKey, input })
}

function invokeClientCommand(commandKey: string, payload: JsonObject): Promise<HostMessage> {
  return request('invokeClientCommand', { commandKey, payload })
}

const MESSAGES = defineRemoteMessages({
  'en-US': {
    title: 'BOM Ontology Management',
    subtitle: 'Govern one reusable ontology definition for every BOM quotation project.',
    refresh: 'Refresh',
    import: 'Import to Data Xpert',
    sync: 'Sync to Data Xpert',
    current: 'Up to date',
    missing: 'Not imported',
    draft: 'Draft only',
    outdated: 'Update available',
    publishing: 'Publishing',
    failed: 'Publish failed',
    unconfigured: 'Data Xpert not configured',
    resourceId: 'Resource ID',
    semanticVersion: 'Template version',
    currentVersion: 'Published version',
    baseIri: 'Base IRI',
    entityTypes: 'Entity types',
    relationTypes: 'Relation types',
    actionTypes: 'Action types',
    definitionTitle: 'Reusable semantic definition',
    definitionDescription: 'Only entity types and relation types are imported here. Quotation project instances are published as replaceable project partitions in one organization dataset, while authoritative data and evidence stay in the BOM plugin.',
    apiTitle: 'Data Xpert publication',
    apiDescription: 'The action uses the current organization and your login token to create or update the draft, validate it, and publish the pinned semantic version.',
    downloadTitle: 'Portable templates',
    downloadDescription: 'Download the same definition as RDF/XML or Turtle for audit, review, and migration.',
    owl: 'Download OWL',
    turtle: 'Download Turtle',
    confirmTitle: 'Replace the current BOM ontology draft?',
    confirmDescription: 'The current organization already has this definition. Syncing will replace its unpublished draft, validate it, and publish the template version. Published historical versions are preserved.',
    cancel: 'Cancel',
    confirm: 'Replace and publish',
    refreshed: 'BOM ontology status refreshed',
    downloaded: 'Ontology template downloaded',
    imported: 'BOM ontology imported and published to Data Xpert',
    alreadyCurrent: 'BOM ontology is already up to date',
    error: 'Operation failed',
    organizationGuard: 'All API calls are scoped to the organization currently selected in Xpert.'
  },
  'zh-Hans': {
    title: 'BOM 本体管理',
    subtitle: '为所有 BOM 报价项目治理一套可复用的统一语义定义。',
    refresh: '刷新',
    import: '导入到 Data Xpert',
    sync: '同步到 Data Xpert',
    current: '已是最新',
    missing: '尚未导入',
    draft: '仅有草稿',
    outdated: '有版本可更新',
    publishing: '发布中',
    failed: '发布失败',
    unconfigured: '未配置 Data Xpert',
    resourceId: '资源 ID',
    semanticVersion: '模板版本',
    currentVersion: '已发布版本',
    baseIri: '基础 IRI',
    entityTypes: '实体类型',
    relationTypes: '关系类型',
    actionTypes: '动作类型',
    definitionTitle: '可复用语义定义',
    definitionDescription: '这里仅导入抽象的实体类型和关系类型。各报价项目作为可替换的项目子图发布到同一组织级数据集，权威业务数据和大体量证据继续保留在 BOM 插件中。',
    apiTitle: 'Data Xpert 发布',
    apiDescription: '操作会使用当前组织和当前登录令牌，依次创建或更新草稿、校验并发布固定语义版本。',
    downloadTitle: '可移植模板',
    downloadDescription: '下载同一套 RDF/XML 或 Turtle 定义，用于审计、评审和迁移。',
    owl: '下载 OWL',
    turtle: '下载 Turtle',
    confirmTitle: '覆盖当前 BOM 本体草稿？',
    confirmDescription: '当前组织已存在这套定义。同步将覆盖未发布草稿，完成校验并发布模板版本；历史已发布版本会保留。',
    cancel: '取消',
    confirm: '覆盖并发布',
    refreshed: 'BOM 本体状态已刷新',
    downloaded: '本体模板已下载',
    imported: 'BOM 本体已导入并发布到 Data Xpert',
    alreadyCurrent: 'BOM 本体已是最新版本',
    error: '操作失败',
    organizationGuard: '所有 API 请求都会限定在 Xpert 当前选中的组织。'
  }
})

const STATUS_VARIANTS: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  current: 'default',
  missing: 'secondary',
  draft: 'outline',
  outdated: 'outline',
  publishing: 'secondary',
  failed: 'destructive',
  unconfigured: 'destructive'
}

function App() {
  const [locale, setLocale] = React.useState<Locale>('en-US')
  const [ready, setReady] = React.useState(false)
  const [status, setStatus] = React.useState<JsonObject>()
  const [busyAction, setBusyAction] = React.useState<string>()
  const [error, setError] = React.useState('')
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const t = createRemoteI18n(MESSAGES, locale).messages

  React.useEffect(() => {
    initialize = (nextLocale) => {
      setLocale(nextLocale)
      setReady(true)
    }
    post('ready')
    return () => {
      initialize = undefined
      for (const requestItem of pending.values()) window.clearTimeout(requestItem.timeoutId)
      pending.clear()
    }
  }, [])

  const load = React.useCallback(async (notify = false) => {
    setBusyAction('refresh')
    setError('')
    try {
      const response = await requestData()
      const root = responseRoot(response)
      setStatus(objectValue(root['item']) ?? objectValue(objectValue(root['meta'])?.['status']))
      if (notify) post('notify', { level: 'success', message: t.refreshed })
    } catch (cause) {
      const message = errorText(cause)
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusyAction(undefined)
    }
  }, [t.refreshed])

  React.useEffect(() => {
    if (ready) void load()
  }, [load, ready])

  const download = React.useCallback(async (format: 'rdfxml' | 'turtle') => {
    setBusyAction(format)
    setError('')
    try {
      const response = await executeAction('export_quick_quotation_ontology_template', { format })
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
      const artifact = objectValue(objectValue(result['data'])?.['artifact'])
      const content = stringValue(artifact?.['content'])
      const fileName = stringValue(artifact?.['fileName'])
      const mediaType = stringValue(artifact?.['mediaType'])
      if (!content || !fileName || !mediaType) throw new Error('Ontology template artifact is unavailable')
      const commandResponse = await invokeClientCommand('workbench.file.download', {
        content,
        fileName,
        mediaType
      })
      const commandResult = responseRoot(commandResponse)
      if (commandResult['success'] === false) {
        if (stringValue(commandResult['code']) !== 'unsupported') {
          throw new Error(actionErrorMessage(commandResult, locale, t.error))
        }
        downloadTextArtifact({ content, fileName, mediaType })
      }
      post('notify', {
        level: 'success',
        message: localizedValue(result['message'], locale) || t.downloaded
      })
    } catch (cause) {
      const message = errorText(cause)
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusyAction(undefined)
    }
  }, [locale, t.downloaded, t.error])

  const sync = React.useCallback(async (confirmOverwrite: boolean) => {
    setConfirmOpen(false)
    setBusyAction('sync')
    setError('')
    try {
      const response = await executeAction('sync_quick_quotation_ontology_definition', { confirmOverwrite })
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
      const data = objectValue(result['data'])
      setStatus(objectValue(data?.['status']))
      post('notify', {
        level: 'success',
        message: localizedValue(result['message'], locale)
          || (data?.['changed'] === false ? t.alreadyCurrent : t.imported)
      })
      await load()
    } catch (cause) {
      const message = errorText(cause)
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusyAction(undefined)
    }
  }, [load, locale, t.alreadyCurrent, t.error, t.imported])

  const state = stringValue(status?.['state']) || 'unconfigured'
  const counts = objectValue(status?.['counts'])
  const isCurrent = state === 'current'
  const requiresOverwrite = Boolean(status?.['definitionId']) && !isCurrent
  const loading = Boolean(busyAction)

  return <TooltipProvider>
    <main className="ontology-shell">
      <header className="ontology-header">
        <div>
          <div className="ontology-kicker"><Icon icon={DatabaseIcon} size={15}/>{t.title}</div>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        <div className="ontology-header-actions">
          <StatusBadge state={state} label={statusLabel(state, t)}/>
          <Tooltip><TooltipTrigger asChild>
            <Button variant="outline" size="icon" aria-label={t.refresh} disabled={loading} onClick={() => void load(true)}>
              <Icon icon={RefreshCwIcon} size={16} className={busyAction === 'refresh' ? 'ontology-spin' : undefined}/>
            </Button>
          </TooltipTrigger><TooltipContent>{t.refresh}</TooltipContent></Tooltip>
        </div>
      </header>

      {error && <div className="ontology-alert" role="alert"><Icon icon={Alert02Icon} size={17}/><span>{error}</span></div>}

      <section className="ontology-overview" aria-label={t.definitionTitle}>
        <Card className="ontology-summary-card">
          <CardHeader>
            <div className="ontology-card-icon"><Icon icon={ShieldCheckIcon} size={22}/></div>
            <div><CardTitle>{t.definitionTitle}</CardTitle><p>{t.definitionDescription}</p></div>
          </CardHeader>
          <CardContent>
            <dl className="ontology-details">
              <Detail label={t.resourceId} value={stringValue(status?.['resourceId'])}/>
              <Detail label={t.semanticVersion} value={stringValue(status?.['semanticVersion'])}/>
              <Detail label={t.currentVersion} value={stringValue(status?.['currentSemanticVersion']) || '—'}/>
              <Detail label={t.baseIri} value={stringValue(status?.['baseIri'])}/>
            </dl>
            <div className="ontology-counts">
              <Count label={t.entityTypes} value={numberValue(counts?.['entityTypes'])}/>
              <Count label={t.relationTypes} value={numberValue(counts?.['relationTypes'])}/>
              <Count label={t.actionTypes} value={numberValue(counts?.['actionTypes'])}/>
            </div>
          </CardContent>
        </Card>

        <div className="ontology-action-grid">
          <Card>
            <CardHeader>
              <div className="ontology-card-icon primary"><Icon icon={CloudUploadIcon} size={22}/></div>
              <div><CardTitle>{t.apiTitle}</CardTitle><p>{t.apiDescription}</p></div>
            </CardHeader>
            <CardContent className="ontology-action-content">
              <div className="ontology-scope-note"><Icon icon={CheckmarkCircle02Icon} size={16}/>{t.organizationGuard}</div>
              <Button
                className="ontology-primary-action"
                disabled={loading || isCurrent || state === 'unconfigured' || state === 'publishing'}
                onClick={() => requiresOverwrite ? setConfirmOpen(true) : void sync(false)}
              >
                {busyAction === 'sync'
                  ? <Icon icon={Loading02Icon} size={16} className="ontology-spin"/>
                  : isCurrent
                    ? <Icon icon={CheckmarkCircle02Icon} size={16}/>
                    : <Icon icon={CloudUploadIcon} size={16}/>}
                {isCurrent ? t.current : status?.['definitionId'] ? t.sync : t.import}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="ontology-card-icon"><Icon icon={FileCodeIcon} size={22}/></div>
              <div><CardTitle>{t.downloadTitle}</CardTitle><p>{t.downloadDescription}</p></div>
            </CardHeader>
            <CardContent className="ontology-download-actions">
              <Button variant="outline" disabled={loading} onClick={() => void download('rdfxml')}>
                {busyAction === 'rdfxml' ? <Icon icon={Loading02Icon} size={16} className="ontology-spin"/> : <Icon icon={Download01Icon} size={16}/>}
                {t.owl}
              </Button>
              <Button variant="outline" disabled={loading} onClick={() => void download('turtle')}>
                {busyAction === 'turtle' ? <Icon icon={Loading02Icon} size={16} className="ontology-spin"/> : <Icon icon={Download01Icon} size={16}/>}
                {t.turtle}
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>

    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{t.confirmDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busyAction === 'sync'}>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction disabled={busyAction === 'sync'} onClick={() => void sync(true)}>
            {busyAction === 'sync' && <Icon icon={Loading02Icon} size={16} className="ontology-spin"/>}
            {t.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </TooltipProvider>
}

function StatusBadge({ state, label }: { state: string; label: string }) {
  return <Badge variant={STATUS_VARIANTS[state] ?? 'outline'} className={`ontology-status ${state}`}>
    {state === 'current' && <Icon icon={CheckmarkCircle02Icon} size={13}/>}
    {(state === 'failed' || state === 'unconfigured') && <Icon icon={Alert02Icon} size={13}/>}
    {state === 'publishing' && <Icon icon={Loading02Icon} size={13} className="ontology-spin"/>}
    {label}
  </Badge>
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd title={value}>{value || '—'}</dd></div>
}

function Count({ label, value }: { label: string; value: number }) {
  return <div><strong>{value}</strong><span>{label}</span></div>
}

interface StatusMessages {
  current: string
  missing: string
  draft: string
  outdated: string
  publishing: string
  failed: string
  unconfigured: string
}

function statusLabel(state: string, messages: StatusMessages): string {
  const labels: Record<string, string> = {
    current: messages.current,
    missing: messages.missing,
    draft: messages.draft,
    outdated: messages.outdated,
    publishing: messages.publishing,
    failed: messages.failed,
    unconfigured: messages.unconfigured
  }
  return labels[state] ?? state
}

function responseRoot(response: HostMessage): JsonObject {
  return objectValue(response['result']) ?? objectValue(response['data']) ?? objectValue(response['payload']) ?? response
}

function actionErrorMessage(result: JsonObject, locale: Locale, fallback: string): string {
  const data = objectValue(result['data'])
  return stringValue(data?.['error'])
    || localizedValue(data?.['errorMessage'], locale)
    || localizedValue(result['message'], locale)
    || fallback
}

function objectValue(value: JsonValue | undefined): JsonObject | undefined {
  return isObject(value) ? value : undefined
}

function stringValue(value: JsonValue | undefined): string {
  return typeof value === 'string' ? value : ''
}

function numberValue(value: JsonValue | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function localizedValue(value: JsonValue | undefined, locale: Locale): string {
  return stringValue(value) || pickLocalizedText(value, locale)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

function applyTheme(theme: JsonValue | undefined) {
  const object = objectValue(theme)
  const mode = typeof theme === 'string' ? theme : stringValue(object?.['mode'])
  document.documentElement.classList.toggle('dark', mode === 'dark')
  document.documentElement.style.colorScheme = mode === 'dark' ? 'dark' : 'light'
  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (remoteUi && typeof remoteUi === 'object') {
    const apply = Reflect.get(remoteUi, 'applyTheme')
    if (typeof apply === 'function') Reflect.apply(apply, remoteUi, [theme])
  }
  installShadcnThemeVars({
    density: stringValue(object?.['density']) === 'compact' ? 'compact' : 'default'
  })
}

createRoot(document.getElementById('root')!).render(<App/>)
