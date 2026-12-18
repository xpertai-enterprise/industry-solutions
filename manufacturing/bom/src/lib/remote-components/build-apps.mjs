import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const normalizeGeneratedText = (text) => text.replace(/[ \t]+$/gm, '')
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, transform } from 'esbuild'

const rootDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = findWorkspaceRoot(rootDir)
const packageRoot = findPackageRoot(rootDir)
const shadcnPackageRoot = join(workspaceRoot, 'packages', 'shadcn-ui')
const componentNames = [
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
const sourceExtensions = new Set(['.ts', '.tsx'])

async function listTypeScriptFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        return listTypeScriptFiles(fullPath)
      }
      return entry.isFile() && sourceExtensions.has(extname(entry.name)) ? [fullPath] : []
    })
  )
  return files.flat()
}

async function validateSources(sourceDir) {
  const files = await listTypeScriptFiles(sourceDir)
  await Promise.all(
    files.map(async (file) => {
      const source = await readFile(file, 'utf8')
      await transform(source, {
        loader: extname(file) === '.tsx' ? 'tsx' : 'ts',
        jsxFactory: 'h',
        jsxFragment: 'React.Fragment',
        sourcefile: file,
        format: 'esm',
        target: 'es2020'
      })
    })
  )
}

async function bundleComponent(componentName) {
  const componentDir = join(rootDir, componentName)
  const sourceDir = join(componentDir, 'src')
  const entryPoint = join(sourceDir, 'main.ts')
  await validateSources(sourceDir)
  const result = await build({
    entryPoints: [entryPoint],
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
    minify: componentName === 'drawing-material' || componentName === 'material-price-list' || componentName === 'material-governance' || componentName === 'ontology-management' || componentName === 'pbom-library' || componentName === 'quick-quotation' || componentName === 'super-bom-library',
    ...(componentName === 'drawing-material' || componentName === 'material-price-list' || componentName === 'material-governance' || componentName === 'ontology-management' || componentName === 'pbom-library' || componentName === 'quick-quotation' || componentName === 'super-bom-library'
      ? { jsx: 'automatic' }
      : { jsxFactory: 'h', jsxFragment: 'React.Fragment' }),
    define: {
      'process.env.NODE_ENV': '"production"'
    },
    plugins: [remoteComponentDependenciesPlugin()],
    banner: {
      js: ';'
    }
  })
  const proInputs = Object.keys(result.metafile?.inputs ?? {}).filter(
    (path) => path.includes('/@univerjs-pro+') || path.includes('/@univerjs-pro/')
  )
  if (proInputs.length) {
    throw new Error(`Univer Pro code is forbidden in Remote View bundles:\n${proInputs.join('\n')}`)
  }
  const output = result.outputFiles?.find((file) => !file.path.endsWith('.css') && !file.path.endsWith('.map'))
  if (!output) {
    throw new Error(`esbuild did not produce ${componentName}/app.js output`)
  }
  const forbiddenBrowserStorage = output.text.match(/\b(?:localStorage|sessionStorage)\b/)
  if (forbiddenBrowserStorage) {
    throw new Error(
      `${componentName}/app.js accesses ${forbiddenBrowserStorage[0]}, which is unavailable in the sandboxed iframe. ` +
      'Use sandbox memory storage or an explicit host persistence protocol.'
    )
  }
  return {
    outputPath: join(componentDir, 'app.js'),
    text: normalizeGeneratedText(output.text),
    cssText: result.outputFiles?.find((file) => file.path.endsWith('.css'))?.text ?? ''
  }
}

async function bundleDrawingStyles(univerCss) {
  const componentDir = join(rootDir, 'drawing-material')
  const outputPath = join(componentDir, 'app.css')
  const checkOnly = process.argv.includes('--check')
  const temporaryDirectory = checkOnly ? await mkdtemp(join(tmpdir(), 'drawing-material-css-')) : null
  const buildOutputPath = temporaryDirectory ? join(temporaryDirectory, 'app.css') : outputPath

  try {
    execFileSync(
      resolveLocalBin([packageRoot, workspaceRoot], 'tailwindcss'),
      ['-i', join(componentDir, 'tailwind.css'), '-o', buildOutputPath, '--minify'],
      { cwd: workspaceRoot, stdio: 'pipe' }
    )
    const drawingCss = await readFile(buildOutputPath, 'utf8')
    return {
      outputPath,
      text: normalizeGeneratedText([univerCss.trim(), drawingCss.trim()].filter(Boolean).join('\n'))
    }
  } finally {
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true })
    }
  }
}

