// Exercises the built Studio with the host's existing jsdom dependency. No browser or business API is contacted.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const packageRoot = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(resolve(packageRoot, 'package.json'))
const platformRequire = process.env.BOM_PLATFORM_DIR ? createRequire(resolve(process.env.BOM_PLATFORM_DIR, 'package.json')) : require
const { JSDOM } = platformRequire('jsdom')
const React = require('react')
const { createChangeTreePreview } = require('./dist/lib/document-bom/change-tree-preview.js')
const { studioRuntimeSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const { projectPlanOperation } = require('./dist/lib/document-bom/runtime/plan-view.js')
const bundle = readFileSync(process.env.CHANGE_REVIEW_BUNDLE || resolve(packageRoot, 'src/lib/remote-components/bom-contract-bom-studio/app.js'), 'utf8')

function fixture() {
  const snapshot = createChangeTreePreview()
  const product = snapshot.products[0]
  snapshot.products = [product]
  product.blockers = []
  const evidence = [{ sourceId: '00000000-0000-4000-8000-000000000001', sourceRevision: '1', chunkId: 'auto-requirements', quote: '汽车驱动电机技术要求' }]
  const features = Array.from({ length: 22 }, (_, index) => ({
    ownerKind: 'root', ownerRef: 'root', revision: 1, definitionRef: `auto_feature_${index}`, definitionRevision: 1,
    categoryKey: 'mechanical', requirementCategoryCode: 'mechanical', purposes: ['display'],
    key: `auto_feature_${index}`, name: `汽车电机特征 ${index + 1}`, unit: '', valueType: 'string', required: false
  }))
  const observations = features.map((feature, index) => ({ featureKey: feature.key, value: index < 5 ? 'B' : 'A', confidence: 1, evidence }))
  product.features = features.map((feature, index) => ({ key: feature.key, name: { zh_Hans: feature.name, en_US: feature.name }, value: observations[index].value, unit: '', confidence: 1, status: 'confirmed' }))
  product.operations = features.slice(0, 5).map((feature, index) => projectPlanOperation({
    id: `change:${feature.key}`, type: 'update_root_attribute', targetNodeKey: 'motor', featureKey: feature.key,
    oldValue: index === 0 ? null : 'A', newValue: 'B', evidence, origin: 'feature_delta', status: 'pending'
  }))
  const runtime = studioRuntimeSchema.parse({
    productsConfirmed: true, caseRevision: 1, completed: false, sources: [], contexts: [], cases: [], permissions: [],
    products: [{ id: product.id, revision: 1, phase: 'plan_draft', input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR', orderQuantity: 1, unit: 'EA', sourceReferences: evidence }, artifacts: {}, observations,
      changeIntents: [], extractionComplete: true, materialRequests: [], featureContract: features,
      planReferenceFeatures: features.map((feature, index) => ({ featureKey: feature.key, normalizedValue: index === 0 ? null : 'A' })),
      planObjectComparisons: features.map((feature, index) => ({ featureKey: feature.key, featureName: feature.name, definitionRef: feature.definitionRef,
        ownerKind: 'root', ownerRef: 'root', objectKey: 'root', objectName: '汽车驱动电机', nodeKey: null, parentNodeKey: null, mappingCandidates: [],
        status: index === 0 ? 'reference_missing' : index < 5 ? 'value_mismatch' : 'matched',
        caseValue: observations[index].value, referenceValue: index === 0 ? null : 'A', caseUnit: null, referenceUnit: null,
        required: false, weight: 1, mode: 'exact', impacts: [], evidence, referenceEvidence: null
      }))
    }]
  })
  return { item: snapshot, runtime }
}

async function mount(t, configure = () => {}, { tab = 'changes', onAction } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true })
  const w = dom.window
  w.TextEncoder ??= TextEncoder
  w.TextDecoder ??= TextDecoder
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'NodeFilter', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? w : w[key], configurable: true, writable: true })
  }
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.HTMLElement.prototype.scrollIntoView = function () {}
  w.HTMLElement.prototype.scrollTo = function () {}
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  w.React = React
  const client = require('react-dom/client')
  let root
  w.ReactDOM = { ...require('react-dom'), ...client, createRoot: (...args) => (root = client.createRoot(...args)) }
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const originalError = console.error
  console.error = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('Warning: Each child in a list should have a unique')) return
    originalError(...args)
  }
  const data = fixture()
  configure(data)
  const requests = []
  const send = message => w.dispatchEvent(new w.MessageEvent('message', { data: { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test', ...message } }))
  w.postMessage = request => {
    requests.push(request)
    queueMicrotask(() => {
      if (request.type === 'ready') return send({ type: 'init', locale: 'zh-Hans', initialQuery: { selectionId: data.item.case.id, parameters: { productLineId: data.item.products[0].id, tab } }, theme: { mode: 'light', tokens: {} } })
      if (request.type === 'requestData') return send({ type: 'result', requestId: request.requestId, ...data })
      if (request.type === 'invokeClientCommand') return send({ type: 'result', requestId: request.requestId, success: true })
      if (request.type === 'executeAction' && onAction) return send({ type: 'result', requestId: request.requestId, ...onAction(request, data) })
      if (request.type === 'executeAction') throw new Error('Unexpected business action')
    })
  }
  const settle = async (action = () => {}) => React.act(async () => { action(); await new Promise(resolve => setTimeout(resolve, 30)) })
  t.after(async () => {
    await React.act(async () => root?.unmount())
    dom.window.close()
    console.error = originalError
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  await settle(() => w.eval(bundle))
  await settle()
  const checkbox = () => w.document.querySelector('[data-testid="change-tree-review"] [role="checkbox"]')
  const countTable = () => w.document.querySelectorAll('[data-testid="change-tree-review"] [data-requirement-key]').length
  const countDetails = () => w.document.querySelectorAll('[data-testid="change-node-inspector"] [data-operation-id], [data-testid="change-node-inspector"] [data-requirement-key]').length
  return { w, data, requests, settle, send, checkbox, countTable, countDetails }
}

function validatedProduct({ item, runtime }) {
  const product = item.products[0]
  Object.assign(product, { technicalBomId: 'technical-1', outcome: 'pending', operations: [], materials: [], nextTab: 'validation',
    checks: [{ key: 'structure', label: { zh_Hans: '结构、物料与版本校验', en_US: 'Validation' }, passed: true }] })
  runtime.permissions = ['confirm_reuse', 'validate_bom', 'lock_bom', 'approve_change_plan']
  Object.assign(runtime.products[0], { phase: 'validated', revision: product.revision, reusablePlanId: product.bomChangePlanId,
    artifacts: { match: product.pbomSelectionId, plan: product.bomChangePlanId, bom: 'draft-1', validation: 'check-1' } })
}

test('validated zero changes require one human reuse confirmation and return to the same product history', async t => {
  const app = await mount(t, validatedProduct, { tab: 'validation', onAction: (_request, { item, runtime }) => {
    Object.assign(item.products[0], { outcome: 'reused', nextTab: 'history', technicalBomId: null, checks: [] })
    Object.assign(runtime.products[0], { phase: 'reused', reusablePlanId: undefined, artifacts: { reuse: 'reuse-1' } })
    return { success: true }
  } })
  const product = app.data.item.products[0]
  const actions = () => app.requests.filter(request => request.type === 'executeAction')
  assert.equal(actions().length, 0)
  const button = app.w.document.querySelector('[data-testid="confirm-bom-reuse"]')
  assert.equal(button?.textContent, '确认复用 BOM')
  assert.match(app.w.document.body.textContent, /沿用参考版本，完成当前产品/)
  assert.doesNotMatch(app.w.document.body.textContent, /确认锁定技术 BOM|进入校验锁定|可锁定当前技术 BOM/)
  await app.settle(() => button.click())
  await app.settle()
  assert.equal(actions().length, 1)
  const [{ actionKey, input }] = actions()
  assert.equal(actionKey, 'confirm_reuse')
  assert.ok(input.operationId)
  assert.deepEqual({ ...input }, { caseId: app.data.item.case.id, productLineId: product.id, expectedRevision: product.revision,
    planId: product.bomChangePlanId, matchId: product.pbomSelectionId, operationId: input.operationId })
  const afterConfirmation = app.requests.slice(app.requests.indexOf(actions()[0]) + 1)
  const stageReads = afterConfirmation.filter(request => request.type === 'requestData' && request.query.parameters?.tab)
  assert.deepEqual(stageReads.map(request => [request.query.parameters.tab, request.query.parameters.productLineId]), [['history', product.id]])
  assert.match(app.w.document.body.textContent, /已确认复用参考 BOM/)
  assert.equal(app.w.document.querySelector('[data-testid="confirm-bom-reuse"]'), null)
})

for (const tab of ['changes', 'bom']) {
  test(`the validated reference remains reusable from ${tab} without approving an empty plan`, async t => {
    const app = await mount(t, validatedProduct, { tab })
    assert.ok(app.w.document.querySelector('[data-testid="confirm-bom-reuse"]'))
    assert.equal(app.w.document.querySelector('[data-testid="approve-change-plan"]'), null)
    if (tab === 'bom') assert.match(app.w.document.body.textContent, /进入校验锁定/)
  })
}

test('a read-only view cannot confirm reuse or lock even if the product snapshot has member permissions', async t => {
  const app = await mount(t, data => {
    validatedProduct(data)
    data.meta = { readOnly: true }
  }, { tab: 'validation' })
  const { document } = app.w
  assert.ok(document.querySelector('[data-testid="studio-readonly-badge"]'))
  assert.ok(document.querySelector('[data-testid="bom-draft-notice"]'))
  assert.equal(document.querySelector('[data-testid="confirm-bom-reuse"]'), null)
  assert.doesNotMatch(document.body.textContent, /确认锁定技术 BOM/)
  assert.equal(app.requests.filter(request => request.type === 'executeAction').length, 0)
})

test('the lock permission alone cannot approve a reuse or produce a duplicate lock', async t => {
  const app = await mount(t, data => {
    validatedProduct(data)
    data.runtime.permissions = ['lock_bom']
  }, { tab: 'validation' })
  assert.doesNotMatch(app.w.document.body.textContent, /确认复用 BOM|确认锁定技术 BOM/)
  assert.match(app.w.document.body.textContent, /可复用参考 BOM/)
})

test('a paged BOM with no loaded operations still follows the normal lock path for a changed plan', async t => {
  const app = await mount(t, data => {
    validatedProduct(data)
    delete data.runtime.products[0].reusablePlanId
  }, { tab: 'validation' })
  assert.match(app.w.document.body.textContent, /确认锁定技术 BOM/)
  assert.doesNotMatch(app.w.document.body.textContent, /确认复用 BOM|进入校验锁定/)
})

test('a newer revision blocks the open reuse confirmation until a refresh', async t => {
  const app = await mount(t, validatedProduct, { tab: 'validation' })
  await app.settle(() => app.send({ type: 'hostEvent', event: { type: 'dataChanged' } }))
  await app.settle(() => app.w.document.querySelector('[data-testid="confirm-bom-reuse"]').click())
  assert.match(app.w.document.body.textContent, /已有新版本/)
  assert.equal(app.requests.filter(request => request.type === 'executeAction').length, 0)
})

test('the built filter shows all 22 comparisons in both panes, then hides unchanged features again', async t => {
  const app = await mount(t)
  assert.equal(app.countDetails(), 5)
  assert.ok(app.checkbox())
  await app.settle(() => app.checkbox().click())
  assert.equal(app.countTable(), 22)
  assert.equal(app.countDetails(), 22)
  assert.match(app.w.document.querySelector('[data-testid="change-node-inspector"]').textContent, /无变更/)
  const beforeReload = app.requests.filter(request => request.type === 'requestData').length
  await app.settle(() => app.send({ type: 'hostEvent', event: { type: 'dataChanged' } }))
  // Change review keeps the selected version until the user explicitly refreshes.
  assert.equal(app.requests.filter(request => request.type === 'requestData').length, beforeReload)
  const refresh = [...app.w.document.querySelectorAll('button')].find(button => button.textContent === '更新到最新版本')
  assert.ok(refresh)
  await app.settle(() => refresh.click())
  await app.settle()
  assert.ok(app.requests.filter(request => request.type === 'requestData').length > beforeReload)
  assert.equal(app.checkbox().getAttribute('aria-checked'), 'false')
  assert.equal(app.countTable(), 22)
  assert.equal(app.countDetails(), 22)
  await app.settle(() => app.checkbox().click())
  assert.equal(app.countTable(), 5)
  assert.equal(app.countDetails(), 5)
  assert.equal(app.requests.filter(request => request.type === 'executeAction').length, 0)
})

test('unchanged component features stay at their component, and switching products resets the filter', async t => {
  const app = await mount(t, data => {
    const runtime = data.runtime.products[0]
    const feature = runtime.featureContract[21]
    feature.ownerKind = 'component_role'; feature.ownerRef = 'stator'
    Object.assign(runtime.planObjectComparisons[21], { ownerKind: 'component_role', ownerRef: 'stator', objectKey: 'node:winding', objectName: '汽车定子绕组', nodeKey: 'winding' })
    data.item.products.push({ ...structuredClone(data.item.products[0]), id: 'product-002', lineNo: '2' })
    data.runtime.products.push({ ...structuredClone(runtime), id: 'product-002', input: { ...runtime.input, lineNo: '2' } })
  })
  await app.settle(() => app.checkbox().click())
  assert.equal(app.countTable(), 22)
  assert.equal(app.countDetails(), 21)
  await app.settle(() => app.w.document.querySelector('[data-node-key="winding"]').click())
  assert.equal(app.countDetails(), 1)
  const detail = app.w.document.querySelector('[data-testid="change-node-inspector"] [data-requirement-key="auto_feature_21"]')
  assert.ok(detail)
  assert.match(detail.textContent, /无变更/)
  assert.equal(detail.querySelector('[data-state="closed"]')?.textContent.includes('处理差异'), false)
  await app.settle(() => app.send({ type: 'init', locale: 'zh-Hans', initialQuery: { selectionId: app.data.item.case.id, parameters: { productLineId: 'product-002', tab: 'changes' } }, theme: { mode: 'light', tokens: {} } }))
  assert.equal(app.checkbox().getAttribute('aria-checked'), 'true')
  await app.settle(() => app.w.document.querySelector('[data-node-key="motor"]').click())
  assert.equal(app.countDetails(), 5)
  assert.equal(app.requests.filter(request => request.type === 'executeAction').length, 0)
})

test('a scoped product view loads the permitted Case list only when opened', async t => {
  const app = await mount(t, data => {
    data.runtime.permissions = ['put_feature']
    data.readScope = { tab: 'changes', productLineId: data.item.products[0].id, page: 1, pageSize: 20, total: 2, sourceTextLoaded: false }
    data.catalog = []
  })
  const { document } = app.w
  const selector = document.querySelector('[data-testid="case-select"]')
  assert.ok(selector.textContent.includes(app.data.item.case.caseNo))
  const pending = []
  app.w.postMessage = request => { if (request.type === 'requestData') pending.push(request) }
  await app.settle(() => selector.click())
  assert.equal(pending.length, 1)
  const menu = document.querySelector('[data-testid="case-select-content"]')
  assert.doesNotMatch(menu.textContent, /0 个 Case/)
  assert.match(menu.textContent, /正在加载/)
  const current = { id: app.data.item.case.id, caseNo: app.data.item.case.caseNo, title: '第一份合同', kind: 'contract' }
  await app.settle(() => app.send({ type: 'result', requestId: pending[0].requestId, catalog: [current, { ...current, id: 'case-002', caseNo: 'C002', title: '第二份合同' }] }))
  assert.ok(menu.querySelector('[data-testid="case-option-case-002"]'))
  assert.match(menu.textContent, /第二份合同/)
})

test('switching product waits for its own snapshot before deciding that it is unavailable', async t => {
  const app = await mount(t)
  const { document } = app.w
  const pending = []
  app.w.postMessage = request => { if (request.type === 'requestData') pending.push(request) }
  const selectProduct = productLineId => app.settle(() => app.send({
    type: 'init', locale: 'zh-Hans', initialQuery: { selectionId: app.data.item.case.id, parameters: { productLineId, tab: 'changes' } }, theme: { mode: 'light', tokens: {} }
  }))
  await selectProduct('product-002')
  assert.ok(document.querySelector('main[aria-busy="true"]'))
  assert.doesNotMatch(document.body.textContent, /指定产品已不可用/)
  const next = structuredClone(app.data)
  next.item.products[0].id = next.runtime.products[0].id = 'product-002'
  await app.settle(() => app.send({ type: 'result', requestId: pending[0].requestId, ...next }))
  assert.ok(app.checkbox())
  await selectProduct('missing')
  await app.settle(() => app.send({ type: 'result', requestId: pending[1].requestId, ...next }))
  assert.match(document.body.textContent, /指定产品已不可用/)
})

test('a business decision closes after the save receipt without reading the feature page again', async t => {
  const app = await mount(t, data => {
    const product = data.runtime.products[0]
    data.runtime.permissions = ['dismiss_requirement_gap']
    product.phase = 'features_draft'
    data.item.products[0].revision = product.revision
    data.runtime.evolution.gaps.push({
      id: 'gap-1', productLineId: product.id, status: 'open', requestId: null, taskStatus: null, taskError: null, resolutionReason: null,
      input: { category: 'business_info', label: '交付资料', value: '两份', explanation: '核实交付资料要求', engineeringImpact: true, evidence: product.input.sourceReferences }
    })
  })
  const { document } = app.w
  const product = app.data.runtime.products[0]
  await app.settle(() => app.send({ type: 'init', locale: 'zh-Hans', initialQuery: { selectionId: app.data.item.case.id, parameters: { productLineId: product.id, tab: 'features' } }, theme: { mode: 'light', tokens: {} } }))
  const tab = document.querySelector('[data-testid="feature-tab-requirements"]')
  await app.settle(() => tab.dispatchEvent(new app.w.MouseEvent('mousedown', { bubbles: true })))
  const button = text => [...document.querySelectorAll('button')].find(item => item.textContent.includes(text))
  await app.settle(() => button('判断是否影响').click())
  const reason = document.querySelector('#requirement-rationale')
  await app.settle(() => {
    Object.getOwnPropertyDescriptor(app.w.HTMLTextAreaElement.prototype, 'value').set.call(reason, '核对原文，无零部件要求')
    reason.dispatchEvent(new app.w.Event('input', { bubbles: true }))
  })
  const sent = []
  app.w.postMessage = request => {
    sent.push(request)
    if (request.type === 'executeAction') queueMicrotask(() => app.send({ type: 'result', requestId: request.requestId, success: true, data: { receipt: {
      caseId: app.data.item.case.id, productLineId: product.id, caseRevision: app.data.runtime.caseRevision + 1,
      documentRevision: app.data.item.case.revision + 1, revision: product.revision + 1, dismissedGapIds: ['gap-1']
    } } }))
  }
  await app.settle(() => button('不影响，保留归类依据').click())
  assert.deepEqual(sent.filter(req => req.type === 'executeAction').map(req => req.actionKey), ['dismiss_requirement_gap'])
  assert.equal(sent.filter(req => req.type === 'requestData').length, 0)
  assert.equal(document.querySelector('#requirement-rationale'), null)
  assert.equal(button('判断是否影响'), undefined)
})
