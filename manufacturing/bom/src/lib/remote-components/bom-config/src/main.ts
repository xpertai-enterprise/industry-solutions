import { defineRemoteMessages, getRemoteMessages, normalizeRemoteLocale } from '../../i18n'

declare global {
  interface Window {
    React: any
    ReactDOM: any
    XpertRemoteUI?: {
      applyTheme?: (theme: any) => void
    }
    __bomConfigSetContext?: (context: any) => void
  }
}

const React: any = window.React
const ReactDOM: any = window.ReactDOM
const h: (...args: any[]) => any = React.createElement
const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
let instanceId = null
let requestSequence = 0
const pending = new Map()
let lastNotification = null

const I18N = defineRemoteMessages({
  'zh-Hans': {
    initializing: '正在初始化算法配置...',
    title: 'BOM 算法配置',
    subtitle: 'YAML 参数',
    save: '保存',
    saving: '保存中...',
    reset: '恢复默认',
    resetting: '恢复中...',
    refresh: '刷新',
    loading: '正在加载配置...',
    loadFailed: '加载失败',
    saveDone: '配置已保存',
    resetDone: '配置已恢复默认',
    actionFailed: '操作失败',
    source: '配置来源',
    sourceWorkspace: '自定义配置',
    sourcePlugin: '插件配置',
    sourceDefault: '内置默认',
    updatedAt: '更新时间',
    notSaved: '未保存',
    yamlLabel: 'YAML 配置',
    effectivePreview: '生效权重预览',
    noWeights: '暂无权重。',
    totalWeights: '字段权重 {{count}} 项',
    defaultTopK: '默认候选数',
    maxTopK: '最大候选数',
    retrievalProvider: '召回方式',
    autoRecommendThreshold: '自动推荐阈值',
    reviewThreshold: '人工复核阈值'
  },
  'en-US': {
    initializing: 'Initializing algorithm config...',
    title: 'BOM Algorithm Config',
    subtitle: 'YAML Parameters',
    save: 'Save',
    saving: 'Saving...',
    reset: 'Reset',
    resetting: 'Resetting...',
    refresh: 'Refresh',
    loading: 'Loading config...',
    loadFailed: 'Load failed',
    saveDone: 'Config saved',
    resetDone: 'Config reset',
    actionFailed: 'Action failed',
    source: 'Source',
    sourceWorkspace: 'Custom config',
    sourcePlugin: 'Plugin config',
    sourceDefault: 'Built-in default',
    updatedAt: 'Updated At',
    notSaved: 'Not saved',
    yamlLabel: 'YAML Config',
    effectivePreview: 'Effective Weight Preview',
    noWeights: 'No weights.',
    totalWeights: '{{count}} field weights',
    defaultTopK: 'Default Top K',
    maxTopK: 'Max Top K',
    retrievalProvider: 'Recall',
    autoRecommendThreshold: 'Auto Threshold',
    reviewThreshold: 'Review Threshold'
  }
})

injectStyles()

function isObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function post(type, body?, transfer?) {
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

function request(type, body?): Promise<any> {
  const requestId = String(++requestSequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    try {
      post(type, Object.assign({ requestId }, body || {}))
    } catch (error) {
      pending.delete(requestId)
      reject(error)
    }
  })
}

function reportResize() {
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
      initialQuery: message.initialQuery || {},
      locale: message.locale,
      theme: message.theme
    }
    applyRuntimeContext(nextContext)
    window.__bomConfigSetContext && window.__bomConfigSetContext(nextContext)
    setTimeout(reportResize, 0)
    return
  }

  if (message.instanceId !== instanceId) return

  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId)
    pending.delete(message.requestId)
    if (message.type === 'error') {
      item.reject(new Error(message.message || 'Remote request failed'))
    } else {
      item.resolve(message)
    }
  }
})

