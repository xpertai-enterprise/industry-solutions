import { assessPriorityCandidate } from './pbom-priority-matching'
import { compareObjectFeatures } from './pbom-object-comparison'
import { emptySuperBomModel, getSuperBomFeatures, superBomModelSchema } from './super-bom-model'

const model = superBomModelSchema.parse({
  ...emptySuperBomModel(),
  requirementCategories: [{ code: 'auto', name: '汽车电驱' }],
  featureDefinitions: [{ key: 'thermal', revision: 1, name: '汽车电机热分级', categoryKey: 'auto', requirementCategoryCode: 'auto', valueType: 'string', purposes: ['configuration_input'] }],
  featureAssignments: [{ key: 'thermal', definitionRef: 'thermal', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: true, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1 } }]
})
const value = (featureKey: string, normalizedValue: string) => ({ featureKey, featureName: featureKey, normalizedValue })


it('matches formatting without rewriting values or bypassing missing units', () => {
  const fields = getSuperBomFeatures(model)
  const targets = [{ featureKey: 'thermal', value: '１５５ （Ｆ）', evidence: [{ sourceId: 'source-1', quote: '１５５ （Ｆ）' }] }]
  const candidates = [value('thermal', '155(F)')]
  const before = JSON.stringify({ targets, candidates })
  const result = assessPriorityCandidate(fields, targets, candidates)
  expect(result.summary.fullyMatched).toBe(true)
  expect(result.comparisons[0]).toMatchObject({ status: 'matched', caseValue: '１５５ （Ｆ）', referenceValue: '155(F)' })
  expect(JSON.stringify({ targets, candidates })).toBe(before)
  expect(assessPriorityCandidate(fields, [{ ...targets[0], unit: '台' }], candidates).comparisons[0].status).toBe('unit_mismatch')
})


it('uses the same formatting comparison for object rows and retains source evidence', () => {
  const targets = [{ featureKey: 'thermal', value: '155 (F)', evidence: [{ sourceId: 'source-1', quote: '155 (F)' }] }]
  const candidates = [value('thermal', '１５５（Ｆ）')]
  const rows = compareObjectFeatures(model, targets, candidates, [], [], model)
  expect(rows[0]).toMatchObject({ status: 'matched', caseValue: '155 (F)', referenceValue: '１５５（Ｆ）', evidence: targets[0].evidence })
  expect(compareObjectFeatures(model, [{ ...targets[0], unit: '台' }], candidates, [], [], model)[0].status).toBe('unit_mismatch')
})
