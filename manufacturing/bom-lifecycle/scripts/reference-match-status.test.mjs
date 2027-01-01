import assert from 'node:assert/strict'
import { createRequire, Module } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const packageRoot = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(resolve(packageRoot, 'package.json'))
const platformRequire = process.env.BOM_PLATFORM_DIR ? createRequire(resolve(process.env.BOM_PLATFORM_DIR, 'package.json')) : require
const { JSDOM } = platformRequire('jsdom')
const { build } = require('esbuild')
const bundle = await build({ absWorkingDir: packageRoot,
  stdin: { contents: `
    export * from './ReferenceMatchStatus'; export * from './FeatureBatchControl'; export * from './MatchingFooter'
    export * from './ProductCoveragePanel'; export * from './PagedProductSelector'; export * from './ManualFeatureEditor'
    export * from './FeatureProgressOverview'; export * from './FeatureReviewPanel'; export { featureProgress } from './feature-progress'
    export { createDocumentBomPreview } from '../../document-bom/preview'; export { studioI18n } from './i18n'`,
    resolveDir: resolve(packageRoot, 'src/lib/remote-components/document-bom-studio') }, bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'match-status-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /bom-lifecycle-flow\/src\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const remoteBridge = { requestData: value => globalThis.matchStatusRequest(value), executeAction: (...args) => globalThis.studioAction(...args) }'
      : `import React from 'react'; export const Icon = () => null; export const Button = ({variant, size, ...props}) => React.createElement('button', props);
         export const Select = ({children}) => children, SelectTrigger = Button, SelectValue = 'span', SelectContent = () => null, SelectItem = 'span';
         export const Dialog = ({children}) => children, DialogHeader = 'header', DialogTitle = 'h2', DialogContent = 'div', cn = (...names) => names.filter(Boolean).join(' ');
         export const Accordion = ({children}) => children, AccordionItem = 'div', AccordionTrigger = 'button', AccordionContent = 'div', Badge = 'span';
         export const Checkbox = () => null, Input = 'input', Label = 'label', Textarea = 'textarea';` }))
  } }] })

function mount(t) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Element', 'Event', 'MouseEvent']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true })
  }
  const React = require('react'), { createRoot } = require('react-dom/client')
  const compiled = new Module(resolve(packageRoot, 'reference-match-status-test.cjs'))
  compiled.filename = resolve(packageRoot, 'reference-match-status-test.cjs')
  compiled.paths = Module._nodeModulePaths(packageRoot)
  compiled._compile(bundle.outputFiles[0].text, compiled.filename)
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await React.act(async () => root.unmount())
    delete globalThis.matchStatusRequest
    delete globalThis.studioAction
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    dom.window.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  return { React, root, ...compiled.exports }
}

async function renderProductSelector(t, pageSize) {
  const { React, root, PagedProductSelector, createDocumentBomPreview, studioI18n } = mount(t)
  const { mode, blueprint, case: currentCase, products } = createDocumentBomPreview('contract')
  const product = { ...products[0], lineNo: '1', name: { zh_Hans: 'YE3-112M-4', en_US: 'YE3-112M-4' } }
  const rows = Array.from({ length: 4 }, (_, index) => ({
    id: index === 0 ? product.id : `product-${index + 1}`, lineNo: String(index + 1),
    name: product.name, model: 'YE3-112M-4', phase: 'identified', revision: 1, nextTab: 'features'
  }))
  const pages = []
  globalThis.matchStatusRequest = async ({ page }) => {
    pages.push(page)
    return { bootstrap: { mode, blueprint, case: currentCase, page, pageSize, total: rows.length, products: rows.slice((page - 1) * pageSize, page * pageSize), sources: [] } }
  }
  await React.act(async () => root.render(React.createElement(PagedProductSelector, {
    caseId: currentCase.id, product, i18n: studioI18n('zh-CN'), progress: { productCount: 4, completedProductCount: 0 }, onProduct: () => {}
  })))
  assert.equal(document.querySelector('[role="alert"]'), null)
  return { React, pages }
}

