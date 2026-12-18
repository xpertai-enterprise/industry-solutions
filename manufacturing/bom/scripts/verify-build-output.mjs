import { access, readFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRemoteRoot = join(packageRoot, 'src', 'lib', 'remote-components')
const distRoot = join(packageRoot, 'dist')
const distRemoteRoot = join(distRoot, 'lib', 'remote-components')
const remoteComponents = [
  'bom-config',
  'bom-reference-library',
  'bom-review',
  'bom-technical-notice',
  'drawing-material',
  'material-price-list',
  'material-governance',
  'ontology-management',
  'pbom-library',
  'quick-quotation',
  'super-bom-library'
]
const remoteAssets = [
  ...remoteComponents.map((name) => join(name, 'app.js')),
  join('drawing-material', 'app.css'),
  join('material-price-list', 'app.css'),
  join('material-governance', 'app.css'),
  join('ontology-management', 'app.css'),
  join('pbom-library', 'app.css'),
  join('quick-quotation', 'app.css'),
  join('super-bom-library', 'app.css')
]
const requiredOutputs = [
  join(distRoot, 'index.js'),
  join(distRoot, 'index.d.ts'),
  join(distRoot, 'THIRD_PARTY_NOTICES.md'),
  ...remoteAssets.map((asset) => join(distRemoteRoot, asset))
]

await Promise.all(requiredOutputs.map((path) => access(path)))

for (const asset of remoteAssets) {
  const sourcePath = join(sourceRemoteRoot, asset)
  const distPath = join(distRemoteRoot, asset)
  const [source, copied] = await Promise.all([readFile(sourcePath), readFile(distPath)])
  if (!source.length) throw new Error(`Remote component asset is empty: ${relative(packageRoot, sourcePath)}`)
  if (!source.equals(copied)) {
    throw new Error(
      `Remote component asset was not copied exactly: ${relative(packageRoot, distPath)}. ` +
      'Run pnpm --filter @xpert-ai/plugin-bom build.'
    )
  }
}

console.log(
  `[plugin-bom] verified dist/index.js and ${remoteAssets.length} Remote Component assets in dist`
)
