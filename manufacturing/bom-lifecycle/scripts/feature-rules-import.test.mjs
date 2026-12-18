import assert from 'node:assert/strict'
import { createRequire, Module } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../', import.meta.url)), require = createRequire(resolve(root, 'package.json'))
const platformRequire = process.env.BOM_PLATFORM_DIR ? createRequire(resolve(process.env.BOM_PLATFORM_DIR, 'package.json')) : require
const { JSDOM } = platformRequire('jsdom'), { build } = require('esbuild')
const result = await build({ absWorkingDir: root, stdin: { contents: `
  export { FeatureDerivationEditor } from './src/lib/remote-components/bom-super-bom/src/feature-derivation-editor';
  export { exportFeatureRulesExcel } from './src/lib/remote-components/bom-super-bom/src/feature-derivation-excel';
  export { emptySuperBomModel, superBomModelSchema } from './src/lib/domain/super-bom-model';`, resolveDir: root },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'rules-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onResolve({ filter: /extraction-rule-view$/ }, () => ({ path: 'response', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const remoteBridge = {executeAction: () => {throw Error("Import must not save or publish")}}; export const objectValue = v => v'
      : path === 'response' ? 'export const actionResponseMessage = () => "Failed"'
        : `import React from 'react';
          export const Button = ({variant, size, ...props}) => React.createElement('button', props);
          export const Input = props => React.createElement('input', props), Textarea = props => React.createElement('textarea', props);
          export const Dialog = ({open, children}) => open ? children : null;
          export const DialogContent = ({children}) => children, DialogDescription = DialogContent, DialogHeader = DialogContent, DialogTitle = DialogContent;
          export const Label = DialogContent, Select = DialogContent, SelectContent = DialogContent, SelectItem = DialogContent, SelectTrigger = DialogContent, SelectValue = () => null;` }))
  } }] })
const compiled = new Module(resolve(root, 'feature-rules-test.cjs'))
compiled.filename = resolve(root, 'feature-rules-test.cjs'); compiled.paths = Module._nodeModulePaths(root)
compiled._compile(result.outputFiles[0].text, compiled.filename)
const { FeatureDerivationEditor, exportFeatureRulesExcel, emptySuperBomModel, superBomModelSchema } = compiled.exports
const React = require('react'), { createRoot } = require('react-dom/client')

test('rules import stages changes, respects read-only and refuses stale file reads', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' }), descriptors = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Element', 'Event']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true })
  }
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT; globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const mounted = createRoot(document.getElementById('root'))
  t.after(async () => {
    await React.act(async () => mounted.unmount()); globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    dom.window.close()
    for (const [key, descriptor] of descriptors) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  })
  const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: ['rotation', 'plate'].map(key => ({ key, name: key, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'string', purposes: ['configuration_input'] })),
    featureAssignments: ['rotation', 'plate'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })) })
  const rule = { id: 'AUTO-ROTATION', name: '汽车方向', kind: 'value_mapping', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true,
    bidirectional: true, mappings: [{ from: '双', to: '双向' }], rationale: '汽车方向标识规则', evidenceIds: [] }
  const data = new Uint8Array(exportFeatureRulesExcel({ ...model, featureDerivations: [rule] })).buffer, updates = []
  const sourceOnly = { ...model, featureDefinitions: model.featureDefinitions.filter(f => f.key === 'rotation'), featureAssignments: model.featureAssignments.filter(f => f.key === 'rotation') }
  const props = { model: sourceOnly, versionId: 'auto-v1', revision: 1, editable: true, onChange: value => updates.push(value), onDirty() {}, locale: 'zh-CN' }
  const render = override => React.act(async () => mounted.render(React.createElement(FeatureDerivationEditor, { ...props, ...override })))
  const button = label => [...document.querySelectorAll('button')].find(item => item.textContent === label)
  const upload = file => {
    const input = document.querySelector('input[type="file"]')
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  await render()
  assert.ok(button('下载模板')); assert.ok(button('导出规则')); assert.equal(button('导入规则').disabled, false)
  const downloads = [], oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL
  URL.createObjectURL = blob => { downloads.push({ blob }); return 'blob:auto-rules' }
  URL.revokeObjectURL = () => {}
  dom.window.HTMLAnchorElement.prototype.click = function () { downloads.at(-1).name = this.download }
  t.after(() => { URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke })
  await React.act(async () => button('下载模板').click())
  assert.equal(downloads[0].name, '特征规则模板.xlsx')
  const XLSX = require('xlsx'), template = XLSX.read(await downloads[0].blob.arrayBuffer(), { type: 'array' })
  assert.deepEqual(XLSX.utils.sheet_to_json(template.Sheets['规则']), [])
  assert.equal(XLSX.utils.sheet_to_json(template.Sheets['可用特征']).length, 1)
  await React.act(async () => button('导出规则').click())
  assert.equal(downloads[1].name, '特征规则-auto-v1.xlsx')
  await React.act(async () => upload({ size: data.byteLength, arrayBuffer: async () => data }))
  assert.equal(updates.length, 1)
  assert.deepEqual(updates[0].featureDerivations, [rule])
  assert.equal(updates[0].featureDefinitions.length, 2)
  assert.equal(updates[0].featureAssignments.length, 2)
  assert.equal(updates[0].featureAssignments.find(a => a.key === 'plate').matchPolicy.missingPolicy, 'ignore')
  assert.doesNotThrow(() => superBomModelSchema.parse(updates[0]))
  assert.match(document.querySelector('[role="status"]').textContent, /请检查并保存模型/)

  await render({ editable: false })
  assert.equal(button('导入规则').disabled, true)
  assert.equal(button('导出规则').disabled, false)
  await React.act(async () => upload({ size: data.byteLength, arrayBuffer: async () => data }))
  assert.equal(updates.length, 1)

  for (const changed of [{ versionId: 'auto-v2' }, { revision: 2 }, { model: { ...model } }, { editable: false }]) {
    await render()
    let finish
    await React.act(async () => upload({ size: data.byteLength, arrayBuffer: () => new Promise(resolve => { finish = resolve }) }))
    assert.equal(button('导入规则').disabled, true)
    await render(changed)
    await React.act(async () => finish(data))
    assert.equal(updates.length, 1, 'stale import must not alter another version or a changed model')
    assert.match(document.querySelector('[role="alert"]').textContent, /已改变/)
  }
  await render()
  await React.act(async () => upload({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) }))
  assert.equal(updates.length, 1)
  assert.ok(document.querySelector('[role="alert"]'))
})
