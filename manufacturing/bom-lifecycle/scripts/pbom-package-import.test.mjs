import assert from 'node:assert/strict'
import { createRequire, Module } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../', import.meta.url)), require = createRequire(resolve(root, 'package.json'))
const platformRequire = process.env.BOM_PLATFORM_DIR ? createRequire(resolve(process.env.BOM_PLATFORM_DIR, 'package.json')) : require
const { JSDOM } = platformRequire('jsdom'), { build } = require('esbuild')
const result = await build({ absWorkingDir: root, entryPoints: ['src/lib/remote-components/bom-pbom-library/src/PbomPackageImport.tsx'],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'pbom-package-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? `export const remoteBridge = {executeAction: (...args) => globalThis.pbomPackageAction(...args)};
         export const objectValue = v => v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
         export const stringValue = v => typeof v === 'string' ? v : '';`
      : `import React from 'react';
         export const Button = ({variant, size, ...props}) => React.createElement('button', props);
         export const Input = props => React.createElement('input', props);
         export const Dialog = ({open, children}) => open ? children : null;
         export const DialogContent = props => React.createElement('div', props), DialogDescription = DialogContent,
           DialogHeader = DialogContent, DialogTitle = DialogContent, DialogFooter = DialogContent;` }))
  } }] })
const compiled = new Module(resolve(root, 'pbom-package-test.cjs'))
compiled.filename = resolve(root, 'pbom-package-test.cjs'); compiled.paths = Module._nodeModulePaths(root)
compiled._compile(result.outputFiles[0].text, compiled.filename)
const { PbomPackageImport } = compiled.exports
const React = require('react'), { createRoot } = require('react-dom/client')
const single = index => ({ format: 'pbom-object-features', schemaVersion: 2, root: { name: `汽车电动机${index}`, itemNumber: `AUTO-MOTOR-${index}` }, nodes: [{ nodeKey: 'root' }], features: [{ featureKey: 'power' }] })
const batch = { format: 'pbom-object-features-batch', schemaVersion: 1, packages: [1, 2, 3, 4].map(single) }

test('previews independent PBOMs, retries one submission, preserves singles and ignores stale file reads', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' }), descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Element', 'Event']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true })
  }
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT; globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const mounted = createRoot(document.getElementById('root')), calls = [], selected = []
  let reply = { success: false, message: '临时请求失败' }, closed = 0
  globalThis.pbomPackageAction = async (action, input) => { calls.push({ action, input }); return reply }
  const props = { open: true, onClose: () => { closed++ }, onSaved: async id => { selected.push(id) } }
  const render = open => React.act(async () => mounted.render(React.createElement(PbomPackageImport, { ...props, open })))
  const upload = file => {
    const input = document.querySelector('input[type="file"]')
    Object.defineProperty(input, 'files', { configurable: true, value: file ? [file] : [] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const file = value => ({ name: '汽车PBOM.json', size: 512, text: async () => JSON.stringify(value) })
  const submit = () => [...document.querySelectorAll('button')].find(button => button.textContent.startsWith('导入'))
  t.after(async () => {
    await React.act(async () => mounted.unmount()); globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    delete globalThis.pbomPackageAction; dom.window.close()
    for (const [key, descriptor] of descriptors) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  })
  await render(true)
  await React.act(async () => upload(file(batch)))
  assert.match(document.body.textContent, /4 个独立 PBOM · 4 个节点 · 4 条特征值/)
  assert.equal(document.querySelectorAll('li').length, 4)
  assert.equal(submit().textContent, '导入 4 个 PBOM')
  await React.act(async () => submit().click())
  assert.match(document.querySelector('[role="alert"]').textContent, /临时请求失败/)
  assert.equal(closed, 0)
  reply = { success: true, data: { roots: [1, 2, 3, 4].map(id => ({ id: `root-${id}` })) } }
  await React.act(async () => submit().click())
  assert.equal(calls[0].action, 'import_pbom_object_package')
  assert.deepEqual(calls[0].input.package, batch)
  assert.equal(calls[0].input.requestId, calls[1].input.requestId)
  assert.deepEqual(selected, ['root-1'])
  assert.equal(closed, 1)

  await render(false); await render(true)
  assert.equal(submit().disabled, true)
  await React.act(async () => upload(file(single(1))))
  reply = { success: true, data: { root: { id: 'single-root' } } }
  await React.act(async () => submit().click())
  assert.deepEqual(selected, ['root-1', 'single-root'])
  assert.notEqual(calls[2].input.requestId, calls[1].input.requestId)
  await React.act(async () => upload(file({ ...batch, packages: [] })))
  assert.equal(submit().disabled, true)
  assert.ok(document.querySelector('[role="alert"]'))
  await React.act(async () => upload({ ...file(batch), size: 20 * 1024 * 1024 + 1 }))
  assert.match(document.querySelector('[role="alert"]').textContent, /20 MB/)

  let finish
  await React.act(async () => upload({ name: '旧文件.json', size: 512, text: () => new Promise(resolve => { finish = resolve }) }))
  await React.act(async () => upload(file(single(2))))
  await React.act(async () => finish(JSON.stringify(batch)))
  assert.equal(document.querySelectorAll('li').length, 1)
  assert.match(document.body.textContent, /汽车电动机2/)
  await React.act(async () => upload({ name: '旧文件.json', size: 512, text: () => new Promise(resolve => { finish = resolve }) }))
  await render(false); await render(true)
  await React.act(async () => finish(JSON.stringify(batch)))
  assert.equal(submit().disabled, true)
})
