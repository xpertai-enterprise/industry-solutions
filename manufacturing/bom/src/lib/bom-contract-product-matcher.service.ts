import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type {
  KnowledgebaseApi,
  KnowledgebaseDocument,
  KnowledgebaseSearchInput,
  IPluginConfigResolver
} from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'crypto'
import { In, IsNull, Repository } from 'typeorm'
import { BomContractProductMatch, BomMaterialItem, BomProductProfile } from './entities'
import type { OntologyPbomRecallCandidate } from './ontology-query.types'
import { OntologyQueryService } from './ontology-query.service'
import {
  expandedCandidateCount,
  resolveEffectiveKnowledgebaseRetrievalMode,
  resolveRecallProviders,
  resolveRetrievalProvider
} from './bom-match-recall.helpers'
import { BomDocumentIntakeConfigService } from './bom-document-intake-config.service'
import {
  BomDocumentIntakeMatchField,
  BomDocumentIntakeMatchingConfig,
  BomDocumentIntakePluginConfig,
  resolveBomDocumentIntakePluginConfig
} from './bom-document-intake.config'
import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import {
  BOM_COMPONENT_SOURCE,
  BOM_DOCUMENT_INTAKE_APP_KEY,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_PRODUCT_PROFILE_DOCUMENT_TYPE,
  bomArtifactSlug
} from './constants'
import {
  BomKnowledgebaseIndexInput,
  BomKnowledgebaseIndexResult,
  BomKnowledgebaseRetrievalMode,
  BomCandidateScoreBreakdown,
  BomComponentDifference,
  BomContractProductTechnicalAttribute,
  BomContractProductLine,
  BomMaterialAiProfileFields,
  BomMatchAgentReview,
  BomMatchAiReviewChatMessage,
  BomContractProductMatchResult,
  BomDocumentScope,
  BomMatchDecision,
  BomMatchDifference,
  BomMatchEvidence,
  BomMatchFieldDifference,
  BomMatchRetrievalProvider,
  BomMatchReviewStatus,
  BomMatchScoreAnalysis,
  BomMatchTrace,
  BomProviderRecallTrace,
  BomProductProfileBasicAttribute,
  BomProductProfileComponentFact,
  BomProductProfileComponentRow,
  BomRecallProviderName,
  BomReferenceCandidate,
  BomReferenceMatch,
  BomScoreFormula,
  BomScoreFormulaTerm,
  BomCandidateMergeTrace,
  BomKnowledgebaseRecallDocumentTrace,
  BomMaterialMasterStandardResolutionTrace,
  MatchContractProductsInput
} from './types'

type BomProfile = {
  root: BomMaterialItem
  rootId: string
  items: BomMaterialItem[]
  text: string
  normalizedText: string
  fields: Record<string, string | undefined>
  features: string[]
  components: string[]
  componentFacts: BomComponentFact[]
  canonicalProfile: BomCanonicalProfile
}

type MatchCandidateDraft = Omit<BomReferenceCandidate, 'rank'>
type KnowledgebaseDocumentMetadata = NonNullable<KnowledgebaseDocument['metadata']>

type KnowledgebaseRecallResult = {
  candidates: MatchCandidateDraft[]
  trace: BomProviderRecallTrace
}

type KnowledgebaseCandidateResult = {
  candidate?: MatchCandidateDraft
  documentTrace: BomKnowledgebaseRecallDocumentTrace
}

type KnowledgebaseProfileMatch = {
  profile: BomProfile
  method: NonNullable<BomKnowledgebaseRecallDocumentTrace['mappingMethod']>
  standardResolution?: BomMaterialMasterStandardResolutionTrace
}

type BomComponentFact = {
  component: string
  componentKey: string
  itemId?: string
  subcomponent?: string
  featureKey: string
  value?: string
  normalizedValue?: string
  quantity?: string
  unit?: string
  material?: string
  itemNumber?: string
  path: string
  evidenceText: string
}

type BomComponentRequirement = {
  component: string
  componentKey: string
  featureKey: string
  value?: string
  normalizedValue?: string
  quantity?: string
  evidenceText?: string
  matchMode?: BomContractProductTechnicalAttribute['matchMode']
  requiredForMatch?: boolean
  matchWeight?: number
  missingPolicy?: BomContractProductTechnicalAttribute['missingPolicy']
}

type BomComponentMatchClassification = 'matched' | 'uncertain' | 'conflict' | 'missing'

type BomCanonicalProfile = {
  rootId: string
  itemNumber?: string
  name?: string
  chineseDescription?: string
  version?: string
  productCode?: string
  fields: Record<string, string | undefined>
  aliases: string[]
  featureKeys: string[]
  componentGroups: string[]
  componentFacts: BomComponentFact[]
  itemCount: number
}

type BomKnowledgebaseMetadata = Record<string, string | number | boolean | string[] | null>

type BomKnowledgebaseChunk = {
  title: string
  text: string
  metadata: BomKnowledgebaseMetadata
  writeKey: string
}

type MotorDesignationParts = {
  model?: string
  frameSize?: string
  poles?: string
}

type MatchRuntimeOptions = {
  runId: string
  topK: number
  matching: BomDocumentIntakeMatchingConfig
  scope: BomDocumentScope
  knowledgebase?: KnowledgebaseApi
  retrievalProvider: BomMatchRetrievalProvider
  requestedRetrievalProvider: BomMatchRetrievalProvider
  recallProviders: BomRecallProviderName[]
  knowledgebaseIds: string[]
  retrievalMode?: BomKnowledgebaseRetrievalMode
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode
  knowledgebaseGraphStatuses?: MatchContractProductsInput['knowledgebaseGraphStatuses']
  ontologyResourceId?: string
  scoreThreshold?: number
  warnings: string[]
  contractNo?: string
  documentName?: string
  documentHash?: string
}

type KnowledgebaseIndexRuntime = {
  knowledgebase?: KnowledgebaseApi
  xpertId?: string | null
  agentKey?: string | null
  knowledgebaseIds?: string[]
  executionId?: string
  threadId?: string
}

const PLUGIN_CONFIG_RESOLVER_TOKEN = 'XPERT_PLUGIN_CONFIG_RESOLVER'
const EXTERNAL_METADATA_SCORE_CAP = 0.69

const SPEC_RULES: Array<{ field: BomDocumentIntakeMatchField; label: string; kind?: 'numeric' | 'voltage' | 'text' }> = [
  { field: 'model', label: '型号' },
  { field: 'frameSize', label: '机座号' },
  { field: 'powerKw', label: '容量(kW)', kind: 'numeric' },
  { field: 'poles', label: '极数(P)', kind: 'numeric' },
  { field: 'voltage', label: '电压(V)', kind: 'voltage' },
  { field: 'frequency', label: '频率', kind: 'numeric' },
  { field: 'insulationClass', label: '绝缘等级' },
  { field: 'explosionProofGrade', label: '防爆等级' },
  { field: 'coolingMethod', label: '冷却方式' },
  { field: 'environment', label: '环境条件' },
  { field: 'protectionGrade', label: '防护等级' },
  { field: 'mountingMode', label: '安装方式' },
  { field: 'rotationDirection', label: '旋转方向' },
  { field: 'terminalBoxInletMode', label: '主接线盒-进线方式' },
  { field: 'terminalBoxPosition', label: '主接线盒-位置及方向' }
]

@Injectable()
export class BomContractProductMatcherService {
  constructor(
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>,
    @InjectRepository(BomContractProductMatch)
    private readonly matchRepository: Repository<BomContractProductMatch>,
    @Optional()
    private readonly ontologyQueryService?: OntologyQueryService,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver,
    @Optional()
    private readonly configService?: BomDocumentIntakeConfigService,
    @Optional()
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository?: Repository<BomProductProfile>,
    @Optional()
    private readonly materialMasterGovernanceService?: BomMaterialMasterGovernanceService
  ) {}

  async matchContractProducts(
    input: MatchContractProductsInput,
    scope: BomDocumentScope,
    platform: { knowledgebase?: KnowledgebaseApi } = {}
  ): Promise<BomContractProductMatchResult> {
    if (!Array.isArray(input.products) || input.products.length === 0) {
      throw new BadRequestException('products are required')
    }

    const config = await this.resolvePluginConfig(scope)
    const matching = config.matching
    const requestedRetrievalProvider = input.retrievalProvider ?? matching.defaultRetrievalProvider
    const warnings: string[] = []
    const knowledgebaseIds = uniqueTokens(input.knowledgebaseIds ?? [])
    const recallProviders = resolveRecallProviders(
      requestedRetrievalProvider,
      knowledgebaseIds,
      Boolean(platform.knowledgebase),
      Boolean(this.ontologyQueryService?.isConfigured(scope)),
      warnings
    )
    const retrievalProvider = resolveRetrievalProvider(recallProviders)
    const requestedRetrievalMode = input.retrievalMode
    const retrievalMode = resolveEffectiveKnowledgebaseRetrievalMode(
      requestedRetrievalMode,
      knowledgebaseIds,
      input.knowledgebaseGraphStatuses,
      recallProviders.includes('knowledgebase'),
      warnings
    )

    const topK = clampInteger(input.topK ?? matching.defaultTopK, 1, matching.maxTopK)
    const runId = randomUUID()
    const profiles = await this.loadBomProfiles(scope, matching)
    const matches = await Promise.all(
      input.products.map((product, index) =>
        this.matchProduct(product, index, profiles, {
          runId,
          topK,
          matching,
          scope,
          knowledgebase: platform.knowledgebase,
          retrievalProvider,
          requestedRetrievalProvider,
          recallProviders,
          knowledgebaseIds,
          retrievalMode,
          requestedRetrievalMode,
          knowledgebaseGraphStatuses: input.knowledgebaseGraphStatuses,
          ontologyResourceId: normalizeOptionalString(input.ontologyResourceId),
          scoreThreshold: input.scoreThreshold,
          warnings,
          contractNo: normalizeOptionalString(input.contract?.contractNo),
          documentName: normalizeOptionalString(input.contract?.documentName),
          documentHash: normalizeOptionalString(input.contract?.documentHash)
        })
      )
    )

    const savedMatches =
      input.persist === false
        ? matches
        : await this.matchRepository.save(
            matches.map((match) =>
              this.matchRepository.create({
                tenantId: scope.tenantId,
                organizationId: scope.organizationId ?? undefined,
                createdById: scope.userId ?? undefined,
                assistantId: scope.assistantId ?? undefined,
                conversationId: scope.conversationId ?? undefined,
                runId: match.runId,
                contractNo: match.contractNo,
                documentName: match.documentName,
                documentHash: input.contract?.documentHash,
                lineNo: match.lineNo,
                product: match.product,
                retrievalProvider: match.retrievalProvider,
                requestedRetrievalProvider: match.requestedRetrievalProvider,
                recommendedRootId: match.recommendedRootId,
                recommendedCandidateKey: match.recommendedCandidateKey,
                recommendedItemNumber: match.recommendedItemNumber,
                recommendedVersion: match.recommendedVersion,
                recommendedName: match.recommendedName,
                similarity: match.similarity,
                confidence: match.confidence,
                scoreAnalysis: match.scoreAnalysis,
                decision: match.decision,
                candidates: match.topCandidates,
                differences: match.differences,
                evidence: match.evidence,
                trace: match.trace,
                reviewSuggestion: match.reviewSuggestion,
                reviewStatus: 'pending',
                selectedCandidateKey: match.selectedCandidateKey
              })
            )
          )

    return {
      runId,
      retrievalProvider,
      requestedRetrievalProvider,
      recallProviders,
      warnings,
      total: savedMatches.length,
      matches: savedMatches.map((match, index) => serializeMatch(match, matches[index]))
    }
  }

  async getMatchViewData(scope: BomDocumentScope, input: { runId?: string; contractNo?: string } = {}) {
    const scopeWhere = this.matchScopeWhere(scope)
    const latestRunId =
      input.runId ??
      (input.contractNo
        ? (
            await this.matchRepository.findOne({
              where: {
                ...scopeWhere,
                contractNo: input.contractNo
              },
              order: {
                createdAt: 'DESC'
              }
            })
          )?.runId
        : undefined)
    const items = await this.matchRepository.find({
      where: {
        ...scopeWhere,
        ...(latestRunId ? { runId: latestRunId } : {}),
        ...(input.contractNo ? { contractNo: input.contractNo } : {})
      },
      order: {
        createdAt: 'DESC',
        lineNo: 'ASC'
      },
      take: input.runId || input.contractNo ? 200 : 50
    })
    const sortedItems = [...items].sort(compareMatchLineNo)
    const stats = sortedItems.reduce(
      (result, item) => {
        result.total += 1
        if (item.decision === 'auto_recommended') {
          result.autoRecommended += 1
        } else if (item.decision === 'needs_review') {
          result.needsReview += 1
        } else {
          result.noRecommendation += 1
        }
        if (item.reviewStatus === 'accepted') {
          result.accepted += 1
        } else if (item.reviewStatus === 'rejected') {
          result.rejected += 1
        } else if (item.reviewStatus === 'changed') {
          result.changed += 1
        }
        return result
      },
      {
        total: 0,
        autoRecommended: 0,
        needsReview: 0,
        noRecommendation: 0,
        accepted: 0,
        changed: 0,
        rejected: 0
      }
    )

    return {
      items: sortedItems.map((item) => serializeMatch(item)),
      total: sortedItems.length,
      summary: {
        mode: 'matches',
        runId: latestRunId,
        contractNo: input.contractNo,
        stats
      }
    }
  }

  /**
   * Returns one persisted PBOM match with the same stable DTO shape used by
   * the review view. Quick quotation reuses this boundary instead of reading
   * the matcher entity or duplicating candidate-selection semantics.
   */
  async getPersistedMatchByRun(scope: BomDocumentScope, runId: string): Promise<BomReferenceMatch | undefined> {
    const match = await this.matchRepository.findOne({
      where: {
        ...this.matchScopeWhere(scope),
        runId
      },
      order: {
        lineNo: 'ASC',
        createdAt: 'DESC'
      }
    })
    return match ? serializeMatch(match) : undefined
  }

  async getCandidateBomDetail(
    scope: BomDocumentScope,
    input: { matchId?: string; candidateRank?: number; candidateKey?: string }
  ) {
    const matchId = normalizeOptionalString(input.matchId)
    if (!matchId) {
      throw new BadRequestException('matchId is required')
    }
    const match = await this.matchRepository.findOne({
      where: {
        id: matchId,
        ...this.matchScopeWhere(scope)
      }
    })
    if (!match) {
      throw new NotFoundException(`BOM product match '${matchId}' was not found`)
    }
    const candidates = match.candidates ?? []
    const candidate =
      (input.candidateKey
        ? candidates.find((item) => item.candidateKey === input.candidateKey)
        : undefined) ??
      (input.candidateRank ? candidates.find((item) => item.rank === input.candidateRank) : undefined) ??
      candidates[0]
    if (!candidate) {
      throw new NotFoundException(`BOM candidate for match '${matchId}' was not found`)
    }
    const matching = (await this.resolvePluginConfig(scope)).matching
    const localRootId = candidate.localRootId ?? (isUuid(candidate.rootId) ? candidate.rootId : undefined)
    const profile = localRootId ? await this.loadBomProfileByRootId(scope, localRootId, matching) : undefined
    const tree = profile ? buildMaterialTreeForDetail(profile.items, candidate.differences?.componentDifferences ?? []) : []

    return {
      match: serializeMatch(match),
      candidate,
      tree,
      profile: profile
        ? {
            ...profile.canonicalProfile,
            componentFacts: profile.canonicalProfile.componentFacts.slice(0, 200)
          }
        : null,
      scoreBreakdown: candidate.scoreBreakdown,
      differences: candidate.differences,
      evidence: candidate.evidence
    }
  }

