import 'reflect-metadata'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { getMetadataArgsStorage } from 'typeorm'
import './entities'
import './drawing-material/drawing-material.entities'
import './quick-quotation/quick-quotation.entities'
import {
  BOM_ARTIFACT_NAMESPACE,
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
  BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_MIDDLEWARE_TOOL_NAMES,
  BOM_DRAWING_MATERIAL_PROVIDER_KEY,
  BOM_DRAWING_MATERIAL_PUBLIC_VIEW_KEY,
  BOM_MATERIAL_PRICE_LIST_PUBLIC_VIEW_KEY,
  BOM_DRAWING_MATERIAL_TOOL_NAMES,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_PROVIDER_KEY,
  BOM_QUICK_QUOTATION_PUBLIC_VIEW_KEY,
  BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_PUBLIC_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  bomArtifactName,
  bomArtifactSlug,
  bomArtifactTableName
} from './constants'

describe('BOM artifact namespace', () => {
  it('keeps package metadata and runtime identifiers on one stable namespace', () => {
    const packageJson = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as {
      xpert?: {
        plugin?: {
          level?: string
          artifactNamespace?: string
        }
      }
    }

    expect(packageJson.xpert?.plugin).toEqual({
      level: 'tenant',
      artifactNamespace: BOM_ARTIFACT_NAMESPACE
    })
    expect(BOM_DOCUMENT_INTAKE_PLUGIN_NAME).toBe('@xpert-ai/plugin-bom')
    expect(BOM_DOCUMENT_INTAKE_PROVIDER_KEY).toBe('bom_document_intake')
    expect(BOM_DRAWING_MATERIAL_PROVIDER_KEY).toBe('bom_drawing_material')
    expect(BOM_QUICK_QUOTATION_PROVIDER_KEY).toBe('bom_quick_quotation')
    expect(BOM_DOCUMENT_INTAKE_FEATURE).toBe('bom_document_intake')
    expect(BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY).toBe('bom_document_intake__review')
    expect(BOM_DRAWING_MATERIAL_PUBLIC_VIEW_KEY).toBe('bom_drawing_material__drawing-material')
    expect(BOM_MATERIAL_PRICE_LIST_PUBLIC_VIEW_KEY).toBe('bom_drawing_material__material-price-list')
    expect(BOM_QUICK_QUOTATION_PUBLIC_VIEW_KEY).toBe('bom_quick_quotation__quick-quotation')
    expect(BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY).toBe('bom_document_intake__pbom-library')
    expect(BOM_PBOM_LIBRARY_FEATURE).toBe('bom_pbom_library')
    expect(BOM_PBOM_LIBRARY_MIDDLEWARE_NAME).toBe('BomPbomLibraryMiddleware')
    expect(BOM_SUPER_BOM_LIBRARY_PUBLIC_VIEW_KEY).toBe('bom_quick_quotation__super-bom-library')
    expect(BOM_SUPER_BOM_LIBRARY_FEATURE).toBe('bom_super_bom_library')
    expect(BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME).toBe('BomSuperBomLibraryMiddleware')
    expect(BOM_QUICK_QUOTATION_FEATURE).toBe('bom_quick_quotation')
  })

  it('builds public and persisted names without changing their established values', () => {
    expect(bomArtifactName('sample')).toBe('bom_sample')
    expect(bomArtifactSlug('sample')).toBe('bom-sample')
    expect(bomArtifactTableName('sample')).toBe('plugin_bom_sample')
    expect(() => bomArtifactTableName('not.valid')).toThrow(/artifact table key/)
  })

  it('keeps every globally registered Assistant tool under the namespace', () => {
    const toolNames = [
      ...BOM_DOCUMENT_INTAKE_MIDDLEWARE_TOOL_NAMES,
      ...BOM_DRAWING_MATERIAL_TOOL_NAMES
    ]

    expect(toolNames.length).toBeGreaterThan(0)
    expect(new Set(toolNames).size).toBe(toolNames.length)
    expect(toolNames.every((name) => name.startsWith(`${BOM_ARTIFACT_NAMESPACE}_`))).toBe(true)
  })

  it('registers every TypeORM entity through the expected physical table namespace', () => {
    const tableNames = getMetadataArgsStorage().tables
      .map((table) => table.name)
      .filter((name): name is string => typeof name === 'string' && name.startsWith('plugin_bom_'))

    expect(new Set(tableNames).size).toBe(62)
    expect(tableNames).toHaveLength(62)
    expect(tableNames.every((name) => name.startsWith(`plugin_${BOM_ARTIFACT_NAMESPACE}_`))).toBe(true)
  })

  it('does not reintroduce copied physical table literals in entity decorators', () => {
    const entityFiles = readdirSync(join(__dirname, 'entities'))
      .filter((file) => file.endsWith('.entity.ts'))
      .map((file) => join(__dirname, 'entities', file))
    entityFiles.push(join(__dirname, 'drawing-material', 'drawing-material.entities.ts'))
    entityFiles.push(join(__dirname, 'quick-quotation', 'quick-quotation.entities.ts'))

    for (const file of entityFiles) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/@Entity\(['"]plugin_bom_/)
    }
  })
})
