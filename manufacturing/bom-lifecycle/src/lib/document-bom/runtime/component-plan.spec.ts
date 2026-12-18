jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { assessComponentCandidate, componentChangeRecordSchema } from './component-change-contracts'
import { compileDocumentPlan, materializeDocumentBom, type EngineeringLine, type EngineeringMatch } from './engineering'
import { previewDocumentPlan } from './plan-preview'

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const evidence = [{ sourceId: id(1), chunkId: 'clause-1', sourceRevision: 'R1', quote: '汽车驱动电机绕组配置六个温度传感器。' }]
const root: EngineeringLine = { key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR-001', name: '汽车驱动电机', quantity: 1, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }
const stator: EngineeringLine = { ...root, key: 'stator', parentKey: 'root', materialNo: 'AUTO-STATOR-001', name: '汽车电机定子' }
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'thermal', name: '热管理' }], features: [{ requirementCategoryCode: 'thermal', key: 'sensor_type', name: '传感器类型', valueType: 'string' }, { requirementCategoryCode: 'thermal', key: 'sensor_count', name: '传感器数量', valueType: 'number' }], nodes: [], rules: [] }))
const observations = [{ featureKey: 'sensor_type', value: 'RTD', confidence: 1, evidence }, { featureKey: 'sensor_count', value: 6, confidence: 1, evidence }]
const match: EngineeringMatch = { selectedRootId: id(2), rootContentHash: 'hash', candidates: [], lines: [root, stator], features: [], evaluatedAt: '2026-01-01', algorithm: 'feature-contract-v1' }
const proposal = componentChangeRecordSchema.parse({ id: 'winding-sensors', title: '绕组测温组件', searchId: id(3), type: 'add_component', targetNodeKey: 'stator', materialName: '绕组温度传感器', quantity: 6, unit: 'EA', quantityFeatureKey: 'sensor_count', baseline: 'unknown', rationale: '原文明确六个传感器，原定子组件配置仍待核实。', unresolved: ['传感器安装规格待核实'], evidence, matchId: id(4), featuresId: id(5), featureKeys: ['sensor_type', 'sensor_count'], requirements: { sensor_type: 'RTD', sensor_count: 6 }, catalogStatus: 'local_only', createdAt: '2026-01-01' })

it('groups type and count into one component with six units, previews blocked drafts, and leaves source and approval intact', () => {
  const plan = compileDocumentPlan(model, observations, [], match, [], [proposal])
  expect(plan.operations.filter(o => o.type === 'add_component')).toHaveLength(1)
  expect(plan.blockers).toEqual(expect.arrayContaining(['component_baseline_unknown:winding-sensors', 'component_material_unresolved:winding-sensors']))
  const preview = previewDocumentPlan(match.lines, plan)
  expect(preview.partial).toBe(true)
  expect(preview.omitted).toEqual([])
  expect(preview.lines.find(n => n.key === 'change:component:winding-sensors')).toMatchObject({ quantity: 6, parentKey: 'stator', materialNo: '', materialStatus: 'placeholder', change: 'added' })
  expect(match.lines).toHaveLength(2)
  expect(plan.operations.every(o => o.status === 'pending')).toBe(true)
  expect(plan.evaluationComplete).toBe(false)
  expect(() => materializeDocumentBom(match.lines, plan.operations)).toThrow()
})

it('keeps valid draft groups when another group cannot be located', () => {
  const plan = compileDocumentPlan(model, observations, [], match, [], [proposal])
  plan.operations.unshift({ id: 'missing-target', type: 'update_quantity', targetNodeKey: 'absent', quantity: 2, evidence, status: 'pending', origin: 'explicit_clause' })
  const preview = previewDocumentPlan(match.lines, plan)
  expect(preview.omitted).toEqual(['missing-target'])
  expect(preview.lines).toHaveLength(3)
})

it('rejects an assembly code swap that would leave old children under the new assembly', () => {
  expect(() => materializeDocumentBom(match.lines, [{ id: 'replace-assembly', type: 'replace_component', targetNodeKey: 'root', materialNo: 'AUTO-MOTOR-002', evidence, status: 'accepted', origin: 'explicit_clause' }])).toThrow('replacement subtree')
})

it('treats missing specifications as unknown and any known incompatibility as a rejection', () => {
  const candidate = { id: 'candidate-1', materialNo: 'AUTO-SENSOR-001', name: '汽车温度传感器', unit: 'EA', source: 'pbom_library' as const, attributes: { sensor_type: 'NTC' } }
  expect(assessComponentCandidate(candidate, []).status).toBe('needs_verification')
  const assessed = assessComponentCandidate(candidate, [{ key: 'sensor_type', value: 'RTD' }, { key: 'length', value: 30 }])
  expect(assessed.status).toBe('incompatible')
  expect(assessed.checks.map(c => c.status)).toEqual(['different', 'unknown'])
  expect(assessComponentCandidate({ ...candidate, attributes: { length: 30 } }, [{ key: 'length', value: 30, unit: 'mm' }]).status).toBe('needs_verification')
})
