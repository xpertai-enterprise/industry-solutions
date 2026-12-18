import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const workspaceRoot = join(packageRoot, '..', '..')
const required = [
  '@univerjs/core',
  '@univerjs/themes',
  '@univerjs/preset-sheets-core',
  '@univerjs/preset-sheets-data-validation',
  '@univerjs/preset-sheets-filter',
  '@univerjs/preset-sheets-find-replace'
]
const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
const declared = { ...packageJson.dependencies, ...packageJson.devDependencies }

required.forEach((name) => {
  if (declared[name] !== '0.25.1') throw new Error(`${name} must be pinned exactly to 0.25.1`)
})
Object.keys(declared).forEach((name) => {
  if (name.startsWith('@univerjs-pro/')) throw new Error(`Univer Pro dependency is forbidden: ${name}`)
})

const output = execFileSync(
  'pnpm',
  ['--filter', '@xpert-ai/plugin-bom', 'list', '--depth', 'Infinity', '--parseable'],
  { cwd: workspaceRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
)
if (output.includes('/@univerjs-pro+') || output.includes('/@univerjs-pro/')) {
  throw new Error('Univer Pro packages are forbidden in the BOM dependency tree')
}
