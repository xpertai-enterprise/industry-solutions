import { access, readFile } from 'node:fs/promises'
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
