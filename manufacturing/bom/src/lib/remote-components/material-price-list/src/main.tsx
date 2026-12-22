import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { Alert02Icon } from '@hugeicons/core-free-icons'
import { Icon, installShadcnThemeVars } from '@xpert-ai/shadcn-ui'
import { MaterialPricingWorkbench } from '../../drawing-material/src/material-pricing-workbench'
import { downloadFileDirectly } from '../../drawing-material/src/direct-file-download'
import { createRemoteI18n, defineRemoteMessages, normalizeDrawingMaterialLocale, pickLocalizedText, type DrawingMaterialLocale } from '../../drawing-material/src/i18n'
import type { RemoteObject as QuoteObject, RemoteValue as QuoteValue } from '../../drawing-material/src/remote-json-types'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
type BridgeValue = QuoteValue | ArrayBuffer | BridgeObject | BridgeValue[]
interface BridgeObject { [key: string]: BridgeValue | undefined }

interface HostMessage extends QuoteObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  locale?: string
  theme?: QuoteValue
}

interface PendingRequest {
  resolve: (message: HostMessage) => void
  reject: (error: Error) => void
}

let instanceId: string | null = null
let requestSequence = 0
let initialize: ((locale: DrawingMaterialLocale) => void) | undefined
const pendingRequests = new Map<string, PendingRequest>()

const MAIN_MESSAGES = defineRemoteMessages({
  'en-US': { operationFailed: 'Price list operation failed' },
  'zh-Hans': { operationFailed: '价格表操作失败' }
})

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeLocale(message.locale)
    document.documentElement.lang = locale
    applyTheme(message.theme)
    initialize?.(locale)
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const pending = pendingRequests.get(message.requestId)
  if (!pending) return
  pendingRequests.delete(message.requestId)
  if (message.type === 'error') pending.reject(new Error(message.message ?? 'Remote request failed'))
  else pending.resolve(message)
})

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function request(type: string, body: BridgeObject, transfer: Transferable[] = []): Promise<HostMessage> {
  const requestId = String(++requestSequence)
  return new Promise((resolve, reject) => {
    pendingRequests.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
  })
}

async function requestData(query: QuoteObject): Promise<QuoteObject> {
  const parameters: QuoteObject = {}
  Object.entries(query).forEach(([key, value]) => {
    if (key === 'page' || key === 'pageSize' || key === 'search' || value === undefined) return
    parameters[key] = value
  })
  return request('requestData', {
    query: {
      page: numberOr(query['page'], 1),
      pageSize: numberOr(query['pageSize'], 100),
      search: typeof query['search'] === 'string' ? query['search'] : undefined,
      parameters
    }
  })
}

async function executeAction(actionKey: string, input: QuoteObject): Promise<QuoteObject> {
  const response = await request('executeAction', { actionKey, input })
  assertActionSucceeded(response)
  return response
}

async function executeFileAction(file: File, input: QuoteObject): Promise<QuoteObject> {
  const buffer = await file.arrayBuffer()
  const response = await request(
    'executeFileAction',
    {
      actionKey: 'upload_material_price_list',
      input,
      file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer }
    },
    [buffer]
  )
  assertActionSucceeded(response)
  return response
}

async function downloadWorkspaceFile(file: QuoteObject, fallbackName: string): Promise<void> {
  const fileKey = readString(file['fileKey']) ?? readString(file['id'])
  if (!fileKey) throw new Error('Workspace file key is unavailable')
  const response = await request('requestFileAccess', {
    fileKey,
    targetId: readString(file['targetId']),
    purpose: 'download'
  })
  const grant = readObject(response['result']) ?? readObject(response['data']) ?? readObject(response['payload']) ?? response
  const url = readString(grant['url'])
  if (!url) throw new Error('Workspace file URL is unavailable')
  await downloadFileDirectly({
    name: readString(grant['fileName']) ?? readString(file['name']) ?? fallbackName,
    url
  })
}

function App(): React.ReactElement {
  const [locale, setLocale] = React.useState<DrawingMaterialLocale>('en-US')
  const [ready, setReady] = React.useState(false)
  const [error, setError] = React.useState('')
  const [refreshToken, setRefreshToken] = React.useState(0)

  React.useEffect(() => {
    initialize = (nextLocale) => {
      setLocale(nextLocale)
      setReady(true)
    }
    post('ready')
    return () => { initialize = undefined }
  }, [])

  React.useEffect(() => {
    const listener = (event: Event) => {
      if (event.type === 'focus') setRefreshToken((current) => current + 1)
    }
    window.addEventListener('focus', listener)
    return () => window.removeEventListener('focus', listener)
  }, [])

  return <main className="flex h-full min-h-0 flex-col bg-background p-2 text-foreground">
    {error && <div className="mb-2 flex shrink-0 items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">
      <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{error}</span>
    </div>}
    <MaterialPricingWorkbench
      locale={locale}
      ready={ready}
      refreshToken={refreshToken}
      requestData={requestData}
      executeAction={executeAction}
      executeFileAction={executeFileAction}
      downloadFile={downloadWorkspaceFile}
      onError={setError}
    />
  </main>
}

function assertActionSucceeded(response: QuoteObject): void {
  const root = readObject(response['result']) ?? readObject(response['data']) ?? response
  if (root['success'] !== false) return
  const data = readObject(root['data'])
  const locale = normalizeLocale(document.documentElement.lang)
  const localizedMessage = readObject(data?.['errorMessage']) ?? readObject(root['message'])
  const message = pickLocalizedText(localizedMessage, locale)
    || readString(data?.['error'])
    || createRemoteI18n(MAIN_MESSAGES, locale).messages.operationFailed
  throw new Error(message)
}

function applyTheme(theme: QuoteValue | undefined): void {
  const value = readObject(theme)
  const mode = typeof theme === 'string' ? theme : readString(value?.['mode'])
  document.documentElement.classList.toggle('dark', mode === 'dark')
  document.documentElement.style.colorScheme = mode === 'dark' ? 'dark' : 'light'
  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (remoteUi && typeof remoteUi === 'object') {
    const apply = Reflect.get(remoteUi, 'applyTheme')
    if (typeof apply === 'function') Reflect.apply(apply, remoteUi, [theme])
  }
  installShadcnThemeVars({ density: readString(value?.['density']) === 'compact' ? 'compact' : 'default' })
}

function isObject(value: unknown): value is QuoteObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function readObject(value: QuoteValue | undefined): QuoteObject | undefined { return isObject(value) ? value : undefined }
function readString(value: QuoteValue | undefined): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined }
function numberOr(value: QuoteValue | undefined, fallback: number): number { return typeof value === 'number' && Number.isFinite(value) ? value : fallback }
const normalizeLocale = normalizeDrawingMaterialLocale

createRoot(document.getElementById('root')!).render(<App />)
