import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type {
  KnowledgebaseApi,
  KnowledgebaseDocument,
  KnowledgebaseSearchInput
} from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'crypto'
import { Repository } from 'typeorm'
import { expandedCandidateCount, resolveRecallProviders, resolveRetrievalProvider } from './bom-match-recall.helpers'
import { BomDocumentIntakeConfigService } from './bom-document-intake-config.service'
import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import type {
  BomCandidateMergeTrace,
  BomCandidateScoreBreakdown,
  BomDocumentScope,
  BomKnowledgebaseRetrievalMode,
  BomMatchEvidence,
  BomMatchScoreAnalysis,
  BomMatchTrace,
  BomMatchRetrievalProvider,
  BomMaterialMasterKnowledgebaseIndexResult,
  BomMaterialMasterStandardResolutionTrace,
  BomProviderRecallTrace,
  BomRecallProviderName,
  BomTechnicalNoticeMaterialMatchCandidate,
  BomTechnicalNoticeMaterialMatchStatus,
  MatchBomTechnicalNoticeMaterialsInput,
  ReindexBomMaterialMastersToKnowledgebaseInput
} from './types'
import { BomMaterialMaster, BomTechnicalNoticeChangeLine } from './entities'
import type { BomDocumentIntakeMaterialMatchingConfig, BomDocumentIntakePluginConfig } from './bom-document-intake.config'
import { resolveBomDocumentIntakePluginConfig } from './bom-document-intake.config'
import {
  BOM_DOCUMENT_INTAKE_APP_KEY,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_MATERIAL_MASTER_DOCUMENT_TYPE
} from './constants'
import type { IPluginConfigResolver } from '@xpert-ai/plugin-sdk'

const PLUGIN_CONFIG_RESOLVER_TOKEN = 'XPERT_PLUGIN_CONFIG_RESOLVER'
const MATERIAL_KB_DOCUMENT_TYPE = BOM_MATERIAL_MASTER_DOCUMENT_TYPE
const MATERIAL_KB_INDEX_VERSION = 1

type InternalCandidate = Omit<BomTechnicalNoticeMaterialMatchCandidate, 'rank'>

type MatchRuntime = {
  runId: string
  scope: BomDocumentScope
  config: BomDocumentIntakeMaterialMatchingConfig
  requestedRetrievalProvider: Exclude<BomMatchRetrievalProvider, 'ontology'>
  retrievalProvider: Exclude<BomMatchRetrievalProvider, 'ontology'>
  recallProviders: BomRecallProviderName[]
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode
  retrievalMode?: BomKnowledgebaseRetrievalMode
  knowledgebaseIds: string[]
  topK: number
  scoreThreshold?: number
  warnings: string[]
}

type KnowledgebaseIndexRuntime = {
  knowledgebase?: KnowledgebaseApi
  xpertId?: string | null
  agentKey?: string | null
  knowledgebaseIds?: string[]
  executionId?: string
  threadId?: string
}

type MatchLineRuntime = MatchRuntime & {
  knowledgebase?: KnowledgebaseApi
}

@Injectable()
export class BomTechnicalNoticeMaterialMatcherService {
  constructor(
    @InjectRepository(BomMaterialMaster)
    private readonly materialMasterRepository: Repository<BomMaterialMaster>,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver,
    @Optional()
    private readonly configService?: BomDocumentIntakeConfigService,
    @Optional()
    private readonly materialGovernanceService?: BomMaterialMasterGovernanceService
  ) {}

  async buildRuntime(
    scope: BomDocumentScope,
    input: MatchBomTechnicalNoticeMaterialsInput,
    platform: { knowledgebase?: KnowledgebaseApi } = {}
  ): Promise<MatchRuntime> {
    const resolved = await this.resolvePluginConfig(scope)
    const config = resolved.materialMatching
    const requestedRetrievalProvider = (input.retrievalProvider ?? config.defaultRetrievalProvider) as Exclude<
      BomMatchRetrievalProvider,
      'ontology'
    >
    const requestedRetrievalMode = input.retrievalMode ?? config.defaultRetrievalMode
    const topK = clampInteger(input.topK ?? config.defaultTopK, 1, config.maxTopK, config.defaultTopK)
    const scoreThreshold = normalizeOptionalScore(input.scoreThreshold)
    const knowledgebaseIds = uniqueTokens(input.knowledgebaseIds ?? [])
    const warnings: string[] = []
    const recallProviders = resolveRecallProviders(
      requestedRetrievalProvider,
      knowledgebaseIds,
      Boolean(platform.knowledgebase),
      false,
      warnings
    ).filter((provider) => provider !== 'ontology') as BomRecallProviderName[]
    let retrievalProvider = resolveRetrievalProvider(recallProviders)
    if (retrievalProvider === 'ontology') {
      retrievalProvider = 'internal'
    }
    if (requestedRetrievalProvider === 'multi') {
      warnings.push('ontology recall not enabled yet')
    }
    const retrievalMode =
      recallProviders.includes('knowledgebase') && knowledgebaseIds.length && platform.knowledgebase
        ? requestedRetrievalMode
        : undefined
    return {
      runId: randomUUID(),
      scope,
      config,
      requestedRetrievalProvider,
      retrievalProvider: retrievalProvider as Exclude<BomMatchRetrievalProvider, 'ontology'>,
      recallProviders,
      requestedRetrievalMode,
      retrievalMode,
      knowledgebaseIds,
      topK,
      scoreThreshold,
      warnings
    }
  }