  async prepareMatchAiReviewChatMessage(
    scope: BomDocumentScope,
    input: { matchId?: string; limit?: number }
  ): Promise<BomMatchAiReviewChatMessage> {
    const match = await this.findMatchOrThrow(scope, input.matchId)
    const limit = clampOptionalInteger(input.limit, 1, 5, 5)
    const matching = (await this.resolvePluginConfig(scope)).matching
    const candidates = (match.candidates ?? []).slice(0, limit)
    const references = [
      createJsonReference('合同目标画像', `match:${match.id}:contract`, buildContractReviewReference(match)),
      createJsonReference('算法匹配结论', `match:${match.id}:algorithm`, buildAlgorithmReviewReference(match, candidates)),
      ...(await Promise.all(
        candidates.map(async (candidate) => {
          const localRootId = candidate.localRootId ?? (isUuid(candidate.rootId) ? candidate.rootId : undefined)
          const profile = localRootId ? await this.loadBomProfileByRootId(scope, localRootId, matching) : undefined
          const tree = profile
            ? buildMaterialTreeForDetail(profile.items, candidate.differences?.componentDifferences ?? [])
            : []
          return createJsonReference(
            `候选BOM详情#${candidate.rank || candidates.indexOf(candidate) + 1}`,
            `match:${match.id}:candidate:${candidate.candidateKey}`,
            buildCandidateReviewReference(candidate, profile, tree)
          )
        })
      ))
    ]
    const clientMessageId = bomArtifactSlug(`match-ai-review:${match.id}:${randomUUID()}`)
    const requestedAt = new Date()
    await this.matchRepository.save({
      ...match,
      agentReview: {
        ...(match.agentReview ?? {}),
        status: 'requested',
        clientMessageId,
        requestedAt,
        errorMessage: undefined
      }
    })

    return {
      matchId: match.id ?? '',
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: buildMatchAiReviewPrompt(match, candidates.length),
        clientMessageId,
        files: [],
        attachments: [],
        references,
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'match_ai_review',
            matchId: match.id,
            contractNo: match.contractNo,
            lineNo: match.lineNo,
            clientMessageId
          }
        }
      }
    }
  }

  async markMatchAiReviewDispatched(
    scope: BomDocumentScope,
    input: {
      matchId?: string
      clientMessageId?: string
      conversationId?: string
      threadId?: string
    }
  ) {
    const match = await this.findMatchOrThrow(scope, input.matchId)
    const saved = await this.matchRepository.save({
      ...match,
      agentReview: {
        ...(match.agentReview ?? {}),
        status: 'dispatched',
        clientMessageId: normalizeOptionalString(input.clientMessageId) ?? match.agentReview?.clientMessageId,
        conversationId: normalizeOptionalString(input.conversationId) ?? match.agentReview?.conversationId,
        threadId: normalizeOptionalString(input.threadId) ?? match.agentReview?.threadId,
        dispatchedAt: new Date(),
        errorMessage: undefined
      }
    })
    return serializeMatch(saved, match)
  }

  async markMatchAiReviewFailed(
    scope: BomDocumentScope,
    input: {
      matchId?: string
      clientMessageId?: string
      errorMessage?: string
    }
  ) {
    const match = await this.findMatchOrThrow(scope, input.matchId)
    const saved = await this.matchRepository.save({
      ...match,
      agentReview: {
        ...(match.agentReview ?? {}),
        status: 'failed',
        clientMessageId: normalizeOptionalString(input.clientMessageId) ?? match.agentReview?.clientMessageId,
        errorMessage: normalizeOptionalString(input.errorMessage) ?? 'AI复核发送失败',
        completedAt: new Date()
      }
    })
    return serializeMatch(saved, match)
  }

  async saveMatchAgentReview(
    scope: BomDocumentScope,
    matchId: string | undefined,
    input: {
      recommendedCandidateKey?: string
      decision: NonNullable<BomMatchAgentReview['decision']>
      confidence?: number
      summary?: string
      candidateAssessments?: BomMatchAgentReview['candidateAssessments']
      differenceReasons?: BomMatchAgentReview['differenceReasons']
      openQuestions?: string[]
      clientMessageId?: string
      conversationId?: string
      threadId?: string
    }
  ) {
    const match = await this.findMatchOrThrow(scope, matchId)
    const recommendedCandidateKey = normalizeOptionalString(input.recommendedCandidateKey)
    if (recommendedCandidateKey && !(match.candidates ?? []).some((candidate) => candidate.candidateKey === recommendedCandidateKey)) {
      throw new BadRequestException(`recommendedCandidateKey '${recommendedCandidateKey}' is not in this match candidate list`)
    }
    const saved = await this.matchRepository.save({
      ...match,
      agentReview: {
        ...(match.agentReview ?? {}),
        status: 'completed',
        recommendedCandidateKey,
        decision: input.decision,
        confidence: normalizeScore(input.confidence),
        summary: normalizeOptionalString(input.summary),
        candidateAssessments: normalizeCandidateAssessments(input.candidateAssessments),
        differenceReasons: normalizeDifferenceReasons(input.differenceReasons),
        openQuestions: uniqueTokens(input.openQuestions ?? []),
        clientMessageId: normalizeOptionalString(input.clientMessageId) ?? match.agentReview?.clientMessageId,
        conversationId: normalizeOptionalString(input.conversationId) ?? match.agentReview?.conversationId,
        threadId: normalizeOptionalString(input.threadId) ?? match.agentReview?.threadId,
        completedAt: new Date(),
        errorMessage: undefined
      }
    })
    return serializeMatch(saved, match)
  }

  async reviewMatch(
    scope: BomDocumentScope,
    matchId: string,
    input: {
      reviewStatus: BomMatchReviewStatus
      selectedRootId?: string
      selectedCandidateKey?: string
      reviewComment?: string
    }
  ) {
    const match = await this.matchRepository.findOne({
      where: {
        id: matchId,
        ...this.matchScopeWhere(scope)
      }
    })
    if (!match) {
      throw new NotFoundException(`BOM product match '${matchId}' was not found`)
    }
    const selectedCandidateKey = normalizeOptionalString(input.selectedCandidateKey)
    const selectedCandidate = selectedCandidateKey
      ? (match.candidates ?? []).find((candidate) => candidate.candidateKey === selectedCandidateKey)
      : undefined

    return this.matchRepository.save({
      ...match,
      reviewStatus: input.reviewStatus,
      selectedRootId:
        normalizeOptionalString(input.selectedRootId) ??
        selectedCandidate?.localRootId ??
        (input.reviewStatus === 'accepted' ? match.recommendedRootId : match.selectedRootId),
      selectedCandidateKey:
        selectedCandidateKey ??
        (input.reviewStatus === 'accepted'
          ? match.recommendedCandidateKey ?? match.selectedCandidateKey
          : match.selectedCandidateKey),
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date(),
      reviewComment: normalizeOptionalString(input.reviewComment) ?? match.reviewComment
    })
  }

  private async findMatchOrThrow(scope: BomDocumentScope, matchId: string | undefined | null) {
    const normalizedMatchId = normalizeOptionalString(matchId)
    if (!normalizedMatchId) {
      throw new BadRequestException('matchId is required')
    }
    const match = await this.matchRepository.findOne({
      where: {
        id: normalizedMatchId,
        ...this.matchScopeWhere(scope)
      }
    })
    if (!match) {
      throw new NotFoundException(`BOM product match '${normalizedMatchId}' was not found`)
    }
    return match
  }

  async deleteMatchesForContract(scope: BomDocumentScope, input: { contractNo?: string }) {
    const contractNo = normalizeOptionalString(input.contractNo)
    if (!contractNo) {
      return 0
    }
    const result = await this.matchRepository.delete({
      ...this.matchScopeWhere(scope),
      contractNo
    })
    return result.affected ?? 0
  }

  async deleteMatchesForContractLine(
    scope: BomDocumentScope,
    input: { contractNo?: string; lineNo?: string | number }
  ) {
    const contractNo = normalizeOptionalString(input.contractNo)
    const lineNo = normalizeLineNoInput(input.lineNo)
    if (!contractNo || !lineNo) {
      return 0
    }
    const result = await this.matchRepository.delete({
      ...this.matchScopeWhere(scope),
      contractNo,
      lineNo
    })
    return result.affected ?? 0
  }

  async indexImportedBomsToKnowledgebase(
    input: BomKnowledgebaseIndexInput,
    scope: BomDocumentScope,
    platform: KnowledgebaseIndexRuntime
  ): Promise<BomKnowledgebaseIndexResult> {
    const xpertId = normalizeOptionalString(platform.xpertId ?? undefined) ?? scope.assistantId ?? undefined
    const agentKey = normalizeOptionalString(platform.agentKey ?? undefined)
    if (!xpertId || !agentKey) {
      throw new BadRequestException('xpertId and agentKey are required to index BOM profiles into a knowledgebase')
    }

    const availableKnowledgebaseIds = uniqueTokens(platform.knowledgebaseIds ?? [])
    const knowledgebaseId = normalizeOptionalString(input.knowledgebaseId) ?? availableKnowledgebaseIds[0]
    if (!knowledgebaseId) {
      throw new BadRequestException('knowledgebaseId is required')
    }

    const rootIdFilter = new Set(uniqueTokens(input.rootIds ?? []))
    const limit = input.limit == null ? undefined : clampInteger(input.limit, 1, 500)
    const matching = (await this.resolvePluginConfig(scope)).matching
    const allProfiles = await this.loadBomProfiles(scope, matching)
    const profiles = allProfiles
      .filter((profile) => !rootIdFilter.size || rootIdFilter.has(profile.rootId))
      .slice(0, limit)
    const targetKnowledgebaseIds = availableKnowledgebaseIds.includes(knowledgebaseId)
      ? availableKnowledgebaseIds
      : uniqueTokens([...availableKnowledgebaseIds, knowledgebaseId])

    let chunkCount = 0
    let createdCount = 0
    let skippedCount = 0
    let deletedChunkCount = 0
    const warnings: string[] = []
    if (!platform.knowledgebase) {
      throw new BadRequestException('knowledgebase runtime capability is not available')
    }

    for (const profile of profiles) {
      const cleanup = await platform.knowledgebase.deleteChunks({
        xpertId,
        agentKey,
        knowledgebaseIds: targetKnowledgebaseIds,
        knowledgebaseId,
        writeKeyPrefix: buildKnowledgebaseWriteKeyPrefix(profile.rootId)
      })
      deletedChunkCount += cleanup?.deletedCount ?? 0
      const chunks = buildKnowledgebaseChunks(profile)
      for (const chunk of chunks) {
        chunkCount += 1
        const result = await platform.knowledgebase.writeChunk({
          xpertId,
          agentKey,
          knowledgebaseIds: targetKnowledgebaseIds,
          knowledgebaseId,
          text: chunk.text,
          title: chunk.title,
          metadata: chunk.metadata,
          writeKey: chunk.writeKey,
          executionId: platform.executionId,
          threadId: platform.threadId
        })
        if (result?.status === 'skipped') {
          skippedCount += 1
        } else {
          createdCount += 1
        }
      }
    }

    if (!profiles.length) {
      warnings.push('No imported BOM roots matched the indexing scope.')
    }

    return {
      knowledgebaseId,
      indexedRootCount: profiles.length,
      chunkCount,
      createdCount,
      skippedCount,
      deletedChunkCount,
      warnings
    }
  }

  private async loadBomProfiles(scope: BomDocumentScope, matching: BomDocumentIntakeMatchingConfig): Promise<BomProfile[]> {
    const roots = await this.materialItemRepository.find({
      where: {
        ...this.materialScopeWhere(scope),
        parentId: IsNull(),
        structureLevel: 0
      },
      order: {
        importedAt: 'DESC',
        updatedAt: 'DESC'
      },
      take: matching.recall.maxProfiles
    })

    const rootIds = roots.map((root) => root.id).filter((id): id is string => !!id)
    if (!rootIds.length) {
      return []
    }

    const items = await this.materialItemRepository.find({
      where: {
        ...this.materialScopeWhere(scope),
        rootId: In(rootIds)
      },
      order: {
        rootId: 'ASC',
        structureLevel: 'ASC',
        sortIndex: 'ASC'
      }
    })
    const byRootId = new Map<string, BomMaterialItem[]>()
    items.forEach((item) => {
      const rootId = item.rootId ?? item.id
      if (!rootId) {
        return
      }
      const group = byRootId.get(rootId) ?? []
      group.push(item)
      byRootId.set(rootId, group)
    })

    const productProfiles = await this.loadProductProfiles(scope, rootIds)
    return roots.map((root) => {
      const rootId = root.id
      if (!rootId) throw new Error('BOM root id is missing')
      return this.buildProfile(root, byRootId.get(rootId) ?? [root], matching, productProfiles.get(rootId))
    })
  }

  private async loadProductProfiles(scope: BomDocumentScope, rootIds: string[]): Promise<Map<string, BomProductProfile>> {
    if (!this.productProfileRepository || !rootIds.length) {
      return new Map()
    }
    const profiles = await this.productProfileRepository.find({
      where: {
        ...this.productProfileScopeWhere(scope),
        rootId: In(rootIds)
      }
    })
    return new Map(profiles.filter((profile) => profile.rootId).map((profile) => [profile.rootId as string, profile]))
  }

  private async loadProductProfile(scope: BomDocumentScope, rootId: string): Promise<BomProductProfile | undefined> {
    if (!this.productProfileRepository) {
      return undefined
    }
    return (
      (await this.productProfileRepository.findOne({
        where: {
          ...this.productProfileScopeWhere(scope),
          rootId
        }
      })) ?? undefined
    )
  }

  private async loadBomProfileByRootId(
    scope: BomDocumentScope,
    rootId: string,
    matching: BomDocumentIntakeMatchingConfig
  ): Promise<BomProfile | undefined> {
    const items = await this.materialItemRepository.find({
      where: [
        {
          ...this.materialScopeWhere(scope),
          rootId
        },
        {
          ...this.materialScopeWhere(scope),
          id: rootId
        }
      ],
      order: {
        structureLevel: 'ASC',
        sortIndex: 'ASC',
        itemNumber: 'ASC'
      }
    })
    if (!items.length) {
      return undefined
    }
    const root =
      items.find((item) => item.id === rootId) ??
      items.find((item) => !item.parentId || item.structureLevel === 0) ??
      items[0]
    const productProfile = await this.loadProductProfile(scope, rootId)
    return this.buildProfile(root, items, matching, productProfile)
  }

  private buildProfile(
    root: BomMaterialItem,
    items: BomMaterialItem[],
    matching: BomDocumentIntakeMatchingConfig,
    productProfile?: BomProductProfile
  ): BomProfile {
    const text = buildBomText(root, items)
    const normalizedText = normalize(text)
    const componentFacts = [
      ...buildComponentFacts(root, items, matching),
      ...buildProductProfileBasicAttributeFacts(root, productProfile?.basicAttributes),
      ...buildProductProfileRoleFacts(root, productProfile?.componentRows),
      ...buildProductProfileComponentFacts(root, productProfile?.componentFacts)
    ]
    const motorDesignation = parseMotorDesignation(joinText([root.name, root.chineseDescription, root.finishedProduct, text]))
    const aiFields = productProfile?.fields
    const fields = {
      model: firstPresent(aiFields?.model, motorDesignation.model, extractModel(text)),
      frameSize: firstPresent(aiFields?.frameSize, motorDesignation.frameSize, extractFrameSize(text)),
      powerKw: firstPresent(aiFields?.powerKw, extractPowerKw(text)),
      poles: firstPresent(aiFields?.poles, motorDesignation.poles, extractPoles(text)),
      voltage: firstPresent(aiFields?.voltage, extractVoltage(text)),
      frequency: firstPresent(aiFields?.frequency, extractFrequency(text)),
      insulationClass: firstPresent(aiFields?.insulationClass, extractInsulationClass(text)),
      explosionProofGrade: firstPresent(aiFields?.explosionProofGrade, extractExplosionProofGrade(text)),
      coolingMethod: firstPresent(aiFields?.coolingMethod, extractCoolingMethod(text)),
      environment: firstPresent(aiFields?.environment, extractEnvironment(text)),
      protectionGrade: firstPresent(aiFields?.protectionGrade, extractProtectionGrade(text)),
      mountingMode: firstPresent(aiFields?.mountingMode, extractMountingMode(text)),
      rotationDirection: firstPresent(aiFields?.rotationDirection, extractRotationDirection(text)),
      terminalBoxInletMode: firstPresent(aiFields?.terminalBoxInletMode, extractTerminalBoxInletMode(text)),
      terminalBoxPosition: firstPresent(aiFields?.terminalBoxPosition, extractTerminalBoxPosition(text)),
      latest: root.latest,
      status: root.status,
      version: root.version
    }
    const features = extractProtocolFeatures(
      {
        rawText: text,
        protocolFeatures: productProfile?.protocolFeatures
      },
      matching
    )
    const components = uniqueTokens([
      ...extractComponents(text, matching),
      ...componentFacts.map((fact) => fact.component)
    ])
    const canonicalProfile: BomCanonicalProfile = {
      rootId: root.id ?? root.rootId ?? '',
      itemNumber: root.itemNumber,
      name: root.name,
      chineseDescription: root.chineseDescription,
      version: root.version,
      productCode: root.productCode,
      fields,
      aliases: uniqueTokens([
        root.itemNumber,
        root.name,
        root.chineseDescription,
        root.productCode,
        root.finishedProduct,
        fields.model,
        joinText([fields.model, fields.frameSize, fields.poles])
      ]),
      featureKeys: features,
      componentGroups: components,
      componentFacts,
      itemCount: items.length
    }
    return {
      root,
      rootId: root.id ?? root.rootId ?? '',
      items,
      text,
      normalizedText,
      fields,
      features,
      components,
      componentFacts,
      canonicalProfile
    }
  }

  private async matchProduct(
    product: BomContractProductLine,
    index: number,
    profiles: BomProfile[],
    options: MatchRuntimeOptions
  ): Promise<BomReferenceMatch> {
    const lineNo = String(product.lineNo ?? index + 1)
    const productFields = buildProductFields(product)
    const productText = buildProductText(product)
    const structuredMatching = product.matchingMode === 'structured'
    const productFeatures = structuredMatching ? [] : extractProtocolFeatures(product, options.matching)
    const requestedComponents = structuredMatching ? [] : extractComponents(productText, options.matching)
    const componentRequirements = buildTargetComponentRequirements(product, requestedComponents)
    const contractTechnicalDifferences = pendingContractTechnicalDifferences(product)
    const knowledgebaseQuery = buildKnowledgebaseQuery(productFields, productText, productFeatures, requestedComponents)
    const providerTraces: BomProviderRecallTrace[] = []
    const recallCandidates: MatchCandidateDraft[] = []

    if (options.recallProviders.includes('internal')) {
      const internalCandidates = this.recallInternal(
        productFields,
        productText,
        productFeatures,
        requestedComponents,
        componentRequirements,
        contractTechnicalDifferences,
        profiles,
        options.matching
      )
      recallCandidates.push(...internalCandidates)
      providerTraces.push({
        provider: 'internal',
        requested: true,
        recalledCount: profiles.length,
        candidateCount: internalCandidates.length
      })
    }

    if (options.recallProviders.includes('knowledgebase')) {
      const knowledgebaseRecall = await this.recallKnowledgebase(
        productFields,
        productText,
        productFeatures,
        requestedComponents,
        componentRequirements,
        contractTechnicalDifferences,
        profiles,
        options,
        knowledgebaseQuery
      )
      recallCandidates.push(...knowledgebaseRecall.candidates)
      providerTraces.push(knowledgebaseRecall.trace)
    }

    if (options.recallProviders.includes('ontology')) {
      const warningStart = options.warnings.length
      const ontologyCandidates = await this.recallOntology(
        product,
        productFields,
        productText,
        productFeatures,
        requestedComponents,
        componentRequirements,
        contractTechnicalDifferences,
        options
      )
      recallCandidates.push(...ontologyCandidates)
      providerTraces.push({
        provider: 'ontology',
        requested: true,
        k: expandedCandidateCount(options.topK, options.matching),
        recalledCount: ontologyCandidates.length,
        candidateCount: ontologyCandidates.length,
        warnings: options.warnings.slice(warningStart)
      })
    }

    const mergeTraces: BomCandidateMergeTrace[] = []
    const candidateDrafts = mergeRecallCandidates(recallCandidates, options.matching, mergeTraces)
      .map(qualifyCandidateByRequiredFeatures)
      .filter((candidate) => options.scoreThreshold == null || candidate.score >= options.scoreThreshold)
      .sort((left, right) =>
        Number(right.eligible !== false) - Number(left.eligible !== false) ||
        right.confidence - left.confidence ||
        right.score - left.score
      )

    const topCandidates = candidateDrafts.slice(0, options.topK).map((candidate, candidateIndex) => ({
      ...candidate,
      rank: candidateIndex + 1
    }))
    const hydratedTopCandidates = topCandidates.map((candidate, candidateIndex) => {
      const confidenceFormula = buildConfidenceFormula(
        candidate.score,
        topCandidates[candidateIndex + 1]?.score,
        candidate.differences,
        options.matching,
        candidate.evidenceCoverage ?? computeEvidenceCoverage(candidate.differences)
      )
      const confidence = confidenceFormula.value
      return {
        ...candidate,
        confidence: roundScore(confidence),
        decision: candidate.eligible === false
          ? 'no_recommendation'
          : resolveCandidateDecision(confidence, candidate, options.matching),
        scoreAnalysis: buildScoreAnalysis(
          candidate.scoreAnalysis?.similarity ?? buildStoredSimilarityFormula(candidate.score),
          confidenceFormula
        )
      }
    })
    const best = hydratedTopCandidates.find((candidate) => candidate.eligible !== false)
    const displayCandidate = best ?? hydratedTopCandidates[0]
    const confidenceFormula = best?.scoreAnalysis?.confidence ?? buildNoCandidateConfidenceFormula()
    const confidence = confidenceFormula.value
    const decision = best ? resolveCandidateDecision(confidence, best, options.matching) : 'no_recommendation'
    const recommended = best?.detailAvailable === false || !best?.localRootId ? undefined : best
    const differences =
      displayCandidate?.differences ??
      buildPbomDifference(buildPbomFieldDifferences(productFields, {}, '', options.matching), options.matching)
    const evidence = displayCandidate?.evidence ?? []
    const scoreAnalysis = best
      ? buildScoreAnalysis(best.scoreAnalysis?.similarity ?? buildStoredSimilarityFormula(best.score), confidenceFormula)
      : buildNoCandidateScoreAnalysis()
    const trace: BomMatchTrace = {
      runId: options.runId,
      lineNo,
      requestedRetrievalProvider: options.requestedRetrievalProvider,
      retrievalProvider: options.retrievalProvider,
      recallProviders: options.recallProviders,
      knowledgebaseIds: options.knowledgebaseIds,
      requestedRetrievalMode: options.requestedRetrievalMode,
      retrievalMode: options.retrievalMode,
      graphStatuses: options.knowledgebaseGraphStatuses,
      productQuery: knowledgebaseQuery,
      topK: options.topK,
      scoreThreshold: options.scoreThreshold,
      providers: providerTraces,
      merges: mergeTraces,
      selectedCandidateKey: best?.candidateKey,
      recommendedCandidateKey: recommended?.candidateKey,
      finalDecision: decision,
      warnings: [...options.warnings]
    }

    return {
      runId: options.runId,
      contractNo: options.contractNo,
      documentName: options.documentName,
      lineNo,
      product,
      retrievalProvider: options.retrievalProvider,
      requestedRetrievalProvider: options.requestedRetrievalProvider,
      recommendedRootId: recommended?.rootId && isUuid(recommended.rootId) ? recommended.rootId : undefined,
      recommendedCandidateKey: recommended?.candidateKey,
      recommendedItemNumber: recommended?.itemNumber,
      recommendedVersion: recommended?.version,
      recommendedName: recommended?.name,
      similarity: roundScore(best?.score ?? 0),
      confidence: roundScore(confidence),
      decision,
      topCandidates: hydratedTopCandidates,
      scoreAnalysis,
      differences,
      evidence,
      trace,
      reviewSuggestion: buildReviewSuggestion(decision, differences, best?.score ?? 0),
      reviewStatus: 'pending',
      selectedCandidateKey: recommended?.candidateKey
    }
  }

  private recallInternal(
    productFields: Record<string, string | undefined>,
    productText: string,
    productFeatures: string[],
    requestedComponents: string[],
    componentRequirements: BomComponentRequirement[],
    contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
    profiles: BomProfile[],
    matching: BomDocumentIntakeMatchingConfig
  ): MatchCandidateDraft[] {
    return profiles.map((profile) => ({
      ...this.scoreProfile(
        productFields,
        productText,
        productFeatures,
        requestedComponents,
        componentRequirements,
        contractTechnicalDifferences,
        profile,
        matching
      ),
      provider: 'internal',
      providers: ['internal']
    }))
  }

  private async recallKnowledgebase(
    productFields: Record<string, string | undefined>,
    productText: string,
    productFeatures: string[],
    requestedComponents: string[],
    componentRequirements: BomComponentRequirement[],
    contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
    profiles: BomProfile[],
    options: MatchRuntimeOptions,
    query: string
  ): Promise<KnowledgebaseRecallResult> {
    const searchK = expandedCandidateCount(options.topK, options.matching)
    const searchScoreThreshold =
      options.scoreThreshold == null
        ? undefined
        : Math.max(0, options.scoreThreshold - options.matching.recall.knowledgebaseThresholdPadding)
    const baseTrace: BomProviderRecallTrace = {
      provider: 'knowledgebase',
      requested: true,
      query,
      filter: {
        documentType: BOM_PRODUCT_PROFILE_DOCUMENT_TYPE
      },
      k: searchK,
      scoreThreshold: searchScoreThreshold,
      requestedRetrievalMode: options.requestedRetrievalMode,
      retrievalMode: options.retrievalMode,
      graphWeight: options.retrievalMode ? options.matching.recall.knowledgebaseGraphWeight : undefined,
      graphStatuses: options.knowledgebaseGraphStatuses,
      recalledCount: 0,
      candidateCount: 0,
      documents: []
    }
    if (!options.knowledgebaseIds.length) {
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
      const searchInput: KnowledgebaseSearchInput = {
        tenantId: options.scope.tenantId,
        organizationId: options.scope.organizationId ?? undefined,
        knowledgebaseIds: options.knowledgebaseIds,
        query,
        k: searchK,
        score: searchScoreThreshold,
        filter: {
          documentType: BOM_PRODUCT_PROFILE_DOCUMENT_TYPE
        },
        source: `${BOM_DOCUMENT_INTAKE_APP_KEY}:contract-product-match`,
        requestId: options.runId
      }
      if (options.retrievalMode) {
        searchInput.retrieval = {
          mode: options.retrievalMode,
          graphWeight: options.matching.recall.knowledgebaseGraphWeight
        }
      }
      const docs = await options.knowledgebase?.search(searchInput)

      const results = await Promise.all((docs ?? []).map((doc, index) =>
        this.candidateFromKnowledgeDocument(
          doc,
          index,
          productFields,
          productText,
          productFeatures,
          requestedComponents,
          componentRequirements,
          contractTechnicalDifferences,
          profiles,
          options
        )
      ))
      const candidates = results
        .map((result) => result.candidate)
        .filter((candidate): candidate is MatchCandidateDraft => Boolean(candidate))
      return {
        candidates,
        trace: {
          ...baseTrace,
          recalledCount: docs?.length ?? 0,
          candidateCount: candidates.length,
          documents: results.map((result) => result.documentTrace)
        }
      }
    } catch (error) {
      const warning = `knowledgebase recall failed: ${errorMessage(error)}`
      options.warnings.push(warning)
      return {
        candidates: [],
        trace: {
          ...baseTrace,
          recalledCount: 0,
          candidateCount: 0,
          warnings: [warning]
        }
      }
    }
  }

  private async recallOntology(
    product: BomContractProductLine,
    productFields: Record<string, string | undefined>,
    productText: string,
    productFeatures: string[],
    requestedComponents: string[],
    componentRequirements: BomComponentRequirement[],
    contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
    options: MatchRuntimeOptions
  ): Promise<MatchCandidateDraft[]> {
    if (!this.ontologyQueryService?.isConfigured(options.scope)) {
      options.warnings.push(
        'ontology retrieval was requested but data-xpert API base URL is not configured; ontology recall was skipped.'
      )
      return []
    }

    try {
      const response = await this.ontologyQueryService.recallPbomCandidates({
        tenantId: options.scope.tenantId,
        organizationId: options.scope.organizationId,
        resourceId: options.ontologyResourceId,
        productText,
        features: productFields,
        componentGroups: [],
        topK: expandedCandidateCount(options.topK, options.matching)
      })
      for (const warning of response.warnings ?? []) {
        options.warnings.push(`ontology recall: ${warning}`)
      }
      return response.candidates.map((candidate) =>
        buildOntologyCandidate(
          candidate,
          productFields,
          productText,
          productFeatures,
          requestedComponents,
          componentRequirements,
          contractTechnicalDifferences,
          options.matching
        )
      )
    } catch (error) {
      options.warnings.push(`ontology recall failed: ${errorMessage(error)}`)
      return []
    }
  }

  private async candidateFromKnowledgeDocument(
    doc: KnowledgebaseDocument,
    index: number,
    productFields: Record<string, string | undefined>,
    productText: string,
    productFeatures: string[],
    requestedComponents: string[],
    componentRequirements: BomComponentRequirement[],
    contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
    profiles: BomProfile[],
    options: MatchRuntimeOptions
  ): Promise<KnowledgebaseCandidateResult> {
    const matching = options.matching
    const metadata = doc.metadata ?? {}
    const rootId = metadataString(metadata, ['rootId', 'bomRootId', 'bom_root_id'])
    const itemNumber = metadataString(metadata, ['itemNumber', 'materialNo', 'materialNumber'])
    const version = metadataString(metadata, ['version'])
    const productCode = metadataString(metadata, ['productCode'])
    const documentTrace = buildKnowledgebaseDocumentTrace(doc, index, matching)
    if (!rootId && !itemNumber && !productCode) {
      return {
        documentTrace: {
          ...documentTrace,
          mappingMethod: 'none',
          mappingStatus: 'skipped'
        }
      }
    }

    const profileMatch = await this.findProfileForKnowledgeDocument(
      profiles,
      {
        rootId,
        itemNumber,
        version,
        productCode
      },
      options.scope
    )
    const profile = profileMatch?.profile
    const baseCandidate = profile
      ? this.scoreProfile(
          productFields,
          productText,
          productFeatures,
          requestedComponents,
          componentRequirements,
          contractTechnicalDifferences,
          profile,
          matching,
          knowledgeDocumentScore(doc.metadata ?? {}, index, matching)
        )
      : buildKnowledgebaseMetadataCandidate(
          rootId ?? itemNumber ?? productCode ?? `external-${index + 1}`,
          metadata,
          doc.pageContent,
          productFields,
          productText,
          productFeatures,
          requestedComponents,
          componentRequirements,
          contractTechnicalDifferences,
          matching
        )
    const knowledgeScore = knowledgeDocumentScore(metadata, index, matching)
    const blendedScore = baseCandidate.score
    const similarityFormula = baseCandidate.scoreAnalysis?.similarity ?? buildStoredSimilarityFormula(blendedScore)
    const confidenceFormula =
      baseCandidate.scoreAnalysis?.confidence ??
      buildPbomConfidenceFormula(
        blendedScore,
        baseCandidate.evidenceCoverage ?? computePbomEvidenceCoverage(baseCandidate.differences.baseSpecifications)
      )
    const confidence = confidenceFormula.value
    const evidence: BomMatchEvidence[] = [
      ...baseCandidate.evidence,
      {
        label: '知识库召回',
        source: 'knowledgebase',
        bomValue: metadataString(metadata, ['title', 'itemNumber', 'name']),
        text: summarizeText(doc.pageContent, 180)
      }
    ]

    const candidate: MatchCandidateDraft = {
      ...baseCandidate,
      score: roundScore(blendedScore),
      confidence: roundScore(confidence),
      decision: resolveCandidateDecision(confidence, baseCandidate, matching),
      provider: 'knowledgebase',
      providers: ['knowledgebase'],
      evidence: uniqueEvidence(evidence),
      scoreAnalysis: buildScoreAnalysis(similarityFormula, confidenceFormula),
      retrievalScores: {
        ...(baseCandidate.retrievalScores ?? {}),
        knowledgebase: roundScore(knowledgeScore)
      },
      standardMaterialMasterId: profileMatch?.standardResolution?.standardMaterialMasterId,
      standardMaterialNo: profileMatch?.standardResolution?.standardMaterialNo,
      standardMaterialName: undefined,
      sourceMaterialNo: profileMatch?.standardResolution?.sourceMaterialNo,
      standardResolutionMethod: profileMatch?.standardResolution?.method
    }
    return {
      candidate,
      documentTrace: {
        ...documentTrace,
        mappingMethod: profileMatch?.method ?? 'externalMetadata',
        mappedCandidateKey: candidate.candidateKey,
        mappingStatus: profile ? 'local_profile' : 'external_metadata',
        standardMaterialResolution: profileMatch?.standardResolution
      }
    }
  }

  private async findProfileForKnowledgeDocument(
    profiles: BomProfile[],
    input: {
      rootId?: string
      itemNumber?: string
      version?: string
      productCode?: string
    },
    scope: BomDocumentScope
  ): Promise<KnowledgebaseProfileMatch | undefined> {
    const direct = findLocalProfileForKnowledgeDocument(profiles, input)
    const resolutionTrace = await this.resolveMaterialMasterStandardTrace(scope, input.itemNumber)
    if (direct) {
      return resolutionTrace ? { ...direct, standardResolution: resolutionTrace } : direct
    }
    if (!resolutionTrace?.standardMaterialNo || resolutionTrace.standardMaterialNo === input.itemNumber) {
      return undefined
    }
    const standardized = findLocalProfileForKnowledgeDocument(profiles, {
      ...input,
      itemNumber: resolutionTrace.standardMaterialNo
    })
    return standardized ? { ...standardized, standardResolution: resolutionTrace } : undefined
  }

  private async resolveMaterialMasterStandardTrace(
    scope: BomDocumentScope,
    materialNo: string | undefined
  ): Promise<BomMaterialMasterStandardResolutionTrace | undefined> {
    if (!materialNo || !this.materialMasterGovernanceService) {
      return undefined
    }
    const resolved = await this.materialMasterGovernanceService.resolveStandardMaterial(scope, { materialNo })
    return buildMaterialMasterStandardResolutionTrace(resolved.resolution)
  }

  private scoreProfile(
    productFields: Record<string, string | undefined>,
    _productText: string,
    productFeatures: string[],
    _requestedComponents: string[],
    componentRequirements: BomComponentRequirement[],
    contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
    profile: BomProfile,
    matching: BomDocumentIntakeMatchingConfig,
    retrievalScore = 0
  ): MatchCandidateDraft {
    const fieldDifferences = buildPbomFieldDifferences(productFields, profile.fields, profile.normalizedText, matching)
    const baseScore = computePbomFieldSimilarity(fieldDifferences, matching)
    const componentComparison = compareComponents(componentRequirements, profile, matching)
    const protocolComparison = reconcileProtocolFeaturesWithComponentDifferences(
      compareTokens(productFeatures, profile.features, profile.normalizedText),
      componentComparison.componentDifferences
    )
    const differences = buildDifference(
      fieldDifferences,
      protocolComparison,
      componentComparison,
      contractTechnicalDifferences,
      matching
    )
    const statusBonus =
      isPositiveLatest(profile.root.latest) || isPositiveLatest(profile.fields['latest']) ? matching.scoring.latestBonus : 0
    const penalty = similarityPenalty(differences)
    const normalizedRetrievalScore = clamp(retrievalScore, 0, 1)
    const score = clamp(
      baseScore * matching.scoring.structuredWeight +
        protocolComparison.score * matching.scoring.protocolWeight +
        componentComparison.score * matching.scoring.componentWeight +
        normalizedRetrievalScore * 0.05 +
        statusBonus -
        penalty,
      0,
      1
    )
    const evidenceCoverage = computeEvidenceCoverage(differences)
    const scoreBreakdown: BomCandidateScoreBreakdown = {
      baseScore: roundScore(baseScore),
      componentScore: roundScore(componentComparison.score),
      featureCoverage: roundScore(protocolComparison.score),
      retrievalScore: roundScore(normalizedRetrievalScore),
      statusBonus: roundFormulaNumber(statusBonus),
      penalty: roundFormulaNumber(penalty),
      finalSimilarity: roundScore(score)
    }
    const similarityFormula = buildWeightedSimilarityFormula({
      baseScore,
      featureCoverage: protocolComparison.score,
      componentScore: componentComparison.score,
      retrievalScore: normalizedRetrievalScore,
      statusBonus,
      penalty,
      matching,
      finalScore: score
    })
    const confidenceFormula = buildConfidenceFormula(score, undefined, differences, matching, evidenceCoverage)
    const confidence = confidenceFormula.value
    const evidence = buildEvidence(fieldDifferences, protocolComparison.matched, componentComparison.matched)
    const candidateKey = localCandidateKey(profile.rootId)
    const candidate: MatchCandidateDraft = {
      candidateKey,
      localRootId: profile.rootId,
      detailAvailable: true,
      rootId: profile.rootId,
      itemNumber: profile.root.itemNumber,
      name: profile.root.name,
      chineseDescription: profile.root.chineseDescription,
      version: profile.root.version,
      productCode: profile.root.productCode,
      score: roundScore(score),
      confidence: roundScore(confidence),
      decision: 'no_recommendation',
      differences,
      evidence,
      scoreBreakdown,
      scoreAnalysis: buildScoreAnalysis(similarityFormula, confidenceFormula),
      evidenceCoverage,
      retrievalScores: normalizedRetrievalScore ? { knowledgebase: roundScore(normalizedRetrievalScore) } : undefined
    }

    return {
      ...candidate,
      decision: resolveCandidateDecision(confidence, candidate, matching)
    }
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
      matching: overrideConfig?.matching ?? pluginConfig.matching
    })
  }

  private materialScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private productProfileScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private matchScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }
}

