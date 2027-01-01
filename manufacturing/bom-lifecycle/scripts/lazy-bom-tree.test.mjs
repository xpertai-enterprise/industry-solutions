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
const studio = './src/lib/remote-components/document-bom-studio'
const bundle = await build({ absWorkingDir: packageRoot, stdin: {
  contents: `export { BomTree } from '${studio}/BomTree'
    export { studioI18n } from '${studio}/i18n'`, resolveDir: packageRoot },
  bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'local-ui-and-data', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /bom-lifecycle-flow\/src\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onResolve({ filter: /\/StudioShell$/ }, () => ({ path: 'shell', namespace: 'shell' }))
    build.onLoad({ filter: /.*/, namespace: 'shell' }, () => ({ contents: 'export const StudioShell = ({ editor }) => editor' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const remoteBridge = { requestData: value => globalThis.bomTreeTestRequest(value) }'
      : `import React from 'react';
        export const Icon = () => null;
        const Tab = React.createContext(null)
        export const Tabs = ({ onValueChange, children }) => React.createElement(Tab.Provider, { value: onValueChange }, children)
        export const TabsList = React.Fragment
        export const TabsTrigger = ({value, children}) => {
          const change = React.useContext(Tab)
          return React.createElement('button', {onClick: () => change(value)}, children)
        }
        export const Input = React.forwardRef((props, ref) => React.createElement('input', { ...props, ref }));
        export const Button = ({variant, size, ...props}) => React.createElement('button', props);
        export const Badge = ({variant, ...props}) => React.createElement('span', props);
        export const cn = (...values) => values.filter(Boolean).join(' ');` }))
  } }] })

