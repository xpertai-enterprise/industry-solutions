import fs from 'node:fs'
import path from 'node:path'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import {
  BOM_LIFECYCLE_ARTIFACT_NAMESPACE,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
  lifecycleTableName
} from './constants'

describe('independent plugin architecture', () => {
  it('keeps a stable, namespaced artifact contract', () => {
    expect(BOM_LIFECYCLE_ARTIFACT_NAMESPACE).toBe('bom_lifecycle')
    expect(lifecycleTableName('case')).toBe('plugin_bom_lifecycle_case')
    expect(new Set(BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES).size).toBe(BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES.length)
    expect(BOM_LIFECYCLE_FLOW_VIEW_KEY).toBe('bom_lifecycle_flow')
    expect(BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY).toBe('bom_lifecycle_flow_provider')
  })

  it('declares system installation and a stable namespace in the package contract', () => {
    const root = path.resolve(__dirname, '..', '..')
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      xpert?: { plugin?: { level?: string; artifactNamespace?: string } }
    }
    expect(packageJson.xpert?.plugin).toEqual({
      level: 'system',
      artifactNamespace: 'bom_lifecycle',
      dependencies: [{ pluginName: '@xpert-ai/plugin-loop-guard' }]
    })
    const pluginJson = JSON.parse(fs.readFileSync(path.join(root, '.xpertai-plugin', 'plugin.json'), 'utf8')) as {
      name?: string
      level?: string
      artifactNamespace?: string
    }
    expect(pluginJson).toMatchObject({
      name: '@xpert-ai/plugin-bom-lifecycle',
      level: 'system',
      artifactNamespace: 'bom_lifecycle'
    })
  })

  it('contains no customer, factory, or brand identifiers in standard product sources', () => {
    const root = path.resolve(__dirname, '..', '..')
    const forbidden = /卧龙|wolong|wldj|lwex|\bwe[2345x][-_0-9]|华电|huadian|镇海|zhenhai|上虞|shangyu|南阳|nanyang|淮安|huaian|清江|qingjiang|日照|rizhao/i
    const skipNames = new Set(['app.js', 'app.css', 'preview.js', 'preview.css', 'architecture.spec.ts'])
    const binaryExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.tgz', '.pdf', '.docx', '.xlsx'])
    const roots = ['src', 'scripts', 'migrations', 'assets'].map((entry) => path.join(root, entry))
    const files = [
      ...['README.md', 'PBOM-EXTRACTION.md', 'package.json'].map((entry) => path.join(root, entry)).filter((file) => fs.existsSync(file)),
      ...roots.flatMap((dir) => (fs.existsSync(dir) ? collectNonVendorTextFiles(dir, skipNames, binaryExtensions) : []))
    ]
    const violations: string[] = []
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8')
      const match = forbidden.exec(content)
      if (match) {
        violations.push(`${path.relative(root, file)}: ${match[0]}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('does not import the deprecated BOM plugin or its source tree', () => {
    const sourceRoot = path.resolve(__dirname)
    const imports = collectTypescriptFiles(sourceRoot).flatMap((file) => {
      const content = fs.readFileSync(file, 'utf8')
      return [...content.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
    })
    expect(imports).not.toContain('@xpert-ai/plugin-bom')
    expect(imports.some((value) => value?.includes('/manufacturing/bom/'))).toBe(false)
  })
})

function collectNonVendorTextFiles(directory: string, skipNames: Set<string>, binaryExtensions: Set<string>): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') return []
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) return collectNonVendorTextFiles(target, skipNames, binaryExtensions)
    if (skipNames.has(entry.name) || binaryExtensions.has(path.extname(entry.name).toLowerCase())) return []
    return [target]
  })
}

function collectTypescriptFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name)
    return entry.isDirectory() ? collectTypescriptFiles(target) : entry.name.endsWith('.ts') ? [target] : []
  })
}
