import { superBomFixture } from '../../../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`
}))
import { parseSuperBomModel } from '../../../../domain/super-bom-model'
import { validateDraft, verifyEvidence, hasReadableEvidenceText } from './validation'
import type { ImportNode, ImportFeature, ImportSource } from './contracts'
const model = parseSuperBomModel(superBomFixture({
  requirementCategories: [{ code: 'auto', name: '汽车电驱' }],
  features: [
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
      key: 'power',
      name: '整机功率',
      valueType: 'number',
      unit: 'kW',
      required: true,
      requirementCategoryCode: 'auto'
    },
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'grade', definitionRevision: 1,
      key: 'grade',
      name: '组件等级',
      valueType: 'string',
      ownerKind: 'component_role',
      ownerRef: 'motor',
      required: true,
      requirementCategoryCode: 'auto'
    },
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'color', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'color', name: '颜色', valueType: 'string', requirementCategoryCode: 'auto' }
  ],
  nodes: [
    { nodeKey: 'motor', nodeType: 'material', description: '汽车驱动电机', componentRoleRef: 'motor', metadata: {} }
  ],
  rules: []
}))
const nodes: ImportNode[] = [
  { nodeKey: 'root', itemNumber: 'AUTO-001', name: '动力总成', quantity: 1, unit: 'SET' },
  {
    nodeKey: 'motor-A',
    parentNodeKey: 'root',
    itemNumber: 'AUTO-MOTOR-001',
    name: '电机 A',
    quantity: 1,
    unit: 'EA',
    superBomNodeKey: 'motor',
    componentRole: 'motor',
    structureNodeType: 'material'
  },
  {
    nodeKey: 'motor-B',
    parentNodeKey: 'root',
    itemNumber: 'AUTO-MOTOR-001',
    name: '电机 B',
    quantity: 1,
    unit: 'EA',
    superBomNodeKey: 'motor',
    componentRole: 'motor',
    structureNodeType: 'material'
  }
]
const features: ImportFeature[] = [
  { featureKey: 'power', value: 75 },
  { nodeKey: 'motor-A', featureKey: 'grade', value: 'A' },
  { nodeKey: 'motor-B', featureKey: 'grade', value: 'B' }
]
it('requires each component occurrence independently and allows optional missing fields', () => {
  expect(validateDraft(nodes, features, model)).toEqual([])
  expect(validateDraft(nodes, features.slice(0, 2), model)).toContainEqual(
    expect.objectContaining({ code: 'required_missing', target: 'motor-B:grade' })
  )
})
it('does not confuse component values with root values', () => {
  expect(
    validateDraft(nodes, [...features, { nodeKey: 'motor-A', featureKey: 'power', value: 100 }], model)
  ).toContainEqual(expect.objectContaining({ code: 'feature_owner' }))
})
it.each(['cycle', 'missing_parent', 'root_count', 'invalid_role', 'invalid_node_type', 'quantity_unit'] as const)(
  'rejects %s',
  (code) => {
    const copy = structuredClone(nodes)
    if (code === 'cycle') copy[0].parentNodeKey = 'motor-A'
    if (code === 'missing_parent') copy[1].parentNodeKey = 'missing'
    if (code === 'root_count') copy[1].parentNodeKey = undefined
    if (code === 'invalid_role') copy[1].componentRole = 'guessed'
    if (code === 'invalid_node_type') copy[1].structureNodeType = 'assembly'
    if (code === 'quantity_unit') copy[1].quantity = 0
    expect(validateDraft(copy, features, model).some((i) => i.code === code)).toBe(true)
  }
)
it('does not silently ignore unknown component ownership or applicability', () => {
  const copy = structuredClone(model)
  copy.featureAssignments[1].ownerRef = 'unmapped'
  copy.featureAssignments[0].applicability = { all: [{ featureKey: 'unknown', operator: 'eq', value: true }] }
  const issues = validateDraft(nodes, features, copy)
  expect(issues.some((i) => i.code === 'owner_unresolved')).toBe(true)
  expect(issues.some((i) => i.code === 'applicability_unresolved')).toBe(true)
})
it('rejects wrong types and duplicate facts', () => {
  expect(validateDraft(nodes, [...features, { featureKey: 'power', value: '75' }], model).map((i) => i.code)).toEqual(
    expect.arrayContaining(['duplicate_feature', 'feature_type'])
  )
})
it('preserves valid zero as a provided number', () => {
  expect(validateDraft(nodes, [{ featureKey: 'power', value: 0 }, ...features.slice(1)], model)).toEqual([])
})
it.each(['warn', 'block'] as const)('honors the %s policy for source-backed enum values outside the catalog', (policy) => {
  const copy = structuredClone(model)
  const color = copy.featureDefinitions.find(f => f.key === 'color')!
  color.valueType = 'enum'
  color.optionValidation = policy
  color.options = [{ code: 'silver', label: '银色', value: 'silver', active: true, position: 0 }]
  const issues = validateDraft(nodes, [...features, { featureKey: 'color', value: '测试汽车定制色' }], copy)
  if (policy === 'warn') expect(issues).toEqual([])
  else expect(issues).toContainEqual(expect.objectContaining({ code: 'enum_value', target: 'root:color' }))
  expect(validateDraft(nodes, [...features, { featureKey: 'color', value: 'silver' }], copy)).toEqual([])
})
it('accepts only exact quotes from read chunks of this import', () => {
  const source: ImportSource = {
    id: 'source',
    name: '汽车电机.pdf',
    path: 'fixture.pdf',
    hash: 'hash',
    chunks: [{ id: 'c1', text: '汽车电机功率 75 kW' }],
    readChunks: ['c1']
  }
  const evidence = { sourceId: 'source', chunkId: 'c1', quote: '功率 75 kW', rationale: '原文直接说明' }
  expect(() => verifyEvidence(evidence, [source])).not.toThrow()
  expect(() => verifyEvidence({ ...evidence, quote: '功率 150 kW' }, [source])).toThrow('连续原文')
  expect(() => verifyEvidence({ ...evidence, quote: '汽车电机75 kW' }, [source])).toThrow('不能拼接')
  expect(() => verifyEvidence(evidence, [{ ...source, readChunks: [] }])).toThrow('证据定位未读取')
  expect(() => verifyEvidence(evidence, [])).toThrow()
})
it('requires OCR for image-only pages and rejects image pointers as evidence', () => {
  const text = '# Page 1\n![Page 1](http://localhost:3333/images/scan.png)'
  expect(hasReadableEvidenceText(text)).toBe(false)
  expect(hasReadableEvidenceText('Root rated power: 65 kW.')).toBe(true)
  expect(() => verifyEvidence({ sourceId: 'source', chunkId: 'c1', quote: text, rationale: '图片引用' }, [])).toThrow('OCR')
})
