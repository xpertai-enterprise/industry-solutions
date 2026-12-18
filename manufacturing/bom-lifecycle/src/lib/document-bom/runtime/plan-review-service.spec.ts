import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity, DocumentBomArtifactEntity } from './document-bom.entities'
import { LifecycleCaseEntity, SuperBomVersionEntity, PbomRootEntity, PbomNodeEntity } from '../../infrastructure/entities'
import { engineeringPlanSchema } from './engineering'
import type { ReviewPlanDifferenceInput } from './plan-review-contracts'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电机' }], features: [{revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'color', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'color', name: '汽车电机颜色', requirementCategoryCode: 'auto', valueType: 'string' }], nodes: [], rules: [], featureBindings: [] }))
  const observations = [{ featureKey: 'color', value: 'silver', confidence: 1, evidence: [], humanReview: { artifactId: id(8), reviewedById: id(9), reviewedAt: '2026-09-10', reason: '汽车测试人工输入' } }]
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(1), caseId: id(2), phase: 'plan_draft', input: { sourceReferences: [] }, observations, changeIntents: [], artifacts: { context: id(3), features: id(4), match: id(5) }, blockers: ['reference_feature_unknown:color'] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(2) }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { userId: id(9) }, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const artifacts = [
    Object.assign(new DocumentBomArtifactEntity(), { id: id(3), kind: 'context', payload: documentPayload({ versionId: id(6), familyId: id(7), version: '1', contentHash: 'model', model }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(4), kind: 'features', payload: documentPayload({ observations, intents: [], reviewedById: id(9), reviewedAt: '2026-09-10' }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(5), kind: 'match', inputArtifacts: { features: id(4), context: id(3) }, payload: documentPayload({ selectedRootId: id(10), rootContentHash: 'pbom', candidates: [], features: [], evaluatedAt: '2026-09-10', algorithm: 'feature-contract-v1', lines: [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车电机', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }] }) })
  ]
  jest.spyOn(store, 'requireArtifact').mockImplementation(async (_tx, kind, artifactId) => artifacts.find(a => a.id === artifactId && a.kind === kind)!)
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(), { contentHash: 'model' }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'findOne').mockResolvedValue(Object.assign(new PbomRootEntity(), { contentHash: 'pbom' }))
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async options => artifacts.filter(a => !Array.isArray(options?.where) && a.kind === options?.where?.kind))
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => { const a = Object.assign(new DocumentBomArtifactEntity(), { id: id(20 + artifacts.length), revision: artifacts.length, kind, payload }); artifacts.push(a); return a })
  jest.spyOn(store, 'mutate').mockImplementation(async (_actor, _action, input, work) => { const result = await work(tx); return { caseId: input.caseId, revision: 2, caseRevision: 2, status: result.status ?? '', blockers: product.blockers } })
  const input: ReviewPlanDifferenceInput = { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'review-auto-001', review: { featureKey: 'color', matchId: id(5), featuresId: id(4), reference: { mode: 'unknown' }, change: { mode: 'root_attribute' }, reason: '依据汽车电机订单补充颜色配置' } }
  return { service: new DocumentEngineeringService(store), store, artifacts, tx, product, input }
}
it('persists an attributed decision and regenerated draft together, then reuses it on subsequent compilation', async () => {
  const f = fixture()
  await f.service.reviewDifference(f.tx.actor, f.input)
  const review = f.artifacts.find(a => a.kind === 'plan_review')!
  expect(review.payload).toMatchObject({ reason: f.input.review.reason, reviewedById: id(9), contextId: id(3) })
  const plan = engineeringPlanSchema.parse(f.artifacts.find(a => a.id === f.product.artifacts.plan)!.payload)
  expect(plan.blockers).toEqual([]); expect(plan.operations[0]).toMatchObject({ oldValue: null, newValue: 'silver', status: 'pending', humanReview: { artifactId: review.id } })
  expect(f.product.phase).toBe('plan_draft')
  const firstPlan = f.product.artifacts.plan
  await f.service.compile(f.tx.actor, { ...f.input, operationId: 'recompile-auto-001' })
  expect(f.product.artifacts.plan).not.toBe(firstPlan)
  expect(engineeringPlanSchema.parse(f.artifacts.at(-1)!.payload).reviews).toHaveLength(1)
  expect(f.product.artifacts.match).toBe(id(5)); expect(f.product.artifacts.features).toBe(id(4))
})
it('rejects stale snapshots and post-approval edits before writing a decision', async () => {
  const f = fixture()
  await expect(f.service.reviewDifference(f.tx.actor, { ...f.input, review: { ...f.input.review, matchId: id(99) } })).rejects.toMatchObject({ code: 'plan_review_stale' })
  f.product.phase = 'change_approved'
  await expect(f.service.reviewDifference(f.tx.actor,f.input)).rejects.toMatchObject({ code: 'plan_review_phase_invalid' })
  expect(f.store.artifact).not.toHaveBeenCalled()
})
it('preserves a material-master candidate that is not yet used by any historical PBOM', async () => {
  const f = fixture()
  jest.spyOn(f.tx.manager.getRepository(PbomNodeEntity), 'find').mockResolvedValue([])
  f.artifacts.push(Object.assign(new DocumentBomArtifactEntity(), {
    id: id(40), kind: 'component_change', revision: 40, inputArtifacts: { context: id(3) },
    payload: documentPayload({ id: 'auto-label', title: '汽车电机标识', searchId: id(41), matchId: id(5), featuresId: id(4),
      type: 'add_component', targetNodeKey: 'root', materialName: '汽车银色标识', quantity: 1, unit: 'EA',
      baseline: 'unknown', rationale: '依据订单颜色要求生成汽车电机标识组件草稿。', unresolved: [],
      featureKeys: ['color'], requirements: { color: 'silver' }, catalogStatus: 'available', createdAt: '2026-09-10',
      evidence: [{ sourceId: id(42), sourceRevision: '1', chunkId: 'auto-chunk', quote: '银色标识' }],
      candidate: { id: 'master:AUTO-LABEL', materialNo: 'AUTO-LABEL', name: '汽车银色标识', unit: 'EA', source: 'material_master',
        attributes: { color: 'silver' }, checks: [{ key: 'color', expected: 'silver', actual: 'silver', status: 'matched' }], status: 'compatible' }
    })
  }))
  await f.service.compile(f.tx.actor, { ...f.input, operationId: 'compile-auto-label' })
  const plan = engineeringPlanSchema.parse(f.artifacts.at(-1)!.payload)
  expect(plan.operations.find(o => o.id === 'component:auto-label')).toMatchObject({ materialNo: 'AUTO-LABEL', type: 'add_component', status: 'pending' })
  expect(plan.blockers).toContain('component_baseline_unknown:auto-label')
})

it('saves a human component edit and its recompiled plan atomically, then preserves withdrawal on recompilation', async () => {
  const f = fixture()
  f.artifacts.push(Object.assign(new DocumentBomArtifactEntity(), { id: id(40), kind: 'component_change', inputArtifacts: { context: id(3) }, revision: 40,
    payload: documentPayload({ id: 'auto-label', title: '汽车电机标识', searchId: id(41), matchId: id(5), featuresId: id(4), type: 'add_component', targetNodeKey: 'root', materialName: '汽车银色标识', quantity: 1, unit: 'EA', baseline: 'unknown', rationale: '依据订单颜色要求生成汽车电机标识组件草稿。', unresolved: [], featureKeys: ['color'], requirements: { color: 'silver' }, catalogStatus: 'local_only', createdAt: '2026-09-10', evidence: [{ sourceId: id(42), sourceRevision: '1', chunkId: 'auto-chunk', quote: '银色标识' }] }) }))
  const saved: string[] = []
  jest.spyOn(f.store, 'artifact').mockImplementation(async (tx, kind, payload) => {
    const artifact = Object.assign(new DocumentBomArtifactEntity(), { id: id(50 + f.artifacts.length), revision: 50 + f.artifacts.length, kind, payload, inputArtifacts: { ...tx.product?.artifacts } })
    saved.push(kind); f.artifacts.push(artifact); return artifact
  })
  const input = { caseId: f.product.caseId, productLineId: f.product.id, expectedRevision: 1, operationId: 'edit-auto-label', edit: { id: 'auto-label', matchId: id(5), featuresId: id(4), reason: '人工检查后撤销标识草稿并保留要求', command: { mode: 'withdraw' as const } } }
  await f.service.editComponent(f.tx.actor, input)
  expect(saved).toEqual(['component_change', 'plan'])
  expect(engineeringPlanSchema.parse(f.artifacts.at(-1)!.payload).componentChanges[0]).toMatchObject({ withdrawn: true, humanEdit: { userId: id(9) } })
  await f.service.compile(f.tx.actor, { ...f.input, operationId: 'compile-after-withdraw' })
  expect(engineeringPlanSchema.parse(f.artifacts.at(-1)!.payload).operations.some(o => o.id === 'component:auto-label')).toBe(false)
  expect(f.product.artifacts.match).toBe(id(5)); expect(f.product.artifacts.features).toBe(id(4))
  await expect(f.service.editComponent(f.tx.actor, { ...input, edit: { ...input.edit, matchId: id(99) } })).rejects.toMatchObject({ code: 'plan_review_stale' })
  f.product.phase = 'change_approved'
  await expect(f.service.editComponent(f.tx.actor, input)).rejects.toMatchObject({ code: 'plan_review_phase_invalid' })
})
