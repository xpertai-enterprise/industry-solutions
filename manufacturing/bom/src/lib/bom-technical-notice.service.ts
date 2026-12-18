import { createHash, randomUUID } from 'crypto'
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { FindOptionsWhere, IsNull, Repository } from 'typeorm'
import { BomMaterialItem, BomMaterialMaster, BomTechnicalNotice, BomTechnicalNoticeChangeLine } from './entities'
import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import { BomTechnicalNoticeMaterialMatcherService } from './bom-technical-notice-material-matcher.service'
import { BOM_MATERIAL_MASTER_DOCUMENT_TYPE, bomArtifactSlug, bomArtifactTableName } from './constants'
import { MaterialMatchEngineService } from './material-ontology/matching/material-match-engine.service'
import type {
  BindTechnicalNoticeOriginalBomInput,
  BomDocumentScope,
  BomMaterialCharacteristic,
  BomMaterialMasterKnowledgebaseIndexResult,
  ImportedBomRootSearchResult,
  BomMaterialMasterInput,
  BomMaterialMasterStatus,
  BomMaterialMasterAiSimilarityReview,
  BomMaterialMasterSimilarityRecommendationCandidate,
  BomMaterialMasterSimilarityRecommendationType,
  BomTechnicalNoticeChangeLineInput,
  BomTechnicalNoticeLineOperation,
  BomTechnicalNoticeLineReviewStatus,
  BomTechnicalNoticeMaterialMatchCandidate,
  BomTechnicalNoticeMaterialMatchStatus,
  BomTechnicalNoticeStatus,
  FinalizeBomTechnicalNoticeInput,
  FindSimilarBomMaterialMastersInput,
  GetBomMaterialMasterSimilarityReviewInput,
  MarkBomMaterialMasterSimilarityDispatchedInput,
  MarkBomMaterialMasterSimilarityFailedInput,
  MatchBomTechnicalNoticeMaterialsInput,
  ReindexBomMaterialMastersToKnowledgebaseInput,
  ReportBomTechnicalNoticeFailureInput,
  SaveBomTechnicalNoticeLineReviewInput,
  SearchImportedBomRootsInput,
  SearchBomMaterialMasterInput,
  ConfirmBomMaterialMasterMergeInput,
  GetBomMaterialMasterMergeGroupInput,
  BomMaterialMasterMergeRelationType,
  BomMaterialMasterStandardResolutionMethod,
  SubmitBomMaterialMasterSimilarityRecommendationInput,
  UnmergeBomMaterialMasterInput,
  UpsertBomTechnicalNoticeInput
} from './types'

interface TechnicalNoticeViewQuery {
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  search?: string
  page?: number
  pageSize?: number
}

interface MaterialMasterViewQuery {
  search?: string
  status?: BomMaterialMasterStatus
  standardOnly?: boolean
  page?: number
  pageSize?: number
}

type MaterialMasterSearchResult = BomMaterialMaster & { matchScore?: number; matchReason?: string }
type MaterialMasterViewItem = MaterialMasterSearchResult & {
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  standardMaterialName?: string
  sourceMaterialMasterId?: string
  sourceMaterialNo?: string
  mergeMappingId?: string
  mergeRelationType?: BomMaterialMasterMergeRelationType
  standardResolutionMethod?: BomMaterialMasterStandardResolutionMethod
}

@Injectable()
export class BomTechnicalNoticeService {
  constructor(
    @InjectRepository(BomTechnicalNotice)
    private readonly noticeRepository: Repository<BomTechnicalNotice>,
    @InjectRepository(BomTechnicalNoticeChangeLine)
    private readonly changeLineRepository: Repository<BomTechnicalNoticeChangeLine>,
    @InjectRepository(BomMaterialMaster)
    private readonly materialMasterRepository: Repository<BomMaterialMaster>,
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>,
    private readonly materialMatcherService: BomTechnicalNoticeMaterialMatcherService,
    @Optional()
    private readonly materialGovernanceService?: BomMaterialMasterGovernanceService,
    @Optional()
    private readonly ontologyMatchEngine?: MaterialMatchEngineService
  ) {}

  async upsertTechnicalNotice(
    scope: BomDocumentScope,
    input: UpsertBomTechnicalNoticeInput
  ): Promise<BomTechnicalNotice> {
    this.requireNoticeLookup(input)
    const replaceExistingLines = input.replaceExistingLines ?? true

    return this.noticeRepository.manager.transaction(async (manager) => {
      const noticeRepository = manager.getRepository(BomTechnicalNotice)
      const changeLineRepository = manager.getRepository(BomTechnicalNoticeChangeLine)
      const materialItemRepository = manager.getRepository(BomMaterialItem)
      const existing = await this.findNoticeByInput(scope, input, noticeRepository)
      const incomingOriginalBomItemId = normalizeOptionalString(input.originalBomItemId)
      const originalBomItem = incomingOriginalBomItemId
        ? await this.getScopedImportedBomRoot(scope, incomingOriginalBomItemId, materialItemRepository)
        : undefined
      const notice = await noticeRepository.save(
        noticeRepository.create({
          ...(existing ?? {}),
          tenantId: scope.tenantId,
          organizationId: scope.organizationId ?? undefined,
          assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
          createdById: existing?.createdById ?? scope.userId ?? undefined,
          conversationId: scope.conversationId ?? existing?.conversationId,
          noticeNo: normalizeOptionalString(input.noticeNo) ?? existing?.noticeNo,
          workOrderNo: normalizeOptionalString(input.workOrderNo) ?? existing?.workOrderNo,
          projectNo: normalizeOptionalString(input.projectNo) ?? existing?.projectNo,
          contractNo: normalizeOptionalString(input.contractNo) ?? existing?.contractNo,
          customerName: normalizeOptionalString(input.customerName) ?? existing?.customerName,
          productModel: normalizeOptionalString(input.productModel) ?? existing?.productModel,
          productSpec: normalizeOptionalString(input.productSpec) ?? existing?.productSpec,
          quantity: normalizeOptionalString(input.quantity) ?? existing?.quantity,
          originalBomCode: normalizeOptionalString(input.originalBomCode) ?? existing?.originalBomCode,
          originalBomVersion: normalizeOptionalString(input.originalBomVersion) ?? existing?.originalBomVersion,
          originalBomItemId: originalBomItem?.id ?? existing?.originalBomItemId,
          noticeDate: normalizeOptionalString(input.noticeDate) ?? existing?.noticeDate,
          sourceFileName: normalizeOptionalString(input.sourceFileName) ?? existing?.sourceFileName,
          sourceFileHash:
            normalizeOptionalString(input.sourceFileHash) ??
            (input.documentText ? hashDocument(input.documentText) : existing?.sourceFileHash),
          documentText: input.documentText ?? existing?.documentText,
          documentSummary: normalizeOptionalString(input.documentSummary) ?? existing?.documentSummary,
          technicalRequirementsText:
            normalizeOptionalString(input.technicalRequirementsText) ?? existing?.technicalRequirementsText,
          status: input.status ?? existing?.status ?? 'parsing',
          parseConfidence: normalizeConfidence(input.parseConfidence) ?? existing?.parseConfidence,
          modelName: normalizeOptionalString(input.modelName) ?? existing?.modelName,
          modelRationale: normalizeOptionalString(input.modelRationale) ?? existing?.modelRationale,
          errorMessage: input.errorMessage === undefined ? existing?.errorMessage : normalizeOptionalString(input.errorMessage),
          finalizedAt: input.status === 'parsed' || input.status === 'confirmed' ? new Date() : existing?.finalizedAt
        })
      )

      if (!notice.id) {
        throw new BadRequestException('Technical notice was not saved')
      }

      if (existing?.id && replaceExistingLines) {
        await changeLineRepository.delete({
          noticeId: notice.id,
          ...this.changeLineScopeWhere(scope)
        })
      }

      return notice
    })
  }

