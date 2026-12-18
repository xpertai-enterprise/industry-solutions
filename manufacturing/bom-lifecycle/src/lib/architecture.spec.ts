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

  it('declares tenant installation and a stable namespace in the package contract', () => {
    const root = path.resolve(__dirname, '..', '..')
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      xpert?: { plugin?: { level?: string; artifactNamespace?: string } }
    }
    expect(packageJson.xpert?.plugin).toEqual({ level: 'tenant', artifactNamespace: 'bom_lifecycle' })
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

function collectTypescriptFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name)
    return entry.isDirectory() ? collectTypescriptFiles(target) : entry.name.endsWith('.ts') ? [target] : []
  })
}
