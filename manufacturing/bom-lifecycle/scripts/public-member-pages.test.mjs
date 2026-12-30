// Run after build with BOM_PLATFORM_DIR and NODE_PATH pointing to the host checkout and its node_modules.
// Exercise the packaged iframe and host bridge without a browser, member credentials or a business API.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import test from 'node:test'

const require = createRequire(import.meta.url)
const platform = process.env.BOM_PLATFORM_DIR ? createRequire(resolve(process.env.BOM_PLATFORM_DIR, 'package.json')) : require
const { JSDOM, VirtualConsole } = platform('jsdom')
const { loadRemoteComponent } = require('../dist/lib/view/master-data-view.helpers.js')
const id = '10000000-0000-4000-8000-000000000000'
const first = '10000000-0000-4000-8000-000000000001'
const project = { id, title: '电机采购', caseNo: 'CASE-1', viewKey: 'bom_lifecycle_contract_bom_studio',
  flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2 }
const { createChangeTreePreview } = require('../dist/lib/document-bom/change-tree-preview.js')
const { studioRuntimeSchema } = require('../dist/lib/document-bom/runtime/ui-contracts.js')

function result(panel, query) {
  const table = query.parameters?.table
  const meta = { readOnly: true }
  if (table === 'case_project') return { item: { projectId: id, projectName: project.title, case: project, readOnly: true, status: 'ready' } }
  if (panel === 'studio') {
    assert.equal(query.selectionId, id)
    const item = createChangeTreePreview()
    item.case.id = id
    item.mode = 'live'
    const product = item.products[0]
    product.id = first
    item.products = [product]
    item.actions = []
    if (['studio_bootstrap', 'studio_products'].includes(table)) return { bootstrap: {
      mode: 'live', case: item.case, blueprint: item.blueprint, total: 1, sources: [],
      products: [{ id: first, lineNo: '1', name: product.name, model: 'AUTO-MOTOR', phase: 'plan_draft', revision: 1, nextTab: 'changes' }]
    } }
    const runtime = studioRuntimeSchema.parse({
      productsConfirmed: true, caseRevision: 1, completed: false, sources: [], contexts: [], cases: [], permissions: [],
      products: [{ id: first, revision: 1, phase: 'plan_draft',
        input: { lineNo: '1', name: '电机', model: 'AUTO-MOTOR', orderQuantity: 1, unit: 'EA',
          sourceReferences: [{ sourceId: id, sourceRevision: '1', chunkId: 'motor', quote: '电机' }] },
        artifacts: {}, observations: [], changeIntents: [], extractionComplete: true, materialRequests: [], featureContract: [] }]
    })
    return { item, runtime, meta }
  }
  if (['cases', 'case_scopes'].includes(table)) return { items: [project], total: 1, meta }
  if (table === 'flow_case') return { item: { overview: { ...project, nodes: [] } }, meta }
  if (table === 'workbench') return { item: { case: project, gates: {} }, meta }
  if (table === 'overview') return { item: null, meta }
  assert.ok(['library', 'effective_documents', 'extraction_runs', 'price_lists'].includes(table), String(table))
  return { items: [], total: 0, meta }
}

async function mount(t, entry, panel) {
  const { html } = await loadRemoteComponent(entry, 'BOM', { publicWorkbenchOnly: true })
  const errors = [], requests = [], messages = []
  const console = new VirtualConsole()
  console.on('jsdomError', error => errors.push(error.detail || error))
  let failSearch = false
  const dom = new JSDOM(html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ''), { url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: console,
    beforeParse(w) {
      Object.assign(w, { TextEncoder, TextDecoder, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } })
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
      w.HTMLElement.prototype.scrollTo = w.HTMLElement.prototype.scrollIntoView = function () {}
      w.HTMLElement.prototype.hasPointerCapture = () => false
      const send = message => w.dispatchEvent(new w.MessageEvent('message', { data: {
        channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test', ...message
      } }))
      w.postMessage = request => {
        messages.push(request.type)
        queueMicrotask(() => {
          try {
            if (request.type === 'ready') return send({ type: 'init', locale: 'zh-Hans', initialQuery: {} })
            if (request.type !== 'requestData') return
            const { query, requestId } = request
            requests.push(query)
            if (failSearch && query.search) return send({ type: 'error', requestId, message: 'HTTP 400: {"i18nKey":"ViewExtension.Errors.Search"}' })
            send({ type: 'result', requestId, ...result(panel, query) })
          } catch (error) { errors.push(error) }
        })
      }
    } })
  const w = dom.window
  const doc = w.document
  const all = selector => [...doc.querySelectorAll(selector)]
  const check = () => {
    if (errors.length) throw errors[0]
    assert.equal(!!doc.querySelector('input[type=file]:not(:disabled),[contenteditable=true]'), false)
    const active = all('button:not(:disabled)').map(node => node.textContent).join(' ')
    assert.doesNotMatch(active, /确认锁定|生成报价|新建 Case|重新识别|上传文件|导出报价|确认复用|提交审核/)
    assert.deepEqual(messages.filter(type => !['ready', 'requestData', 'resize'].includes(type)), [])
  }
  const settle = async action => { action?.(); await wait(60); check() }
  t.after(() => { try { check() } finally { w.close() } })
  const byText = (selector, label) => all(selector).find(element => element.textContent.trim() === label)
  const click = label => settle(() => { const button = byText('button', label); assert.ok(button, label); button.click() })
  const select = tab => settle(() => tab.dispatchEvent(new w.MouseEvent('mousedown', { button: 0, bubbles: true })))
  const search = value => settle(() => {
    const input = doc.querySelector('input:not([type=hidden])')
    assert.ok(input)
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle()
  await settle()
  assert.ok(requests.length, 'no public read')
  return { doc, all, byText, click, settle, select, search, requests, fail: next => { failSearch = next } }
}

for (const [entry, panel, target] of [
  ['bom-lifecycle-document-center', 'documents', 'document-center-list'],
  ['bom-lifecycle-flow', 'flow', 'bom-lifecycle-flow'],
  ['bom-node-workbench', 'nodes', 'bom-node-workbench'],
  ['bom-pbom-library', 'pbom', 'pbom-library-view'],
  ['bom-quotation-workbench', 'quotation', 'quotation-command-bar']
]) test(entry + ' uses the member view and reads only a project panel', async t => {
  const { doc, all, settle, select, search, requests } = await mount(t, entry, panel)
  const content = () => doc.getElementById('root').textContent
  assert.ok(doc.querySelector('[data-testid="' + target + '"]'), content().slice(0, 180))
  const expected = { flow: 'flow_case', nodes: 'flow_case', documents: 'effective_documents', pbom: 'library', quotation: 'workbench' }
  assert.ok(requests.some(r => r.parameters.table === expected[panel]), JSON.stringify(requests))
})

test('live studio navigates nine steps without any write requests', async t => {
  const { doc, all, select, requests } = await mount(t, 'bom-contract-bom-studio', 'studio')
  const tabs = () => all('[role=tablist]').find(list => list.textContent.includes('校验锁定'))?.querySelectorAll('[role=tab]') ?? []
  assert.equal(tabs().length, 9, doc.getElementById('root').textContent.slice(0, 180))
  for (let i = 0; i < 9; i++) {
    await select(tabs()[i])
    assert.equal(tabs()[i].getAttribute('aria-selected'), 'true', String(i))
  }
  assert.ok(requests.some(r => r.parameters?.table === 'studio_bootstrap'))
  assert.ok(requests.every(r => !r.selectionId || r.selectionId === id))
})