  async upsertTechnicalNoticeChangeLine(
    scope: BomDocumentScope,
    input: BomTechnicalNoticeChangeLineInput
  ): Promise<BomTechnicalNoticeChangeLine> {
    const operationType = normalizeLineOperation(input.operationType)
    const lineId = normalizeOptionalString(input.lineId)
    let existing: BomTechnicalNoticeChangeLine | null = null
    let notice: BomTechnicalNotice | null = null

    if (lineId) {
      existing = await this.getScopedChangeLine(scope, lineId)
      notice = await this.getScopedNotice(scope, existing.noticeId)
    } else {
      notice = await this.findNoticeByInput(scope, input)
      if (!notice?.id) {
        throw new NotFoundException('Technical notice must be saved before saving change lines')
      }
      const lineNo = normalizeLineNo(input.lineNo)
      if (!lineNo) {
        throw new BadRequestException('lineNo is required for a new technical notice change line')
      }
      existing = await this.changeLineRepository.findOne({
        where: {
          noticeId: notice.id,
          lineNo,
          ...this.changeLineScopeWhere(scope)
        }
      })
    }

    const noticeId = notice?.id ?? existing?.noticeId
    if (!noticeId) {
      throw new BadRequestException('noticeId is required')
    }

    const line = this.changeLineRepository.create({
      ...(existing ?? {}),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      noticeId,
      lineNo: normalizeLineNo(input.lineNo) ?? existing?.lineNo,
      operationType,
      bomSection: normalizeOptionalString(input.bomSection) ?? existing?.bomSection,
      componentContext: normalizeOptionalString(input.componentContext) ?? existing?.componentContext,
      originalMaterialNo: normalizeOptionalString(input.originalMaterialNo) ?? existing?.originalMaterialNo,
      originalMaterialName: normalizeOptionalString(input.originalMaterialName) ?? existing?.originalMaterialName,
      targetMaterialNo: normalizeOptionalString(input.targetMaterialNo) ?? existing?.targetMaterialNo,
      targetMaterialName: normalizeOptionalString(input.targetMaterialName) ?? existing?.targetMaterialName,
      targetMaterialSpec: normalizeOptionalString(input.targetMaterialSpec) ?? existing?.targetMaterialSpec,
      quantity: normalizeOptionalString(input.quantity) ?? existing?.quantity,
      unit: normalizeOptionalString(input.unit) ?? existing?.unit,
      evidenceText: normalizeOptionalString(input.evidenceText) ?? existing?.evidenceText,
      confidence: normalizeConfidence(input.confidence) ?? existing?.confidence,
      aiJudgement: normalizeOptionalString(input.aiJudgement) ?? existing?.aiJudgement,
      reviewSuggestion: normalizeOptionalString(input.reviewSuggestion) ?? existing?.reviewSuggestion,
      reviewStatus: existing?.reviewStatus ?? 'pending',
      matchStatus: initialLineMatchStatus(operationType),
      finalOriginalMaterialNo:
        normalizeOptionalString(input.originalMaterialNo) ?? existing?.finalOriginalMaterialNo ?? existing?.originalMaterialNo,
      finalOriginalMaterialName:
        normalizeOptionalString(input.originalMaterialName) ??
        existing?.finalOriginalMaterialName ??
        existing?.originalMaterialName,
      finalTargetMaterialNo:
        normalizeOptionalString(input.targetMaterialNo) ?? existing?.finalTargetMaterialNo ?? existing?.targetMaterialNo,
      finalTargetMaterialName:
        normalizeOptionalString(input.targetMaterialName) ??
        existing?.finalTargetMaterialName ??
        existing?.targetMaterialName,
      finalQuantity: normalizeOptionalString(input.quantity) ?? existing?.finalQuantity ?? existing?.quantity,
      finalUnit: normalizeOptionalString(input.unit) ?? existing?.finalUnit ?? existing?.unit
    })

    return this.changeLineRepository.save(line)
  }

  async finalizeTechnicalNoticeParse(
    scope: BomDocumentScope,
    input: FinalizeBomTechnicalNoticeInput
  ): Promise<BomTechnicalNotice> {
    const notice = await this.requireNoticeByInput(scope, input)
    return this.noticeRepository.save({
      ...notice,
      status: input.status ?? 'parsed',
      parseConfidence: normalizeConfidence(input.parseConfidence) ?? notice.parseConfidence,
      modelName: normalizeOptionalString(input.modelName) ?? notice.modelName,
      modelRationale: normalizeOptionalString(input.modelRationale) ?? notice.modelRationale,
      errorMessage: undefined,
      finalizedAt: new Date()
    })
  }

  async reportTechnicalNoticeFailure(
    scope: BomDocumentScope,
    input: ReportBomTechnicalNoticeFailureInput
  ): Promise<BomTechnicalNotice> {
    const existing = await this.findNoticeByInput(scope, input)
    const notice = this.noticeRepository.create({
      ...(existing ?? {}),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
      createdById: existing?.createdById ?? scope.userId ?? undefined,
      conversationId: scope.conversationId ?? existing?.conversationId,
      noticeNo: normalizeOptionalString(input.noticeNo) ?? existing?.noticeNo,
      workOrderNo: normalizeOptionalString(input.workOrderNo) ?? existing?.workOrderNo,
      sourceFileName: normalizeOptionalString(input.sourceFileName) ?? existing?.sourceFileName,
      sourceFileHash: normalizeOptionalString(input.sourceFileHash) ?? existing?.sourceFileHash,
      status: 'failed',
      errorMessage: normalizeOptionalString(input.errorMessage) ?? 'Technical notice parsing failed',
      modelName: normalizeOptionalString(input.modelName) ?? existing?.modelName,
      modelRationale: normalizeOptionalString(input.modelRationale) ?? existing?.modelRationale,
      finalizedAt: new Date()
    })
    return this.noticeRepository.save(notice)
  }

  async matchTechnicalNoticeMaterials(
    scope: BomDocumentScope,
    input: MatchBomTechnicalNoticeMaterialsInput,
    platform: { knowledgebase?: import('@xpert-ai/plugin-sdk').KnowledgebaseApi } = {}
  ): Promise<{
    noticeId: string
    lineCount: number
    matched: number
    ambiguous: number
    unmatched: number
    notRequired: number
  }> {
    const notice = await this.requireNoticeByInput(scope, input)
    if (!notice.id) {
      throw new BadRequestException('noticeId is required')
    }
    const lineIds = normalizeStringArray(input.lineIds) ?? []
    const allLines = await this.changeLineRepository.find({
      where: {
        noticeId: notice.id,
        ...this.changeLineScopeWhere(scope)
      },
      order: {
        lineNo: 'ASC',
        createdAt: 'ASC'
      }
    })
    const lines = lineIds.length ? allLines.filter((line) => line.id && lineIds.includes(line.id)) : allLines
    const stats = {
      noticeId: notice.id,
      lineCount: lines.length,
      matched: 0,
      ambiguous: 0,
      unmatched: 0,
      notRequired: 0
    }
    const runtime = await this.materialMatcherService.buildRuntime(scope, input, platform)

    for (const line of lines) {
      const result = await this.materialMatcherService.matchLine(line, {
        ...runtime,
        knowledgebase: platform.knowledgebase
      })
      await this.changeLineRepository.save({
        ...line,
        matchStatus: result.matchStatus,
        matchedMaterialMasterId: result.matchedMaterialMasterId,
        matchScore: result.matchScore,
        matchRationale: result.matchRationale,
        matchCandidates: result.matchCandidates,
        matchTrace: result.matchTrace
          ? {
              ...result.matchTrace,
              noticeId: line.noticeId ?? notice.id,
              lineId: line.id ?? '',
              lineNo: String(line.lineNo ?? ''),
              targetQuery: buildMaterialQueryText(line)
            }
          : undefined,
        matchExecutedAt: result.executedAt,
        matchRetrievalProvider: runtime.retrievalProvider,
        matchRequestedRetrievalProvider: runtime.requestedRetrievalProvider,
        matchKnowledgebaseIds: runtime.knowledgebaseIds
      })
      if (result.matchStatus === 'matched') {
        stats.matched += 1
      } else if (result.matchStatus === 'ambiguous') {
        stats.ambiguous += 1
      } else if (result.matchStatus === 'not_required') {
        stats.notRequired += 1
      } else {
        stats.unmatched += 1
      }
    }

    return stats
  }

  async saveTechnicalNoticeLineReview(
    scope: BomDocumentScope,
    input: SaveBomTechnicalNoticeLineReviewInput
  ): Promise<BomTechnicalNoticeChangeLine> {
    const line = await this.getScopedChangeLine(scope, input.lineId)
    await this.markNoticeReviewing(scope, line.noticeId)
    const material = input.matchedMaterialMasterId
      ? await this.getScopedMaterialMaster(scope, input.matchedMaterialMasterId)
      : undefined
    if (material?.id) {
      const candidate = (line.matchCandidates ?? []).find((item) => item.materialMasterId === material.id)
      if (!candidate) {
        throw new BadRequestException('matchedMaterialMasterId must be selected from the current match candidate snapshot')
      }
    }
    const reviewStatus = normalizeReviewStatus(input.reviewStatus)
    const nextMatchTrace =
      material?.id && line.matchTrace
        ? {
            ...line.matchTrace,
            selectedCandidateKey:
              (line.matchCandidates ?? []).find((item) => item.materialMasterId === material.id)?.candidateKey ??
              line.matchTrace.selectedCandidateKey
          }
        : line.matchTrace
    return this.changeLineRepository.save({
      ...line,
      reviewStatus,
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date(),
      reviewComment: normalizeOptionalString(input.reviewComment) ?? line.reviewComment,
      matchedMaterialMasterId: material?.id ?? line.matchedMaterialMasterId,
      matchStatus: material?.id ? 'matched' : line.matchStatus,
      matchScore:
        material?.id
          ? (line.matchCandidates ?? []).find((item) => item.materialMasterId === material.id)?.score ?? line.matchScore
          : line.matchScore,
      matchRationale: material?.id ? 'Human selected material master record from current match snapshot.' : line.matchRationale,
      matchTrace: nextMatchTrace,
      finalOriginalMaterialNo:
        normalizeOptionalString(input.finalOriginalMaterialNo) ?? line.finalOriginalMaterialNo ?? line.originalMaterialNo,
      finalOriginalMaterialName:
        normalizeOptionalString(input.finalOriginalMaterialName) ??
        line.finalOriginalMaterialName ??
        line.originalMaterialName,
      finalTargetMaterialNo:
        normalizeOptionalString(input.finalTargetMaterialNo) ??
        material?.materialNo ??
        line.finalTargetMaterialNo ??
        line.targetMaterialNo,
      finalTargetMaterialName:
        normalizeOptionalString(input.finalTargetMaterialName) ??
        material?.materialName ??
        line.finalTargetMaterialName ??
        line.targetMaterialName,
      finalQuantity: normalizeOptionalString(input.finalQuantity) ?? line.finalQuantity ?? line.quantity,
      finalUnit: normalizeOptionalString(input.finalUnit) ?? material?.unit ?? line.finalUnit ?? line.unit
    })
  }

