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
  entryPoints: ['src/lib/remote-components/document-bom-studio/StudioEditForm.tsx'], bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'product-edit-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onResolve({ filter: /PbomReferenceFields$/ }, () => ({ path: 'reference', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const remoteBridge = { requestData: () => { throw new Error("Unexpected source request") } }'
      : path === 'reference' ? 'export const PbomReferenceFields = () => null'
        : `import React from 'react';
          export const Input = props => React.createElement('input', props);
          export const Textarea = props => React.createElement('textarea', props);
          export const Label = props => React.createElement('label', props);
          export const Button = ({variant, size, ...props}) => React.createElement('button', props);
          export const Select = ({children}) => React.createElement('div', null, children);
          export const SelectTrigger = Select, SelectContent = Select, SelectItem = Select, SelectValue = () => null;` }))
  } }] })

test('product correction submits its displayed row revision and retains it across background refreshes', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Element', 'Event', 'FormData']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true })
  }
  const React = require('react'), { createRoot } = require('react-dom/client')
  const compiled = new Module(resolve(packageRoot, 'product-edit-form-test.cjs'))
  compiled.filename = resolve(packageRoot, 'product-edit-form-test.cjs')
  compiled.paths = Module._nodeModulePaths(packageRoot)
  compiled._compile(bundle.outputFiles[0].text, compiled.filename)
  const { EditForm } = compiled.exports
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await React.act(async () => root.unmount())
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    dom.window.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  const evidence = { sourceId: 'auto-source', sourceRevision: 'source-v1', chunkId: 'row-1', quote: '汽车驱动电机 2 EA' }
  const product = { id: 'auto-product', revision: 2, intakeRowRevision: 7, featureContract: [], materialRequests: [], changeIntents: [],
    input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 2, unit: 'EA', sourceReferences: [evidence],
      rawExtraction: { schemaVersion: 1, rows: [{ rowId: 'source-row-1', sourceRevision: 'source-v1' }] } } }
  const runtime = { sources: [{ id: 'auto-source', name: '汽车合同', revision: 'source-v1', chunks: [{ id: 'row-1', text: evidence.quote }] }] }
  const saved = []
  const props = { kind: 'product', caseId: 'auto-case', product, runtime, busy: false, i18n: { t: key => key }, onSave: (...args) => saved.push(args) }
  const settle = action => React.act(async () => { action(); await new Promise(resolve => setTimeout(resolve, 0)) })
  const submit = () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle(() => root.render(React.createElement(EditForm, { ...props, key: 'first-open' })))
  document.querySelector('input[name="name"]').value = '已校正的汽车驱动电机'
  await settle(submit)
  assert.equal(saved[0][0], 'upsert_product')
  assert.equal(saved[0][1].expectedRevision, 2)
  assert.equal(saved[0][1].expectedRowRevision, 7)
  assert.equal(saved[0][1].product.name, '已校正的汽车驱动电机')
  assert.deepEqual(saved[0][1].product.rawExtraction, product.input.rawExtraction)

  const refreshed = { ...product, revision: 3, intakeRowRevision: 8 }
  await settle(() => root.render(React.createElement(EditForm, { ...props, product: refreshed, key: 'first-open' })))
  await settle(submit)
  assert.equal(saved[1][1].expectedRevision, 2)
  assert.equal(saved[1][1].expectedRowRevision, 7, 'an old edit must not silently acquire the latest concurrency token')
  assert.equal(saved[1][1].product.name, '已校正的汽车驱动电机')

  await settle(() => root.render(React.createElement(EditForm, { ...props, product: refreshed, key: 'reopened' })))
  await settle(submit)
  assert.equal(saved[2][1].expectedRevision, 3)
  assert.equal(saved[2][1].expectedRowRevision, 8)

  await settle(() => root.render(React.createElement(EditForm, { ...props, product: { ...product, intakeRowRevision: undefined }, key: 'legacy' })))
  await settle(submit)
  assert.ok(!Object.hasOwn(saved[3][1], 'expectedRowRevision'), 'legacy products without a row ledger retain their existing write contract')
})