test('keeps the full current product and progress without redundant one-page controls', async t => {
  await renderProductSelector(t, 20)
  assert.equal(document.querySelector('[aria-label="当前产品"]').title, '1 · YE3-112M-4')
  assert.match(document.body.textContent, /已完成 0\/4/)
  assert.doesNotMatch(document.body.textContent, /1 \/ 1/)
  assert.equal(document.querySelector('[aria-label="上一页产品"], [aria-label="下一页产品"]'), null)
})

test('uses the returned product page size for the compact pager and keeps both directions accessible', async t => {
  const { React, pages } = await renderProductSelector(t, 2)
  const prev = document.querySelector('[aria-label="上一页产品"]')
  const next = document.querySelector('[aria-label="下一页产品"]')
  assert.match(document.body.textContent, /1 \/ 2/)
  assert.ok(prev.disabled && !next.disabled)
  await React.act(async () => next.click())
  assert.match(document.body.textContent, /2 \/ 2/)
  assert.equal(document.querySelector('[aria-label="当前产品"]').textContent, '1 · YE3-112M-4')
  assert.ok(!prev.disabled && next.disabled)
  await React.act(async () => prev.click())
  assert.deepEqual(pages, [1, 2, 1])
})

test('explains the blocking units and the next action even at 100% searched', async t => {
  const { React, root, FeatureProgressOverview, FeatureReviewPanel, featureProgress, createDocumentBomPreview, studioI18n } = mount(t)
  const i18n = studioI18n('zh-CN')
  const product = createDocumentBomPreview('contract').products[0]
  const group = product.featureGroups[0]
  const fields = [
    { key: 'rated_voltage', name: { zh_Hans: '额定电压' }, unit: 'V', required: true, issues: ['feature_unit_mismatch'] },
    { key: 'rated_frequency', name: { zh_Hans: '额定频率' }, unit: 'Hz', required: true, issues: ['feature_unit_mismatch', 'feature_conflict'] },
    { key: 'poles', name: { zh_Hans: '极数' }, unit: '', required: true, issues: [] }
  ]
  product.featureGroups = [{ ...group, fields }]
  product.features = fields.map((f, i) => ({ key: f.key, value: ['380', '50', '4'][i], unit: '', confidence: 1, status: 'review' }))
  product.features.push({ ...product.features[1], unit: 'Hz' })
  await React.act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(FeatureProgressOverview, { i18n, progress: featureProgress(product), step: 'resolve', filter: 'all' }),
    React.createElement(FeatureReviewPanel, { i18n, product, onEditFeature: () => {} })
  )))
  const progress = document.querySelector('[data-testid="feature-progress"]')
  assert.match(progress.textContent, /100%已检索/)
  assert.match(progress.textContent, /2 项.*处理必须项/)
  const row = key => document.querySelector(`[data-feature-key="${key}"]`).textContent
  assert.match(row('rated_voltage'), /缺少单位.*V/)
  assert.match(row('rated_voltage'), /单位待校正/)
  assert.match(row('rated_frequency'), /Hz.*修改/)
  assert.match(row('poles'), /待复核/)
  assert.doesNotMatch(row('poles'), /缺少单位/)
})

test('keeps incompatible units visible but only submits a deliberately selected compatible value', async t => {
  const { React, root, ManualFeatureEditor, studioI18n } = mount(t)
  const featureKey = 'rated_voltage'
  const product = {
    revision: 7, featureContract: [{ key: featureKey, name: '额定电压', valueType: 'enum', unit: 'V', required: true }],
    observations: [undefined, 'V', 'kV'].map(unit => ({ featureKey, value: '380', unit, evidence: [{ quote: '380' }] }))
  }
  const saves = []
  await React.act(async () => root.render(React.createElement(ManualFeatureEditor, {
    product, featureKey, i18n: studioI18n('zh-CN'), busy: false, onClose: () => {}, onSave: async input => saves.push(input)
  })))
  const radios = [...document.querySelectorAll('input[type=radio]')]
  assert.deepEqual(radios.map(r => r.disabled), [true, false, true])
  assert.match(radios[0].closest('label').textContent, /缺少单位.*V/)
  assert.match(radios[2].closest('label').textContent, /单位不符.*V/)
  const reason = document.querySelector('#manual-reason')
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(reason, '合同第一行电压列')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const save = document.querySelector('button[type=submit]')
  assert.ok(save.disabled)
  await React.act(async () => radios[1].click())
  assert.ok(!save.disabled)
  await React.act(async () => save.click())
  assert.deepEqual(saves, [{ featureKey, reason: '合同第一行电压列', expectedRevision: 7, decision: { mode: 'select', value: '380', unit: 'V' } }])
})

