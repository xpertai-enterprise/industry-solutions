import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertRemoteComponentCoverage, remoteComponentEntries } from './remote-component-entries.mjs'

const remoteRoot = new URL('../src/lib/remote-components/', import.meta.url)

test('every remote view with a frontend entry is included in the build and asset copy manifest', () => {
  const covered = new Set(remoteComponentEntries.flatMap(entry => [entry.key, entry.sourceDirectory ?? entry.key]))
  const missing = readdirSync(remoteRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(new URL(`${entry.name}/src/main.tsx`, remoteRoot)))
    .map(entry => entry.name)
    .filter(key => !covered.has(key))
  assert.deepEqual(missing, [], `Remote views missing from build manifest at ${fileURLToPath(remoteRoot)}`)
})

test('fails when the material catalog is omitted from the manifest', () => {
  assert.throws(() => assertRemoteComponentCoverage(
    remoteComponentEntries.filter(entry => entry.key !== 'bom-material-catalog'),
    ['bom-material-catalog']
  ), /Remote views missing from build manifest: bom-material-catalog/)
})

test('accepts an existing view whose published entry uses a different source directory', () => {
  assert.doesNotThrow(() => assertRemoteComponentCoverage([
    { key: 'bom-lifecycle-knowledge-governance', sourceDirectory: 'bom-lifecycle-application-management' }
  ], ['bom-lifecycle-knowledge-governance', 'bom-lifecycle-application-management']))
})
