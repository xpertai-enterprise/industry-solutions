// Run against a built PBOM view: BOM_PLATFORM_DIR=<local host checkout> node --test scripts/pbom-refresh.test.mjs
// Reuses the host's jsdom development dependency; no browser or business API is contacted.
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
const bundle = readFileSync(process.env.PBOM_REFRESH_BUNDLE || resolve(packageRoot, 'src/lib/remote-components/bom-pbom-library/app.js'), 'utf8')
const oldOption = { id: 'auto-v1', label: 'AUTO-MOTOR / 1.0', familyId: 'auto', familyCode: 'AUTO-MOTOR', version: '1.0' }
const newOption = { id: 'auto-v2', label: 'AUTO-MOTOR-DEMO / 2.0', familyId: 'auto-demo', familyCode: 'AUTO-MOTOR-DEMO', version: '2.0' }

async function mount(t, options = [oldOption]) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true })
  const w = dom.window
  Object.assign(w, { TextEncoder, TextDecoder })
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'NodeFilter', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? w : w[key], configurable: true, writable: true })
  }
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.HTMLElement.prototype.scrollIntoView = function () {}
  w.HTMLElement.prototype.hasPointerCapture = () => false
  w.HTMLElement.prototype.setPointerCapture = function () {}
  w.HTMLElement.prototype.releasePointerCapture = function () {}
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  w.React = React
  const client = require('react-dom/client')
  let root
  w.ReactDOM = { ...require('react-dom'), ...client, createRoot: (...args) => (root = client.createRoot(...args)) }
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const originalError = console.error
  console.error = (...args) => {
    // The production JSX shim creates array children without development keys.
    if (typeof args[0] === 'string' && args[0].startsWith('Warning: Each child in a list should have a unique')) return
    originalError(...args)
  }
  const state = { options, imported: false, requests: [], failOptions: false, delayOptions: false, pendingOptions: [], delayPreviews: false, pendingPreviews: [] }
  const send = data => w.dispatchEvent(new w.MessageEvent('message', { data: { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test', ...data } }))
  const reply = (request, data) => send({ type: 'result', requestId: request.requestId, ...data })
  const overview = () => ({ summary: { roots: state.imported ? 6 : 5, expected: 10, missing: 10 }, families: [{ name: 'AUTO-MOTOR', roots: 5, expected: 10, missing: 10 }], familyOptions: state.imported ? ['AUTO-MOTOR', 'AUTO-MOTOR-DEMO'] : ['AUTO-MOTOR'], sources: ['workbook'], items: [], total: 0, generatedAt: new Date().toISOString() })
  w.postMessage = request => {
    state.requests.push(request)
    queueMicrotask(() => {
      if (request.type === 'ready') return send({ type: 'init', locale: 'zh-Hans', initialQuery: {}, theme: { mode: 'light', tokens: {} } })
      if (request.type === 'requestData') {
        const table = request.query.parameters.table
        if (table === 'library') {
          const data = { items: [], total: 0, meta: { superBomOptions: state.options } }
          if (request.query.pageSize === 1 && state.delayOptions) { state.pendingOptions.push(() => reply(request, data)); return }
          return reply(request, request.query.pageSize === 1 && state.failOptions ? { success: false, message: '版本服务暂不可用' } : data)
        }
        return reply(request, table === 'overview' ? { item: overview() } : { items: [], total: 0 })
      }
      if (request.type === 'executeFileAction') {
        if (request.actionKey === 'preview_pbom_workbook') {
          const respond = () => reply(request, { success: true, data: { canCommit: true, fileName: request.file.name, nodes: [], features: [] } })
          if (state.delayPreviews) state.pendingPreviews.push(respond)
          else respond()
        } else if (request.actionKey === 'import_pbom_workbook') {
          state.imported = true
          reply(request, { success: true, data: { status: 'succeeded' } })
        }
      }
      if (request.type === 'invokeClientCommand') reply(request, { success: true })
    })
  }
  const settle = async (action = () => {}) => React.act(async () => { action(); await new Promise(resolve => setTimeout(resolve, 20)) })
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
  const button = text => [...w.document.querySelectorAll('button')].find(node => node.textContent.trim() === text)
  const click = async node => { assert.ok(node, 'Expected a visible control'); await settle(() => node.click()) }
  const openSelect = async node => { assert.ok(node); await settle(() => node.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))) }
  const select = async (trigger, label) => {
    await openSelect(trigger)
    await click([...w.document.querySelectorAll('[role="option"]')].find(node => node.textContent.trim() === label))
  }
  const openUpload = async () => {
    await openSelect(w.document.querySelector('[aria-label="导入"]'))
    await click([...w.document.querySelectorAll('[role="menuitem"]')].find(node => node.textContent === '上传工作簿'))
    assert.ok(w.document.querySelector('[role="dialog"]'))
  }
  const target = () => w.document.querySelector('[role="dialog"] [role="combobox"]')
  const chooseFile = async () => {
    const file = new w.File(['fixture'], '汽车驱动电机.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    file.arrayBuffer = async () => new ArrayBuffer(8)
    const input = w.document.querySelector('input[type="file"]')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await settle(() => input.dispatchEvent(new w.Event('change', { bubbles: true })))
  }
  return { w, state, settle, button, click, select, openUpload, target, chooseFile }
}

test('opening the workbook dialog refreshes versions, clears failures, and ignores a previous opening response', async t => {
  const app = await mount(t)
  app.state.options = [newOption]
  await app.openUpload()
  await app.select(app.target(), newOption.label)
  assert.equal(app.target().textContent, newOption.label)
  await app.click(app.button('取消'))
  app.state.failOptions = true
  await app.openUpload()
  assert.match(app.w.document.querySelector('[role="dialog"]').textContent, /版本服务暂不可用/)
  assert.equal(app.button('确认导入').disabled, true)
  app.state.failOptions = false
  await app.click(app.button('重新加载版本'))
  await app.select(app.target(), newOption.label)
  await app.click(app.button('取消'))

  app.state.options = [oldOption]; app.state.delayOptions = true
  await app.openUpload()
  assert.equal(app.target().disabled, true)
  await app.click(app.button('取消'))
  app.state.delayOptions = false; app.state.options = [newOption]
  await app.openUpload()
  await app.settle(() => app.state.pendingOptions[0]())
  await app.select(app.target(), newOption.label)
  assert.equal(app.target().textContent, newOption.label)
})

test('successful workbook import updates overview count and families without remounting or resetting filters', async t => {
  const app = await mount(t, [newOption])
  await app.select(app.w.document.querySelector('[aria-label="来源系统"]'), 'workbook')
  const panel = app.w.document.querySelector('[data-testid="pbom-overview"]')
  app.state.options = [newOption]
  await app.openUpload()
  await app.select(app.target(), newOption.label)
  await app.chooseFile()
  assert.equal(app.button('确认导入').disabled, false)
  const before = app.state.requests.filter(r => r.type === 'requestData' && r.query.parameters.table === 'overview').length
  await app.click(app.button('确认导入'))
  const requests = app.state.requests.filter(r => r.type === 'requestData' && r.query.parameters.table === 'overview')
  assert.ok(requests.length > before, 'The mounted overview must reload after import')
  assert.equal(requests.at(-1).query.parameters.sourceSystem, 'workbook')
  assert.equal(app.w.document.querySelector('[data-testid="pbom-overview"]'), panel)
  const metric = [...panel.querySelectorAll('h2')].find(node => node.textContent === '有效 PBOM')
  assert.equal(metric.nextElementSibling.textContent, '6')
  await app.select(app.w.document.querySelector('[aria-label="产品族"]'), 'AUTO-MOTOR-DEMO')
  assert.equal(app.state.requests.filter(r => r.type === 'executeFileAction' && r.actionKey === 'import_pbom_workbook').length, 1)
})

test('changing target uses the new version and rejects an older preview result', async t => {
  const app = await mount(t, [oldOption, newOption])
  app.state.options = [oldOption, newOption]
  await app.openUpload()
  await app.select(app.target(), oldOption.label)
  app.state.delayPreviews = true
  await app.chooseFile()
  await app.select(app.target(), newOption.label)
  const previews = app.state.requests.filter(r => r.type === 'executeFileAction' && r.actionKey === 'preview_pbom_workbook')
  assert.deepEqual(previews.map(r => r.input.superBomVersionId), [oldOption.id, newOption.id])
  await app.settle(() => app.state.pendingPreviews[0]())
  assert.equal(app.button('确认导入').disabled, true, 'Old preview cannot enable importing into another version')
  await app.settle(() => app.state.pendingPreviews[1]())
  assert.equal(app.button('确认导入').disabled, false)
})
