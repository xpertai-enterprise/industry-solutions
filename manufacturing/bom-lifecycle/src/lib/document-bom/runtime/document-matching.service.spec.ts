import { emptySuperBomModel, getSuperBomFeatures, superBomFeatureSchema, upsertSuperBomFeature } from '../../domain/super-bom-model'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentBomStore, documentPayload, type DocumentTransaction } from './document-bom.store'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity, DocumentBomArtifactEntity } from './document-bom.entities'
import { OutboxEventEntity, LifecycleCaseEntity, SuperBomVersionEntity, PbomRootEntity, PbomNodeEntity, PbomNodeFeatureEntity, PbomFeatureValueEntity } from '../../infrastructure/entities'
import { engineeringMatchSchema } from './engineering'
import { searchDocumentReferences } from './document-match-search'
import { compileDocumentPlan } from './engineering'
import { referenceColumns, referenceRow } from './comparison-matrix'

function superBomFixture(input: { requirementCategories: Array<{ code: string; name: string }>; features: Array<Record<string, unknown>>; nodes: []; rules: []; featureBindings: [] }) {
  const model = emptySuperBomModel()
  model.requirementCategories = input.requirementCategories.map((category, position) => ({ ...category, position, evidenceIds: [] }))
  for (const feature of input.features) upsertSuperBomFeature(model, superBomFeatureSchema.parse({
    revision: 1, categoryKey: feature['requirementCategoryCode'], purposes: ['display'], definitionRef: feature['key'], definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', ...feature
  }))
  return model
}

it('uses the frozen mapping on reference values through matching, candidate comparison and plan compilation', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const model = superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: ['rotation', 'plate'].map(key => ({
    key, name: key === 'rotation' ? '旋转方向' : '方向牌', requirementCategoryCode: 'auto', valueType: 'string',
    matchPolicy: { mode: 'exact', requiredForMatch: key === 'plate' }
  })), nodes: [], rules: [], featureBindings: [] })
  const referenceModel = structuredClone(model)
  model.featureDerivations = [{ id: 'direction-plate', name: '汽车电机方向标识', kind: 'value_mapping', bidirectional: true,
    sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }],
    rationale: '汽车电机双向旋转对应双向标识', evidenceIds: [] }]
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const roots = [1, 2].map(n => Object.assign(new PbomRootEntity(), { id: id(n), itemNumber: `AUTO-MOTOR-00${n}`, version: '1', contentHash: `auto-hash-${n}`, superBomVersionId: id(3) }))
  const values = roots.map((root, index) => Object.assign(new PbomFeatureValueEntity(), { rootId: root.id, featureKey: 'rotation', featureName: '旋转方向', normalizedValue: index ? '单' : '双', evidence: { quote: '汽车电机旋转方向原始记录' } }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue(roots)
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(values)
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue(roots.map(root => Object.assign(new PbomNodeEntity(), { rootId: root.id, nodeKey: 'root', parentNodeKey: null, itemNumber: root.itemNumber, name: '汽车驱动电机', quantity: 1, unit: 'SET', attributes: {} })))
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'find').mockResolvedValue([Object.assign(new SuperBomVersionEntity(), { id: id(3), model: referenceModel })])
  const observations = [{ featureKey: 'rotation', value: '双', confidence: 1, evidence: [] }, { featureKey: 'plate', value: '双向', confidence: 1, evidence: [] }]
  const tx: DocumentTransaction = { manager: ds.manager, product: new LifecycleCaseProductEntity(), caseEntity: new LifecycleCaseEntity(), documentCase: new DocumentBomCaseEntity(), actor: { scope: {}, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const before = JSON.stringify({ model, referenceModel, roots, values, observations })
  const search = await searchDocumentReferences(tx, { familyId: id(4) }, model, observations)
  const candidate = search.candidates[0]
  expect(candidate).toMatchObject({ id: roots[0].id, eligible: true, admission: 'passed', objectSummary: { matched: 2, unresolved: 0 } })
  expect(candidate.objectComparisons?.find(r => r.featureKey === 'plate')).toMatchObject({ referenceValue: '双向', status: 'matched', referenceMappings: [{ status: 'derived', sourceFeatureKey: 'rotation' }] })
  expect(candidate.snapshot?.features.find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: '双向', referenceMappings: [{ status: 'derived' }] })
  expect(referenceRow(candidate, referenceColumns(model, observations)).cells['plate']).toMatchObject({ value: '双向', status: 'matched', referenceMappings: [{ status: 'derived' }] })
  expect(search.candidates[1]).toMatchObject({ eligible: true, admission: 'passed', objectSummary: { unresolved: 1, requiredMatched: 0 } })
  expect(referenceRow(search.candidates[1], referenceColumns(model, observations)).cells['plate'])
    .toMatchObject({ value: null, status: 'unknown', reason: 'reference_mapping_unresolved' })
  expect(search.candidates[1].objectComparisons?.find(r => r.featureKey === 'plate')).toMatchObject({ status: 'reference_mapping_unresolved', referenceMappings: [{ status: 'unmapped' }] })
  const adopted = engineeringMatchSchema.parse({ ...search, selectedRootId: candidate.id, rootContentHash: candidate.snapshot!.rootContentHash, lines: candidate.snapshot!.lines, features: candidate.snapshot!.features })
  expect(compileDocumentPlan(model, observations, [], adopted)).toMatchObject({ blockers: [], operations: [] })
  expect(JSON.stringify({ model, referenceModel, roots, values, observations })).toBe(before)
})

