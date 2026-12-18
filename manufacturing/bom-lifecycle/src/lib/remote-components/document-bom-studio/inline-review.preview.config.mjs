import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'

// Acceptance fixture for the production component and real domain command shapes.
// No backend or customer records are read or written by this preview host.
const require = createRequire(new URL('../../../../package.json', import.meta.url))
const { createChangeTreePreview } = require('./dist/lib/document-bom/change-tree-preview.js')
const { studioRuntimeSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const { studioSnapshotSchema, text } = require('./dist/lib/document-bom/contracts.js')
const { planReviewRecordSchema } = require('./dist/lib/document-bom/runtime/plan-review-contracts.js')
const { reviewedOperations } = require('./dist/lib/document-bom/runtime/plan-review.js')
const { projectPlanOperation } = require('./dist/lib/document-bom/runtime/plan-view.js')
const { componentChangeRecordSchema, componentEditSchema } = require('./dist/lib/document-bom/runtime/component-change-contracts.js')
const { editComponentRecord } = require('./dist/lib/document-bom/runtime/component-edit.js')
const config = createDocumentBomPreviewConfig('contract')
const item = createChangeTreePreview(), product = item.products[0]
item.mode = 'live'; item.products = [product]; item.case.status = 'active'
product.outcome = 'blocked'; product.nextTab = 'changes'; product.operations = []
const artifacts = { context: randomUUID(), features: randomUUID(), match: randomUUID(), plan: randomUUID() }
Object.assign(product, { masterDataContextId: artifacts.context, featureSnapshotId: artifacts.features, pbomSelectionId: artifacts.match, bomChangePlanId: artifacts.plan })
const evidence = [{ sourceId: randomUUID(), sourceRevision: 'R1', chunkId: 'automotive-requirements', quote: '汽车驱动电机：绕组绝缘 F，传感器 PT100，外壳银色，工作制 S1。' }]
const definitions = [['insulation','绕组绝缘要求','F','component_role'], ['sensor','定子测温','PT100','component_role'], ['color','外壳颜色','银色','root'], ['duty','工作制','S1','root']]
const runtime = studioRuntimeSchema.parse({ productsConfirmed: true, caseRevision: item.case.revision, completed: false,
  cases: [{ id: item.case.id, caseNo: 'AUTO-INLINE-001', title: '汽车 BOM 行内编辑验收', kind: 'contract' }],
  products: [{ id: product.id, revision: product.revision, phase: 'plan_draft', artifacts, input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'SET', sourceReferences: evidence },
    observations: definitions.map(([featureKey,,value]) => ({ featureKey, value, confidence: 1, evidence })),
    featureContract: definitions.map(([key,name,,ownerKind]) => ({ key,name,ownerKind,ownerRef: ownerKind === 'root' ? 'root' : 'stator', revision: 1, definitionRef: key, definitionRevision: 1, categoryKey: 'electrical', requirementCategoryCode: 'electrical', purposes: ['display'], unit: '', valueType: 'string', required: false })),
    changeIntents: [], extractionComplete: true, materialRequests: [] }], sources: [], contexts: [], permissions: ['review_plan_difference', 'edit_component_change', 'compile_plan', 'put_change_intent'] })
