import tailwindcss from '@tailwindcss/vite'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { remoteComponentEntries } from '../../../scripts/remote-component-entries.mjs'

const remoteRoot = dirname(fileURLToPath(import.meta.url))
const checkOnly = process.argv.includes('--check')
const selectedEntries = process.argv.filter((arg) => arg.startsWith('--entry=')).map((arg) => arg.slice('--entry='.length))
for (const key of selectedEntries) if (!remoteComponentEntries.some((entry) => entry.key === key)) throw new Error(`Unknown remote entry: ${key}`)
const shim = (name) => resolve(remoteRoot, 'runtime-shims', name)

const buildPreviewEngines = remoteComponentEntries.some((entry) => entry.sourcePreview && (!selectedEntries.length || selectedEntries.includes(entry.key)))

for (const entry of remoteComponentEntries.filter((entry) => !selectedEntries.length || selectedEntries.includes(entry.key))) {
  const entryRoot = join(remoteRoot, entry.sourceDirectory ?? entry.key)
  await emitBundle({ root: entryRoot, entryFile: join(entryRoot, 'src/main.tsx'), name: entry.name, jsName: 'app.js', cssName: 'app.css' })
}
if (buildPreviewEngines) {
  const previewRoot = join(remoteRoot, 'document-bom-studio')
  await emitBundle({ root: previewRoot, entryFile: join(previewRoot, 'source-preview-engines.tsx'), name: 'BomLifecycleSourcePreview', jsName: 'preview.js', cssName: 'preview.css' })
}

async function emitBundle({ root, entryFile, name, jsName, cssName }) {
  const result = await build({
    configFile: false,
    root,
    logLevel: 'error',
    plugins: [tailwindcss()],
    resolve: {
      alias: [
        { find: /^react$/, replacement: shim('react.ts') },
        { find: /^react\/jsx-(?:dev-)?runtime$/, replacement: shim('react-jsx-runtime.ts') },
        { find: /^react-dom\/client$/, replacement: shim('react-dom-client.ts') },
        { find: /^react-dom$/, replacement: shim('react-dom.ts') }
      ]
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: true,
      cssCodeSplit: false,
      lib: { entry: entryFile, name, formats: ['iife'], fileName: () => jsName }
    }
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
  const js = outputs.find((item) => item.type === 'chunk' && item.isEntry)
  const css = outputs.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'))
  if (!js || !css) throw new Error(`${name} did not produce ${jsName} and ${cssName}`)
  if (jsName === 'preview.js' && !js.code.includes('BomLifecycleSourcePreview')) throw new Error('Preview bundle is missing its runtime marker')
  await verifyOrWrite(join(root, jsName), normalize(`;${js.code}`))
  await verifyOrWrite(join(root, cssName), normalize(String(css.source)))
}

async function verifyOrWrite(path, contents) {
  if (checkOnly) {
    if (!existsSync(path) || normalize(await readFile(path, 'utf8')) !== contents) {
      throw new Error(`${path} is stale; run pnpm run build:remote`)
    }
    return
  }
  await writeFile(path, contents)
}

function normalize(value) {
  return `${value.replace(/[ \t]+$/gm, '').trim()}\n`
}
