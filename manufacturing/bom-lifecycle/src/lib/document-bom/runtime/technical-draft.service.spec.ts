import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { LifecycleCaseEntity, SuperBomVersionEntity, PbomRootEntity, PbomNodeEntity, TechnicalBomRevisionEntity, TechnicalBomLineEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { DocumentBomCaseEntity, DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { engineeringBomSchema, engineeringPlanSchema } from './engineering'
import { technicalDraftChecks } from './technical-draft'
import { documentBomBlueprint } from '../blueprints'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { documentCaseProgress } from './case-progress'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const definitions = [['color', '汽车电机颜色'], ['front_sensor', '前端传感器'], ['rear_sensor', '后端传感器']]
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电机' }], features: definitions.map(([key, name]) => ({ revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', key, name, requirementCategoryCode: 'auto', valueType: 'string' })), nodes: [], rules: [], featureBindings: [] }))
  const observations = definitions.map(([featureKey]) => ({ featureKey, value: featureKey === 'color' ? 'silver' : 'TYPE-A', confidence: 1, evidence: [], humanReview: { artifactId: id(8), reviewedById: id(9), reviewedAt: '2026-09-14', reason: '汽车组件测试输入' } }))
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: id(1), caseId: id(2), phase: 'plan_draft', input: { sourceReferences: [] }, observations, changeIntents: [], artifacts: { context: id(3), features: id(4), match: id(5) }, blockers: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(2) }), documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }), actor: { scope: { userId: id(9) }, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const artifacts = [
    Object.assign(new DocumentBomArtifactEntity(), { id: id(3), kind: 'context', payload: documentPayload({ versionId: id(6), familyId: id(7), version: '1', contentHash: 'model', model }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(4), kind: 'features', payload: documentPayload({ observations, intents: [], reviewedById: id(9), reviewedAt: '2026-09-14' }) }),
    Object.assign(new DocumentBomArtifactEntity(), { id: id(5), kind: 'match', inputArtifacts: { features: id(4), context: id(3) }, payload: documentPayload({ selectedRootId: id(10), rootContentHash: 'pbom', candidates: [], features: definitions.slice(1).map(([featureKey]) => ({ featureKey, featureName: featureKey, normalizedValue: 'NONE' })), evaluatedAt: '2026-09-14', algorithm: 'feature-contract-v1', lines: [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车电机', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }] }) }),
    ...['front_sensor', 'rear_sensor'].map((key, index) => Object.assign(new DocumentBomArtifactEntity(), { id: id(40 + index), kind: 'component_change', inputArtifacts: { context: id(3) }, payload: documentPayload({ id: key, title: '汽车传感器草稿', searchId: id(45), matchId: id(5), featuresId: id(4), type: 'add_component', targetNodeKey: 'root', materialName: `汽车${key}`, quantity: index ? 2 : 6, unit: 'UNKNOWN', baseline: 'unknown', rationale: '按汽车组件订单生成草稿', unresolved: ['安装位置待完善'], featureKeys: [key], requirements: { [key]: 'TYPE-A' }, catalogStatus: 'local_only', createdAt: '2026-09-14', evidence: [{ sourceId: id(42), sourceRevision: '1', chunkId: 'auto-source', quote: '汽车组件前端六件，后端两件' }] }) }))
  ]
  jest.spyOn(store, 'requireArtifact').mockImplementation(async (_tx, kind, artifactId) => artifacts.find(a => a.id === artifactId && a.kind === kind)!)
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(), { contentHash: 'model' }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'findOne').mockResolvedValue(Object.assign(new PbomRootEntity(), { contentHash: 'pbom' }))
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(DocumentBomArtifactEntity), 'find').mockImplementation(async options => artifacts.filter(a => !Array.isArray(options?.where) && a.kind === options?.where?.kind))
  jest.spyOn(store, 'artifact').mockImplementation(async (tx, kind, payload) => { const a = Object.assign(new DocumentBomArtifactEntity(), { id: id(60 + artifacts.length), revision: artifacts.length, kind, payload, inputArtifacts: { ...tx.product?.artifacts } }); artifacts.push(a); return a })
  jest.spyOn(store, 'mutate').mockImplementation(async (_actor, _action, input, work) => { const result = await work(tx); return { caseId: input.caseId, revision: 2, caseRevision: 2, status: result.status ?? '', blockers: product.blockers, artifactId: result.artifactId } })
  const native = ds.getRepository(TechnicalBomRevisionEntity)
  jest.spyOn(native, 'findOne').mockResolvedValue(null)
  jest.spyOn(native, 'create').mockImplementation(value => Object.assign(new TechnicalBomRevisionEntity(), value))
  jest.spyOn(native, 'save').mockImplementation(async value => Object.assign(new TechnicalBomRevisionEntity(), value))
  const lines = ds.getRepository(TechnicalBomLineEntity)
  jest.spyOn(lines, 'findOne').mockResolvedValue(null)
  jest.spyOn(lines, 'create').mockImplementation(value => Object.assign(new TechnicalBomLineEntity(), value))
  jest.spyOn(lines, 'save').mockImplementation(async value => Object.assign(new TechnicalBomLineEntity(), value))
  const requests = ds.getRepository(MaterialCreationRequestEntity)
  jest.spyOn(requests, 'create').mockImplementation(value => Object.assign(new MaterialCreationRequestEntity(), value))
  jest.spyOn(requests, 'save').mockImplementation(async value => Object.assign(new MaterialCreationRequestEntity(), value))
  const input = { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'auto-draft' }
  return { service: new DocumentEngineeringService(store), store, artifacts, tx, product, input, native, requests }
}

async function validatedDraft(referenceColor = 'silver') {
  const f = fixture()
  const flow = documentBomBlueprint('contract')
  Object.assign(f.tx.caseEntity, { flowTemplateKey: flow.templateKey, flowTemplateVersion: flow.version })
  jest.spyOn(f.tx.manager.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([])
  const match = f.artifacts.find(row => row.kind === 'match')!
  match.payload['features'] = f.product.observations.map(({ featureKey, value }) => ({
    featureKey, featureName: featureKey, normalizedValue: featureKey === 'color' ? referenceColor : value
  }))
  for (const change of f.artifacts.filter(row => row.kind === 'component_change')) f.artifacts.splice(f.artifacts.indexOf(change), 1)
  await f.service.generateDraft(f.tx.actor, f.input)
  await f.service.validate(f.tx.actor, { ...f.input, operationId: 'validate' })
  expect(f.product.phase).toBe('validated')
  return f
}

it('uses the selected reference after validation without locking a duplicate or completing the other products', async () => {
  const f = await validatedDraft()
  const { plan: planId, match: matchId, bom, validation } = f.product.artifacts
  await expect(f.service.lock(f.tx.actor, { ...f.input, operationId: 'lock', bomArtifactId: bom!, validationId: validation! }))
    .rejects.toThrow('请先批准当前变更方案')
  await expect(f.service.approve(f.tx.actor, { ...f.input, operationId: 'approve', planId: planId! })).rejects.toThrow('non-empty change plan')
  const receipt = await f.service.reuse(f.tx.actor, { ...f.input, operationId: 'reuse', planId: planId!, matchId })
  expect(f.product.phase).toBe('reused')
  expect(f.product.artifacts).toMatchObject({ reuse: receipt.artifactId, match: matchId, plan: planId })
  expect(f.product.artifacts.bom).toBeUndefined()
  expect(f.product.artifacts.validation).toBeUndefined()
  expect(f.artifacts.find(row => row.id === receipt.artifactId)).toMatchObject({ kind: 'reuse', inputArtifacts: { bom, validation },
    payload: { planId, matchId, rootId: id(10), rootContentHash: 'pbom', confirmedById: f.tx.actor.scope.userId } })
  expect(f.native.save).toHaveBeenCalledTimes(1)
  expect(f.native.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }))
  expect(documentCaseProgress(f.tx.documentCase, [f.product, { phase: 'identified' }, { phase: 'identified' }, { phase: 'identified' }], 1))
    .toMatchObject({ completedProductCount: 1, productCount: 4, status: 'active' })
})

it('rejects stale references and real changes even when the technical draft passed validation', async () => {
  const f = await validatedDraft('blue')
  const input = { ...f.input, planId: f.product.artifacts.plan!, matchId: f.product.artifacts.match, operationId: 'reuse' }
  await expect(f.service.reuse(f.tx.actor, { ...input, matchId: id(42) })).rejects.toThrow('Refresh the current match')
  await expect(f.service.reuse(f.tx.actor, input)).rejects.toThrow('zero effective changes')
  expect(f.product.phase).toBe('validated')
  expect(f.artifacts.some(row => row.kind === 'reuse')).toBe(false)
})

it('creates a usable technical draft and coding tasks without confirming unknowns or approving operations', async () => {
  const f = fixture()
  await f.service.generateDraft(f.tx.actor, f.input)
  const bom = engineeringBomSchema.parse(f.artifacts.find(a => a.id === f.product.artifacts.bom)!.payload)
  const plan = engineeringPlanSchema.parse(f.artifacts.find(a => a.id === bom.planId)!.payload)
  expect(f.product.phase).toBe('bom_draft')
  expect(bom.lines.filter(l => l.change === 'added').map(l => [l.quantity, l.unit, l.materialStatus])).toEqual([[6, 'UNKNOWN', 'placeholder'], [2, 'UNKNOWN', 'placeholder']])
  expect(bom.lines[0]).toMatchObject({ materialNo: 'AUTO-MOTOR', materialStatus: 'formal', attributes: { color: 'silver' } })
  expect(bom.pendingChecks).toEqual(expect.arrayContaining(['reference_feature_unknown:color', 'component_baseline_unknown:front_sensor', 'component_material_unresolved:front_sensor', 'component_unit_unresolved:front_sensor']))
  expect(plan.operations.every(o => o.status === 'pending')).toBe(true)
  expect(plan.approvedById).toBeUndefined()
  expect(plan.componentChanges!.every(c => c.baseline === 'unknown')).toBe(true)
  expect(f.requests.save).toHaveBeenCalledTimes(2)
  expect(f.native.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }))
  const original = f.artifacts.find(a => a.kind === 'match')!.payload
  expect(JSON.stringify(original)).not.toContain('silver')
  await f.service.validate(f.tx.actor, { ...f.input, operationId: 'validate-draft' })
  expect(f.product.phase).toBe('bom_draft')
  expect(f.product.blockers).toContain('reference_feature_unknown:color')
})

it('returns the existing draft on a second click without duplicate revisions or material requests', async () => {
  const f = fixture()
  const first = await f.service.generateDraft(f.tx.actor, f.input)
  const second = await f.service.generateDraft(f.tx.actor, { ...f.input, operationId: 'another-click' })
  expect(second.artifactId).toBe(first.artifactId)
  expect(f.native.save).toHaveBeenCalledTimes(1)
  expect(f.requests.save).toHaveBeenCalledTimes(2)
})

it('retains unlocated component requirements instead of silently resolving or dropping them', async () => {
  const f = fixture()
  f.artifacts.find(a => a.kind === 'component_change')!.payload['targetNodeKey'] = 'missing-parent'
  await f.service.generateDraft(f.tx.actor, f.input)
  const bom = engineeringBomSchema.parse(f.artifacts.find(a => a.id === f.product.artifacts.bom)!.payload)
  expect(bom.lines.filter(l => l.change === 'added')).toHaveLength(1)
  expect(bom.pendingChecks).toContain('component_target_missing:front_sensor')
})

it('allows editing an unapproved draft and requires its regenerated plan for further validation', async () => {
  const f = fixture()
  await f.service.generateDraft(f.tx.actor, f.input)
  const oldBom = f.product.artifacts.bom
  await f.service.reviewDifference(f.tx.actor, { ...f.input, operationId: 'edit-color', review: { featureKey: 'color', matchId: id(5), featuresId: id(4), reference: { mode: 'unknown' }, change: { mode: 'root_attribute' }, reason: '按汽车订单配置目标颜色' } })
  expect(f.product.phase).toBe('plan_draft')
  expect(f.product.artifacts.bom).toBeUndefined()
  await f.service.generateDraft(f.tx.actor, { ...f.input, operationId: 'regenerate' })
  expect(f.product.artifacts.bom).not.toBe(oldBom)
  expect(f.product.blockers).not.toContain('reference_feature_unknown:color')
})

it('clears only the material check once an actual formal code is supplied', async () => {
  const f = fixture()
  await f.service.generateDraft(f.tx.actor, f.input)
  const bom = engineeringBomSchema.parse(f.artifacts.find(a => a.id === f.product.artifacts.bom)!.payload)
  const plan = engineeringPlanSchema.parse(f.artifacts.find(a => a.id === bom.planId)!.payload)
  const line = bom.lines.find(l => l.key === 'change:component:front_sensor')!
  line.materialNo = 'AUTO-SENSOR-A'; line.materialStatus = 'formal'
  const checks = technicalDraftChecks(bom.lines, plan)
  expect(checks).not.toContain('component_material_unresolved:front_sensor')
  expect(checks).toContain('component_baseline_unknown:front_sensor')
  expect(checks).toContain('component_unit_unresolved:front_sensor')
})