const live = runtime.products[0]
const match = { selectedRootId: null, rootContentHash: null, candidates: [], features: [], evaluatedAt: '2026-09-13', algorithm: 'feature-contract-v1', lines: product.referenceTree.map(n => ({ ...n, name: n.name.zh_Hans, status: 'active', materialStatus: 'formal', attributes: {} })) }
const component = (id, type, targetNodeKey, name) => componentChangeRecordSchema.parse({ id, title: name, type, targetNodeKey, materialName: name, quantity: 1, unit: 'EA', baseline: 'verified_present', searchId: randomUUID(), matchId: artifacts.match, featuresId: artifacts.features, featureKeys: [], requirements: {}, rationale: '用于汽车 BOM 组件调整操作验收。', evidence, unresolved: [], catalogStatus: 'local_only', createdAt: '2026-09-13', candidate: { id: `candidate-${id}`, materialNo: `AUTO-NEW-${id}`, name, unit: 'EA', source: 'reference', attributes: {}, checks: [], status: 'compatible' } })
live.componentChanges = [component('bearing','replace_component','bearing','汽车驱动端轴承 B'), component('sensor','add_component','stator','汽车测温组件'), component('cap','remove_component','cap','汽车旧防护盖')]
function updateProduct() {
  product.operations = []
  const blockers = []
  for (const [key] of definitions) {
    const review = live.planReviews.find(r => r.featureKey === key)
    const observation = live.observations.find(o => o.featureKey === key)
    if (review) product.operations.push(...reviewedOperations(match, observation, review, key === 'duty' || key === 'color').map(projectPlanOperation))
    else if (key === 'duty') product.operations.push(projectPlanOperation({ id: 'duty', type: 'update_root_attribute', targetNodeKey: 'motor', featureKey: key, oldValue: null, newValue: 'S1', evidence, status: 'pending', origin: 'feature_delta' }))
    else blockers.push(`feature_change_unresolved:${key}`)
    // Location and editing must never silently verify an unknown original value.
    if (!review || review.reference.mode !== 'known') blockers.push(`reference_feature_unknown:${key}`)
  }
  for (const c of live.componentChanges.filter(c => !c.withdrawn && c.type !== 'reuse_component')) product.operations.push(projectPlanOperation({ id: `component:${c.id}`, type: c.type, targetNodeKey: c.targetNodeKey, ...(c.type === 'add_component' ? { parentNodeKey: c.targetNodeKey } : {}), materialName: c.materialName, materialNo: c.candidate?.materialNo, quantity: c.quantity, unit: c.unit, evidence, status: 'pending', origin: 'explicit_clause' }))
  product.blockers = blockers.map(code => text(code,code))
}
updateProduct()
config.title = '生产组件验收 · BOM 行内处理'
config.hostContext.initialQuery = { selectionId: item.case.id, parameters: { productLineId: product.id, tab: 'changes' } }
config.views[item.blueprint.viewKey].hostContext = config.hostContext
config.state = { item, runtime, actions: [] }
config.handleRequest = async (message, { state }) => {
  if (message.type === 'requestData') return { item: studioSnapshotSchema.parse(item), runtime: studioRuntimeSchema.parse(runtime), executions: [] }
  if (message.type === 'invokeClientCommand') return { success: true }
  if (message.type !== 'executeAction') throw new Error('Unsupported preview request')
  state.actions.push({ key: message.actionKey, input: message.input })
  if (message.input.expectedRevision !== live.revision) return { success: false, message: 'Revision mismatch' }
  try {
    if (message.actionKey === 'review_plan_difference') {
      const review = planReviewRecordSchema.parse({ ...message.input.review, id: randomUUID(), contextId: artifacts.context, reviewedById: '00000000-0000-4000-8000-000000000002', reviewedAt: new Date().toISOString() })
      if (review.matchId !== artifacts.match || review.featuresId !== artifacts.features) throw new Error('Stale reference')
      live.planReviews = [...live.planReviews.filter(r => r.featureKey !== review.featureKey), review]
    } else if (message.actionKey === 'edit_component_change') {
      const edit = componentEditSchema.parse(message.input.edit)
      live.componentChanges = live.componentChanges.map(c => c.id === edit.id ? editComponentRecord(c, edit, match, 'preview-reviewer') : c)
    } else return { success: false, message: 'Only draft edits are supported by this acceptance fixture' }
    updateProduct(); product.revision++; live.revision++; runtime.caseRevision++; item.case.revision++
    return { success: true }
  } catch (error) { return { success: false, message: error.message } }
}
export default config
