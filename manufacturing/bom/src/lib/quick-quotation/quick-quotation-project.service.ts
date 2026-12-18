import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { InjectRepository } from '@nestjs/typeorm'
import type { KnowledgebaseApi } from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { BomContractProductMatcherService } from '../bom-contract-product-matcher.service'
import { BomMaterialItem, BomProductProfile } from '../entities'
import {
  QuickQuoteSuperBomFamily,
  QuickQuoteSuperBomVersion,
  QuickQuoteTechnicalBomChange,
  QuickQuoteTechnicalBomLine,
  QuickQuoteTechnicalBomRevision,
  QuickQuotationConfigurationFact,
  QuickQuotationProject,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import type {
  ConfigurationFactDto,
  QuickQuotationFactValue,
  QuickQuotationProjectDetailDto,
  QuickQuotationProjectDto,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto,
  QuickQuotePbomMatchDto,
  TechnicalBomLineDto,
  TechnicalBomLineStatus,
  TechnicalBomRevisionDto,
} from './quick-quotation.types'
import {
  QuickQuotationFactService,
  type ReviewConfigurationFactInput,
  type UpsertConfigurationFactInput
} from './quick-quotation-fact.service'
import { PbomStructureProjectionService } from './pbom-structure-projection.service'
import { SuperBomService } from './super-bom.service'
import { QuickQuotationContractService } from './quick-quotation-contract.service'
import { QuickQuotationConfigurationResolverService } from './quick-quotation-configuration-resolver.service'
import { QuickQuotationDrawingLinkService } from './quick-quotation-drawing-link.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { QuickQuotationTechnicalContextService } from './quick-quotation-technical-context.service'
import {
  applyScope,
  buildPbomMatchProduct,
  buildProjectNumber,
  collapseConfirmedFacts,
  collectTechnicalBomDeletionLines,
  isConfiguredFactValue,
  isUuid,
  lineAuditSnapshot,
  normalizeTechnicalBomLineOrder,
  normalizeTechnicalBomComponentContextSnapshot,
  optionalText,
  positiveInteger,
  positiveNumber,
  requiredText,
  requireId,
  resolveQuickQuotePbomSelection,
  resolveTechnicalBomInsertionIndex,
  scopeEntity,
  scopeWhere,
  toBomDocumentScope,
  toFactDto,
  toPbomMatchDto,
  toProjectDto,
  toTechnicalLineDto,
  toTechnicalRevisionDto,
  validateFeatureFactValue,
  validateTechnicalLines
} from './quick-quotation-project.helpers'

export {
  collectTechnicalBomDeletionLines,
  normalizeTechnicalBomLineOrder,
  resolveDrawingFeatureBinding,
  resolveQuickQuotePbomSelection
} from './quick-quotation-project.helpers'

const SQL_NULL = null as unknown as undefined

@Injectable()
export class QuickQuotationProjectService {
  constructor(
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>,
    @InjectRepository(QuickQuotationSourceDocument)
    private readonly sourceRepository: Repository<QuickQuotationSourceDocument>,
    @InjectRepository(QuickQuotationConfigurationFact)
    private readonly factRepository: Repository<QuickQuotationConfigurationFact>,
    @InjectRepository(QuickQuoteTechnicalBomRevision)
    private readonly technicalRevisionRepository: Repository<QuickQuoteTechnicalBomRevision>,
    @InjectRepository(QuickQuoteTechnicalBomLine)
    private readonly technicalLineRepository: Repository<QuickQuoteTechnicalBomLine>,
    @InjectRepository(QuickQuoteTechnicalBomChange)
    private readonly technicalChangeRepository: Repository<QuickQuoteTechnicalBomChange>,
    @InjectRepository(QuickQuoteSuperBomFamily)
    private readonly familyRepository: Repository<QuickQuoteSuperBomFamily>,
    @InjectRepository(QuickQuoteSuperBomVersion)
    private readonly versionRepository: Repository<QuickQuoteSuperBomVersion>,
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>,
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository: Repository<BomProductProfile>,
    private readonly superBomService: SuperBomService,
    private readonly contractService: QuickQuotationContractService,
    private readonly configurationResolver: QuickQuotationConfigurationResolverService,
    private readonly drawingLinkService: QuickQuotationDrawingLinkService,
    private readonly sourceMaterialBridge: QuickQuotationSourceMaterialBridgeService,
    private readonly technicalContextService: QuickQuotationTechnicalContextService,
    private readonly projectionService: PbomStructureProjectionService,
    private readonly factService: QuickQuotationFactService,
    private readonly moduleRef: ModuleRef
  ) {}

  async listProjects(
    scope: QuickQuotationScope,
    input: { page?: number; pageSize?: number; search?: string; status?: string } = {}
  ): Promise<{ items: QuickQuotationProjectDto[]; total: number; page: number; pageSize: number }> {
    const page = positiveInteger(input.page ?? 1)
    const pageSize = Math.min(100, positiveInteger(input.pageSize ?? 25))
    const qb = this.projectRepository.createQueryBuilder('project')
    applyScope(qb, scope, 'project')
    if (input.search?.trim()) {
      qb.andWhere('(project.projectNo ILIKE :search OR project.name ILIKE :search OR project.customerName ILIKE :search)', {
        search: `%${input.search.trim()}%`
      })
    }
    if (input.status?.trim()) qb.andWhere('project.status = :status', { status: input.status.trim() })
    const [items, total] = await qb.orderBy('project.updatedAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return { items: items.map(toProjectDto), total, page, pageSize }
  }

  async getSourceFileReference(
    scope: QuickQuotationScope,
    projectId: string,
    sourceId: string
  ) {
    const source = await this.sourceRepository.findOne({
      where: { ...scopeWhere(scope), id: sourceId, projectId }
    })
    if (!source) throw new Error('Quick quotation source document was not found')
    if (!source.file) throw new Error('Quick quotation source file is unavailable')
    return {
      sourceId,
      projectId,
      name: source.name,
      type: source.type,
      file: source.file
    }
  }

  async createProject(
    scope: QuickQuotationScope,
    input: {
      name: string
      customerName?: string
      familyId: string
      superBomVersionId?: string
      quantity?: number
    }
  ): Promise<QuickQuotationProjectDetailDto> {
    const family = await this.familyRepository.findOne({ where: { ...scopeWhere(scope), id: input.familyId, status: 'active' } })
    if (!family) throw new Error('Active Super BOM family was not found')
    const versionId = input.superBomVersionId ?? family.activeVersionId
    if (!versionId) throw new Error('The Super BOM family has no published version')
    const version = await this.superBomService.requirePublishedVersion(scope, versionId)
    if (version.familyId !== family.id) throw new Error('The selected Super BOM version does not belong to the family')
    const projectId = randomUUID()
    const project = await this.projectRepository.save(this.projectRepository.create({
      id: projectId,
      ...scopeEntity(scope),
      projectNo: buildProjectNumber(projectId),
      name: requiredText(input.name, 'Quick quotation project name'),
      customerName: optionalText(input.customerName),
      familyId: requireId(family.id, 'super BOM family'),
      superBomVersionId: requireId(version.id, 'super BOM version'),
      status: 'configuring',
      quantity: positiveNumber(input.quantity ?? 1, 'Project quantity'),
      revision: 1
    }))
    return this.getProject(scope, requireId(project.id, 'quick quotation project'))
  }

  async copyProject(
    scope: QuickQuotationScope,
    sourceProjectId: string,
    input: {
      name: string
      customerName?: string
      quantity?: number
    }
  ): Promise<QuickQuotationProjectDetailDto> {
    const sourceProject = await this.requireProject(scope, sourceProjectId)
    const [family, version, features, sourceFacts] = await Promise.all([
      this.familyRepository.findOne({
        where: { ...scopeWhere(scope), id: sourceProject.familyId, status: 'active' }
      }),
      this.superBomService.requirePublishedVersion(scope, sourceProject.superBomVersionId),
      this.contractService.loadFeatures(scope, sourceProject.superBomVersionId),
      this.factRepository.find({
        where: { ...scopeWhere(scope), projectId: sourceProjectId, status: 'confirmed' },
        order: { createdAt: 'ASC' }
      })
    ])
    if (!family) throw new Error('The source project Super BOM family is not active')
    if (version.familyId !== family.id) throw new Error('The source project Super BOM version does not belong to the family')

    const featureKeys = new Set(features.map((feature) => feature.key))
    const copiedValues = [...collapseConfirmedFacts(sourceFacts)]
      .filter(([key]) => featureKeys.has(key))
    const projectId = randomUUID()
    const now = new Date()

    await this.projectRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      await projectRepository.save(projectRepository.create({
        id: projectId,
        ...scopeEntity(scope),
        projectNo: buildProjectNumber(projectId),
        name: requiredText(input.name, 'Quick quotation project name'),
        customerName: input.customerName === undefined
          ? sourceProject.customerName
          : optionalText(input.customerName),
        copiedFromProjectId: sourceProjectId,
        familyId: sourceProject.familyId,
        superBomVersionId: sourceProject.superBomVersionId,
        status: 'configuring',
        quantity: positiveNumber(input.quantity ?? sourceProject.quantity, 'Project quantity'),
        revision: 1
      }))
      if (copiedValues.length) {
        await factRepository.save(copiedValues.map(([key, value]) => factRepository.create({
          ...scopeEntity(scope),
          projectId,
          key,
          value: Array.isArray(value) ? [...value] : value,
          sourceType: 'project_copy',
          status: 'confirmed',
          confidence: 1,
          sourceReference: `quick-quotation-project:${sourceProject.projectNo}`,
          revision: 1,
          reviewedById: scope.userId,
          reviewedAt: now
        })))
      }
    })

    return this.getProject(scope, projectId)
  }

  async createProjectRevision(
    scope: QuickQuotationScope,
    projectId: string
  ): Promise<TechnicalBomRevisionDto> {
    const project = await this.requireProject(scope, projectId)
    if (project.status !== 'closed') {
      throw new Error('Only a closed quick quotation project can create a new quotation revision')
    }
    if (!project.currentTechnicalRevisionId) {
      throw new Error('The closed project has no Technical BOM revision to continue')
    }
    return this.cloneLockedTechnicalBomRevision(scope, project, project.currentTechnicalRevisionId)
  }

  async upsertFact(
    scope: QuickQuotationScope,
    projectId: string,
    input: UpsertConfigurationFactInput
  ): Promise<ConfigurationFactDto> {
    return this.factService.upsertFact(scope, projectId, input)
  }

  async saveProductConfiguration(
    scope: QuickQuotationScope,
    projectId: string,
    values: Record<string, QuickQuotationFactValue>,
    expectedRevision?: number
  ): Promise<ConfigurationFactDto[]> {
    const project = await this.requireEditableProject(scope, projectId)
    const features = await this.contractService.loadFeatures(scope, project.superBomVersionId)
    const featureKeys = new Set(features.map((feature) => feature.key))
    const unknownKey = Object.keys(values).find((key) => !featureKeys.has(key))
    if (unknownKey) throw new Error(`Configuration feature '${unknownKey}' is not defined by the selected Super BOM version`)
    for (const feature of features) {
      const value = values[feature.key]
      if (feature.required && !isConfiguredFactValue(value)) {
        throw new Error(`Required feature '${feature.name}' has not been selected`)
      }
      if (isConfiguredFactValue(value)) validateFeatureFactValue(feature, value)
    }

    return this.factService.replaceManualConfiguration(scope, projectId, features, values, expectedRevision)
  }

  async reviewConfigurationFact(
    scope: QuickQuotationScope,
    projectId: string,
    factId: string,
    input: ReviewConfigurationFactInput
  ): Promise<ConfigurationFactDto[]> {
    return this.factService.reviewFact(scope, projectId, factId, input)
  }

  async acceptConfigurationFacts(
    scope: QuickQuotationScope,
    projectId: string,
    factIds: string[]
  ): Promise<ConfigurationFactDto[]> {
    return this.factService.acceptFacts(scope, projectId, factIds)
  }

  async linkDrawing(
    scope: QuickQuotationScope,
    projectId: string,
    drawingDocumentId: string
  ): Promise<{ source: QuickQuotationSourceDocumentDto; importedFacts: ConfigurationFactDto[] }> {
    return this.drawingLinkService.linkDrawing(scope, projectId, drawingDocumentId, 'legacy')
  }

  async linkAutonomousDrawing(
    scope: QuickQuotationScope,
    projectId: string,
    drawingDocumentId: string
  ): Promise<{ source: QuickQuotationSourceDocumentDto; importedFacts: ConfigurationFactDto[] }> {
    return this.drawingLinkService.linkDrawing(scope, projectId, drawingDocumentId, 'autonomous')
  }

  async matchPbomCandidates(
    scope: QuickQuotationScope,
    projectId: string,
    platform: { knowledgebase?: KnowledgebaseApi } = {}
  ): Promise<QuickQuotationProjectDetailDto> {
    const project = await this.requireEditableProject(scope, projectId)
    const context = await this.configurationResolver.resolve(scope, project)
    const product = buildPbomMatchProduct(project, context.features, context.factMap, context.structureIntent)
    const result = await this.pbomMatcher().matchContractProducts(
      {
        contract: {
          contractNo: project.projectNo,
          projectName: project.name,
          documentName: `Quick quotation ${project.projectNo}`
        },
        products: [product],
        topK: 10,
        persist: true
      },
      toBomDocumentScope(scope),
      platform
    )
    const match = result.matches[0]
    if (!match?.id) throw new Error('Standard PBOM matching did not create a persisted candidate review record')
    await this.projectRepository.update(
      { ...scopeWhere(scope), id: projectId },
      {
        status: 'pbom_review',
        currentPbomMatchRunId: result.runId,
        currentPbomMatchId: match.id,
        selectedPbomRootId: SQL_NULL,
        selectedPbomCandidateKey: SQL_NULL,
        currentTechnicalRevisionId: SQL_NULL,
        currentCostingRevisionId: SQL_NULL,
        currentQuotationRevisionId: SQL_NULL,
        revision: project.revision + 1
      }
    )
    return this.getProject(scope, projectId)
  }

  async selectPbomCandidate(
    scope: QuickQuotationScope,
    projectId: string,
    input: { matchId?: string; candidateKey: string }
  ): Promise<QuickQuotationProjectDetailDto> {
    const project = await this.requireEditableProject(scope, projectId)
    if (!project.currentPbomMatchRunId) throw new Error('Run Standard PBOM matching before selecting a candidate')
    const match = await this.pbomMatcher().getPersistedMatchByRun(
      toBomDocumentScope(scope),
      project.currentPbomMatchRunId
    )
    if (!match?.id || (input.matchId && input.matchId !== match.id)) {
      throw new Error('The selected Standard PBOM match is no longer current; refresh candidates and try again')
    }
    const candidate = match.topCandidates.find((item) => item.candidateKey === input.candidateKey)
    if (!candidate) throw new Error('The selected Standard PBOM candidate was not found')
    if (candidate.eligible === false) {
      throw new Error(`The selected Standard PBOM candidate is ineligible: ${candidate.disqualificationReasons?.join('; ') || 'required features do not match'}`)
    }
    const rootId = candidate.localRootId ?? (isUuid(candidate.rootId) ? candidate.rootId : undefined)
    if (!rootId || candidate.detailAvailable === false) {
      throw new Error('This candidate has no local Standard PBOM tree and cannot generate a technical BOM')
    }
    const reviewStatus = candidate.candidateKey === match.recommendedCandidateKey ? 'accepted' : 'changed'
    await this.pbomMatcher().reviewMatch(toBomDocumentScope(scope), match.id, {
      reviewStatus,
      selectedRootId: rootId,
      selectedCandidateKey: candidate.candidateKey,
      reviewComment: `Selected by quick quotation project ${project.projectNo}`
    })
    await this.projectRepository.update(
      { ...scopeWhere(scope), id: projectId },
      {
        status: 'pbom_review',
        currentPbomMatchId: match.id,
        selectedPbomRootId: rootId,
        selectedPbomCandidateKey: candidate.candidateKey,
        currentTechnicalRevisionId: SQL_NULL,
        currentCostingRevisionId: SQL_NULL,
        currentQuotationRevisionId: SQL_NULL,
        revision: project.revision + 1
      }
    )
    return this.getProject(scope, projectId)
  }

  async generateTechnicalBom(scope: QuickQuotationScope, projectId: string): Promise<TechnicalBomRevisionDto> {
    const project = await this.requireEditableProject(scope, projectId)
    if (!project.currentPbomMatchRunId || !project.currentPbomMatchId) {
      throw new Error('Select a Standard PBOM candidate before generating the technical BOM')
    }
    const match = await this.pbomMatcher().getPersistedMatchByRun(
      toBomDocumentScope(scope),
      project.currentPbomMatchRunId
    )
    if (!match?.id || match.id !== project.currentPbomMatchId) {
      throw new Error('The selected Standard PBOM match is no longer current; refresh candidates and try again')
    }
    const selectedPbom = resolveQuickQuotePbomSelection(project, match)
    if (!selectedPbom) {
      throw new Error('Select a Standard PBOM candidate before generating the technical BOM')
    }
    const selectedCandidate = match.topCandidates.find((candidate) => candidate.candidateKey === selectedPbom.candidateKey)
    if (selectedCandidate?.eligible === false) {
      throw new Error(`The selected Standard PBOM candidate is ineligible: ${selectedCandidate.disqualificationReasons?.join('; ') || 'required features do not match'}`)
    }
    const context = await this.configurationResolver.resolve(scope, project)
    const pbomItems = await this.materialItemRepository.find({
      where: [
        { ...scopeWhere(scope), rootId: selectedPbom.rootId },
        { ...scopeWhere(scope), id: selectedPbom.rootId }
      ],
      order: { structureLevel: 'ASC', sortIndex: 'ASC', itemNumber: 'ASC' }
    })
    if (!pbomItems.length) throw new Error('The selected Standard PBOM tree is no longer available')
    const productProfile = await this.productProfileRepository.findOne({
      where: { ...scopeWhere(scope), rootId: selectedPbom.rootId },
      order: { profileVersion: 'DESC' }
    })
    const projection = this.projectionService.project(
      pbomItems,
      productProfile?.componentRows ?? [],
      context.structureIntent,
      {
      rootId: selectedPbom.rootId,
      matchId: project.currentPbomMatchId,
      candidateKey: selectedPbom.candidateKey
      }
    )
    const blockingProjectionIssue = projection.issues.find((issue) => issue.severity === 'error')
    if (blockingProjectionIssue) {
      throw new Error(`Technical BOM projection failed: ${blockingProjectionIssue.message}`)
    }
    await this.pbomMatcher().reviewMatch(toBomDocumentScope(scope), match.id, {
      reviewStatus: selectedPbom.candidateKey === match.recommendedCandidateKey ? 'accepted' : 'changed',
      selectedRootId: selectedPbom.rootId,
      selectedCandidateKey: selectedPbom.candidateKey,
      reviewComment: `Confirmed by technical BOM generation for quick quotation project ${project.projectNo}`
    })
    const pbomLines = projection.lines
    const previous = await this.technicalRevisionRepository.findOne({
      where: { ...scopeWhere(scope), projectId },
      order: { revisionNo: 'DESC' }
    })
    const revisionNo = (previous?.revisionNo ?? 0) + 1
    const factSnapshot = [...context.factMap].map(([key, value]) => ({
      key,
      value,
      sourceType: context.facts.find((fact) => fact.key === key && fact.status === 'confirmed')?.sourceType ?? 'derived_rule'
    }))
    const componentContextSnapshot = await this.technicalContextService.capture(scope, {
      id: requireId(project.id, 'quick quotation project'),
      superBomVersionId: project.superBomVersionId
    })

    const revision = await this.technicalRevisionRepository.manager.transaction(async (manager) => {
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      if (previous?.id && previous.status !== 'locked') {
        await revisionRepository.update({ ...scopeWhere(scope), id: previous.id }, { status: 'superseded' })
      }
      const saved = await revisionRepository.save(revisionRepository.create({
        ...scopeEntity(scope),
        projectId,
        revisionNo,
        status: 'draft',
        sourceSuperBomVersionId: project.superBomVersionId,
        sourcePbomRootId: selectedPbom.rootId,
        sourcePbomMatchRunId: project.currentPbomMatchRunId,
        sourcePbomMatchId: project.currentPbomMatchId,
        sourcePbomCandidateKey: selectedPbom.candidateKey,
        structureSnapshot: context.structureIntent,
        factSnapshot,
        componentContextSnapshot,
        validationIssues: projection.issues,
        lineCount: pbomLines.length
      }))
      const revisionId = requireId(saved.id, 'technical BOM revision')
      if (pbomLines.length) {
        await lineRepository.save(pbomLines.map((line) => lineRepository.create({
          ...scopeEntity(scope),
          revisionId,
          lineKey: line.lineKey,
          parentLineKey: line.parentLineKey,
          sourceNodeKey: line.sourceNodeKey,
          sourceRoleKey: line.sourceRoleKey,
          projectionStatus: line.projectionStatus,
          projectionEvidence: line.projectionEvidence,
          nodeType: line.nodeType,
          materialNo: line.materialNo,
          description: line.description,
          specification: line.specification,
          quantity: line.quantity,
          unit: line.unit,
          position: line.position,
          level: line.level,
          status: 'active',
          sourceType: 'pbom',
          sourceReferences: line.sourceReferences,
          ruleTrace: line.ruleTrace,
          revision: 1
        })))
      }
      for (const derived of context.structureIntent.derivedFacts) {
        const sourceReference = `super-bom-rule:${derived.ruleId}`
        const existing = await factRepository.findOne({
          where: { ...scopeWhere(scope), projectId, key: derived.key, sourceType: 'derived_rule', sourceReference }
        })
        await factRepository.save(factRepository.create({
          ...(existing ?? {}),
          ...scopeEntity(scope),
          projectId,
          key: derived.key,
          value: derived.value,
          sourceType: 'derived_rule',
          sourceReference,
          status: 'confirmed',
          revision: (existing?.revision ?? 0) + 1,
          reviewedById: scope.userId,
          reviewedAt: new Date()
        }))
      }
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        action: 'regenerate',
        after: { lineCount: pbomLines.length, revisionNo },
        comment: 'Generated from a reviewed Standard PBOM candidate using the configured Super BOM structure intent'
      }))
      await projectRepository.update(
        { ...scopeWhere(scope), id: projectId },
        {
          currentTechnicalRevisionId: revisionId,
          selectedPbomRootId: selectedPbom.rootId,
          selectedPbomCandidateKey: selectedPbom.candidateKey,
          currentCostingRevisionId: SQL_NULL,
          currentQuotationRevisionId: SQL_NULL,
          status: 'technical_review',
          revision: project.revision + 1
        }
      )
      return saved
    })
    return this.getTechnicalRevision(scope, requireId(revision.id, 'technical BOM revision'), true)
  }

  async updateTechnicalLine(
    scope: QuickQuotationScope,
    revisionId: string,
    lineId: string,
    input: {
      materialNo?: string | null
      description?: string
      specification?: string | null
      quantity?: number
      unit?: string
      nodeType?: 'assembly' | 'material' | 'operation'
      parentLineKey?: string | null
      status?: 'active' | 'deleted'
      comment?: string
      expectedRevision?: number
    }
  ): Promise<TechnicalBomLineDto> {
    const revision = await this.requireDraftTechnicalRevision(scope, revisionId)
    const line = await this.technicalLineRepository.findOne({ where: { ...scopeWhere(scope), id: lineId, revisionId } })
    if (!line) throw new Error('Technical BOM line was not found')
    if (input.expectedRevision !== undefined && input.expectedRevision !== line.revision) {
      throw new Error(`Technical BOM line revision conflict: expected ${input.expectedRevision}, current ${line.revision}`)
    }
    const before = lineAuditSnapshot(line)
    if (input.materialNo !== undefined) line.materialNo = optionalText(input.materialNo ?? undefined)
    if (input.description !== undefined) line.description = requiredText(input.description, 'Technical BOM line description')
    if (input.specification !== undefined) line.specification = optionalText(input.specification ?? undefined)
    if (input.quantity !== undefined) line.quantity = positiveNumber(input.quantity, 'Technical BOM line quantity')
    if (input.unit !== undefined) line.unit = requiredText(input.unit, 'Technical BOM line unit')
    if (input.nodeType !== undefined) line.nodeType = input.nodeType
    if (input.parentLineKey !== undefined) line.parentLineKey = optionalText(input.parentLineKey ?? undefined)
    if (input.status !== undefined) line.status = input.status
    line.sourceType = 'manual'
    line.sourceReferences = [...new Set([...line.sourceReferences, `user:${scope.userId ?? 'unknown'}`])]
    line.revision += 1
    const saved = await this.technicalLineRepository.manager.transaction(async (manager) => {
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      const updated = await lineRepository.save(line)
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        lineId,
        action: input.status === 'deleted' ? 'delete' : 'update',
        before,
        after: lineAuditSnapshot(updated),
        comment: optionalText(input.comment)
      }))
      const activeCount = await lineRepository.count({ where: { ...scopeWhere(scope), revisionId, status: 'active' } })
      await revisionRepository.update(
        { ...scopeWhere(scope), id: revision.id },
        { status: 'draft', validationIssues: [], lineCount: activeCount }
      )
      return updated
    })
    return toTechnicalLineDto(saved)
  }

  async addTechnicalLine(
    scope: QuickQuotationScope,
    revisionId: string,
    input: {
      lineKey?: string
      parentLineKey?: string
      nodeType?: 'assembly' | 'material' | 'operation'
      materialNo?: string
      description: string
      specification?: string
      quantity?: number
      unit?: string
      position?: number
      insertAfterLineId?: string
      comment?: string
    }
  ): Promise<TechnicalBomLineDto> {
    const revision = await this.requireDraftTechnicalRevision(scope, revisionId)
    const lineKey = input.lineKey?.trim() || `manual_${randomUUID()}`
    const duplicate = await this.technicalLineRepository.findOne({ where: { ...scopeWhere(scope), revisionId, lineKey } })
    if (duplicate) throw new Error(`Technical BOM line key '${lineKey}' already exists`)
    const activeLines = await this.technicalLineRepository.find({
      where: { ...scopeWhere(scope), revisionId, status: 'active' },
      order: { position: 'ASC', lineKey: 'ASC' }
    })
    const insertAfter = input.insertAfterLineId
      ? activeLines.find((item) => item.id === input.insertAfterLineId)
      : undefined
    if (input.insertAfterLineId && !insertAfter) throw new Error('Technical BOM insertion anchor was not found')
    const parentLineKey = input.parentLineKey ?? insertAfter?.parentLineKey
    const parent = parentLineKey
      ? await this.technicalLineRepository.findOne({ where: { ...scopeWhere(scope), revisionId, lineKey: parentLineKey } })
      : undefined
    if (parentLineKey && !parent) throw new Error('Technical BOM parent line was not found')
    const insertionIndex = resolveTechnicalBomInsertionIndex(activeLines, insertAfter, input.position)
    const line = await this.technicalLineRepository.manager.transaction(async (manager) => {
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      for (let index = 0; index < activeLines.length; index += 1) {
        const position = index >= insertionIndex ? index + 1 : index
        if (activeLines[index].position !== position) {
          await lineRepository.update(
            { ...scopeWhere(scope), id: activeLines[index].id, revisionId },
            { position }
          )
        }
      }
      const saved = await lineRepository.save(lineRepository.create({
        ...scopeEntity(scope),
        revisionId,
        lineKey,
        parentLineKey,
        nodeType: input.nodeType ?? 'material',
        materialNo: optionalText(input.materialNo),
        description: requiredText(input.description, 'Technical BOM line description'),
        specification: optionalText(input.specification),
        quantity: positiveNumber(input.quantity ?? 1, 'Technical BOM line quantity'),
        unit: optionalText(input.unit) ?? 'PC',
        position: insertionIndex,
        level: parent ? parent.level + 1 : 0,
        status: 'active',
        sourceType: 'manual',
        sourceReferences: [`user:${scope.userId ?? 'unknown'}`],
        projectionEvidence: ['manual-adjustment'],
        ruleTrace: [],
        revision: 1
      }))
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        lineId: saved.id,
        action: 'add',
        after: lineAuditSnapshot(saved),
        comment: optionalText(input.comment)
      }))
      await revisionRepository.update(
        { ...scopeWhere(scope), id: revision.id },
        { status: 'draft', validationIssues: [], lineCount: revision.lineCount + 1 }
      )
      return saved
    })
    return toTechnicalLineDto(line)
  }

  async reorderTechnicalLines(
    scope: QuickQuotationScope,
    revisionId: string,
    lineIds: string[]
  ): Promise<TechnicalBomRevisionDto> {
    const revision = await this.requireDraftTechnicalRevision(scope, revisionId)
    const activeLines = await this.technicalLineRepository.find({
      where: { ...scopeWhere(scope), revisionId, status: 'active' },
      order: { position: 'ASC', lineKey: 'ASC' }
    })
    const ordered = normalizeTechnicalBomLineOrder(activeLines, lineIds)
    const previousOrder = activeLines.map((line) => requireId(line.id, 'technical BOM line'))
    if (previousOrder.every((id, index) => id === ordered[index])) {
      return this.getTechnicalRevision(scope, revisionId, true)
    }

    await this.technicalLineRepository.manager.transaction(async (manager) => {
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      for (let position = 0; position < ordered.length; position += 1) {
        await lineRepository.update(
          { ...scopeWhere(scope), id: ordered[position], revisionId },
          { position }
        )
      }
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        action: 'update',
        before: { lineOrder: previousOrder.join(',') },
        after: { lineOrder: ordered.join(',') },
        comment: 'Technical BOM lines reordered by user'
      }))
      await revisionRepository.update(
        { ...scopeWhere(scope), id: revision.id },
        { status: 'draft', validationIssues: [] }
      )
    })
    return this.getTechnicalRevision(scope, revisionId, true)
  }

  async deleteTechnicalLine(
    scope: QuickQuotationScope,
    revisionId: string,
    lineId: string,
    input: { expectedRevision?: number; comment?: string } = {}
  ): Promise<{ deletedCount: number; deletedLineIds: string[] }> {
    const revision = await this.requireDraftTechnicalRevision(scope, revisionId)
    const lines = await this.technicalLineRepository.find({
      where: { ...scopeWhere(scope), revisionId },
      order: { level: 'ASC', position: 'ASC', createdAt: 'ASC' }
    })
    const line = lines.find((item) => item.id === lineId)
    if (!line) throw new Error('Technical BOM line was not found')
    if (input.expectedRevision !== undefined && input.expectedRevision !== line.revision) {
      throw new Error(`Technical BOM line revision conflict: expected ${input.expectedRevision}, current ${line.revision}`)
    }

    const deleting = collectTechnicalBomDeletionLines(lines, line.lineKey)
    if (!deleting.length) return { deletedCount: 0, deletedLineIds: [] }

    await this.technicalLineRepository.manager.transaction(async (manager) => {
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      for (const deletingLine of deleting) {
        const before = lineAuditSnapshot(deletingLine)
        deletingLine.status = 'deleted'
        deletingLine.sourceType = 'manual'
        deletingLine.sourceReferences = [...new Set([
          ...deletingLine.sourceReferences,
          `user:${scope.userId ?? 'unknown'}`
        ])]
        deletingLine.revision += 1
        const saved = await lineRepository.save(deletingLine)
        await changeRepository.save(changeRepository.create({
          ...scopeEntity(scope),
          technicalRevisionId: revisionId,
          lineId: saved.id,
          action: 'delete',
          before,
          after: lineAuditSnapshot(saved),
          comment: optionalText(input.comment) ?? (saved.id === lineId
            ? 'Deleted by user'
            : `Deleted with parent line ${line.lineKey}`)
        }))
      }
      const activeCount = await lineRepository.count({
        where: { ...scopeWhere(scope), revisionId, status: 'active' }
      })
      await revisionRepository.update(
        { ...scopeWhere(scope), id: revision.id },
        { status: 'draft', validationIssues: [], lineCount: activeCount }
      )
    })
    return {
      deletedCount: deleting.length,
      deletedLineIds: deleting.map((item) => requireId(item.id, 'technical BOM line'))
    }
  }

  async createTechnicalBomAdjustmentRevision(
    scope: QuickQuotationScope,
    projectId: string,
    sourceRevisionId: string
  ): Promise<TechnicalBomRevisionDto> {
    const project = await this.requireEditableProject(scope, projectId)
    return this.cloneLockedTechnicalBomRevision(scope, project, sourceRevisionId)
  }

  private async cloneLockedTechnicalBomRevision(
    scope: QuickQuotationScope,
    project: QuickQuotationProject,
    sourceRevisionId: string
  ): Promise<TechnicalBomRevisionDto> {
    const projectId = requireId(project.id, 'quick quotation project')
    const source = await this.technicalRevisionRepository.findOne({
      where: { ...scopeWhere(scope), id: sourceRevisionId, projectId }
    })
    if (!source) throw new Error('Technical BOM revision was not found')
    if (source.status !== 'locked') {
      if (source.status === 'draft' || source.status === 'validated') {
        return this.getTechnicalRevision(scope, sourceRevisionId, true)
      }
      throw new Error('Only a locked technical BOM revision can create an adjustment revision')
    }
    const [sourceLines, latest] = await Promise.all([
      this.technicalLineRepository.find({
        where: { ...scopeWhere(scope), revisionId: sourceRevisionId, status: 'active' },
        order: { level: 'ASC', position: 'ASC', createdAt: 'ASC' }
      }),
      this.technicalRevisionRepository.findOne({
        where: { ...scopeWhere(scope), projectId },
        order: { revisionNo: 'DESC' }
      })
    ])
    if (!sourceLines.length) throw new Error('The locked technical BOM has no active lines to revise')

    const created = await this.technicalRevisionRepository.manager.transaction(async (manager) => {
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      const lineRepository = manager.getRepository(QuickQuoteTechnicalBomLine)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const revision = await revisionRepository.save(revisionRepository.create({
        ...scopeEntity(scope),
        projectId,
        revisionNo: (latest?.revisionNo ?? source.revisionNo) + 1,
        status: 'draft',
        sourceSuperBomVersionId: source.sourceSuperBomVersionId,
        sourcePbomRootId: source.sourcePbomRootId,
        sourcePbomMatchRunId: source.sourcePbomMatchRunId,
        sourcePbomMatchId: source.sourcePbomMatchId,
        sourcePbomCandidateKey: source.sourcePbomCandidateKey,
        structureSnapshot: source.structureSnapshot,
        factSnapshot: source.factSnapshot,
        componentContextSnapshot: normalizeTechnicalBomComponentContextSnapshot(source.componentContextSnapshot),
        validationIssues: [],
        lineCount: sourceLines.length
      }))
      const revisionId = requireId(revision.id, 'technical BOM revision')
      await lineRepository.save(sourceLines.map((line) => lineRepository.create({
        ...scopeEntity(scope),
        revisionId,
        lineKey: line.lineKey,
        parentLineKey: line.parentLineKey,
        sourceNodeKey: line.sourceNodeKey,
        sourceRoleKey: line.sourceRoleKey,
        projectionStatus: line.projectionStatus,
        projectionEvidence: line.projectionEvidence,
        nodeType: line.nodeType,
        materialNo: line.materialNo,
        description: line.description,
        specification: line.specification,
        quantity: line.quantity,
        unit: line.unit,
        position: line.position,
        level: line.level,
        status: 'active',
        sourceType: line.sourceType,
        sourceReferences: [...line.sourceReferences, `technical-revision:${sourceRevisionId}`],
        ruleTrace: line.ruleTrace,
        revision: 1
      })))
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        action: 'regenerate',
        before: { sourceRevisionId, sourceRevisionNo: source.revisionNo },
        after: { revisionNo: revision.revisionNo, lineCount: sourceLines.length },
        comment: 'Created an editable adjustment revision from a locked technical BOM'
      }))
      await projectRepository.update(
        { ...scopeWhere(scope), id: projectId },
        {
          currentTechnicalRevisionId: revisionId,
          currentCostingRevisionId: SQL_NULL,
          currentQuotationRevisionId: SQL_NULL,
          status: 'technical_review',
          revision: project.revision + 1
        }
      )
      return revision
    })
    return this.getTechnicalRevision(scope, requireId(created.id, 'technical BOM revision'), true)
  }

  async validateTechnicalBom(scope: QuickQuotationScope, revisionId: string): Promise<TechnicalBomRevisionDto> {
    const revision = await this.requireDraftTechnicalRevision(scope, revisionId)
    const [lines, facts] = await Promise.all([
      this.technicalLineRepository.find({ where: { ...scopeWhere(scope), revisionId } }),
      this.factRepository.find({ where: { ...scopeWhere(scope), projectId: revision.projectId } })
    ])
    const issues = validateTechnicalLines(lines, facts)
    await this.technicalRevisionRepository.update(
      { ...scopeWhere(scope), id: revisionId },
      { status: issues.some((issue) => issue.severity === 'error') ? 'draft' : 'validated', validationIssues: issues }
    )
    return this.getTechnicalRevision(scope, revisionId, true)
  }

  async lockTechnicalBom(scope: QuickQuotationScope, revisionId: string): Promise<TechnicalBomRevisionDto> {
    const validated = await this.validateTechnicalBom(scope, revisionId)
    const blocking = validated.validationIssues.find((issue) => issue.severity === 'error')
    if (blocking) throw new Error(`Technical BOM cannot be locked: ${blocking.message}`)
    const project = await this.requireEditableProject(scope, validated.projectId)
    const now = new Date()
    await this.technicalRevisionRepository.manager.transaction(async (manager) => {
      const revisionRepository = manager.getRepository(QuickQuoteTechnicalBomRevision)
      const changeRepository = manager.getRepository(QuickQuoteTechnicalBomChange)
      const projectRepository = manager.getRepository(QuickQuotationProject)
      await revisionRepository.update(
        { ...scopeWhere(scope), id: revisionId, status: 'validated' },
        { status: 'locked', lockedById: scope.userId, lockedAt: now }
      )
      await changeRepository.save(changeRepository.create({
        ...scopeEntity(scope),
        technicalRevisionId: revisionId,
        action: 'lock',
        after: { revisionNo: validated.revisionNo, lineCount: validated.lineCount }
      }))
      await projectRepository.update(
        { ...scopeWhere(scope), id: project.id },
        { status: 'technical_locked', currentTechnicalRevisionId: revisionId, revision: project.revision + 1 }
      )
    })
    return this.getTechnicalRevision(scope, revisionId, true)
  }

  async getProject(scope: QuickQuotationScope, projectId: string): Promise<QuickQuotationProjectDetailDto> {
    const project = await this.requireProject(scope, projectId)
    const [family, version, features, featureBindings, facts, sources, pbomMatch, technicalBom] = await Promise.all([
      this.familyRepository.findOne({ where: { ...scopeWhere(scope), id: project.familyId } }),
      this.versionRepository.findOne({ where: { ...scopeWhere(scope), id: project.superBomVersionId } }),
      this.contractService.loadFeatures(scope, project.superBomVersionId),
      this.contractService.loadBindings(scope, project.superBomVersionId),
      this.factRepository.find({ where: { ...scopeWhere(scope), projectId }, order: { key: 'ASC', updatedAt: 'DESC' } }),
      this.sourceRepository.find({ where: { ...scopeWhere(scope), projectId }, order: { createdAt: 'DESC' } }),
      project.currentPbomMatchRunId
        ? this.pbomMatcher().getPersistedMatchByRun(toBomDocumentScope(scope), project.currentPbomMatchRunId)
        : Promise.resolve(undefined),
      project.currentTechnicalRevisionId
        ? this.getTechnicalRevision(scope, project.currentTechnicalRevisionId, true)
        : Promise.resolve(undefined)
    ])
    const sourceDtos = await this.sourceMaterialBridge.enrichSourceDtos(scope, sources)
    return {
      ...toProjectDto(project),
      family: family ? {
        id: requireId(family.id, 'super BOM family'),
        code: family.code,
        name: family.name,
        description: family.description,
        status: family.status,
        activeVersionId: family.activeVersionId,
        createdAt: family.createdAt?.toISOString(),
        updatedAt: family.updatedAt?.toISOString()
      } : undefined,
      version: version ? {
        id: requireId(version.id, 'super BOM version'),
        familyId: version.familyId,
        version: version.version,
        status: version.status,
        revision: version.revision,
        changeSummary: version.changeSummary,
        publishedAt: version.publishedAt?.toISOString(),
        createdAt: version.createdAt?.toISOString(),
        updatedAt: version.updatedAt?.toISOString()
      } : undefined,
      features,
      featureBindings,
      facts: facts.map(toFactDto),
      sources: sourceDtos,
      pbomMatch: pbomMatch ? toPbomMatchDto(pbomMatch) : undefined,
      technicalBom
    }
  }

  async getTechnicalRevision(
    scope: QuickQuotationScope,
    revisionId: string,
    includeLines = false
  ): Promise<TechnicalBomRevisionDto> {
    const revision = await this.technicalRevisionRepository.findOne({ where: { ...scopeWhere(scope), id: revisionId } })
    if (!revision) throw new Error('Technical BOM revision was not found')
    const lines = includeLines
      ? await this.technicalLineRepository.find({ where: { ...scopeWhere(scope), revisionId }, order: { position: 'ASC', lineKey: 'ASC' } })
      : undefined
    return toTechnicalRevisionDto(revision, lines)
  }

  async requireLockedTechnicalRevision(
    scope: QuickQuotationScope,
    revisionId: string
  ): Promise<QuickQuoteTechnicalBomRevision> {
    const revision = await this.technicalRevisionRepository.findOne({
      where: { ...scopeWhere(scope), id: revisionId, status: 'locked' }
    })
    if (!revision) throw new Error('Locked technical BOM revision was not found')
    return revision
  }

  private pbomMatcher(): BomContractProductMatcherService {
    return this.moduleRef.get(BomContractProductMatcherService, { strict: false })
  }

  private async requireProject(scope: QuickQuotationScope, id: string): Promise<QuickQuotationProject> {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!project) throw new Error('Quick quotation project was not found')
    return project
  }

  private async requireEditableProject(scope: QuickQuotationScope, id: string): Promise<QuickQuotationProject> {
    const project = await this.requireProject(scope, id)
    if (project.status === 'closed') throw new Error('Closed quick quotation projects cannot be edited')
    return project
  }

  private async requireDraftTechnicalRevision(
    scope: QuickQuotationScope,
    id: string
  ): Promise<QuickQuoteTechnicalBomRevision> {
    const revision = await this.technicalRevisionRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!revision) throw new Error('Technical BOM revision was not found')
    if (revision.status === 'locked' || revision.status === 'superseded') {
      throw new Error('Locked or superseded technical BOM revisions cannot be edited')
    }
    return revision
  }

}