  async getTechnicalNoticeMaterialMatchDetail(scope: BomDocumentScope, input: { lineId?: string }) {
    const line = await this.getScopedChangeLine(scope, input.lineId)
    const candidates = Array.isArray(line.matchCandidates) ? line.matchCandidates : []
    const selectedCandidate =
      candidates.find((item) => item.materialMasterId === line.matchedMaterialMasterId) ??
      candidates.find((item) => item.candidateKey === line.matchTrace?.selectedCandidateKey)
    const recommendedCandidate = candidates.find((item) => item.candidateKey === line.matchTrace?.recommendedCandidateKey) ?? candidates[0]
    return {
      lineId: line.id,
      noticeId: line.noticeId,
      matchStatus: line.matchStatus,
      matchedMaterialMasterId: line.matchedMaterialMasterId,
      matchCandidates: candidates,
      matchTrace: line.matchTrace,
      recommendedCandidate,
      selectedCandidate
    }
  }

  async reindexMaterialMastersToKnowledgebase(
    scope: BomDocumentScope,
    input: ReindexBomMaterialMastersToKnowledgebaseInput,
    platform: {
      knowledgebase?: import('@xpert-ai/plugin-sdk').KnowledgebaseApi
      xpertId?: string | null
      agentKey?: string | null
      knowledgebaseIds?: string[]
      executionId?: string
      threadId?: string
    }
  ): Promise<BomMaterialMasterKnowledgebaseIndexResult[]> {
    return this.materialMatcherService.reindexMaterialMastersToKnowledgebase(input, scope, platform)
  }

