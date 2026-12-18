import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { rankDocumentCandidates } from './engineering'
import { projectMatchCandidate } from './match-view'

const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
  {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'platform', name: '汽车平台', requirementCategoryCode: 'auto', valueType: 'string', required: true },
  {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'drive', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'drive', name: '驱动方式', requirementCategoryCode: 'auto', valueType: 'string', required: true }
], nodes: [], featureBindings: [], rules: [] }))
const observations = getSuperBomFeatures(model).map(f => ({ featureKey: f.key, value: 'target', confidence: 1, evidence: [] }))

it('keeps ten ranked references even when every reference is partial or missing all features', () => {
  const roots = Array.from({ length: 15 }, (_, index) => ({ id: `root-${index}`, itemNumber: `AUTO-${String(index).padStart(2, '0')}`, version: '1' }))
  const values = [{ rootId: 'root-14', featureKey: 'drive', featureName: '驱动方式', normalizedValue: 'target' }]
  const ranked = rankDocumentCandidates(model, observations, roots, values)
  expect(ranked).toHaveLength(10)
  expect(ranked[0]).toMatchObject({ id: 'root-14', eligible: false, reason: 'partial_reference_match' })
  expect(ranked.every(row => !row.eligible)).toBe(true)
  expect(rankDocumentCandidates(model, observations, [...roots].reverse(), values)).toEqual(ranked)
  const projected = projectMatchCandidate(ranked[0], ranked[0].id)
  expect(projected).toMatchObject({ selected: true, eligible: false, comparisons: ranked[0].comparisons, summary: ranked[0].summary })
  expect(projected.score).toBe(ranked[0].score * 100)
})

it('shows recorded historical differences without inventing a new score or dropping unknown data', () => {
  const projected = projectMatchCandidate({ id: 'old', code: 'AUTO-OLD', version: '1', eligible: false, score: 0.5753, reason: 'required_feature_mismatch', differences: [
    { featureKey: 'platform', featureName: '汽车平台', type: 'mismatch', caseValue: 'EV-A', candidateValue: 'EV-B', requiredForMatch: true, weight: 2 },
    { featureKey: 'drive', featureName: '驱动方式', type: 'missing', caseValue: 'AWD', requiredForMatch: true, weight: 1 }
  ] }, null)
  expect(projected.score).toBe(57.53)
  expect(projected.summary).toBeUndefined()
  expect(projected.comparisons).toHaveLength(2)
  expect(projected.comparisons?.[1]).toMatchObject({ status: 'reference_missing', referenceValue: null, caseValue: 'AWD' })
})
