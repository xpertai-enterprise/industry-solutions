import { createRequire } from 'node:module'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'
const require = createRequire(new URL('../../../../package.json', import.meta.url))
const { createDocumentBomPreview } = require('./dist/lib/document-bom/preview.js')
const { studioRuntimeSchema, documentFeatureContractSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const config = createDocumentBomPreviewConfig()
const sourceId = '11111111-1111-4111-8111-111111111111'
const item = JSON.parse(JSON.stringify(createDocumentBomPreview('contract')).replaceAll('source-001', sourceId))
item.mode = 'live'; item.case.status = 'active'
const product = item.products[0]
item.products = [product]
Object.assign(product, { baselineId: null, featureSnapshotId: null, pbomSelectionId: null, bomChangePlanId: null, outcome: 'blocked', nextTab: 'features', candidates: [], operations: [], materials: [], bom: [], blockers: [], checks: [] })
product.featureGroups[0].fields[1].issues = ['required_feature_missing']
product.featureGroups[1].fields[0].warnings = ['feature_option_unlisted']
product.features = product.features.filter(f => !['rated_voltage', 'cooling'].includes(f.key))
const source = { sourceId, sourceRevision: 'R1', chunkId: 'AUTO-CLAUSE-1', quote: 'Automotive optional cooling not specified.' }
const gap = { id: 'gap-optional', productLineId: product.id, input: { label: 'Optional cooling absent', category: 'alias', featureKey: 'cooling', value: null, explanation: 'Optional, no value in this document.', engineeringImpact: true, evidence: [source] }, status: 'open', taskStatus: 'failed', taskError: 'source_or_baseline_stale', requestId: null, resolutionReason: null, optionalAbsence: true }
const runtime = studioRuntimeSchema.parse({
  productsConfirmed: true, caseRevision: 3, completed: false,
  cases: [{ id: item.case.id, caseNo: 'AUTO-PROGRESS-001', title: 'Automotive progress test', kind: 'contract' }],
  products: [{ id: product.id, revision: 3, phase: 'features_draft', input: { lineNo: '01', name: 'Automotive motor', model: 'AUTO-001', orderQuantity: 1, unit: 'EA', sourceReferences: [source] }, artifacts: { context: product.masterDataContextId }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [documentFeatureContractSchema.parse({ revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], key: 'rated_voltage', definitionRef: 'rated_voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', name: '额定电压', valueType: 'number', unit: 'V' })], materialRequests: [] }],
  sources: [{ id: sourceId, name: 'Automotive motor agreement.pdf', status: 'recognized', revision: 'R1', chunks: [{ id: source.chunkId, text: source.quote }] }],
  contexts: [], boundContexts: [{ productLineId: product.id, versionId: 'auto-version-1', label: '汽车驱动电机 · AUTO-R1' }],
  permissions: ['put_feature', 'review_feature', 'finish_extraction', 'confirm_features', 'reopen_product', 'bind_context', 'match_pbom'],
  evolution: { gaps: [gap, { ...gap, id: 'gap-duplicate', supersededById: gap.id }, { ...gap, id: 'gap-closed', status: 'adopted', optionalAbsence: false, input: { ...gap.input, value: 'Previous value' } }], requests: [], adoptions: [] }
})
config.title = 'Feature progress · Automotive acceptance fixture'
config.hostContext.initialQuery = { selectionId: item.case.id, parameters: { productLineId: product.id, tab: 'features' } }
config.views[item.blueprint.viewKey].hostContext = config.hostContext
config.state = { item, runtime, actions: [], navigationRequests: [], failNextCheck: false, failNextConfirm: false }
config.handleRequest = async (message, { state }) => {
  if (message.type === 'requestData') return { item: state.item, runtime: state.runtime, executions: [] }
  if (message.type === 'invokeClientCommand') {
    if (message.commandKey === 'workbench.navigation.open') state.navigationRequests.push(message.payload)
    return { success: true }
  }
  if (message.type === 'executeAction') {
    state.actions.push({ key: message.actionKey, input: message.input })
    if (message.actionKey === 'finish_extraction') {
      if (state.failNextCheck) { state.failNextCheck = false; return { success: false, message: '测试检查失败，请重试' } }
      state.runtime.products[0].extractionComplete = true
    } else if (message.actionKey === 'confirm_features') {
      if (state.failNextConfirm) { state.failNextConfirm = false; state.item.products[0].featureGroups[0].fields[1].issues = ['source_conflict_unresolved']; state.runtime.products[0].extractionComplete = false; return { success: false, message: 'rated_voltage', data: { errorCode: 'source_conflict_unresolved', targets: ['rated_voltage'] } } }
      state.runtime.products[0].phase = 'features_confirmed'
      state.runtime.products[0].artifacts.features = 'auto-confirmed'
      state.item.products[0].features.forEach(f => { f.status = 'confirmed' })
      state.item.products[0].nextTab = 'matching'
    } else return { success: false, message: 'Unexpected fixture action' }
    state.runtime.products[0].revision++; state.item.products[0].revision++
    return { success: true }
  }
  throw new Error(`Unsupported fixture request: ${message.type}`)
}
export default config
