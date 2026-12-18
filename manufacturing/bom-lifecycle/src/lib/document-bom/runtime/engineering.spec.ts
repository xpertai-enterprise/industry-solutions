import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { assessDocumentCandidate, compileDocumentPlan, materializeDocumentBom, validateEngineeringTree, type EngineeringLine, type EngineeringMatch } from './engineering'
import type { DocumentChangeIntent, DocumentFeatureObservation } from './contracts'

const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'product', name: '产品' }], features: [
  {revision: 1, categoryKey: 'product', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'platform', name: '汽车平台', requirementCategoryCode: 'product', valueType: 'string', required: true, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 2, missingPolicy: 'block' } },
  {revision: 1, categoryKey: 'product', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: '防护等级', requirementCategoryCode: 'product', valueType: 'string', required: true }
], nodes: [], featureBindings: [], rules: [] }))
const evidence = [{ sourceId: '00000000-0000-4000-a000-000000000001', sourceRevision: 'source-r1', chunkId: 'chunk1', quote: '汽车电机：平台 EV-A，防护 IP67。' }]
const features: DocumentFeatureObservation[] = [{ featureKey: 'platform', value: 'EV-A', confidence: 1, evidence }, { featureKey: 'protection', value: 'IP67', confidence: 1, evidence }]
const root: EngineeringLine = { key: 'root', parentKey: null, materialNo: 'AUTO-EV-001', name: '汽车电机总成', quantity: 1, unit: 'SET', attributes: { protection: 'IP54' }, status: 'active', change: 'unchanged', materialStatus: 'formal' }
const child: EngineeringLine = { ...root, key: 'rotor', parentKey: 'root', materialNo: 'AUTO-ROTOR-001', name: '转子', unit: 'EA', attributes: {} }
const match: EngineeringMatch = { selectedRootId: '00000000-0000-4000-a000-000000000002', rootContentHash: 'hash', candidates: [], lines: [root, child], features: [{ featureKey: 'platform', featureName: '汽车平台', normalizedValue: 'EV-A' }, { featureKey: 'protection', featureName: '防护等级', normalizedValue: 'IP54' }], evaluatedAt: new Date().toISOString(), algorithm: 'feature-contract-v1' }
const accept = (plan: ReturnType<typeof compileDocumentPlan>) => plan.operations.map((item) => ({ ...item, status: 'accepted' as const }))

describe('shared document BOM engineering', () => {
  it('changes a product attribute without changing unit, quantities or source BOM', () => {
    const plan = compileDocumentPlan(model, features, [], match)
    expect(plan.blockers).toEqual([])
    expect(plan.operations).toHaveLength(1)
    const result = materializeDocumentBom(match.lines, accept(plan))
    expect(result[0]).toMatchObject({ unit: 'SET', quantity: 1, attributes: { protection: 'IP67' }, change: 'updated' })
    expect(match.lines[0].attributes.protection).toBe('IP54')
    expect(result[1]).toEqual(child)
    expect(validateEngineeringTree(result)).toEqual([])
  })
  it('permits reuse only after a complete equal-feature assessment', () => {
    const observations = features.map((item) => item.featureKey === 'protection' ? { ...item, value: 'IP54' } : item)
    expect(compileDocumentPlan(model, observations, [], match)).toMatchObject({ operations: [], blockers: [], evaluationComplete: true })
    expect(compileDocumentPlan(model, [], [], match).evaluationComplete).toBe(false)
    expect(compileDocumentPlan(model, [observations[0]], [], match).blockers).toContain('required_feature_missing:protection')
  })
  it('never selects an ineligible platform or treats low-confidence extraction as complete', () => {
    expect(assessDocumentCandidate(model, features, [{ featureKey: 'platform', featureName: '平台', normalizedValue: 'EV-B' }]).eligible).toBe(false)
    expect(compileDocumentPlan(model, features.map((item) => ({ ...item, confidence: 0.3 })), [], match).evaluationComplete).toBe(false)
  })
  it('does not approve reuse for equal numbers in different units', () => {
    const observations = features.map(item => ({ ...item, value: item.featureKey === 'protection' ? 'IP54' : item.value, unit: 'kW' }))
    const plan = compileDocumentPlan(model, observations, [], match)
    expect(plan.evaluationComplete).toBe(false)
    expect(plan.blockers).toContain('reference_unit_mismatch:platform')
  })
  it('keeps unmentioned components and requires exact unambiguous explicit targets', () => {
    const intent: DocumentChangeIntent = { id: 'quantity', type: 'update_quantity', targetMaterialNo: child.materialNo, oldValue: 1, newValue: 2, evidence }
    const plan = compileDocumentPlan(model, features, [intent], match)
    expect(plan.blockers).toEqual([])
    expect(materializeDocumentBom(match.lines, accept(plan))[1].quantity).toBe(2)
    expect(compileDocumentPlan(model, features, [{ ...intent, targetMaterialNo: 'unknown' }], match).blockers).toContain('change_target_missing:quantity')
    expect(compileDocumentPlan(model, features, [intent], { ...match, lines: [...match.lines, { ...child, key: 'rotor2' }] }).blockers).toContain('change_target_ambiguous:quantity')
  })
  it('records the actual quantity before a notice change and rejects contradictory root requirements', () => {
    const plan = compileDocumentPlan(model, features, [{ id: 'q', type: 'update_quantity', targetNodeKey: 'rotor', newValue: 8, evidence }], match)
    expect(plan.operations.find((item) => item.id === 'q')?.oldValue).toBe(1)
    const conflict = compileDocumentPlan(model, features, [{ id: 'p', type: 'update_root_attribute', featureKey: 'protection', newValue: 'IP55', evidence }], match)
    expect(conflict.blockers.some((item) => item.startsWith('feature_clause_conflict'))).toBe(true)
  })
  it('blocks stale old values, cyclic moves and contradictory removal before human approval', () => {
    const quantity: DocumentChangeIntent = { id: 'q', type: 'update_quantity', targetNodeKey: 'rotor', oldValue: 9, newValue: 2, evidence }
    expect(compileDocumentPlan(model, features, [quantity], match).blockers).toContain('old_value_mismatch:q')
    expect(compileDocumentPlan(model, features, [{ id: 'move', type: 'move_component', targetNodeKey: 'rotor', parentNodeKey: 'rotor', evidence }], match).evaluationComplete).toBe(false)
    expect(compileDocumentPlan(model, features, [{ id: 'remove', type: 'remove_component', targetNodeKey: 'rotor', evidence }, { ...quantity, oldValue: 1 }], match).blockers).toContain('conflicting_remove:rotor')
  })
  it('makes added unknown components placeholders and rejects pending operations', () => {
    const plan = compileDocumentPlan(model, features, [{ id: 'seal', type: 'add_component', parentNodeKey: 'root', materialName: '汽车电机密封件', quantity: 1, unit: 'EA', evidence }], match)
    expect(plan.blockers).toEqual([])
    expect(() => materializeDocumentBom(match.lines, plan.operations)).toThrow()
    const result = materializeDocumentBom(match.lines, accept(plan))
    expect(result.find((item) => item.key === 'change:seal')).toMatchObject({ materialStatus: 'placeholder', parentKey: 'root', materialNo: '' })
    expect(validateEngineeringTree(result)).toContain('material_request_missing')
  })
})
