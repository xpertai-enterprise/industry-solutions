import { createRequire } from 'node:module'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'

const require = createRequire(new URL('../../../../package.json', import.meta.url))
const { createDocumentBomPreview } = require('./dist/lib/document-bom/preview.js')
const { studioRuntimeSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const { studioSnapshotSchema } = require('./dist/lib/document-bom/contracts.js')
const config = createDocumentBomPreviewConfig()
const item = structuredClone(createDocumentBomPreview('contract'))
item.mode = 'live'; item.case.status = 'active'
const product = item.products[0]
item.products = [product]
const originalOperation = product.operations[0]
const source = { sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'auto-protection-clause', quote: '汽车电驱总成防护等级 IP67。' }
Object.assign(product, { pbomSelectionId: null, bomChangePlanId: null, technicalBomId: null, referenceBom: '', outcome: 'pending', nextTab: 'matching', operations: [], bom: [], materials: [], checks: [], blockers: [] })
const row = { featureKey: 'protection', featureName: '防护等级', order: 1, weight: 10, required: true, caseValue: 'IP67', referenceValue: 'IP65', caseUnit: null, referenceUnit: null, sequenceMatched: false, cumulativeScore: 0, status: 'value_mismatch' }
const candidate = { id: 'auto-reference-delta', code: 'PBOM-AUTO-001', version: 'R3', score: 80, eligible: false, selected: false, reason: { en_US: 'Different protection requirement', zh_Hans: '防护要求不同' }, comparisons: [row], assessment: { state: 'changes', reason: 'differences_require_review' } }
product.candidates = [candidate,
  { ...candidate, id: 'auto-reference-matched', code: 'PBOM-AUTO-002', eligible: true, comparisons: [{ ...row, referenceValue: 'IP67', status: 'matched' }], assessment: { state: 'matched', reason: 'features_matched' } },
  { ...candidate, id: 'auto-reference-unavailable', code: 'PBOM-AUTO-003', assessment: { state: 'unavailable', reason: 'structure_invalid' } }
]
const runtime = studioRuntimeSchema.parse({
  productsConfirmed: true, caseRevision: item.case.revision, completed: false,
  cases: [{ id: item.case.id, caseNo: 'AUTO-REFERENCE-001', title: '汽车参考 BOM 评估验证', kind: 'contract' }],
  products: [{ id: product.id, revision: product.revision, phase: 'features_confirmed', input: { lineNo: '01', name: '汽车电驱总成', model: 'AUTO-001', orderQuantity: 1, unit: 'SET', sourceReferences: [source] }, artifacts: { context: product.masterDataContextId, features: product.featureSnapshotId, matchSearch: 'auto-search' }, observations: [], changeIntents: [], extractionComplete: true, featureContract: [], materialRequests: [] }],
  sources: [], contexts: [], permissions: ['match_pbom', 'adopt_reference', 'compile_plan', 'approve_changes', 'materialize_bom']
})
config.title = 'Reference assessment · Automotive acceptance fixture'
config.hostContext.initialQuery = { selectionId: item.case.id, parameters: { productLineId: product.id, tab: 'matching' } }
config.views[item.blueprint.viewKey].hostContext = config.hostContext
config.state = { item, runtime, actions: [], navigationRequests: [], adopted: false }
config.handleRequest = async (message, { state }) => {
  if (message.type === 'requestData') return { item: studioSnapshotSchema.parse(state.item), runtime: studioRuntimeSchema.parse(state.runtime), executions: [] }
  if (message.type === 'invokeClientCommand') {
    if (message.commandKey === 'workbench.navigation.open') state.navigationRequests.push(message.payload)
    return { success: true }
  }
  if (message.type !== 'executeAction') throw new Error(`Unsupported fixture request: ${message.type}`)
  const p = state.item.products[0], live = state.runtime.products[0]
  state.actions.push({ key: message.actionKey, input: message.input })
  if (message.actionKey !== 'adopt_reference') return { success: false, message: 'Only draft reference adoption is allowed in this fixture' }
  const selected = p.candidates.find(c => c.id === message.input.rootId)
  if (!selected || selected.assessment.state === 'unavailable' || message.input.searchId !== live.artifacts.matchSearch || message.input.expectedRevision !== live.revision || !message.input.operationId) return { success: false, message: 'Reference or revision is not available' }
  state.adopted = true
  p.candidates.forEach(c => { c.selected = c.id === selected.id })
  live.phase = 'plan_draft'; live.revision++; p.revision++
  state.runtime.caseRevision++; state.item.case.revision++
  live.artifacts.match = 'auto-frozen-match'; live.artifacts.plan = 'auto-plan-draft'
  p.pbomSelectionId = live.artifacts.match; p.bomChangePlanId = live.artifacts.plan
  p.referenceBom = `${selected.code} · ${selected.version}`
  p.nextTab = 'changes'; p.outcome = 'blocked'; p.operations = [originalOperation]
  p.blockers = [{ en_US: 'Review the key protection requirement before approval', zh_Hans: '批准前核实防护等级变更依据' }]
  return { success: true }
}
export default config