function serializeMatch(
  entity: BomContractProductMatch | BomReferenceMatch,
  fallback?: BomContractProductMatch | BomReferenceMatch
): BomReferenceMatch {
  const topCandidates =
    (entity as BomContractProductMatch).candidates ??
    (entity as BomReferenceMatch).topCandidates ??
    (fallback as BomContractProductMatch | undefined)?.candidates ??
    (fallback as BomReferenceMatch | undefined)?.topCandidates ??
    []
  const differences = entity.differences ?? fallback?.differences ?? emptyDifference([], [])
  const scoreAnalysis = hydrateScoreAnalysisDetails(entity.scoreAnalysis ?? fallback?.scoreAnalysis, differences)
  const hydratedTopCandidates = topCandidates.map((candidate) => {
    const candidateScoreAnalysis = hydrateScoreAnalysisDetails(candidate.scoreAnalysis, candidate.differences)
    return candidateScoreAnalysis
      ? {
          ...candidate,
          scoreAnalysis: candidateScoreAnalysis
        }
      : candidate
  })
  return {
    id: entity.id,
    runId: entity.runId ?? fallback?.runId ?? '',
    contractNo: entity.contractNo ?? fallback?.contractNo,
    documentName: entity.documentName ?? fallback?.documentName,
    lineNo: entity.lineNo ?? fallback?.lineNo ?? '',
    product: entity.product ?? fallback?.product ?? {},
    retrievalProvider: entity.retrievalProvider ?? fallback?.retrievalProvider ?? 'internal',
    requestedRetrievalProvider: entity.requestedRetrievalProvider ?? fallback?.requestedRetrievalProvider,
    recommendedRootId: entity.recommendedRootId ?? fallback?.recommendedRootId,
    recommendedCandidateKey: entity.recommendedCandidateKey ?? fallback?.recommendedCandidateKey,
    recommendedItemNumber: entity.recommendedItemNumber ?? fallback?.recommendedItemNumber,
    recommendedVersion: entity.recommendedVersion ?? fallback?.recommendedVersion,
    recommendedName: entity.recommendedName ?? fallback?.recommendedName,
    similarity: roundScore(entity.similarity ?? fallback?.similarity ?? 0),
    confidence: roundScore(entity.confidence ?? fallback?.confidence ?? 0),
    decision: entity.decision ?? fallback?.decision ?? 'no_recommendation',
    topCandidates: hydratedTopCandidates,
    scoreAnalysis,
    differences,
    evidence: entity.evidence ?? fallback?.evidence ?? [],
    trace: entity.trace ?? fallback?.trace,
    reviewSuggestion: entity.reviewSuggestion ?? fallback?.reviewSuggestion ?? '',
    reviewStatus: entity.reviewStatus ?? fallback?.reviewStatus ?? 'pending',
    selectedRootId: entity.selectedRootId ?? fallback?.selectedRootId,
    selectedCandidateKey: entity.selectedCandidateKey ?? fallback?.selectedCandidateKey,
    agentReview: entity.agentReview ?? fallback?.agentReview,
    reviewComment: entity.reviewComment ?? fallback?.reviewComment,
    createdAt: entity.createdAt ?? fallback?.createdAt,
    updatedAt: entity.updatedAt ?? fallback?.updatedAt
  }
}

function buildContractReviewReference(match: BomContractProductMatch) {
  const product = match.product ?? {}
  return {
    matchId: match.id,
    contractNo: match.contractNo,
    documentName: match.documentName,
    lineNo: match.lineNo,
    product,
    technicalAttributes: product.technicalAttributes ?? [],
    technicalDifferences: product.technicalDifferences ?? [],
    protocolFeatures: product.protocolFeatures ?? [],
    rawText: product.rawText
  }
}

function buildAlgorithmReviewReference(match: BomContractProductMatch, candidates: BomReferenceCandidate[]) {
  return {
    matchId: match.id,
    recommendedCandidateKey: match.recommendedCandidateKey,
    recommendedRootId: match.recommendedRootId,
    recommendedItemNumber: match.recommendedItemNumber,
    recommendedVersion: match.recommendedVersion,
    recommendedName: match.recommendedName,
    similarity: match.similarity,
    confidence: match.confidence,
    scoreAnalysis: match.scoreAnalysis,
    decision: match.decision,
    reviewSuggestion: match.reviewSuggestion,
    differences: match.differences,
    evidence: (match.evidence ?? []).slice(0, 80),
    topCandidates: candidates.map(summarizeCandidateForReview)
  }
}

function buildCandidateReviewReference(
  candidate: BomReferenceCandidate,
  profile: BomProfile | undefined,
  tree: ReturnType<typeof buildMaterialTreeForDetail>
) {
  return {
    candidate: summarizeCandidateForReview(candidate),
    differences: candidate.differences,
    evidence: (candidate.evidence ?? []).slice(0, 80),
    scoreBreakdown: candidate.scoreBreakdown,
    retrievalScores: candidate.retrievalScores,
    profile: profile ? buildProfileReviewReference(profile) : null,
    bomTreeDifferenceRows: collectMaterialTreeDifferenceRows(tree)
  }
}

function buildProfileReviewReference(profile: BomProfile) {
  return {
    root: summarizeMaterialItem(profile.root),
    canonicalProfile: {
      ...profile.canonicalProfile,
      componentFacts: profile.canonicalProfile.componentFacts.slice(0, 120)
    },
    fields: profile.fields,
    features: profile.features,
    components: profile.components,
    itemCount: profile.items.length
  }
}

function summarizeCandidateForReview(candidate: BomReferenceCandidate) {
  return {
    rank: candidate.rank,
    provider: candidate.provider,
    providers: candidate.providers,
    candidateKey: candidate.candidateKey,
    localRootId: candidate.localRootId,
    externalRootId: candidate.externalRootId,
    detailAvailable: candidate.detailAvailable,
    rootId: candidate.rootId,
    itemNumber: candidate.itemNumber,
    name: candidate.name,
    chineseDescription: candidate.chineseDescription,
    version: candidate.version,
    productCode: candidate.productCode,
    score: candidate.score,
    confidence: candidate.confidence,
    decision: candidate.decision,
    evidenceCoverage: candidate.evidenceCoverage,
    scoreBreakdown: candidate.scoreBreakdown,
    scoreAnalysis: candidate.scoreAnalysis
  }
}