  async prepareOriginalBomAiBindingChatMessage(
    scope: BomDocumentScope,
    input: { noticeId?: string }
  ): Promise<{
    noticeId: string
    commandKey: 'assistant.chat.send_message'
    payload: {
      text: string
      clientMessageId: string
      files: []
      attachments: []
      references: Array<{
        type: 'quote'
        label: string
        source: string
        text: string
      }>
      followUpMode: 'queue'
      state: {
        bomDocumentIntake: {
          action: 'bind_technical_notice_original_bom'
          noticeId: string
          clientMessageId: string
        }
      }
    }
  }> {
    const notice = await this.getScopedNotice(scope, input.noticeId)
    if (!notice.id) {
      throw new BadRequestException('noticeId is required')
    }
    const clientMessageId = bomArtifactSlug(`technical-notice-original-bom:${notice.id}:${randomUUID()}`)
    return {
      noticeId: notice.id,
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: buildOriginalBomBindingPrompt(notice, clientMessageId),
        clientMessageId,
        files: [],
        attachments: [],
        references: [
          {
            type: 'quote',
            label: 'Technical notice original BOM binding context',
            source: bomArtifactTableName('technical_notice'),
            text: buildOriginalBomBindingReference(notice)
          }
        ],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'bind_technical_notice_original_bom',
            noticeId: notice.id,
            clientMessageId
          }
        }
      }
    }
  }

  async bindTechnicalNoticeOriginalBom(
    scope: BomDocumentScope,
    input: BindTechnicalNoticeOriginalBomInput
  ): Promise<BomTechnicalNotice> {
    const notice = await this.getScopedNotice(scope, input.noticeId)
    const root = await this.getScopedImportedBomRoot(scope, input.originalBomItemId)
    return this.noticeRepository.save({
      ...notice,
      originalBomItemId: root.id,
      originalBomCode: normalizeOptionalString(input.originalBomCode) ?? notice.originalBomCode ?? root.itemNumber,
      originalBomVersion: normalizeOptionalString(input.originalBomVersion) ?? notice.originalBomVersion ?? root.version
    })
  }

  async searchImportedBomRoots(
    scope: BomDocumentScope,
    input: SearchImportedBomRootsInput = {}
  ): Promise<ImportedBomRootSearchResult[]> {
    const limit = clampInteger(input.limit, 1, 20, 10)
    const bomItemId = normalizeOptionalString(input.bomItemId)
    if (bomItemId) {
      const root = await this.getScopedImportedBomRoot(scope, bomItemId)
      return [toImportedBomRootSearchResult(root, { score: 1, reason: 'Exact BOM root primary key match.' })]
    }

    const originalBomCode = normalizeOptionalString(input.originalBomCode)
    const originalBomVersion = normalizeOptionalString(input.originalBomVersion)
    const workOrderNo = normalizeOptionalString(input.workOrderNo)
    const productModel = normalizeOptionalString(input.productModel)
    const sourceFileName = normalizeOptionalString(input.sourceFileName)
    const sourceFileHash = normalizeOptionalString(input.sourceFileHash)
    const query = normalizeOptionalString(input.query)
    if (!originalBomCode && !workOrderNo && !productModel && !sourceFileName && !sourceFileHash && !query) {
      throw new BadRequestException(
        'bomItemId, originalBomCode, workOrderNo, productModel, sourceFileName, sourceFileHash, or query is required'
      )
    }

    const where: FindOptionsWhere<BomMaterialItem> = {
      ...this.importedBomScopeWhere(scope),
      parentId: IsNull(),
      structureLevel: 0
    }
    if (sourceFileHash) {
      where.sourceFileHash = sourceFileHash
    }
    if (originalBomCode && originalBomVersion && !workOrderNo && !productModel && !sourceFileName && !query && !sourceFileHash) {
      where.itemNumber = originalBomCode
      where.version = originalBomVersion
    } else if (originalBomCode && !workOrderNo && !productModel && !sourceFileName && !query && !sourceFileHash) {
      where.itemNumber = originalBomCode
    }

    const roots = await this.materialItemRepository.find({
      where,
      order: {
        importedAt: 'DESC',
        updatedAt: 'DESC'
      },
      take: 500
    })
    const scored = roots
      .map((root) => {
        const match = scoreImportedBomRoot(root, {
          originalBomCode,
          originalBomVersion,
          workOrderNo,
          productModel,
          sourceFileName,
          query
        })
        return {
          root,
          score: match.score,
          reason: match.reason
        }
      })
      .filter((entry) => entry.score > 0)
      .sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score
        }
        const leftTime = left.root.importedAt instanceof Date ? left.root.importedAt.getTime() : 0
        const rightTime = right.root.importedAt instanceof Date ? right.root.importedAt.getTime() : 0
        return rightTime - leftTime
      })
      .slice(0, limit)
    return scored.map((entry) => toImportedBomRootSearchResult(entry.root, entry))
  }

  async upsertMaterialMaster(scope: BomDocumentScope, input: BomMaterialMasterInput): Promise<BomMaterialMaster> {
    const materialId = normalizeOptionalString(input.materialId)
    const materialNo = normalizeOptionalString(input.materialNo)
    const materialName = normalizeOptionalString(input.materialName)
    if (!materialId && !materialNo && !materialName) {
      throw new BadRequestException('materialId, materialNo, or materialName is required')
    }

    let existing: BomMaterialMaster | null = null
    if (materialId) {
      existing = await this.getScopedMaterialMaster(scope, materialId)
    } else if (materialNo) {
      existing = await this.materialMasterRepository.findOne({
        where: {
          materialNo,
          ...this.materialScopeWhere(scope)
        }
      })
    }

    const material = this.materialMasterRepository.create({
      ...(existing ?? {}),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
      createdById: existing?.createdById ?? scope.userId ?? undefined,
      materialNo: materialNo ?? existing?.materialNo,
      materialName: materialName ?? existing?.materialName,
      specification: normalizeOptionalString(input.specification) ?? existing?.specification,
      category: normalizeOptionalString(input.category) ?? existing?.category,
      unit: normalizeOptionalString(input.unit) ?? existing?.unit,
      status: input.status ?? existing?.status ?? 'active',
      isStandard: input.isStandard ?? existing?.isStandard ?? false,
      standardizedAt:
        input.isStandard === true && !existing?.standardizedAt ? new Date() : existing?.standardizedAt,
      standardizedById:
        input.isStandard === true && !existing?.standardizedById ? scope.userId ?? undefined : existing?.standardizedById,
      aliases: normalizeStringArray(input.aliases) ?? existing?.aliases,
      keywords: normalizeStringArray(input.keywords) ?? existing?.keywords,
      characteristics: normalizeMaterialCharacteristics(input.characteristics) ?? existing?.characteristics,
      description: normalizeOptionalString(input.description) ?? existing?.description,
      sourceNote: normalizeOptionalString(input.sourceNote) ?? existing?.sourceNote
    })

    return this.materialMasterRepository.save(material)
  }

  async searchMaterialMaster(
    scope: BomDocumentScope,
    input: SearchBomMaterialMasterInput = {}
  ): Promise<Array<BomMaterialMaster & { matchScore?: number; matchReason?: string }>> {
    const limit = clampInteger(input.limit, 1, 100, 20)
    const status = input.status === 'inactive' ? 'inactive' : input.status === 'active' ? 'active' : undefined
    const materials = await this.materialMasterRepository.find({
      where: {
        ...this.materialScopeWhere(scope),
        ...(status ? { status } : {}),
        ...(input.standardOnly ? { isStandard: true } : {})
      },
      order: {
        updatedAt: 'DESC',
        materialNo: 'ASC'
      },
      take: 500
    })
    const query = buildMaterialQuery(input)
    const queryTokens = tokenize(query)
    return materials
      .map((material) => {
        const scored = scoreMaterial(material, query, queryTokens)
        return {
          ...material,
          matchScore: scored.score,
          matchReason: scored.reason
        }
      })
      .filter((material) => !queryTokens.length || (material.matchScore ?? 0) > 0)
      .sort((left, right) => (right.matchScore ?? 0) - (left.matchScore ?? 0))
      .slice(0, limit)
  }

  async findSimilarMaterialMasters(scope: BomDocumentScope, input: FindSimilarBomMaterialMastersInput = {}) {
    const topK = clampInteger(input.topK, 1, 50, 10)
    const source = await this.findScopedMaterialMasterByIdentity(scope, input)
    const query = normalizeOptionalString(input.query) ?? buildMaterialSimilarityQuery(source)
    if (!query) {
      throw new BadRequestException('query, materialMasterId, or materialNo with searchable material profile is required')
    }
    if (
      this.ontologyMatchEngine &&
      source.id &&
      source.governanceStatus === 'published' &&
      source.primaryCategoryCode
    ) {
      const match = await this.ontologyMatchEngine.match({
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        userId: scope.userId ?? undefined
      }, {
        purpose: 'technical_substitution',
        queryMaterialId: source.id,
        topK: Math.min(topK, 20)
      })
      const ids = match.candidates.map((candidate) => candidate.candidateMaterialId)
      if (ids.length) {
        const materials = await this.materialMasterRepository.find({
          where: ids.map((id) => ({ ...this.materialScopeWhere(scope), id }))
        })
        const byId = new Map(materials.map((material) => [material.id, material]))
        const scored = match.candidates.flatMap((candidate) => {
          const material = byId.get(candidate.candidateMaterialId)
          return material
            ? [{
                ...material,
                matchScore: candidate.score,
                matchReason: `Material ontology ${match.ontologyVersion}; structured and three-view retrieval.`
              }]
            : []
        })
        const sourceItems = await this.attachMaterialMasterStandardOwnership(scope, [{
          ...source,
          matchScore: 1,
          matchReason: 'Canonical source material selected for ontology similarity search.'
        }])
        return {
          sourceMaterial: sourceItems[0],
          candidates: await this.attachMaterialMasterStandardOwnership(scope, scored),
          total: scored.length,
          query,
          topK,
          clientMessageId: normalizeOptionalString(input.clientMessageId),
          matchRunId: match.runId,
          ontologyVersion: match.ontologyVersion,
          indexVersion: match.indexVersion
        }
      }
    }
    const candidates = (await this.searchMaterialMaster(scope, {
      query,
      status: 'active',
      limit: 500
    })).filter((material) => !sameMaterialMaster(material, source) && (material.matchScore ?? 0) > 0)
    const sourceItems = await this.attachMaterialMasterStandardOwnership(scope, [
      {
        ...source,
        matchScore: 1,
        matchReason: 'Source material selected for similarity search.'
      }
    ])
    return {
      sourceMaterial: sourceItems[0],
      candidates: await this.attachMaterialMasterStandardOwnership(scope, candidates.slice(0, topK)),
      total: candidates.length,
      query,
      topK,
      clientMessageId: normalizeOptionalString(input.clientMessageId)
    }
  }

  async prepareMaterialMasterSimilarityChatMessage(
    scope: BomDocumentScope,
    input: FindSimilarBomMaterialMastersInput = {}
  ): Promise<{
    materialMasterId: string
    materialNo?: string
    commandKey: 'assistant.chat.send_message'
    payload: {
      text: string
      clientMessageId: string
      files: []
      attachments: []
      references: Array<{
        type: 'quote'
        label: string
        source: string
        text: string
      }>
      followUpMode: 'queue'
      state: {
        bomDocumentIntake: {
          action: 'recommend_similar_material_masters'
          materialMasterId: string
          materialNo?: string
          topK: number
          clientMessageId: string
        }
      }
    }
  }> {
    const source = await this.findScopedMaterialMasterByIdentity(scope, input)
    const materialMasterId = source.id ?? ''
    const topK = clampInteger(input.topK, 1, 20, 10)
    const clientMessageId = bomArtifactSlug(
      `material-master-similar:${materialMasterId || source.materialNo}:${randomUUID()}`
    )
    const requestedAt = new Date().toISOString()
    const review: BomMaterialMasterAiSimilarityReview = {
      status: 'requested',
      clientMessageId,
      sourceMaterialMasterId: materialMasterId || undefined,
      sourceMaterialNo: source.materialNo,
      requestedAt
    }
    await this.materialMasterRepository.save(
      this.materialMasterRepository.create({
        ...source,
        aiSimilarityReview: review
      })
    )
    return {
      materialMasterId,
      materialNo: source.materialNo,
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: buildMaterialMasterSimilarityPrompt(source, topK, clientMessageId),
        clientMessageId,
        files: [],
        attachments: [],
        references: [
          {
            type: 'quote',
            label: 'Material master similarity search context',
            source: `${BOM_MATERIAL_MASTER_DOCUMENT_TYPE}:${materialMasterId || source.materialNo || 'unknown'}`,
            text: buildMaterialMasterSimilarityReference(source)
          }
        ],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'recommend_similar_material_masters',
            materialMasterId,
            materialNo: source.materialNo,
            topK,
            clientMessageId
          }
        }
      }
    }
  }

  async markMaterialMasterSimilarityDispatched(
    scope: BomDocumentScope,
    input: MarkBomMaterialMasterSimilarityDispatchedInput
  ) {
    const clientMessageId = requireIdentifier(input.clientMessageId, 'clientMessageId is required')
    const source = await this.findScopedMaterialMasterByIdentity(scope, input)
    const now = new Date().toISOString()
    const current = source.aiSimilarityReview?.clientMessageId === clientMessageId ? source.aiSimilarityReview : undefined
    const review: BomMaterialMasterAiSimilarityReview = {
      ...(current ?? {}),
      status: 'dispatched',
      clientMessageId,
      sourceMaterialMasterId: source.id,
      sourceMaterialNo: source.materialNo,
      requestedAt: current?.requestedAt ?? now,
      dispatchedAt: now
    }
    await this.materialMasterRepository.save(
      this.materialMasterRepository.create({
        ...source,
        aiSimilarityReview: review
      })
    )
    return this.getMaterialMasterSimilarityReview(scope, {
      materialMasterId: source.id,
      materialNo: source.materialNo,
      clientMessageId
    })
  }

  async markMaterialMasterSimilarityFailed(
    scope: BomDocumentScope,
    input: MarkBomMaterialMasterSimilarityFailedInput
  ) {
    const clientMessageId = requireIdentifier(input.clientMessageId, 'clientMessageId is required')
    const source = await this.findScopedMaterialMasterByIdentity(scope, input)
    const now = new Date().toISOString()
    const current = source.aiSimilarityReview?.clientMessageId === clientMessageId ? source.aiSimilarityReview : undefined
    const review: BomMaterialMasterAiSimilarityReview = {
      ...(current ?? {}),
      status: 'failed',
      clientMessageId,
      sourceMaterialMasterId: source.id,
      sourceMaterialNo: source.materialNo,
      requestedAt: current?.requestedAt ?? now,
      dispatchedAt: current?.dispatchedAt,
      failedAt: now,
      errorMessage: normalizeOptionalString(input.errorMessage)
    }
    await this.materialMasterRepository.save(
      this.materialMasterRepository.create({
        ...source,
        aiSimilarityReview: review
      })
    )
    return this.getMaterialMasterSimilarityReview(scope, {
      materialMasterId: source.id,
      materialNo: source.materialNo,
      clientMessageId
    })
  }

  async submitMaterialMasterSimilarityRecommendation(
    scope: BomDocumentScope,
    input: SubmitBomMaterialMasterSimilarityRecommendationInput
  ) {
    const clientMessageId = requireIdentifier(input.clientMessageId, 'clientMessageId is required')
    const source = await this.findScopedMaterialMasterByIdentity(scope, {
      materialMasterId: input.sourceMaterialMasterId,
      materialNo: input.sourceMaterialNo
    })
    const current = source.aiSimilarityReview
    if (current?.clientMessageId && current.clientMessageId !== clientMessageId) {
      throw new BadRequestException('clientMessageId does not match the latest material similarity review request')
    }
    const recommendedCandidates = normalizeSimilarityRecommendationCandidates(input.recommendedCandidates)
    if (!recommendedCandidates.length) {
      throw new BadRequestException('recommendedCandidates must include at least one candidate with id/no, confidence, reason, and recommendationType')
    }
    const rejectedCandidates = normalizeSimilarityRecommendationCandidates(input.rejectedCandidates)
    const now = new Date().toISOString()
    const review: BomMaterialMasterAiSimilarityReview = {
      ...(current ?? {}),
      status: 'completed',
      clientMessageId,
      sourceMaterialMasterId: source.id,
      sourceMaterialNo: source.materialNo,
      recommendedCandidates,
      rejectedCandidates,
      summary: normalizeOptionalString(input.summary),
      openQuestions: normalizeStringList(input.openQuestions),
      requestedAt: current?.requestedAt ?? now,
      dispatchedAt: current?.dispatchedAt,
      completedAt: now,
      failedAt: undefined,
      errorMessage: undefined
    }
    await this.materialMasterRepository.save(
      this.materialMasterRepository.create({
        ...source,
        aiSimilarityReview: review
      })
    )
    return this.getMaterialMasterSimilarityReview(scope, {
      materialMasterId: source.id,
      materialNo: source.materialNo,
      clientMessageId
    })
  }

  async getMaterialMasterSimilarityReview(
    scope: BomDocumentScope,
    input: GetBomMaterialMasterSimilarityReviewInput
  ) {
    const source = await this.findScopedMaterialMasterByIdentity(scope, input)
    const requestedClientMessageId = normalizeOptionalString(input.clientMessageId)
    const review = source.aiSimilarityReview
    if (requestedClientMessageId && review?.clientMessageId !== requestedClientMessageId) {
      throw new NotFoundException(`Material similarity review '${requestedClientMessageId}' was not found`)
    }
    const sourceItems = await this.attachMaterialMasterStandardOwnership(scope, [source])
    return {
      sourceMaterial: sourceItems[0],
      review,
      recommendedCandidates: await this.resolveSimilarityReviewCandidates(scope, review?.recommendedCandidates),
      rejectedCandidates: review?.rejectedCandidates ?? []
    }
  }

  async getTechnicalNoticeViewData(scope: BomDocumentScope, input: TechnicalNoticeViewQuery = {}) {
    const page = clampInteger(input.page, 1, 100000, 1)
    const pageSize = clampInteger(input.pageSize, 1, 100, 20)
    const search = normalizeOptionalString(input.search)
    const notices = await this.noticeRepository.find({
      where: this.noticeScopeWhere(scope),
      relations: {
        originalBomItem: true
      },
      order: {
        updatedAt: 'DESC',
        createdAt: 'DESC'
      },
      take: 500
    })
    const filtered = search ? notices.filter((notice) => noticeMatchesSearch(notice, search)) : notices
    const hasSelectedNoticeInput = Boolean(
      normalizeOptionalString(input.noticeId) ||
        normalizeOptionalString(input.noticeNo) ||
        normalizeOptionalString(input.workOrderNo)
    )
    const selectedNotice = hasSelectedNoticeInput ? await this.findNoticeByInput(scope, input) : null
    const changeLines = selectedNotice?.id
      ? await this.changeLineRepository.find({
          where: {
            noticeId: selectedNotice.id,
            ...this.changeLineScopeWhere(scope)
          },
          order: {
            lineNo: 'ASC',
            createdAt: 'ASC'
          }
        })
      : []
    const originalBomTree = selectedNotice?.originalBomItemId
      ? await this.findImportedBomTree(scope, selectedNotice.originalBomItemId)
      : []

    return {
      items: changeLines,
      total: changeLines.length,
      summary: {
        mode: 'technicalNotices',
        noticesTotal: filtered.length,
        page,
        pageSize,
        stats: buildNoticeLineStats(changeLines)
      },
      meta: {
        notices: filtered.slice((page - 1) * pageSize, page * pageSize),
        selectedNotice,
        selectedNoticeId: selectedNotice?.id,
        originalBomTree
      }
    }
  }

  async getMaterialMasterViewData(scope: BomDocumentScope, input: MaterialMasterViewQuery = {}) {
    const page = clampInteger(input.page, 1, 100000, 1)
    const pageSize = clampInteger(input.pageSize, 1, 100, 20)
    const items = await this.searchMaterialMaster(scope, {
      query: input.search,
      status: input.status,
      standardOnly: input.standardOnly,
      limit: 500
    })
    const pageItems = items.slice((page - 1) * pageSize, page * pageSize)
    return {
      items: await this.attachMaterialMasterStandardOwnership(scope, pageItems),
      total: items.length,
      summary: {
        mode: 'materialMaster',
        page,
        pageSize,
        search: input.search,
        status: input.status,
        standardOnly: input.standardOnly
      },
      meta: {
        viewMode: 'materialMaster'
      }
    }
  }

  private async attachMaterialMasterStandardOwnership(
    scope: BomDocumentScope,
    materials: MaterialMasterSearchResult[]
  ): Promise<MaterialMasterViewItem[]> {
    if (!materials.length || !this.materialGovernanceService) {
      return materials
    }
    return Promise.all(
      materials.map(async (material) => {
        const resolution = await this.materialGovernanceService?.resolveStandardMaterial(scope, {
          materialMasterId: material.id,
          materialNo: material.materialNo
        })
        const standardMaterial = resolution?.standardMaterial
        return {
          ...material,
          standardMaterialMasterId: standardMaterial?.id,
          standardMaterialNo: standardMaterial?.materialNo,
          standardMaterialName: standardMaterial?.materialName,
          sourceMaterialMasterId: resolution?.material?.id,
          sourceMaterialNo: resolution?.material?.materialNo,
          mergeMappingId: resolution?.mapping?.id ?? resolution?.resolution.mappingId,
          mergeRelationType: resolution?.mapping?.relationType ?? resolution?.resolution.relationType,
          standardResolutionMethod: resolution?.resolution.method ?? 'none'
        }
      })
    )
  }

  async confirmMaterialMasterMerge(scope: BomDocumentScope, input: ConfirmBomMaterialMasterMergeInput) {
    return this.requireMaterialGovernanceService().confirmMerge(scope, input)
  }

  async unmergeMaterialMaster(scope: BomDocumentScope, input: UnmergeBomMaterialMasterInput) {
    return this.requireMaterialGovernanceService().unmerge(scope, input)
  }

  async getMaterialMasterMergeGroup(scope: BomDocumentScope, input: GetBomMaterialMasterMergeGroupInput) {
    return this.requireMaterialGovernanceService().getMergeGroup(scope, input)
  }

  async searchStandardMaterialMasters(scope: BomDocumentScope, input: SearchBomMaterialMasterInput = {}) {
    return this.requireMaterialGovernanceService().searchStandardMaterialMasters(scope, input)
  }

  private requireMaterialGovernanceService() {
    if (!this.materialGovernanceService) {
      throw new BadRequestException('material master governance service is not available')
    }
    return this.materialGovernanceService
  }

  private async markNoticeReviewing(scope: BomDocumentScope, noticeId?: string) {
    if (!noticeId) {
      return
    }
    const notice = await this.getScopedNotice(scope, noticeId)
    if (notice.status === 'parsed' || notice.status === 'parsing') {
      await this.noticeRepository.save({
        ...notice,
        status: 'reviewing'
      })
    }
  }

  private async requireNoticeByInput(
    scope: BomDocumentScope,
    input: { noticeId?: string; noticeNo?: string; workOrderNo?: string }
  ): Promise<BomTechnicalNotice> {
    const notice = await this.findNoticeByInput(scope, input)
    if (!notice) {
      throw new NotFoundException('Technical notice was not found')
    }
    return notice
  }

  private async getScopedNotice(scope: BomDocumentScope, noticeId: string | undefined): Promise<BomTechnicalNotice> {
    const id = requireIdentifier(noticeId, 'noticeId is required')
    const notice = await this.noticeRepository.findOne({
      where: {
        id,
        ...this.noticeScopeWhere(scope)
      },
      relations: {
        originalBomItem: true
      }
    })
    if (!notice) {
      throw new NotFoundException(`Technical notice '${id}' was not found`)
    }
    return notice
  }

  private async getScopedChangeLine(
    scope: BomDocumentScope,
    lineId: string | undefined
  ): Promise<BomTechnicalNoticeChangeLine> {
    const id = requireIdentifier(lineId, 'lineId is required')
    const line = await this.changeLineRepository.findOne({
      where: {
        id,
        ...this.changeLineScopeWhere(scope)
      }
    })
    if (!line) {
      throw new NotFoundException(`Technical notice change line '${id}' was not found`)
    }
    return line
  }

  private async getScopedMaterialMaster(
    scope: BomDocumentScope,
    materialId: string | undefined
  ): Promise<BomMaterialMaster> {
    const id = requireIdentifier(materialId, 'materialId is required')
    const material = await this.materialMasterRepository.findOne({
      where: {
        id,
        ...this.materialScopeWhere(scope)
      }
    })
    if (!material) {
      throw new NotFoundException(`Material master '${id}' was not found`)
    }
    return material
  }

  private async findScopedMaterialMasterByIdentity(
    scope: BomDocumentScope,
    input: { materialMasterId?: string; materialNo?: string }
  ): Promise<BomMaterialMaster> {
    const materialId = normalizeOptionalString(input.materialMasterId)
    if (materialId) {
      return this.getScopedMaterialMaster(scope, materialId)
    }
    const materialNo = normalizeOptionalString(input.materialNo)
    if (!materialNo) {
      throw new BadRequestException('materialMasterId or materialNo is required')
    }
    const material = await this.materialMasterRepository.findOne({
      where: {
        materialNo,
        ...this.materialScopeWhere(scope)
      }
    })
    if (!material) {
      throw new NotFoundException(`Material master '${materialNo}' was not found`)
    }
    return material
  }

  private async resolveSimilarityReviewCandidates(
    scope: BomDocumentScope,
    candidates: BomMaterialMasterSimilarityRecommendationCandidate[] | undefined
  ) {
    const results: Array<
      Partial<BomMaterialMaster> & {
        materialMasterId?: string
        score?: number
        matchScore?: number
        confidence: number
        reason: string
        matchReason: string
        recommendationType: BomMaterialMasterSimilarityRecommendationType
        rank: number
      }
    > = []
    for (const [index, candidate] of (candidates ?? []).entries()) {
      let material: BomMaterialMaster | undefined
      try {
        material = await this.findScopedMaterialMasterByIdentity(scope, {
          materialMasterId: candidate.materialMasterId,
          materialNo: candidate.materialNo
        })
      } catch (_error) {
        material = undefined
      }
      const materialItems = material ? await this.attachMaterialMasterStandardOwnership(scope, [material]) : []
      const materialItem = materialItems[0]
      results.push({
        ...(materialItem ?? {}),
        id: materialItem?.id ?? candidate.materialMasterId,
        materialMasterId: materialItem?.id ?? candidate.materialMasterId,
        materialNo: materialItem?.materialNo ?? candidate.materialNo,
        materialName: materialItem?.materialName ?? candidate.materialName,
        score: candidate.score ?? candidate.confidence,
        matchScore: candidate.score ?? candidate.confidence,
        confidence: candidate.confidence,
        reason: candidate.reason,
        matchReason: candidate.reason,
        recommendationType: candidate.recommendationType,
        rank: candidate.rank ?? index + 1
      })
    }
    return results
  }

  private async getScopedImportedBomRoot(
    scope: BomDocumentScope,
    bomItemId: string | undefined,
    repository = this.materialItemRepository
  ): Promise<BomMaterialItem> {
    const id = requireIdentifier(bomItemId, 'bomItemId is required')
    const root = await repository.findOne({
      where: {
        id,
        ...this.importedBomScopeWhere(scope)
      }
    })
    if (!root) {
      throw new NotFoundException(`Imported BOM '${id}' was not found`)
    }
    if (root.parentId || (typeof root.structureLevel === 'number' && root.structureLevel !== 0)) {
      throw new BadRequestException(`Imported BOM '${id}' is not a root BOM record`)
    }
    return root
  }

  private async findImportedBomTree(scope: BomDocumentScope, rootId: string): Promise<BomMaterialItem[]> {
    const items = await this.materialItemRepository.find({
      where: [
        {
          id: rootId,
          ...this.importedBomScopeWhere(scope)
        },
        {
          rootId,
          ...this.importedBomScopeWhere(scope)
        }
      ],
      order: {
        structureLevel: 'ASC',
        sortIndex: 'ASC'
      }
    })
    return buildImportedBomTree(items)
  }

  private async findNoticeByInput(
    scope: BomDocumentScope,
    input: { noticeId?: string; noticeNo?: string; workOrderNo?: string; sourceFileHash?: string },
    repository = this.noticeRepository
  ): Promise<BomTechnicalNotice | null> {
    const noticeId = normalizeOptionalString(input.noticeId)
    if (noticeId) {
      return repository.findOne({
        where: {
          id: noticeId,
          ...this.noticeScopeWhere(scope)
        },
        relations: {
          originalBomItem: true
        }
      })
    }
    const noticeNo = normalizeOptionalString(input.noticeNo)
    if (noticeNo) {
      return repository.findOne({
        where: {
          noticeNo,
          ...this.noticeScopeWhere(scope)
        },
        relations: {
          originalBomItem: true
        },
        order: {
          updatedAt: 'DESC'
        }
      })
    }
    const workOrderNo = normalizeOptionalString(input.workOrderNo)
    if (workOrderNo) {
      return repository.findOne({
        where: {
          workOrderNo,
          ...this.noticeScopeWhere(scope)
        },
        relations: {
          originalBomItem: true
        },
        order: {
          updatedAt: 'DESC'
        }
      })
    }
    const sourceFileHash = normalizeOptionalString(input.sourceFileHash)
    if (sourceFileHash) {
      return repository.findOne({
        where: {
          sourceFileHash,
          ...this.noticeScopeWhere(scope)
        },
        relations: {
          originalBomItem: true
        },
        order: {
          updatedAt: 'DESC'
        }
      })
    }
    return null
  }

  private requireNoticeLookup(input: { noticeId?: string; noticeNo?: string; workOrderNo?: string; sourceFileHash?: string }) {
    if (
      normalizeOptionalString(input.noticeId) ||
      normalizeOptionalString(input.noticeNo) ||
      normalizeOptionalString(input.workOrderNo) ||
      normalizeOptionalString(input.sourceFileHash)
    ) {
      return
    }
    throw new BadRequestException('noticeId, noticeNo, workOrderNo, or sourceFileHash is required')
  }

  private noticeScopeWhere(scope: BomDocumentScope): FindOptionsWhere<BomTechnicalNotice> {
    const where: FindOptionsWhere<BomTechnicalNotice> = {}
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    return where
  }

  private changeLineScopeWhere(scope: BomDocumentScope): FindOptionsWhere<BomTechnicalNoticeChangeLine> {
    const where: FindOptionsWhere<BomTechnicalNoticeChangeLine> = {}
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    return where
  }

  private materialScopeWhere(scope: BomDocumentScope): FindOptionsWhere<BomMaterialMaster> {
    const where: FindOptionsWhere<BomMaterialMaster> = {}
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    return where
  }

  private importedBomScopeWhere(scope: BomDocumentScope): FindOptionsWhere<BomMaterialItem> {
    const where: FindOptionsWhere<BomMaterialItem> = {}
    if (scope.tenantId) {
      where.tenantId = scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    return where
  }
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const items = value.map((item) => normalizeOptionalString(item)).filter((item): item is string => Boolean(item))
  return items.length ? Array.from(new Set(items)) : undefined
}