function applyRuntimeContext(context) {
  const locale = normalizeLocale(context && context.locale)
  document.documentElement.lang = locale
  document.documentElement.dataset.locale = locale
  if (window.XpertRemoteUI && typeof window.XpertRemoteUI.applyTheme === 'function') {
    window.XpertRemoteUI.applyTheme(context && context.theme)
  }
}

function normalizeLocale(locale) {
  return normalizeRemoteLocale(String(locale || ''))
}

function createTranslator(context): (key: any, values?: any) => string {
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

function notify(level, message) {
  if (!message) return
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

function buildQuery(context) {
  const initialQuery = (context && context.initialQuery) || {}
  return isObject(initialQuery.parameters) ? { parameters: initialQuery.parameters } : {}
}

function executeAction(actionKey, input): Promise<any> {
  return request('executeAction', {
    actionKey,
    input
  })
}

function resolveText(value, fallback, context) {
  if (typeof value === 'string') return value
  if (isObject(value)) {
    const locale = normalizeLocale(context && context.locale)
    return value[locale] || value.en_US || value['en-US'] || value.zh_Hans || fallback
  }
  return fallback
}

function sourceLabel(source, t) {
  if (source === 'workspace') return t('sourceWorkspace')
  if (source === 'plugin') return t('sourcePlugin')
  return t('sourceDefault')
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString()
}

function summarizeConfig(data, t) {
  const matching = data && data.resolvedConfig && data.resolvedConfig.matching
  if (!matching) return []
  const confidence = matching.confidence || {}
  return [
    [t('defaultTopK'), matching.defaultTopK],
    [t('maxTopK'), matching.maxTopK],
    [t('retrievalProvider'), matching.defaultRetrievalProvider],
    [t('autoRecommendThreshold'), confidence.autoRecommendThreshold],
    [t('reviewThreshold'), confidence.reviewThreshold]
  ].filter(function (item) {
    return item[1] !== undefined && item[1] !== null && item[1] !== ''
  })
}

function getWeights(data) {
  const weights = data && data.resolvedConfig && data.resolvedConfig.matching && data.resolvedConfig.matching.fieldWeights
  if (!isObject(weights)) return []
  return Object.keys(weights)
    .sort()
    .map(function (key) {
      return [key, weights[key]]
    })
}

function BomConfigApp() {
  const [context, setContext] = React.useState(null)
  const [data, setData] = React.useState(null)
  const [yaml, setYaml] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [notice, setNotice] = React.useState(null)
  const t = createTranslator(context)

  window.__bomConfigSetContext = setContext

  React.useEffect(() => {
    if (!context) return
    loadData()
  }, [context])

  React.useEffect(() => {
    reportResize()
  }, [data, yaml, loading, busy, notice])

  async function loadData() {
    setLoading(true)
    setNotice(null)
    try {
      const response = await request('requestData', { query: buildQuery(context) })
      const meta = (response.data && response.data.meta) || {}
      setData(meta)
      setYaml(meta.yaml || meta.defaultYaml || '')
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('loadFailed') })
    } finally {
      setLoading(false)
    }
  }

  async function saveConfig() {
    setBusy('save')
    setNotice(null)
    try {
      const response = await executeAction('save_algorithm_config', { yaml })
      const result = response.result || {}
      const message = resolveText(result.message, t('saveDone'), context)
      if (result.success === false) {
        setNotice({ type: 'error', message })
        notify('error', message)
      } else {
        const nextData = result.data || data || {}
        setData(nextData)
        setYaml(nextData.yaml || yaml)
        setNotice({ type: 'success', message })
        notify('success', message)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function resetConfig() {
    setBusy('reset')
    setNotice(null)
    try {
      const response = await executeAction('reset_algorithm_config', {})
      const result = response.result || {}
      const message = resolveText(result.message, t('resetDone'), context)
      if (result.success === false) {
        setNotice({ type: 'error', message })
        notify('error', message)
      } else {
        const nextData = result.data || data || {}
        setData(nextData)
        setYaml(nextData.yaml || nextData.defaultYaml || '')
        setNotice({ type: 'success', message })
        notify('success', message)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  const weights = getWeights(data)
  const summary = summarizeConfig(data, t)

  if (!context) {
    return h('div', { className: 'bom-config-shell' }, h('div', { className: 'bom-config-loading' }, t('initializing')))
  }

  return h(
    'main',
    { className: 'bom-config-shell' },
    h(
      'header',
      { className: 'bom-config-header' },
      h('div', null, h('h1', null, t('title')), h('p', null, t('subtitle'))),
      h(
        'div',
        { className: 'bom-config-actions' },
        h(
          'button',
          { type: 'button', className: 'xui-button', onClick: loadData, disabled: loading || Boolean(busy) },
          t('refresh')
        ),
        h(
          'button',
          { type: 'button', className: 'xui-button', onClick: resetConfig, disabled: loading || Boolean(busy) },
          busy === 'reset' ? t('resetting') : t('reset')
        ),
        h(
          'button',
          { type: 'button', className: 'xui-button xui-button-primary', onClick: saveConfig, disabled: loading || Boolean(busy) },
          busy === 'save' ? t('saving') : t('save')
        )
      )
    ),
    notice
      ? h('div', { className: 'bom-config-notice ' + (notice.type === 'error' ? 'error' : 'success') }, notice.message)
      : null,
    h(
      'section',
      { className: 'bom-config-meta' },
      h('div', null, h('span', null, t('source')), h('strong', null, sourceLabel(data && data.source, t))),
      h('div', null, h('span', null, t('updatedAt')), h('strong', null, formatDate(data && data.updatedAt) || t('notSaved')))
    ),
    h(
      'section',
      { className: 'bom-config-grid' },
      h(
        'div',
        { className: 'bom-config-editor' },
        h('label', { htmlFor: 'bom-config-yaml' }, t('yamlLabel')),
        h('textarea', {
          id: 'bom-config-yaml',
          value: yaml,
          onChange: function (event) {
            setYaml(event.target.value)
          },
          spellCheck: false,
          disabled: loading || Boolean(busy)
        })
      ),
      h(
        'aside',
        { className: 'bom-config-preview' },
        h('div', { className: 'bom-config-preview-title' }, t('effectivePreview')),
        loading
          ? h('div', { className: 'bom-config-loading' }, t('loading'))
          : h(
              React.Fragment,
              null,
              h(
                'dl',
                { className: 'bom-config-summary' },
                summary.map(function (item) {
                  return h(React.Fragment, { key: item[0] }, h('dt', null, item[0]), h('dd', null, String(item[1])))
                })
              ),
              h('div', { className: 'bom-config-weight-count' }, t('totalWeights', { count: weights.length })),
              weights.length
                ? h(
                    'div',
                    { className: 'bom-config-weights' },
                    weights.map(function (item) {
                      return h(
                        'div',
                        { key: item[0], className: 'bom-config-weight-row' },
                        h('span', null, item[0]),
                        h('strong', null, String(item[1]))
                      )
                    })
                  )
                : h('div', { className: 'bom-config-empty' }, t('noWeights'))
            )
      )
    )
  )
}

function injectStyles() {
  const style = document.createElement('style')
  style.textContent = `
:root {
--bom-config-gap: 14px;
}
html, body, #root { min-height: 100%; }
body { margin: 0; background: var(--xui-color-background); color: var(--xui-color-foreground); font-family: var(--xui-font-family, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.bom-config-shell { min-height: 100%; box-sizing: border-box; padding: 16px; display: flex; flex-direction: column; gap: var(--bom-config-gap); }
.bom-config-header { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: var(--bom-config-gap); margin: -16px -16px 0; border-bottom: 1px solid var(--xui-color-border); background: var(--xui-color-background); padding: 16px 16px 12px; }
.bom-config-header h1 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 800; letter-spacing: 0; }
.bom-config-header p { margin: 6px 0 0; color: var(--xui-color-muted-foreground); font-size: 13px; }
.bom-config-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.xui-button { min-height: 34px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-foreground); padding: 0 12px; font-weight: 700; cursor: pointer; }
.xui-button:hover:not(:disabled) { border-color: var(--xui-color-primary); color: var(--xui-color-primary); }
.xui-button:disabled { cursor: not-allowed; opacity: 0.62; }
.xui-button-primary { background: var(--xui-color-primary); border-color: var(--xui-color-primary); color: var(--xui-color-primary-foreground); }
.xui-button-primary:hover:not(:disabled) { color: var(--xui-color-primary-foreground); }
.bom-config-notice { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); padding: 10px 12px; font-weight: 700; }
.bom-config-notice.success { color: var(--xui-color-success); background: var(--xui-color-success-background); border-color: color-mix(in srgb, var(--xui-color-success) 36%, var(--xui-color-border)); }
.bom-config-notice.error { color: var(--xui-color-destructive); background: var(--xui-color-destructive-background); border-color: color-mix(in srgb, var(--xui-color-destructive) 36%, var(--xui-color-border)); }
.bom-config-meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.bom-config-meta > div { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); padding: 10px 12px; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.bom-config-meta span { color: var(--xui-color-muted-foreground); font-size: 12px; }
.bom-config-meta strong { font-size: 13px; overflow-wrap: anywhere; }
.bom-config-grid { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(280px, 0.55fr); gap: var(--bom-config-gap); align-items: stretch; min-height: 560px; }
.bom-config-editor, .bom-config-preview { min-width: 0; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); overflow: hidden; }
.bom-config-editor { display: flex; flex-direction: column; }
.bom-config-editor label, .bom-config-preview-title { padding: 12px 14px; border-bottom: 1px solid var(--xui-color-border); font-weight: 800; }
.bom-config-editor textarea { flex: 1; min-height: 520px; width: 100%; resize: vertical; box-sizing: border-box; border: 0; outline: none; padding: 14px; background: var(--xui-color-muted); color: var(--xui-color-foreground); font-family: var(--xui-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace); font-size: 13px; line-height: 1.65; tab-size: 2; }
.bom-config-preview { display: flex; flex-direction: column; }
.bom-config-summary { margin: 0; padding: 12px 14px; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 12px; border-bottom: 1px solid var(--xui-color-border); }
.bom-config-summary dt { color: var(--xui-color-muted-foreground); font-size: 12px; min-width: 0; }
.bom-config-summary dd { margin: 0; font-weight: 800; text-align: right; min-width: 0; }
.bom-config-weight-count { padding: 10px 14px; color: var(--xui-color-muted-foreground); font-size: 12px; border-bottom: 1px solid var(--xui-color-border); }
.bom-config-weights { overflow: auto; max-height: 430px; }
.bom-config-weight-row { min-height: 34px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(44px, auto); align-items: center; gap: 10px; padding: 0 14px; border-bottom: 1px solid var(--xui-color-border); }
.bom-config-weight-row span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--xui-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace); font-size: 12px; }
.bom-config-weight-row strong { font-variant-numeric: tabular-nums; }
.bom-config-empty, .bom-config-loading { padding: 18px 14px; color: var(--xui-color-muted-foreground); }
@media (max-width: 820px) {
.bom-config-shell { padding: 12px; }
.bom-config-header { align-items: stretch; flex-direction: column; margin: -12px -12px 0; padding: 12px; }
.bom-config-actions { justify-content: flex-start; }
.bom-config-meta { grid-template-columns: 1fr; }
.bom-config-grid { grid-template-columns: 1fr; min-height: 0; }
.bom-config-editor textarea { min-height: 420px; }
}
`
  document.head.appendChild(style)
}

const root = document.getElementById('root')
ReactDOM.createRoot(root).render(h(BomConfigApp))
post('ready')

export {}