function collectMaterialTreeDifferenceRows(tree: ReturnType<typeof buildMaterialTreeForDetail>) {
  const rows: Array<Record<string, unknown>> = []
  const visit = (items: Array<Record<string, any>>) => {
    items.forEach((item) => {
      const differenceMarkers = item['differenceMarkers']
      if (differenceMarkers?.length) {
        rows.push({
          ...summarizeMaterialItem(item),
          itemPath: item['itemPath'],
          differenceStatuses: item['differenceStatuses'],
          differenceMarkers
        })
      }
      if (Array.isArray(item['children'])) {
        visit(item['children'])
      }
    })
  }
  visit(tree as Array<Record<string, any>>)
  return rows.slice(0, 120)
}

function summarizeMaterialItem(item: Partial<BomMaterialItem>) {
  return {
    id: item.id,
    parentId: item.parentId,
    rootId: item.rootId,
    structureLevel: item.structureLevel,
    sortIndex: item.sortIndex,
    itemNumber: item.itemNumber,
    name: item.name,
    chineseDescription: item.chineseDescription,
    quantity: item.quantity,
    unit: item.unit,
    material: item.material,
    materialType: item.materialType,
    version: item.version,
    status: item.status,
    latest: item.latest,
    referenceDesignator: item.referenceDesignator
  }
}

function createJsonReference(label: string, source: string, value: unknown): BomMatchAiReviewChatMessage['payload']['references'][number] {
  return {
    type: 'quote',
    label,
    source,
    text: summarizeText(JSON.stringify(value, null, 2), 28000)
  }
}

function buildMatchAiReviewPrompt(match: BomContractProductMatch, candidateCount: number) {
  return [
    '请复核合同成品匹配结果，并基于随消息引用的结构化数据给出 BOM 候选推荐。',
    '',
    '工作要求：',
    '1. 只能从引用中的候选 BOM 选择 recommendedCandidateKey，不能编造候选、BOM值或物料行。',
    '2. Agent 推荐只作为复核推荐，不代表最终采纳；最终采纳仍由用户在 BOM 匹配表中点击。',
    '3. 重点比较合同目标画像、算法匹配结论、字段差异、组件差异、BOM树差异行和证据。',
    '4. 必须说明是否同意算法第一候选、推荐理由、不推荐其他候选的原因，以及仍需人工确认的问题。',
    '5. 完成后必须调用 bom_save_contract_match_ai_review 回写结构化复核结果。',
    '',
    '回写要求：',
    `- matchId: ${match.id}`,
    '- decision 只能为 agree_with_algorithm、override_algorithm、no_recommendation、needs_human_review 之一。',
    '- recommendedCandidateKey 必须来自候选引用；若无法推荐则留空并说明原因。',
    '- summary 用 1-3 句话概括复核结论。',
    '- candidateAssessments 逐个说明主要候选优劣。',
    '- differenceReasons 写清关键字段/组件差异理由。',
    '- openQuestions 写需要人工确认的问题。',
    '',
    `本次引用包含 ${candidateCount} 个候选 BOM。`
  ].join('\n')
}

function clampOptionalInteger(value: number | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(min, Math.min(max, Math.floor(value)))
}

function normalizeScore(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? roundScore(Math.max(0, Math.min(1, value))) : undefined
}

function normalizeCandidateAssessments(items: BomMatchAgentReview['candidateAssessments']) {
  return (items ?? [])
    .filter((item) => item && normalizeOptionalString(item.candidateKey))
    .slice(0, 20)
    .map((item) => ({
      candidateKey: normalizeOptionalString(item.candidateKey) ?? '',
      rank: typeof item.rank === 'number' && Number.isFinite(item.rank) ? item.rank : undefined,
      itemNumber: normalizeOptionalString(item.itemNumber),
      summary: normalizeOptionalString(item.summary),
      strengths: uniqueTokens(item.strengths ?? []),
      risks: uniqueTokens(item.risks ?? []),
      differenceSummary: normalizeOptionalString(item.differenceSummary)
    }))
}

function normalizeDifferenceReasons(items: BomMatchAgentReview['differenceReasons']) {
  return (items ?? [])
    .filter((item) => item && normalizeOptionalString(item.reason))
    .slice(0, 40)
    .map((item) => ({
      category: normalizeOptionalString(item.category),
      field: normalizeOptionalString(item.field),
      component: normalizeOptionalString(item.component),
      targetValue: normalizeOptionalString(item.targetValue),
      bomValue: normalizeOptionalString(item.bomValue),
      status: normalizeOptionalString(item.status),
      reason: normalizeOptionalString(item.reason) ?? '',
      evidence: uniqueTokens(item.evidence ?? []).slice(0, 8)
    }))
}

function compareMatchLineNo(left: BomContractProductMatch, right: BomContractProductMatch) {
  const leftKey = lineNoSortKey(left.lineNo ?? left.product?.lineNo)
  const rightKey = lineNoSortKey(right.lineNo ?? right.product?.lineNo)
  if (leftKey.rank !== rightKey.rank) {
    return leftKey.rank - rightKey.rank
  }
  if (leftKey.number !== rightKey.number) {
    return leftKey.number - rightKey.number
  }
  return leftKey.text.localeCompare(rightKey.text, undefined, {
    numeric: true,
    sensitivity: 'base'
  })
}

function lineNoSortKey(value: string | number | undefined) {
  const text = String(value ?? '').trim()
  const number = Number(text.match(/\d+(?:\.\d+)?/)?.[0] ?? Number.POSITIVE_INFINITY)
  return {
    rank: Number.isFinite(number) ? 0 : 1,
    number,
    text
  }
}

function mergeRecallCandidates(
  candidates: MatchCandidateDraft[],
  matching: BomDocumentIntakeMatchingConfig,
  traces: BomCandidateMergeTrace[] = []
): MatchCandidateDraft[] {
  const byRootId = new Map<string, MatchCandidateDraft>()
  candidates.forEach((candidate) => {
    const key = candidateDedupeKey(candidate)
    const existing = byRootId.get(key)
    if (!existing) {
      const normalized = normalizeCandidateProviders(candidate)
      traces.push({
        candidateKey: normalized.candidateKey,
        dedupeKey: key,
        providers: normalized.providers ?? [],
        providerScores: normalized.retrievalScores,
        selectedProvider: normalized.provider,
        finalScore: roundScore(normalized.score),
        finalConfidence: roundScore(normalized.confidence),
        mergeBonus: 0,
        reason: 'first candidate for this dedupe key'
      })
      byRootId.set(key, normalized)
      return
    }

    const providers = uniqueTokens([
      ...(existing.providers ?? (existing.provider ? [existing.provider] : [])),
      ...(candidate.providers ?? (candidate.provider ? [candidate.provider] : []))
    ]) as BomRecallProviderName[]
    const best =
      candidate.confidence > existing.confidence || (candidate.confidence === existing.confidence && candidate.score > existing.score)
        ? candidate
        : existing
    const mergeBonus = providerMergeBonus(providers, matching)
    const mergedScore = roundScore(clamp(Math.max(existing.score, candidate.score) + mergeBonus, 0, 1))
    const similarityFormula = buildProviderMergeSimilarityFormula({
      existingScore: existing.score,
      candidateScore: candidate.score,
      providers,
      matching,
      finalScore: mergedScore
    })
    const confidenceFormula = buildConfidenceFormula(
      mergedScore,
      undefined,
      best.differences,
      matching,
      best.evidenceCoverage ?? computeEvidenceCoverage(best.differences)
    )
    const confidence = confidenceFormula.value
    const retrievalScores = {
      ...(existing.retrievalScores ?? {}),
      ...(candidate.retrievalScores ?? {})
    }
    traces.push({
      candidateKey: best.candidateKey,
      dedupeKey: key,
      providers,
      providerScores: retrievalScores,
      selectedProvider: best.provider,
      existingCandidateKey: existing.candidateKey,
      incomingCandidateKey: candidate.candidateKey,
      beforeScore: roundScore(existing.score),
      incomingScore: roundScore(candidate.score),
      finalScore: mergedScore,
      finalConfidence: roundScore(confidence),
      mergeBonus: roundFormulaNumber(mergeBonus),
      reason:
        mergeBonus > 0
          ? `merged duplicate candidate recalled by ${providers.join(', ')}`
          : 'merged duplicate candidate without provider bonus'
    })
    byRootId.set(key, {
      ...best,
      score: mergedScore,
      confidence: roundScore(confidence),
      decision: resolveCandidateDecision(confidence, best, matching),
      provider: providers[0],
      providers,
      evidence: uniqueEvidence([...(existing.evidence ?? []), ...(candidate.evidence ?? [])]),
      retrievalScores,
      scoreAnalysis: buildScoreAnalysis(similarityFormula, confidenceFormula)
    })
  })
  return [...byRootId.values()]
}

function candidateDedupeKey(candidate: MatchCandidateDraft): string {
  return candidate.localRootId || normalize(candidate.itemNumber) || normalize(candidate.productCode) || candidate.rootId
}

function providerMergeBonus(providers: BomRecallProviderName[], matching: BomDocumentIntakeMatchingConfig): number {
  if (providers.length >= 3) {
    return matching.merge.threeProviderBonus
  }
  return providers.length > 1 ? matching.merge.twoProviderBonus : 0
}

