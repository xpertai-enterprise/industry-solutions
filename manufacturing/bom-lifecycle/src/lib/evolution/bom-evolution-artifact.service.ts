import { normalizeRequirementValue, requirementFieldValueTypeSchema } from '../domain/requirement-extraction'
import { applyRuleChange } from './rule-changes'
import type { BuildEvolutionCandidateRequest, CandidateBuildResult, CandidateValidationResult, EvolutionArtifactRef, EvolutionProviderContext, ExportEvolutionBaselineRequest, ExportEvolutionBaselineResult, MetricObservation, ReleaseProviderReceipt, ReleaseProviderRequest, ReplayCaseRequest, ReplayCaseResult, ValidateEvolutionCandidateRequest } from '@xpert-ai/contracts'
import { Inject, Injectable } from '@nestjs/common'
import { EvolutionRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { InjectDataSource } from '@nestjs/typeorm'
import { createHash, randomUUID } from 'node:crypto'
import { DataSource, IsNull } from 'typeorm'
import { ZodError, z } from 'zod/v3'
import { scopedColumns, scopedWhere } from '../application/core/scope'
import { PBOM_FACET_CONTRACT_VERSION } from '../domain/pbom-facets'
import { PBOM_MATCH_ALGORITHM_VERSION } from '../domain/pbom-matching'
import { PBOM_RECALL_FUSION_VERSION } from '../domain/pbom-recall'
import { getSuperBomFeatures, parseSuperBomModel } from '../domain/super-bom-model'
import type { JsonObject, JsonValue, LifecycleScope } from '../domain/types'
import { SuperBomVersionEntity } from '../infrastructure/entities'
import { BomEvolutionArtifactEntity, type BomEvolutionArtifactState } from './evolution.entities'
import {
  bomEvolutionArtifactSchema,
  featureBindingArtifactSchema,
  normalizationArtifactSchema,
  ocrRoutingArtifactSchema,
  pbomMatchingArtifactSchema,
  type BomEvolutionArtifact,
  type FeatureBindingArtifact,
  type NormalizationArtifact,
  type PbomMatchingArtifact
} from './evolution-artifact.schemas'

// Only frozen, checksum-verified references may use the historical flat feature catalog.
const historicalFeatures = z.object({
  schemaVersion: z.literal(1).optional(),
  features: z.array(z.object({ key: z.string().trim().min(1), name: z.string().min(1), valueType: z.enum(['string', 'number', 'boolean', 'enum', 'multi_enum']) })),
  nodes: z.array(z.unknown()),
  rules: z.array(z.unknown())
})

export function frozenFeatureKeys(model: unknown): string[] {
  const legacy = historicalFeatures.safeParse(model)
  const features = legacy.success ? legacy.data.features : getSuperBomFeatures(parseSuperBomModel(model))
  return features.map(feature => feature.key)
}

const ARTIFACT_SCHEMA_VERSION = '1.0.0'
const PBOM_EVOLUTION_ALGORITHM_VERSION = `${PBOM_MATCH_ALGORITHM_VERSION}+${PBOM_RECALL_FUSION_VERSION}+${PBOM_FACET_CONTRACT_VERSION}`

@Injectable()
export class BomEvolutionArtifactService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities?: Pick<RuntimeCapabilityRegistry, 'require'>
  ) {}

  async exportBaseline(request: ExportEvolutionBaselineRequest): Promise<ExportEvolutionBaselineResult> {
    const scope = providerScope(request.context)
    const content = await this.baselineContent(request.targetId, scope)
    const artifact = await this.saveImmutable({
      scope,
      targetId: request.targetId,
      state: 'baseline',
      content,
      manifest: { source: 'published_bom_master_data', targetId: request.targetId },
      providerTraceId: request.context.correlationId
    })
    return {
      artifact,
      dependencyVersionIds: [],
      semanticVersion: '1.0.0',
      providerTraceId: request.context.correlationId
    }
  }

  async previewBaseline(request: ExportEvolutionBaselineRequest) {
    let content: BomEvolutionArtifact
    try {
      content = await this.baselineContent(request.targetId, providerScope(request.context))
    } catch (error) {
      if (request.targetId !== 'bom.feature_binding' || !(error instanceof ZodError)) throw error
      // An incompatible published source blocks this rule without hiding the other targets.
      // Export still validates strictly; this diagnostic is never a publishable artifact.
      const diagnostic = { targetId: request.targetId, sourceStatus: 'invalid_model',
        code: 'published_super_bom_incompatible' }
      return { hash: hashJson(diagnostic), contentJson: JSON.stringify(diagnostic, null, 2),
        ready: false, issues: [diagnostic.code] }
    }
    const ready = content.kind !== 'bom.feature_binding' || content.generatedFrom.length > 0
    return { hash: hashJson(content), contentJson: JSON.stringify(content, null, 2), ready,
      issues: ready ? [] : ['published_super_bom_required'] }
  }

  async readBaseline(request: ExportEvolutionBaselineRequest, artifact: EvolutionArtifactRef) {
    return JSON.stringify(await this.findContent(providerScope(request.context), request.targetId, artifact.hash), null, 2)
  }

  async buildCandidate(request: BuildEvolutionCandidateRequest): Promise<CandidateBuildResult> {
    const context = requireContext(request.context)
    if (!request.baseArtifact) throw new Error('Candidate construction requires the immutable base Artifact')
    const scope = providerScope(context)
    const baseline = await this.requireArtifact(scope, request.baseArtifact)
    if (baseline.targetId !== request.targetId) throw new Error('Base Artifact target does not match Candidate target')
    const base = bomEvolutionArtifactSchema.parse(baseline.content)
    const modelFeatures = base.kind === 'bom.feature_binding' ? (await Promise.all(base.generatedFrom.map(async ref => {
      const version = await this.dataSource.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: ref.versionId, familyId: ref.familyId }))
      if (version.contentHash !== ref.contentHash) throw new Error('Frozen binding model changed; refresh the baseline')
      return frozenFeatureKeys(version.model).map(featureKey => ({ productFamilyId: ref.familyId, superBomVersionId: ref.versionId, featureKey }))
    }))).flat() : undefined
    const content = applyRuleChange(base, request.changeSet, modelFeatures)
    const providerTraceId = `bom-evolution:${randomUUID()}`
    const artifact = await this.saveImmutable({
      scope,
      targetId: request.targetId,
      state: 'candidate',
      content,
      manifest: {
        baseVersionId: request.baseVersionId,
        proposalId: request.proposalId,
        evidenceEventIds: request.evidenceEventIds
      },
      baseVersionId: request.baseVersionId,
      proposalId: request.proposalId,
      providerTraceId
    })
    const buildInputsHash = hashJson({
      baseArtifactHash: request.baseArtifact.hash,
      changeSet: request.changeSet,
      evidenceEventIds: [...request.evidenceEventIds].sort(),
      proposalRevision: request.proposalRevision
    })
    return {
      artifact,
      normalizedManifest: { ...normalizedManifest(content), changeSummary: ruleChangeSummary(base, content) },
      dependencyVersionIds: request.dependencyVersionIds,
      validationSummary: ruleChangeSummary(base, content),
      warnings: request.targetId === 'bom.pbom_matching_policy'
        ? ['PBOM Matching is replay-only in the first delivery and cannot be released to Production.']
        : [],
      providerTraceId,
      buildInputsHash
    }
  }

  async validateCandidate(request: ValidateEvolutionCandidateRequest): Promise<CandidateValidationResult> {
    try {
      const scope = providerScope(requireContext(request.context))
      const entity = await this.requireArtifact(scope, request.artifact)
      const parsed = bomEvolutionArtifactSchema.parse(entity.content)
      const failureCodes: string[] = []
      if (parsed.kind !== request.targetId) failureCodes.push('artifact_target_mismatch')
      if (request.baseArtifact && entity.artifactHash === request.baseArtifact.hash) {
        failureCodes.push('candidate_does_not_change_baseline')
      }
      return { valid: failureCodes.length === 0, failureCodes, warnings: [] }
    } catch {
      return { valid: false, failureCodes: ['artifact_invalid_or_unavailable'], warnings: [] }
    }
  }

  async runReplayCase(request: ReplayCaseRequest): Promise<ReplayCaseResult> {
    const startedAt = Date.now()
    const scope = providerScope(requireContext(request.context))
    const baselineHash = bundleArtifactHash(request.baselineBundle, request.context!.targetId)
    const candidateHash = bundleArtifactHash(request.candidateBundle, request.context!.targetId)
    const [baseline, candidate] = await Promise.all([
      this.requireArtifactHash(scope, request.context!.targetId, baselineHash),
      this.requireArtifactHash(scope, request.context!.targetId, candidateHash)
    ])
    const baselineOutput = executeBomEvolutionArtifact(bomEvolutionArtifactSchema.parse(baseline.content), request.caseRevision.input)
    const candidateOutput = executeBomEvolutionArtifact(bomEvolutionArtifactSchema.parse(candidate.content), request.caseRevision.input)
    const expectedOutput = request.caseRevision.expected
    const baselinePassed = outputMatches(baselineOutput, expectedOutput)
    const candidatePassed = outputMatches(candidateOutput, expectedOutput)
    return {
      caseId: request.caseRevision.caseId,
      baselineOutput,
      candidateOutput,
      expectedOutput,
      baselinePassed,
      candidatePassed,
      severeError: request.caseRevision.risk === 'high' && baselinePassed && !candidatePassed,
      latencyMs: Date.now() - startedAt,
      cost: 0,
      traceRef: `bom-evolution://replay/${request.evaluationRunId}/${request.caseRevision.caseId}/${request.caseRevision.revision}`
    }
  }

  async evaluateResult(request: ReplayCaseRequest, result: ReplayCaseResult): Promise<MetricObservation[]> {
    return [
      {
        metricKey: 'candidate_accuracy',
        value: result.candidatePassed ? 1 : 0,
        unit: 'ratio',
        slice: request.caseRevision.slice,
        blocking: result.severeError
      },
      {
        metricKey: 'severe_errors',
        value: result.severeError ? 1 : 0,
        unit: 'count',
        slice: request.caseRevision.slice,
        blocking: result.severeError
      }
    ]
  }

  async install(request: ReleaseProviderRequest): Promise<ReleaseProviderReceipt> {
    const scope = providerScope(requireContext(request.context))
    const entity = await this.requireArtifactHash(scope, request.targetId, request.artifactHash)
    if (entity.state === 'baseline') throw new Error('A baseline Artifact cannot be installed as a Candidate release')
    if (!entity.installedVersionId) {
      const claim = await this.dataSource.getRepository(BomEvolutionArtifactEntity).update(
        scopedWhere<BomEvolutionArtifactEntity>(scope, { id: entity.id, installedVersionId: IsNull() }),
        { state: 'installed', installedVersionId: request.versionId }
      )
      if (claim.affected === 1) return releaseReceipt(request, 'install', 'ready')
    }
    await this.verifyInstalledVersion(await this.requireArtifactHash(scope, request.targetId, request.artifactHash), request)
    return releaseReceipt(request, 'install', 'ready')
  }

  async activate(request: ReleaseProviderRequest): Promise<ReleaseProviderReceipt> {
    const scope = providerScope(requireContext(request.context))
    const entity = await this.requireArtifactHash(scope, request.targetId, request.artifactHash)
    await this.verifyInstalledVersion(entity, request)
    return releaseReceipt(request, 'activate', 'completed')
  }

  private async verifyInstalledVersion(entity: BomEvolutionArtifactEntity, request: ReleaseProviderRequest) {
    if (entity.state !== 'installed' || !entity.installedVersionId) throw new Error('Capability Artifact is not installed')
    if (entity.installedVersionId === request.versionId) return
    // Equal contents can be promoted twice. Keep the first installation and verify the new immutable host reference.
    const context = requireContext(request.context)
    const version = await this.capabilities?.require(EvolutionRuntimeCapability).getCapabilityVersion({
      tenantId: context.tenantId, organizationId: context.organizationId, versionId: request.versionId
    })
    if (version?.targetId !== request.targetId || version.versionId !== request.versionId ||
        version.artifact.hash !== entity.artifactHash || version.artifact.uri !== artifactRef(entity).uri)
      throw new Error('Capability version does not reference this installed immutable Artifact')
  }

  async rollback(request: ReleaseProviderRequest): Promise<ReleaseProviderReceipt> {
    const scope = providerScope(requireContext(request.context))
    await this.requireArtifactHash(scope, request.targetId, request.artifactHash)
    return releaseReceipt(request, 'rollback', 'completed')
  }

  async findContent(scope: LifecycleScope, targetId: string, artifactHash: string) {
    const entity = await this.requireArtifactHash(scope, targetId, artifactHash)
    return bomEvolutionArtifactSchema.parse(entity.content)
  }

  private async baselineContent(targetId: string, scope: LifecycleScope): Promise<BomEvolutionArtifact> {
    if (targetId === 'bom.feature_binding') return this.featureBindingBaseline(scope)
    if (targetId === 'bom.normalization_policy') {
      return normalizationArtifactSchema.parse({
        kind: targetId,
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        booleanTrueAliases: ['true', 'yes', 'required', 'included', 'provided', '1', '是', '需要', '配置'],
        booleanFalseAliases: ['false', 'no', 'notrequired', 'none', '0', '否', '不需要', '无'],
        unitMappings: [
          { sourceUnit: 'w', targetUnit: 'kw', factor: 0.001 },
          { sourceUnit: 'mw', targetUnit: 'kw', factor: 1000 },
          { sourceUnit: 'kv', targetUnit: 'v', factor: 1000 },
          { sourceUnit: 'v', targetUnit: 'kv', factor: 0.001 }
        ],
        enumMatch: 'normalized_exact',
        unknownUnitPolicy: 'reject',
        riskLevel: 'high'
      })
    }
    if (targetId === 'bom.pbom_matching_policy') {
      return pbomMatchingArtifactSchema.parse({
        kind: targetId,
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        algorithmVersion: PBOM_EVOLUTION_ALGORITHM_VERSION,
        recommendationThreshold: 0.85,
        defaultFeatureWeight: 1,
        requiredMismatchPolicy: 'block',
        missingRequiredPolicy: 'block',
        developmentOverrideAllowed: false
      })
    }
    if (targetId === 'bom.ocr_routing_policy') {
      return ocrRoutingArtifactSchema.parse({
        kind: targetId,
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        mode: 'observation_only',
        capturedFields: ['routing_decision', 'model_version', 'document_fingerprint', 'human_feedback']
      })
    }
    throw new Error(`Unsupported BOM Evolution Target '${targetId}'`)
  }

  private async featureBindingBaseline(scope: LifecycleScope): Promise<FeatureBindingArtifact> {
    const versions = await this.dataSource.getRepository(SuperBomVersionEntity).find({
      where: scopedWhere<SuperBomVersionEntity>(scope, { status: 'published' }),
      order: { publishedAt: 'DESC', version: 'DESC' }
    })
    const latestByFamily = new Map<string, SuperBomVersionEntity>()
    for (const version of versions) if (!latestByFamily.has(version.familyId)) latestByFamily.set(version.familyId, version)
    const selected = [...latestByFamily.values()]
    return featureBindingArtifactSchema.parse({
      kind: 'bom.feature_binding',
      schemaVersion: ARTIFACT_SCHEMA_VERSION,
      bindings: selected.flatMap((version) => parseSuperBomModel(version.model).featureBindings.map((binding) => {
        const { evidenceIds: _evidenceIds, ...artifactBinding } = binding
        return {
          ...artifactBinding,
          productFamilyId: version.familyId,
          superBomVersionId: version.id,
          conflictPolicy: 'highest_priority'
        }
      })),
      generatedFrom: selected.map((version) => ({
        familyId: version.familyId,
        versionId: version.id,
        contentHash: version.contentHash ?? hashJson(version.model)
      }))
    })
  }

  private async saveImmutable(input: {
    scope: LifecycleScope
    targetId: string
    state: BomEvolutionArtifactState
    content: BomEvolutionArtifact
    manifest: JsonObject
    baseVersionId?: string
    proposalId?: string
    providerTraceId: string
  }): Promise<EvolutionArtifactRef> {
    const content = toJsonObject(bomEvolutionArtifactSchema.parse(input.content))
    const artifactHash = hashJson(content)
    const repository = this.dataSource.getRepository(BomEvolutionArtifactEntity)
    let entity = await repository.findOne({
      where: scopedWhere<BomEvolutionArtifactEntity>(input.scope, { targetId: input.targetId, artifactHash })
    })
    if (!entity) {
      entity = await repository.save(repository.create({
        ...scopedColumns(input.scope),
        targetId: input.targetId,
        state: input.state,
        schemaVersion: ARTIFACT_SCHEMA_VERSION,
        artifactHash,
        content,
        manifest: input.manifest,
        baseVersionId: input.baseVersionId,
        proposalId: input.proposalId,
        providerTraceId: input.providerTraceId
      }))
    }
    return artifactRef(entity)
  }

  private async requireArtifact(scope: LifecycleScope, ref: EvolutionArtifactRef) {
    const id = artifactId(ref.uri)
    const entity = await this.dataSource.getRepository(BomEvolutionArtifactEntity).findOne({
      where: scopedWhere<BomEvolutionArtifactEntity>(scope, { id })
    })
    if (!entity || entity.artifactHash !== ref.hash || hashJson(entity.content) !== ref.hash || entity.schemaVersion !== ref.schemaVersion) {
      throw new Error('Immutable BOM Evolution Artifact was not found or failed checksum verification')
    }
    return entity
  }

  private async requireArtifactHash(scope: LifecycleScope, targetId: string, artifactHash: string) {
    const entity = await this.dataSource.getRepository(BomEvolutionArtifactEntity).findOne({
      where: scopedWhere<BomEvolutionArtifactEntity>(scope, { targetId, artifactHash })
    })
    if (!entity || hashJson(entity.content) !== artifactHash) {
      throw new Error('BOM Evolution Artifact failed immutable hash verification')
    }
    return entity
  }
}

