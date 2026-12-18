import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { remoteComponentEntries } from './remote-component-entries.mjs'

test('ships document center preview engines and rejects a package missing them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bom-preview-assets-'))
  try {
    const remoteRoot = join(root, 'src/lib/remote-components')
    await mkdir(join(root, 'scripts'), { recursive: true })
    for (const script of ['copy-assets.mjs', 'verify-build-output.mjs', 'remote-component-entries.mjs']) {
      await copyFile(new URL(script, import.meta.url), join(root, 'scripts', script))
    }
    for (const entry of remoteComponentEntries) {
      const directory = join(remoteRoot, entry.sourceDirectory ?? entry.key)
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, 'app.js'), `window.${entry.name} = {}`)
      await writeFile(join(directory, 'app.css'), '.app{}')
    }
    await mkdir(join(remoteRoot, 'document-bom-studio'), { recursive: true })
    const script = 'window.BomLifecycleSourcePreview = {}'
    await writeFile(join(remoteRoot, 'document-bom-studio/preview.js'), script)
    await writeFile(join(remoteRoot, 'document-bom-studio/preview.css'), '.preview{}')
    execFileSync(process.execPath, [join(root, 'scripts/copy-assets.mjs')])
    await writeFile(join(root, 'dist/index.js'), 'module.exports = {}')
    await writeFile(join(root, 'dist/index.d.ts'), 'export {}')
    const previewPath = join(root, 'dist/lib/remote-components/bom-lifecycle-document-center/preview.js')
    assert.equal(await readFile(previewPath, 'utf8'), script)
    assert.equal(await readFile(previewPath.replace('.js', '.css'), 'utf8'), '.preview{}')
    const sourcePreviewPath = join(remoteRoot, 'bom-lifecycle-document-center/preview.js')
    assert.equal(await readFile(sourcePreviewPath, 'utf8'), script)
    execFileSync(process.execPath, [join(root, 'scripts/verify-build-output.mjs')], { stdio: 'pipe' })
    await writeFile(sourcePreviewPath, 'stale')
    assert.throws(() => execFileSync(process.execPath, [join(root, 'scripts/verify-build-output.mjs')], { stdio: 'pipe' }), /Source-loaded Remote Component asset is stale/)
    await writeFile(sourcePreviewPath, script)
    await rm(previewPath)
    assert.throws(() => execFileSync(process.execPath, [join(root, 'scripts/verify-build-output.mjs')], { stdio: 'pipe' }), /preview\.js/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
