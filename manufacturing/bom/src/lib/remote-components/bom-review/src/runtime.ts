import { CHANNEL, VERSION, BOM_REVIEW_VIEW_KEY, BOM_PRODUCT_PROFILE_VIEW_KEY, BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY_SUFFIX, BOM_TECHNICAL_NOTICE_VIEW_KEY, BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY_SUFFIX, ACTIVE_TAB_STORAGE_PREFIX, REVIEW_ACTIVE_TABS, PROFILE_ACTIVE_TABS, TECHNICAL_NOTICE_ACTIVE_TABS, DEFAULT_REVIEW_ACTIVE_TAB, DEFAULT_PROFILE_ACTIVE_TAB, DEFAULT_TECHNICAL_NOTICE_ACTIVE_TAB } from './preamble'
import { I18N } from './i18n'
import { getRemoteMessages, normalizeRemoteLocale } from '../../i18n'
import { createSandboxMemoryStorage } from '../../sandbox-memory-storage'

declare global {
  interface Window {
    XpertRemoteUI?: {
      applyTheme?: (theme: any) => void
    }
    __bomAppSetContext?: (context: any) => void
    __bomAppHandleHostEvent?: (event: any) => void
  }
}

let instanceId = null
let requestSequence = 0
const pending = new Map()
let lastNotification = null
const activeTabMemory = createSandboxMemoryStorage()

export function isObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

export function post(type, body?, transfer?) {
  if (!instanceId && type !== 'ready') return
  parent.postMessage(
    Object.assign(
      {
        channel: CHANNEL,
        protocolVersion: VERSION,
        instanceId,
        type
      },
      body || {}
    ),
    '*',
    transfer || []
  )
}

export function request(type, body?, transfer?): Promise<any> {
  const requestId = String(++requestSequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    try {
      post(type, Object.assign({ requestId }, body || {}), transfer)
    } catch (error) {
      pending.delete(requestId)
      reject(error)
    }
  })
}

export function reportResize() {
  const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, 520)
  post('resize', { height, viewportBound: true })
}

window.addEventListener('message', (event) => {
  const message = event.data
  if (!isObject(message) || message.channel !== CHANNEL || message.protocolVersion !== VERSION) {
    return
  }

  if (message.type === 'init') {
    instanceId = message.instanceId
    const nextContext = {
      manifest: message.manifest,
      payload: message.payload,
      initialQuery: message.initialQuery || {},
      locale: message.locale,
      theme: message.theme
    }
    applyRuntimeContext(nextContext)
    window.__bomAppSetContext &&
      window.__bomAppSetContext(nextContext)
    setTimeout(reportResize, 0)
    return
  }

  if (message.instanceId !== instanceId) return

  if (message.type === 'hostEvent') {
    if (window.__bomAppHandleHostEvent) {
      window.__bomAppHandleHostEvent(message.event)
    }
    return
  }

  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId)
    pending.delete(message.requestId)
    if (message.type === 'error') {
      item.reject(new Error(message.message || '远程请求失败'))
    } else {
      item.resolve(message)
    }
  }
})

export function buildQuery(context) {
  const payload = (context && context.payload) || {}
  const initialQuery = (context && context.initialQuery) || {}
  return Object.assign({ page: 1, pageSize: 50 }, initialQuery, {
    parameters: Object.assign({}, payload.parameters || {}, initialQuery.parameters || {})
  })
}

export function usesKnowledgebaseRecall(provider) {
  return provider === 'knowledgebase' || provider === 'dual' || provider === 'multi'
}

export function executeAction(actionKey, targetId, input?, parameters?) {
  return request('executeAction', {
    actionKey,
    targetId,
    input,
    parameters
  })
}

export function invokeClientCommand(commandKey, payload?) {
  return request('invokeClientCommand', {
    commandKey,
    payload
  })
}

export function withTimeout(promise, timeoutMs, message): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

export async function toFileMessagePayload(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { payload: file, transfer: [] }
  }
  const buffer = await file.arrayBuffer()
  return {
    payload: {
      name: file.name,
      type: file.type,
      lastModified: file.lastModified,
      size: file.size,
      buffer
    },
    transfer: [buffer]
  }
}

export async function executeFileAction(actionKey, file, input?, parameters?) {
  const filePayload = await toFileMessagePayload(file)
  return request('executeFileAction', {
    actionKey,
    file: filePayload.payload,
    input,
    parameters
  }, filePayload.transfer)
}

