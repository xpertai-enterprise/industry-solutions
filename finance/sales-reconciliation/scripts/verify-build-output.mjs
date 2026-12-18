import { access, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
require('reflect-metadata')

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = join(packageRoot, 'src', 'lib', 'remote-components', 'sales-reconciliation')
const distRoot = join(packageRoot, 'dist')
const distRemote = join(distRoot, 'lib', 'remote-components', 'sales-reconciliation')
const required = [
  join(distRoot, 'index.js'),
  join(distRoot, 'index.d.ts'),
  join(distRoot, 'xpert-sales-reconciliation-assistant.yaml'),
  join(packageRoot, 'migrations/20260922-initial-schema.sql'),
  join(distRemote, 'app.js'),
  join(distRemote, 'app.css')
]
await Promise.all(required.map((path) => access(path)))
for (const asset of ['app.js', 'app.css']) {
  const [source, copied] = await Promise.all([
    readFile(join(sourceRoot, asset)),
    readFile(join(distRemote, asset))
  ])
  if (!source.length || !source.equals(copied)) throw new Error(`Remote asset ${asset} is empty or stale in dist`)
}
const { default: plugin } = require(join(distRoot, 'index.js'))
const pkg = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
const manifest = JSON.parse(await readFile(join(packageRoot, '.xpertai-plugin/plugin.json'), 'utf8'))
assert.equal(plugin.meta.level, 'system')
assert.equal(pkg.xpert.plugin.level, plugin.meta.level)
assert.equal(manifest.name, pkg.name)
assert.equal(manifest.version, pkg.version)
assert.equal(manifest.artifactNamespace, pkg.xpert.plugin.artifactNamespace)
assert.deepEqual(manifest.targetAppMeta, plugin.meta.targetAppMeta)
const apps = plugin.meta.targetAppMeta.xpert.marketplace.contents.filter(item => item.type === 'app')
assert.equal(apps.length, 1)
const app = apps[0].appConfig
assert.equal(app.scope, 'organization')
assert.equal(app.workspace.mode, 'dedicated')
assert.equal(app.workspace.sharing, 'private')
assert.equal(app.entry.type, 'assistant-chat')
assert.equal(apps[0].projectTypes[0].key, 'reconciliation')
assert.equal(apps[0].projectTypes[0].binding.kind, 'entity')
await access(join(packageRoot, 'migrations/20260922-project-binding.sql'))
const dsl = await readFile(join(distRoot, 'xpert-sales-reconciliation-assistant.yaml'), 'utf8')
assert(dsl.includes('mode: project-required') && dsl.includes('projectTypeKey: reconciliation'))
assert.equal(plugin.templates.filter(template => template.key === app.assistantTemplateKey).length, 1)
assert(plugin.templates.find(template => template.key === app.assistantTemplateKey).targetApps.includes('xpert'))
console.log('[sales-reconciliation] verified plugin build output')

const { SalesReconciliationViewProvider } = require(join(distRoot, 'lib/reconciliation-view.provider.js'))
const { WORKBENCH_NAVIGATION_OPEN_COMMAND } = require('@xpert-ai/contracts')
const views = new SalesReconciliationViewProvider().getViewManifests({}, 'agent.workbench.fixed')
assert.deepEqual(views[0].clientCommands.map(command => command.key), [WORKBENCH_NAVIGATION_OPEN_COMMAND])
assert.equal(views[0].dataSource.querySchema.supportsSelection, true)
await access(join(packageRoot, 'migrations/20260922-execution-navigation.sql'))