  async matchLine(
    line: BomTechnicalNoticeChangeLine,
    runtime: MatchLineRuntime
  ): Promise<{
    matchStatus: BomTechnicalNoticeMaterialMatchStatus
    matchedMaterialMasterId?: string
    matchScore?: number
    matchRationale?: string
    matchCandidates: BomTechnicalNoticeMaterialMatchCandidate[]
    matchTrace?: BomMatchTrace
    executedAt: Date
  }> {
    const executedAt = new Date()
    if (line.operationType === 'delete') {
      return {
        matchStatus: 'not_required',
        matchRationale: 'Delete operation does not require a target material match.',
        matchCandidates: [],
        matchTrace: undefined,
        executedAt
      }
    }

    const traceProviders: BomProviderRecallTrace[] = []
    const recallResults: InternalCandidate[] = []
    const query = buildTargetQuery(line)
    const mappedCandidate = await this.resolveMappedStandardCandidate(line, runtime)
    if (mappedCandidate) {
      const trace: BomMatchTrace = {
        runId: runtime.runId,
        lineNo: String(line.lineNo ?? ''),
        requestedRetrievalProvider: runtime.requestedRetrievalProvider,
        retrievalProvider: runtime.retrievalProvider,
        recallProviders: runtime.recallProviders,
        knowledgebaseIds: runtime.knowledgebaseIds,
        requestedRetrievalMode: runtime.requestedRetrievalMode,
        retrievalMode: runtime.retrievalMode,
        topK: runtime.topK,
        scoreThreshold: runtime.scoreThreshold,
        providers: [
          {
            provider: 'internal',
            requested: true,
            query,
            k: 1,
            recalledCount: 1,
            candidateCount: 1,
            warnings: ['material master merge mapping hit']
          }
        ],
        merges: [],
        selectedCandidateKey: mappedCandidate.candidateKey,
        recommendedCandidateKey: mappedCandidate.candidateKey,
        standardMaterialResolution: buildStandardResolutionTrace(mappedCandidate),
        finalDecision: 'auto_recommended',
        warnings: [...runtime.warnings]
      }
      return {
        matchStatus: 'matched',
        matchedMaterialMasterId: mappedCandidate.materialMasterId,
        matchScore: mappedCandidate.score,
        matchRationale: mappedCandidate.reason,
        matchCandidates: [{ ...mappedCandidate, rank: 1 }],
        matchTrace: trace,
        executedAt
      }
    }

    if (runtime.recallProviders.includes('internal')) {
      const internal = await this.recallInternal(line, runtime)
      traceProviders.push(internal.trace)
      recallResults.push(...internal.candidates)
    }
    if (runtime.recallProviders.includes('knowledgebase')) {
      const knowledgebase = await this.recallKnowledgebase(line, query, runtime)
      traceProviders.push(knowledgebase.trace)
      recallResults.push(...knowledgebase.candidates)
    }

    const merges: BomCandidateMergeTrace[] = []
    const merged = (await this.hydrateStandardMaterialCandidates(this.mergeCandidates(recallResults, runtime.config, merges), runtime))
      .filter((candidate) => runtime.scoreThreshold == null || candidate.score >= runtime.scoreThreshold)
      .sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score
        }
        return right.confidence - left.confidence
      })
      .slice(0, runtime.topK)
      .map((candidate, index) => ({
        ...candidate,
        rank: index + 1
      }))

    const best = merged[0]
    const second = merged[1]
    const matchStatus = chooseMatchStatus(best, second, runtime.config)
    const recommended = matchStatus === 'matched' ? best : undefined
    const matchTrace: BomMatchTrace = {
      runId: runtime.runId,
      lineNo: String(line.lineNo ?? ''),
      requestedRetrievalProvider: runtime.requestedRetrievalProvider,
      retrievalProvider: runtime.retrievalProvider,
      recallProviders: runtime.recallProviders,
      knowledgebaseIds: runtime.knowledgebaseIds,
      requestedRetrievalMode: runtime.requestedRetrievalMode,
      retrievalMode: runtime.retrievalMode,
      topK: runtime.topK,
      scoreThreshold: runtime.scoreThreshold,
      providers: traceProviders,
      merges,
      selectedCandidateKey: recommended?.candidateKey,
      recommendedCandidateKey: recommended?.candidateKey,
      standardMaterialResolution: recommended ? buildStandardResolutionTrace(recommended) : undefined,
      finalDecision:
        matchStatus === 'matched'
          ? 'auto_recommended'
          : matchStatus === 'ambiguous'
            ? 'needs_review'
            : 'no_recommendation',
      warnings: [...runtime.warnings]
    }

    return {
      matchStatus,
      matchedMaterialMasterId: recommended?.materialMasterId,
      matchScore: best?.score,
      matchRationale: best?.reason,
      matchCandidates: merged,
      matchTrace,
      executedAt
    }
  }

  async reindexMaterialMastersToKnowledgebase(
    input: ReindexBomMaterialMastersToKnowledgebaseInput,
    scope: BomDocumentScope,
    platform: KnowledgebaseIndexRuntime
  ): Promise<BomMaterialMasterKnowledgebaseIndexResult[]> {
    const xpertId = normalizeOptionalString(platform.xpertId ?? undefined) ?? scope.assistantId ?? undefined
    const agentKey = normalizeOptionalString(platform.agentKey ?? undefined)
    if (!xpertId || !agentKey) {
      throw new BadRequestException('xpertId and agentKey are required to index material masters into a knowledgebase')
    }
    if (!platform.knowledgebase) {
      throw new BadRequestException('knowledgebase runtime capability is not available')
    }
    const targetKnowledgebaseIds = uniqueTokens(input.knowledgebaseIds ?? platform.knowledgebaseIds ?? [])
    if (!targetKnowledgebaseIds.length) {
      throw new BadRequestException('knowledgebaseIds is required')
    }
    const materials = await this.materialMasterRepository.find({
      where: {
        tenantId: scope.tenantId,
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        status: 'active'
      },
      order: {
        updatedAt: 'DESC',
        materialNo: 'ASC'
      },
      take: 2000
    })

    const results: BomMaterialMasterKnowledgebaseIndexResult[] = []
    for (const knowledgebaseId of targetKnowledgebaseIds) {
      let deletedChunkCount = 0
      let chunkCount = 0
      let createdCount = 0
      let skippedCount = 0
      const warnings: string[] = []
      for (const material of materials) {
        const materialId = normalizeOptionalString(material.id)
        if (!materialId) {
          continue
        }
        const cleanup = await platform.knowledgebase.deleteChunks({
          xpertId,
          agentKey,
          knowledgebaseIds: [knowledgebaseId],
          knowledgebaseId,
          writeKeyPrefix: buildMaterialKnowledgebaseWriteKeyPrefix(materialId)
        })
        deletedChunkCount += cleanup?.deletedCount ?? 0
        chunkCount += 1
        const result = await platform.knowledgebase.writeChunk({
          xpertId,
          agentKey,
          knowledgebaseIds: [knowledgebaseId],
          knowledgebaseId,
          title: buildMaterialKnowledgebaseTitle(material),
          text: buildMaterialKnowledgebaseText(material),
          metadata: buildMaterialKnowledgebaseMetadata(material),
          writeKey: `${buildMaterialKnowledgebaseWriteKeyPrefix(materialId)}canonical`,
          executionId: platform.executionId,
          threadId: platform.threadId
        })
        if (result?.status === 'skipped') {
          skippedCount += 1
        } else {
          createdCount += 1
        }
      }
      if (!materials.length) {
        warnings.push('No active material masters matched the current tenant and organization scope.')
      }
      results.push({
        knowledgebaseId,
        indexedMaterialCount: materials.length,
        chunkCount,
        createdCount,
        skippedCount,
        deletedChunkCount,
        warnings
      })
    }
    return results
  }

  private async recallInternal(
    line: BomTechnicalNoticeChangeLine,
    runtime: MatchLineRuntime
  ): Promise<{ candidates: InternalCandidate[]; trace: BomProviderRecallTrace }> {
    const query = buildTargetQuery(line)
    const tokens = tokenize(query)
    const searchK = expandedCandidateCount(runtime.topK, runtime.config)
    const materials = await this.materialMasterRepository.find({
      where: {
        tenantId: runtime.scope.tenantId,
        ...(runtime.scope.organizationId ? { organizationId: runtime.scope.organizationId } : {}),
        status: 'active'
      },
      order: {
        updatedAt: 'DESC',
        materialNo: 'ASC'
      },
      take: 2000
    })
    const candidates = materials
      .map((material) => scoreMaterialCandidate(material, line, tokens, runtime.config))
      .filter((candidate) => candidate.score > 0)
      .sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score
        }
        return right.confidence - left.confidence
      })
      .slice(0, searchK)
    return {
      candidates,
      trace: {
        provider: 'internal',
        requested: runtime.recallProviders.includes('internal'),
        query,
        k: searchK,
        scoreThreshold: runtime.scoreThreshold,
        recalledCount: candidates.length,
        candidateCount: candidates.length
      }
    }
  }

  private async resolveMappedStandardCandidate(
    line: BomTechnicalNoticeChangeLine,
    runtime: MatchLineRuntime
  ): Promise<InternalCandidate | undefined> {
    const materialNo = normalizeOptionalString(line.targetMaterialNo)
    if (!materialNo || !this.materialGovernanceService) {
      return undefined
    }
    const resolution = await this.materialGovernanceService.resolveStandardMaterial(
      runtime.scope,
      {
        materialNo
      }
    )
    const standard = resolution.standardMaterial
    if (!standard?.id || resolution.resolution.method === 'none') {
      return undefined
    }
    const standardId = standard.id
    const source = resolution.material
    return {
      candidateKey: `material:${standardId}`,
      provider: 'internal',
      providers: ['internal'],
      materialMasterId: standardId,
      materialNo: standard.materialNo,
      materialName: standard.materialName,
      specification: standard.specification,
      category: standard.category,
      unit: standard.unit,
      standardMaterialMasterId: standardId,
      standardMaterialNo: standard.materialNo,
      standardMaterialName: standard.materialName,
      sourceMaterialMasterId: source?.id,
      sourceMaterialNo: source?.materialNo,
      sourceMaterialName: source?.materialName,
      mergeRelationType: resolution.resolution.relationType,
      standardResolutionMethod: resolution.resolution.method,
      score: 1,
      confidence: 1,
      reason: `Resolved by material master merge mapping: ${source?.materialNo ?? materialNo} -> ${standard.materialNo ?? standard.id}.`,
      evidence: [
        {
          field: 'materialNo',
          label: '标准物料归并',
          contractValue: materialNo,
          bomValue: standard.materialNo,
          source: 'material_master_merge_mapping',
          text: resolution.mapping?.id
        }
      ],
      retrievalScores: {
        internal: 1
      },
      scoreBreakdown: buildScoreBreakdown(1),
      scoreAnalysis: buildScoreAnalysis(1, 1)
    }
  }

  private async hydrateStandardMaterialCandidates(
    candidates: InternalCandidate[],
    runtime: MatchLineRuntime
  ): Promise<InternalCandidate[]> {
    if (!this.materialGovernanceService || !candidates.length) {
      return candidates
    }
    const hydrated: InternalCandidate[] = []
    for (const candidate of candidates) {
      const resolution = await this.materialGovernanceService.resolveStandardMaterial(runtime.scope, {
        materialMasterId: candidate.materialMasterId
      })
      const standard = resolution.standardMaterial
      if (!standard?.id || resolution.resolution.method === 'none') {
        hydrated.push(candidate)
        continue
      }
      const standardId = standard.id
      const source = resolution.material
      hydrated.push({
        ...candidate,
        candidateKey: `material:${standardId}`,
        materialMasterId: standardId,
        materialNo: standard.materialNo,
        materialName: standard.materialName,
        specification: standard.specification ?? candidate.specification,
        category: standard.category ?? candidate.category,
        unit: standard.unit ?? candidate.unit,
        standardMaterialMasterId: standardId,
        standardMaterialNo: standard.materialNo,
        standardMaterialName: standard.materialName,
        sourceMaterialMasterId: source?.id,
        sourceMaterialNo: source?.materialNo,
        sourceMaterialName: source?.materialName,
        mergeRelationType: resolution.resolution.relationType,
        standardResolutionMethod: resolution.resolution.method,
        reason:
          resolution.resolution.method === 'material_master_merge_mapping'
            ? [candidate.reason, `resolved standard material ${source?.materialNo ?? ''} -> ${standard.materialNo ?? standard.id}`]
                .filter(Boolean)
                .join('; ')
            : candidate.reason
      })
    }
    return this.mergeCandidates(hydrated, runtime.config, [])
  }

  private async recallKnowledgebase(
    line: BomTechnicalNoticeChangeLine,
    query: string,
    runtime: MatchLineRuntime
  ): Promise<{ candidates: InternalCandidate[]; trace: BomProviderRecallTrace }> {
    const searchK = expandedCandidateCount(runtime.topK, runtime.config)
    const baseTrace: BomProviderRecallTrace = {
      provider: 'knowledgebase',
      requested: runtime.recallProviders.includes('knowledgebase'),
      query,
      filter: {
        documentType: MATERIAL_KB_DOCUMENT_TYPE
      },
      k: searchK,
      scoreThreshold:
        runtime.scoreThreshold == null
          ? undefined
          : Math.max(0, runtime.scoreThreshold - runtime.config.recall.knowledgebaseThresholdPadding),
      requestedRetrievalMode: runtime.requestedRetrievalMode,
      retrievalMode: runtime.retrievalMode,
      recalledCount: 0,
      candidateCount: 0,
      documents: []
    }
    if (!runtime.knowledgebase || !runtime.knowledgebaseIds.length) {
      return {
        candidates: [],
        trace: {
          ...baseTrace,
          skipped: true,
          skipReason: 'No knowledgebase ids were provided.'
        }
      }
    }
    try {
      const input: KnowledgebaseSearchInput = {
        tenantId: runtime.scope.tenantId,
        organizationId: runtime.scope.organizationId ?? undefined,
        knowledgebaseIds: runtime.knowledgebaseIds,
        query,
        k: searchK,
        score: baseTrace.scoreThreshold,
        filter: {
          documentType: MATERIAL_KB_DOCUMENT_TYPE
        },
        source: `${BOM_DOCUMENT_INTAKE_APP_KEY}:technical-notice-material-match`,
        requestId: runtime.runId
      }
      if (runtime.retrievalMode) {
        input.retrieval = {
          mode: runtime.retrievalMode
        }
      }
      const docs = (await runtime.knowledgebase.search(input)) ?? []
      const candidates: InternalCandidate[] = []
      for (const [index, doc] of docs.entries()) {
        const metadata = doc.metadata ?? {}
        const materialMasterId = readMetadataString(metadata, ['materialMasterId'])
        if (!materialMasterId) {
          continue
        }
        const material = await this.materialMasterRepository.findOne({
          where: {
            id: materialMasterId,
            tenantId: runtime.scope.tenantId,
            ...(runtime.scope.organizationId ? { organizationId: runtime.scope.organizationId } : {})
          }
        })
        if (!material) {
          continue
        }
        const internal = scoreMaterialCandidate(material, line, tokenize(query), runtime.config)
        const score = clamp(Math.max(internal.score, normalizeKnowledgebaseScore(metadata, index)), 0, 1)
        const confidence = clamp(Math.max(internal.confidence, score), 0, 1)
        candidates.push({
          ...internal,
          provider: 'knowledgebase',
          providers: ['knowledgebase'],
          score: roundScore(score),
          confidence: roundScore(confidence),
          retrievalScores: {
            ...(internal.retrievalScores ?? {}),
            knowledgebase: roundScore(normalizeKnowledgebaseScore(metadata, index))
          },
          evidence: uniqueEvidence([
            ...(internal.evidence ?? []),
            {
              label: '知识库召回',
              source: 'knowledgebase',
              text: summarizeText(doc.pageContent, 180),
              bomValue: material.materialNo ?? material.materialName
            }
          ]),
          reason:
            internal.reason ||
            `Knowledgebase hit #${index + 1} mapped back to material master ${material.materialNo || material.id}.`
        })
      }
      return {
        candidates,
        trace: {
          ...baseTrace,
          recalledCount: docs.length,
          candidateCount: candidates.length,
          documents: docs.map((doc, index) => toKnowledgebaseDocumentTrace(doc, index))
        }
      }
    } catch (error) {
      const warning = `knowledgebase recall failed: ${error instanceof Error ? error.message : String(error)}`
      return {
        candidates: [],
        trace: {
          ...baseTrace,
          warnings: [warning]
        }
      }
    }
  }

  private mergeCandidates(
    candidates: InternalCandidate[],
    config: BomDocumentIntakeMaterialMatchingConfig,
    merges: BomCandidateMergeTrace[]
  ) {
    const byMaterialId = new Map<string, InternalCandidate>()
    for (const candidate of candidates) {
      const key = candidate.materialMasterId
      const existing = byMaterialId.get(key)
      if (!existing) {
        byMaterialId.set(key, normalizeCandidateProviders(candidate))
        merges.push({
          candidateKey: candidate.candidateKey,
          dedupeKey: key,
          providers: candidate.providers ?? [],
          providerScores: candidate.retrievalScores,
          selectedProvider: candidate.provider,
          finalScore: roundScore(candidate.score),
          finalConfidence: roundScore(candidate.confidence),
          mergeBonus: 0,
          reason: 'first candidate for this material master'
        })
        continue
      }
      const providers = uniqueTokens([
        ...(existing.providers ?? []),
        ...(candidate.providers ?? []),
        existing.provider,
        candidate.provider
      ]) as BomRecallProviderName[]
      const mergeBonus =
        providers.length >= 3 ? config.merge.threeProviderBonus : providers.length > 1 ? config.merge.twoProviderBonus : 0
      const mergedScore = clamp(Math.max(existing.score, candidate.score) + mergeBonus, 0, 1)
      const mergedConfidence = clamp(Math.max(existing.confidence, candidate.confidence) + mergeBonus / 2, 0, 1)
      const best = candidate.score > existing.score ? candidate : existing
      byMaterialId.set(key, {
        ...best,
        provider: providers[0],
        providers,
        score: roundScore(mergedScore),
        confidence: roundScore(mergedConfidence),
        evidence: uniqueEvidence([...(existing.evidence ?? []), ...(candidate.evidence ?? [])]),
        retrievalScores: {
          ...(existing.retrievalScores ?? {}),
          ...(candidate.retrievalScores ?? {})
        }
      })
      merges.push({
        candidateKey: best.candidateKey,
        dedupeKey: key,
        providers,
        providerScores: {
          ...(existing.retrievalScores ?? {}),
          ...(candidate.retrievalScores ?? {})
        },
        selectedProvider: best.provider,
        existingCandidateKey: existing.candidateKey,
        incomingCandidateKey: candidate.candidateKey,
        beforeScore: roundScore(existing.score),
        incomingScore: roundScore(candidate.score),
        finalScore: roundScore(mergedScore),
        finalConfidence: roundScore(mergedConfidence),
        mergeBonus: roundScore(mergeBonus),
        reason: mergeBonus > 0 ? `merged duplicate material master from ${providers.join(', ')}` : 'merged duplicate candidate'
      })
    }
    return [...byMaterialId.values()]
  }

  private async resolvePluginConfig(scope: BomDocumentScope) {
    const pluginConfig =
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(BOM_DOCUMENT_INTAKE_PLUGIN_NAME, {
        organizationId: scope.organizationId ?? undefined,
        defaults: {}
      }) ?? {}
    const overrideConfig = await this.configService?.getPluginConfigOverride(scope)
    return resolveBomDocumentIntakePluginConfig({
      ...pluginConfig,
      ...overrideConfig,
      matching: overrideConfig?.matching ?? pluginConfig.matching,
      materialMatching: overrideConfig?.materialMatching ?? pluginConfig.materialMatching
    })
  }
}