test('preserves the selected unit when combining existing multi-value observations', async t => {
  const { React, root, ManualFeatureEditor, studioI18n } = mount(t)
  const featureKey = 'supported_voltage'
  const product = {
    revision: 8, featureContract: [{ key: featureKey, name: '适用电压', valueType: 'multi_enum', unit: 'V', required: true }],
    observations: ['380', '660'].map(value => ({ featureKey, value: [value], unit: 'V', evidence: [] }))
  }
  const saves = []
  await React.act(async () => root.render(React.createElement(ManualFeatureEditor, {
    product, featureKey, i18n: studioI18n('zh-CN'), busy: false, onClose: () => {}, onSave: async input => saves.push(input)
  })))
  for (const box of document.querySelectorAll('input[type=checkbox]')) await React.act(async () => box.click())
  const reason = document.querySelector('#manual-reason')
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(reason, '双电压')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await React.act(async () => document.querySelector('button[type=submit]').click())
  assert.deepEqual(saves[0]?.decision, { mode: 'select', value: ['380', '660'], unit: 'V' })
})

test('distinguishes four old review rows from an active batch and explains how to retry them', async t => {
  const { React, root, ProductCoveragePanel, studioI18n } = mount(t)
  const coverage = { mode: 'rows', status: 'needs_attention', canConfirm: false, fingerprint: 'current', nextAction: 'resolve_issues',
    totalRows: 4, assignedRows: 0, excludedRows: 0, pendingRows: 4, reviewRows: 4, automaticRows: 0, productCount: 0,
    blockers: ['product_rows_require_review'], warnings: [], unassignedSourceCount: 0, unreadableSourceCount: 0,
    missingProductRows: [], staleRows: [], unassignedRows: { count: 4, sample: [] } }
  let reads = 0
  globalThis.matchStatusRequest = async () => {
    reads++
    return { item: { summary: coverage, tables: [], sources: [], total: 4, page: 1, pageSize: 20, review: null,
      rows: [1, 2, 3, 4].map(n => ({ rowId: 'row-' + n, tableId: 'order', lineNo: String(n), cells: ['M-' + n],
        assigned: false, status: 'review', revision: 2, reason: 'product_columns_ambiguous' })) } }
  }
  const render = async (summary, canRetry) => React.act(async () => root.render(React.createElement(ProductCoveragePanel, {
    coverage: summary, caseId: 'contract-1', i18n: studioI18n('zh-CN'), canRetry, disabled: false
  })))
  await render(coverage, true)
  assert.equal(reads, 0)
  assert.match(document.body.textContent, /4 行.*重试待处理行.*继续未完成识别/)
  assert.doesNotMatch(document.body.textContent, /其他行继续自动识别/)
  await React.act(async () => document.querySelector('button').click())
  assert.equal(reads, 1)
  assert.match(document.body.textContent, /无法确定产品字段对应的列/)
  assert.doesNotMatch(document.body.textContent, /product_columns_ambiguous/)
  await render(coverage, false)
  assert.doesNotMatch(document.body.textContent, /重试待处理行/)
  await render({ ...coverage, reviewRows: 1, automaticRows: 3, nextAction: 'read_next_batch' }, true)
  assert.match(document.body.textContent, /3 行可继续识别/)
})

