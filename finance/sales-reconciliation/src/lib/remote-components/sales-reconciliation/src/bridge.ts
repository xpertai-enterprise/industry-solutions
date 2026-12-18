import { installShadcnThemeVars } from '@xpert-ai/shadcn-ui'
import type {
  BridgeObject,
  BridgeValue,
  HostMessage,
  JsonObject,
  JsonValue,
  Locale
} from './types'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
type Pending = { resolve: (message: HostMessage) => void; reject: (error: Error) => void }
type InitListener = (locale: Locale, query: JsonObject, viewKey: string, projectId: string) => void

let instanceId: string | null = null
let sequence = 0
const pending = new Map<string, Pending>()
const initListeners = new Set<InitListener>()

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.source !== parent || !isObject(event.data)) return
  if (event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeLocale(message.locale)
    document.documentElement.lang = locale
    applyTheme(message.theme)
    initListeners.forEach((listener) => listener(locale, objectValue(message['initialQuery']) ?? {}, stringValue(objectValue(message['manifest'])?.['key']), stringValue(objectValue(message['runtimeScope'])?.['projectId'])))
    resize()
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const target = pending.get(message.requestId)
  if (!target) return
  pending.delete(message.requestId)
  if (message.type === 'error') target.reject(new Error(message.message ?? 'Remote request failed'))
  else target.resolve(message)
})

export function startBridge(listener: InitListener) {
  initListeners.add(listener)
  post('ready')
  return () => {
    initListeners.delete(listener)
  }
}

export function requestData(parameters: JsonObject = {}, options: {
  page?: number
  pageSize?: number
  search?: string
} = {}) {
  return request('requestData', {
    query: {
      page: options.page ?? 1,
      pageSize: options.pageSize ?? 100,
      search: options.search,
      parameters
    }
  })
}

export function invokeClientCommand(commandKey: string, payload: JsonObject) {
  return request('invokeClientCommand', { commandKey, payload })
}

export function executeAction(actionKey: string, input: JsonObject = {}) {
  return request('executeAction', { actionKey, input })
}

export async function executeFileAction(actionKey: string, file: File, input: JsonObject) {
  const buffer = await file.arrayBuffer()
  return request('executeFileAction', {
    actionKey,
    input,
    file: {
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified,
      buffer
    }
  }, [buffer])
}

export function requestFileAccess(fileKey: string, targetId: string) {
  return request('requestFileAccess', { fileKey, targetId, purpose: 'download' })
}

export function responseRoot(message: HostMessage): JsonObject {
  return objectValue(message['result'])
    ?? objectValue(message['data'])
    ?? objectValue(message['payload'])
    ?? message
}

export function tablePayload(message: HostMessage) {
  const root = responseRoot(message)
  const meta = objectValue(root['meta']) ?? root
  const table = objectValue(meta['table']) ?? meta
  return {
    items: arrayObjects(table['items'] ?? root['items']),
    total: numberValue(table['total'] ?? root['total'])
  }
}

export function objectValue(value: JsonValue | undefined): JsonObject | undefined {
  return isObject(value) ? value : undefined
}

export function arrayObjects(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value) ? value.filter(isObject) : []
}

export function stringValue(value: JsonValue | undefined) {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : `${value}`
}

export function numberValue(value: JsonValue | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0
}

export function booleanValue(value: JsonValue | undefined) {
  return value === true
}

export function localizedMessage(value: JsonValue | undefined, locale: Locale) {
  if (typeof value === 'string') return value
  const object = objectValue(value)
  return stringValue(object?.[locale === 'zh-Hans' ? 'zh_Hans' : 'en_US'])
}

export function resize() {
  window.requestAnimationFrame(() => post('resize', {
    height: Math.max(document.documentElement.scrollHeight, 720),
    viewportBound: true
  }))
}

function request(type: string, body: BridgeObject, transfer: Transferable[] = []): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
  })
}

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []) {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function normalizeLocale(locale?: string): Locale {
  return locale?.toLowerCase().startsWith('zh') ? 'zh-Hans' : 'en-US'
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
  installShadcnThemeVars({ density: 'compact' })
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function debug(message: string, detail?: unknown) {
  if (Reflect.get(window, '__XPERT_REMOTE_DEBUG__') === true) {
    console.debug(`[sales-reconciliation] ${message}`, detail ?? '')
  }
}

export type { BridgeValue }
