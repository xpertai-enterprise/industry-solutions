import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dirname, '..')
const apps = [
  { path: 'finance/general-ledger', namespace: 'finance', level: 'tenant' },
  { path: 'manufacturing/procurement-quote-comparison', namespace: 'procurement', level: 'system' },
]
const errors = []

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    errors.push(`${path}: cannot read package.json (${error.message})`)
    return undefined
  }
}

for (const app of apps) {
  const directory = join(root, app.path)
  const packagePath = join(directory, 'package.json')
  const packageJson = readJson(packagePath)
  if (!packageJson) continue

  const prefix = app.path
  if (!packageJson.name) errors.push(`${prefix}: package name is required`)
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(packageJson.version ?? '')) {
    errors.push(`${prefix}: version must be a release semver`)
  }
  if (packageJson.license !== 'AGPL-3.0') errors.push(`${prefix}: license must be AGPL-3.0`)
  if (packageJson.repository?.directory !== app.path) errors.push(`${prefix}: repository.directory must be ${app.path}`)
  if (packageJson.xpert?.plugin?.artifactNamespace !== app.namespace) {
    errors.push(`${prefix}: xpert.plugin.artifactNamespace must be ${app.namespace}`)
  }
  if (packageJson.xpert?.plugin?.level !== app.level) errors.push(`${prefix}: xpert.plugin.level must be ${app.level}`)
  for (const required of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    if (!existsSync(join(directory, required))) errors.push(`${prefix}: missing ${required}`)
  }
  if (!existsSync(join(directory, 'dist', 'index.js'))) errors.push(`${prefix}: missing dist/index.js, run the release build`)
  if (!Array.isArray(packageJson.files) || !packageJson.files.includes('dist')) errors.push(`${prefix}: package files must include dist`)
  if (!Array.isArray(packageJson.files) || !packageJson.files.includes('THIRD_PARTY_NOTICES.md')) {
    errors.push(`${prefix}: package files must include THIRD_PARTY_NOTICES.md`)
  }
}

if (errors.length) {
  console.error('ERP_APP_METADATA_CHECK:failed')
  for (const error of errors) console.error(`- ${error}`)
  process.exitCode = 1
} else {
  console.log(`ERP_APP_METADATA_CHECK:passed (${apps.length} apps)`)
}
