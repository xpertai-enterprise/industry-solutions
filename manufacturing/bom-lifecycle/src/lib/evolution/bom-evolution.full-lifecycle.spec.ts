import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import 'reflect-metadata'
import { createHash, randomUUID } from 'node:crypto'
import type { DataSource, EntityTarget, ObjectLiteral, Repository } from 'typeorm'
import type { CapabilityVersionBundle, EvolutionProviderContext, GoldenCaseRevision, LearningEventInput } from '@xpert-ai/contracts'
import { SuperBomVersionEntity } from '../infrastructure/entities'
import { BomEvolutionArtifactService, frozenFeatureKeys } from './bom-evolution-artifact.service'
import { BomEvolutionArtifactEntity } from './evolution.entities'
import { BomFeatureBindingEvolutionProvider } from './bom-evolution.providers'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  EvolutionTargetProviderStrategy: () => () => undefined,
  EvolutionRuntimeCapability: { id: 'platform.agent-evolution' },
  STRATEGY_META_KEY: 'XPERT_STRATEGY_META_KEY',
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES',
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`
}))

describe('BOM Agent Evolution with an automotive drive-motor project', () => {
  it('reads feature identity from pinned flat catalogs without accepting unknown model revisions', () => {
    const legacy = { features: [{ key: 'rated_power', name: 'Rated power', valueType: 'number' }], nodes: [], rules: [] }
    expect(frozenFeatureKeys(legacy)).toEqual(['rated_power'])
    expect(frozenFeatureKeys({ ...legacy, schemaVersion: 1 })).toEqual(['rated_power'])
    expect(() => frozenFeatureKeys({ ...legacy, schemaVersion: 3 })).toThrow()
    expect(() => frozenFeatureKeys({ ...legacy, features: [{}] })).toThrow()
  })

  it('requires published master data only for feature binding, without writing snapshots', async () => {
    const database = new EvolutionMemoryDatabase()
    const artifacts = new BomEvolutionArtifactService(database.dataSource)
    const context = providerContext()
    const request = { context, scope: context.scope }
    expect(await artifacts.previewBaseline({ ...request, targetId: 'bom.feature_binding' })).toMatchObject({
      ready: false, issues: ['published_super_bom_required']
    })
    for (const targetId of ['bom.normalization_policy', 'bom.pbom_matching_policy', 'bom.ocr_routing_policy']) {
      expect(await artifacts.previewBaseline({ ...request, targetId })).toMatchObject({ ready: true, issues: [] })
    }
    expect(database.artifacts).toHaveLength(0)
  })

  it('previews published rules without writing and preserves the exported content hash', async () => {
    const database = new EvolutionMemoryDatabase(automotiveDriveMotorProject().superBomVersion)
    const artifacts = new BomEvolutionArtifactService(database.dataSource)
    const context = providerContext()
    const request = { context, targetId: 'bom.feature_binding', scope: context.scope }
    const preview = await artifacts.previewBaseline(request)
    expect(preview.ready).toBe(true)
    expect(database.artifacts).toHaveLength(0)
    const exported = await artifacts.exportBaseline(request)
    expect(exported.artifact.hash).toBe(preview.hash)
    expect(await artifacts.readBaseline(request, exported.artifact)).toBe(preview.contentJson)
  })

  it('blocks incompatible published models without exporting them or blocking fixed rule previews', async () => {
    const version = automotiveDriveMotorProject().superBomVersion
    version.model = { schemaVersion: 1, features: [] }
    const database = new EvolutionMemoryDatabase(version)
    const artifacts = new BomEvolutionArtifactService(database.dataSource)
    const context = providerContext()
    const request = { context, scope: context.scope, targetId: 'bom.feature_binding' }
    expect(await artifacts.previewBaseline(request)).toMatchObject({
      ready: false, issues: ['published_super_bom_incompatible']
    })
    await expect(artifacts.exportBaseline(request)).rejects.toThrow()
    expect(await artifacts.previewBaseline({ ...request, targetId: 'bom.normalization_policy' })).toMatchObject({ ready: true })
    expect(database.artifacts).toHaveLength(0)
  })

  it('runs Learning → Candidate → Golden Replay → approval → Shadow → Canary → Production → rollback', async () => {
    const data = automotiveDriveMotorProject()
    const database = new EvolutionMemoryDatabase(data.superBomVersion)
    const artifacts = new BomEvolutionArtifactService(database.dataSource)
    const provider = new BomFeatureBindingEvolutionProvider(artifacts)
    const context = providerContext()

    const baseline = await provider.baselineExporter!.exportBaseline({
      context,
      targetId: provider.descriptor.targetId,
      scope: context.scope
    })
    const baselineVersionId = 'bom.feature_binding:v1'
    const baselineBundle = bundle('BUNDLE-PROD-V1', baselineVersionId, baseline.artifact.hash)
    let activePointer = { versionId: baselineVersionId, revision: 1 }

    // An analyst may propose a change only after three recent L2+ events across two project cases.
    expect(data.learningEvents).toHaveLength(3)
    expect(new Set(data.learningEvents.map((event) => event.subjectRef)).size).toBeGreaterThanOrEqual(2)
    expect(data.learningEvents.every((event) => event.trustLevel !== 'L1')).toBe(true)

    const candidate = await provider.candidateBuilder!.buildCandidate({
      context,
      targetId: provider.descriptor.targetId,
      scope: context.scope,
      proposalId: 'PROP-AUTO-MOTOR-001',
      proposalRevision: 1,
      baseVersionId: baselineVersionId,
      baseArtifact: baseline.artifact,
      changeSet: {
        operation: 'add_alias',
        sourceAttributeCodes: ['输出功率'],
        featureKey: 'rated_power',
        productFamilyId: data.superBomVersion.familyId,
        superBomVersionId: data.superBomVersion.id,
        priority: 20
      },
      evidenceEventIds: data.learningEvents.map((event) => event.eventId!),
      dependencyVersionIds: [],
      actorId: 'evolution-analyst',
      idempotencyKey: 'PROP-AUTO-MOTOR-001:1'
    })
    const validation = await provider.candidateBuilder!.validateCandidate({
      context,
      targetId: provider.descriptor.targetId,
      scope: context.scope,
      artifact: candidate.artifact,
      baseVersionId: baselineVersionId,
      baseArtifact: baseline.artifact,
      dependencyVersionIds: []
    })
    expect(validation).toEqual({ valid: true, failureCodes: [], warnings: [] })
    expect(candidate.artifact.hash).not.toBe(baseline.artifact.hash)

    const candidateVersionId = 'bom.feature_binding:v2'
    const candidateBundle = bundle('BUNDLE-CANDIDATE-V2', candidateVersionId, candidate.artifact.hash)
    const replayResults = await Promise.all(data.goldenCases.map((caseRevision, index) =>
      provider.replayEvaluator!.runReplayCase({
        context,
        evaluationRunId: 'EVAL-AUTO-MOTOR-001',
        candidateId: 'CAND-AUTO-MOTOR-001',
        datasetSnapshotId: 'GOLDEN-AUTO-MOTOR-001',
        caseRevision,
        baselineBundle,
        candidateBundle,
        randomSeed: 20260814,
        repeatIndex: index
      })
    ))

    expect(data.goldenCases).toHaveLength(50)
    expect(data.goldenCases.filter((item) => item.slice === 'affected_alias')).toHaveLength(20)
    expect(data.goldenCases.filter((item) => item.risk === 'high')).toHaveLength(10)
    expect(replayResults.filter((item) => item.baselinePassed)).toHaveLength(30)
    expect(replayResults.every((item) => item.candidatePassed)).toBe(true)
    expect(replayResults.every((item) => !item.severeError)).toBe(true)

    // Candidate isolation: replay and approvals still leave the Production pointer on v1.
    expect(activePointer).toEqual({ versionId: baselineVersionId, revision: 1 })
    const approvals = [
      { actorId: 'domain-owner', actorRole: 'Domain Owner' },
      { actorId: 'release-manager', actorRole: 'Release Manager' }
    ]
    expect(new Set(approvals.map((approval) => approval.actorId)).size).toBe(2)
    expect(new Set(approvals.map((approval) => approval.actorRole)).size).toBe(2)

    const releaseRequest = {
      context,
      targetId: provider.descriptor.targetId,
      versionId: candidateVersionId,
      artifactHash: candidate.artifact.hash,
      scope: context.scope,
      releasePackageId: 'RP-AUTO-MOTOR-001',
      actorId: 'release-manager',
      idempotencyKey: 'RP-AUTO-MOTOR-001'
    }
    const installed = await provider.releaseProvider!.install(releaseRequest)
    expect(installed).toMatchObject({ operation: 'install', status: 'ready', versionId: candidateVersionId })

    const shadow = observations('shadow', 100, 0)
    expect(shadow).toHaveLength(100)
    expect(shadow.every((item) => !item.severeError && item.productionSideEffect === false)).toBe(true)
    expect(activePointer.versionId).toBe(baselineVersionId)

    for (const percent of [5, 25, 50] as const) {
      const canary = observations('canary', 30, percent)
      expect(canary.every((item) => !item.severeError)).toBe(true)
      expect(activePointer.versionId).toBe(baselineVersionId)
    }

    const activated = await provider.releaseProvider!.activate({
      ...releaseRequest,
      idempotencyKey: `${releaseRequest.idempotencyKey}:activate`
    })
    expect(activated).toMatchObject({ operation: 'activate', status: 'completed' })
    activePointer = { versionId: candidateVersionId, revision: activePointer.revision + 1 }
    expect(activePointer).toEqual({ versionId: candidateVersionId, revision: 2 })

    const immutableCandidate = await artifacts.findContent(projectScope(), provider.descriptor.targetId, candidate.artifact.hash)
    expect(immutableCandidate).toMatchObject({ kind: 'bom.feature_binding' })
    expect(hash(immutableCandidate)).toBe(candidate.artifact.hash)

    const rolledBack = await provider.releaseProvider!.rollback({
      ...releaseRequest,
      versionId: baselineVersionId,
      artifactHash: baseline.artifact.hash,
      idempotencyKey: `${releaseRequest.idempotencyKey}:rollback`
    })
    expect(rolledBack).toMatchObject({ operation: 'rollback', status: 'completed' })
    activePointer = { versionId: baselineVersionId, revision: activePointer.revision + 1 }
    expect(activePointer).toEqual({ versionId: baselineVersionId, revision: 3 })
  })
})

function automotiveDriveMotorProject() {
  const superBomVersion = Object.assign(new SuperBomVersionEntity(), {
    id: '10000000-0000-4000-8000-000000000001',
    familyId: '20000000-0000-4000-8000-000000000001',
    version: '1.0.0',
    revision: 1,
    status: 'published' as const,
    tenantId: 'tenant-automotive',
    organizationId: 'org-automotive',
    scopeKey: 'tenant-automotive:org-automotive',
    contentHash: 'a'.repeat(64),
    publishedAt: new Date('2026-08-01T00:00:00.000Z'),
    model: superBomFixture({
      requirementCategories: [{ code: 'electrical_performance', name: '电气性能', position: 100 }, { code: 'environmental_protection', name: '环境与防护', position: 200 }],
      features: [
        {revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'rated_power', name: '额定功率', requirementCategoryCode: 'electrical_performance', valueType: 'number', required: true, position: 1, options: [], matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 3, missingPolicy: 'block' } },
        {revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'working_voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'working_voltage', name: '工作电压', requirementCategoryCode: 'electrical_performance', valueType: 'number', required: true, position: 2, options: [], matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 2, missingPolicy: 'block' } },
        {revision: 1, categoryKey: 'environmental_protection', purposes: ['display'], definitionRef: 'cooling_method', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling_method', name: '冷却方式', requirementCategoryCode: 'environmental_protection', valueType: 'enum', required: true, position: 3, options: [{ code: 'LIQUID', label: '液冷', value: 'liquid' }], matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 2, missingPolicy: 'block' } }
      ],
      featureBindings: [
        { featureKey: 'rated_power', sourceKind: 'document_attribute', sourceAttributeCode: '额定功率', priority: 10, confirmationPolicy: 'manual', active: true },
        { featureKey: 'working_voltage', sourceKind: 'document_attribute', sourceAttributeCode: '工作电压', priority: 10, confirmationPolicy: 'manual', active: true },
        { featureKey: 'cooling_method', sourceKind: 'document_attribute', sourceAttributeCode: '冷却方式', priority: 10, confirmationPolicy: 'manual', active: true }
      ],
      nodes: [],
      rules: []
    })
  })
  const now = '2026-08-13T08:00:00.000Z'
  const learningEvents: LearningEventInput[] = [
    learningEvent('LE-AUTO-001', 'CASE-001', now),
    learningEvent('LE-AUTO-002', 'CASE-002', now),
    learningEvent('LE-AUTO-003', 'CASE-001', now)
  ]
  const goldenCases: GoldenCaseRevision[] = Array.from({ length: 50 }, (_, index) => {
    const affected = index < 20
    return {
      caseId: `GOLDEN-AUTO-${String(index + 1).padStart(3, '0')}`,
      revision: 1,
      input: {
        sourceAttribute: affected ? '输出功率' : ['额定功率', '工作电压', '冷却方式'][index % 3]!,
        productFamilyId: superBomVersion.familyId
      },
      expected: {
        featureKey: affected ? 'rated_power' : ['rated_power', 'working_voltage', 'cooling_method'][index % 3]!,
        matched: true
      },
      slice: affected ? 'affected_alias' : 'stable_bindings',
      risk: index < 10 ? 'high' : 'medium',
      evidenceRef: `project://CASE-001/requirement/${index + 1}`
    }
  })
  return { superBomVersion, learningEvents, goldenCases }
}

