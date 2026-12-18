import { access, cp, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { remoteComponentEntries } from './remote-component-entries.mjs'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const previewSource = resolve(packageRoot, 'src/lib/remote-components/document-bom-studio')

await Promise.all(remoteComponentEntries.map(async ({ key, sourceDirectory, sourcePreview }) => {
  const source = resolve(packageRoot, 'src/lib/remote-components', sourceDirectory ?? key)
  const destination = resolve(packageRoot, 'dist/lib/remote-components', key)
  await mkdir(destination, { recursive: true })
  const copies = [
    cp(resolve(source, 'app.js'), resolve(destination, 'app.js')),
    cp(resolve(source, 'app.css'), resolve(destination, 'app.css'))
  ]
  if (sourceDirectory && sourceDirectory !== key) {
    // Source-loaded plugins resolve assets by the stable published entry key.
    const sourceRuntime = resolve(packageRoot, 'src/lib/remote-components', key)
    await mkdir(sourceRuntime, { recursive: true })
    copies.push(
      cp(resolve(source, 'app.js'), resolve(sourceRuntime, 'app.js')),
      cp(resolve(source, 'app.css'), resolve(sourceRuntime, 'app.css'))
    )
  }
  if (sourcePreview) {
    copies.push(
      cp(resolve(previewSource, 'preview.js'), resolve(destination, 'preview.js')),
      cp(resolve(previewSource, 'preview.css'), resolve(destination, 'preview.css')),
      cp(resolve(previewSource, 'preview.js'), resolve(packageRoot, 'src/lib/remote-components', key, 'preview.js')),
      cp(resolve(previewSource, 'preview.css'), resolve(packageRoot, 'src/lib/remote-components', key, 'preview.css'))
    )
  }
  await Promise.all(copies)
  await Promise.all([
    access(resolve(destination, 'app.js')),
    access(resolve(destination, 'app.css')),
    ...(sourcePreview ? [access(resolve(destination, 'preview.js')), access(resolve(destination, 'preview.css'))] : [])
  ])
}))
