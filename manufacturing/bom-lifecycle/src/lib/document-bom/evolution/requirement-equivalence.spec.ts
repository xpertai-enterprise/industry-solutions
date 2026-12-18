jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { featureGapSchema } from './contracts'
import { equivalentRequirements, groupRequirementRecords, mergeRequirementEvidence } from './requirement-equivalence'

const requirement = () => featureGapSchema.parse({ label: '汽车电机涂装颜色', category: 'new_feature', value: '蓝色', explanation: '外壳涂装要求', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'color-1', quote: '汽车电机外壳为蓝色' }] })
const detail = { subject: '汽车电机外壳', condition: '出口车型', applicability: 'applies' as const, strength: 'mandatory' as const, relation: 'standalone' as const, relatedClause: '', constraint: '蓝色', unresolved: [] }

it('merges repeated clauses across chunks and documents, retaining every distinct evidence locator', () => {
  const a = requirement(), b = { ...a, evidence: [{ ...a.evidence[0], chunkId: 'color-2' }] }
  expect(equivalentRequirements(a, b)).toBe(true)
  expect(equivalentRequirements(a, { ...b, evidence: [{ ...b.evidence[0], sourceId: '22222222-2222-4222-8222-222222222222' }] })).toBe(true)
  expect(mergeRequirementEvidence(a.evidence, b.evidence, a.evidence)).toHaveLength(2)
})

it('keeps conflicting values, units, conditions, applicability and source revisions separate', () => {
  const a = { ...requirement(), detail }
  for (const b of [{ ...a, value: '红色' }, { ...a, unit: 'kg' }, { ...a, category: 'source_conflict' as const },
    { ...a, detail: { ...detail, condition: '国内车型' } }, { ...a, detail: { ...detail, applicability: 'unknown' as const } },
    { ...a, evidence: [{ ...a.evidence[0], sourceRevision: 'R2' }] }]) expect(equivalentRequirements(a, b)).toBe(false)
  // Without structured qualifications, a different clause may hide a different condition.
  expect(equivalentRequirements(requirement(), { ...requirement(), evidence: [{ ...a.evidence[0], quote: '仅出口车型的汽车电机外壳为蓝色' }] })).toBe(false)
})

it('groups only within one product and binding, retaining all original records and request links', () => {
  const a = { id: 'first', productLineId: 'product-1', contextArtifactId: 'context-1', input: requirement(), status: 'open', requestId: null }
  const b = { ...a, id: 'prepared', status: 'proposed', requestId: 'request-1', input: { ...a.input, evidence: [{ ...a.input.evidence[0], chunkId: 'color-2' }] } }
  const groups = groupRequirementRecords([a, b, { ...a, id: 'other-product', productLineId: 'product-2' }, { ...a, id: 'other-binding', contextArtifactId: 'context-2' }])
  expect(groups).toHaveLength(3)
  expect(groups[0].representative.id).toBe('prepared')
  expect(groups[0].members.map(item => item.id)).toEqual(['first', 'prepared'])
  expect(groups[0].evidence).toHaveLength(2)
  expect(a.input.evidence).toHaveLength(1)
})

it('retains more than twenty accumulated sources without truncation', () => {
  const a = requirement()
  const evidence = mergeRequirementEvidence(...Array.from({ length: 25 }, (_, i) => [{ ...a.evidence[0], chunkId: `color-${i}` }]))
  expect(featureGapSchema.parse({ ...a, evidence }).evidence).toHaveLength(25)
})

it('ignores duplicated and clipped table cells, while preserving separate conditions', () => {
  const a = requirement()
  const clause = '汽车电机外壳为蓝色。质保期一年，以发运之日起十八个月为限。'
  const withQuote = (quote: string) => ({ ...a, evidence: [{ ...a.evidence[0], quote }] })
  expect(equivalentRequirements(withQuote(`| ${clause} | ${clause} | 汽车电机外壳为`), withQuote(`为蓝色。质保期一年，以发运之日起十八个月为限。 | ${clause} |`))).toBe(true)
  expect(equivalentRequirements(withQuote('1、汽车电机外壳为蓝色 | 2、随车提供两份说明书'), withQuote('1、汽车电机外壳为蓝色 |'))).toBe(true)
  expect(equivalentRequirements(withQuote('仅出口车型 | 1、汽车电机外壳为蓝色'), withQuote('仅国内车型 | 1、汽车电机外壳为蓝色'))).toBe(false)
})