function scoreMaterialCandidate(
  material: BomMaterialMaster,
  line: BomTechnicalNoticeChangeLine,
  tokens: string[],
  config: BomDocumentIntakeMaterialMatchingConfig
): InternalCandidate {
  const queryNo = normalizeToken(line.targetMaterialNo)
  const queryName = normalizeToken(line.targetMaterialName)
  const querySpec = normalizeToken(line.targetMaterialSpec)
  const materialNo = normalizeToken(material.materialNo)
  const materialName = normalizeToken(material.materialName)
  const specification = normalizeToken(material.specification)
  const aliases = (material.aliases ?? []).map(normalizeToken).filter(Boolean)
  const keywords = (material.keywords ?? []).map(normalizeToken).filter(Boolean)
  const category = normalizeToken(material.category)
  const unit = normalizeToken(material.unit)
  const description = normalizeToken(
    [material.description, ...(material.characteristics ?? []).flatMap((item) => [item.key, item.label, item.value, item.category])]
      .filter(Boolean)
      .join(' ')
  )

  let score = 0
  const evidence: BomMatchEvidence[] = []
  const reasons: string[] = []

  if (queryNo && materialNo) {
    if (queryNo === materialNo) {
      score += config.fieldWeights.materialNo
      reasons.push('exact material number match')
      evidence.push({
        field: 'materialNo',
        label: '物料号',
        contractValue: line.targetMaterialNo,
        bomValue: material.materialNo,
        source: 'internal'
      })
    } else if (materialNo.includes(queryNo) || queryNo.includes(materialNo)) {
      score += config.fieldWeights.materialNo * 0.78
      reasons.push('partial material number match')
    }
  }

  if (queryName && materialName) {
    const ratio = tokenCoverage(queryName, materialName)
    if (ratio > 0) {
      score += config.fieldWeights.materialName * ratio
      reasons.push('material name overlap')
      evidence.push({
        field: 'materialName',
        label: '物料名称',
        contractValue: line.targetMaterialName,
        bomValue: material.materialName,
        source: 'internal'
      })
    }
  }

  if (querySpec && specification) {
    const ratio = tokenCoverage(querySpec, specification)
    if (ratio > 0) {
      score += config.fieldWeights.specification * ratio
      reasons.push('specification overlap')
    }
  }

  if (queryName && aliases.length) {
    const aliasMatch = aliases.find((alias) => alias === queryName || alias.includes(queryName) || queryName.includes(alias))
    if (aliasMatch) {
      score += config.fieldWeights.aliases
      reasons.push('alias match')
    }
  }

  if (tokens.length && keywords.length) {
    const matched = tokens.filter((token) => keywords.some((keyword) => keyword.includes(token)))
    if (matched.length) {
      score += config.fieldWeights.keywords * (matched.length / tokens.length)
      reasons.push(`keyword match: ${matched.join(', ')}`)
    }
  }

  if (tokens.length && category) {
    const matched = tokens.some((token) => category.includes(token))
    if (matched) {
      score += config.fieldWeights.category
      reasons.push('category overlap')
    }
  }

  if (tokens.length && unit) {
    const matched = tokens.some((token) => unit.includes(token))
    if (matched) {
      score += config.fieldWeights.unit
      reasons.push('unit overlap')
    }
  }

  if (tokens.length && description) {
    const matchedCount = tokens.filter((token) => description.includes(token)).length
    if (matchedCount) {
      score += config.fieldWeights.description * (matchedCount / tokens.length)
      reasons.push('description overlap')
    }
  }

  const normalizedScore = clamp(score, 0, 1)
  const confidence = clamp(
    normalizedScore >= config.confidence.autoRecommendThreshold
      ? normalizedScore
      : normalizedScore >= config.confidence.reviewThreshold
        ? normalizedScore * 0.92
        : normalizedScore * 0.84,
    0,
    1
  )

  return {
    candidateKey: `material:${material.id ?? ''}`,
    provider: 'internal',
    providers: ['internal'],
    materialMasterId: material.id ?? '',
    materialNo: material.materialNo,
    materialName: material.materialName,
    specification: material.specification,
    category: material.category,
    unit: material.unit,
    score: roundScore(normalizedScore),
    confidence: roundScore(confidence),
    reason: reasons.join('; ') || undefined,
    evidence,
    retrievalScores: {
      internal: roundScore(normalizedScore)
    },
    scoreBreakdown: buildScoreBreakdown(normalizedScore),
    scoreAnalysis: buildScoreAnalysis(normalizedScore, confidence)
  }
}