test('shows no batch start and only resumes a paused request using its original identity', async t => {
  const { React, root, FeatureBatchControl } = mount(t)
  const actions = []
  globalThis.studioAction = async (...args) => { actions.push(args); return { success: true } }
  const render = async (status, revision, resumeOperationId) => {
    globalThis.matchStatusRequest = async () => ({ item: { status, resumeOperationId, eligible: 2, total: 2, pending: 2,
      running: 0, completed: 0, failed: 0, skipped: 0, page: 1, totalPages: 1 } })
    await React.act(async () => root.render(React.createElement(FeatureBatchControl, { caseId: 'case-1', revision, onUpdated() {} })))
  }
  await render('idle', 1)
  assert.equal(document.querySelectorAll('button').length, 0)
  await render('completed', 2)
  assert.equal(document.querySelectorAll('button').length, 0)
  await render('paused', 3)
  assert.doesNotMatch(document.body.textContent, /恢复提取/)
  await render('paused', 4, 'original-batch')
  assert.deepEqual(actions, [])
  await React.act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === '恢复提取').click())
  assert.deepEqual(actions, [['extract_all_features', { caseId: 'case-1', expectedRevision: 4, operationId: 'original-batch' }]])
  await render('running', 5)
  assert.doesNotMatch(document.body.textContent, /提取全部/)
  await React.act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === '停止后续提取').click())
  assert.deepEqual(actions[1], ['cancel_feature_batch', { caseId: 'case-1' }])
})

test('opens an unmatched product without triggering a search and lets the operator start it', async t => {
  const { React, root, MatchingFooter, ReferenceMatchStatus } = mount(t)
  let matches = 0
  globalThis.matchStatusRequest = async () => ({ item: { status: 'idle' } })
  await React.act(async () => root.render(React.createElement(React.Fragment, null,
    React.createElement(ReferenceMatchStatus, { caseId: 'case-1', productLineId: 'line-1', featuresId: 'features-1', revision: 2 }),
    React.createElement(MatchingFooter, { product: { candidates: [] }, runtime: { phase: 'features_confirmed', artifacts: { features: 'features-1' } },
      permissions: ['match_pbom'], i18n: { t: key => key }, onMatch() { matches++ } }))))
  assert.equal(matches, 0)
  assert.equal(document.querySelector('button').textContent, 'matchStart')
  assert.doesNotMatch(document.body.textContent, /matchRematchHelp/)
  await React.act(async () => document.querySelector('button').click())
  assert.equal(matches, 1)
})

test('matching status resumes polling, preserves the reading version and ignores a departed product response', async t => {
  const { React, root, ReferenceMatchStatus } = mount(t)
  let requests = 0, refreshes = 0
  const props = { caseId: 'auto-case', productLineId: 'auto-motor', featuresId: 'features-1', revision: 2,
    onRefresh: () => { refreshes++ } }
  globalThis.matchStatusRequest = async request => {
    assert.equal(request.parameters.table, 'reference_match_status')
    assert.equal(request.parameters.productLineId, 'auto-motor')
    requests++
    return { item: requests === 1 ? { status: 'pending', featuresId: 'features-1' }
      : { status: 'ready', featuresId: 'features-1', candidateArtifactId: 'candidate-1' } }
  }
  const render = async values => React.act(async () => root.render(React.createElement(ReferenceMatchStatus, values)))
  await render(props)
  assert.match(document.body.textContent, /中断后会自动续跑/)
  await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 4100)) })
  assert.equal(requests, 2)
  assert.match(document.body.textContent, /参考 BOM 候选已生成/)
  assert.equal(refreshes, 0, 'background completion must not replace the pinned reading version')
  await React.act(async () => document.querySelector('button').click())
  assert.equal(refreshes, 1)

  let lateResponse
  globalThis.matchStatusRequest = request => request.parameters.productLineId === 'departed-motor'
    ? new Promise(resolve => { lateResponse = resolve })
    : Promise.resolve({ item: { status: 'failed', featuresId: 'features-2', message: '汽车电机参考资料缺失' } })
  await render({ ...props, productLineId: 'departed-motor', featuresId: 'features-old' })
  await render({ ...props, productLineId: 'current-motor', featuresId: 'features-2' })
  await React.act(async () => lateResponse({ item: { status: 'ready', featuresId: 'features-old', candidateArtifactId: 'old-candidate' } }))
  assert.match(document.querySelector('[role="alert"]').textContent, /汽车电机参考资料缺失/)
  assert.doesNotMatch(document.body.textContent, /参考 BOM 候选已生成/)

  globalThis.matchStatusRequest = async () => ({ item: { status: 'ready', featuresId: 'new-features', candidateArtifactId: 'new-candidate' } })
  await render({ ...props, revision: 3 })
  assert.match(document.body.textContent, /确认版本已变化/)
  assert.equal(refreshes, 1)
})