it('uses frozen terminology in the live search while retaining unit and missing-value differences and PBOM source values', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
    ...['direction', 'outlet', 'connector'].map(key => ({ key, name: key, requirementCategoryCode: 'auto', valueType: 'string', matchPolicy: { mode: 'exact', requiredForMatch: key === 'direction' } })),
    { key: 'quantity', name: '汽车电机数量', requirementCategoryCode: 'auto', valueType: 'number' }
  ], nodes: [], rules: [], featureBindings: [] }))
  model.terminology = [{ canonicalTerm: '双向', aliases: ['双'] }, { canonicalTerm: '顶部右出线', aliases: ['顶右'] }]
  const referenceModel = structuredClone(model); referenceModel.terminology = []
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const root = Object.assign(new PbomRootEntity(), { id: id(1), itemNumber: 'AUTO-MOTOR-001', version: '1', contentHash: 'automotive-reference-hash', superBomVersionId: id(2) })
  const values = [['direction', '双'], ['outlet', '顶右'], ['quantity', 2]].map(([featureKey, normalizedValue]) => Object.assign(new PbomFeatureValueEntity(), { rootId: root.id, featureKey, featureName: featureKey, normalizedValue }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue([root])
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(values)
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue([Object.assign(new PbomNodeEntity(), { rootId: root.id, nodeKey: 'root', parentNodeKey: null, itemNumber: root.itemNumber, name: '汽车驱动电机', quantity: 1, unit: 'SET', attributes: {} })])
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'find').mockResolvedValue([Object.assign(new SuperBomVersionEntity(), { id: root.superBomVersionId, model: referenceModel })])
  const observations = [
    { featureKey: 'direction', value: '双向', confidence: 1, evidence: [] },
    { featureKey: 'outlet', value: '顶部右出线', confidence: 1, evidence: [] },
    { featureKey: 'quantity', value: 2, unit: '台份', confidence: 1, evidence: [] },
    { featureKey: 'connector', value: '汽车防水连接器', confidence: 1, evidence: [] }
  ]
  const tx: DocumentTransaction = { manager: ds.manager, product: new LifecycleCaseProductEntity(), caseEntity: new LifecycleCaseEntity(), documentCase: new DocumentBomCaseEntity(), actor: { scope: {}, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const before = JSON.stringify({ model, referenceModel, values, observations })
  const result = await searchDocumentReferences(tx, { familyId: id(3) }, model, observations)
  const candidate = result.candidates[0]
  expect(candidate.eligible).toBe(true)
  expect(candidate.objectSummary).toMatchObject({ matched: 2, requiredMatched: 1, unresolved: 2 })
  expect(candidate.differences.map(r => [r['featureKey'], r['status']])).toEqual([['connector', 'reference_missing'], ['quantity', 'unit_mismatch']])
  expect(candidate.snapshot?.features.find(f => f.featureKey === 'direction')?.normalizedValue).toBe('双')
  expect(JSON.stringify({ model, referenceModel, values, observations })).toBe(before)
})

it('refreshes ranked candidates without adopting a reference or invalidating a draft', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} }); const store = new DocumentBomStore(ds)
  const intents = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), setLock: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([]) }
  jest.spyOn(ds.getRepository(OutboxEventEntity), 'createQueryBuilder').mockReturnValue(intents as never)
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'platform', name: '汽车平台', requirementCategoryCode: 'auto', valueType: 'string', required: true, position: 0 },
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'drive', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'drive', name: '驱动方式', requirementCategoryCode: 'auto', valueType: 'string', required: true, position: 1 }
  ], nodes: [], rules: [], featureBindings: [] }))
  const id = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  const product: LifecycleCaseProductEntity = Object.assign(new LifecycleCaseProductEntity(), { id: id(1), caseId: id(2), phase: 'features_confirmed', input: {}, artifacts: { context: id(3), features: id(4) }, blockers: [] })
  const tx: DocumentTransaction = { manager: ds.manager, product, caseEntity: Object.assign(new LifecycleCaseEntity(), { id: id(2) }),
    documentCase: Object.assign(new DocumentBomCaseEntity(), { productsConfirmed: true }),
    actor: { scope: {}, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const context = documentPayload({ versionId: id(5), familyId: id(6), version: '2', contentHash: 'model-hash', model })
  const features = documentPayload({ observations: getSuperBomFeatures(model).map(field => ({ featureKey: field.key, value: 'target', confidence: 1, evidence: [],
    humanReview: { artifactId: id(7), reviewedById: id(8), reviewedAt: '2026-09-10T00:00:00Z', reason: 'Test-only automotive review' } })), intents: [], reviewedById: id(8), reviewedAt: '2026-09-10T00:00:00Z' })
  jest.spyOn(store, 'requireArtifact').mockImplementation(async (_tx, kind) => Object.assign(new DocumentBomArtifactEntity(), { payload: kind === 'context' ? context : features }))
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(), { contentHash: 'model-hash' }))
  const roots = Array.from({ length: 12 }, (_, index) => Object.assign(new PbomRootEntity(), { id: id(20 + index), itemNumber: `AUTO-${index}`, version: '1', contentHash: `hash-${index}`, superBomVersionId: id(5) }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue(roots)
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue([Object.assign(new PbomFeatureValueEntity(), {
    rootId: roots[11].id, featureKey: 'platform', featureName: '汽车平台', normalizedValue: 'target'
  })])
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'find').mockResolvedValue([Object.assign(new PbomNodeFeatureEntity(), { rootId: roots[11].id, nodeKey: 'root', featureKey: 'bore', normalizedValue: 10, unit: 'mm' })])
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'find').mockResolvedValue([Object.assign(new SuperBomVersionEntity(), { id: id(5), model })])
  const nodes = [Object.assign(new PbomNodeEntity(), { rootId: roots[11].id, nodeKey: 'root', parentNodeKey: null, itemNumber: 'AUTO-11', name: '汽车电驱总成', referenceDesignator: 'FRONT', unit: 'SET', quantity: 1, attributes: {} })]
  const findNodes = jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue(nodes)
  let frozen: ReturnType<typeof engineeringMatchSchema.parse> | undefined
  jest.spyOn(store, 'artifact').mockImplementation(async (_tx, kind, payload) => {
    expect(kind).toBe('match_search'); frozen = engineeringMatchSchema.parse(payload)
    return Object.assign(new DocumentBomArtifactEntity(), { id: id(99), payload })
  })
  jest.spyOn(store, 'mutate').mockImplementation(async (actor, action, input, work) => {
    expect(action).toBe('match_pbom'); const result = await work(tx)
    return { caseId: input.caseId, revision: 1, caseRevision: 1, status: result.status ?? '', blockers: product.blockers }
  })
  const before = JSON.stringify({ roots, nodes })
  await new DocumentEngineeringService(store).match(tx.actor, { caseId: product.caseId, productLineId: product.id, expectedRevision: 1, operationId: 'priority-test' })
  expect(frozen?.candidates).toHaveLength(10)
  expect(frozen?.selectedRootId).toBeNull()
  expect(frozen?.candidates[0]).toMatchObject({ id: roots[11].id, eligible: true, objectSummary: { matched: 1, unresolved: 1 } })
  expect(findNodes.mock.calls[0][0]?.where).toHaveProperty('rootId')
  expect(frozen?.candidates[0].snapshot?.lines[0].attributes).toMatchObject({ referenceDesignator: 'FRONT', bore: 10, bore_unit: 'mm' })
  expect(product.phase).toBe('features_confirmed')
  expect(product.artifacts).toEqual({ context: id(3), features: id(4), matchSearch: id(99) })
  expect(JSON.stringify({ roots, nodes })).toBe(before)

  // A library update can be recalled from an unapproved plan without resetting product features.
  product.phase = 'plan_draft'
  product.artifacts.plan = id(98)
  product.artifacts.match = id(97)
  product.blockers = ['reference_feature_unknown:drive']
  roots[11].contentHash = 'updated-reference-hash'
  jest.mocked(ds.getRepository(PbomFeatureValueEntity).find).mockResolvedValue(getSuperBomFeatures(model).map(field => Object.assign(new PbomFeatureValueEntity(), {
    rootId: roots[11].id, featureKey: field.key, featureName: field.name, normalizedValue: 'target'
  })))
  await new DocumentEngineeringService(store).match(tx.actor, { caseId: product.caseId, productLineId: product.id, expectedRevision: 2, operationId: 'rematch-test' })
  expect(frozen?.candidates[0].snapshot?.rootContentHash).toBe('updated-reference-hash')
  expect(frozen?.candidates[0].objectSummary).toMatchObject({ matched: 2, unresolved: 0 })
  expect(frozen?.candidates[0].snapshot?.features).toHaveLength(2)
  expect(findNodes).toHaveBeenCalledTimes(2)
  expect(product.phase).toBe('plan_draft')
  expect(product.blockers).toEqual(['reference_feature_unknown:drive'])
  expect(product.artifacts).toEqual({ context: id(3), features: id(4), match: id(97), matchSearch: id(99), plan: id(98) })
})

