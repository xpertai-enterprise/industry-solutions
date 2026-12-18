import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { compileDocumentPlan, materializeDocumentBom, engineeringPlanSchema, type EngineeringMatch } from './engineering'
import { currentPlanReviews, planReviewDecisionSchema, type PlanReviewRecord } from './plan-review-contracts'
import { validatePlanReview } from './plan-review'
import { assertDocumentAuthority } from './document-bom.store'
import { DOCUMENT_AGENT_TOOL_NAMES } from './capability-contracts'
import type { DocumentFeatureObservation } from './contracts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电机' }], features: [
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'coolant', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'coolant', name: '汽车电机冷却系统', valueType: 'string', requirementCategoryCode: 'motor', required: true },
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'color', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'color', name: '汽车电机颜色', valueType: 'string', requirementCategoryCode: 'motor' }
], nodes: [], featureBindings: [], rules: [{ code: 'sensor-rule', name: '汽车电机冷却配置', targetNodeKey: 'COOLANT_SYSTEM', action: 'replace', condition: { featureKey: 'coolant' }, payload: { featureKey: 'coolant' }, active: true, priority: 1 }] }))
const observations: DocumentFeatureObservation[] = ['coolant','color'].map(key => ({ featureKey: key, value: key === 'coolant' ? 'liquid' : 'silver', confidence: 1, evidence: [{ sourceId: id(9), sourceRevision: 'r1', chunkId: 'auto-motor', quote: '汽车电机采用液冷，银色' }] }))
const match: EngineeringMatch = { selectedRootId: id(10), rootContentHash: 'reference', candidates: [], evaluatedAt: '2026-09-10', algorithm: 'feature-contract-v1', features: [], lines: [
  { key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车电机总成', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' },
  { key: 'part', parentKey: 'root', materialNo: 'AUTO-PART', name: '汽车电机部件', quantity: 2, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }
] }
const review: PlanReviewRecord = { id: id(1), matchId: id(2), featuresId: id(3), contextId: id(4), featureKey: 'coolant', reference: { mode: 'unknown' }, change: { mode: 'add_component', parentNodeKey: 'root', materialName: '汽车电机冷却管', quantity: 1, unit: 'EA' }, reason: '已核对当前汽车产品的配置要求，原值尚无资料', reviewedAt: '2026-09-10', reviewedById: id(5) }
const color: PlanReviewRecord = { ...review, id: id(6), featureKey: 'color', change: { mode: 'root_attribute' } }
const accepted = (p: ReturnType<typeof compileDocumentPlan>) => p.operations.map(o => ({ ...o, status: 'accepted' as const }))

it('retains partial drafts and unrelated blockers until each independent decision is recorded', () => {
  const original = compileDocumentPlan(model, observations, [], match)
  expect(original.operations).toHaveLength(1)
  expect(original.blockers).toEqual(expect.arrayContaining(['reference_feature_unknown:color','reference_feature_unknown:coolant','feature_change_unresolved:coolant']))
  const partial = compileDocumentPlan(model, observations, [], match, [color])
  expect(partial.blockers).not.toContain('reference_feature_unknown:color')
  expect(partial.blockers).toContain('feature_change_unresolved:coolant')
  expect(partial.evaluationComplete).toBe(false)
})
it('keeps unknown old values, exact parent selection, pending approval and uncoded material placeholders', () => {
  const before = JSON.stringify(match)
  const p = engineeringPlanSchema.parse(compileDocumentPlan(model, observations, [], match, [review,color]))
  expect(p.blockers).toEqual([]); expect(p.operations).toHaveLength(3)
  expect(p.operations.find(o => o.featureKey === 'coolant')).toMatchObject({ oldValue: null, newValue: 'liquid', humanReview: { artifactId: review.id } })
  expect(() => materializeDocumentBom(match.lines,p.operations)).toThrow(expect.objectContaining({ code: 'unapproved_bom_operation' }))
  const result = materializeDocumentBom(match.lines, accepted(p))
  expect(result.find(n => n.key === 'change:review:coolant:structure')).toMatchObject({ parentKey: 'root', quantity: 1, unit: 'EA', materialNo: '', materialStatus: 'placeholder' })
  expect(result[0].attributes).toMatchObject({ coolant: 'liquid', color: 'silver' })
  expect(JSON.stringify(match)).toBe(before)
})
it('accepts verified reference values without rewriting master data or creating false feature changes', () => {
  const known = { ...color, reference: { mode: 'known' as const, value: 'silver' }, change: { mode: 'automatic' as const } }
  const p = compileDocumentPlan(model, observations, [], match, [known, review])
  expect(p.blockers).toEqual([])
  expect(p.operations.some(o => o.featureKey === 'color')).toBe(false)
  expect(match.features).toEqual([])
  expect(p.reviews).toContainEqual(known)
})
it('validates actual nodes, cannot remove the root, and prevents known facts from being erased', () => {
  expect(() => validatePlanReview(model, observations, match, { ...review, change: { ...review.change, mode: 'add_component', parentNodeKey: 'invented', materialName: '汽车附件', quantity: 1, unit: 'EA' } })).toThrow('有效节点')
  expect(() => validatePlanReview(model, observations, match, { ...review, change: { mode: 'remove_component', targetNodeKey: 'root' } })).toThrow('根节点')
  expect(() => validatePlanReview(model, observations, { ...match, features: [{ featureKey: 'coolant', featureName: '汽车冷却', normalizedValue: 'air' }] }, review)).toThrow('已有参考值')
  expect(() => validatePlanReview(model, observations, match, { ...review, reference: { mode: 'known', value: false } })).toThrow('类型')
  expect(() => validatePlanReview(model, observations, match, { ...review, reference: { mode: 'known', value: 'air', unit: 'kW' } })).toThrow('单位')
})
it('supports replacement and removal without changing siblings or quantities', () => {
  const p = compileDocumentPlan(model, observations, [], match, [color,{ ...review, change: { mode: 'replace_component', targetNodeKey: 'part', materialName: '汽车电机新部件' } }])
  expect(p.blockers).toEqual([])
  expect(materializeDocumentBom(match.lines,accepted(p))[1]).toMatchObject({ quantity: 2, materialStatus: 'placeholder', materialNo: '', name: '汽车电机新部件' })
  const removal = compileDocumentPlan(model, observations, [], match, [color,{ ...review, change: { mode: 'remove_component', targetNodeKey: 'part' } }])
  expect(materializeDocumentBom(match.lines,accepted(removal))[1].status).toBe('removed')
})
it('rejects empty rationale, forged attribution and Agent authority', () => {
  const { id: recordId, contextId, reviewedById, reviewedAt, ...decision } = review
  expect(planReviewDecisionSchema.safeParse({ ...decision, reason: ' ' }).success).toBe(false)
  expect(planReviewDecisionSchema.safeParse({ ...decision, reviewedById }).success).toBe(false)
  expect(DOCUMENT_AGENT_TOOL_NAMES).not.toContain('bom_lifecycle_document_review_plan_difference')
  expect(() => assertDocumentAuthority({ surface: 'agent', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], scope: { tenantId: id(11), organizationId: id(12), userId: id(13) } }, 'review_plan_difference')).toThrow('human')
})
it('uses only the newest feature decision for the exact model, match and feature snapshot', () => {
  const pointers = { context: review.contextId, features: review.featuresId, match: review.matchId }
  const newest = { ...review, id: id(7), change: { mode: 'root_attribute' as const } }
  expect(currentPlanReviews([review,newest,color],pointers)).toEqual([newest,color])
  for (const key of ['context','features','match'] as const) expect(currentPlanReviews([review],{ ...pointers, [key]: id(99) })).toEqual([])
})
it('does not silently override explicit clauses with a manual feature decision', () => {
  const p = compileDocumentPlan(model, observations, [{ id: 'explicit', type: 'update_root_attribute', featureKey: 'coolant', newValue: 'liquid', evidence: observations[0].evidence }], match, [review,color])
  expect(p.blockers).toContain('manual_change_clause_conflict:coolant')
})