function fieldWeight(
  rule: { field: BomDocumentIntakeMatchField } | undefined,
  matching: BomDocumentIntakeMatchingConfig
): number {
  return rule ? (matching.fieldWeights[rule.field] ?? 0) : 0
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function normalizeCandidateProviders(candidate: MatchCandidateDraft): MatchCandidateDraft {
  const providers = uniqueTokens(
    candidate.providers ?? (candidate.provider ? [candidate.provider] : [])
  ) as BomRecallProviderName[]
  return {
    ...candidate,
    provider: providers[0] ?? candidate.provider,
    providers
  }
}

function buildKnowledgebaseQuery(
  productFields: Record<string, string | undefined>,
  _productText: string,
  _productFeatures: string[],
  _requestedComponents: string[]
) {
  const structuredFields = SPEC_RULES.map((rule) =>
    productFields[rule.field] ? `${rule.label}: ${productFields[rule.field]}` : undefined
  ).filter(Boolean)
  return [
    '合同成品PBOM基本属性匹配',
    ...structuredFields
  ]
    .filter(Boolean)
    .join('\n')
}

function findLocalProfileForKnowledgeDocument(
  profiles: BomProfile[],
  input: {
    rootId?: string
    itemNumber?: string
    version?: string
    productCode?: string
  }
): { profile: BomProfile; method: NonNullable<BomKnowledgebaseRecallDocumentTrace['mappingMethod']> } | undefined {
  if (input.rootId) {
    const profile = profiles.find((item) => item.rootId === input.rootId)
    if (profile) {
      return { profile, method: 'rootId' }
    }
  }
  if (input.itemNumber) {
    const profile = profiles.find(
      (item) =>
        item.root.itemNumber === input.itemNumber &&
        (!input.version || !item.root.version || item.root.version === input.version)
    )
    if (profile) {
      return { profile, method: 'itemNumberVersion' }
    }
  }
  if (input.productCode) {
    const profile = profiles.find((item) => item.root.productCode === input.productCode)
    if (profile) {
      return { profile, method: 'productCode' }
    }
  }
  return undefined
}

function buildMaterialMasterStandardResolutionTrace(resolution: {
  materialMasterId?: string
  materialNo?: string
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  mappingId?: string
  method: BomMaterialMasterStandardResolutionTrace['method']
}): BomMaterialMasterStandardResolutionTrace | undefined {
  if (resolution.method === 'none') {
    return undefined
  }
  return {
    method: resolution.method,
    sourceMaterialMasterId: resolution.materialMasterId,
    sourceMaterialNo: resolution.materialNo,
    standardMaterialMasterId: resolution.standardMaterialMasterId,
    standardMaterialNo: resolution.standardMaterialNo,
    mappingId: resolution.mappingId
  }
}

function buildKnowledgebaseDocumentTrace(
  doc: KnowledgebaseDocument,
  index: number,
  matching: BomDocumentIntakeMatchingConfig
): BomKnowledgebaseRecallDocumentTrace {
  const metadata = doc.metadata ?? {}
  return {
    rank: index + 1,
    score: knowledgeDocumentScore(metadata, index, matching),
    title: metadataString(metadata, ['title', 'name', 'itemNumber']),
    rootId: metadataString(metadata, ['rootId', 'bomRootId', 'bom_root_id']),
    itemNumber: metadataString(metadata, ['itemNumber', 'materialNo', 'materialNumber']),
    version: metadataString(metadata, ['version']),
    productCode: metadataString(metadata, ['productCode']),
    chunkType: metadataString(metadata, ['chunkType']),
    componentGroup: metadataString(metadata, ['componentGroup', 'componentGroupLabel']),
    contentPreview: summarizeText(doc.pageContent, 260),
    metadata: buildKnowledgebaseTraceMetadata(metadata)
  }
}

function buildKnowledgebaseTraceMetadata(metadata: KnowledgebaseDocumentMetadata) {
  const result: NonNullable<BomKnowledgebaseRecallDocumentTrace['metadata']> = {}
  const setValue = (key: string, value: string | number | boolean | string[] | null | undefined) => {
    if (value === undefined || (Array.isArray(value) && !value.length)) {
      return
    }
    result[key] = value
  }
  setValue('documentType', metadataString(metadata, ['documentType']))
  setValue('indexVersion', firstFiniteNumber(metadata['indexVersion']))
  setValue('source', metadataString(metadata, ['source']))
  setValue('rootId', metadataString(metadata, ['rootId', 'bomRootId', 'bom_root_id']))
  setValue('itemNumber', metadataString(metadata, ['itemNumber', 'materialNo', 'materialNumber']))
  setValue('version', metadataString(metadata, ['version']))
  setValue('productCode', metadataString(metadata, ['productCode']))
  setValue('chunkType', metadataString(metadata, ['chunkType']))
  setValue('componentGroup', metadataString(metadata, ['componentGroup', 'componentGroupLabel']))
  setValue('features', metadataStringList(metadata, ['features', 'featureKeys']))
  setValue('components', metadataStringList(metadata, ['components', 'componentGroups']))
  setValue('score', firstFiniteNumber(metadata['relevanceScore'], metadata['score'], metadata['similarity']))
  return result
}

function buildKnowledgebaseMetadataCandidate(
  rootId: string,
  metadata: Record<string, any>,
  pageContent: string,
  productFields: Record<string, string | undefined>,
  _productText: string,
  _productFeatures: string[],
  _requestedComponents: string[],
  _componentRequirements: BomComponentRequirement[],
  _contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
  matching: BomDocumentIntakeMatchingConfig
): MatchCandidateDraft {
  const fields = buildMetadataBomFields(metadata, pageContent)
  const normalizedText = normalize([pageContent, ...Object.values(fields)].join(' '))
  const fieldDifferences = buildPbomFieldDifferences(productFields, fields, normalizedText, matching)
  const structuredScore = computePbomFieldSimilarity(fieldDifferences, matching)
  const differences = buildPbomDifference(fieldDifferences, matching)
  const score = clamp(structuredScore, 0, 1)
  const evidenceCoverage = computePbomEvidenceCoverage(fieldDifferences)
  const similarityFormula = buildPbomSimilarityFormula({
    fieldDifferences,
    matching,
    finalScore: score
  })
  const confidenceFormula = buildPbomConfidenceFormula(score, evidenceCoverage)
  const confidence = confidenceFormula.value
  const candidateKey = externalCandidateKey(rootId)

  return {
    candidateKey,
    externalRootId: rootId,
    detailAvailable: false,
    rootId,
    itemNumber: metadataString(metadata, ['itemNumber', 'materialNo', 'materialNumber']),
    name: metadataString(metadata, ['name', 'title']),
    chineseDescription: metadataString(metadata, ['chineseDescription', 'description']),
    version: metadataString(metadata, ['version']),
    productCode: metadataString(metadata, ['productCode']),
    score: roundScore(score),
    confidence: roundScore(confidence),
    decision: 'no_recommendation',
    differences,
    evidence: buildEvidence(fieldDifferences, [], []),
    scoreBreakdown: {
      baseScore: roundScore(structuredScore),
      componentScore: 0,
      featureCoverage: roundScore(evidenceCoverage),
      retrievalScore: 0,
      statusBonus: 0,
      penalty: 0,
      finalSimilarity: roundScore(score)
    },
    scoreAnalysis: buildScoreAnalysis(similarityFormula, confidenceFormula),
    evidenceCoverage
  }
}

function buildOntologyCandidate(
  candidate: OntologyPbomRecallCandidate,
  productFields: Record<string, string | undefined>,
  _productText: string,
  _productFeatures: string[],
  _requestedComponents: string[],
  _componentRequirements: BomComponentRequirement[],
  _contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
  matching: BomDocumentIntakeMatchingConfig
): MatchCandidateDraft {
  const matchedFeatureByKey = new Map((candidate.matchedFeatures ?? []).map((feature) => [feature.key, feature]))
  const ontologyText = normalize(
    [
      candidate.itemNumber,
      candidate.name,
      candidate.chineseDescription,
      candidate.productCode,
      ...(candidate.matchedComponentGroups ?? []),
      ...(candidate.evidence ?? []).map((item) => item.text)
    ].join(' ')
  )
  const fieldDifferences = SPEC_RULES.map((rule) => {
    const contractValue = productFields[rule.field]
    const matchedFeature = matchedFeatureByKey.get(rule.field)
    const bomValue = matchedFeature?.candidate
    const score = contractValue
      ? matchedFeature
        ? matchedFeature.score
        : compareField(contractValue, bomValue, ontologyText, matching, rule.kind)
      : bomValue
        ? matching.fieldScoring.candidateOnlyScore
        : 0
    return {
      field: rule.field,
      label: rule.label,
      contractValue,
      bomValue,
      score: roundScore(score),
      matched: score >= matching.fieldScoring.matchedThreshold
    }
  })
  const differences = buildPbomDifference(fieldDifferences, matching)
  const score = clamp(computePbomFieldSimilarity(fieldDifferences, matching), 0, 1)
  const evidenceCoverage = computePbomEvidenceCoverage(fieldDifferences)
  const similarityFormula = buildPbomSimilarityFormula({
    fieldDifferences,
    matching,
    finalScore: score
  })
  const confidenceFormula = buildPbomConfidenceFormula(score, evidenceCoverage)
  const confidence = confidenceFormula.value
  const ontologyEvidence: BomMatchEvidence[] = [
    ...buildEvidence(fieldDifferences, [], []),
    {
      label: '本体召回',
      source: 'ontology',
      bomValue: candidate.itemNumber ?? candidate.name ?? candidate.rootId,
      text: [
        `score=${roundScore(candidate.score)}`,
        ...(candidate.evidence ?? []).map((item) => item.text).filter(Boolean)
      ].join(' | ')
    }
  ]

  return {
    candidateKey: externalCandidateKey(candidate.rootId),
    externalRootId: candidate.rootId,
    detailAvailable: false,
    rootId: candidate.rootId,
    itemNumber: candidate.itemNumber ?? undefined,
    name: candidate.name ?? undefined,
    chineseDescription: candidate.chineseDescription ?? undefined,
    version: candidate.version ?? undefined,
    productCode: candidate.productCode ?? undefined,
    score: roundScore(score),
    confidence: roundScore(confidence),
    decision: 'no_recommendation',
    differences,
    evidence: uniqueEvidence(ontologyEvidence),
    provider: 'ontology',
    providers: ['ontology'],
    scoreBreakdown: {
      baseScore: roundScore(score),
      componentScore: 0,
      featureCoverage: roundScore(evidenceCoverage),
      retrievalScore: 0,
      statusBonus: 0,
      penalty: 0,
      finalSimilarity: roundScore(score)
    },
    scoreAnalysis: buildScoreAnalysis(similarityFormula, confidenceFormula),
    evidenceCoverage,
    retrievalScores: {
      ontology: roundScore(candidate.score)
    }
  }
}

function buildMetadataBomFields(
  metadata: Record<string, any>,
  pageContent: string
): Record<string, string | undefined> {
  return {
    model: firstPresent(metadataString(metadata, ['model', 'productModel']), extractModel(pageContent)),
    frameSize: firstPresent(metadataString(metadata, ['frameSize', 'frame']), extractFrameSize(pageContent)),
    powerKw: firstPresent(metadataString(metadata, ['powerKw', 'power', 'capacityKw']), extractPowerKw(pageContent)),
    poles: firstPresent(metadataString(metadata, ['poles']), extractPoles(pageContent)),
    voltage: firstPresent(metadataString(metadata, ['voltage']), extractVoltage(pageContent)),
    frequency: firstPresent(metadataString(metadata, ['frequency']), extractFrequency(pageContent)),
    insulationClass: firstPresent(metadataString(metadata, ['insulationClass']), extractInsulationClass(pageContent)),
    explosionProofGrade: firstPresent(
      metadataString(metadata, ['explosionProofGrade']),
      extractExplosionProofGrade(pageContent)
    ),
    coolingMethod: firstPresent(metadataString(metadata, ['coolingMethod']), extractCoolingMethod(pageContent)),
    environment: firstPresent(metadataString(metadata, ['environment']), extractEnvironment(pageContent)),
    protectionGrade: firstPresent(metadataString(metadata, ['protectionGrade']), extractProtectionGrade(pageContent)),
    mountingMode: firstPresent(metadataString(metadata, ['mountingMode']), extractMountingMode(pageContent)),
    rotationDirection: firstPresent(
      metadataString(metadata, ['rotationDirection']),
      extractRotationDirection(pageContent)
    ),
    terminalBoxInletMode: firstPresent(
      metadataString(metadata, ['terminalBoxInletMode', 'terminalBoxInlet']),
      extractTerminalBoxInletMode(pageContent)
    ),
    terminalBoxPosition: firstPresent(
      metadataString(metadata, ['terminalBoxPosition', 'terminalBox']),
      extractTerminalBoxPosition(pageContent)
    ),
    latest: metadataString(metadata, ['latest']),
    status: metadataString(metadata, ['status']),
    version: metadataString(metadata, ['version'])
  }
}

function buildKnowledgebaseChunks(profile: BomProfile): BomKnowledgebaseChunk[] {
  const baseMetadata = buildKnowledgebaseMetadata(profile)
  const versionKey = normalize(profile.root.version) || 'none'
  const writeKeyPrefix = buildKnowledgebaseWriteKeyPrefix(profile.rootId)
  return [
    {
      title: `BOM ${profile.root.itemNumber ?? profile.rootId} ${profile.root.name ?? ''}`.trim(),
      text: buildKnowledgebaseRootText(profile),
      metadata: {
        ...baseMetadata,
        chunkType: 'root'
      },
      writeKey: `${writeKeyPrefix}${versionKey}:root`
    }
  ]
}

function buildKnowledgebaseWriteKeyPrefix(rootId: string) {
  return `${BOM_PRODUCT_PROFILE_DOCUMENT_TYPE}:v2:${rootId}:`
}

function buildKnowledgebaseMetadata(profile: BomProfile): BomKnowledgebaseMetadata {
  return {
    documentType: BOM_PRODUCT_PROFILE_DOCUMENT_TYPE,
    indexVersion: 2,
    source: 'local-bom-tree',
    rootId: profile.rootId,
    itemNumber: profile.root.itemNumber ?? null,
    name: profile.root.name ?? null,
    chineseDescription: profile.root.chineseDescription ?? null,
    version: profile.root.version ?? null,
    productCode: profile.root.productCode ?? null,
    model: profile.fields['model'] ?? null,
    frameSize: profile.fields['frameSize'] ?? null,
    powerKw: profile.fields['powerKw'] ?? null,
    poles: profile.fields['poles'] ?? null,
    voltage: profile.fields['voltage'] ?? null,
    frequency: profile.fields['frequency'] ?? null,
    insulationClass: profile.fields['insulationClass'] ?? null,
    explosionProofGrade: profile.fields['explosionProofGrade'] ?? null,
    coolingMethod: profile.fields['coolingMethod'] ?? null,
    environment: profile.fields['environment'] ?? null,
    protectionGrade: profile.fields['protectionGrade'] ?? null,
    mountingMode: profile.fields['mountingMode'] ?? null,
    rotationDirection: profile.fields['rotationDirection'] ?? null,
    terminalBoxInletMode: profile.fields['terminalBoxInletMode'] ?? null,
    terminalBoxPosition: profile.fields['terminalBoxPosition'] ?? null,
    latest: profile.root.latest ?? null,
    status: profile.root.status ?? null,
    features: profile.features,
    featureKeys: profile.features,
    components: profile.components,
    componentGroups: profile.canonicalProfile.componentGroups,
    itemCount: profile.items.length
  }
}

function buildKnowledgebaseRootText(profile: BomProfile) {
  const fieldLines = SPEC_RULES.map((rule) =>
    profile.fields[rule.field] ? `${rule.label}: ${profile.fields[rule.field]}` : undefined
  ).filter(Boolean)
  const componentSummary = summarizeComponentFacts(profile.componentFacts)
  return [
    'BOM成品根节点',
    '索引版本: v2',
    `rootId: ${profile.rootId}`,
    profile.root.itemNumber ? `物料编码: ${profile.root.itemNumber}` : undefined,
    profile.root.name ? `名称: ${profile.root.name}` : undefined,
    profile.root.chineseDescription ? `中文描述: ${profile.root.chineseDescription}` : undefined,
    profile.root.productCode ? `产品代码: ${profile.root.productCode}` : undefined,
    profile.root.version ? `版本: ${profile.root.version}` : undefined,
    ...fieldLines,
    profile.canonicalProfile.aliases.length ? `标准化别名: ${profile.canonicalProfile.aliases.join(', ')}` : undefined,
    profile.features.length ? `协议特征: ${profile.features.join(', ')}` : undefined,
    profile.components.length ? `组件组: ${profile.components.join(', ')}` : undefined,
    componentSummary ? `组件事实摘要: ${componentSummary}` : undefined,
    `BOM摘要: ${summarizeText(profile.text, 1800)}`
  ]
    .filter(Boolean)
    .join('\n')
}

function knowledgeDocumentScore(
  metadata: Record<string, any>,
  index: number,
  matching: BomDocumentIntakeMatchingConfig
) {
  const raw = firstFiniteNumber(metadata['relevanceScore'], metadata['score'], metadata['similarity'])
  if (raw == null) {
    return roundScore(
      clamp(
        matching.recall.fallbackScoreStart - index * matching.recall.fallbackScoreStep,
        matching.recall.fallbackScoreMin,
        matching.recall.fallbackScoreStart
      )
    )
  }
  if (raw > 1 && raw <= 100) {
    return roundScore(raw / 100)
  }
  if (raw < 0 && raw >= -1) {
    return roundScore(1 + raw)
  }
  return roundScore(raw)
}

function metadataString(metadata: Record<string, any>, keys: string[]) {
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

function metadataStringList(metadata: Record<string, any>, keys: string[]) {
  const values: string[] = []
  keys.forEach((key) => {
    const value = metadata[key]
    if (Array.isArray(value)) {
      values.push(...value.map((item) => String(item)))
    } else if (typeof value === 'string') {
      values.push(...value.split(/[,，;；\n]/))
    }
  })
  return uniqueTokens(values)
}

function firstFiniteNumber(...values: any[]) {
  for (const value of values) {
    const number = typeof value === 'number' ? value : Number(value)
    if (Number.isFinite(number)) {
      return number
    }
  }
  return undefined
}

function summarizeText(value: string | undefined, maxLength: number) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

function uniqueEvidence(items: BomMatchEvidence[]) {
  const seen = new Set<string>()
  const result: BomMatchEvidence[] = []
  items.forEach((item) => {
    const key = [item.source, item.field, item.label, item.contractValue, item.bomValue, item.text].join('|')
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(item)
  })
  return result.slice(0, 20)
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function buildProductFields(product: BomContractProductLine): Record<string, string | undefined> {
  const productText = buildProductText(product)
  const technicalAttributes = effectiveTechnicalAttributes(product)
  const terminalBoxAttribute = technicalAttributes.find((item) => item.key === 'terminalBoxPosition')
  return {
    model: firstPresent(product.model, extractModel(productText)),
    frameSize: firstPresent(product.frameSize, extractFrameSize(productText)),
    powerKw: firstPresent(product.capacityKw, product.power, extractPowerKw(productText)),
    poles: firstPresent(product.poles, extractPoles(productText)),
    voltage: firstPresent(product.voltage, extractVoltage(productText)),
    frequency: firstPresent(product.frequency, extractFrequency(productText)),
    insulationClass: firstPresent(product.insulationClass, extractInsulationClass(productText)),
    explosionProofGrade: firstPresent(product.explosionProofGrade, extractExplosionProofGrade(productText)),
    coolingMethod: firstPresent(product.coolingMethod, extractCoolingMethod(productText)),
    environment: firstPresent(product.environment, extractEnvironment(productText)),
    protectionGrade: firstPresent(product.protectionGrade, extractProtectionGrade(productText)),
    mountingMode: firstPresent(product.mountingMode, extractMountingMode(productText)),
    rotationDirection: firstPresent(product.rotationDirection, extractRotationDirection(productText)),
    terminalBoxInletMode: firstPresent(
      product.terminalBoxInletMode,
      extractTerminalBoxInletMode(productText)
    ),
    terminalBoxPosition: firstPresent(
      product.terminalBoxPosition,
      terminalBoxAttribute?.value,
      extractTerminalBoxPosition(productText)
    )
  }
}

function buildBomText(root: BomMaterialItem, items: BomMaterialItem[]) {
  const rootText = [
    root.itemNumber,
    root.name,
    root.chineseDescription,
    root.finishedProduct,
    root.finishedProductDescription,
    root.productCode,
    root.version,
    root.bomDescription,
    root.bomRemark,
    root.material,
    root.materialType,
    root.status,
    root.latest
  ]
  const childText = items.flatMap((item) => [
    item.itemNumber,
    item.name,
    item.chineseDescription,
    item.quantity,
    item.unit,
    item.version,
    item.material,
    item.materialType,
    item.remark,
    item.bomDescription,
    item.bomRemark,
    item.referenceDesignator
  ])
  return joinText([...rootText, ...childText])
}

function buildProductText(product: BomContractProductLine) {
  const technicalAttributes = effectiveTechnicalAttributes(product)
  return joinText([
    product.productName,
    product.model,
    product.frameSize,
    product.capacityKw,
    product.power,
    product.poles,
    product.voltage,
    product.frequency,
    product.insulationClass,
    product.explosionProofGrade,
    product.coolingMethod,
    product.environment,
    product.protectionGrade,
    product.mountingMode,
    product.rotationDirection,
    product.terminalBoxInletMode,
    product.terminalBoxPosition,
    product.quantity,
    product.remark,
    product.technicalAgreement,
    product.rawText,
    ...(product.protocolFeatures ?? []),
    ...technicalAttributes.flatMap((attribute) => [
      attribute.label,
      attribute.value,
      attribute.normalizedValue,
      attribute.category,
      attribute.evidenceText
    ])
  ])
}

function buildTargetComponentRequirements(product: BomContractProductLine, requestedComponents: string[]) {
  const requirements: BomComponentRequirement[] = []
  for (const attribute of effectiveTechnicalAttributes(product)) {
    const mapped = technicalAttributeToComponentRequirement(attribute)
    if (mapped) {
      requirements.push(mapped)
    }
  }
  for (const component of requestedComponents) {
    const componentKey = componentKeyFromLabel(component)
    requirements.push({
      component,
      componentKey,
      featureKey: componentKey,
      evidenceText: component
    })
  }
  return dedupeComponentRequirements(requirements)
}

function technicalAttributeToComponentRequirement(
  attribute: BomContractProductTechnicalAttribute
): BomComponentRequirement | undefined {
  if (!attribute.key) {
    return undefined
  }
  const value = attribute.normalizedValue || attribute.value
  const controlledFeature = Boolean(
    attribute.matchMode ||
    attribute.requiredForMatch !== undefined ||
    attribute.missingPolicy
  )
  const componentKey = controlledFeature
    ? `feature:${normalize(attribute.key)}`
    : componentKeyFromAttribute(attribute.key, attribute.label, value) ?? `feature:${normalize(attribute.key)}`
  const componentValue = value && (controlledFeature || !isGenericBooleanValue(value)) ? value : undefined
  return {
    component: componentKey.startsWith('feature:')
      ? attribute.label?.trim() || attribute.key
      : componentLabel(componentKey),
    componentKey,
    featureKey: attribute.key,
    value: componentValue,
    normalizedValue: componentValue ? attribute.normalizedValue : undefined,
    quantity: quantityFromText(componentValue),
    evidenceText: attribute.evidenceText,
    matchMode: attribute.matchMode,
    requiredForMatch: attribute.requiredForMatch,
    matchWeight: attribute.matchWeight,
    missingPolicy: attribute.missingPolicy
  }
}

function compareComponents(
  requirements: BomComponentRequirement[],
  profile: BomProfile,
  matching: BomDocumentIntakeMatchingConfig
) {
  const requested = requirements.map((requirement) => componentRequirementLabel(requirement))
  if (!requirements.length) {
    return {
      score: 1,
      requested: [],
      matched: [],
      missing: [],
      uncertain: [],
      conflicts: [],
      componentDifferences: [] as BomComponentDifference[]
    }
  }
  const componentDifferences: BomComponentDifference[] = []
  const matched: string[] = []
  const missing: string[] = []
  const uncertain: string[] = []
  const conflicts: string[] = []
  let weightedScore = 0
  let totalWeight = 0
  for (const requirement of requirements) {
    const facts = profile.componentFacts.filter(
      (fact) =>
        normalize(fact.featureKey) === normalize(requirement.featureKey) ||
        fact.componentKey === requirement.componentKey ||
        normalize(fact.component).includes(normalize(requirement.component)) ||
        normalize(fact.evidenceText).includes(normalize(requirement.component))
    )
    const best = bestComponentFact(requirement, facts, profile.normalizedText, matching)
    const weight = requirement.matchWeight && requirement.matchWeight > 0 ? requirement.matchWeight : 1
    weightedScore += best.score * weight
    totalWeight += weight
    const label = componentRequirementLabel(requirement)
    if (best.classification === 'matched') {
      matched.push(label)
    } else if (best.classification === 'missing') {
      missing.push(label)
    } else if (best.classification === 'conflict') {
      conflicts.push(label)
    } else {
      uncertain.push(label)
    }
    componentDifferences.push({
      component: requirement.component,
      componentKey: requirement.componentKey,
      subcomponent: best.fact?.subcomponent,
      featureKey: requirement.featureKey,
      targetValue: requirement.value,
      bomValue: best.fact?.value,
      quantity: requirement.quantity,
      bomQuantity: best.fact?.quantity,
      bomItemId: best.fact?.itemId,
      bomItemNumber: best.fact?.itemNumber,
      bomItemName: best.fact?.subcomponent,
      bomItemPath: best.fact?.path,
      status: best.status,
      suggestion: best.suggestion,
      evidence: uniqueTokens([requirement.evidenceText, best.fact?.evidenceText]),
      targetEvidence: requirement.evidenceText ? [requirement.evidenceText] : [],
      bomEvidence: best.fact?.evidenceText ? [best.fact.evidenceText] : [],
      matchMode: requirement.matchMode,
      requiredForMatch: requirement.requiredForMatch,
      matchWeight: weight,
      missingPolicy: requirement.missingPolicy
    })
  }
  const structuredRequirements = requirements.length > 0 && requirements.every((requirement) =>
    Boolean(requirement.matchMode || requirement.requiredForMatch !== undefined || requirement.missingPolicy)
  )
  const candidateOnlyDifferences = (structuredRequirements ? [] : profile.componentFacts)
    .filter(
      (fact) =>
        !requirements.some((requirement) => requirement.componentKey === fact.componentKey) &&
        importantCandidateOnlyComponent(fact)
    )
    .slice(0, 8)
    .map((fact) => ({
      component: fact.component,
      componentKey: fact.componentKey,
      subcomponent: fact.subcomponent,
      featureKey: fact.featureKey,
      bomValue: fact.value,
      bomQuantity: fact.quantity,
      bomItemId: fact.itemId,
      bomItemNumber: fact.itemNumber,
      bomItemName: fact.subcomponent,
      bomItemPath: fact.path,
      status: '删除候选' as const,
      suggestion: '候选BOM存在该组件，目标画像未明确要求，建议人工确认是否沿用。',
      evidence: [fact.evidenceText],
      bomEvidence: [fact.evidenceText]
    }))
  return {
    score: totalWeight ? weightedScore / totalWeight : 1,
    requested: uniqueTokens(requested),
    matched: uniqueTokens(matched),
    missing: uniqueTokens(missing),
    uncertain: uniqueTokens(uncertain),
    conflicts: uniqueTokens(conflicts),
    componentDifferences: [...componentDifferences, ...candidateOnlyDifferences]
  }
}

function bestComponentFact(
  requirement: BomComponentRequirement,
  facts: BomComponentFact[],
  normalizedProfileText: string,
  matching: BomDocumentIntakeMatchingConfig
) {
  if (!facts.length) {
    if (requirement.matchMode === 'exact') {
      return {
        score: 0,
        classification: 'missing' as BomComponentMatchClassification,
        status: '新增' as const,
        suggestion: '候选 PBOM 缺少该结构化特征。'
      }
    }
    const weakTextHit =
      requirement.value && normalizedProfileText.includes(normalize(requirement.value))
        ? matching.fieldScoring.textContainsFallbackScore
        : 0
    return {
      score: weakTextHit,
      classification: weakTextHit ? ('uncertain' as BomComponentMatchClassification) : ('missing' as BomComponentMatchClassification),
      status: weakTextHit ? ('需确认' as const) : ('新增' as const),
      suggestion: weakTextHit
        ? 'BOM全文存在弱证据，但未归一到明确组件事实，建议人工核对。'
        : '目标要求在候选BOM中未找到对应组件，建议新增或更换基础BOM。'
    }
  }
  if (!requirement.value) {
    return {
      fact: facts[0],
      score: 1,
      classification: 'matched' as BomComponentMatchClassification,
      status: '沿用' as const,
      suggestion: '候选BOM包含目标要求的组件。'
    }
  }
  if (requirement.matchMode === 'exact') {
    const target = normalizeExactFeatureValue(requirement.normalizedValue ?? requirement.value)
    const exact = facts.find((fact) =>
      normalizeExactFeatureValue(fact.normalizedValue ?? fact.value) === target
    )
    if (exact) {
      return {
        fact: exact,
        score: 1,
        classification: 'matched' as BomComponentMatchClassification,
        status: '沿用' as const,
        suggestion: '候选 PBOM 的结构化特征值与目标精确一致。'
      }
    }
    return {
      fact: facts[0],
      score: 0,
      classification: 'conflict' as BomComponentMatchClassification,
      status: '替换' as const,
      suggestion: '候选 PBOM 的结构化特征值与目标不一致。'
    }
  }
  const scored = facts
    .map((fact) => {
      const factText = joinText([fact.value, fact.normalizedValue, fact.material, fact.evidenceText])
      const score = compareField(requirement.normalizedValue || requirement.value || '', factText, normalize(factText), matching)
      return { fact, score }
    })
    .sort((left, right) => right.score - left.score)
  const best = scored[0]
  if (!best || best.score <= 0) {
    const fallbackFact = facts[0]
    const explicitConflict = fallbackFact ? isExplicitComponentValueConflict(requirement, fallbackFact) : false
    return {
      fact: fallbackFact,
      score: explicitConflict ? matching.fieldScoring.componentConflictScore : matching.fieldScoring.componentUncertainScore,
      classification: explicitConflict ? ('conflict' as BomComponentMatchClassification) : ('uncertain' as BomComponentMatchClassification),
      status: explicitConflict ? ('替换' as const) : ('需确认' as const),
      suggestion: explicitConflict
        ? '候选BOM存在同类组件，但当前值与目标要求冲突，建议替换。'
        : '候选BOM存在同类组件，但属性值无法确认是否满足目标要求，建议人工确认。'
    }
  }
  if (best.score >= matching.fieldScoring.matchedThreshold) {
    const quantityStatus =
      requirement.quantity && best.fact.quantity && requirement.quantity !== best.fact.quantity
        ? ('数量调整' as const)
        : ('沿用' as const)
    return {
      fact: best.fact,
      score: quantityStatus === '数量调整' ? Math.min(best.score, 0.65) : best.score,
      classification: quantityStatus === '数量调整' ? ('uncertain' as BomComponentMatchClassification) : ('matched' as BomComponentMatchClassification),
      status: quantityStatus,
      suggestion:
        quantityStatus === '数量调整'
          ? '组件值匹配但数量不同，建议调整数量。'
          : '候选BOM组件事实满足目标要求。'
    }
  }
  return {
    fact: best.fact,
    score: Math.max(best.score, matching.fieldScoring.componentUncertainScore),
    classification: 'uncertain' as BomComponentMatchClassification,
    status: '需确认' as const,
    suggestion: '候选BOM存在弱匹配组件事实，建议人工确认是否兼容。'
  }
}

function isExplicitComponentValueConflict(requirement: BomComponentRequirement, fact: BomComponentFact) {
  const targetValue = requirement.normalizedValue || requirement.value
  const bomValue = joinText([fact.normalizedValue, fact.value, fact.material, fact.evidenceText])
  if (!targetValue || !bomValue) {
    return false
  }
  const targetBrand = knownBearingBrand(targetValue)
  const bomBrand = knownBearingBrand(bomValue)
  if (requirement.componentKey === 'bearing' && targetBrand && bomBrand) {
    return normalize(targetBrand) !== normalize(bomBrand)
  }
  const targetPaintColor = ralColor(targetValue)
  const bomPaintColor = ralColor(bomValue)
  if (requirement.componentKey === 'painting' && targetPaintColor && bomPaintColor) {
    return normalize(targetPaintColor) !== normalize(bomPaintColor)
  }
  return false
}

function knownBearingBrand(value: string | undefined) {
  return String(value ?? '').match(/\b(?:SKF|NSK|FAG|ZWZ|HRB|LYC)\b/i)?.[0]
}

function ralColor(value: string | undefined) {
  return String(value ?? '').match(/\bRAL\d{4}\b/i)?.[0]
}

function buildComponentFacts(root: BomMaterialItem, items: BomMaterialItem[], matching: BomDocumentIntakeMatchingConfig) {
  const facts: BomComponentFact[] = []
  items.forEach((item, index) => {
    const rowText = joinText([
      item.itemNumber,
      item.name,
      item.chineseDescription,
      item.material,
      item.materialType,
      item.remark,
      item.bomDescription,
      item.bomRemark,
      item.referenceDesignator
    ])
    const componentGroups = matching.componentKeywords.filter((group) =>
      group.keywords.some((keyword) => normalize(rowText).includes(normalize(keyword)))
    )
    const groups = componentGroups.length
      ? componentGroups
      : item.id === root.id
        ? [{ key: 'root', label: '整机配置根节点', keywords: [] }]
        : []
    groups.forEach((group) => {
      for (const feature of componentFeatureValues(group.key, rowText, item)) {
        facts.push({
          component: componentLabel(group.key),
          componentKey: group.key,
          itemId: item.id,
          subcomponent: item.name ?? item.chineseDescription ?? undefined,
          featureKey: feature.key,
          value: feature.value,
          normalizedValue: normalizeOptionalString(feature.value),
          quantity: item.quantity,
          unit: item.unit ?? item.defaultUnit,
          material: item.material,
          itemNumber: item.itemNumber,
          path: buildItemPath(item, index),
          evidenceText: rowText || buildItemPath(item, index)
        })
      }
    })
  })
  return dedupeComponentFacts(facts)
}

function buildProductProfileBasicAttributeFacts(
  root: BomMaterialItem,
  attributes: BomProductProfileBasicAttribute[] | undefined
): BomComponentFact[] {
  return dedupeComponentFacts((attributes ?? [])
    .filter((attribute) => attribute.status !== 'missing' && attribute.status !== 'pending')
    .map((attribute): BomComponentFact | null => {
      const key = normalizeOptionalString(attribute.key)
      const value = normalizeOptionalString(attribute.normalizedValue ?? attribute.value)
      if (!key || !value) return null
      return {
        component: attribute.label?.trim() || key,
        componentKey: `feature:${normalize(key)}`,
        itemId: root.id,
        subcomponent: attribute.label,
        featureKey: key,
        value,
        normalizedValue: attribute.normalizedValue,
        itemNumber: root.itemNumber,
        path: 'BomProductProfile.basicAttributes',
        evidenceText: attribute.evidenceText?.trim() || `${key}: ${value}`
      }
    })
    .filter((fact): fact is BomComponentFact => Boolean(fact)))
}

function buildProductProfileRoleFacts(
  root: BomMaterialItem,
  rows: BomProductProfileComponentRow[] | undefined
): BomComponentFact[] {
  return dedupeComponentFacts((rows ?? [])
    .map((row): BomComponentFact | null => {
      const roleKey = normalizeOptionalString(row.roleKey)
      if (!roleKey) return null
      const normalizedRoleKey = normalize(roleKey)
      const itemId = row.sourceItemId ?? root.id
      return {
        component: row.materialRole?.trim() || row.assemblyNode?.trim() || roleKey,
        componentKey: `role:${normalizedRoleKey}`,
        itemId,
        subcomponent: row.partDescription ?? row.materialRole ?? row.assemblyNode,
        featureKey: `structure.role.${normalizedRoleKey}`,
        value: 'present',
        normalizedValue: 'present',
        quantity: row.quantity,
        unit: row.unit,
        itemNumber: row.itemNumber ?? root.itemNumber,
        path: row.levelPath ?? 'BomProductProfile.componentRows',
        evidenceText: row.evidenceText?.trim() || `${roleKey}: ${row.itemNumber ?? itemId ?? 'present'}`
      }
    })
    .filter((fact): fact is BomComponentFact => Boolean(fact)))
}

function buildProductProfileComponentFacts(
  root: BomMaterialItem,
  productProfileFacts: BomProductProfileComponentFact[] | undefined
) {
  const facts = (productProfileFacts ?? [])
    .map((fact): BomComponentFact | null => {
      const key = normalizeOptionalString(fact.key)
      const value = normalizeOptionalString(fact.normalizedValue ?? fact.value)
      if (!key || !value) {
        return null
      }
      const componentKey = componentKeyFromProductProfileFact(fact)
      const evidenceText =
        joinText([fact.evidenceText, fact.materialRole, fact.assemblyNode, fact.key, fact.value]) || 'BomProductProfile'
      return {
        component: componentLabel(componentKey),
        componentKey,
        itemId: fact.sourceItemId ?? root.id,
        subcomponent: fact.materialRole ?? fact.assemblyNode,
        featureKey: key,
        value,
        normalizedValue: fact.normalizedValue,
        itemNumber: fact.itemNumber ?? root.itemNumber,
        path: 'BomProductProfile',
        evidenceText
      }
    })
    .filter((fact): fact is BomComponentFact => Boolean(fact))
  return dedupeComponentFacts(facts)
}

function componentFeatureValues(componentKey: string, rowText: string, item: BomMaterialItem) {
  const values: Array<{ key: string; value?: string }> = []
  const text = rowText || joinText([item.name, item.chineseDescription])
  const brand = text.match(/\b(?:SKF|NSK|FAG|ZWZ|HRB|LYC)\b/i)?.[0]
  const ral = text.match(/\bRAL\d{4}\b/i)?.[0]
  const pt100 = text.match(/\b\d+\s*(?:只|支|个)?\s*PT100\b/i)?.[0] ?? text.match(/\bPT100\b/i)?.[0]
  const heater = text.match(/加热带|防潮加热器|加热器/)?.[0]
  const fanMaterial = text.match(/铸铝|铝制|铝合金|HT200|塑料|尼龙/)?.[0]
  const gland = text.match(/不锈钢格兰|钢制格兰|钢布|格兰|电缆密封接头|喇叭口/)?.[0]
  const rainCover = text.match(/防雨罩|雨罩/)?.[0]
  const oilNozzle = text.match(/注油嘴|排油|油嘴/)?.[0]
  const grease = text.match(/长城\s*7008|7008|润滑脂/)?.[0]
  const terminalPosition = extractTerminalBoxPosition(text)
  const terminalInlet = extractTerminalBoxInletMode(text)

  if (componentKey === 'bearing' && brand) values.push({ key: 'bearingBrand', value: brand })
  if (componentKey === 'painting' && ral) values.push({ key: 'paintColor', value: ral })
  if (componentKey === 'fan' && fanMaterial) values.push({ key: 'fanMaterial', value: fanMaterial })
  if (componentKey === 'gland' && gland) values.push({ key: 'glandMaterial', value: gland })
  if (componentKey === 'rainCover' && rainCover) values.push({ key: 'rainCover', value: rainCover })
  if (componentKey === 'oilNozzle' && oilNozzle) values.push({ key: 'oilNozzle', value: oilNozzle })
  if (componentKey === 'temperatureSensor' && pt100) values.push({ key: 'pt100TotalQuantity', value: pt100 })
  if (componentKey === 'heater' && heater) values.push({ key: 'heaterRequired', value: heater })
  if (componentKey === 'terminalBox' && terminalPosition) {
    values.push({ key: 'terminalBoxPosition', value: terminalPosition })
  }
  if ((componentKey === 'terminalBox' || componentKey === 'gland') && terminalInlet) {
    values.push({ key: 'terminalBoxInletMode', value: terminalInlet })
  }
  if (grease) values.push({ key: 'grease', value: grease })
  if (!values.length) {
    values.push({ key: componentKey, value: joinText([item.name, item.chineseDescription, item.material]) })
  }
  return values
}

function componentKeyFromAttribute(key: string, label?: string, value?: string) {
  const normalized = normalize([key, label, value].filter(Boolean).join(' '))
  if (['bearingbrand'].includes(normalized) || normalized.includes('轴承')) return 'bearing'
  if (normalized.includes('paint') || normalized.includes('ral') || normalized.includes('油漆') || normalized.includes('颜色')) return 'painting'
  if (normalized.includes('fan') || normalized.includes('风扇')) return 'fan'
  if (normalized.includes('gland') || normalized.includes('格兰') || normalized.includes('进线')) return 'gland'
  if (normalized.includes('raincover') || normalized.includes('防雨罩')) return 'rainCover'
  if (normalized.includes('oil') || normalized.includes('注油') || normalized.includes('排油')) return 'oilNozzle'
  if (normalized.includes('pt100') || normalized.includes('测温')) return 'temperatureSensor'
  if (normalized.includes('heater') || normalized.includes('加热')) return 'heater'
  if (normalized.includes('terminalbox') || normalized.includes('接线盒')) return 'terminalBox'
  if (normalized.includes('grease') || normalized.includes('润滑')) return 'oilNozzle'
  return undefined
}

function componentKeyFromProductProfileFact(fact: BomProductProfileComponentFact) {
  const explicit = normalizeOptionalString(fact.componentSystem)
  if (explicit) {
    return explicit
  }
  return componentKeyFromAttribute(fact.key, fact.materialRole ?? fact.assemblyNode, fact.value) ?? 'productProfile'
}

function componentKeyFromLabel(label: string) {
  const normalized = normalize(label)
  const keys = [
    'terminalBox',
    'bearing',
    'fan',
    'gland',
    'rainCover',
    'oilNozzle',
    'temperatureSensor',
    'heater',
    'painting',
    'stator',
    'rotor',
    'winding',
    'flange'
  ]
  return keys.find((key) => normalize(componentLabel(key)) === normalized || normalized.includes(normalize(componentLabel(key)))) ?? label
}

function qualifyCandidateByRequiredFeatures(candidate: MatchCandidateDraft): MatchCandidateDraft {
  const blocking = (candidate.differences.componentDifferences ?? []).filter((difference) =>
    (difference.requiredForMatch || difference.missingPolicy === 'block') && difference.status !== '沿用'
  )
  if (!blocking.length) {
    return { ...candidate, eligible: true, disqualificationReasons: [] }
  }
  return {
    ...candidate,
    eligible: false,
    disqualificationReasons: blocking.map((difference) =>
      `${difference.featureKey}: ${difference.targetValue ?? 'required'} != ${difference.bomValue ?? 'missing'}`
    )
  }
}

function normalizeExactFeatureValue(value: string | undefined): string {
  return String(value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}

function componentLabel(key: string) {
  return (
    (
      {
        root: '整机配置根节点',
        terminalBox: '接线盒',
        bearing: '轴承',
        fan: '风扇',
        gland: '格兰',
        rainCover: '防雨罩',
        oilNozzle: '注油嘴',
        temperatureSensor: '测温系统',
        heater: '加热系统',
        painting: '涂装/颜色',
        stator: '定子',
        rotor: '转子',
        winding: '绕组',
        flange: '法兰'
      } as Record<string, string>
    )[key] ?? key
  )
}

function componentRequirementLabel(requirement: BomComponentRequirement) {
  return [requirement.component, requirement.featureKey, requirement.value].filter(Boolean).join(':')
}

function dedupeComponentRequirements(requirements: BomComponentRequirement[]) {
  const seen = new Set<string>()
  return requirements.filter((requirement) => {
    const key = normalize([requirement.componentKey, requirement.featureKey, requirement.value].join('|'))
    if (!key || seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

function dedupeComponentFacts(facts: BomComponentFact[]) {
  const seen = new Set<string>()
  return facts.filter((fact) => {
    const key = normalize([fact.componentKey, fact.featureKey, fact.value, fact.itemNumber, fact.path].join('|'))
    if (!key || seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

function importantCandidateOnlyComponent(fact: BomComponentFact) {
  return ['bearing', 'fan', 'gland', 'rainCover', 'oilNozzle', 'temperatureSensor', 'heater', 'painting'].includes(
    fact.componentKey
  )
}

function quantityFromText(value: string | undefined) {
  return String(value ?? '').match(/\d+(?:\.\d+)?/)?.[0]
}

function buildItemPath(item: BomMaterialItem, index: number) {
  return [item.structureLevel != null ? `L${item.structureLevel}` : undefined, item.sortIndex ?? index, item.itemNumber]
    .filter((value) => value !== undefined && value !== null && String(value).trim())
    .join('/')
}

function buildMaterialTreeForDetail(items: BomMaterialItem[], componentDifferences: BomComponentDifference[] = []) {
  const differencesByItemId = new Map<string, BomComponentDifference[]>()
  for (const difference of componentDifferences) {
    if (!difference.bomItemId || difference.status === '沿用') {
      continue
    }
    differencesByItemId.set(difference.bomItemId, [...(differencesByItemId.get(difference.bomItemId) ?? []), difference])
  }
  const byId = new Map<
    string,
    BomMaterialItem & {
      children?: BomMaterialItem[]
      itemPath?: string
      differenceMarkers?: BomComponentDifference[]
      differenceStatuses?: string[]
    }
  >()
  const roots: Array<
    BomMaterialItem & {
      children?: BomMaterialItem[]
      itemPath?: string
      differenceMarkers?: BomComponentDifference[]
      differenceStatuses?: string[]
    }
  > = []
  items.forEach((item, index) => {
    if (!item.id) {
      return
    }
    const markers = differencesByItemId.get(item.id) ?? []
    byId.set(item.id, {
      ...item,
      itemPath: buildItemPath(item, index),
      ...(markers.length
        ? {
            differenceMarkers: markers,
            differenceStatuses: uniqueTokens(markers.map((marker) => marker.status))
          }
        : {}),
      children: []
    })
  })
  byId.forEach((item) => {
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId)?.children?.push(item)
    } else {
      roots.push(item)
    }
  })
  return roots
}

function summarizeComponentFacts(facts: BomComponentFact[]) {
  return uniqueTokens(
    facts.slice(0, 80).map((fact) =>
      [fact.component, fact.featureKey, fact.value, fact.quantity ? `数量${fact.quantity}` : undefined]
        .filter(Boolean)
        .join(':')
    )
  ).join('；')
}

function compareField(
  contractValue: string,
  bomValue: string | undefined,
  normalizedBomText: string,
  matching: BomDocumentIntakeMatchingConfig,
  kind: 'numeric' | 'voltage' | 'text' = 'text'
) {
  const normalizedContract = normalize(contractValue)
  const normalizedBom = normalize(bomValue)
  if (!normalizedContract) {
    return 0
  }
  if (!normalizedBom && normalizedBomText.includes(normalizedContract)) {
    return matching.fieldScoring.bomTextContainsScore
  }
  if (!normalizedBom) {
    return 0
  }
  if (normalizedBom === normalizedContract) {
    return 1
  }
  if (normalizedBom.includes(normalizedContract) || normalizedContract.includes(normalizedBom)) {
    return matching.fieldScoring.containsScore
  }
  if (kind === 'numeric') {
    return numericScore(contractValue, bomValue, matching)
  }
  if (kind === 'voltage') {
    return voltageScore(contractValue, bomValue, matching)
  }
  const overlap = tokenOverlapScore(contractValue, bomValue)
  if (overlap >= 0.65) {
    return 0.5
  }
  if (overlap > 0 || normalizedBomText.includes(normalizedContract)) {
    return matching.fieldScoring.textContainsFallbackScore
  }
  return 0
}

function numericScore(left: string, right: string | undefined, matching: BomDocumentIntakeMatchingConfig) {
  const leftNumber = firstNumber(left)
  const rightNumber = firstNumber(right)
  if (leftNumber == null || rightNumber == null) {
    return 0
  }
  const delta = Math.abs(leftNumber - rightNumber)
  const denominator = Math.max(Math.abs(leftNumber), 1)
  if (delta === 0) {
    return 1
  }
  if (delta / denominator <= matching.fieldScoring.numericCloseTolerance) {
    return matching.fieldScoring.numericCloseScore
  }
  if (delta / denominator <= matching.fieldScoring.numericLooseTolerance) {
    return matching.fieldScoring.numericLooseScore
  }
  return 0
}

function voltageScore(left: string, right: string | undefined, matching: BomDocumentIntakeMatchingConfig) {
  const leftNumbers = numbers(left)
  const rightNumbers = numbers(right)
  if (!leftNumbers.length || !rightNumbers.length) {
    return 0
  }
  const shared = leftNumbers.filter((item) => rightNumbers.includes(item)).length
  if (shared === Math.max(leftNumbers.length, rightNumbers.length)) {
    return 1
  }
  return shared > 0 ? matching.fieldScoring.voltagePartialScore : 0
}

function compareTokens(requested: string[], candidate: string[], normalizedCandidateText: string) {
  const uniqueRequested = uniqueTokens(requested)
  const uniqueCandidate = uniqueTokens(candidate)
  if (!uniqueRequested.length) {
    return {
      score: 1,
      requested: [],
      matched: [],
      missing: []
    }
  }
  const matched = uniqueRequested.filter((token) => {
    const normalizedToken = normalize(token)
    return (
      uniqueCandidate.some((item) => normalize(item) === normalizedToken) ||
      normalizedCandidateText.includes(normalizedToken)
    )
  })
  const missing = uniqueRequested.filter((token) => !matched.includes(token))
  return {
    score: matched.length / uniqueRequested.length,
    requested: uniqueRequested,
    matched,
    missing
  }
}

function reconcileProtocolFeaturesWithComponentDifferences(
  protocol: {
    score: number
    requested: string[]
    matched: string[]
    missing: string[]
    uncertain?: string[]
    conflicts?: string[]
  },
  componentDifferences: BomComponentDifference[] | undefined
) {
  if (!componentDifferences?.length || !protocol.missing.length) {
    return protocol
  }

  const uncertainFeatureKeys = new Set(
    componentDifferences
      .filter((difference) => difference.status === '需确认' || difference.status === '数量调整')
      .map((difference) => difference.featureKey)
      .filter(Boolean)
  )
  const conflictFeatureKeys = new Set(
    componentDifferences
      .filter((difference) => difference.status === '替换')
      .map((difference) => difference.featureKey)
      .filter(Boolean)
  )
  const missing: string[] = []
  const uncertain = [...(protocol.uncertain ?? [])]
  const conflicts = [...(protocol.conflicts ?? [])]

  for (const token of protocol.missing) {
    const key = protocolFeatureKey(token)
    if (key && uncertainFeatureKeys.has(key)) {
      uncertain.push(token)
    } else if (key && conflictFeatureKeys.has(key)) {
      conflicts.push(token)
    } else {
      missing.push(token)
    }
  }

  return {
    ...protocol,
    missing: uniqueTokens(missing),
    uncertain: uniqueTokens(uncertain),
    conflicts: uniqueTokens(conflicts)
  }
}

function buildDifference(
  baseSpecifications: BomMatchFieldDifference[],
  protocol: {
    score: number
    requested: string[]
    matched: string[]
    missing: string[]
    uncertain?: string[]
    conflicts?: string[]
  },
  components: {
    score: number
    requested: string[]
    matched: string[]
    missing: string[]
    uncertain?: string[]
    conflicts?: string[]
    componentDifferences?: BomComponentDifference[]
  },
  contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']>,
  matching: BomDocumentIntakeMatchingConfig
): BomMatchDifference {
  const conflicts = baseSpecifications.filter(
    (item) => item.contractValue && item.bomValue && item.score < matching.fieldScoring.conflictThreshold
  )
  const missingInformation = baseSpecifications
    .filter((item) => item.contractValue && !item.bomValue)
    .map((item) => `${item.label}: BOM未识别到对应字段`)
  return {
    baseSpecifications,
    protocolFeatures: protocol,
    bomComponents: components,
    missingInformation,
    conflicts,
    contractTechnicalDifferences,
    componentDifferences: components.componentDifferences ?? []
  }
}

function emptyDifference(
  protocolFeatures: string[],
  components: string[],
  contractTechnicalDifferences: NonNullable<BomMatchDifference['contractTechnicalDifferences']> = []
): BomMatchDifference {
  return {
    baseSpecifications: [],
    protocolFeatures: {
      requested: protocolFeatures,
      matched: [],
      missing: protocolFeatures,
      uncertain: [],
      conflicts: []
    },
    bomComponents: {
      requested: components,
      matched: [],
      missing: components,
      uncertain: [],
      conflicts: []
    },
    missingInformation: [],
    conflicts: [],
    contractTechnicalDifferences,
    componentDifferences: []
  }
}

function buildEvidence(
  fieldDifferences: BomMatchFieldDifference[],
  matchedFeatures: string[],
  matchedComponents: string[]
): BomMatchEvidence[] {
  const fieldEvidence = fieldDifferences
    .filter((item) => item.matched)
    .slice(0, 8)
    .map((item) => ({
      field: item.field,
      label: item.label,
      contractValue: item.contractValue,
      bomValue: item.bomValue,
      source: 'structured-field'
    }))
  const featureEvidence = matchedFeatures.map((feature) => ({
    label: '协议特征',
    text: feature,
    source: 'protocol-feature'
  }))
  const componentEvidence = matchedComponents.map((component) => ({
    label: 'BOM组件',
    text: component,
    source: BOM_COMPONENT_SOURCE
  }))
  return [...fieldEvidence, ...featureEvidence, ...componentEvidence].slice(0, 16)
}

function buildReviewSuggestion(decision: BomMatchDecision, differences: BomMatchDifference, score: number) {
  const technicalConflictCount = (differences.contractTechnicalDifferences ?? []).filter(
    (item) => isUnresolvedTechnicalDifference(item) && item.differenceType === 'value_conflict'
  ).length
  if (technicalConflictCount) {
    return `合同备注与技术协议/图纸存在 ${technicalConflictCount} 项待审核技术冲突，建议先确认差异后再采用推荐BOM。`
  }
  if (decision === 'auto_recommended') {
    const missingCount = differences.protocolFeatures.missing.length + differences.bomComponents.missing.length
    return missingCount
      ? `建议采用推荐BOM，但仍需核查 ${missingCount} 项协议/组件差异。`
      : '相似度较高，可作为参考成品BOM。'
  }
  if (decision === 'needs_review') {
    return `相似度 ${roundScore(score).toFixed(2)}，建议人工复核规格差异和协议特征后再采用。`
  }
  return '未达到推荐阈值，请人工选择参考BOM或补充合同/协议信息后重新匹配。'
}

function buildScoreAnalysis(similarity: BomScoreFormula, confidence: BomScoreFormula): BomMatchScoreAnalysis {
  return {
    similarity,
    confidence
  }
}

function buildPbomFieldDifferences(
  productFields: Record<string, string | undefined>,
  bomFields: Record<string, string | undefined>,
  normalizedBomText: string,
  matching: BomDocumentIntakeMatchingConfig
): BomMatchFieldDifference[] {
  return SPEC_RULES.map((rule) => {
    const contractValue = productFields[rule.field]
    const bomValue = bomFields[rule.field]
    const score = contractValue
      ? compareField(contractValue, bomValue, normalizedBomText, matching, rule.kind)
      : bomValue
        ? matching.fieldScoring.candidateOnlyScore
        : 0
    return {
      field: rule.field,
      label: rule.label,
      contractValue,
      bomValue,
      score: roundScore(score),
      matched: score >= matching.fieldScoring.matchedThreshold
    }
  })
}

function buildPbomDifference(
  fieldDifferences: BomMatchFieldDifference[],
  matching: BomDocumentIntakeMatchingConfig
): BomMatchDifference {
  return {
    baseSpecifications: fieldDifferences,
    protocolFeatures: emptyTokenComparison(),
    bomComponents: emptyTokenComparison(),
    missingInformation: fieldDifferences
      .filter((item) => item.contractValue && !item.bomValue)
      .map((item) => `${item.label}: BOM未识别到对应字段`),
    conflicts: fieldDifferences.filter(
      (item) => item.contractValue && item.bomValue && item.score < matching.fieldScoring.conflictThreshold
    ),
    contractTechnicalDifferences: [],
    componentDifferences: []
  }
}

function emptyTokenComparison() {
  return {
    score: 1,
    requested: [],
    matched: [],
    missing: [],
    uncertain: [],
    conflicts: []
  }
}

function computePbomFieldSimilarity(
  fieldDifferences: BomMatchFieldDifference[],
  matching: BomDocumentIntakeMatchingConfig
) {
  const targetFields = fieldDifferences.filter((item) => item.contractValue)
  if (!targetFields.length) {
    return 0
  }
  const weightedScore = targetFields.reduce((result, item) => {
    const rule = SPEC_RULES.find((candidate) => candidate.field === item.field)
    return result + item.score * fieldWeight(rule, matching)
  }, 0)
  const totalWeight = targetFields.reduce((result, item) => {
    const rule = SPEC_RULES.find((candidate) => candidate.field === item.field)
    return result + fieldWeight(rule, matching)
  }, 0)
  return totalWeight > 0 ? weightedScore / totalWeight : 0
}

function computePbomEvidenceCoverage(fieldDifferences: BomMatchFieldDifference[]) {
  const targetFields = fieldDifferences.filter((item) => item.contractValue)
  if (!targetFields.length) {
    return 1
  }
  const confirmedFields = targetFields.filter((item) => item.bomValue)
  return clamp(confirmedFields.length / targetFields.length, 0, 1)
}

function buildPbomSimilarityFormula(input: {
  fieldDifferences: BomMatchFieldDifference[]
  matching: BomDocumentIntakeMatchingConfig
  finalScore: number
}): BomScoreFormula {
  const targetFields = input.fieldDifferences.filter((item) => item.contractValue)
  const totalWeight = targetFields.reduce((result, item) => {
    const rule = SPEC_RULES.find((candidate) => candidate.field === item.field)
    return result + fieldWeight(rule, input.matching)
  }, 0)
  const terms = targetFields.map((item) => {
    const rule = SPEC_RULES.find((candidate) => candidate.field === item.field)
    const weight = fieldWeight(rule, input.matching)
    return {
      key: item.field,
      label: item.label,
      value: roundScore(item.score),
      weight: roundFormulaNumber(weight),
      contribution: roundFormulaNumber(totalWeight > 0 ? (item.score * weight) / totalWeight : 0),
      description: `目标 ${item.contractValue ?? '-'}；PBOM ${item.bomValue ?? '未识别'}`
    }
  })
  const rawValue = terms.reduce((result, term) => result + (term.contribution ?? 0), 0)

  return {
    label: '相似度',
    expression: 'sum(fieldScore * fieldWeight) / sum(fieldWeight)',
    value: roundScore(input.finalScore),
    rawValue: roundFormulaNumber(rawValue),
    terms
  }
}

function buildPbomConfidenceFormula(similarity: number, evidenceCoverage: number): BomScoreFormula {
  const rawValue = similarity * evidenceCoverage
  return {
    label: '匹配置信度',
    expression: 'similarity * evidenceCoverage',
    value: roundScore(rawValue),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'similarity',
        label: '相似度分数',
        value: roundScore(similarity),
        description: '目标基本属性字段得分的加权合计。'
      },
      {
        key: 'evidenceCoverage',
        label: '证据覆盖率',
        value: roundScore(evidenceCoverage),
        description: 'PBOM 中可确认字段占目标基本属性字段的比例。'
      }
    ]
  }
}

function hydrateScoreAnalysisDetails(
  scoreAnalysis: BomMatchScoreAnalysis | undefined,
  differences: BomMatchDifference | undefined
): BomMatchScoreAnalysis | undefined {
  if (!scoreAnalysis || !differences) {
    return scoreAnalysis
  }

  return {
    ...scoreAnalysis,
    confidence: {
      ...scoreAnalysis.confidence,
      terms: (scoreAnalysis.confidence.terms ?? []).map((term) => {
        if (term.key !== 'missingPenalty') {
          return term
        }
        const missingPenalty = typeof term.contribution === 'number' ? term.contribution : term.value
        const hydratedTerm = buildMissingPenaltyTerm(differences, missingPenalty)
        return {
          ...term,
          description: hydratedTerm.description,
          detailGroups: hydratedTerm.detailGroups
        }
      })
    }
  }
}

function buildWeightedSimilarityFormula(input: {
  baseScore: number
  featureCoverage: number
  componentScore: number
  retrievalScore: number
  statusBonus: number
  penalty: number
  matching: BomDocumentIntakeMatchingConfig
  finalScore: number
}): BomScoreFormula {
  const structuredContribution = input.baseScore * input.matching.scoring.structuredWeight
  const protocolContribution = input.featureCoverage * input.matching.scoring.protocolWeight
  const componentContribution = input.componentScore * input.matching.scoring.componentWeight
  const retrievalWeight = 0.05
  const retrievalContribution = clamp(input.retrievalScore, 0, 1) * retrievalWeight
  const rawValue =
    structuredContribution +
    protocolContribution +
    componentContribution +
    retrievalContribution +
    input.statusBonus -
    input.penalty

  return {
    label: '相似度',
    expression:
      'clamp(baseScore * structuredWeight + featureCoverage * protocolWeight + componentScore * componentWeight + retrievalScore * retrievalWeight + statusBonus - penalty, 0, 1)',
    value: roundScore(input.finalScore),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'baseScore',
        label: '结构化字段得分',
        value: roundScore(input.baseScore),
        weight: roundFormulaNumber(input.matching.scoring.structuredWeight),
        contribution: roundFormulaNumber(structuredContribution)
      },
      {
        key: 'featureCoverage',
        label: '协议特征覆盖',
        value: roundScore(input.featureCoverage),
        weight: roundFormulaNumber(input.matching.scoring.protocolWeight),
        contribution: roundFormulaNumber(protocolContribution)
      },
      {
        key: 'componentScore',
        label: 'BOM组件命中',
        value: roundScore(input.componentScore),
        weight: roundFormulaNumber(input.matching.scoring.componentWeight),
        contribution: roundFormulaNumber(componentContribution)
      },
      {
        key: 'retrievalScore',
        label: '召回得分',
        value: roundScore(input.retrievalScore),
        weight: retrievalWeight,
        contribution: roundFormulaNumber(retrievalContribution)
      },
      {
        key: 'statusBonus',
        label: '最新状态加分',
        value: roundFormulaNumber(input.statusBonus),
        contribution: roundFormulaNumber(input.statusBonus)
      },
      {
        key: 'penalty',
        label: '差异扣分',
        value: roundFormulaNumber(input.penalty),
        contribution: roundFormulaNumber(input.penalty),
        operator: 'subtract',
        description: '字段冲突、协议/组件缺失、待处理技术差异的综合扣分，封顶 0.14。'
      }
    ]
  }
}

function buildKnowledgebaseMetadataBlendFormula(input: {
  profileScore: number
  knowledgebaseScore: number
  matching: BomDocumentIntakeMatchingConfig
  finalScore: number
}): BomScoreFormula {
  const profileContribution = input.profileScore * input.matching.scoring.metadataProfileWeight
  const knowledgebaseContribution = input.knowledgebaseScore * input.matching.scoring.metadataKnowledgebaseWeight
  const rawValue = profileContribution + knowledgebaseContribution

  return {
    label: '相似度',
    expression: 'min(0.69, profileScore * metadataProfileWeight + knowledgebaseScore * metadataKnowledgebaseWeight)',
    value: roundScore(input.finalScore),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'profileScore',
        label: '外部元数据画像得分',
        value: roundScore(input.profileScore),
        weight: roundFormulaNumber(input.matching.scoring.metadataProfileWeight),
        contribution: roundFormulaNumber(profileContribution)
      },
      {
        key: 'knowledgebaseScore',
        label: '知识库召回得分',
        value: roundScore(input.knowledgebaseScore),
        weight: roundFormulaNumber(input.matching.scoring.metadataKnowledgebaseWeight),
        contribution: roundFormulaNumber(knowledgebaseContribution)
      },
      {
        key: 'cap',
        label: '外部候选封顶',
        value: EXTERNAL_METADATA_SCORE_CAP,
        description: '没有本地 BOM 树可核验的外部候选不直接进入高置信推荐。'
      }
    ]
  }
}

function buildOntologySimilarityFormula(input: {
  ontologyScore: number
  textScore: number
  matching: BomDocumentIntakeMatchingConfig
  finalScore: number
}): BomScoreFormula {
  const ontologyContribution = input.ontologyScore * input.matching.scoring.ontologyScoreWeight
  const textContribution = input.textScore * input.matching.scoring.ontologyTextWeight
  const rawValue = ontologyContribution + textContribution

  return {
    label: '相似度',
    expression: 'clamp(ontologyScore * ontologyScoreWeight + textScore * ontologyTextWeight, 0, 1)',
    value: roundScore(input.finalScore),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'ontologyScore',
        label: '本体召回得分',
        value: roundScore(input.ontologyScore),
        weight: roundFormulaNumber(input.matching.scoring.ontologyScoreWeight),
        contribution: roundFormulaNumber(ontologyContribution)
      },
      {
        key: 'textScore',
        label: '文本重合得分',
        value: roundScore(input.textScore),
        weight: roundFormulaNumber(input.matching.scoring.ontologyTextWeight),
        contribution: roundFormulaNumber(textContribution)
      }
    ]
  }
}

function buildProviderMergeSimilarityFormula(input: {
  existingScore: number
  candidateScore: number
  providers: BomRecallProviderName[]
  matching: BomDocumentIntakeMatchingConfig
  finalScore: number
}): BomScoreFormula {
  const baseScore = Math.max(input.existingScore, input.candidateScore)
  const mergeBonus = providerMergeBonus(input.providers, input.matching)
  const rawValue = baseScore + mergeBonus

  return {
    label: '相似度',
    expression: 'clamp(max(existingScore, candidateScore) + providerMergeBonus, 0, 1)',
    value: roundScore(input.finalScore),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'existingScore',
        label: '已召回候选得分',
        value: roundScore(input.existingScore)
      },
      {
        key: 'candidateScore',
        label: '新召回候选得分',
        value: roundScore(input.candidateScore)
      },
      {
        key: 'providerMergeBonus',
        label: '多来源命中加分',
        value: roundFormulaNumber(mergeBonus),
        contribution: roundFormulaNumber(mergeBonus),
        description: `命中来源：${input.providers.join(', ')}`
      }
    ]
  }
}

