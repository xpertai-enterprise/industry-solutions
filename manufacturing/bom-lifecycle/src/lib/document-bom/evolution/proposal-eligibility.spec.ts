import { featureGapSchema } from './contracts'
import { automaticProposalIssue } from './proposal-eligibility'
const gap = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机冷却方式', explanation: 'The source specifies liquid cooling.', value: 'liquid', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'chunk', quote: '汽车电机采用液冷' }] })
it('prepares concrete supported requirements, including zero and false', () => {
  for (const value of ['liquid', 0, false]) expect(automaticProposalIssue({ ...gap, value })).toBeUndefined()
})
it('does not create automatic proposals from absent values, evidence or unresolved scope', () => {
  expect(automaticProposalIssue({ ...gap, evidence: [] })).toBe('missing_evidence')
  for (const value of [null, '', '   ', []]) expect(automaticProposalIssue({ ...gap, value })).toBe('missing_value')
  expect(automaticProposalIssue({ ...gap, detail: { subject: 'Cooling', condition: '', applicability: 'unknown', strength: 'mandatory', relation: 'standalone', relatedClause: '', constraint: '', unresolved: ['Which product?'] } })).toBe('unresolved_requirement')
  expect(automaticProposalIssue({ ...gap, category: 'feature_definition_update' })).toBe('unsupported_automatic_change')
})