function buildScoreBreakdown(score: number): BomCandidateScoreBreakdown {
  return {
    baseScore: roundScore(score),
    componentScore: 0,
    featureCoverage: roundScore(score),
    retrievalScore: roundScore(score),
    statusBonus: 0,
    penalty: 0,
    finalSimilarity: roundScore(score)
  }
}

function buildScoreAnalysis(score: number, confidence: number): BomMatchScoreAnalysis {
  return {
    similarity: {
      label: 'Material similarity',
      expression: 'field_weighted_score',
      value: roundScore(score),
      terms: [
        {
          key: 'weighted_score',
          label: 'Weighted field score',
          value: roundScore(score),
          contribution: roundScore(score)
        }
      ]
    },
    confidence: {
      label: 'Material confidence',
      expression: 'similarity_adjusted',
      value: roundScore(confidence),
      terms: [
        {
          key: 'confidence',
          label: 'Confidence',
          value: roundScore(confidence),
          contribution: roundScore(confidence)
        }
      ]
    }
  }
}

function buildStandardResolutionTrace(
  candidate: Pick<
    BomTechnicalNoticeMaterialMatchCandidate,
    | 'standardResolutionMethod'
    | 'sourceMaterialMasterId'
    | 'sourceMaterialNo'
    | 'standardMaterialMasterId'
    | 'standardMaterialNo'
  >
): BomMaterialMasterStandardResolutionTrace | undefined {
  if (!candidate.standardResolutionMethod || candidate.standardResolutionMethod === 'none') {
    return undefined
  }
  return {
    method: candidate.standardResolutionMethod,
    sourceMaterialMasterId: candidate.sourceMaterialMasterId,
    sourceMaterialNo: candidate.sourceMaterialNo,
    standardMaterialMasterId: candidate.standardMaterialMasterId,
    standardMaterialNo: candidate.standardMaterialNo
  }
}