function providerScope(context: EvolutionProviderContext): LifecycleScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? undefined,
    userId: context.actor.actorId
  }
}

function requireContext(context?: EvolutionProviderContext): EvolutionProviderContext {
  if (!context) throw new Error('BOM Evolution Provider requires a tenant-scoped Provider context')
  return context
}

function artifactRef(entity: BomEvolutionArtifactEntity): EvolutionArtifactRef {
  return {
    uri: `bom-evolution://artifacts/${entity.id}`,
    hash: entity.artifactHash,
    schemaVersion: entity.schemaVersion,
    mediaType: 'application/json'
  }
}

function artifactId(uri: string) {
  const prefix = 'bom-evolution://artifacts/'
  if (!uri.startsWith(prefix)) throw new Error('Unsupported BOM Evolution Artifact URI')
  const id = uri.slice(prefix.length)
  if (!id) throw new Error('BOM Evolution Artifact URI is missing an identifier')
  return id
}

export function executeBomEvolutionArtifact(
  artifact: BomEvolutionArtifact,
  input: Record<string, string | number | boolean>
): Record<string, string | number | boolean> {
  if (artifact.kind === 'bom.feature_binding') {
    const sourceAttribute = `${input['sourceAttribute'] ?? ''}`
    const productFamilyId = `${input['productFamilyId'] ?? ''}`
    const normalized = normalizeToken(sourceAttribute)
    const match = artifact.bindings
      .filter((binding) => binding.active && (!productFamilyId || binding.productFamilyId === productFamilyId) && (!input['superBomVersionId'] || binding.superBomVersionId === input['superBomVersionId']) && (!input['sourceKind'] || binding.sourceKind === input['sourceKind']) && (!input['sourceCategoryCode'] || binding.sourceCategoryCode === input['sourceCategoryCode']))
      .sort((left, right) => left.priority - right.priority)
      .find((binding) => normalizeToken(binding.sourceAttributeCode) === normalized)
    return { featureKey: match?.featureKey ?? 'UNKNOWN', matched: Boolean(match) }
  }
  if (artifact.kind === 'bom.normalization_policy') {
    const rawValue = input['rawValue']
    const unit = (value: string) => value.trim().toLowerCase().replace('℃', '°c')
    const rawUnit = unit(`${input['rawUnit'] ?? ''}`)
    const targetUnit = unit(`${input['targetUnit'] ?? rawUnit}`)
    // New alias replay cases carry the real field type and enum options. Use the
    // production normalizer so a text code is never evaluated as a guessed number.
    if (input['valueType'] !== undefined) {
      const type = requirementFieldValueTypeSchema.safeParse(input['valueType'])
      if (!type.success) return { status: 'invalid', reason: 'unsupported_field_type' }
      try {
        const options: unknown = typeof input['optionsJson'] === 'string' ? JSON.parse(input['optionsJson']) : undefined
        if (options !== undefined && (!Array.isArray(options) || options.some(value => typeof value !== 'string'))) return { status: 'invalid', reason: 'invalid_enum_options' }
        const result = normalizeRequirementValue({ key: `${input['featureKey'] ?? ''}`, valueType: type.data,
          unit: typeof input['targetUnit'] === 'string' ? input['targetUnit'] : undefined,
          options: Array.isArray(options) ? options : undefined }, rawValue ?? null,
          typeof input['rawUnit'] === 'string' ? input['rawUnit'] : undefined, artifact)
        if (typeof result.value !== 'string' && typeof result.value !== 'number' && typeof result.value !== 'boolean') return { status: 'invalid', reason: 'scalar_replay_value_required' }
        return { normalizedValue: result.value, ...(result.unit ? { unit: result.unit } : {}) }
      } catch (error) { return { status: 'invalid', reason: error instanceof Error ? error.message : 'normalization_failed' } }
    }
    const valueAlias = artifact.valueAliases?.find(item => item.featureKey === input['featureKey'] && normalizeToken(item.alias) === normalizeToken(`${rawValue}`))
    if (valueAlias) return { status: 'invalid', reason: 'value_alias_replay_requires_field_type' }
    if (typeof rawValue === 'boolean') return { normalizedValue: rawValue }
    const token = normalizeToken(`${rawValue}`)
    if (artifact.booleanTrueAliases.some((alias) => normalizeToken(alias) === token)) return { normalizedValue: true }
    if (artifact.booleanFalseAliases.some((alias) => normalizeToken(alias) === token)) return { normalizedValue: false }
    const numeric = typeof rawValue === 'number' ? rawValue : Number(`${rawValue}`.match(/[-+]?\d+(?:\.\d+)?/)?.[0])
    if (Number.isFinite(numeric)) {
      const mapping = artifact.unitMappings.find((item) => unit(item.sourceUnit) === rawUnit && unit(item.targetUnit) === targetUnit)
      if (rawUnit && targetUnit && rawUnit !== targetUnit && !mapping) return { normalizedValue: numeric, unit: rawUnit, status: artifact.unknownUnitPolicy }
      return { normalizedValue: round(mapping ? numeric * mapping.factor : numeric), unit: targetUnit }
    }
    return { normalizedValue: `${rawValue}`.trim(), unit: targetUnit }
  }
  if (artifact.kind === 'bom.pbom_matching_policy') {
    const score = Number(input['score'] ?? 0)
    const eligible = input['eligible'] === true
    return {
      decision: !eligible ? 'rejected' : score >= artifact.recommendationThreshold ? 'recommended' : 'review',
      eligible,
      score
    }
  }
  return { mode: artifact.mode, captured: true }
}