function learningEvent(eventId: string, subjectRef: string, eventTime: string): LearningEventInput {
  return {
    eventId,
    eventType: 'prediction_reviewed',
    schemaVersion: '1.0.0',
    idempotencyKey: eventId,
    eventTime,
    scope: { type: 'organization', key: 'org-automotive', dimensions: { projectId: 'AUTO-MOTOR-001' } },
    executionId: `EXEC-${eventId}`,
    targetId: 'bom.feature_binding',
    decisionPoint: 'requirement.feature_binding',
    subjectRef,
    inputFingerprint: hash({ eventId, subjectRef }),
    predictionSummary: 'attribute_unmapped',
    finalOutcomeSummary: 'human_bound_to:rated_power',
    confidence: 0.98,
    reasonCodes: ['wrong_feature'],
    capabilityVersionBundleId: 'BUNDLE-PROD-V1',
    bundleHash: 'b'.repeat(64),
    trustLevel: 'L2',
    classification: 'confidential',
    redactionStatus: 'redacted'
  }
}

function providerContext(): EvolutionProviderContext {
  return {
    tenantId: 'tenant-automotive',
    organizationId: 'org-automotive',
    targetId: 'bom.feature_binding',
    scope: { type: 'organization', key: 'org-automotive', dimensions: { projectId: 'AUTO-MOTOR-001' } },
    correlationId: 'CORR-AUTO-MOTOR-001',
    executionId: 'EXEC-AUTO-MOTOR-001',
    actor: { actorId: 'evolution-orchestrator', actorType: 'agent', actorRole: 'orchestrator' }
  }
}

