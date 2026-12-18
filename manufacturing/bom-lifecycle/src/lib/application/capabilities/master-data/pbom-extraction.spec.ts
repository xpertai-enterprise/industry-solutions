import { superBomFixture } from '../../../../../scripts/super-bom-import/model-fixture'
import { PbomNodeFeatureEntity } from '../../../infrastructure/entities/pbom-document.entities'
import { randomUUID } from 'node:crypto'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { PbomFeatureCandidateEntity, PbomExtractionRunEntity, PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomImportRunEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import { reservePbomExtraction, pbomExtractionContext, submitPbomExtraction, submitPbomExtractionSchema, type ExtractionSubmission } from './pbom-extraction'

const scope = { tenantId: 'test-tenant', organizationId: 'test-org', userId: 'test-user', xpertId: 'test-assistant' }
function fixture() {
  const root = Object.assign(new PbomRootEntity(), { id: randomUUID(), ...scope, scopeKey: 'test-tenant:test-org', rootExternalKey: 'AUTO-MOTOR-QA', name: '汽车驱动电机', description: '防护等级 IP54；额定功率 75 kW。', revision: 1, status: 'active', contentHash: 'source', superBomContentHash: 'model', superBomVersionId: randomUUID(), sourceType: 'sync' })
  const features = [{revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: '防护等级', requirementCategoryCode: 'configuration', valueType: 'string' }, {revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'power', name: '额定功率', requirementCategoryCode: 'configuration', valueType: 'number', unit: 'kW' }]
  const version = Object.assign(new SuperBomVersionEntity(), { id: root.superBomVersionId, ...scope, status: 'published', contentHash: 'model', model: superBomFixture({ requirementCategories: [{code: 'configuration', name: '配置'}], features, nodes: [], rules: [], featureBindings: [] }) })
  const data = new Map<Function, object[]>([[PbomFeatureCandidateEntity, []], [PbomNodeFeatureEntity, []], [PbomRootEntity, [root]], [SuperBomVersionEntity, [version]], [PbomNodeEntity, []], [PbomFeatureValueEntity, []], [PbomExtractionRunEntity, []], [PbomImportRunEntity, []]])
  const manager = { getRepository: (entity: Function) => {
    const rows = data.get(entity)!
    const find = ({ where }: { where: object }) => rows.filter(row => Object.entries(where).every(([key, value]) => Reflect.get(row, key) === value))
    const save = (input: object | object[]): object | object[] => {
      if (Array.isArray(input)) return input.map(item => save(item))
      const id = Reflect.get(input, 'id') || randomUUID()
      const existing = rows.find(row => Reflect.get(row, 'id') === id)
      if (existing) { Object.assign(existing, input); return existing }
      const item = { id, createdAt: new Date(), ...input }; rows.push(item); return item
    }
    return { find, findBy: (where: object) => find({ where }), findOne: (input: { where: object }) => find(input)[0] ?? null, findOneBy: (where: object) => find({ where })[0] ?? null,
      findOneByOrFail: (where: object) => { const row = find({ where })[0]; if (!row) throw new Error('missing'); return row }, save }
  } }
  const request = { rootId: root.id, expectedRevision: 1, requestId: randomUUID() }
  const input: ExtractionSubmission = { runId: request.requestId, features: [{ featureKey: 'protection', value: 'IP54', sourceId: 'root:description', quote: '防护等级 IP54', rationale: '原文直接说明防护等级' }], summary: '提取防护等级；其他特征未提交' }
  return { root, version, data, manager: manager as never, request, input }
}

describe('PBOM evidence-backed extraction', () => {
  it('exposes original root attributes as root evidence while retaining component evidence ownership', async () => {
    const f = fixture()
    f.data.get(PbomNodeEntity)?.push(
      { ...scope, rootId: f.root.id, nodeKey: 'root', level: 0, attributes: { sourceRawText: '防护等级 IP54' } },
      { ...scope, rootId: f.root.id, nodeKey: 'sensor', parentNodeKey: 'root', level: 1, attributes: { sourceRawText: '汽车传感器 IP67' } }
    )
    await reservePbomExtraction(f.manager, scope, f.request)
    const context = await pbomExtractionContext(f.manager, scope, { runId: f.request.requestId, page: 1 })
    expect(context.sources).toContainEqual({ id: 'node:root:attribute:sourceRawText', text: '防护等级 IP54', level: 0 })
    expect(context.sources).toContainEqual({ id: 'node:sensor:attribute:sourceRawText', text: '汽车传感器 IP67', level: 1, nodeKey: 'sensor' })
    f.input.features[0].sourceId = 'node:root:attribute:sourceRawText'
    expect(await submitPbomExtraction(f.manager, scope, f.input)).toMatchObject({ extractedCount: 1 })
    expect(f.data.get(PbomFeatureValueEntity)).toHaveLength(0)
  })
  it('pins sources and creates review candidates without modifying the immutable revision; retry is idempotent', async () => {
    const f = fixture(); await reservePbomExtraction(f.manager, scope, f.request)
    const context = await pbomExtractionContext(f.manager, scope, { runId: f.request.requestId, page: 1 })
    expect(context.sources).toContainEqual({ id: 'root:description', text: f.root.description, level: 0 })
    const result = await submitPbomExtraction(f.manager, scope, f.input)
    expect(result).toMatchObject({ status: 'succeeded', extractedCount: 1 })
    expect(f.root.status).toBe('active')
    expect(f.data.get(PbomRootEntity)).toHaveLength(1)
    expect(f.data.get(PbomFeatureValueEntity)).toHaveLength(0)
    expect(f.data.get(PbomFeatureCandidateEntity)?.[0]).toMatchObject({ value: 'IP54', status: 'pending', evidence: { sourceRootId: f.root.id, quote: '防护等级 IP54', runId: result.id } })
    await submitPbomExtraction(f.manager, scope, f.input)
    expect(f.data.get(PbomRootEntity)).toHaveLength(1)
    await expect(submitPbomExtraction(f.manager, scope, { ...f.input, summary: 'different' })).rejects.toThrow('不同结果')
  })
  it('records an empty result without inventing a revision', async () => {
    const f = fixture(); await reservePbomExtraction(f.manager, scope, f.request)
    expect(await submitPbomExtraction(f.manager, scope, { ...f.input, features: [] })).toMatchObject({ status: 'succeeded', extractedCount: 0, resultRootId: f.root.id })
    expect(f.data.get(PbomRootEntity)).toHaveLength(1); expect(f.root.status).toBe('active')
  })
  it.each(['evidence', 'unknown', 'type', 'duplicate', 'stale', 'scope', 'owner', 'binding', 'existing'] as const)('rejects %s without creating facts', async reason => {
    const f = fixture(); await reservePbomExtraction(f.manager, scope, f.request)
    if (reason === 'evidence') f.input.features[0].quote = 'IP67'
    if (reason === 'unknown') f.input.features[0].featureKey = 'invented'
    if (reason === 'type') f.input.features[0].value = 54
    if (reason === 'duplicate') f.input.features.push(f.input.features[0])
    if (reason === 'stale') f.root.revision++
    if (reason === 'owner') Object.assign(f.version.model.featureAssignments[0], { ownerKind: 'component_role', ownerRef: 'motor' })
    if (reason === 'binding') f.version.contentHash = 'changed'
    if (reason === 'existing') f.data.get(PbomFeatureValueEntity)?.push({ ...scope, rootId: f.root.id, featureKey: 'protection', normalizedValue: 'IP67' })
    await expect(submitPbomExtraction(f.manager, reason === 'scope' ? { ...scope, organizationId: 'other' } : scope, f.input)).rejects.toThrow()
    expect(f.data.get(PbomRootEntity)).toHaveLength(1)
  })
  it('preserves zero and existing imported values', async () => {
    const f = fixture(); f.root.description = '额定功率 0 kW'; f.input.features = [{ featureKey: 'power', value: 0, sourceId: 'root:description', quote: '额定功率 0 kW', rationale: '原文数值为零' }]
    f.data.get(PbomFeatureValueEntity)?.push({ id: randomUUID(), ...scope, rootId: f.root.id, featureKey: 'protection', normalizedValue: 'IP54', valueSource: 'sync' })
    await reservePbomExtraction(f.manager, scope, f.request); await submitPbomExtraction(f.manager, scope, f.input)
    expect(f.data.get(PbomFeatureCandidateEntity)).toEqual(expect.arrayContaining([expect.objectContaining({ featureKey: 'power', value: 0, status: 'pending' })]))
    expect(f.data.get(PbomFeatureValueEntity)).toEqual(expect.arrayContaining([expect.objectContaining({ featureKey: 'protection', normalizedValue: 'IP54', valueSource: 'sync' })]))
  })
  it('deduplicates active jobs and rejects reused request ids', async () => {
    const f = fixture(); await reservePbomExtraction(f.manager, scope, f.request)
    expect(await reservePbomExtraction(f.manager, scope, { ...f.request, requestId: randomUUID() })).toMatchObject({ created: false })
    await expect(reservePbomExtraction(f.manager, scope, { ...f.request, expectedRevision: 2 })).rejects.toThrow('占用')
  })
  it('uses strict nested input validation', () => {
    const f = fixture()
    expect(submitPbomExtractionSchema.safeParse({ ...f.input, tenantId: 'other' }).success).toBe(false)
    expect(submitPbomExtractionSchema.safeParse({ ...f.input, features: [{ ...f.input.features[0], confidence: 1 }] }).success).toBe(false)
  })
})