async function bundleShadcnStyles(componentName, vendorCss = '') {
  const componentDir = join(rootDir, componentName)
  const outputPath = join(componentDir, 'app.css')
  const checkOnly = process.argv.includes('--check')
  const temporaryDirectory = checkOnly ? await mkdtemp(join(tmpdir(), `${componentName}-css-`)) : null
  const buildOutputPath = temporaryDirectory ? join(temporaryDirectory, 'app.css') : outputPath

  try {
    execFileSync(
      resolveLocalBin([packageRoot, workspaceRoot], 'tailwindcss'),
      ['-i', join(componentDir, 'tailwind.css'), '-o', buildOutputPath, '--minify'],
      { cwd: workspaceRoot, stdio: 'pipe' }
    )
    const componentCss = await readFile(buildOutputPath, 'utf8')
    return {
      outputPath,
      text: normalizeGeneratedText([vendorCss.trim(), componentCss.trim()].filter(Boolean).join('\n'))
    }
  } finally {
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true })
    }
  }
}

function remoteComponentDependenciesPlugin() {
  const runtimeShim = (fileName) => join(rootDir, 'runtime-shims', fileName)
  return {
    name: 'xpert-remote-component-dependencies',
    setup(esbuild) {
      esbuild.onResolve({ filter: /^@xpert-ai\/shadcn-ui$/ }, () => ({
        path: join(shadcnPackageRoot, 'src', 'index.ts')
      }))
      esbuild.onResolve({ filter: /^@\// }, (args) => ({
        path: resolveSourcePath(join(shadcnPackageRoot, 'src', args.path.slice(2)))
      }))
      esbuild.onResolve({ filter: /^react$/ }, () => ({ path: runtimeShim('react.ts') }))
      esbuild.onResolve({ filter: /^react\/jsx-(?:dev-)?runtime$/ }, () => ({
        path: runtimeShim('react-jsx-runtime.ts')
      }))
      esbuild.onResolve({ filter: /^react-dom$/ }, () => ({ path: runtimeShim('react-dom.ts') }))
      esbuild.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: runtimeShim('react-dom-client.ts') }))
      esbuild.onResolve({ filter: /^localforage$/ }, () => ({ path: runtimeShim('localforage.ts') }))
    }
  }
}

function resolveSourcePath(path) {
  for (const candidate of [
    path,
    `${path}.ts`,
    `${path}.tsx`,
    `${path}.js`,
    `${path}.jsx`,
    join(path, 'index.ts'),
    join(path, 'index.tsx')
  ]) {
    if (existsSync(candidate)) return candidate
  }
  return path
}

function findWorkspaceRoot(startDir) {
  let current = startDir
  while (current !== dirname(current)) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current
    current = dirname(current)
  }
  return resolve(startDir)
}

function findPackageRoot(startDir) {
  let current = startDir
  while (current !== dirname(current)) {
    if (existsSync(join(current, 'package.json'))) return current
    current = dirname(current)
  }
  return resolve(startDir)
}

function resolveLocalBin(roots, name) {
  const executable = process.platform === 'win32' ? `${name}.cmd` : name
  for (const root of roots) {
    const binPath = join(root, 'node_modules', '.bin', executable)
    if (existsSync(binPath)) return binPath
  }
  throw new Error(`Missing local binary '${name}'. Run pnpm install before building remote components.`)
}

const componentOutputs = await Promise.all(componentNames.map(bundleComponent))
const drawingComponent = componentOutputs.find((output) => output.outputPath.endsWith('drawing-material/app.js'))
const quickQuotationComponent = componentOutputs.find((output) => output.outputPath.endsWith('quick-quotation/app.js'))
const outputs = [
  ...componentOutputs.map(({ outputPath, text }) => ({ outputPath, text })),
  await bundleShadcnStyles('material-price-list'),
  await bundleShadcnStyles('material-governance'),
  await bundleShadcnStyles('ontology-management'),
  await bundleShadcnStyles('pbom-library'),
  await bundleShadcnStyles('quick-quotation', quickQuotationComponent?.cssText ?? ''),
  await bundleShadcnStyles('super-bom-library'),
  await bundleDrawingStyles(drawingComponent?.cssText ?? '')
]

if (process.argv.includes('--check')) {
  let hasOutdatedOutput = false
  await Promise.all(
    outputs.map(async ({ outputPath, text }) => {
      const currentOutput = await readFile(outputPath, 'utf8').catch(() => '')
      if (currentOutput !== text) {
        console.error(
          `${relative(process.cwd(), outputPath)} is out of date. Run pnpm --filter @xpert-ai/plugin-bom build:remote`
        )
        hasOutdatedOutput = true
      }
    })
  )
  if (hasOutdatedOutput) {
    process.exit(1)
  }
} else {
  await Promise.all(outputs.map(({ outputPath, text }) => writeFile(outputPath, text)))
}