function chooseMatchStatus(
  best: BomTechnicalNoticeMaterialMatchCandidate | undefined,
  second: BomTechnicalNoticeMaterialMatchCandidate | undefined,
  config: BomDocumentIntakeMaterialMatchingConfig
): BomTechnicalNoticeMaterialMatchStatus {
  if (!best || best.score <= 0) {
    return 'unmatched'
  }
  if (
    best.confidence >= config.confidence.autoRecommendThreshold &&
    (!second || best.score - second.score >= 0.08)
  ) {
    return 'matched'
  }
  return 'ambiguous'
}

function buildTargetQuery(line: BomTechnicalNoticeChangeLine) {
  return [line.targetMaterialNo, line.targetMaterialName, line.targetMaterialSpec, line.bomSection, line.componentContext]
    .filter(Boolean)
    .join(' ')
}

function buildMaterialKnowledgebaseTitle(material: BomMaterialMaster) {
  return [material.materialNo, material.materialName, material.specification].filter(Boolean).join(' / ') || material.id || 'material'
}

function buildMaterialKnowledgebaseText(material: BomMaterialMaster) {
  return [
    `物料号: ${material.materialNo ?? '-'}`,
    `名称: ${material.materialName ?? '-'}`,
    `规格: ${material.specification ?? '-'}`,
    `分类: ${material.category ?? '-'}`,
    `单位: ${material.unit ?? '-'}`,
    `标准物料: ${material.isStandard ? '是' : '否'}`,
    `别名: ${(material.aliases ?? []).join(' / ') || '-'}`,
    `关键词: ${(material.keywords ?? []).join(' / ') || '-'}`,
    `特性: ${formatMaterialCharacteristics(material.characteristics)}`,
    `说明: ${material.description ?? '-'}`,
    `来源备注: ${material.sourceNote ?? '-'}`
  ].join('\n')
}

