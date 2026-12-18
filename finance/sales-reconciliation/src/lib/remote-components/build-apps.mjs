import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const rootDir = dirname(fileURLToPath(import.meta.url))
const packageRoot = findPackageRoot(rootDir)
const workspaceRoot = findWorkspaceRoot(rootDir)
const componentName = 'sales-reconciliation'
const componentDir = join(rootDir, componentName)
const shadcnRoot = join(workspaceRoot, 'packages', 'shadcn-ui')
const checkOnly = process.argv.includes('--check')

const bundle = await build({
  entryPoints: [join(componentDir, 'src', 'main.ts')],
  outdir: componentDir,
  entryNames: 'app',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  write: false,
  metafile: true,
  logLevel: 'silent',
  legalComments: 'none',
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [dependencyPlugin()],
  banner: { js: ';' }
})

const proInputs = Object.keys(bundle.metafile?.inputs ?? {}).filter(
  (path) => path.includes('/@univerjs-pro+') || path.includes('/@univerjs-pro/')
)
if (proInputs.length) throw new Error(`Univer Pro code is forbidden:\n${proInputs.join('\n')}`)

const js = bundle.outputFiles?.find((file) => file.path.endsWith('/app.js'))
if (!js) throw new Error('Remote component build did not produce app.js')
const vendorCss = bundle.outputFiles?.find((file) => file.path.endsWith('/app.css'))?.text ?? ''
const temporaryDirectory = await mkdtemp(join(tmpdir(), 'sales-reconciliation-css-'))
try {
  const tailwindPath = join(temporaryDirectory, 'app.css')
  execFileSync(
    resolveLocalBin('tailwindcss'),
    ['-i', join(componentDir, 'tailwind.css'), '-o', tailwindPath, '--minify'],
    { cwd: workspaceRoot, stdio: 'pipe' }
  )
  const componentCss = await readFile(tailwindPath, 'utf8')
  const assets = [
    [join(componentDir, 'app.js'), normalize(js.text)],
    [join(componentDir, 'app.css'), normalize([vendorCss.trim(), componentCss.trim()].filter(Boolean).join('\n'))]
  ]
  for (const [path, content] of assets) {
    if (checkOnly) {
      const current = existsSync(path) ? normalize(await readFile(path, 'utf8')) : ''
      if (current !== content) throw new Error(`${componentName}/${path.slice(path.lastIndexOf('/') + 1)} is stale; run build:remote`)
    } else {
      await writeFile(path, content)
    }
  }
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true })
}

console.log(`[sales-reconciliation] ${checkOnly ? 'verified' : 'built'} Remote Component assets`)

function dependencyPlugin() {
  const shim = (file) => join(rootDir, 'runtime-shims', file)
  return {
    name: 'sales-reconciliation-remote-dependencies',
    setup(esbuild) {
      esbuild.onResolve({ filter: /^@xpert-ai\/shadcn-ui$/ }, () => ({
        path: join(shadcnRoot, 'src', 'index.ts')
      }))
      esbuild.onResolve({ filter: /^@\// }, (args) => ({
        path: resolveSource(join(shadcnRoot, 'src', args.path.slice(2)))
      }))
      esbuild.onResolve({ filter: /^react$/ }, () => ({ path: shim('react.ts') }))
      esbuild.onResolve({ filter: /^react\/jsx-(?:dev-)?runtime$/ }, () => ({
        path: shim('react-jsx-runtime.ts')
      }))
      esbuild.onResolve({ filter: /^react-dom$/ }, () => ({ path: shim('react-dom.ts') }))
      esbuild.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: shim('react-dom-client.ts') }))
    }
  }
}

function resolveSource(path) {
  for (const candidate of [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts'), join(path, 'index.tsx')]) {
    if (existsSync(candidate)) return candidate
  }
  return path
}

function findWorkspaceRoot(start) {
  let current = start
  while (current !== dirname(current)) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current
    current = dirname(current)
  }
  return resolve(start)
}

function findPackageRoot(start) {
  let current = start
  while (current !== dirname(current)) {
    if (existsSync(join(current, 'package.json'))) return current
    current = dirname(current)
  }
  return resolve(start)
}

function resolveLocalBin(name) {
  const executable = process.platform === 'win32' ? `${name}.cmd` : name
  for (const root of [packageRoot, workspaceRoot]) {
    const path = join(root, 'node_modules', '.bin', executable)
    if (existsSync(path)) return path
  }
  throw new Error(`Missing local binary ${name}; run pnpm install`)
}

function normalize(value) {
  return value.replace(/[ \t]+$/gm, '').trimEnd() + '\n'
}