export function notify(level, message) {
  if (!message) {
    return
  }
  const now = Date.now()
  if (
    lastNotification &&
    lastNotification.level === level &&
    lastNotification.message === message &&
    now - lastNotification.at < 500
  ) {
    return
  }
  lastNotification = { level, message, at: now }
  post('notify', { level, message })
}

export function applyRuntimeContext(context) {
  const locale = normalizeLocale(context && context.locale)
  document.documentElement.lang = locale
  document.documentElement.dataset.locale = locale
  if (window.XpertRemoteUI && typeof window.XpertRemoteUI.applyTheme === 'function') {
    window.XpertRemoteUI.applyTheme(context && context.theme)
  }
}

export function normalizeLocale(locale) {
  return normalizeRemoteLocale(String(locale || ''))
}

export function createTranslator(context) {
  const locale = normalizeLocale(context && context.locale)
  const messages = getRemoteMessages(I18N, locale)
  return function translate(key, values?) {
    const template = messages[key] || I18N['en-US'][key] || key
    return String(template).replace(/\{\{(\w+)\}\}/g, function (_match, name) {
      const value = values && values[name]
      return value === undefined || value === null ? '' : String(value)
    })
  }
}

export function getViewKey(context) {
  const manifest = (context && context.manifest) || {}
  return manifest.key || ''
}

export function getViewVariant(context) {
  const key = getViewKey(context)
  if (key === BOM_PRODUCT_PROFILE_VIEW_KEY || String(key).endsWith(BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY_SUFFIX)) {
    return BOM_PRODUCT_PROFILE_VIEW_KEY
  }
  if (key === BOM_TECHNICAL_NOTICE_VIEW_KEY || String(key).endsWith(BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY_SUFFIX)) {
    return BOM_TECHNICAL_NOTICE_VIEW_KEY
  }
  return BOM_REVIEW_VIEW_KEY
}

export function getVisibleTabs(variant) {
  if (variant === BOM_PRODUCT_PROFILE_VIEW_KEY) return PROFILE_ACTIVE_TABS
  if (variant === BOM_TECHNICAL_NOTICE_VIEW_KEY) return TECHNICAL_NOTICE_ACTIVE_TABS
  return REVIEW_ACTIVE_TABS
}

export function getDefaultActiveTab(variant) {
  if (variant === BOM_PRODUCT_PROFILE_VIEW_KEY) return DEFAULT_PROFILE_ACTIVE_TAB
  if (variant === BOM_TECHNICAL_NOTICE_VIEW_KEY) return DEFAULT_TECHNICAL_NOTICE_ACTIVE_TAB
  return DEFAULT_REVIEW_ACTIVE_TAB
}

export function getActiveTabStorageKey(variant) {
  return `${ACTIVE_TAB_STORAGE_PREFIX}.${variant || 'review'}`
}

export function isVisibleTab(tab, variant) {
  return getVisibleTabs(variant).includes(tab)
}

export function activeTabFromViewMode(viewMode, variant) {
  if (variant === BOM_PRODUCT_PROFILE_VIEW_KEY) {
    if (viewMode === 'productProfiles') return 'productProfiles'
    if (viewMode === 'materialMaster') return 'materialMaster'
    return ''
  }
  if (variant === BOM_TECHNICAL_NOTICE_VIEW_KEY) {
    return 'technicalNotices'
  }
  if (viewMode === 'process') return 'process'
  if (viewMode === 'matches' || viewMode === 'candidateBomDetail') return 'matches'
  if (viewMode === 'contracts') return 'contracts'
  return ''
}

export function readStoredActiveTab(variant) {
  const value = activeTabMemory.getItem(getActiveTabStorageKey(variant))
  return isVisibleTab(value, variant) ? value : getDefaultActiveTab(variant)
}

export function writeStoredActiveTab(tab, variant) {
  if (!isVisibleTab(tab, variant)) return
  activeTabMemory.setItem(getActiveTabStorageKey(variant), tab)
}

export function getTabSpecs(variant, t) {
  const specs = {
    process: t('processTab'),
    productProfiles: t('productProfileTab'),
    materialMaster: t('materialMasterTab'),
    technicalNotices: t('technicalNoticeTab'),
    contracts: t('contractsTab'),
    matches: t('matchTab')
  }
  return getVisibleTabs(variant).map((tab) => [tab, specs[tab]])
}