function requireIdentifier(value: string | undefined, message: string) {
  const normalized = normalizeOptionalString(value)
  if (!normalized) {
    throw new BadRequestException(message)
  }
  return normalized
}

function normalizeSimilarityRecommendationCandidates(
  value: BomMaterialMasterSimilarityRecommendationCandidate[] | undefined
): BomMaterialMasterSimilarityRecommendationCandidate[] {
  if (!Array.isArray(value)) {
    return []
  }
  const candidates = value
    .map((candidate, index) => normalizeSimilarityRecommendationCandidate(candidate, index))
    .filter((candidate): candidate is BomMaterialMasterSimilarityRecommendationCandidate => Boolean(candidate))
  return candidates
}

function normalizeSimilarityRecommendationCandidate(
  candidate: BomMaterialMasterSimilarityRecommendationCandidate,
  index: number
): BomMaterialMasterSimilarityRecommendationCandidate | undefined {
  const materialMasterId = normalizeOptionalString(candidate.materialMasterId)
  const materialNo = normalizeOptionalString(candidate.materialNo)
  const materialName = normalizeOptionalString(candidate.materialName)
  const confidence = normalizeSimilarityConfidence(candidate.confidence)
  const reason = normalizeOptionalString(candidate.reason)
  const recommendationType = normalizeSimilarityRecommendationType(candidate.recommendationType)
  if ((!materialMasterId && !materialNo) || confidence === undefined || !reason || !recommendationType) {
    return undefined
  }
  const score = normalizeSimilarityConfidence(candidate.score)
  return {
    materialMasterId,
    materialNo,
    materialName,
    confidence,
    reason,
    recommendationType,
    rank: typeof candidate.rank === 'number' && Number.isFinite(candidate.rank) ? Math.max(1, Math.trunc(candidate.rank)) : index + 1,
    score
  }
}

