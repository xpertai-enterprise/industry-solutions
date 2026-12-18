import base from './preview.config.mjs'
import overview from './overview.preview.config.mjs'

// Synthetic automotive fixtures; no customer case or live PBOM is changed.
const state = structuredClone(base.state)
for (const detail of Object.values(state.details)) {
  detail.nodes = detail.nodes.map((node, index) => ({ ...node, nodeKey: `auto-node-${index}`, parentNodeKey: index ? 'auto-node-0' : '' }))
  detail.workspace = {
    modelReady: true,
    definitions: detail.features.map(feature => ({
      key: feature.featureKey, name: feature.featureName,
      ownerKind: 'root', valueType: typeof feature.normalizedValue === 'number' ? 'number' : 'string',
      categoryKey: 'identification', categoryName: '汽车产品参数', unit: feature.unit ?? '',
      purposes: ['selection_constraint'], matchPolicy: { mode: 'exact' }
    })),
    candidates: [], nodeFeatureKeys: [], objectClasses: []
  }
}
state.navigationLog = []
state.requestLog = []

export default {
  ...base,
  title: 'Automotive PBOM · Compact toolbar validation',
  viewportBound: true,
  // Deliver the same semantic tokens as the host; mode alone retains SDK light defaults.
  themePresets: { dark: { mode: 'dark', density: 'compact', tokens: {
    colorBackground: '#09090b', colorForeground: '#fafafa', colorCard: '#18181b', colorCardForeground: '#fafafa',
    colorMuted: '#27272a', colorMutedForeground: '#a1a1aa', colorBorder: '#3f3f46', colorInput: '#3f3f46',
    colorPrimary: '#fafafa', colorPrimaryForeground: '#18181b', colorSecondary: '#27272a', colorSecondaryForeground: '#fafafa',
    colorPopover: '#18181b', colorPopoverForeground: '#fafafa', colorAccent: '#27272a', colorAccentForeground: '#fafafa', colorRing: '#a1a1aa'
  } } },
  hostContext: {
    ...base.hostContext,
    initialQuery: { ...base.hostContext.initialQuery, parameters: { section: 'library', tab: 'features' } }
  },
  state,
  async handleRequest(message, context) {
    const { state } = context
    if (message.type === 'invokeClientCommand') state.navigationLog.push(structuredClone(message.payload))
    if (message.type === 'requestData') {
      state.requestLog.push(structuredClone(message.query))
      const { table, rootId } = message.query?.parameters ?? {}
      if (table === 'overview') return overview.handleRequest(message, context)
      if (table === 'revisions') {
        const family = state.details[rootId]?.root.rootExternalKey
        return { data: { items: state.roots.filter(root => root.rootExternalKey === family).sort((a, b) => b.revision - a.revision) } }
      }
      if (table === 'object_package') return { data: { item: { root: state.details[rootId]?.root } } }
      if (['document_imports', 'extraction_runs'].includes(table)) return { data: { items: [], total: 0 } }
    }
    if (message.type === 'executeAction' && message.actionKey === 'save_pbom_object_features') {
      const input = message.input
      state.actionLog.push({ actionKey: message.actionKey, input: structuredClone(input) })
      const current = state.details[input.rootId]
      if (!current || current.root.revision !== input.expectedRevision || current.root.contentHash !== input.expectedContentHash) return { result: { success: false, message: '测试修订已变化' } }
      if (state.failNextSave) { state.failNextSave = false; return { result: { success: false, message: '测试保存失败，草稿保留' } } }
      const nextRoot = { ...current.root, id: `32000000-0000-4000-8000-${String(state.actionLog.length).padStart(12, '0')}`, revision: current.root.revision + 1, contentHash: `automotive-toolbar-${state.actionLog.length}` }
      const next = structuredClone(current)
      next.root = nextRoot
      for (const change of input.changes) {
        const feature = next.features.find(feature => feature.featureKey === change.featureKey)
        if (feature) feature.normalizedValue = change.value
      }
      state.roots.find(root => root.id === current.root.id).status = 'inactive'
      current.root.status = 'inactive'
      state.roots.unshift(nextRoot)
      state.details[nextRoot.id] = next
      return { result: { success: true, refresh: false, data: { root: nextRoot } } }
    }
    return base.handleRequest(message, context)
  }
}
