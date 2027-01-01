jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { conflictCandidateDiagnostics, conflictFingerprint, matchingExperience, experienceOrigin } from './conflict-policy'
import { assertDocumentAuthority, assertDocumentExecution } from '../runtime/document-bom.store'
import { documentStageToolNames } from '../runtime/capability-contracts'
import type { DocumentActor, DocumentFeatureObservation } from '../runtime/contracts'
import type { ConflictCandidate } from './contracts'
const observations: DocumentFeatureObservation[] = [
  { featureKey: 'sensor', value: 'NONE', confidence: 1, evidence: [{ sourceId: 'source', sourceRevision: 'r1', chunkId: 'intake', quote: '汽车驱动电机输入表：无定子测温' }] },
  { featureKey: 'sensor', value: 'PTC', confidence: 1, evidence: [{ sourceId: 'source', sourceRevision: 'r1', chunkId: 'winding', quote: '汽车驱动电机绕组变更：带 PTC 测温' }] }
]
const candidate: ConflictCandidate = { featureKey: 'sensor', selectedValue: 'PTC', rationale: '测试候选，仅用于验证适用条件，不代表实际工程裁定。', limitations: '仅用于人工审核过的同类汽车电机资料冲突。', signals: [{ value: 'NONE', quoteContains: '输入表：无定子测温' }, { value: 'PTC', quoteContains: '绕组变更：带 PTC 测温' }] }
it('matches both reviewed phrases, rejects incomplete evidence, unexpected values and unrelated features', () => {
  expect(matchingExperience(candidate, observations)).toBe(true)
  expect(matchingExperience(candidate, observations.slice(0,1))).toBe(false)
  expect(matchingExperience(candidate, observations.map(o => ({ ...o, evidence: [] })))).toBe(false)
  expect(matchingExperience(candidate, [...observations, { ...observations[0], value: 'PT100' }])).toBe(false)
  expect(matchingExperience({ ...candidate, selectedValue: 'PT100' }, observations)).toBe(false)
  expect(matchingExperience({ ...candidate, featureKey: 'rotor_sensor' }, observations)).toBe(false)
})
it('freezes evidence independently of duplicate submission order and detects revised sources', () => {
  const hash = conflictFingerprint(observations, 'sensor')
  expect(conflictFingerprint([observations[1], ...observations], 'sensor')).toBe(hash)
  expect(conflictFingerprint(observations.map(o => ({ ...o, evidence: o.evidence.map(e => ({ ...e, sourceRevision: 'r2' })) })), 'sensor')).not.toBe(hash)
})
it('allows corroborating value-only cells but requires contextual evidence for every side', () => {
  const cell = { ...observations[1].evidence[0], quote: 'PTC' }
  expect(matchingExperience(candidate, [observations[0], { ...observations[1], evidence: [cell, ...observations[1].evidence] }])).toBe(true)
  expect(matchingExperience(candidate, [observations[0], { ...observations[1], evidence: [cell] }])).toBe(false)
  expect(matchingExperience(candidate, [observations[0], { ...observations[1], evidence: [...observations[1].evidence, { ...cell, quote: '汽车电机其他未审核的说明' }] }])).toBe(false)
  expect(matchingExperience(candidate, observations.map((o, i) => ({ ...o, unit: i ? 'V' : 'kW' })))).toBe(false)
})
it('isolates conflict analysis from feature mutation, publication and other product scopes', () => {
  const actor: DocumentActor = { surface: 'agent', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], scope: { tenantId: 't', organizationId: 'o', userId: 'u' }, execution: { caseId: 'case', productLineId: 'product', nodeKey: 'product-feature-conflict', operationId: 'analysis', featureKey: 'sensor' } }
  const input = { caseId: 'case', productLineId: 'product', operationId: 'write', expectedRevision: 1 }
  expect(() => assertDocumentExecution(actor, 'submit_conflict_analysis', input)).not.toThrow()
  expect(() => assertDocumentExecution(actor, 'put_feature', input)).toThrow()
  expect(() => assertDocumentExecution(actor, 'submit_conflict_analysis', { ...input, productLineId: 'other' })).toThrow()
  expect(() => assertDocumentAuthority(actor, 'review_conflict_experience')).toThrow()
  expect(documentStageToolNames('product-feature-conflict')).not.toContain('bom_lifecycle_document_apply_conflict_experience')
  expect(documentStageToolNames('product-features')).toContain('bom_lifecycle_document_query_conflict_experiences')
  expect(documentStageToolNames('product-features')).not.toContain('bom_lifecycle_document_review_conflict_experience')
})