function normalizeSimilarityConfidence(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined
  }
  return Math.min(1, Math.max(0, value))
}

function normalizeSimilarityRecommendationType(value: unknown): BomMaterialMasterSimilarityRecommendationType | undefined {
  if (
    value === 'same_material' ||
    value === 'possible_same_material' ||
    value === 'not_same_material' ||
    value === 'uncertain'
  ) {
    return value
  }
  return undefined
}

function normalizeLineNo(value: string | number | undefined): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return normalizeOptionalString(value)
}

function normalizeLineOperation(value: BomTechnicalNoticeLineOperation | undefined): BomTechnicalNoticeLineOperation {
  if (value === 'replace' || value === 'delete' || value === 'add') {
    return value
  }
  throw new BadRequestException('operationType must be replace, delete, or add')
}

function normalizeReviewStatus(
  value: BomTechnicalNoticeLineReviewStatus | undefined
): BomTechnicalNoticeLineReviewStatus {
  if (value === 'pending' || value === 'confirmed' || value === 'modified' || value === 'rejected') {
    return value
  }
  throw new BadRequestException('reviewStatus must be pending, confirmed, modified, or rejected')
}

function initialLineMatchStatus(operationType: BomTechnicalNoticeLineOperation): BomTechnicalNoticeMaterialMatchStatus {
  return operationType === 'delete' ? 'not_required' : 'unmatched'
}