function buildStoredSimilarityFormula(score: number): BomScoreFormula {
  return {
    label: '相似度',
    expression: 'storedSimilarity',
    value: roundScore(score),
    rawValue: roundScore(score),
    terms: [
      {
        key: 'storedSimilarity',
        label: '已保存相似度',
        value: roundScore(score)
      }
    ]
  }
}

function buildNoCandidateScoreAnalysis(): BomMatchScoreAnalysis {
  return buildScoreAnalysis(buildNoCandidateSimilarityFormula(), buildNoCandidateConfidenceFormula())
}

function buildNoCandidateSimilarityFormula(): BomScoreFormula {
  return {
    label: '相似度',
    expression: '0 (no candidate)',
    value: 0,
    rawValue: 0,
    terms: []
  }
}

function buildNoCandidateConfidenceFormula(): BomScoreFormula {
  return {
    label: '匹配置信度',
    expression: '0 (no candidate)',
    value: 0,
    rawValue: 0,
    terms: []
  }
}

function capFormulaValue(formula: BomScoreFormula, cap: number): BomScoreFormula {
  return {
    ...formula,
    expression: `min(${roundFormulaNumber(cap)}, ${formula.expression})`,
    rawValue: formula.value,
    value: roundScore(Math.min(cap, formula.value)),
    terms: [
      ...formula.terms,
      {
        key: 'cap',
        label: '封顶值',
        value: roundFormulaNumber(cap),
        description: '外部候选缺少本地 BOM 树明细，置信度封顶。'
      }
    ]
  }
}