function buildMaterialKnowledgebaseMetadata(material: BomMaterialMaster) {
  return {
    documentType: MATERIAL_KB_DOCUMENT_TYPE,
    indexVersion: MATERIAL_KB_INDEX_VERSION,
    source: 'local-material-master',
    materialMasterId: material.id ?? null,
    materialNo: material.materialNo ?? null,
    materialName: material.materialName ?? null,
    specification: material.specification ?? null,
    category: material.category ?? null,
    unit: material.unit ?? null,
    status: material.status ?? null,
    isStandard: material.isStandard === true,
    characteristicKeys: (material.characteristics ?? []).map((item) => item.key).filter(Boolean)
  }
}

function formatMaterialCharacteristics(
  characteristics: BomMaterialMaster['characteristics']
) {
  const rows = (characteristics ?? [])
    .map((item) => [item.label ?? item.key, item.value, item.unit].filter(Boolean).join('='))
    .filter(Boolean)
  return rows.length ? rows.join(' / ') : '-'
}

function buildMaterialKnowledgebaseWriteKeyPrefix(materialId: string) {
  return `${BOM_MATERIAL_MASTER_DOCUMENT_TYPE}:v1:${materialId}:`
}

function toKnowledgebaseDocumentTrace(doc: KnowledgebaseDocument, index: number) {
  const metadata = doc.metadata ?? {}
  const materialMasterId = readMetadataString(metadata, ['materialMasterId'])
  const mappingStatus: 'local_profile' | 'skipped' = materialMasterId ? 'local_profile' : 'skipped'
  return {
    rank: index + 1,
    score: normalizeKnowledgebaseScore(metadata, index),
    title: readMetadataString(metadata, ['title', 'materialNo', 'materialName']),
    rootId: materialMasterId,
    itemNumber: readMetadataString(metadata, ['materialNo']),
    version: undefined,
    productCode: undefined,
    chunkType: 'canonical',
    componentGroup: undefined,
    contentPreview: summarizeText(doc.pageContent, 220),
    metadata: {
      documentType: readMetadataString(metadata, ['documentType']) ?? null,
      materialMasterId: readMetadataString(metadata, ['materialMasterId']) ?? null,
      materialNo: readMetadataString(metadata, ['materialNo']) ?? null,
      materialName: readMetadataString(metadata, ['materialName']) ?? null,
      specification: readMetadataString(metadata, ['specification']) ?? null,
      category: readMetadataString(metadata, ['category']) ?? null,
      unit: readMetadataString(metadata, ['unit']) ?? null
    },
    mappingMethod: 'rootId' as const,
    mappedCandidateKey: materialMasterId ? `material:${materialMasterId}` : undefined,
    mappingStatus
  }
}