function setup(t) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true })
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Element', 'Event', 'MouseEvent']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true })
  }
  const React = require('react')
  const { createRoot } = require('react-dom/client')
  const compiled = new Module(resolve(packageRoot, 'lazy-bom-test.cjs'))
  compiled.filename = resolve(packageRoot, 'lazy-bom-test.cjs')
  compiled.paths = Module._nodeModulePaths(packageRoot)
  compiled._compile(bundle.outputFiles[0].text, compiled.filename)
  const { studioI18n } = compiled.exports
  const i18n = studioI18n('zh-CN')
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const errors = [], originalError = console.error
  console.error = (...args) => errors.push(args)
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await React.act(async () => root.unmount())
    delete globalThis.bomTreeTestRequest
    console.error = originalError
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    dom.window.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  const settle = action => React.act(async () => { action(); await new Promise(resolve => setTimeout(resolve, 0)) })
  const submit = () => settle(() => document.querySelector('[role="search"] button').click())
  const enter = isComposing => settle(() => document.querySelector('input').dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 'Enter', isComposing, bubbles: true, cancelable: true })))
  const fill = value => settle(() => {
    const input = document.querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return { ...compiled.exports, React, root, i18n, settle, submit, enter, fill, errors }
}

test('search reveals a deep BOM hit and can load its children from the same immutable version', async t => {
  const { React, root, BomTree, i18n, settle, submit, enter, fill, errors } = setup(t)
  const node = (key, parentKey, childCount) => ({ key, parentKey, childCount, name: { zh_Hans: key, en_US: key }, materialNo: key, quantity: 1, unit: 'EA', change: 'unchanged' })
  const motor = node('car-motor', null, 1), housing = node('housing', 'car-motor', 1)
  const assembly = node('seal-assembly', 'housing', 1), seal = node('seal', 'seal-assembly', 0)
  const requests = []
  globalThis.bomTreeTestRequest = async request => {
    requests.push(request)
    assert.equal(request.parameters.artifactId, 'frozen-bom-1')
    assert.equal(request.parameters.productLineId, 'product-1')
    const nodes = request.search ? [motor, housing, assembly] : [motor, housing, assembly, seal]
    return { item: { artifactId: 'frozen-bom-1', nodes, total: 4, matching: 1, page: 1, pageSize: 50, hasMore: false, globalIssues: ['汽车电机整体验证待处理'] } }
  }
  await settle(() => root.render(React.createElement(BomTree, { nodes: [motor, housing],
    version: { caseId: 'case-1', productLineId: 'product-1', artifactId: 'frozen-bom-1', total: 4, globalIssues: ['汽车电机整体验证待处理'] },
    i18n })))
  assert.equal(document.querySelector('[data-node-key="seal-assembly"]'), null)
  assert.ok(document.querySelector('[role="status"]').textContent.includes('汽车电机整体验证待处理'), 'global checks must be visible before any expansion request')
  await fill('seal-assembly')
  assert.equal(document.querySelector('form'), null, 'a scripts-only iframe forbids form submission')
  await enter(true)
  assert.equal(requests.length, 0, 'confirming a Chinese IME candidate must not submit')
  await enter(false)
  assert.equal(requests[0].search, 'seal-assembly')
  const found = document.querySelector('[data-node-key="seal-assembly"]')
  assert.ok(found, 'the matching node must be visible without manually opening ancestors')
  await settle(() => found.querySelector('button').click())
  assert.equal(requests[1].parameters.parentKey, 'seal-assembly')
  assert.ok(document.querySelector('[data-node-key="seal"]'), 'children of a branch found through search remain loadable')
  let completeSearch
  globalThis.bomTreeTestRequest = () => new Promise(resolve => { completeSearch = resolve })
  await submit()
  const clear = [...document.querySelectorAll('button')].find(button => button.textContent === '清除')
  assert.ok(clear)
  await settle(() => clear.click())
  await settle(() => completeSearch({ item: { artifactId: 'frozen-bom-1', nodes: [motor, housing, assembly], total: 4, matching: 1, page: 1, pageSize: 50, hasMore: false } }))
  assert.ok(!document.body.textContent.includes('匹配 1 项'), 'a late search response must not restore a cleared result')
  assert.ok(document.querySelector('[role="status"]').textContent.includes('汽车电机整体验证待处理'), 'clearing search must not hide pinned global checks')
  await fill('seal-assembly')
  await submit()
  const completeOldVersion = completeSearch
  await settle(() => root.render(React.createElement(BomTree, { nodes: [motor, housing],
    version: { caseId: 'case-1', productLineId: 'product-1', artifactId: 'frozen-bom-2', total: 4, globalIssues: [] },
    i18n })))
  assert.equal(document.querySelector('[role="status"]'), null, 'an explicit version change must discard old global checks')
  assert.equal(document.querySelector('[role="search"] button').disabled, false, 'a pending old-version request must not block the refreshed version')
  await settle(() => completeOldVersion({ item: { artifactId: 'frozen-bom-1', nodes: [motor, housing, assembly], total: 4, matching: 1, page: 1, pageSize: 50, hasMore: false, globalIssues: ['旧版整体问题'] } }))
  assert.equal(document.querySelector('[role="status"]'), null, 'a late old-version response must not attach its issues to the refreshed tree')
  await fill('方向牌')
  globalThis.bomTreeTestRequest = async () => { throw new Error('HTTP 400: {"message":"此视图不支持搜索","i18nKey":"ViewExtension.Errors.Search"}') }
  await submit()
  assert.doesNotMatch(document.body.textContent, /HTTP|ViewExtension|此视图不支持搜索|i18nKey/)
  assert.match(document.querySelector('[role="alert"]').textContent, /暂时无法搜索/)
  assert.ok(document.querySelector('[data-node-key="car-motor"]'))
  await settle(() => [...document.querySelectorAll('button')].find(button => button.textContent === '清除').click())
  assert.equal(document.querySelector('[role="alert"]'), null)
  globalThis.bomTreeTestRequest = async () => ({ item: { artifactId: 'frozen-bom-2', nodes: [], total: 4, matching: 0, page: 1, pageSize: 50, hasMore: false } })
  await fill('方向牌')
  await submit()
  assert.match(document.querySelector('[role="status"]').textContent, /未找到匹配的物料.*成品特征/)
  assert.equal(document.querySelector('[role="alert"]'), null)
  assert.deepEqual(errors, [], 'expansion must not update a parent component from a state updater')
})
