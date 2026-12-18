jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { writeFileSync } from 'node:fs'
import { assessComponentCandidate, type ComponentCandidate } from './component-change-contracts'
import { evaluateSelectionCandidate } from './component-selection.service'
import { engineeringConstraintSchema, type EngineeringConstraint } from '../../domain/component-constraints'
import { componentInvestigations } from './component-investigation'
import { automotiveSelectionModel } from './component-selection.fixtures'
import { substitutionApplicability } from '../../domain/substitution-applicability'
import type { EngineeringLine } from './engineering'

const constraint = (patch: Partial<EngineeringConstraint>) => engineeringConstraintSchema.parse({ key: 'bore', value: 10, source: 'requirement', sourceRef: 'automotive-neutral-drawing', ...patch })
const base = { id: 'AUTO-BEARING', materialNo: 'AUTO-BEARING', name: 'Wheel bearing', source: 'material_master' as const, unit: 'EA' }
const cases: { name: string; attributes: ComponentCandidate['attributes']; constraints: EngineeringConstraint[]; expected: ComponentCandidate['status'] }[] = [
  { name: 'exact diameter', attributes: { bore: 10 }, constraints: [constraint({})], expected: 'compatible' },
  { name: 'wrong diameter despite similar name', attributes: { bore: 11 }, constraints: [constraint({})], expected: 'incompatible' },
  { name: 'missing diameter', attributes: {}, constraints: [constraint({})], expected: 'needs_verification' },
  { name: 'controlled unit equivalence', attributes: { bore: 1, bore_unit: 'cm' }, constraints: [constraint({ unit: 'mm' })], expected: 'compatible' },
  { name: 'inclusive range edge', attributes: { bore: 10.1 }, constraints: [constraint({ operator: 'range', value: [9.9,10.1] })], expected: 'compatible' },
  { name: 'outside range edge', attributes: { bore: 10.1001 }, constraints: [constraint({ operator: 'range', value: [9.9,10.1] })], expected: 'incompatible' },
  { name: 'explicit engineering tolerance', attributes: { bore: 10.01 }, constraints: [constraint({ tolerance: 0.01 })], expected: 'compatible' },
  { name: 'no implicit tolerance', attributes: { bore: 10.01 }, constraints: [constraint({})], expected: 'incompatible' },
  { name: 'unknown unit', attributes: { bore: 10, bore_unit: 'custom' }, constraints: [constraint({ unit: 'custom' })], expected: 'needs_verification' },
  { name: 'permitted interface set', attributes: { connector: 'A' }, constraints: [constraint({ key: 'connector', value: ['A','B'], operator: 'one_of' })], expected: 'compatible' },
  { name: 'wrong interface', attributes: { connector: 'C' }, constraints: [constraint({ key: 'connector', value: ['A','B'], operator: 'one_of' })], expected: 'incompatible' },
  { name: 'wrong class', attributes: { bore: 10, objectClassRef: 'seal' }, constraints: [constraint({}), constraint({ key: 'objectClassRef', value: 'bearing' })], expected: 'incompatible' }
]
it('compares unchanged 0.12 checks with v2 checks on the same neutral automotive inputs', () => {
  const results = cases.map(c => {
    const candidate = { ...base, attributes: c.attributes }
    return { scenario: c.name, expected: c.expected,
      baseline: assessComponentCandidate(candidate, c.constraints.map(({ key,value,unit }) => ({ key,value,unit }))).status,
      upgraded: evaluateSelectionCandidate(candidate, c.constraints).status }
  })
  for (const row of results) expect(row.upgraded).toBe(row.expected)
  const determinate = results.filter(r => r.expected !== 'needs_verification')
  expect(determinate.every(r => r.upgraded !== 'needs_verification')).toBe(true)
  const report = { dataset: 'neutral-automotive-constraints-v1', caveat: 'Finite engineering-check benchmark; not production-wide accuracy or whole-workflow decision accuracy.',
    cases: results, baselineCorrect: results.filter(r => r.baseline === r.expected).length, upgradedCorrect: results.filter(r => r.upgraded === r.expected).length,
    baselineUnresolved: results.filter(r => r.baseline === 'needs_verification').length, upgradedUnresolved: results.filter(r => r.upgraded === 'needs_verification').length,
    unsafeCompatibilityBefore: results.filter(r => r.expected !== 'compatible' && r.baseline === 'compatible').length, unsafeCompatibilityAfter: results.filter(r => r.expected !== 'compatible' && r.upgraded === 'compatible').length }
  if (process.env.BOM_ACCURACY_REPORT) writeFileSync(process.env.BOM_ACCURACY_REPORT, JSON.stringify(report, null, 2) + '\n')
})

it('locates equal material codes by structure instance, and requires an explicit parameter mapping', () => {
  const model = automotiveSelectionModel()
  const lines: EngineeringLine[] = ['front','rear'].map(key => ({ key, parentKey: 'root', name: 'Wheel bearing', materialNo: 'AUTO-SAME', quantity: 1, unit: 'EA', attributes: { superBomNodeKey: key, objectClassRef: 'bearing', bore: 8, bore_unit: 'mm' }, materialStatus: 'formal', status: 'active', change: 'unchanged' }))
  const observations = [{ featureKey: 'front-request', value: 10, unit: 'mm', confidence: 1, evidence: [] }]
  const tasks = componentInvestigations(model, observations, lines)
  expect(tasks).toHaveLength(1); expect(tasks[0].nodeKeys).toEqual(['front']); expect(tasks[0].unresolved).toEqual([])
  expect(tasks[0].constraints[0]).toMatchObject({ key: 'bore', value: 10, sourceRef: 'front-request' })
  delete model.featureUsages[0].targetParameterKey
  expect(componentInvestigations(model, observations, lines)[0].unresolved).toContain('parameter_mapping_missing:front-request')
})
it('excludes wrong classes, expired rules and version 10 from a version 1 to 2 interval', () => {
  const rule = { status: 'published', productFamilyKey: 'auto', sourceMaterialNo: 'AUTO-A', materialClass: 'bearing', componentRole: 'front', superBomVersionFrom: '1', superBomVersionTo: '2', featureConditions: { bore: 10 } }
  const input = { productFamilyKey: 'auto', superBomVersion: '1.5', sourceMaterialNo: 'AUTO-A', materialClass: 'bearing', componentRole: 'front', featureSnapshot: { bore: 10 } }
  expect(substitutionApplicability(rule, input)).toEqual([])
  expect(substitutionApplicability(rule, { ...input, materialClass: 'seal' })).toContain('policy_materialClass_mismatch')
  expect(substitutionApplicability(rule, { ...input, superBomVersion: '10' })).toContain('policy_version_mismatch')
  expect(substitutionApplicability({ ...rule, effectiveTo: new Date(0) }, input)).toContain('policy_outside_validity')
})
