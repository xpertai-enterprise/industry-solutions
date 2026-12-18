import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(componentRoot, '../../../..')
const require = createRequire(resolve(packageRoot, 'package.json'))
const { DOCUMENT_BOM_BLUEPRINTS } = require(resolve(packageRoot, 'dist/lib/document-bom/blueprints.js'))
const { createDocumentBomPreview, previewCaseId } = require(resolve(packageRoot, 'dist/lib/document-bom/preview.js'))
const { resolveStudioLocation } = require(resolve(packageRoot, 'dist/lib/document-bom/navigation.js'))
const { studioLocationSchema } = require(resolve(packageRoot, 'dist/lib/document-bom/contracts.js'))

export function createDocumentBomPreviewConfig(kind = 'contract') {
  const blueprint = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.kind === kind)
  if (!blueprint) throw new Error('Unknown document BOM preview kind')
  const hostContext = (key, initialQuery) => ({ manifest: { key }, payload: {}, initialQuery, locale: 'zh-Hans', theme: { mode: 'light', tokens: {} }, debug: { enabled: false, production: true } })
  const views = Object.fromEntries(DOCUMENT_BOM_BLUEPRINTS.map((item) => [item.viewKey, { component: { root: resolve(componentRoot, '..', item.entry) }, hostContext: hostContext(item.viewKey, { selectionId: previewCaseId(item.kind), parameters: { tab: 'sources' } }) }]))
  views.bom_lifecycle_flow = { component: { root: resolve(componentRoot, '../bom-lifecycle-flow') }, hostContext: hostContext('bom_lifecycle_flow', { parameters: {} }) }
  return {
    title: 'Document BOM Studio · Structure preview', instanceId: 'document-bom-studio-preview',
    component: views[blueprint.viewKey].component, hostContext: views[blueprint.viewKey].hostContext,
    viewportBound: true, views,
    // Match the host's dark token delivery; mode alone leaves SDK light defaults in place.
    themePresets: { dark: { mode: 'dark', tokens: {
      colorBackground: '#09090b', colorForeground: '#fafafa', colorCard: '#18181b', colorCardForeground: '#fafafa',
      colorMuted: '#27272a', colorMutedForeground: '#a1a1aa', colorBorder: '#3f3f46', colorInput: '#3f3f46',
      colorPrimary: '#fafafa', colorPrimaryForeground: '#18181b', colorSecondary: '#27272a', colorSecondaryForeground: '#fafafa',
      colorPopover: '#18181b', colorPopoverForeground: '#fafafa', colorAccent: '#27272a', colorAccentForeground: '#fafafa', colorRing: '#a1a1aa'
    } } },
    state: { dataRequests: 0, navigationRequests: [], businessActions: 0, contexts: {} },
    async handleRequest(message, { state }) {
      if (message.type === 'requestData') {
        if (message.query?.parameters?.table === 'case_project') return { item: { projectId: null, projectName: null, case: null, status: 'personal' } }
        state.dataRequests++
        const selected = DOCUMENT_BOM_BLUEPRINTS.find((item) => item.viewKey === message.viewKey)
        if (message.query?.parameters?.table === 'document_bom_preview_templates') return { items: DOCUMENT_BOM_BLUEPRINTS.map((item) => ({ ...item, caseId: previewCaseId(item.kind) })), meta: { mode: 'preview' } }
        if (message.viewKey === 'bom_lifecycle_flow') return { items: [], total: 0, meta: { availableActionKeys: [], availableFeatureKeys: [], flowTemplates: [] } }
        if (!selected) throw new Error('Unknown preview view')
        const snapshot = createDocumentBomPreview(selected.kind)
        const query = message.query ?? {}
        const location = studioLocationSchema.parse({ caseId: query.selectionId ?? snapshot.case.id, productLineId: query.parameters?.productLineId, nodeKey: query.parameters?.nodeKey, tab: query.parameters?.tab })
        return { item: snapshot, meta: { mode: 'preview', location: resolveStudioLocation(snapshot, location) } }
      }
      if (message.type === 'invokeClientCommand' && message.commandKey === 'workbench.navigation.open') {
        if (message.payload?.target !== 'workbench.view' || !Object.hasOwn(views, message.payload.viewKey)) return { success: false }
        state.navigationRequests.push(message.payload)
        return { success: true }
      }
      if (message.type === 'invokeClientCommand' && message.commandKey === 'assistant.context.set') {
        if (message.payload.clear) delete state.contexts[message.payload.key]
        else state.contexts[message.payload.key] = message.payload.context
        return { success: true }
      }
      if (['executeAction', 'executeFileAction'].includes(message.type)) return { success: false, data: { errorCode: 'not_implemented' } }
      throw new Error(`Unsupported preview request: ${message.type}`)
    }
  }
}

export default createDocumentBomPreviewConfig()