it('hands object differences to review and changes only the owned occurrence', () => {
  const { compareObjectFeatures } = require('../../domain/pbom-object-comparison') as typeof import('../../domain/pbom-object-comparison')
  const objectModel = parseSuperBomModel(superBomFixture({ requirementCategories: [{code:'dimension',name:'尺寸'}], componentRoles:[{key:'front',name:'汽车前轴承',allowedClassRefs:[]}], features: [{revision:1,categoryKey:'dimension',purposes:['display'],key:'front.bore',name:'轴承内径',definitionRef:'front.bore',definitionRevision:1,ownerKind:'component_role',ownerRef:'front',valueType:'number',unit:'mm',requirementCategoryCode:'dimension',required:true}], nodes:[],rules:[],featureBindings:[] }))
  const observed=[{featureKey:'front.bore',value:35,unit:'mm',confidence:1,evidence:observations[0].evidence}]
  const lines: EngineeringMatch['lines']=[{...match.lines[0],attributes:{}},{...match.lines[1],key:'front',attributes:{componentRole:'front','front.bore':30}},{...match.lines[1],key:'rear',attributes:{componentRole:'rear','front.bore':40}}]
  const comparisons=compareObjectFeatures(objectModel,observed,[],lines.map(n=>({nodeKey:n.key,parentNodeKey:n.parentKey,name:n.name,attributes:n.attributes})),[{nodeKey:'front',featureKey:'front.bore',featureName:'轴承内径',normalizedValue:30,unit:'mm'}],objectModel)
  const objectMatch:EngineeringMatch={...match,lines,features:[],candidates:[{id:match.selectedRootId!,code:'AUTO-DRIVE',version:'1',eligible:true,score:0,differences:[],reason:'partial_reference_match',objectComparisons:comparisons}]}
  expect(compileDocumentPlan(objectModel,observed,[],objectMatch).blockers).toContain('component_feature_target_required:front.bore')
  const decision:PlanReviewRecord={...review,featureKey:'front.bore',reference:{mode:'original'},change:{mode:'update_component_attribute',targetNodeKey:'front'}}
  const plan=compileDocumentPlan(objectModel,observed,[],objectMatch,[decision])
  expect(plan.blockers).toEqual([]);expect(plan.operations).toHaveLength(1);expect(plan.operations[0]).toMatchObject({type:'update_component_attribute',targetNodeKey:'front',oldValue:30,newValue:35})
  const result=materializeDocumentBom(lines,accepted(plan));expect(result[0].attributes).toEqual({});expect(result.find(n=>n.key==='rear')?.attributes['front.bore']).toBe(40)
  expect(()=>validatePlanReview(objectModel,observed,objectMatch,{...decision,change:{mode:'root_attribute'}})).toThrow('整机')
  expect(()=>validatePlanReview(objectModel,observed,objectMatch,{...decision,change:{mode:'update_component_attribute',targetNodeKey:'rear'}})).toThrow('归属')
})
