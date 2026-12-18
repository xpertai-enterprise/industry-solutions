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
  entryPoints: ['src/lib/remote-components/document-bom-studio/ReferenceMatchStatus.tsx'], bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'match-status-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /bom-lifecycle-flow\/src\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const remoteBridge = { requestData: value => globalThis.matchStatusRequest(value) }'
      : `import React from 'react'; export const Button = ({variant, size, ...props}) => React.createElement('button', props);` }))
  } }] })

test('matching status resumes polling, preserves the reading version and ignores a departed product response', async t => {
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
  const { ReferenceMatchStatus } = compiled.exports
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await React.act(async () => root.unmount())
    delete globalThis.matchStatusRequest
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
    dom.window.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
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