function outputMatches(
  output: Record<string, string | number | boolean>,
  expected: Record<string, string | number | boolean>
) {
  return Object.entries(expected).every(([key, value]) => output[key] === value)
}

function bundleArtifactHash(bundle: ReplayCaseRequest['baselineBundle'], targetId: string) {
  const item = bundle.items.find((candidate) => candidate.targetId === targetId)
  if (!item) throw new Error(`Capability Bundle does not contain Target '${targetId}'`)
  return item.artifactHash
}

function normalizedManifest(content: BomEvolutionArtifact): Record<string, string | number | boolean | string[]> {
  if (content.kind === 'bom.feature_binding') return { kind: content.kind, schemaVersion: content.schemaVersion, bindingCount: content.bindings.length }
  if (content.kind === 'bom.normalization_policy') return { kind: content.kind, schemaVersion: content.schemaVersion, unitMappingCount: content.unitMappings.length, riskLevel: content.riskLevel }
  if (content.kind === 'bom.pbom_matching_policy') return { kind: content.kind, schemaVersion: content.schemaVersion, recommendationThreshold: content.recommendationThreshold, algorithmVersion: content.algorithmVersion }
  return { kind: content.kind, schemaVersion: content.schemaVersion, mode: content.mode }
}

function releaseReceipt(
  request: ReleaseProviderRequest,
  operation: ReleaseProviderReceipt['operation'],
  status: ReleaseProviderReceipt['status']
): ReleaseProviderReceipt {
  return {
    receiptId: createHash('sha256').update(`${request.idempotencyKey}:${operation}`).digest('hex'),
    versionId: request.versionId,
    operation,
    status,
    providerTraceId: request.context?.correlationId ?? request.idempotencyKey
  }
}

