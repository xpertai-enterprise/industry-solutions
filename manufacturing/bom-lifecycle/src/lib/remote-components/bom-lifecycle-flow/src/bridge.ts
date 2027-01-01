import { installShadcnThemeVars } from '@xpert-ai/shadcn-ui/theme'

export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
export interface JsonObject { [key: string]: JsonValue | undefined }

export interface RemoteInit {
  locale: string
  debug: { enabled: boolean; production: boolean }
  theme: { mode: 'light' | 'dark'; density: 'default' | 'compact'; tokens: JsonObject }
  initialQuery: JsonObject
}

interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  type: string
  instanceId?: string
  requestId?: string
  message?: string
  locale?: string
}

interface PendingRequest {
  resolve: (value: JsonObject) => void
  reject: (error: Error) => void
  timeout: number
}

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
/** UI/data-source hint supplied by the provider. Never infer permissions from a URL or initialQuery. */
export const publicWorkbenchOnly = typeof document !== 'undefined' && document.documentElement.dataset['publicWorkbenchOnly'] === 'true'
const pending = new Map<string, PendingRequest>()
const initListeners = new Set<(init: RemoteInit) => void>()
const eventListeners = new Set<(event: JsonObject) => void>()
let sequence = 0
let instanceId: string | null = null
let initialQuery: JsonObject = {}
let manifestPageKey: string | null = null

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    manifestPageKey = extractManifestPageKey(message['manifest'])
    const init: RemoteInit = {
      locale: typeof message.locale === 'string' ? message.locale : 'en-US',
      debug: readDebug(message['debug']),
      theme: readTheme(message['theme']),
      initialQuery: objectValue(message['initialQuery']) ?? {}
    }
    initialQuery = init.initialQuery
    document.documentElement.classList.toggle('dark', init.theme.mode === 'dark')
    document.documentElement.dataset['theme'] = init.theme.mode
    applyThemeTokens(init.theme.tokens)
    installShadcnThemeVars({ density: init.theme.density })
    initListeners.forEach((listener) => listener(init))
    return
  }
  if (message.instanceId !== instanceId) return
  if (message.type === 'hostEvent' || message.type === 'event') {
    eventListeners.forEach((listener) => listener(message))
    return
  }
  if (!message.requestId) return
  const request = pending.get(message.requestId)
  if (!request) return
  window.clearTimeout(request.timeout)
  pending.delete(message.requestId)
  if (message.type === 'error') request.reject(new Error(message.message ?? 'Remote view request failed'))
  else request.resolve(responseRoot(message))
})

export const remoteBridge = {
  initialQuery: () => initialQuery,
  pageKey: () => manifestPageKey,
  ready() {
    post('ready')
  },
  onInit(listener: (init: RemoteInit) => void) {
    initListeners.add(listener)
    return () => initListeners.delete(listener)
  },
  onHostEvent(listener: (event: JsonObject) => void) {
    eventListeners.add(listener)
    return () => eventListeners.delete(listener)
  },
  requestData(query: JsonObject) {
    return request('requestData', { query: withQueryPageKey(query) })
  },
  executeAction(actionKey: string, input: JsonObject, parameters: JsonObject = {}, timeoutMs = 30_000) {
    return request('executeAction', { actionKey, input, parameters: withPageKeyParameters(parameters) }, [], timeoutMs)
  },
  async executeFileAction(actionKey: string, file: File, input: JsonObject, parameters: JsonObject = {}) {
    const buffer = await file.arrayBuffer()
    return request('executeFileAction', {
      actionKey,
      input,
      parameters: withPageKeyParameters(parameters),
      file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer: buffer as unknown as JsonValue }
    }, [buffer])
  },
  requestFileAccess(fileKey: string, targetId: string, purpose: 'preview' | 'download' = 'download') {
    return request('requestFileAccess', { fileKey, targetId, purpose })
  },
  invokeClientCommand(commandKey: string, payload: JsonObject) {
    return request('invokeClientCommand', { commandKey, payload })
  },
  resize() {
    window.requestAnimationFrame(() => post('resize', {
      height: Math.max(document.documentElement.scrollHeight, 760),
      viewportBound: true
    }))
  },
  notify(level: 'success' | 'info' | 'warning' | 'error', message: string) {
    post('notify', { level, message })
  }
}

function request(type: string, body: JsonObject, transfer: Transferable[] = [], timeoutMs = 30_000): Promise<JsonObject> {
  if (publicWorkbenchOnly && type !== 'requestData' && !(type === 'requestFileAccess' && body['purpose'] === 'preview')) return Promise.reject(new Error('Read-only'))
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('Remote view request timed out'))
    }, timeoutMs)
    pending.set(requestId, { resolve, reject, timeout })
    post(type, { requestId, ...body }, transfer)
  })
}

function post(type: string, body: JsonObject = {}, transfer: Transferable[] = []) {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function responseRoot(message: HostMessage): JsonObject {
  let current: JsonObject = message
  for (let depth = 0; depth < 4; depth += 1) {
    // Stop at the provider payload. Action payloads expose `success`; data
    // payloads expose an item or collection instead of another transport shell.
    if (
      typeof current['success'] === 'boolean'
      || 'item' in current
      || 'items' in current
      || 'total' in current
      || 'meta' in current
    ) return current

    const nested = ['data', 'result', 'payload']
      .map((key) => current[key])
      .find(isObject)
    if (!nested || nested === current) return current
    current = nested
  }
  return current
}

function extractManifestPageKey(manifest: JsonValue | undefined): string | null {
  const key = stringValue(objectValue(manifest)?.['key']).trim()
  if (!key) return null
  const separatorIndex = key.indexOf('__')
  const manifestKey = (separatorIndex >= 0 ? key.slice(separatorIndex + 2) : key).trim()
  return manifestKey || null
}

function withPageKeyParameters(parameters?: JsonObject): JsonObject {
  const base = parameters ?? {}
  if (!manifestPageKey || (typeof base['pageKey'] === 'string' && base['pageKey'].trim().length > 0)) {
    return base
  }
  return { ...base, pageKey: manifestPageKey }
}

function withQueryPageKey(query: JsonObject): JsonObject {
  if (!manifestPageKey) return query
  return {
    ...query,
    parameters: withPageKeyParameters(objectValue(query['parameters']))
  }
}

function readDebug(value: JsonValue | undefined) {
  const record = objectValue(value) ?? {}
  return { enabled: record['enabled'] === true, production: record['production'] === true }
}

function readTheme(value: JsonValue | undefined): RemoteInit['theme'] {
  if (typeof value === 'string') {
    return { mode: value === 'dark' ? 'dark' : 'light', density: 'default', tokens: {} }
  }
  const record = objectValue(value) ?? {}
  return {
    mode: record['mode'] === 'dark' ? 'dark' : 'light',
    density: record['density'] === 'compact' ? 'compact' : 'default',
    tokens: objectValue(record['tokens']) ?? {}
  }
}

function applyThemeTokens(tokens: JsonObject) {
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === 'string' || typeof value === 'number') {
      document.documentElement.style.setProperty(`--xui-${toKebabCase(key)}`, String(value))
    }
  }
}

function toKebabCase(value: string) {
  return value.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`)
}

export function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function objectArray(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value) ? value.filter(isObject) : []
}

export function objectValue(value: JsonValue | undefined): JsonObject | undefined {
  return isObject(value) ? value : undefined
}

export function stringValue(value: JsonValue | undefined) {
  return typeof value === 'string' ? value : ''
}

export function numberValue(value: JsonValue | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
