import { cp, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
require('reflect-metadata')

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = join(packageRoot, 'src')
const distRoot = join(packageRoot, 'dist')
const remoteSource = join(sourceRoot, 'lib', 'remote-components', 'sales-reconciliation')
const remoteDist = join(distRoot, 'lib', 'remote-components', 'sales-reconciliation')

await mkdir(remoteDist, { recursive: true })
await writeFile(
  join(distRoot, 'index.d.ts'),
  "import type { XpertPlugin } from '@xpert-ai/plugin-sdk'\ndeclare const plugin: XpertPlugin\nexport default plugin\n"
)
await cp(
  join(sourceRoot, 'xpert-sales-reconciliation-assistant.yaml'),
  join(distRoot, 'xpert-sales-reconciliation-assistant.yaml')
)
await Promise.all([
  cp(join(remoteSource, 'app.js'), join(remoteDist, 'app.js')),
  cp(join(remoteSource, 'app.css'), join(remoteDist, 'app.css'))
])
await cp(join(packageRoot, 'README.md'), join(distRoot, 'README.md'))
await cp(join(packageRoot, 'THIRD_PARTY_NOTICES.md'), join(distRoot, 'THIRD_PARTY_NOTICES.md'))

// Derive portable marketplace metadata from the compiled runtime declaration.
const { default: plugin } = require(join(distRoot, 'index.js'))
const manifest = {
  name: plugin.meta.name,
  version: plugin.meta.version,
  level: plugin.meta.level,
  artifactNamespace: plugin.meta.artifactNamespace,
  description: plugin.meta.description,
  author: plugin.meta.author,
  targetApps: plugin.meta.targetApps,
  targetAppMeta: plugin.meta.targetAppMeta
}
await mkdir(join(packageRoot, '.xpertai-plugin'), { recursive: true })
await writeFile(join(packageRoot, '.xpertai-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`)