function normalizeKnowledgebaseScore(metadata: Record<string, unknown>, index: number) {
  const value = [metadata['relevanceScore'], metadata['score'], metadata['similarity']].find(
    (item) => typeof item === 'number' && Number.isFinite(item)
  )
  if (typeof value === 'number') {
    return clamp(value > 1 ? value / 100 : value, 0, 1)
  }
  return clamp(0.82 - index * 0.03, 0.2, 0.82)
}

function normalizeToken(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
}

function tokenize(value: string) {
  return value
    .toLowerCase()
    .split(/[\s,，;；/\\|()（）[\]【】]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function tokenCoverage(query: string, target: string) {
  const queryTokens = tokenize(query)
  if (!queryTokens.length) {
    return 0
  }
  const matched = queryTokens.filter((token) => target.includes(token))
  return matched.length / queryTokens.length
}

function normalizeCandidateProviders(candidate: InternalCandidate): InternalCandidate {
  const providers = uniqueTokens([...(candidate.providers ?? []), candidate.provider]) as BomRecallProviderName[]
  return {
    ...candidate,
    provider: providers[0] ?? candidate.provider,
    providers
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function roundScore(value: number) {
  return Math.round(value * 1000) / 1000
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(min, Math.min(max, Math.floor(value)))
}

function normalizeOptionalScore(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, 0, 1) : undefined
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function uniqueTokens(values: Array<string | undefined | null>) {
  const result: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const normalized = normalizeOptionalString(value)
    if (!normalized) {
      continue
    }
    const key = normalized.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(normalized)
  }
  return result
}

function uniqueEvidence(items: BomMatchEvidence[]) {
  const result: BomMatchEvidence[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const key = JSON.stringify(item)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(item)
  }
  return result
}

function summarizeText(value: string | undefined, maxLength: number) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  if (text.length <= maxLength) {
    return text
  }
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`
}

function readMetadataString(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = metadata[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value)
    }
  }
  return undefined
}
