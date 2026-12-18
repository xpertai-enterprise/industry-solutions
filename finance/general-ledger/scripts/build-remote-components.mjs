import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { parse, stringify } from 'yaml'
import { renderRemoteReactIframeHtml } from '@xpert-ai/plugin-sdk'
import fixture from '../preview.config.mjs'
import { financeTemplates } from '../dist/lib/template.js'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const remote = fixture.component.root
const check = process.argv.includes('--check')

async function emit(path, contents) {
  if (!check) return writeFile(path, contents, 'utf8')
  if ((await readFile(path, 'utf8')) !== contents) {
    throw new Error(relative(root, path) + ' is stale. Run the package build again.')
  }
}

// One React runtime serves the renderer, the shared shadcn package and all of its portals.
const globals = {
  name: 'xpert-react-18-globals',
  setup(api) {
    api.onResolve({ filter: /^(react|react-dom|react-dom\/client)$/ }, ({ path }) => ({
      path: path === 'react' ? 'React' : 'ReactDOM',
      namespace: 'browser-runtime'
    }))
    api.onLoad({ filter: /.*/, namespace: 'browser-runtime' }, ({ path }) => ({
      contents: 'module.exports = window.' + path
    }))
  }
}

const bundle = await build({
  absWorkingDir: root,
  entryPoints: ['src/remote/main.tsx'],
  tsconfig: 'tsconfig.remote.json',
  outfile: join(remote, 'app.js'),
  bundle: true,
  write: false,
  target: 'es2022',
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  minify: true,
  legalComments: 'inline',
  plugins: [globals],
  define: { 'process.env.NODE_ENV': '"production"' }
})
if (bundle.outputFiles.length !== 1) throw new Error('Keep every stylesheet import in src/remote/tailwind.css.')
const appScript = bundle.outputFiles[0].text
if (/\b(?:localStorage|sessionStorage)\b/.test(appScript)) {
  throw new Error('The Workbench must work in an opaque-origin iframe without Web Storage.')
}
const cli = process.platform === 'win32' ? 'tailwindcss.cmd' : 'tailwindcss'
const appCss = execFileSync(join(root, 'node_modules', '.bin', cli), ['-i', 'src/remote/tailwind.css', '--minify'], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
  maxBuffer: 8 * 1024 * 1024
})
const runtime = async (name) => readFile(join(root, 'node_modules', name, 'umd', name + '.production.min.js'), 'utf8')
const options = {
  title: fixture.title,
  lang: fixture.hostContext.locale,
  appScript,
  appCss,
  reactUmd: await runtime('react'),
  reactDomUmd: await runtime('react-dom')
}

// Offline and installed hosts use the same SDK document. Only the offline launcher supplies local initialization.
const launch = {
  item: fixture.state.item,
  theme: fixture.hostContext.theme,
  locale: fixture.hostContext.locale
}
const frame = renderRemoteReactIframeHtml(options)
const preview = renderRemoteReactIframeHtml({
  ...options,
  appScript: 'window.financePreview = ' + JSON.stringify(launch) + ';\n' + appScript
})

if (!check) await mkdir(remote, { recursive: true })
await Promise.all([
  ...financeTemplates.map((t) =>
    emit(join(root, 'dist', t.key + '.yaml'), stringify(parse(t.dslContent), { lineWidth: 0 }))
  ),
  emit(join(remote, 'app.js'), appScript),
  emit(join(remote, 'app.css'), appCss),
  emit(join(remote, 'frame.html'), frame),
  emit(join(root, 'dist', 'preview.html'), preview)
])
