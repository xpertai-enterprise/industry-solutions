jest.mock('@xpert-ai/plugin-sdk', () => ({ AgentMiddlewareStrategy: () => (target: Function) => target, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { HumanMessage, ToolMessage } from '@langchain/core/messages'
import { parse } from 'yaml'
import { buildBomEngineerTemplate } from '../../assistant/templates/bom-engineer.template'
import { featureConflictWorkflow, featureConflictTaskMessage, FEATURE_CONFLICT_WORKFLOW_MARKER } from '../../assistant/prompt-workflows/feature-conflict'
import { assertConflictWorkflowLoaded } from './conflict-investigation.middleware'
import { analysisMatches, conflictFingerprint, researchCandidateDiagnostics } from './conflict-policy'
import type { ConflictCandidate, ConflictAnalysis } from './contracts'
import type { ConflictResearch } from './investigation-contracts'
import type { DocumentFeatureObservation } from '../runtime/contracts'
import { researchSubmissionGuide } from './research-submission'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const observations: DocumentFeatureObservation[] = ['connector-a', 'connector-b'].map((value, i) => ({ featureKey: 'connector', value, confidence: 1, evidence: [{ sourceId: id(1), sourceRevision: 'r1', chunkId: `c${i}`, quote: value }] }))
const research: ConflictResearch = { groupId: id(2), operationId: 'research-task', contextId: id(3), featureKey: 'connector', conflictHash: conflictFingerprint(observations, 'connector'), workflowHash: 'workflow', findings: observations.map((o, i) => ({ value: o.value, applicability: i ? 'not_applicable' : 'applicable', scopeReason: i ? 'This annex concerns the automotive auxiliary motor.' : 'This annex concerns the automotive traction motor.', valueEvidence: o.evidence.map(e => ({ ...e, quote: `Use ${o.value} for this motor.` })), scopeEvidence: [{ ...o.evidence[0], chunkId: `scope${i}`, quote: i ? 'Annex: automotive auxiliary motor.' : 'Annex: automotive traction motor.' }] })) }
const candidate: ConflictCandidate = { featureKey: 'connector', researchId: id(4), outcome: 'recommendation', classification: 'scope_mismatch', selectedValue: 'connector-a', rationale: 'The original annex scope distinguishes the traction and auxiliary motor requirements.', limitations: 'Only the reviewed automotive product and unchanged source context.', signals: research.findings.flatMap(f => [...f.valueEvidence, ...f.scopeEvidence].map(e => ({ value: f.value, quoteContains: e.quote }))) }
const analysis: ConflictAnalysis = { candidate, research, contextId: research.contextId, familyId: id(5), definitionHash: 'definition', caseKind: 'contract', conflictHash: research.conflictHash, observations }

it('pins a native workflow to the template and starts button input with the slash invocation', () => {
  const template = buildBomEngineerTemplate()
  const dsl = parse(template.dslContent!)
  expect(template.promptWorkflows).toContainEqual(featureConflictWorkflow)
  expect(dsl.team.commandProfile.commands.find((c: { name: string }) => c.name === featureConflictWorkflow.name)).toMatchObject({ source: 'xpert', name: featureConflictWorkflow.name, template: featureConflictWorkflow.template })
  expect(dsl.nodes.find((n: { key: string }) => n.key === 'Agent_BomEngineer').entity.prompt).not.toContain('完整读取全部来源')
  const message = featureConflictTaskMessage({ caseNo: 'CASE-001', featureKey: 'connector' })
  expect(message.startsWith('/bom-investigate-feature-conflict\n')).toBe(true)
  expect(() => assertConflictWorkflowLoaded([new HumanMessage(message)])).toThrow('工作流未加载')
  const expanded = featureConflictWorkflow.template.replace('{{args}}', message.slice(message.indexOf('\n') + 1))
  expect(() => assertConflictWorkflowLoaded([new HumanMessage(expanded)])).not.toThrow()
  expect(() => assertConflictWorkflowLoaded([new HumanMessage('unexpanded'), new ToolMessage({ content: expanded, tool_call_id: 'source' })])).toThrow()
  expect(() => assertConflictWorkflowLoaded([new HumanMessage(expanded.replace(FEATURE_CONFLICT_WORKFLOW_MARKER, '<old-workflow>'))])).toThrow()
})
it('accepts new full clauses and annex scope even when the old observations only contain cells', () => {
  expect(researchCandidateDiagnostics(candidate, research)).toEqual([])
  expect(analysisMatches(analysis, observations, research.contextId)).toBe(true)
  expect(analysisMatches(analysis, observations, id(99))).toBe(false)
  expect(analysisMatches(analysis, observations.map(o => ({ ...o, evidence: [] })), research.contextId)).toBe(false)
})
it('rejects a choice that ignores attachment applicability, unsupported evidence or a changed source', () => {
  expect(researchCandidateDiagnostics({ ...candidate, selectedValue: 'connector-b' }, research).join()).toContain('适用于当前产品')
  expect(researchCandidateDiagnostics({ ...candidate, signals: [...candidate.signals, { value: 'connector-a', quoteContains: 'Higher protection always takes precedence' }] }, research).join()).toContain('来自本次')
  expect(analysisMatches(analysis, observations.map(o => ({ ...o, evidence: o.evidence.map(e => ({ ...e, sourceRevision: 'r2' })) })), research.contextId)).toBe(false)
})
it('persists undecidable findings without permitting a recommendation or adoption', () => {
  const unknown: ConflictResearch = { ...research, findings: research.findings.map(f => ({ ...f, applicability: 'unclear', scopeEvidence: [] })) }
  expect(researchCandidateDiagnostics(candidate, unknown).length).toBeGreaterThan(0)
  const undecidable: ConflictCandidate = { ...candidate, outcome: 'undecidable', classification: 'insufficient_evidence', selectedValue: null, signals: [] }
  expect(researchCandidateDiagnostics(undecidable, unknown)).toEqual([])
  expect(analysisMatches({ ...analysis, candidate: undecidable, research: unknown }, observations, research.contextId)).toBe(false)
})
it('builds complete submission conditions including excluded candidates and locates a missing condition', () => {
  const guide = researchSubmissionGuide(research)
  expect(guide.recommendationInputReady).toBe(true)
  expect(researchCandidateDiagnostics({ ...candidate, signals: guide.signals }, research)).toEqual([])
  const missing = guide.signals.filter(s => s.quoteContains !== research.findings[1].scopeEvidence[0].quote)
  const issues = researchCandidateDiagnostics({ ...candidate, signals: missing }, research)
  expect(issues).toHaveLength(1)
  expect(issues[0]).toContain('findings[1].scopeEvidence[0]')
  expect(issues[0]).toContain('connector-b')
  expect(issues[0]).toContain('不需重新保存')
})
it('rejects contradictory classification and does not silently truncate excessive conditions', () => {
  expect(researchCandidateDiagnostics({ ...candidate, classification: 'contradiction' }, research).join()).toContain('not_applicable')
  const excessive = { ...research, findings: research.findings.map(f => ({ ...f, valueEvidence: Array.from({ length: 10 }, (_, i) => ({ ...f.valueEvidence[0], quote: `Automotive connector condition ${i} for ${String(f.value)}.` })) })) }
  const guide = researchSubmissionGuide(excessive)
  expect(guide.recommendationInputReady).toBe(false)
  expect(guide.issues.join()).toContain('超过 20')
  expect(guide.signals).toEqual([])
})
