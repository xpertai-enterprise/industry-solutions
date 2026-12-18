jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { emptySuperBomModel, getSuperBomFeatures, superBomModelSchema } from '../../domain/super-bom-model'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { DOCUMENT_BOM_BLUEPRINTS } from '../blueprints'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { DocumentBomStore, documentHash, documentPayload } from '../runtime/document-bom.store'
import { DocumentProductService } from '../runtime/document-product.service'
import { reconcileFeatureDerivations } from '../runtime/feature-derivation'
import type { DocumentActor, DocumentFeatureObservation } from '../runtime/contracts'
import { conflictAnalysisSchema } from './contracts'
import { conflictFingerprint } from './conflict-policy'
import { ConflictExperienceEntity } from './conflict-experience.entity'
import { ConflictExperienceService } from './conflict-experience.service'

function fixture() {
  const ds = new DataSource({ type: 'postgres', driver: {} }), store = new DocumentBomStore(ds)
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const actor: DocumentActor = { surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'], scope }
  const caseId = randomUUID(), productId = randomUUID(), sourceId = randomUUID(), contextId = randomUUID(), familyId = randomUUID()
  const evidence = { sourceId, sourceRevision: 'r1', chunkId: 'motor', quote: '汽车电机旋转方向为双，方向牌采用专用标识。' }
  const model = superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: ['rotation', 'plate'].map(key => ({ key, name: key, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'string', purposes: ['display'] })),
    featureAssignments: ['rotation', 'plate'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })),
    featureDerivations: [{ id: 'motor-plate', name: '汽车电机方向牌', kind: 'rotation_plate', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }, { from: '顺时针', to: '顺时针' }], rationale: '汽车电机方向牌映射依据', evidenceIds: [] }] })
  const source: DocumentFeatureObservation = { featureKey: 'rotation', value: '双', confidence: 1, evidence: [evidence] }
  const direct: DocumentFeatureObservation = { ...source, featureKey: 'plate', value: '专用标识' }
  const observations = reconcileFeatureDerivations(model, [source, direct], contextId)
  const product = Object.assign(new LifecycleCaseProductEntity(), { ...scope, id: productId, caseId, lineNo: '1', revision: 1, phase: 'features_draft', artifacts: { context: contextId }, observations, changeIntents: [], blockers: [], input: { lineNo: '1', name: '汽车电机', sourceReferences: [evidence] } })
  const context = Object.assign(new DocumentBomArtifactEntity(), { ...scope, id: contextId, caseId, productLineId: productId, kind: 'context', revision: 1, payload: documentPayload({ familyId, versionId: randomUUID(), version: '1', contentHash: 'model', model }) })
  const choices = observations.filter(o => o.featureKey === 'plate')
  const payload = conflictAnalysisSchema.parse({ candidate: { featureKey: 'plate', selectedValue: direct.value, rationale: '汽车电机专用设计已经人工确认，本次保留已审核的专用方向牌取值。', limitations: '仅适用于已审核且来源和映射输入未变化的汽车电机。', signals: choices.map(o => ({ value: o.value, quoteContains: evidence.quote })) }, familyId, definitionHash: documentHash(getSuperBomFeatures(model).find(f => f.key === 'plate')!), contextId, caseKind: 'contract', conflictHash: conflictFingerprint(choices, 'plate'), observations: choices })
  const analysis = Object.assign(new DocumentBomArtifactEntity(), { ...scope, id: randomUUID(), caseId, productLineId: productId, kind: 'conflict_analysis', revision: 1, payload, contentHash: documentHash(payload) })
  const request = Object.assign(new ConflictExperienceEntity(), { ...scope, id: randomUUID(), caseId, productLineId: productId, analysisId: analysis.id, familyId, featureKey: 'plate', status: 'published', candidateHash: analysis.contentHash, receipt: { approvalId: 'automotive-approval' } })
  const blueprint = DOCUMENT_BOM_BLUEPRINTS[0]
  // Only the database boundary is replaced; adoption, transactions and finalization use real services.
  const tables = new Map<unknown, any[]>([
    [LifecycleAgentExecutionEntity, [{ ...scope, caseId, productLineId: productId, nodeKey: 'product-features', operationId: 'automotive-analysis', agentKey: actor.agentKey, status: 'running' }]],
    [LifecycleCaseEntity, [{ ...scope, id: caseId, revision: 1, flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version }]],
    [DocumentBomCaseEntity, [{ ...scope, caseId, revision: 1, kind: 'contract', productsConfirmed: true }]],
    [LifecycleCaseProductEntity, [product]], [DocumentBomArtifactEntity, [context, analysis]], [ConflictExperienceEntity, [request]],
    [LifecycleSourceDocumentEntity, [{ ...scope, id: sourceId, caseId, snapshotRevision: 'r1', status: 'recognized' }]],
    [DocumentBomSourceSnapshotEntity, [{ ...scope, caseId, sourceId, sourceRevision: 'r1', snapshot: { chunks: [{ id: evidence.chunkId, text: evidence.quote }] } }]]
  ])
  let tick = 0
  const matches = (row: any, where: any): boolean => Array.isArray(where) ? where.some(w => matches(row, w)) : Object.entries(where ?? {}).every(([key, value]: [string, any]) => value?._type === 'in' ? value._value.includes(row[key]) : row[key] === value)
  jest.spyOn(ds, 'transaction').mockImplementation(async work => typeof work === 'function' ? work(ds.manager) : undefined as never)
  jest.spyOn(ds.manager, 'getRepository').mockImplementation(entity => {
    if (!tables.has(entity)) tables.set(entity, [])
    const rows = tables.get(entity)!
    const find = async (options: any = {}) => rows.filter(r => matches(r, options.where)).sort((a, b) => options.order?.revision === 'DESC' ? b.revision - a.revision : 0)
    return { create: (input: any) => ({ ...input }), find, count: async (options: any) => (await find(options)).length,
      findOne: async (options: any) => (await find(options))[0] ?? null,
      findOneBy: async (where: any) => (await find({ where }))[0] ?? null,
      findOneByOrFail: async (where: any) => { const row = (await find({ where }))[0]; if (!row) throw new Error('Fixture row not found'); return row },
      save: async (row: any) => { row.id ??= randomUUID(); row.createdAt ??= new Date(1_800_000_000_000 + ++tick); if (!rows.includes(row)) rows.push(row); return row }
    } as never
  })
  const experiences = new ConflictExperienceService(store, undefined!)
  const products = new DocumentProductService(store, new DocumentEvolutionService(undefined!, undefined!), undefined!)
  const input = () => ({ caseId, productLineId: productId, expectedRevision: product.revision, operationId: randomUUID() })
  const apply = () => experiences.apply(actor, { ...input(), requestId: request.id })
  const analysisActor: DocumentActor = { ...actor, surface: 'agent', execution: { caseId, productLineId: productId, nodeKey: 'product-features', operationId: 'automotive-analysis' } }
  const finish = () => products.finishExtraction(analysisActor, { ...input(), sourceIds: [sourceId], uncoveredRequirements: [] })
  return { apply, finish, products, actor, input, product, context, analysis, request, tables, model }
}

