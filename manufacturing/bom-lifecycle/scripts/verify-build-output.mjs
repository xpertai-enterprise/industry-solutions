import { access, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { remoteComponentEntries } from './remote-component-entries.mjs'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRemoteRoot = join(packageRoot, 'src', 'lib', 'remote-components')
const distRoot = join(packageRoot, 'dist')
const distRemoteRoot = join(distRoot, 'lib', 'remote-components')
const remoteAssets = remoteComponentEntries.flatMap(({ key, sourceDirectory, sourcePreview }) => {
  const sourceKey = sourceDirectory ?? key
  const assets = [
    { source: join(sourceKey, 'app.js'), dist: join(key, 'app.js') },
    { source: join(sourceKey, 'app.css'), dist: join(key, 'app.css') }
  ]
  if (sourcePreview) {
    assets.push(
      { source: join('document-bom-studio', 'preview.js'), dist: join(key, 'preview.js') },
      { source: join('document-bom-studio', 'preview.css'), dist: join(key, 'preview.css') }
    )
  }
  return assets
})
const requiredOutputs = [
  join(distRoot, 'index.js'),
  join(distRoot, 'index.d.ts'),
  ...remoteAssets.map((asset) => join(distRemoteRoot, asset.dist))
]

await Promise.all(requiredOutputs.map((output) => access(output)))

// The host stamps plugin provenance on root providers. A nested Nest provider
// alone is discovered as a builtin and cannot satisfy an application role.
const require = createRequire(import.meta.url)
const { AGENT_MIDDLEWARE_STRATEGY } = require('@xpert-ai/plugin-sdk')
const { BomLifecycleModule } = require('../dist/lib/bom-lifecycle.module.js')
const { BOM_LIFECYCLE_APP_ROLES } = require('../dist/lib/app-roles.js')
const middleware = new Set(Reflect.getMetadata('providers', BomLifecycleModule)
  .map(provider => Reflect.getMetadata(AGENT_MIDDLEWARE_STRATEGY, provider)))
for (const role of BOM_LIFECYCLE_APP_ROLES) {
  for (const { provider } of role.access.tools) {
    if (!middleware.has(provider)) {
      throw new Error(`Role ${role.key} requires ${provider} to be registered on BomLifecycleModule`)
    }
  }
}

for (const asset of remoteAssets) {
  const sourcePath = join(sourceRemoteRoot, asset.source)
  const distPath = join(distRemoteRoot, asset.dist)
  const [source, deployed] = await Promise.all([readFile(sourcePath), readFile(distPath)])
  if (!source.length) {
    throw new Error(`Remote component asset is empty: ${relative(packageRoot, sourcePath)}`)
  }
  if (!source.equals(deployed)) {
    throw new Error(
      `Deployable Remote Component asset is stale: ${relative(packageRoot, distPath)}. ` +
      'Run the complete plugin build before deployment.'
    )
  }
}

const REQUIRED_CSS_MARKERS = {
  'bom-contract-bom-studio': ['--fulfillment-editor-width', '.fulfillment-split-handle', '.studio-mobile-switch'],
  'bom-sales-order-bom-studio': ['--fulfillment-editor-width', '.fulfillment-split-handle', '.studio-mobile-switch'],
  'bom-contract-workbench': ['--fulfillment-editor-width', '.fulfillment-split-handle', '.studio-mobile-switch'],
  'bom-production-workbench': ['--fulfillment-editor-width', '.fulfillment-split-handle', '.studio-mobile-switch'],
  'bom-lifecycle-document-center': ['.document-scroll', '.panel-toolbar', '.folder-tree-item.is-active', '.collapsed-panel-rail'],
  'bom-lifecycle-knowledge-governance': ['.governance-bottom-grid'],
  'bom-super-bom': ['.super-bom-app', '.bom-cascader', '.bom-version-option'],
  'bom-lifecycle-flow': ['.agent-execution-dot', '.node-card-body']
}

for (const [entryKey, markers] of Object.entries(REQUIRED_CSS_MARKERS)) {
  const cssPath = join(distRemoteRoot, entryKey, 'app.css')
  const css = await readFile(cssPath, 'utf8')
  const missing = markers.filter((marker) => !css.includes(marker))
  if (missing.length) {
    throw new Error(
      `Remote Component CSS is missing required layout markers (${missing.join(', ')}): ${relative(packageRoot, cssPath)}`
    )
  }
}

const PREVIEW_POLYFILL_PATTERN = /Symbol\.asyncIterator,\{configurable:(!0|true),writable:(!0|true),enumerable:(!1|false)/
for (const { key, sourcePreview } of remoteComponentEntries) {
  if (!sourcePreview) continue
  const previewJsPath = join(distRemoteRoot, key, 'preview.js')
  const previewJs = await readFile(previewJsPath, 'utf8')
  if (!PREVIEW_POLYFILL_PATTERN.test(previewJs) || !previewJs.includes('ReadableStream') || !previewJs.includes('releaseLock')) {
    throw new Error(
      `Remote Component preview bundle is missing the ReadableStream Symbol.asyncIterator polyfill: ${relative(packageRoot, previewJsPath)}`
    )
  }
}

for (const { key, sourceDirectory, sourcePreview } of remoteComponentEntries) {
  const sourceAssets = [
    ...(sourceDirectory && sourceDirectory !== key ? ['app.js', 'app.css'].map(filename => ({ directory: sourceDirectory, filename })) : []),
    ...(sourcePreview ? ['preview.js', 'preview.css'].map(filename => ({ directory: 'document-bom-studio', filename })) : [])
  ]
  for (const { directory, filename } of sourceAssets) {
    const sourcePath = join(sourceRemoteRoot, directory, filename)
    const runtimePath = join(sourceRemoteRoot, key, filename)
    const [source, runtime] = await Promise.all([readFile(sourcePath), readFile(runtimePath)])
    if (!source.equals(runtime)) {
      throw new Error(
        `Source-loaded Remote Component asset is stale: ${relative(packageRoot, runtimePath)}. ` +
        'Run copy:assets before local plugin synchronization.'
      )
    }
  }
}

console.log(`[plugin-bom-lifecycle] verified dist entrypoints and ${remoteAssets.length} Remote Component assets`)