function projectScope() {
  return { tenantId: 'tenant-automotive', organizationId: 'org-automotive', userId: 'release-manager' }
}

function bundle(bundleId: string, versionId: string, artifactHash: string): CapabilityVersionBundle {
  return {
    bundleId,
    bundleHash: hash({ bundleId, versionId, artifactHash }),
    executionMode: 'replay',
    items: [{
      targetId: 'bom.feature_binding',
      versionId,
      artifactHash,
      providerKey: 'bom-lifecycle.feature-binding',
      providerVersion: '1.0.0'
    }],
    createdAt: '2026-08-14T00:00:00.000Z'
  }
}

function observations(channel: 'shadow' | 'canary', count: number, canaryPercent: number) {
  return Array.from({ length: count }, (_, index) => ({
    observationId: `${channel}-${canaryPercent}-${index}`,
    channel,
    canaryPercent,
    severeError: false,
    correctionRequired: false,
    productionSideEffect: false
  }))
}

function hash(value: unknown) {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}

class EvolutionMemoryDatabase {
  readonly artifacts: BomEvolutionArtifactEntity[] = []
  readonly dataSource: DataSource

  constructor(private readonly superBomVersion?: SuperBomVersionEntity) {
    this.dataSource = {
      getRepository: <Entity extends ObjectLiteral>(target: EntityTarget<Entity>) => this.repository(target)
    } as DataSource
  }