function normalizeConfidence(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined
  }
  return Math.max(0, Math.min(1, value))
}

function normalizeStringArray(value: string[] | undefined): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    const normalized = normalizeOptionalString(item)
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

function normalizeMaterialCharacteristics(value: BomMaterialCharacteristic[] | undefined): BomMaterialCharacteristic[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const result = value
    .map((item) => ({
      key: normalizeOptionalString(item.key) ?? '',
      label: normalizeOptionalString(item.label),
      value: normalizeOptionalString(item.value) ?? '',
      unit: normalizeOptionalString(item.unit),
      category: normalizeOptionalString(item.category),
      source: normalizeOptionalString(item.source)
    }))
    .filter((item) => item.key && item.value)
  return result.length ? result : undefined
}

function hashDocument(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

function toImportedBomRootSearchResult(
  root: BomMaterialItem,
  match?: { score?: number; reason?: string }
): ImportedBomRootSearchResult {
  return {
    bomItemId: root.id ?? '',
    itemNumber: root.itemNumber,
    code: root.code,
    productCode: root.productCode,
    name: root.name,
    chineseDescription: root.chineseDescription,
    version: root.version,
    sourceFileName: root.sourceFileName,
    sourceFileHash: root.sourceFileHash,
    worksheetName: root.worksheetName,
    importedAt: root.importedAt,
    updatedAt: root.updatedAt,
    workOrderId: root.workOrderId,
    matchScore: match?.score,
    matchReason: match?.reason
  }
}

function buildImportedBomTree(items: BomMaterialItem[]): BomMaterialItem[] {
  const sorted = [...items].sort((left, right) => {
    const leftLevel = typeof left.structureLevel === 'number' ? left.structureLevel : 0
    const rightLevel = typeof right.structureLevel === 'number' ? right.structureLevel : 0
    if (leftLevel !== rightLevel) {
      return leftLevel - rightLevel
    }
    const leftIndex = typeof left.sortIndex === 'number' ? left.sortIndex : 0
    const rightIndex = typeof right.sortIndex === 'number' ? right.sortIndex : 0
    return leftIndex - rightIndex
  })
  const byId = new Map<string, BomMaterialItem>()
  const roots: BomMaterialItem[] = []

  for (const item of sorted) {
    if (!item.id) {
      continue
    }
    byId.set(item.id, {
      ...item,
      children: []
    })
  }

  for (const item of byId.values()) {
    if (item.parentId) {
      const parent = byId.get(item.parentId)
      if (parent) {
        parent.children = [...(parent.children ?? []), item]
        continue
      }
    }
    roots.push(item)
  }

  return roots
}

function buildOriginalBomBindingPrompt(notice: BomTechnicalNotice, clientMessageId: string) {
  return [
    '请帮当前技术通知单查找并绑定对应的原 BOM 导入记录。',
    `noticeId: ${notice.id}`,
    `workOrderNo: ${notice.workOrderNo || '-'}`,
    `noticeNo: ${notice.noticeNo || '-'}`,
    `originalBomCode: ${notice.originalBomCode || '-'}`,
    `originalBomVersion: ${notice.originalBomVersion || '-'}`,
    `productModel: ${notice.productModel || '-'}`,
    `sourceFileName: ${notice.sourceFileName || '-'}`,
    '',
    '操作要求:',
    '1. 如果 originalBomCode 有值，先调用 bom_search_imported_bom_roots，使用 originalBomCode 作为首选搜索条件；如果 originalBomVersion 有值，同时传 originalBomVersion。',
    '2. 如果没有唯一结果，可继续补充 workOrderNo、productModel、sourceFileName 或 query 做模糊搜索，但仍只能绑定导入 BOM 根记录。',
    '3. 只有找到唯一可信的导入 BOM 根记录时，调用 bom_bind_technical_notice_original_bom，传 noticeId 和返回的 bomItemId 作为 originalBomItemId。',
    '4. 如果没有匹配或存在多个候选，不要猜测绑定；请在回复中列出候选和需要人工确认的原因。',
    '5. 不要修改物料替换明细，不要调用会重置明细的工具。',
    `clientMessageId: ${clientMessageId}`
  ].join('\n')
}

function buildOriginalBomBindingReference(notice: BomTechnicalNotice) {
  return JSON.stringify(
    {
      noticeId: notice.id,
      noticeNo: notice.noticeNo,
      workOrderNo: notice.workOrderNo,
      projectNo: notice.projectNo,
      contractNo: notice.contractNo,
      customerName: notice.customerName,
      productModel: notice.productModel,
      productSpec: notice.productSpec,
      quantity: notice.quantity,
      originalBomCode: notice.originalBomCode,
      originalBomVersion: notice.originalBomVersion,
      originalBomItemId: notice.originalBomItemId,
      sourceFileName: notice.sourceFileName,
      sourceFileHash: notice.sourceFileHash,
      documentSummary: notice.documentSummary
    },
    null,
    2
  )
}

function buildMaterialQuery(input: SearchBomMaterialMasterInput) {
  return [
    normalizeOptionalString(input.materialNo),
    normalizeOptionalString(input.materialName),
    normalizeOptionalString(input.query)
  ]
    .filter((value): value is string => Boolean(value))
    .join(' ')
}

function buildMaterialSimilarityQuery(material: BomMaterialMaster) {
  const characteristics = material.characteristics ?? []
  return [
    material.materialName,
    material.specification,
    material.category,
    material.unit,
    material.description,
    ...(material.aliases ?? []),
    ...(material.keywords ?? []),
    ...characteristics.flatMap((item) => [item.key, item.label, item.value, item.unit, item.category]),
    material.materialNo
  ]
    .map((value) => normalizeOptionalString(value))
    .filter((value): value is string => Boolean(value))
    .join(' ')
}

function sameMaterialMaster(left: BomMaterialMaster, right: BomMaterialMaster) {
  return Boolean(left.id && right.id && left.id === right.id) || Boolean(left.materialNo && right.materialNo && left.materialNo === right.materialNo)
}

function buildMaterialMasterSimilarityReference(material: BomMaterialMaster) {
  return JSON.stringify(
    {
      materialMasterId: material.id,
      materialNo: material.materialNo,
      materialName: material.materialName,
      specification: material.specification,
      category: material.category,
      unit: material.unit,
      aliases: material.aliases ?? [],
      keywords: material.keywords ?? [],
      characteristics: material.characteristics ?? [],
      description: material.description,
      sourceNote: material.sourceNote,
      isStandard: material.isStandard
    },
    null,
    2
  )
}

function buildMaterialMasterSimilarityPrompt(material: BomMaterialMaster, topK: number, clientMessageId: string) {
  return [
    '请在系统物料主数据中查找与当前物料相似、可能实际为同一种物料的候选物料，并提交结构化推荐结果。',
    '',
    '强制流程：',
    '1. 必须先调用 bom_find_similar_material_masters 获取 TopK 原始算法候选，不要自行编造物料候选。',
    '2. 必须阅读候选物料的物料号、名称、规格型号、分类、单位、别名、关键词、特性、描述、是否标准物料及归属标准物料信息。',
    '3. 必须基于语义判断，把“可能同物料/建议归并”的候选放入 recommendedCandidates，把“不建议归并/证据不足”的候选放入 rejectedCandidates。',
    '4. 必须调用 bom_submit_material_master_similarity_recommendation 提交结构化推荐结果，提交后前端才会弹出归并 Dialog。',
    '5. 禁止调用 bom_confirm_material_master_merge；最终归并必须由用户在 Dialog 中人工确认。',
    '',
    '推荐字段要求：',
    '- recommendedCandidates 只能来自 bom_find_similar_material_masters 返回的候选。',
    '- 每个 recommendedCandidates 项必须包含 materialMasterId 或 materialNo、confidence(0-1)、reason、recommendationType。',
    '- recommendationType 使用 same_material、possible_same_material、uncertain 或 not_same_material；推荐归并优先使用 same_material 或 possible_same_material。',
    '- summary 用一句话概括推荐依据；openQuestions 列出仍需人工确认的问题。',
    '',
    '工具调用参数：',
    `- materialMasterId: ${material.id ?? ''}`,
    `- materialNo: ${material.materialNo ?? ''}`,
    `- topK: ${topK}`,
    `- clientMessageId: ${clientMessageId}`,
    '',
    '提交推荐结果时必须使用：',
    `- clientMessageId: ${clientMessageId}`,
    `- sourceMaterialMasterId: ${material.id ?? ''}`,
    `- sourceMaterialNo: ${material.materialNo ?? ''}`,
    '',
    '当前物料：',
    `- 物料号：${material.materialNo ?? '-'}`,
    `- 物料名称：${material.materialName ?? '-'}`,
    `- 规格型号：${material.specification ?? '-'}`,
    `- 分类：${material.category ?? '-'}`,
    `- 单位：${material.unit ?? '-'}`,
    '',
    `clientMessageId: ${clientMessageId}`
  ].join('\n')
}

function buildImportedBomRootQuery(input: {
  originalBomCode?: string
  originalBomVersion?: string
  workOrderNo?: string
  productModel?: string
  sourceFileName?: string
  query?: string
}) {
  return [
    normalizeOptionalString(input.originalBomCode),
    normalizeOptionalString(input.originalBomVersion),
    normalizeOptionalString(input.workOrderNo),
    normalizeOptionalString(input.productModel),
    normalizeOptionalString(input.sourceFileName),
    normalizeOptionalString(input.query)
  ]
    .filter((value): value is string => Boolean(value))
    .join(' ')
}

function buildMaterialQueryText(line: BomTechnicalNoticeChangeLine) {
  return [line.targetMaterialNo, line.targetMaterialName, line.targetMaterialSpec, line.bomSection, line.componentContext]
    .filter(Boolean)
    .join(' ')
}

function tokenize(value: string | undefined) {
  return (value ?? '')
    .toLowerCase()
    .split(/[\s,，;；/\\|]+/)
    .map((token) => token.trim())
    .filter(Boolean)
}

function scoreMaterial(material: BomMaterialMaster, query: string, tokens: string[]) {
  if (!tokens.length) {
    return { score: 1, reason: 'No query filter.' }
  }
  const materialNo = (material.materialNo ?? '').toLowerCase()
  const materialName = (material.materialName ?? '').toLowerCase()
  const aliases = (material.aliases ?? []).map((item) => item.toLowerCase())
  const keywords = (material.keywords ?? []).map((item) => item.toLowerCase())
  const fullText = [
    materialNo,
    materialName,
    material.specification,
    material.category,
    material.unit,
    material.description,
    ...(material.characteristics ?? []).flatMap((item) => [item.key, item.label, item.value, item.category]),
    ...aliases,
    ...keywords
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const normalizedQuery = query.toLowerCase().trim()

  if (normalizedQuery && materialNo === normalizedQuery) {
    return { score: 1, reason: 'Exact material number match.' }
  }
  if (normalizedQuery && aliases.includes(normalizedQuery)) {
    return { score: 0.96, reason: 'Exact alias match.' }
  }
  if (materialNo && tokens.some((token) => token === materialNo)) {
    return { score: 0.95, reason: 'Material number token match.' }
  }
  const matchedTokens = tokens.filter((token) => fullText.includes(token))
  if (!matchedTokens.length) {
    return { score: 0, reason: undefined }
  }
  const coverage = matchedTokens.length / tokens.length
  const nameBonus = tokens.some((token) => materialName.includes(token)) ? 0.16 : 0
  const aliasBonus = tokens.some((token) => aliases.some((alias) => alias.includes(token))) ? 0.12 : 0
  const keywordBonus = tokens.some((token) => keywords.some((keyword) => keyword.includes(token))) ? 0.08 : 0
  return {
    score: Math.min(0.94, 0.45 + coverage * 0.3 + nameBonus + aliasBonus + keywordBonus),
    reason: `Matched tokens: ${matchedTokens.join(', ')}.`
  }
}

function scoreImportedBomRoot(
  root: BomMaterialItem,
  input: {
    originalBomCode?: string
    originalBomVersion?: string
    workOrderNo?: string
    productModel?: string
    sourceFileName?: string
    query?: string
  }
) {
  const originalBomCode = normalizeOptionalString(input.originalBomCode)?.toLowerCase()
  const originalBomVersion = normalizeOptionalString(input.originalBomVersion)?.toLowerCase()
  const workOrderNo = normalizeOptionalString(input.workOrderNo)?.toLowerCase()
  const productModel = normalizeOptionalString(input.productModel)?.toLowerCase()
  const sourceFileName = normalizeOptionalString(input.sourceFileName)?.toLowerCase()
  const rootItemNumber = (root.itemNumber ?? '').toLowerCase()
  const rootVersion = (root.version ?? '').toLowerCase()
  const query = buildImportedBomRootQuery(input).toLowerCase()
  const tokens = tokenize(query)
  const searchableText = [
    root.itemNumber,
    root.code,
    root.productCode,
    root.name,
    root.chineseDescription,
    root.finishedProduct,
    root.finishedProductDescription,
    root.bomDescription,
    root.bomRemark,
    root.remark,
    root.sourceFileName,
    root.worksheetName,
    root.drawingNo,
    root.rowNo,
    root.context
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (originalBomCode && rootItemNumber === originalBomCode && originalBomVersion && rootVersion === originalBomVersion) {
    return { score: 1, reason: 'Exact original BOM code and version match.' }
  }
  if (originalBomCode && rootItemNumber === originalBomCode) {
    return {
      score: originalBomVersion && rootVersion && rootVersion !== originalBomVersion ? 0.72 : 0.98,
      reason:
        originalBomVersion && rootVersion && rootVersion !== originalBomVersion
          ? 'Exact original BOM code match but version differs.'
          : 'Exact original BOM code match.'
    }
  }
  if (originalBomCode && rootItemNumber.includes(originalBomCode)) {
    return { score: 0.9, reason: 'Imported BOM item number contains the original BOM code.' }
  }

  let score = 0
  const reasons: string[] = []
  if (originalBomVersion && rootVersion) {
    if (rootVersion === originalBomVersion) {
      score += 0.08
      reasons.push('version matched')
    } else if (rootVersion.includes(originalBomVersion) || originalBomVersion.includes(rootVersion)) {
      score += 0.04
      reasons.push('version partially matched')
    }
  }
  if (sourceFileName && (root.sourceFileName ?? '').toLowerCase().includes(sourceFileName)) {
    score += 0.12
    reasons.push('source file matched')
  }
  if (workOrderNo && searchableText.includes(workOrderNo)) {
    score += 0.1
    reasons.push('work order matched')
  }
  if (productModel && searchableText.includes(productModel)) {
    score += 0.1
    reasons.push('product model matched')
  }

  if (!tokens.length) {
    return score > 0 ? { score, reason: reasons.join('; ') } : { score: 0, reason: undefined }
  }
  const matchedTokens = tokens.filter((token) => searchableText.includes(token))
  if (!matchedTokens.length) {
    return score > 0 ? { score, reason: reasons.join('; ') } : { score: 0, reason: undefined }
  }
  const coverage = matchedTokens.length / tokens.length
  score += 0.42 + coverage * 0.22
  reasons.push(`matched tokens: ${matchedTokens.join(', ')}`)
  return {
    score: Math.min(0.94, score),
    reason: reasons.join('; ')
  }
}

function noticeMatchesSearch(notice: BomTechnicalNotice, search: string) {
  const tokens = tokenize(search)
  const haystack = [
    notice.noticeNo,
    notice.workOrderNo,
    notice.projectNo,
    notice.contractNo,
    notice.customerName,
    notice.productModel,
    notice.productSpec,
    notice.originalBomCode,
    notice.sourceFileName,
    notice.documentSummary
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

function buildNoticeLineStats(lines: BomTechnicalNoticeChangeLine[]) {
  return lines.reduce(
    (stats, line) => {
      stats.total += 1
      if (line.reviewStatus === 'confirmed') {
        stats.confirmed += 1
      } else if (line.reviewStatus === 'modified') {
        stats.modified += 1
      } else if (line.reviewStatus === 'rejected') {
        stats.rejected += 1
      } else {
        stats.pending += 1
      }
      if (line.matchStatus === 'matched') {
        stats.matched += 1
      } else if (line.matchStatus === 'ambiguous') {
        stats.ambiguous += 1
      } else if (line.matchStatus === 'not_required') {
        stats.notRequired += 1
      } else {
        stats.unmatched += 1
      }
      return stats
    },
    {
      total: 0,
      pending: 0,
      confirmed: 0,
      modified: 0,
      rejected: 0,
      matched: 0,
      ambiguous: 0,
      unmatched: 0,
      notRequired: 0
    }
  )
}