it('ranks a new PBOM with explicit matching units ahead of an older same-code candidate without changing frozen inputs', async () => {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [
    { key: 'drive_power', name: '汽车驱动功率', revision: 1, categoryKey: 'auto', requirementCategoryCode: 'auto',
      purposes: ['display'], valueType: 'number', required: true,
      matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 10 } }
  ], nodes: [], rules: [], featureBindings: [] }))
  const referenceModel = structuredClone(model)
  referenceModel.featureDefinitions[0].unit = 'kW'
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const roots = [1, 2].map(n => Object.assign(new PbomRootEntity(), {
    id: id(n), itemNumber: 'AUTO-MOTOR-001', version: n === 1 ? 'old-source' : 'new-source',
    contentHash: `hash-${n}`, superBomVersionId: id(10 + n)
  }))
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue(roots)
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue(roots.map(root => Object.assign(new PbomNodeEntity(), {
    rootId: root.id, nodeKey: 'drive', parentNodeKey: null, name: '汽车驱动总成', itemNumber: root.itemNumber, quantity: 1, unit: 'SET', attributes: {}
  })))
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(roots.map((root, i) => Object.assign(new PbomFeatureValueEntity(), {
    rootId: root.id, featureKey: 'drive_power', featureName: '汽车驱动功率', normalizedValue: i ? 80 : 90, unit: 'kW'
  })))
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'find').mockResolvedValue([])
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'find').mockResolvedValue(roots.map((root, i) => Object.assign(new SuperBomVersionEntity(), {
    id: root.superBomVersionId, model: i ? referenceModel : model
  })))
  const observations = [{ featureKey: 'drive_power', value: 80, unit: 'kW', confidence: 1, evidence: [] }]
  const tx: DocumentTransaction = { manager: ds.manager, product: new LifecycleCaseProductEntity(), caseEntity: new LifecycleCaseEntity(),
    documentCase: new DocumentBomCaseEntity(), actor: { scope: {}, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' } }
  const before = JSON.stringify({ model, observations, roots, referenceModel })
  const search = await searchDocumentReferences(tx, { familyId: id(20) }, model, observations)
  expect(search.algorithm).toBe('family-feature-structure-v4')
  expect(search.candidates.map(c => [c.id, c.eligible])).toEqual([[id(2), true], [id(1), false]])
  expect(search.candidates[0].objectSummary).toMatchObject({ required: 1, requiredMatched: 1, unresolved: 0 })
  expect(search.selectedRootId).toBeNull()
  expect(JSON.stringify({ model, observations, roots, referenceModel })).toBe(before)
  // Existing frozen searches remain readable after the algorithm upgrade.
  expect(engineeringMatchSchema.parse({ ...search, algorithm: 'family-object-features-v4' }).algorithm).toBe('family-object-features-v4')
  expect(engineeringMatchSchema.parse({ ...search, algorithm: 'family-feature-structure-v1', retrieval: { ...search.retrieval!, version: 'family-feature-structure-v1' } }).retrieval?.version).toBe('family-feature-structure-v1')
})
