import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { projectStudioTreeIssues } from './studio-tree-issues'
import { projectStudioTreePage } from './studio-tree-page'
import type { EngineeringLine, EngineeringPlan } from './engineering'

const line = (key: string, parentKey: string | null, overrides: Partial<EngineeringLine> = {}): EngineeringLine => ({ key, parentKey,
  name: `汽车电动机 ${key}`, materialNo: `AUTO-${key}`, quantity: 1, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal', ...overrides })

it('counts affected nodes once across material, quantity and operation blockers on unloaded descendants', () => {
  const lines = [line('root', null), ...Array.from({ length: 60 }, (_, index) => line(`assembly-${index}`, 'root')),
    line('deep', 'assembly-59', { materialStatus: 'placeholder', quantity: 0 }),
    line('missing-code', 'assembly-59', { materialNo: '' }), line('removed', 'assembly-59', { materialStatus: 'placeholder', status: 'removed' })]
  const plan: EngineeringPlan = { evaluationComplete: false, blockers: ['old_value_mismatch:quantity-change'], operations: [{
    id: 'quantity-change', type: 'update_quantity', targetNodeKey: 'deep', newValue: 2, status: 'pending', origin: 'explicit_clause', evidence: [] }] }
  const issues = projectStudioTreeIssues(lines, { plan, issues: [...plan.blockers, 'features_empty'] })
  const first = projectStudioTreePage(lines, { artifactId: 'frozen', ...issues })
  expect(first.nodes.find(node => node.key === 'root')?.descendantIssues).toBe(2)
  expect(first.nodes.some(node => node.key === 'assembly-59')).toBe(false)
  expect(first.globalIssues).toEqual(['features_empty'])
  const second = projectStudioTreePage(lines, { artifactId: 'frozen', ...issues, parentKey: 'root', page: 2 })
  expect(second.nodes.find(node => node.key === 'assembly-59')?.descendantIssues).toBe(2)
  const search = projectStudioTreePage(lines, { artifactId: 'frozen', ...issues, search: 'deep' })
  expect(search.nodes.find(node => node.key === 'root')?.descendantIssues).toBe(2)
  expect(search.nodes.find(node => node.key === 'deep')?.descendantIssues).toBe(1)
  expect(search.globalIssues).toEqual(['features_empty'])
})

it('uses frozen feature ownership and keeps ambiguous or product-wide checks outside node counts', () => {
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电动机' }], features: [
    { key: 'voltage', requirementCategoryCode: 'motor', name: '汽车电机电压', valueType: 'number', ownerKind: 'root', ownerRef: 'root' },
    { key: 'sensor', requirementCategoryCode: 'motor', name: '汽车电机传感器', valueType: 'string', ownerKind: 'node_instance', ownerRef: 'sensor-1' }
  ] }))
  const lines = [line('root', null), line('assembly', 'root'), line('sensor-1', 'assembly')]
  const issues = projectStudioTreeIssues(lines, { model, issues: ['feature_unit_mismatch:voltage:V',
    'feature_conflict:sensor', 'features_empty', 'feature_not_in_contract:unknown'] })
  expect([...issues.issueKeys]).toEqual(['root', 'sensor-1'])
  expect(issues.globalIssues).toEqual(['features_empty', 'feature_not_in_contract:unknown'])
  const result = projectStudioTreePage(lines, { artifactId: 'frozen', ...issues })
  expect(result.nodes.find(node => node.key === 'assembly')?.descendantIssues).toBe(1)
  expect(result.nodes.find(node => node.key === 'root')?.descendantIssues).toBe(2)
})

it('maps omitted additions to their existing parent until the new node exists', () => {
  const plan: EngineeringPlan = { evaluationComplete: false, blockers: [], operations: [{ id: 'new-sensor', type: 'add_component',
    targetNodeKey: 'assembly', parentNodeKey: 'assembly', quantity: 1, unit: 'EA', status: 'pending', origin: 'explicit_clause', evidence: [] }] }
  const lines = [line('root', null), line('assembly', 'root')]
  expect([...projectStudioTreeIssues(lines, { plan, issues: ['draft_operation_omitted:new-sensor'] }).issueKeys]).toEqual(['assembly'])
  lines.push(line('change:new-sensor', 'assembly'))
  expect([...projectStudioTreeIssues(lines, { plan, issues: ['duplicate_change:new-sensor'] }).issueKeys]).toEqual(['change:new-sensor'])
})

it('locates component blockers without counting a placeholder twice', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const plan: EngineeringPlan = { evaluationComplete: false, blockers: [], operations: [], componentChanges: [{
    id: 'sensor', title: '汽车电机传感器', searchId: id, matchId: id, featuresId: id, featureKeys: [], requirements: {},
    type: 'add_component', targetNodeKey: 'assembly', materialName: '汽车电机传感器', quantity: 1, unit: 'UNKNOWN',
    baseline: 'verified_absent', rationale: '合同明确要求增加汽车电机传感器', unresolved: [], evidence: [],
    catalogStatus: 'available', createdAt: '2026-12-03T00:00:00Z'
  }] }
  const lines = [line('root', null), line('assembly', 'root'),
    line('change:component:sensor', 'assembly', { materialStatus: 'placeholder', unit: 'UNKNOWN', change: 'added' })]
  const issues = projectStudioTreeIssues(lines, { plan, issues: ['component_material_unresolved:sensor', 'component_unit_unresolved:sensor'] })
  expect([...issues.issueKeys]).toEqual(['change:component:sensor'])
  expect(issues.globalIssues).toEqual([])
  expect(projectStudioTreePage(lines, { artifactId: 'frozen', ...issues }).nodes.find(node => node.key === 'assembly')?.descendantIssues).toBe(1)
})

it('keeps ambiguous material targets global while locating a unique explicit clause', () => {
  const lines = [line('root', null), line('assembly', 'root'), line('sensor-1', 'assembly', { materialNo: 'AUTO-SENSOR' }),
    line('sensor-2', 'assembly', { materialNo: 'AUTO-SENSOR' })]
  const intents = [{ id: 'quantity', type: 'update_quantity' as const, targetMaterialNo: 'AUTO-SENSOR', newValue: 2, evidence: [] },
    { id: 'assembly-quantity', type: 'update_quantity' as const, targetMaterialNo: 'AUTO-assembly', newValue: 2, evidence: [] }]
  const result = projectStudioTreeIssues(lines, { intents, issues: ['change_target_ambiguous:quantity', 'old_value_mismatch:assembly-quantity'] })
  expect([...result.issueKeys]).toEqual(['assembly'])
  expect(result.globalIssues).toEqual(['change_target_ambiguous:quantity'])
})
