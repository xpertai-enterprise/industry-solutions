jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { featureGapSchema } from '../evolution/contracts'
import { classifyFeatureGap } from '../evolution/feature-candidate'
import { optionalFeatureAbsence, requirementIdentity } from '../evolution/optional-absence'
import { featureInvestigationInputSchema } from './contracts'
import { resolveRequirementSchema } from './requirement-resolution'
import { assertDocumentAuthority } from '../runtime/document-bom.store'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const detail = { subject: 'Automotive motor cooling', condition: 'Special operating conditions', applicability: 'unknown', strength: 'mandatory', relation: 'supplements', relatedClause: 'Cooling schedule', constraint: 'Adequate cooling margin', unresolved: ['Which operating temperature applies?'] } as const
const gap = featureGapSchema.parse({ label: 'Cooling', featureKey: 'cooling', category: 'clarification', value: null, engineeringImpact: false, explanation: 'The appendix adds an undefined operating condition.', detail, evidence: [{ sourceId: id(1), sourceRevision: 'r1', chunkId: 'appendix', quote: 'Adequate cooling margin under special conditions.' }] })
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: 'Automotive motor' }], features: [{ key: 'cooling', name: 'Cooling', valueType: 'string', categoryKey: 'motor', requirementCategoryCode: 'motor' }], sourceEvidence: [], featureBindings: [], nodes: [], rules: [] }))

it('preserves vague requirements on optional known fields and does not interpret null as absence', () => {
  const classified = classifyFeatureGap(model, gap)
  expect(classified.category).toBe('clarification')
  expect(classified.engineeringImpact).toBe(true)
  expect(optionalFeatureAbsence(model, classified)).toBe(false)
  expect(classifyFeatureGap(model, { ...gap, category: 'alias', value: 'adequate' }).category).toBe('clarification')
})
it('does not merge different conditions just because field, value and source are identical', () => {
  expect(requirementIdentity(gap)).not.toBe(requirementIdentity({ ...gap, detail: { ...gap.detail!, condition: 'Cold start' } }))
})
it('accepts a structured no-value report and rejects a placeholder found result', () => {
  const result = { outcome: 'requires_clarification', summary: 'Scope remains undefined', limitations: '', candidates: [], supportingEvidence: [], requirements: [{ detail, evidence: gap.evidence }] }
  expect(featureInvestigationInputSchema.parse({ groupId: id(2), result }).result.requirements).toHaveLength(1)
  expect(() => featureInvestigationInputSchema.parse({ groupId: id(2), result: { ...result, outcome: 'found' } })).toThrow()
})
it('reserves resolution for authenticated human engineering review and disallows conflict shortcuts', () => {
  expect(() => assertDocumentAuthority({ scope: { tenantId: id(1), organizationId: id(2), userId: id(3) }, surface: 'agent', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }, 'resolve_requirement_gap')).toThrow('human View decision')
  expect(() => resolveRequirementSchema.parse({ caseId: id(1), productLineId: id(2), expectedRevision: 1, operationId: 'resolution', gapId: id(3), investigationId: id(4), requirementIndex: 0, decision: 'clarified', reason: 'Verified the automotive operating condition', requirement: { category: 'source_conflict', label: 'Cooling', value: 'liquid' } })).toThrow()
})
