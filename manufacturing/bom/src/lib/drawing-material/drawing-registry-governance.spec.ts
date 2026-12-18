jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER_TOKEN',
  RequestContext: { currentToken: jest.fn() }
}))

import { DrawingAttributeDefinition, DrawingOutputMappingProfile } from './drawing-material.entities'
import {
  buildOntologyDifferences,
  buildVersionDiff,
  computeRequiredBump,
  validateDefinitions
} from './drawing-registry.service'

function definition(code: string, overrides: Partial<DrawingAttributeDefinition> = {}): DrawingAttributeDefinition {
  return Object.assign(new DrawingAttributeDefinition(), {
    id: `attribute-${code}`,
    categoryCode: 'test_category',
    version: '1.0.0',
    code,
    label: code,
    valueType: 'string' as const,
    cardinality: 'single' as const,
    allowedUnits: [],
    required: false,
    active: true,
    aliases: [],
    rules: [],
    origin: 'local' as const,
    ...overrides
  })
}

describe('drawing registry governance', () => {
  it('calculates the minimum semantic version bump from field changes', () => {
    const base = [definition('material')]
    expect(computeRequiredBump(base, [definition('material', { label: '材料' })])).toBe('patch')
    expect(computeRequiredBump(base, [...base, definition('color')])).toBe('minor')
    expect(computeRequiredBump(base, [...base, definition('drawing_no', { required: true })])).toBe('major')
    expect(
      computeRequiredBump(base, [
        definition('material', { valueType: 'enum', enumValues: [{ code: 'cr', labels: ['CR'] }] })
      ])
    ).toBe('major')
    expect(computeRequiredBump(base, [definition('material', { active: false })])).toBe('major')
  })

  it('detects contextual alias ambiguity and derivation cycles', () => {
    const left = definition('length_a', {
      valueType: 'dimension',
      defaultUnit: 'mm',
      allowedUnits: ['mm'],
      aliases: ['长度'],
      rules: [{ type: 'derive', operation: 'copy', sources: ['length_b'], target: 'length_a' }]
    })
    const right = definition('length_b', {
      valueType: 'dimension',
      defaultUnit: 'mm',
      allowedUnits: ['mm'],
      aliases: ['长度'],
      rules: [{ type: 'derive', operation: 'copy', sources: ['length_a'], target: 'length_b' }]
    })
    const issues = validateDefinitions([left, right], [])
    expect(issues.map((item) => item.code)).toEqual(expect.arrayContaining(['ambiguous_alias', 'derive_cycle']))
  })

  it('validates mapping attributes and external context declarations', () => {
    const mapping = Object.assign(new DrawingOutputMappingProfile(), {
      id: 'mapping-1',
      categoryCode: 'test_category',
      target: 'excel' as const,
      name: 'Test',
      version: '1.0.0',
      active: true,
      status: 'active' as const,
      revision: 1,
      columns: [
        { column: 'A', header: '材料', attributeCode: 'material' },
        { column: 'B', header: '工厂', externalContextKey: 'factory' },
        { column: 'B', header: '未知', attributeCode: 'unknown' }
      ],
      externalContextFields: [],
      componentExpansionLimits: {}
    })
    const issues = validateDefinitions([definition('material')], [mapping])
    expect(issues.map((item) => item.code)).toEqual(
      expect.arrayContaining(['duplicate_mapping_column', 'unknown_mapping_attribute', 'undeclared_external_context'])
    )
  })

  it('produces stable version and ontology difference categories', () => {
    const base = [definition('material')]
    const next = [definition('material', { label: '材料' }), definition('color')]
    expect(buildVersionDiff(base, next)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attributeCode: 'material', changeType: 'modified' }),
        expect.objectContaining({ attributeCode: 'color', changeType: 'added' })
      ])
    )
    expect(
      buildOntologyDifferences(base, [
        { code: 'material', valueType: 'enum' },
        { code: 'color', label: '颜色' }
      ])
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attributeCode: 'material', type: 'metadata_conflict' }),
        expect.objectContaining({ attributeCode: 'color', type: 'remote_new' })
      ])
    )
  })
})