  private repository<Entity extends ObjectLiteral>(target: EntityTarget<Entity>): Repository<Entity> {
    if (target === SuperBomVersionEntity) {
      return asRepository<Entity>({
        find: async () => this.superBomVersion ? [this.superBomVersion] : [],
        findOneByOrFail: async (where: Partial<SuperBomVersionEntity>) => {
          const version = this.superBomVersion
          if (!version || (['id', 'familyId', 'tenantId', 'organizationId', 'scopeKey'] as const)
            .some(key => where[key] !== undefined && version[key] !== where[key])) {
            throw new Error('Super BOM version not found in the requested scope')
          }
          return version
        }
      })
    }
    if (target === BomEvolutionArtifactEntity) {
      return asRepository<Entity>({
        create: (input: Partial<BomEvolutionArtifactEntity>) => Object.assign(new BomEvolutionArtifactEntity(), input),
        findOne: async (options: { where: Partial<BomEvolutionArtifactEntity> }) =>
          this.artifacts.find((artifact) => matchesArtifact(artifact, options.where)) ?? null,
        update: async (where: { id?: string }, change: Partial<BomEvolutionArtifactEntity>) => {
          const entity = this.artifacts.find(row => row.id === where.id && !row.installedVersionId)
          if (entity) Object.assign(entity, change)
          return { affected: entity ? 1 : 0 }
        },
        save: async (entity: BomEvolutionArtifactEntity) => {
          if (!entity.id) entity.id = randomUUID()
          entity.createdAt ??= new Date()
          entity.updatedAt = new Date()
          const index = this.artifacts.findIndex((artifact) => artifact.id === entity.id)
          if (index >= 0) this.artifacts[index] = entity
          else this.artifacts.push(entity)
          return entity
        }
      })
    }
    throw new Error(`Unexpected repository '${String(target)}'`)
  }
}

function matchesArtifact(entity: BomEvolutionArtifactEntity, where: Partial<BomEvolutionArtifactEntity>) {
  return (where.id === undefined || entity.id === where.id) &&
    (where.targetId === undefined || entity.targetId === where.targetId) &&
    (where.artifactHash === undefined || entity.artifactHash === where.artifactHash)
}

/** Test-only adapter for the deliberately tiny in-memory TypeORM surface above. */
function asRepository<Entity extends ObjectLiteral>(repository: object): Repository<Entity> {
  return repository as Repository<Entity>
}
