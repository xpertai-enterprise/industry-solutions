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

async function mount(t, configure = () => {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true })
  const w = dom.window
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'NodeFilter', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? w : w[key], configurable: true, writable: true })
  }
  Object.assign(w, { TextEncoder, TextDecoder })
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.HTMLElement.prototype.scrollIntoView = function () {}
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
      if (request.type === 'ready') return send({ type: 'init', locale: 'zh-Hans', initialQuery: { selectionId: data.item.case.id, parameters: { productLineId: data.item.products[0].id, tab: 'changes' } }, theme: { mode: 'light', tokens: {} } })
      if (request.type === 'requestData') return send({ type: 'result', requestId: request.requestId, ...data })
      if (request.type === 'invokeClientCommand') return send({ type: 'result', requestId: request.requestId, success: true })
      if (request.type === 'executeAction') throw new Error('The comparison filter must not execute a business action')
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
