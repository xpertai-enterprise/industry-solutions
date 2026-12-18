import assert from 'node:assert/strict'
import { createRequire, Module } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(resolve(root, 'package.json'))
const { build } = require('esbuild')
const result = await build({ absWorkingDir: root, entryPoints: ['src/lib/remote-components/bom-lifecycle-application-management/src/EvaluationModelCard.tsx'],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'], plugins: [{ name: 'card-test', setup(build) {
    build.onResolve({ filter: /^@xpert-ai\/plugin-shadcn-ui$/ }, () => ({ path: 'ui', namespace: 'test' }))
    build.onResolve({ filter: /\/bridge$/ }, () => ({ path: 'bridge', namespace: 'test' }))
    build.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: path === 'bridge'
      ? 'export const stringValue = v => typeof v === "string" ? v : ""'
      : `import React from 'react';
        const Box = ({children}) => React.createElement('div', null, children);
        export const Badge = Box, SelectContent = Box, SelectTrigger = Box, SelectItem = Box;
        export const SelectValue = () => null;
        export const Select = ({children}) => React.createElement('div', {role:'combobox'}, children);
        export const Button = ({children, disabled}) => React.createElement('button', {disabled}, children);` }))
  } }] })
const compiled = new Module(resolve(root, 'evaluation-card-test.cjs'))
compiled.filename = resolve(root, 'evaluation-card-test.cjs'); compiled.paths = Module._nodeModulePaths(root)
compiled._compile(result.outputFiles[0].text, compiled.filename)
const { EvaluationModelCard } = compiled.exports
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
const props = { i18n: { t: key => key }, copilotId: 'connection', model: 'primary-model', configured: true, busy: false,
  source: 'organization_primary', error: '', copilots: [], onCopilotChange() {}, onModelChange() {}, onSave() {} }

test('primary model is visible without redundant selectors or save', () => {
  const html = renderToStaticMarkup(React.createElement(EvaluationModelCard, props))
  assert.match(html, /primary-model/)
  assert.match(html, /evaluationUsingPrimary/)
  assert.doesNotMatch(html, /role="combobox"|<button/)
})

test('missing primary exposes the manual choice and save', () => {
  const html = renderToStaticMarkup(React.createElement(EvaluationModelCard, { ...props, source: 'manual',
    copilots: [{ id: 'connection', name: 'Organization connection', models: ['primary-model', 'other-model'] }] }))
  assert.equal((html.match(/role="combobox"/g) ?? []).length, 2)
  assert.match(html, /other-model/)
  assert.match(html, /saveEvaluationModel/)
})

test('host failures are displayed as errors instead of offering a fallback', () => {
  const html = renderToStaticMarkup(React.createElement(EvaluationModelCard, { ...props, error: 'Service unavailable' }))
  assert.match(html, /role="alert"/)
  assert.match(html, /Service unavailable/)
  assert.doesNotMatch(html, /role="combobox"|<button/)
})
