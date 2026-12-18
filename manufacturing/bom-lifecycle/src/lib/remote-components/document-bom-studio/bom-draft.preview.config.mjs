import { createRequire } from 'node:module'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'
const require = createRequire(new URL('../../../../package.json', import.meta.url))
const { createDocumentBomPreview } = require('./dist/lib/document-bom/preview.js')
const { studioRuntimeSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const config = createDocumentBomPreviewConfig()
const sourceId = '11111111-1111-4111-8111-111111111111'
const item = JSON.parse(JSON.stringify(createDocumentBomPreview('contract')).replaceAll('source-001', sourceId))
const product = item.products[0]
const draft = structuredClone(product.bom)
item.mode = 'live'; item.products = [product]
Object.assign(product, { outcome: 'blocked', nextTab: 'changes', technicalBomId: null, bom: [], blockers: [{ en_US: 'reference_feature_unknown:color', zh_Hans: 'reference_feature_unknown:color' }], materials: [{ id: 'auto-material', name: { en_US: 'Automotive sensor', zh_Hans: '汽车传感器' }, status: 'pending' }] })
const runtime = studioRuntimeSchema.parse({
  productsConfirmed: true, caseRevision: 3, completed: false,
  cases: [{ id: item.case.id, caseNo: 'AUTO-DRAFT-001', title: 'Automotive draft test', kind: 'contract' }],
  products: [{ id: product.id, revision: 3, phase: 'plan_draft', input: { lineNo: '01', name: '汽车电机', model: 'AUTO-MOTOR', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId, sourceRevision: 'R1', chunkId: 'AUTO-CLAUSE', quote: '汽车组件订单' }] }, artifacts: { context: product.masterDataContextId, features: product.featureSnapshotId, match: product.pbomSelectionId, plan: product.bomChangePlanId }, observations: [], changeIntents: [], extractionComplete: true, featureContract: [], materialRequests: [] }],
  sources: [], contexts: [], permissions: ['compile_plan', 'generate_bom_draft', 'approve_change_plan', 'review_plan_difference', 'edit_component_change', 'validate_bom'],
  evolution: { gaps: [], requests: [], adoptions: [] }
})
config.title = 'Technical BOM draft · Automotive acceptance fixture'
config.hostContext.initialQuery = { selectionId: item.case.id, parameters: { productLineId: product.id, tab: 'changes' } }
config.views[item.blueprint.viewKey].hostContext = config.hostContext
config.state = { item, runtime, actions: [], navigationRequests: [], failNext: true }
config.handleRequest = async (message, { state }) => {
  if (message.type === 'requestData') return { item: state.item, runtime: state.runtime, executions: [] }
  if (message.type === 'invokeClientCommand') {
    if (message.commandKey === 'workbench.navigation.open') state.navigationRequests.push(message.payload)
    return { success: true }
  }
  if (message.type === 'executeAction') {
    state.actions.push(message.actionKey)
    if (message.actionKey !== 'generate_bom_draft') return { success: false, message: 'Unexpected fixture action' }
    if (state.failNext) { state.failNext = false; return { success: false, message: '草稿保存失败，请重试' } }
    Object.assign(state.item.products[0], { bom: draft, technicalBomId: 'auto-technical-bom', nextTab: 'bom', outcome: 'change' })
    state.runtime.products[0].phase = 'bom_draft'; state.runtime.products[0].artifacts.bom = 'auto-bom-artifact'
    return { success: true }
  }
  throw new Error(`Unsupported fixture request: ${message.type}`)
}
export default config
