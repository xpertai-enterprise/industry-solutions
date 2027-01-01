import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
import { compareObjectFeatures, objectComparisonSchema, summarizeObjectMatch, type ObjectComparison } from './pbom-object-comparison'
import { compareReferenceCandidates, compareReferenceStructure, referenceAdmission, referenceRankingReason } from './pbom-reference-structure'

const row = (key: string, status: ObjectComparison['status'], policy: Record<string, unknown> = {}) => objectComparisonSchema.parse({
  featureKey: key, featureName: key, definitionRef: key, objectKey: 'root', objectName: '汽车驱动电机',
  ownerKind: 'root', ownerRef: 'root', nodeKey: null, parentNodeKey: null, mappingCandidates: [],
  status, caseValue: 'requested', referenceValue: status === 'reference_missing' ? null : 'recorded',
  caseUnit: null, referenceUnit: null, required: false, weight: 1, mode: 'exact', impacts: [], evidence: [], referenceEvidence: null, ...policy
})
const candidate = (id: string, rows: ObjectComparison[]) => ({
  id, code: `AUTO-${id}`, version: '1', eligible: referenceAdmission(rows) === 'passed', admission: referenceAdmission(rows),
  objectSummary: summarizeObjectMatch(rows), structureComparison: compareReferenceStructure([], [], 'AUTO')
})

it('prefers 17 matching specifications with five unknowns to 14 matches with four unknowns', () => {
  const rows = (matched: number, mismatched: number, unknown: number) => [
    ...Array.from({ length: matched }, (_, i) => row(`match-${i}`, 'matched')),
    ...Array.from({ length: mismatched }, (_, i) => row(`difference-${i}`, 'value_mismatch')),
    ...Array.from({ length: unknown }, (_, i) => row(`unknown-${i}`, 'reference_missing'))
  ]
  const closest = candidate('DRIVE-A', rows(17, 1, 5)), other = candidate('DRIVE-B', rows(14, 5, 4))
  expect([other, closest].sort(compareReferenceCandidates)[0].id).toBe(closest.id)
  expect(referenceRankingReason(closest, other)).toBe('features')
})

it('does not let many supporting matches or a perfect structure offset a core specification mismatch', () => {
  const common = Array.from({ length: 20 }, (_, i) => row(`support-${i}`, 'matched'))
  const closest = candidate('DRIVE-A', [row('power', 'matched', { priority: 'core' }), ...common.map(r => ({ ...r, status: 'reference_missing' as const }))])
  const other = candidate('DRIVE-B', [row('power', 'value_mismatch', { priority: 'core' }), ...common])
  other.structureComparison = { ...other.structureComparison, status: 'evaluated', score: 100, fullMatch: true }
  expect([other, closest].sort(compareReferenceCandidates)[0].id).toBe(closest.id)
  expect(referenceRankingReason(closest, other)).toBe('core')
})

it('admits missing reference values for review without waiving required conflicts or incompatible units', () => {
  expect(referenceAdmission([row('power', 'value_mismatch', { required: true })])).toBe('blocked')
  expect(referenceAdmission([row('power', 'reference_missing', { required: true })])).toBe('passed')
  expect(referenceAdmission([row('power', 'unit_mismatch', { priority: 'core' })])).toBe('unresolved')
  expect(referenceAdmission([row('power', 'reference_missing', { priority: 'core' })])).toBe('passed')
  expect(referenceAdmission([row('finish', 'reference_missing', { missingPolicy: 'block' })])).toBe('passed')
  expect(referenceAdmission([row('power', 'value_mismatch', { priority: 'core' })])).toBe('passed')
  expect(referenceAdmission([row('finish', 'reference_missing')])).toBe('passed')
  expect(referenceAdmission([row('plate', 'reference_mapping_unresolved', { required: true })])).toBe('passed')
  expect(referenceAdmission([row('frame', 'object_ambiguous', { required: true })])).toBe('unresolved')
  expect(referenceAdmission([row('frame', 'contract_mismatch', { required: true })])).toBe('unresolved')
})

it('ranks known core constraints before unknown ones and never rewards empty evidence', () => {
  const known = candidate('DRIVE-A', [row('power', 'matched', { priority: 'core' })])
  const unknown = candidate('DRIVE-B', [row('power', 'reference_missing', { priority: 'core' })])
  expect([unknown, known].sort(compareReferenceCandidates)[0].id).toBe(known.id)
  const ordinary = candidate('DRIVE-C', [row('finish', 'matched')])
  const empty = candidate('DRIVE-D', [row('finish', 'reference_missing')])
  expect([empty, ordinary].sort(compareReferenceCandidates)[0].id).toBe(ordinary.id)
})

it('uses structure for equally matching core specifications and retains deterministic ties', () => {
  const a = candidate('DRIVE-A', [row('power', 'matched', { priority: 'core' })])
  const b = candidate('DRIVE-B', [row('power', 'matched', { priority: 'core' })])
  b.structureComparison = { ...b.structureComparison, status: 'evaluated', score: 80 }
  expect([a, b].sort(compareReferenceCandidates)[0].id).toBe(b.id)
  b.structureComparison = a.structureComparison
  expect([b, a].sort(compareReferenceCandidates)[0].id).toBe(a.id)
  expect(referenceRankingReason(a, b)).toBe('stable')
})

it('separates known differences, verification work and core coverage in the saved assessment', () => {
  const summary = summarizeObjectMatch([
    row('power', 'matched', { priority: 'core' }), row('voltage', 'value_mismatch', { priority: 'core' }),
    row('finish', 'reference_missing'), row('size', 'unit_mismatch')
  ])
  expect(summary).toMatchObject({ matched: 1, mismatched: 1, unresolved: 2, core: { compared: 2, matched: 1, mismatched: 1, unresolved: 0, score: 0.5 } })
})

it('uses the frozen model priority and checks core requirements even when no observation is supplied', () => {
  const model = superBomModelSchema.parse({ ...emptySuperBomModel(),
    requirementCategories: [{ code: 'drive', name: '汽车驱动' }],
    featureDefinitions: [{ key: 'power', revision: 1, name: '电机功率', categoryKey: 'drive', requirementCategoryCode: 'drive', valueType: 'number', purposes: ['configuration_input'] }],
    featureAssignments: [{ key: 'power', definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', matchPolicy: { priority: 'core' } }]
  })
  expect(model.featureAssignments[0].matchPolicy).toMatchObject({ priority: 'core', requiredForMatch: false })
  const rows = compareObjectFeatures(model, [], [{ featureKey: 'power', featureName: '电机功率', normalizedValue: 11 }], [], [], model)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ status: 'case_missing', priority: 'core' })
  expect(referenceAdmission(rows)).toBe('unresolved')
})

it('preserves old feature policies without inventing a core classification', () => {
  const old = row('power', 'matched')
  expect(old).not.toHaveProperty('priority')
  expect(summarizeObjectMatch([old]).core).toBeUndefined()
})