function buildConfidenceFormula(
  score: number,
  nextScore: number | undefined,
  differences: BomMatchDifference,
  matching: BomDocumentIntakeMatchingConfig,
  evidenceCoverage = computeEvidenceCoverage(differences)
): BomScoreFormula {
  const margin = nextScore == null ? matching.confidence.defaultMargin : Math.max(0, score - nextScore)
  const cappedMargin = Math.min(margin, matching.confidence.maxMargin)
  const conflictPenalty = Math.min(
    matching.confidence.maxConflictPenalty,
    differences.conflicts.length * matching.confidence.conflictPenaltyPerItem
  )
  const pendingTechnicalDifferences = (differences.contractTechnicalDifferences ?? []).filter(
    isUnresolvedTechnicalDifference
  )
  const technicalConflictPenalty = Math.min(
    matching.confidence.maxTechnicalConflictPenalty,
    pendingTechnicalDifferences.reduce(
      (result, item) =>
        result +
        (item.differenceType === 'value_conflict'
          ? matching.confidence.valueConflictPenalty
          : matching.confidence.otherTechnicalDifferencePenalty),
      0
    )
  )
  const missingCount =
    differences.protocolFeatures.missing.length +
    differences.bomComponents.missing.length +
    differences.missingInformation.length
  const missingPenalty = Math.min(
    matching.confidence.maxMissingPenalty,
    missingCount * matching.confidence.missingPenaltyPerItem
  )
  const uncertainCount =
    (differences.protocolFeatures.uncertain ?? []).length +
    (differences.bomComponents.uncertain ?? []).length
  const uncertainPenalty = Math.min(
    matching.confidence.maxUncertainPenalty,
    uncertainCount * matching.confidence.uncertainPenaltyPerItem
  )
  const componentConflictCount =
    (differences.protocolFeatures.conflicts ?? []).length +
    (differences.bomComponents.conflicts ?? []).length
  const componentConflictPenalty = Math.min(
    matching.confidence.maxTechnicalConflictPenalty,
    componentConflictCount * matching.confidence.otherTechnicalDifferencePenalty
  )
  const scoreContribution = score * evidenceCoverage * matching.confidence.scoreWeight
  const marginContribution = cappedMargin * matching.confidence.marginWeight
  const rawValue =
    scoreContribution +
    marginContribution +
    matching.confidence.baseBonus -
    conflictPenalty -
    technicalConflictPenalty -
    componentConflictPenalty -
    uncertainPenalty -
    missingPenalty

  return {
    label: '匹配置信度',
    expression:
      'clamp(score * evidenceCoverage * scoreWeight + min(margin, maxMargin) * marginWeight + baseBonus - conflictPenalty - technicalConflictPenalty - componentConflictPenalty - uncertainPenalty - missingPenalty, 0, 1)',
    value: roundScore(rawValue),
    rawValue: roundFormulaNumber(rawValue),
    terms: [
      {
        key: 'score',
        label: '相似度贡献',
        value: roundScore(score),
        weight: roundFormulaNumber(matching.confidence.scoreWeight),
        contribution: roundFormulaNumber(scoreContribution),
        description: `相似度 ${roundScore(score)} * 证据覆盖率 ${roundScore(evidenceCoverage)} * 权重 ${roundFormulaNumber(matching.confidence.scoreWeight)}`
      },
      {
        key: 'evidenceCoverage',
        label: '证据覆盖率',
        value: roundScore(evidenceCoverage),
        description: '已匹配规格、协议特征和组件要求占目标画像的比例。'
      },
      {
        key: 'margin',
        label: '候选分差',
        value: roundFormulaNumber(margin),
        cappedValue: roundFormulaNumber(cappedMargin),
        weight: roundFormulaNumber(matching.confidence.marginWeight),
        contribution: roundFormulaNumber(marginContribution),
        description:
          nextScore == null
            ? '没有第二候选时使用默认分差。'
            : `第一候选 ${roundScore(score)} - 下一候选 ${roundScore(nextScore)}`
      },
      {
        key: 'baseBonus',
        label: '基础加分',
        value: roundFormulaNumber(matching.confidence.baseBonus),
        contribution: roundFormulaNumber(matching.confidence.baseBonus)
      },
      {
        key: 'conflictPenalty',
        label: '基础字段冲突扣分',
        value: roundFormulaNumber(conflictPenalty),
        contribution: roundFormulaNumber(conflictPenalty),
        operator: 'subtract',
        description: `${differences.conflicts.length} 个字段冲突`
      },
      {
        key: 'technicalConflictPenalty',
        label: '技术差异扣分',
        value: roundFormulaNumber(technicalConflictPenalty),
        contribution: roundFormulaNumber(technicalConflictPenalty),
        operator: 'subtract',
        description: `${pendingTechnicalDifferences.length} 个待处理技术差异`
      },
      buildComponentConflictPenaltyTerm(differences, componentConflictPenalty),
      buildUncertainPenaltyTerm(differences, uncertainPenalty),
      buildMissingPenaltyTerm(differences, missingPenalty)
    ]
  }
}