it('retains an adopted experience through repeated extraction finalization', async () => {
  const f = fixture()
  expect((await f.apply()).blockers).not.toContain('feature_conflict:plate')
  for (let i = 0; i < 2; i++) {
    expect((await f.finish()).blockers).not.toContain('feature_conflict:plate')
    expect(f.product.observations.filter(o => o.featureKey === 'plate').map(o => o.value)).toEqual(['专用标识'])
  }
})

it('does not treat publication alone as an adopted product decision', async () => {
  const f = fixture()
  expect((await f.finish()).blockers).toContain('feature_conflict:plate')
})

it.each(['input value', 'input evidence', 'source scope', 'model context', 'mapping rule', 'selected evidence', 'feature reset'])('reopens a derived disagreement after %s changes', async change => {
  const f = fixture()
  await f.apply()
  const source = f.product.observations.find(o => o.featureKey === 'rotation')!
  if (change === 'input value') source.value = '顺时针'
  if (change === 'input evidence') source.evidence = [{ ...source.evidence[0], quote: '汽车电机旋转方向为双' }]
  if (change === 'source scope') f.product.input.sourceReferences = [{ ...f.product.input.sourceReferences[0], quote: '方向牌采用专用标识' }]
  if (change === 'model context') { f.context.id = randomUUID(); f.product.artifacts.context = f.context.id }
  if (change === 'mapping rule') {
    const model = superBomModelSchema.parse(f.context.payload['model'])
    model.featureDerivations![0].name = '汽车电机修订后的方向牌规则'
    f.context.payload = documentPayload({ ...f.context.payload, model })
  }
  if (change === 'selected evidence') f.product.observations.find(o => o.featureKey === 'plate')!.evidence = [{ ...source.evidence[0], quote: '方向牌采用专用标识' }]
  if (change === 'feature reset') f.tables.get(DocumentBomArtifactEntity)!.push({ ...f.context, id: randomUUID(), kind: 'feature_reset', createdAt: new Date('2099-01-01') })
  expect((await f.finish()).blockers).toContain('feature_conflict:plate')
})

it('keeps a reviewed derived selection and recalculates it when its input changes', async () => {
  const f = fixture()
  f.analysis.payload['candidate'] = { ...f.analysis.payload['candidate'] as object, selectedValue: '双向' }
  await f.apply()
  expect((await f.finish()).blockers).not.toContain('feature_conflict:plate')
  expect(f.product.observations.find(o => o.featureKey === 'plate')).toMatchObject({ value: '双向', derivation: { sourceFeatureKey: 'rotation' } })
  f.product.observations.find(o => o.featureKey === 'rotation')!.value = '顺时针'
  await f.finish()
  expect(f.product.observations.filter(o => o.featureKey === 'plate').map(o => o.value)).toEqual(['顺时针'])
})

it('lets a later manual decision replace the adopted experience', async () => {
  const f = fixture()
  await f.apply()
  await f.products.reviewFeature(f.actor, { ...f.input(), featureKey: 'plate', reason: '人工复核汽车电机标识要求', decision: { mode: 'custom', value: '复核标识', evidence: f.product.input.sourceReferences } })
  expect((await f.finish()).blockers).not.toContain('feature_conflict:plate')
  expect(f.product.observations.filter(o => o.featureKey === 'plate').map(o => o.value)).toEqual(['复核标识'])
})

it('requires re-adoption before protecting a legacy resolution without a recorded basis', async () => {
  const f = fixture()
  await f.apply()
  const old = f.tables.get(DocumentBomArtifactEntity)!.find(a => a.kind === 'conflict_resolution')!
  delete old.payload.basis
  expect((await f.finish()).blockers).toContain('feature_conflict:plate')
  await f.apply()
  expect((await f.finish()).blockers).not.toContain('feature_conflict:plate')
})