it('identifies the expanded table condition without rejecting the valid winding and input conditions', () => {
  const withCell = [observations[0], { ...observations[1], evidence: [{ ...observations[1].evidence[0], quote: 'PTC' }, ...observations[1].evidence] }]
  const expanded: ConflictCandidate = { ...candidate, signals: [{ value: 'PTC', quoteContains: '测温配置（PTC、PT100） | PTC' }, ...candidate.signals] }
  const issues = conflictCandidateDiagnostics(expanded, withCell)
  expect(issues).toHaveLength(1)
  expect(issues[0]).toContain('signals[0].quoteContains')
  expect(issues[0]).toContain(observations[1].evidence[0].quote)
  expect(matchingExperience(expanded, withCell)).toBe(false)
  // Only remove an unbound assertion; preserve both contextual observations and the cell.
  expect(conflictCandidateDiagnostics(candidate, withCell)).toEqual([])
  expect(matchingExperience(candidate, withCell)).toBe(true)
})

it('reports the second expanded quote and the uncovered shorter original independently', () => {
  const expanded: ConflictCandidate = { ...candidate, signals: [{ value: 'NONE', quoteContains: `进口轴承 ${observations[0].evidence[0].quote} 无轴承测温` }, candidate.signals[1]] }
  const issues = conflictCandidateDiagnostics(expanded, observations)
  expect(issues).toHaveLength(2)
  expect(issues[0]).toContain('signals[0].quoteContains')
  expect(issues[1]).toContain('未覆盖取值 "NONE"')
  expect(issues[0]).toContain(observations[0].evidence[0].quote)
})

it('does not repair missing context by treating a value-only cell as a precedence rule', () => {
  const cellsOnly = observations.map(o => ({ ...o, evidence: o.evidence.map(e => ({ ...e, quote: String(o.value) })) }))
  expect(conflictCandidateDiagnostics(candidate, cellsOnly).join('\n')).toContain('应回到特征提取补充真实证据')
  expect(matchingExperience(candidate, cellsOnly)).toBe(false)
})
it('labels experience origin by case and customer so cross-Case reuse is explicit', () => {
  const current = { id: 'case-a', customerCode: 'CUST-001' }
  expect(experienceOrigin({ caseId: 'case-a', productLineId: 'p1' }, current, { caseNo: 'C-001', title: '本 Case', customerCode: 'CUST-001' }, { name: { zh_Hans: '汽车驱动电机' } })).toMatchObject({ sameCase: true, sameCustomer: true, productName: '汽车驱动电机' })
  expect(experienceOrigin({ caseId: 'case-b', productLineId: 'p2' }, current, { caseNo: 'C-002', title: '同客户其他项目', customerCode: 'CUST-001' }, null)).toMatchObject({ sameCase: false, sameCustomer: true, productName: null })
  expect(experienceOrigin({ caseId: 'case-c', productLineId: 'p3' }, current, { caseNo: 'C-003', title: '示例驱动电机项目', customerCode: 'CUST-002' }, { name: 'AUTO-MOTOR-002' })).toMatchObject({ sameCase: false, sameCustomer: false })
  expect(experienceOrigin({ caseId: 'case-d', productLineId: 'p4' }, current, { caseNo: 'C-004', customerCode: null }, null)).toMatchObject({ sameCase: false, sameCustomer: false })
})