function hashJson(value: unknown) {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function normalizeToken(value: string) {
  return value.trim().toLowerCase().replace(/[\s_.\-/:()]+/g, '')
}

function round(value: number) {
  return Math.round(value * 10_000) / 10_000
}

function ruleChangeSummary(before: BomEvolutionArtifact, after: BomEvolutionArtifact): string {
  if (before.kind === 'bom.feature_binding' && after.kind === 'bom.feature_binding') {
    const changes = after.bindings.flatMap(item => {
      const prior = before.bindings.find(old => old.productFamilyId === item.productFamilyId && old.superBomVersionId === item.superBomVersionId && old.sourceKind === item.sourceKind && old.sourceCategoryCode === item.sourceCategoryCode && old.sourceAttributeCode === item.sourceAttributeCode)
      if (prior && stableJson(prior) === stableJson(item)) return []
      const display = (entry: typeof item) => `${entry.featureKey}；优先级 ${entry.priority}；${entry.active ? '启用' : '停用'}`
      return [`${item.sourceAttributeCode}（产品族 ${item.productFamilyId}，模型 ${item.superBomVersionId}）：${prior ? display(prior) : '未绑定'} → ${display(item)}`]
    })
    return changes.join('\n') || '绑定内容没有变化'
  }
  if (before.kind === 'bom.normalization_policy' && after.kind === 'bom.normalization_policy') {
    const rows = (policy: typeof before) => [
      ...policy.unitMappings.map(item => `${item.sourceUnit} → ${item.targetUnit} × ${item.factor}`),
      ...policy.booleanTrueAliases.map(alias => `${alias} → 是`), ...policy.booleanFalseAliases.map(alias => `${alias} → 否`),
      ...(policy.valueAliases ?? []).map(item => `${item.featureKey}：${item.alias} → ${item.value}`)]
    const previous = rows(before), next = rows(after)
    return `组织范围标准化变更。停用或替换：${previous.filter(row => !next.includes(row)).join('；') || '无'}。新增或修改后：${next.filter(row => !previous.includes(row)).join('；') || '无'}。历史冻结结果不变。`
  }
  return `Validated ${after.kind} candidate`
}