function buildComponentConflictPenaltyTerm(
  differences: BomMatchDifference,
  componentConflictPenalty: number
): BomScoreFormulaTerm {
  const protocolConflicts = uniqueTokens(differences.protocolFeatures.conflicts ?? [])
  const componentConflicts = uniqueTokens(differences.bomComponents.conflicts ?? [])
  const detailGroups = [
    {
      label: '协议特征冲突',
      count: protocolConflicts.length,
      items: protocolConflicts
    },
    {
      label: 'BOM组件冲突',
      count: componentConflicts.length,
      items: componentConflicts
    }
  ]

  return {
    key: 'componentConflictPenalty',
    label: '组件冲突扣分',
    value: roundFormulaNumber(componentConflictPenalty),
    contribution: roundFormulaNumber(componentConflictPenalty),
    operator: 'subtract',
    description: detailGroups.map((group) => `${group.label} ${group.count} 项`).join('；'),
    detailGroups: detailGroups.filter((group) => group.count > 0)
  }
}

function buildUncertainPenaltyTerm(
  differences: BomMatchDifference,
  uncertainPenalty: number
): BomScoreFormulaTerm {
  const protocolUncertain = uniqueTokens(differences.protocolFeatures.uncertain ?? [])
  const componentUncertain = uniqueTokens(differences.bomComponents.uncertain ?? [])
  const detailGroups = [
    {
      label: '协议特征待确认',
      count: protocolUncertain.length,
      items: protocolUncertain
    },
    {
      label: 'BOM组件待确认',
      count: componentUncertain.length,
      items: componentUncertain
    }
  ]

  return {
    key: 'uncertainPenalty',
    label: '待确认项扣分',
    value: roundFormulaNumber(uncertainPenalty),
    contribution: roundFormulaNumber(uncertainPenalty),
    operator: 'subtract',
    description: detailGroups.map((group) => `${group.label} ${group.count} 项`).join('；'),
    detailGroups: detailGroups.filter((group) => group.count > 0)
  }
}

function buildMissingPenaltyTerm(
  differences: BomMatchDifference,
  missingPenalty: number
): BomScoreFormulaTerm {
  const protocolMissing = uniqueTokens(differences.protocolFeatures.missing)
  const componentMissing = uniqueTokens(differences.bomComponents.missing)
  const fieldMissing = uniqueTokens(differences.missingInformation)
  const detailGroups = [
    {
      label: '协议特征缺失',
      count: protocolMissing.length,
      items: protocolMissing
    },
    {
      label: 'BOM组件缺失',
      count: componentMissing.length,
      items: componentMissing
    },
    {
      label: '基础字段缺失',
      count: fieldMissing.length,
      items: fieldMissing
    }
  ]

  return {
    key: 'missingPenalty',
    label: '缺失项扣分',
    value: roundFormulaNumber(missingPenalty),
    contribution: roundFormulaNumber(missingPenalty),
    operator: 'subtract',
    description: detailGroups.map((group) => `${group.label} ${group.count} 项`).join('；'),
    detailGroups: detailGroups.filter((group) => group.count > 0)
  }
}

function calibrateConfidence(
  score: number,
  nextScore: number | undefined,
  differences: BomMatchDifference,
  matching: BomDocumentIntakeMatchingConfig,
  evidenceCoverage = computeEvidenceCoverage(differences)
) {
  return buildConfidenceFormula(score, nextScore, differences, matching, evidenceCoverage).value
}

function resolveCandidateDecision(
  confidence: number,
  candidate: Pick<MatchCandidateDraft, 'detailAvailable' | 'localRootId'>,
  matching: BomDocumentIntakeMatchingConfig
): BomMatchDecision {
  if (!candidate.detailAvailable || !candidate.localRootId) {
    return 'no_recommendation'
  }
  return resolveDecision(confidence, matching)
}

function resolveDecision(confidence: number, matching: BomDocumentIntakeMatchingConfig): BomMatchDecision {
  if (confidence >= matching.confidence.autoRecommendThreshold) {
    return 'auto_recommended'
  }
  if (confidence >= matching.confidence.reviewThreshold) {
    return 'needs_review'
  }
  return 'no_recommendation'
}

function computeEvidenceCoverage(differences: BomMatchDifference) {
  const knownSpecs = differences.baseSpecifications.filter((item) => item.contractValue)
  const matchedSpecs = knownSpecs.filter((item) => item.matched)
  const protocolRequested = differences.protocolFeatures.requested.length
  const componentRequested = differences.bomComponents.requested.length
  const protocolMatched = differences.protocolFeatures.matched.length
  const componentMatched = differences.bomComponents.matched.length
  const protocolUncertain = (differences.protocolFeatures.uncertain ?? []).length
  const componentUncertain = (differences.bomComponents.uncertain ?? []).length
  const protocolConflicts = (differences.protocolFeatures.conflicts ?? []).length
  const componentConflicts = (differences.bomComponents.conflicts ?? []).length
  const denominator = knownSpecs.length + protocolRequested + componentRequested
  if (!denominator) {
    return 1
  }
  return clamp(
    (matchedSpecs.length +
      protocolMatched +
      componentMatched +
      (protocolUncertain + componentUncertain) * 0.5 +
      (protocolConflicts + componentConflicts) * 0.25) /
      denominator,
    0.35,
    1
  )
}

function similarityPenalty(differences: BomMatchDifference) {
  const hardConflictPenalty = differences.conflicts.length * 0.03
  const missingPenalty =
    (differences.protocolFeatures.missing.length +
      differences.bomComponents.missing.length +
      differences.missingInformation.length) *
    0.01
  const uncertainPenalty =
    ((differences.protocolFeatures.uncertain ?? []).length + (differences.bomComponents.uncertain ?? []).length) *
    0.005
  const componentConflictPenalty =
    ((differences.protocolFeatures.conflicts ?? []).length + (differences.bomComponents.conflicts ?? []).length) *
    0.008
  const technicalPenalty = (differences.contractTechnicalDifferences ?? []).filter(isUnresolvedTechnicalDifference)
    .length * 0.015
  return Math.min(0.14, hardConflictPenalty + missingPenalty + uncertainPenalty + componentConflictPenalty + technicalPenalty)
}

function localCandidateKey(rootId: string) {
  return `local:${rootId}`
}

function externalCandidateKey(value: string) {
  return `external:${normalize(value) || value}`
}

function extractProtocolFeatures(
  product: Partial<BomContractProductLine>,
  matching: BomDocumentIntakeMatchingConfig
) {
  const conflictKeys = conflictedTechnicalAttributeKeys(product)
  const technicalFeatures = effectiveTechnicalAttributes(product).map(technicalAttributeToFeature)
  const text = joinText([
    product.rawText,
    product.remark,
    product.technicalAgreement,
    ...(product.protocolFeatures ?? []),
    ...technicalFeatures
  ])
  const features = [...(product.protocolFeatures ?? []), ...technicalFeatures].filter((feature) => {
    const key = protocolFeatureKey(feature)
    return !key || !conflictKeys.has(key)
  })
  matching.protocolKeywords.forEach((keyword) => {
    const key = protocolFeatureKey(keyword)
    if (key && conflictKeys.has(key)) {
      return
    }
    if (normalize(text).includes(normalize(keyword))) {
      features.push(keyword)
    }
  })
  const codeMatches = text.match(/\b(?:RAL\d{4}|IP\d{2}|IC\d{3}|WF\d|THWF\d?|CT\d|B3|B5|B35|SKF|NSK)\b/gi) ?? []
  features.push(
    ...codeMatches.filter((code) => {
      const key = protocolFeatureKey(code)
      return !key || !conflictKeys.has(key)
    })
  )
  return uniqueTokens(features)
}

function effectiveTechnicalAttributes(product: Partial<BomContractProductLine>) {
  const conflictKeys = conflictedTechnicalAttributeKeys(product)
  return (product.technicalAttributes ?? []).filter((attribute) => !conflictKeys.has(attribute.key))
}

function pendingContractTechnicalDifferences(product: BomContractProductLine) {
  return (product.technicalDifferences ?? []).filter(isUnresolvedTechnicalDifference)
}

function conflictedTechnicalAttributeKeys(product: Partial<BomContractProductLine>) {
  return new Set(
    (product.technicalDifferences ?? [])
      .filter(
        (difference) => isUnresolvedTechnicalDifference(difference) && difference.differenceType === 'value_conflict'
      )
      .map((difference) => difference.attributeKey)
      .filter(Boolean)
  )
}

function isUnresolvedTechnicalDifference(difference: { status?: string }) {
  return difference.status === 'pending' || difference.status === 'needs_correction'
}

function technicalAttributeToFeature(attribute: {
  key?: string
  label?: string
  value?: string
  normalizedValue?: string
}) {
  const value = normalizeOptionalString(attribute.normalizedValue) ?? normalizeOptionalString(attribute.value)
  if (value && !isGenericBooleanValue(value)) {
    const componentKey = attribute.key ? componentKeyFromAttribute(attribute.key, attribute.label, value) : undefined
    if (componentKey) {
      return `${value}${componentLabel(componentKey)}`
    }
    return value
  }
  return normalizeOptionalString(attribute.label) ?? value ?? ''
}

function isGenericBooleanValue(value: string) {
  return [
    '1',
    'true',
    'yes',
    'y',
    'required',
    'needed',
    'enabled',
    '是',
    '有',
    '需要',
    '要求',
    '包含',
    '配置'
  ].includes(normalize(value))
}

function protocolFeatureKey(feature: string) {
  const normalized = normalize(feature)
  if (normalized.includes('skf') || normalized.includes('nsk') || normalized.includes('轴承')) {
    return 'bearingBrand'
  }
  if (normalized.includes('ral') || normalized.includes('油漆') || normalized.includes('颜色')) {
    return 'paintColor'
  }
  if (normalized.includes('格兰')) {
    return 'glandMaterial'
  }
  if (normalized.includes('风扇')) {
    return 'fanMaterial'
  }
  if (normalized.includes('防雨罩')) {
    return 'rainCover'
  }
  if (normalized.includes('注油')) {
    return 'oilNozzle'
  }
  if (normalized.includes('接地螺栓孔')) {
    return 'groundingHole'
  }
  if (
    normalized.includes('顶右') ||
    normalized.includes('顶左') ||
    normalized.includes('右下') ||
    normalized.includes('右上') ||
    normalized.includes('左下') ||
    normalized.includes('左上')
  ) {
    return 'terminalBoxPosition'
  }
  if (normalized.includes('7008') || normalized.includes('润滑')) {
    return 'grease'
  }
  return undefined
}

function extractComponents(text: string, matching: BomDocumentIntakeMatchingConfig) {
  const normalizedText = normalize(text)
  return matching.componentKeywords.filter((item) =>
    item.keywords.some((keyword) => normalizedText.includes(normalize(keyword)))
  ).map((item) => item.label)
}

function parseMotorDesignation(text: string): MotorDesignationParts {
  const match = String(text ?? '').match(
    /\b(YBX\d|YBBP|YB[A-Z0-9]*|YE\d|WE\d|W?E\d)[-_\s－—–]*(\d{2,3}[A-Z]\d?)[-_\s－—–]*([2468])\b/i
  )
  if (!match) {
    return {}
  }
  return {
    model: match[1]?.toUpperCase(),
    frameSize: match[2]?.toUpperCase(),
    poles: match[3]
  }
}

function extractModel(text: string) {
  const designation = parseMotorDesignation(text)
  if (designation.model) {
    return designation.model
  }
  const match = text.match(/\b(?:YBX\d|YBBP|YB[A-Z0-9]*|YE\d|WE\d|W?E\d)\b/i)
  return match?.[0]
}

function extractFrameSize(text: string) {
  const designation = parseMotorDesignation(text)
  if (designation.frameSize) {
    return designation.frameSize
  }
  const match = text.match(/\b\d{2,3}[A-Z]\d?\b/i)
  return match?.[0]
}

function extractPowerKw(text: string) {
  const match = text.match(/(\d+(?:\.\d+)?)\s*(?:kW|KW|千瓦)/)
  return match?.[1]
}

function extractPoles(text: string) {
  const designation = parseMotorDesignation(text)
  if (designation.poles) {
    return designation.poles
  }
  const match = text.match(/(?:^|[-_\s])([2468])\s*(?:P|极)?(?:[-_\s]|$)/i)
  return match?.[1]
}

function extractVoltage(text: string) {
  const match = text.match(/\b\d{3}(?:\.\d+)?(?:\s*\/\s*\d{3}(?:\.\d+)?)?\s*V?\b/i)
  return match?.[0]
}

function extractFrequency(text: string) {
  const match = text.match(/\b(?:50|60|5-50)\s*(?:Hz|HZ|赫兹)?\b/)
  return match?.[0]
}

function extractInsulationClass(text: string) {
  const match = text.match(/(?:绝缘等级[:：\s]*)?([FH])(?:级|绝缘|$|\s|_)/i)
  return match?.[1]
}

function extractExplosionProofGrade(text: string) {
  const match = text.match(/\b(?:CT\d|BT\d|Ex[^\s_,，]*)\b/i)
  return match?.[0]
}

function extractCoolingMethod(text: string) {
  const match = text.match(/\bIC\d{3}\b/i)
  return match?.[0]
}

function extractEnvironment(text: string) {
  const match = text.match(/\b(?:THWF\d?|WF\d|户外|户内)\b/i)
  return match?.[0]
}

function extractProtectionGrade(text: string) {
  const match = text.match(/\bIP\d{2}\b/i)
  return match?.[0]
}

function extractMountingMode(text: string) {
  const match = text.match(/\bB(?:3|5|35|34|14)\b/i)
  return match?.[0]
}

function extractRotationDirection(text: string) {
  const match = text.match(/双向|单向|顺时针|逆时针/)
  return match?.[0]
}

function extractTerminalBoxInletMode(text: string) {
  const match = text.match(/钢布|格兰|喇叭口|电缆密封接头|密封接头/)
  return match?.[0]
}

function extractTerminalBoxPosition(text: string) {
  const match = text.match(/顶右|顶左|右下|右上|左下|左上|顶部|右侧|左侧/)
  return match?.[0]
}

function extractTerminalBox(text: string) {
  const parts = []
  if (normalize(text).includes(normalize('格兰'))) {
    parts.push('格兰')
  }
  const direction = text.match(/顶右|顶左|右下|右上|左下|左上|顶部|右侧|左侧/)
  if (direction?.[0]) {
    parts.push(direction[0])
  }
  if (normalize(text).includes(normalize('接线盒'))) {
    parts.push('接线盒')
  }
  return parts.length ? parts.join(' ') : undefined
}

function isPositiveLatest(value: string | undefined) {
  const normalizedValue = normalize(value)
  return ['最新', 'true', 'yes', 'released', '有效', '已发布'].some((item) => normalizedValue.includes(normalize(item)))
}

function tokenOverlapScore(left: string | undefined, right: string | undefined) {
  const leftTokens = tokenize(left)
  const rightTokens = tokenize(right)
  if (!leftTokens.length || !rightTokens.length) {
    return 0
  }
  const overlap = leftTokens.filter((token) => rightTokens.includes(token)).length
  return overlap / Math.max(leftTokens.length, 1)
}

function tokenize(value: string | undefined) {
  const normalizedValue = String(value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
  if (!normalizedValue) {
    return []
  }
  return Array.from(new Set(normalizedValue.split(/\s+/).filter((token) => token.length > 1)))
}

function normalize(value: string | null | undefined) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[（）()［\]\[\]{}【】,，;；:：/_\-\s]+/g, '')
    .trim()
}

function normalizeOptionalString(value: string | null | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeLineNoInput(value: string | number | null | undefined) {
  return value == null ? undefined : String(value).trim() || undefined
}

function firstPresent(...values: Array<string | undefined | null>) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim()
}

function firstNumber(value: string | undefined) {
  const match = String(value ?? '').match(/\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : undefined
}

function numbers(value: string | undefined) {
  return (String(value ?? '').match(/\d+(?:\.\d+)?/g) ?? []).map((item) => Number(item))
}

function joinText(values: Array<string | number | null | undefined>) {
  return values
    .filter((value) => value !== undefined && value !== null && String(value).trim())
    .map((value) => String(value).trim())
    .join(' ')
}

function uniqueTokens(values: Array<string | null | undefined>) {
  const seen = new Set<string>()
  const result: string[] = []
  values.forEach((value) => {
    const trimmed = normalizeOptionalString(value)
    if (!trimmed) {
      return
    }
    const key = normalize(trimmed)
    if (!key || seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(trimmed)
  })
  return result
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function clampInteger(value: number, min: number, max: number) {
  return Math.round(clamp(Number.isFinite(value) ? value : min, min, max))
}

function roundScore(value: number) {
  return Math.round(clamp(value, 0, 1) * 10000) / 10000
}

function roundFormulaNumber(value: number) {
  return Number.isFinite(value) ? Math.round(value * 10000) / 10000 : 0
}
