import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type {
  KnowledgebaseApi,
  KnowledgebaseDocument,
  KnowledgebaseDocumentRecord,
  KnowledgebaseDocumentsApi,
  KnowledgebaseUploadedFile,
  KnowledgebaseSearchInput
} from '@xpert-ai/plugin-sdk'
import { createHash, randomUUID } from 'crypto'
import { posix as posixPath } from 'path'
import { In, Repository } from 'typeorm'
import { BOM_DOCUMENT_INTAKE_APP_KEY, bomArtifactSlug } from './constants'
import {
  BomContractReferenceComparison,
  BomReferenceApplicability,
  BomReferenceEvidence,
  BomReferencePackage,
  BomReferenceRequirement,
  BomReferenceSourceDocument
} from './entities'
import type {
  BomCompareContractLineWithReferencePackageInput,
  BomContractInfo,
  BomContractProductLine,
  BomContractReferenceComparisonResult,
  BomContractReferenceComparisonStatus,
  BomDocumentScope,
  BomKnowledgebaseRetrievalMode,
  BomReferenceApplicabilityInput,
  BomReferenceDeletePackageInput,
  BomReferenceDeleteRequirementInput,
  BomReferenceDeleteResult,
  BomReferenceDeleteSourceDocumentInput,
  BomReferenceEvidenceInput,
  BomReferenceFinalizePackageInput,
  BomReferenceKnowledgebaseIndexInput,
  BomReferenceKnowledgebaseIndexResult,
  BomReferencePackageInput,
  BomReferencePackageOption,
  BomReferenceReprocessSourceDocumentInput,
  BomReferenceReprocessSourceDocumentResult,
  BomReferenceRequirementInput,
  BomReferenceRequirementReviewInput,
  BomReferenceRequirementStatus,
  BomReferenceSearchResult,
  BomReferenceSourceDocumentInput,
  BomReferenceSourceDocumentParseStatus,
  BomReferenceSourceDocumentRole,
  BomSearchReferenceRequirementsInput
} from './types'

export type BomReferencePackageUploadFile = {
  buffer: Buffer
  originalname?: string
  mimetype?: string
  size?: number
}

export type BomReferencePackageUploadInput = {
  packageCode?: string
  name?: string
  customerId?: string
  customerName?: string
  projectNo?: string
  projectName?: string
  endCustomer?: string
  version?: string
  description?: string
  knowledgebaseId?: string
}

export type BomReferencePackageKnowledgebaseDocumentInput = BomReferencePackageUploadInput & {
  knowledgebaseId: string
  archive?: KnowledgebaseUploadedFile
  documents: KnowledgebaseDocumentRecord[]
  warnings?: string[]
  processingStarted?: boolean
}

type ReferenceKnowledgebaseRuntime = {
  knowledgebase?: KnowledgebaseApi
  xpertId?: string | null
  agentKey?: string | null
  knowledgebaseIds?: string[]
  executionId?: string
  threadId?: string
}

type ReferenceDeleteRuntime = ReferenceKnowledgebaseRuntime & {
  knowledgebaseDocuments?: KnowledgebaseDocumentsApi
}

type ReferenceDocumentStatusRuntime = {
  knowledgebaseDocuments?: KnowledgebaseDocumentsApi
}

type ReferenceSearchRuntime = {
  knowledgebase?: KnowledgebaseApi
  requestId?: string
}

type RequirementBundle = {
  requirement: BomReferenceRequirement
  sourceDocument?: BomReferenceSourceDocument
  evidence: BomReferenceEvidence[]
  applicability: BomReferenceApplicability[]
}

const DEFAULT_REQUIREMENT_STATUSES: BomReferenceRequirementStatus[] = ['confirmed', 'active']
const REFERENCE_INDEX_VERSION = 1
const REFERENCE_DOCUMENT_TYPE = 'contract-reference-requirement'

@Injectable()
export class BomReferenceLibraryService {
  constructor(
    @InjectRepository(BomReferencePackage)
    private readonly packageRepository: Repository<BomReferencePackage>,
    @InjectRepository(BomReferenceSourceDocument)
    private readonly sourceDocumentRepository: Repository<BomReferenceSourceDocument>,
    @InjectRepository(BomReferenceRequirement)
    private readonly requirementRepository: Repository<BomReferenceRequirement>,
    @InjectRepository(BomReferenceEvidence)
    private readonly evidenceRepository: Repository<BomReferenceEvidence>,
    @InjectRepository(BomReferenceApplicability)
    private readonly applicabilityRepository: Repository<BomReferenceApplicability>,
    @InjectRepository(BomContractReferenceComparison)
    private readonly comparisonRepository: Repository<BomContractReferenceComparison>
  ) {}

  async resolveReferencePackageSelection(
    scope: BomDocumentScope,
    input: { packageId?: string; packageCode?: string; packageVersion?: string; version?: string }
  ) {
    return this.resolvePackage(scope, input)
  }

  async findReferencePackageOptions(
    scope: BomDocumentScope,
    input: { search?: string; activeOnly?: boolean; limit?: number } = {}
  ): Promise<BomReferencePackageOption[]> {
    const limit = Math.min(Math.max(Number(input.limit) || 50, 1), 100)
    const items = await this.packageRepository.find({
      where: {
        ...this.scopeWhere(scope),
        ...(input.activeOnly === false ? {} : { active: true })
      } as any,
      order: { updatedAt: 'DESC' } as any,
      take: limit * 3
    })
    return items
      .filter((item) => textMatchesQuery(packageSearchText(item), input.search))
      .slice(0, limit)
      .map(toReferencePackageOption)
  }

  async findActiveReferencePackagesForContract(
    scope: BomDocumentScope,
    contract: BomContractInfo
  ): Promise<BomReferencePackage[]> {
    const activePackages = await this.packageRepository.find({
      where: {
        ...this.scopeWhere(scope),
        active: true
      } as any,
      order: { updatedAt: 'DESC' } as any,
      take: 100
    })
    const contractNo = normalizeOptionalString(contract.contractNo)
    const exactProjectMatches = contractNo
      ? activePackages.filter((referencePackage) =>
          [referencePackage.packageCode, referencePackage.projectNo]
            .map(normalizeOptionalString)
            .filter(Boolean)
            .some((value) => value === contractNo)
        )
      : []
    if (exactProjectMatches.length) {
      return exactProjectMatches
    }
    return activePackages.filter((referencePackage) => referencePackageMatchesContract(referencePackage, contract))
  }

  classifySourceDocumentRole(fileName: string | undefined, mimeType?: string): BomReferenceSourceDocumentRole {
    const name = normalizeOptionalString(fileName)?.toLowerCase() ?? ''
    const mime = normalizeOptionalString(mimeType)?.toLowerCase() ?? ''
    const text = `${name} ${mime}`

    if (/certificate|certification|cert\.|证书|认证|授权|authorization/.test(text)) {
      return 'certificate'
    }
    if (/inspection|itp|check[\s_-]*sheet|release[\s_-]*notice|检查|检验|试验|验收/.test(text)) {
      return 'inspection'
    }
    if (/data[\s_-]*sheet|datasheet|数据表|参数表/.test(text)) {
      return 'datasheet'
    }
    if (/drawing|outline|blueprint|curve|图纸|外形图|曲线|简图/.test(text)) {
      return 'drawing'
    }
    if (/purchase[\s_-]*order|\bpo\b|采购订单|采购/.test(text)) {
      return 'purchase_order'
    }
    if (/production[\s_-]*order|work[\s_-]*order|报产|工单|生产通知/.test(text)) {
      return 'production_order'
    }
    if (
      /specification|technical|requirement|design[\s_-]*criteria|standard|规范|技术要求|技术协议|协议|标准|准则/.test(
        text
      )
    ) {
      return 'technical_spec'
    }
    if (/contract|合同/.test(text)) {
      return 'contract'
    }
    return 'other'
  }

  async createReferencePackageFromUpload(
    file: BomReferencePackageUploadFile,
    scope: BomDocumentScope,
    input: BomReferencePackageUploadInput = {}
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('uploaded reference package file is required')
    }
    const fileName = normalizeOptionalString(file.originalname) ?? 'reference-package-upload'
    const mimeType = normalizeOptionalString(file.mimetype)
    const size = normalizeFiniteInteger(file.size) ?? file.buffer.length
    const sourceHash = createHash('sha256').update(file.buffer).digest('hex')
    const packageCode =
      normalizeOptionalString(input.packageCode) ??
      inferReferencePackageCode(fileName) ??
      `reference-${sourceHash.slice(0, 12)}`
    const version = normalizeOptionalString(input.version) ?? 'v1'
    const archive = isArchiveFile(fileName, mimeType)
    const warnings = [
      archive
        ? 'Archive upload was registered as a reference package source. Archive expansion and requirement extraction must be handled by the Agent or a later async intake worker.'
        : 'Uploaded source file was registered for the reference package. Requirement extraction must be handled by the Agent or a later async intake worker.'
    ]
    const referencePackage = await this.createReferencePackage(
      {
        packageCode,
        name: normalizeOptionalString(input.name) ?? stripReferenceFileExtension(fileName),
        customerId: input.customerId,
        customerName: input.customerName,
        projectNo: input.projectNo ?? packageCode,
        projectName: input.projectName,
        endCustomer: input.endCustomer,
        version,
        description: input.description,
        sourceRootPath: fileName,
        sourceHash,
        fileHashDigest: sourceHash,
        status: 'ingesting',
        active: false
      },
      scope
    )
    const sourceDocument = await this.upsertReferenceSourceDocument(
      {
        packageId: referencePackage.id,
        role: archive ? 'other' : this.classifySourceDocumentRole(fileName, mimeType),
        fileName,
        relativePath: fileName,
        hash: sourceHash,
        mimeType,
        size,
        parseStatus: 'pending',
        warnings
      },
      scope
    )
    const packageWithCounts = await this.getPackageWithCounts(scope, referencePackage.id)
    return {
      package: packageWithCounts,
      sourceDocument,
      sourceDocumentCount: packageWithCounts.sourceDocumentCount ?? 1,
      warningCount: warnings.length,
      warnings,
      nextActions: [
        'Ask the Agent to read or expand the uploaded reference package source.',
        'Save each source document with bom_upsert_reference_source_document when the archive is expanded.',
        'Save one structured requirement at a time with bom_upsert_reference_requirement.',
        'Review, activate, and reindex the package after requirement extraction.'
      ]
    }
  }

  async createReferencePackageFromKnowledgebaseDocuments(
    input: BomReferencePackageKnowledgebaseDocumentInput,
    scope: BomDocumentScope
  ) {
    const knowledgebaseId = requireString(input.knowledgebaseId, 'knowledgebaseId')
    const documents = (input.documents ?? []).filter((document) => normalizeOptionalString(document.id))
    if (!documents.length) {
      throw new BadRequestException('knowledgebase documents are required')
    }

    const metadataSamples = documents.map((document) => document.metadata ?? {})
    const sourceName =
      normalizeOptionalString(input.archive?.name) ??
      normalizeOptionalString(input.name) ??
      normalizeOptionalString(documents[0]?.name) ??
      normalizeOptionalString(documents[0]?.filePath) ??
      'reference-package'
    const sourceHashes = uniqueTokens([
      input.archive?.sourceHash,
      ...metadataSamples.map((metadata) => metadataString(metadata, 'sourceHash'))
    ])
    const fileHashDigest = sourceHashes.length
      ? createHash('sha256')
          .update([...sourceHashes].sort().join('\n'))
          .digest('hex')
      : undefined
    const packageCode =
      normalizeOptionalString(input.packageCode) ??
      firstMetadataString(metadataSamples, 'packageCode') ??
      inferReferencePackageCode(sourceName) ??
      `reference-${(fileHashDigest ?? randomUUID()).slice(0, 12)}`
    const warnings = uniqueTokens([
      ...(input.warnings ?? []),
      ...(input.processingStarted ? ['Knowledgebase document parsing was started asynchronously.'] : [])
    ])
    const referencePackage = await this.createReferencePackage(
      {
        packageCode,
        name: normalizeOptionalString(input.name) ?? stripReferenceFileExtension(posixPath.basename(sourceName)),
        customerId: normalizeOptionalString(input.customerId),
        customerName:
          normalizeOptionalString(input.customerName) ?? firstMetadataString(metadataSamples, 'customerName'),
        projectNo:
          normalizeOptionalString(input.projectNo) ?? firstMetadataString(metadataSamples, 'projectNo') ?? packageCode,
        projectName: normalizeOptionalString(input.projectName),
        endCustomer: normalizeOptionalString(input.endCustomer),
        version: normalizeOptionalString(input.version) ?? 'v1',
        description: normalizeOptionalString(input.description),
        sourceRootPath:
          normalizeOptionalString(input.archive?.filePath) ??
          normalizeOptionalString(documents[0]?.filePath) ??
          sourceName,
        sourceHash: normalizeOptionalString(input.archive?.sourceHash) ?? fileHashDigest,
        fileHashDigest,
        knowledgebaseId,
        status: 'ingesting',
        active: false
      },
      scope
    )

    const savedPackage = warnings.length
      ? await this.packageRepository.save({
          ...referencePackage,
          warnings: uniqueTokens([...(referencePackage.warnings ?? []), ...warnings])
        })
      : referencePackage

    const sourceDocuments: BomReferenceSourceDocument[] = []
    for (const document of documents) {
      const metadata = document.metadata ?? {}
      const fileName =
        normalizeOptionalString(document.name) ??
        normalizeOptionalString(posixPath.basename(normalizeOptionalString(document.filePath) ?? '')) ??
        document.id
      const kbStatus = normalizeOptionalString(document.status)
      const sourceWarnings = uniqueTokens([
        ...(kbStatus && kbStatus !== 'finish' ? [`Knowledgebase document status is '${kbStatus}'.`] : []),
        ...(normalizeOptionalString(document.processMsg) ? [document.processMsg] : [])
      ])
      const statusSnapshot = buildKnowledgeDocumentStatusSnapshot(document, new Date())
      const sourceDocument = await this.upsertReferenceSourceDocument(
        {
          packageId: savedPackage.id,
          role: this.classifySourceDocumentRole(fileName, document.mimeType),
          fileName,
          relativePath:
            metadataString(metadata, 'archiveEntryPath') ??
            normalizeOptionalString(document.filePath) ??
            normalizeOptionalString(document.fileUrl),
          hash: metadataString(metadata, 'sourceHash') ?? metadataString(metadata, 'hash'),
          mimeType: normalizeOptionalString(document.mimeType),
          size: parseSize(document.size),
          knowledgeDocumentId: document.id,
          knowledgebaseId,
          parseStatus: statusSnapshot.parseStatus,
          kbStatus: statusSnapshot.kbStatus,
          kbProgress: statusSnapshot.kbProgress,
          kbProcessMsg: statusSnapshot.kbProcessMsg,
          kbSyncedAt: statusSnapshot.kbSyncedAt,
          warnings: sourceWarnings
        },
        scope
      )
      sourceDocuments.push(sourceDocument)
    }

    const packageWithCounts = await this.getPackageWithCounts(scope, savedPackage.id)
    return {
      package: packageWithCounts,
      sourceDocuments,
      sourceDocumentCount: packageWithCounts.sourceDocumentCount ?? sourceDocuments.length,
      warningCount: warnings.length,
      warnings,
      processingStarted: input.processingStarted,
      nextActions: [
        'Wait for Knowledgebase parsing to finish for all source documents.',
        'Ask the Agent to search the Knowledgebase chunks and extract structured requirements with evidence.',
        'Save one structured requirement at a time with bom_upsert_reference_requirement.',
        'Review, activate, and reindex confirmed requirements back into the Knowledgebase.'
      ]
    }
  }

  async createReferencePackage(input: BomReferencePackageInput, scope: BomDocumentScope) {
    const packageCode = requireString(input.packageCode, 'packageCode')
    const version = normalizeOptionalString(input.version) ?? 'v1'
    const existing = input.packageId
      ? await this.findPackageById(scope, input.packageId)
      : await this.packageRepository.findOne({
          where: {
            ...this.scopeWhere(scope),
            packageCode,
            version,
            customerId: normalizeOptionalString(input.customerId),
            projectNo: normalizeOptionalString(input.projectNo)
          } as any
        })

    const active = input.active === true || input.status === 'active'
    const packageEntity = this.packageRepository.create({
      ...(existing ?? {}),
      ...this.scopeCreate(scope),
      packageCode,
      name: normalizeOptionalString(input.name) ?? existing?.name ?? packageCode,
      customerId: normalizeOptionalString(input.customerId),
      customerName: normalizeOptionalString(input.customerName),
      projectNo: normalizeOptionalString(input.projectNo),
      projectName: normalizeOptionalString(input.projectName),
      endCustomer: normalizeOptionalString(input.endCustomer),
      version,
      description: normalizeOptionalString(input.description),
      sourceRootPath: normalizeOptionalString(input.sourceRootPath),
      sourceHash: normalizeOptionalString(input.sourceHash),
      fileHashDigest: normalizeOptionalString(input.fileHashDigest),
      boundProductProfileId: normalizeOptionalString(input.boundProductProfileId) ?? existing?.boundProductProfileId,
      boundProductProfileKey: normalizeOptionalString(input.boundProductProfileKey) ?? existing?.boundProductProfileKey,
      boundProductProfileRootId:
        normalizeOptionalString(input.boundProductProfileRootId) ?? existing?.boundProductProfileRootId,
      knowledgebaseId: normalizeOptionalString(input.knowledgebaseId) ?? existing?.knowledgebaseId,
      status: input.status ?? existing?.status ?? (active ? 'active' : 'draft'),
      active
    })

    const saved = await this.packageRepository.save(packageEntity)
    if (saved.active) {
      await this.deactivateSiblingPackages(scope, saved)
    }
    await this.refreshPackageCounts(scope, saved.id)
    return this.getPackageWithCounts(scope, saved.id)
  }

  async updateReferencePackageKnowledgebase(
    input: {
      packageId?: string
      packageCode?: string
      packageVersion?: string
      version?: string
      knowledgebaseId?: string
    },
    scope: BomDocumentScope
  ) {
    const knowledgebaseId = requireString(input.knowledgebaseId, 'knowledgebaseId')
    const referencePackage = await this.resolvePackage(scope, input)
    const previousKnowledgebaseId = normalizeOptionalString(referencePackage.knowledgebaseId)
    if (previousKnowledgebaseId === knowledgebaseId) {
      return this.getPackageWithCounts(scope, referencePackage.id)
    }

    const saved = await this.packageRepository.save({
      ...referencePackage,
      knowledgebaseId,
      indexStatus: 'pending',
      indexedAt: null as any
    })
    return this.getPackageWithCounts(scope, saved.id)
  }

  async upsertReferenceSourceDocument(input: BomReferenceSourceDocumentInput, scope: BomDocumentScope) {
    const referencePackage = await this.resolvePackage(scope, {
      packageId: input.packageId,
      packageCode: input.packageCode,
      packageVersion: input.packageVersion
    })
    const fileName = requireString(input.fileName, 'fileName')
    const role = input.role ?? this.classifySourceDocumentRole(fileName, input.mimeType)
    const existing = input.id
      ? await this.findSourceDocumentById(scope, input.id)
      : await this.findExistingSourceDocument(scope, referencePackage.id, input)
    const document = this.sourceDocumentRepository.create({
      ...(existing ?? {}),
      ...this.scopeCreate(scope),
      packageId: referencePackage.id,
      role,
      fileName,
      relativePath: normalizeOptionalString(input.relativePath),
      hash: normalizeOptionalString(input.hash),
      version: normalizeOptionalString(input.version),
      mimeType: normalizeOptionalString(input.mimeType),
      size: normalizeFiniteInteger(input.size),
      pages: input.pages == null ? undefined : String(input.pages),
      fileId: normalizeOptionalString(input.fileId),
      fileAssetId: normalizeOptionalString(input.fileAssetId),
      storageFileId: normalizeOptionalString(input.storageFileId),
      knowledgeDocumentId: normalizeOptionalString(input.knowledgeDocumentId),
      knowledgebaseId: normalizeOptionalString(input.knowledgebaseId),
      textDigest: normalizeOptionalString(input.textDigest),
      parseStatus: input.parseStatus ?? existing?.parseStatus ?? 'pending',
      kbStatus: normalizeOptionalString(input.kbStatus) ?? existing?.kbStatus,
      kbProgress: normalizeFiniteNumber(input.kbProgress) ?? existing?.kbProgress,
      kbProcessMsg: normalizeOptionalString(input.kbProcessMsg) ?? existing?.kbProcessMsg,
      kbSyncedAt: input.kbSyncedAt == null ? existing?.kbSyncedAt : new Date(input.kbSyncedAt),
      warnings: uniqueTokens(input.warnings ?? existing?.warnings ?? [])
    })
    const saved = await this.sourceDocumentRepository.save(document)
    await this.refreshPackageCounts(scope, referencePackage.id)
    return saved
  }

  async upsertReferenceRequirement(input: BomReferenceRequirementInput, scope: BomDocumentScope) {
    const referencePackage = await this.resolvePackage(scope, {
      packageId: input.packageId,
      packageCode: input.packageCode,
      packageVersion: input.packageVersion
    })
    const requirementKey = requireString(input.requirementKey, 'requirementKey')
    const content = requireString(input.content, 'content')
    if (!input.evidence?.length) {
      throw new BadRequestException('evidence is required for every reference requirement')
    }
    const sourceDocument = await this.resolveSourceDocument(scope, referencePackage.id, {
      sourceDocumentId: input.sourceDocumentId,
      sourceDocumentName: input.sourceDocumentName
    })
    const existing = input.id
      ? await this.findRequirementById(scope, input.id)
      : await this.requirementRepository.findOne({
          where: {
            ...this.scopeWhere(scope),
            packageId: referencePackage.id,
            requirementKey
          } as any
        })

    const requirement = this.requirementRepository.create({
      ...(existing ?? {}),
      ...this.scopeCreate(scope),
      packageId: referencePackage.id,
      sourceDocumentId: sourceDocument?.id ?? normalizeOptionalString(input.sourceDocumentId),
      requirementKey,
      title: normalizeOptionalString(input.title) ?? requirementKey,
      category: normalizeOptionalString(input.category),
      subcategory: normalizeOptionalString(input.subcategory),
      requirementType: normalizeOptionalString(input.requirementType),
      content,
      normalizedValue: normalizeOptionalString(input.normalizedValue),
      unit: normalizeOptionalString(input.unit),
      priority: input.priority ?? existing?.priority ?? 'normal',
      status: input.status ?? existing?.status ?? 'pending',
      confidence: normalizeScore(input.confidence),
      extractionMethod: normalizeOptionalString(input.extractionMethod),
      modelName: normalizeOptionalString(input.modelName),
      modelRationale: normalizeOptionalString(input.modelRationale),
      reviewComment: normalizeOptionalString(input.reviewComment)
    })
    const saved = await this.requirementRepository.save(requirement)
    await this.replaceRequirementEvidence(scope, referencePackage.id, saved.id, input.evidence, sourceDocument ?? undefined)
    await this.replaceRequirementApplicability(scope, referencePackage.id, saved.id, input.applicability ?? [])
    await this.refreshPackageCounts(scope, referencePackage.id)
    return this.serializeRequirementBundle(await this.loadRequirementBundle(scope, saved.id), referencePackage)
  }

  async reviewRequirement(scope: BomDocumentScope, input: BomReferenceRequirementReviewInput) {
    const requirementId = requireString(input.requirementId, 'requirementId')
    const requirement = await this.findRequirementById(scope, requirementId)
    const saved = await this.requirementRepository.save({
      ...requirement,
      status: input.status,
      reviewComment: normalizeOptionalString(input.reviewComment) ?? requirement.reviewComment,
      reviewedById: scope.userId ?? undefined,
      reviewedAt: new Date()
    })
    await this.refreshPackageCounts(scope, saved.packageId)
    return this.serializeRequirementBundle(await this.loadRequirementBundle(scope, saved.id))
  }

  async finalizeReferencePackage(input: BomReferenceFinalizePackageInput, scope: BomDocumentScope) {
    const referencePackage = await this.resolvePackage(scope, input)
    const status = input.status ?? (input.active === false ? 'reviewing' : 'active')
    const active = input.active ?? status === 'active'
    const saved = await this.packageRepository.save({
      ...referencePackage,
      status,
      active,
      warnings: uniqueTokens([
        ...(referencePackage.warnings ?? []),
        ...(input.reviewComment ? [input.reviewComment] : [])
      ])
    })
    if (saved.active) {
      await this.deactivateSiblingPackages(scope, saved)
    }
    await this.refreshPackageCounts(scope, saved.id)
    return this.getPackageWithCounts(scope, saved.id)
  }

  async deleteReferencePackage(
    input: BomReferenceDeletePackageInput,
    scope: BomDocumentScope,
    runtime: ReferenceDeleteRuntime = {}
  ): Promise<BomReferenceDeleteResult> {
    const referencePackage = await this.resolvePackage(scope, input)
    const packageId = referencePackage.id
    const warnings: string[] = []
    const [sourceDocuments, requirements] = await Promise.all([
      this.sourceDocumentRepository.find({
        where: {
          ...this.scopeWhere(scope),
          packageId
        } as any
      }),
      this.requirementRepository.find({
        where: {
          ...this.scopeWhere(scope),
          packageId
        } as any
      })
    ])
    const deletedKnowledgeDocumentCount = await this.deleteKnowledgebaseDocumentsForSourceDocuments(
      sourceDocuments,
      runtime,
      warnings
    )
    const deletedRequirementIndexChunkCount = await this.deleteReferenceRequirementIndexChunks(
      referencePackage,
      [],
      runtime,
      warnings
    )
    const comparisons = await this.comparisonRepository.delete({
      ...this.scopeWhere(scope),
      packageId
    } as any)
    const evidence = await this.evidenceRepository.delete({
      ...this.scopeWhere(scope),
      packageId
    } as any)
    const applicability = await this.applicabilityRepository.delete({
      ...this.scopeWhere(scope),
      packageId
    } as any)
    const requirementRows = await this.requirementRepository.delete({
      ...this.scopeWhere(scope),
      packageId
    } as any)
    const sourceDocumentRows = await this.sourceDocumentRepository.delete({
      ...this.scopeWhere(scope),
      packageId
    } as any)
    const packageRows = await this.packageRepository.delete({
      ...this.scopeWhere(scope),
      id: packageId
    } as any)

    return {
      packageId,
      deletedPackageCount: affectedCount(packageRows),
      deletedSourceDocumentCount: affectedCount(sourceDocumentRows),
      deletedKnowledgeDocumentCount,
      deletedRequirementCount: affectedCount(requirementRows) || requirements.length,
      deletedEvidenceCount: affectedCount(evidence),
      deletedApplicabilityCount: affectedCount(applicability),
      deletedComparisonCount: affectedCount(comparisons),
      deletedRequirementIndexChunkCount,
      warnings
    }
  }

  async deleteReferenceSourceDocument(
    input: BomReferenceDeleteSourceDocumentInput,
    scope: BomDocumentScope,
    runtime: ReferenceDeleteRuntime = {}
  ): Promise<BomReferenceDeleteResult> {
    const sourceDocument = await this.findSourceDocumentById(scope, input.sourceDocumentId)
    const referencePackage = await this.findPackageById(scope, sourceDocument.packageId)
    const warnings: string[] = []
    const requirements = await this.requirementRepository.find({
      where: {
        ...this.scopeWhere(scope),
        packageId: sourceDocument.packageId,
        sourceDocumentId: sourceDocument.id
      } as any
    })
    const requirementIds = uniqueTokens(requirements.map((item) => item.id).filter(Boolean) as string[])
    const deletedKnowledgeDocumentCount = await this.deleteKnowledgebaseDocumentsForSourceDocuments(
      [sourceDocument],
      runtime,
      warnings
    )
    const deletedRequirementIndexChunkCount = await this.deleteReferenceRequirementIndexChunks(
      referencePackage,
      requirementIds,
      runtime,
      warnings
    )
    const deletedChildren = await this.deleteReferenceRequirementChildren(scope, requirementIds)
    const requirementRows = requirementIds.length
      ? await this.requirementRepository.delete({
          ...this.scopeWhere(scope),
          id: In(requirementIds)
        } as any)
      : undefined
    const orphanEvidenceRows = await this.evidenceRepository.delete({
      ...this.scopeWhere(scope),
      sourceDocumentId: sourceDocument.id
    } as any)
    const sourceDocumentRows = await this.sourceDocumentRepository.delete({
      ...this.scopeWhere(scope),
      id: sourceDocument.id
    } as any)
    await this.refreshPackageCounts(scope, sourceDocument.packageId)

    return {
      packageId: sourceDocument.packageId,
      sourceDocumentId: sourceDocument.id,
      deletedSourceDocumentCount: affectedCount(sourceDocumentRows),
      deletedKnowledgeDocumentCount,
      deletedRequirementCount: affectedCount(requirementRows) || requirementIds.length,
      deletedEvidenceCount: deletedChildren.deletedEvidenceCount + affectedCount(orphanEvidenceRows),
      deletedApplicabilityCount: deletedChildren.deletedApplicabilityCount,
      deletedComparisonCount: deletedChildren.deletedComparisonCount,
      deletedRequirementIndexChunkCount,
      warnings
    }
  }

  async reprocessReferenceSourceDocument(
    input: BomReferenceReprocessSourceDocumentInput,
    scope: BomDocumentScope,
    runtime: Pick<ReferenceDeleteRuntime, 'knowledgebaseDocuments'> = {}
  ): Promise<BomReferenceReprocessSourceDocumentResult> {
    const sourceDocument = await this.findSourceDocumentById(scope, input.sourceDocumentId)
    const referencePackage = await this.findPackageById(scope, sourceDocument.packageId)
    const knowledgeDocumentId = normalizeOptionalString(sourceDocument.knowledgeDocumentId)
    const knowledgebaseId =
      normalizeOptionalString(sourceDocument.knowledgebaseId) ??
      normalizeOptionalString(referencePackage.knowledgebaseId)
    if (!knowledgeDocumentId) {
      throw new BadRequestException('source document is not linked to a knowledgebase document')
    }
    if (!runtime.knowledgebaseDocuments) {
      throw new BadRequestException(
        'knowledgebase document runtime capability is required to reprocess source documents'
      )
    }

    const result = await runtime.knowledgebaseDocuments.startProcessing({
      ...(knowledgebaseId ? { knowledgebaseId } : {}),
      documentIds: [knowledgeDocumentId]
    })
    const document = result.documents?.[0]
    const statusSnapshot = buildKnowledgeDocumentStatusSnapshot(document, new Date(), 'running')
    const saved = await this.sourceDocumentRepository.save({
      ...sourceDocument,
      knowledgebaseId: knowledgebaseId ?? sourceDocument.knowledgebaseId,
      parseStatus: statusSnapshot.parseStatus,
      kbStatus: statusSnapshot.kbStatus,
      kbProgress: statusSnapshot.kbProgress,
      kbProcessMsg: statusSnapshot.kbProcessMsg,
      kbSyncedAt: statusSnapshot.kbSyncedAt
    })

    return {
      packageId: sourceDocument.packageId,
      sourceDocumentId: saved.id,
      knowledgebaseId,
      knowledgeDocumentId,
      processingStarted: true,
      documents: (result.documents ?? []).map((item) => ({ ...item })),
      warnings: []
    }
  }

  async deleteReferenceRequirement(
    input: BomReferenceDeleteRequirementInput,
    scope: BomDocumentScope,
    runtime: ReferenceDeleteRuntime = {}
  ): Promise<BomReferenceDeleteResult> {
    const requirement = await this.findRequirementById(scope, input.requirementId)
    const referencePackage = await this.findPackageById(scope, requirement.packageId)
    const warnings: string[] = []
    const requirementIds = uniqueTokens([requirement.id])
    const deletedRequirementIndexChunkCount = await this.deleteReferenceRequirementIndexChunks(
      referencePackage,
      requirementIds,
      runtime,
      warnings
    )
    const deletedChildren = await this.deleteReferenceRequirementChildren(scope, requirementIds)
    const requirementRows = await this.requirementRepository.delete({
      ...this.scopeWhere(scope),
      id: requirement.id
    } as any)
    await this.refreshPackageCounts(scope, requirement.packageId)

    return {
      packageId: requirement.packageId,
      requirementId: requirement.id,
      deletedRequirementCount: affectedCount(requirementRows),
      deletedEvidenceCount: deletedChildren.deletedEvidenceCount,
      deletedApplicabilityCount: deletedChildren.deletedApplicabilityCount,
      deletedComparisonCount: deletedChildren.deletedComparisonCount,
      deletedRequirementIndexChunkCount,
      warnings
    }
  }

  async reindexReferencePackageToKnowledgebase(
    input: BomReferenceKnowledgebaseIndexInput,
    scope: BomDocumentScope,
    platform: ReferenceKnowledgebaseRuntime
  ): Promise<BomReferenceKnowledgebaseIndexResult> {
    const xpertId = normalizeOptionalString(platform.xpertId ?? undefined)
    const agentKey = normalizeOptionalString(platform.agentKey ?? undefined)
    if (!xpertId || !agentKey) {
      throw new BadRequestException(
        'xpertId and agentKey are required to index reference requirements into a knowledgebase'
      )
    }
    if (!platform.knowledgebase) {
      throw new BadRequestException('knowledgebase runtime capability is not available')
    }

    const referencePackage = await this.resolvePackage(scope, input)
    const availableKnowledgebaseIds = uniqueTokens(platform.knowledgebaseIds ?? [])
    const knowledgebaseId =
      normalizeOptionalString(input.knowledgebaseId) ?? normalizeOptionalString(referencePackage.knowledgebaseId)
    if (!knowledgebaseId) {
      throw new BadRequestException(
        `Reference package '${referencePackage.packageCode ?? referencePackage.id ?? ''}' is not bound to a Knowledgebase`
      )
    }
    const targetKnowledgebaseIds = availableKnowledgebaseIds.includes(knowledgebaseId)
      ? availableKnowledgebaseIds
      : uniqueTokens([...availableKnowledgebaseIds, knowledgebaseId])
    const requirements = await this.loadIndexableRequirements(scope, referencePackage.id, input)
    const bundles = await this.loadRequirementBundles(
      scope,
      requirements.map((item) => item.id).filter((id): id is string => Boolean(id))
    )
    const warnings: string[] = []
    if (!requirements.length) {
      warnings.push('No confirmed or active reference requirements matched the indexing scope.')
    }
    if (referencePackage.status !== 'active') {
      warnings.push(
        `Reference package '${referencePackage.packageCode}' is not active; only confirmed/active requirements were indexed.`
      )
    }

    const cleanup = await platform.knowledgebase.deleteChunks({
      xpertId,
      agentKey,
      knowledgebaseIds: targetKnowledgebaseIds,
      knowledgebaseId,
      writeKeyPrefix: buildReferenceRequirementWriteKeyPrefix(referencePackage.id)
    })
    let chunkCount = 0
    let createdCount = 0
    let skippedCount = 0
    const indexedAt = new Date()

    for (const bundle of bundles) {
      const chunk = buildReferenceRequirementChunk(referencePackage, bundle)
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
      if (bundle.requirement.id) {
        await this.requirementRepository.save({
          ...bundle.requirement,
          indexedAt
        })
      }
    }

    await this.packageRepository.save({
      ...referencePackage,
      knowledgebaseId,
      indexStatus: warnings.length && chunkCount === 0 ? 'failed' : 'indexed',
      indexVersion: REFERENCE_INDEX_VERSION,
      indexedAt,
      warnings: uniqueTokens([...(referencePackage.warnings ?? []), ...warnings])
    })

    return {
      knowledgebaseId,
      packageId: referencePackage.id ?? '',
      packageCode: referencePackage.packageCode,
      indexedRequirementCount: bundles.length,
      chunkCount,
      createdCount,
      skippedCount,
      deletedChunkCount: cleanup?.deletedCount ?? 0,
      warnings
    }
  }

  async searchReferenceRequirements(
    input: BomSearchReferenceRequirementsInput,
    scope: BomDocumentScope,
    runtime: ReferenceSearchRuntime = {}
  ): Promise<BomReferenceSearchResult> {
    const warnings: string[] = []
    const packageFilter = await this.resolveSearchReferencePackage(scope, input, warnings)
    const requirements = await this.loadRequirementsForSearch(scope, input, packageFilter?.id)
    const bundles = await this.loadRequirementBundles(
      scope,
      requirements.map((item) => item.id).filter((id): id is string => Boolean(id))
    )
    const filteredBundles = bundles.filter((bundle) => requirementMatchesSearch(bundle, input, packageFilter))
    const topK = clampInteger(input.topK ?? 20, 1, 100)
    const knowledgebaseIds = resolveReferencePackageKnowledgebaseIds(packageFilter, warnings)
    const requestedRetrievalMode = input.retrievalMode
    const retrievalMode = resolveEffectiveReferenceRetrievalMode(
      requestedRetrievalMode,
      knowledgebaseIds,
      input.knowledgebaseGraphStatuses,
      warnings
    )
    const query = normalizeOptionalString(input.query)
    const knowledgebaseDocuments =
      runtime.knowledgebase && knowledgebaseIds.length && query
        ? await this.searchKnowledgebase(
            input,
            scope,
            runtime,
            packageFilter,
            knowledgebaseIds,
            retrievalMode,
            topK,
            warnings
          )
        : []
    if (query && !knowledgebaseIds.length && !warnings.some((item) => item.includes('Knowledgebase fallback'))) {
      warnings.push(
        'Knowledgebase fallback was skipped because no active reference package with a bound Knowledgebase was resolved.'
      )
    }
    if (query && knowledgebaseIds.length && !runtime.knowledgebase) {
      warnings.push('Knowledgebase fallback was skipped because the Knowledgebase runtime capability is unavailable.')
    }
    if (!query) {
      warnings.push(
        filteredBundles.length
          ? 'No query was provided; Knowledgebase fallback/source-document search was skipped and only structured requirements were listed.'
          : 'No query was provided; Knowledgebase fallback/source-document search was skipped. Provide query terms to search the package-bound Knowledgebase.'
      )
    }

    return {
      requirements: filteredBundles
        .slice(0, topK)
        .map((bundle) => this.serializeRequirementBundle(bundle, packageFilter)),
      knowledgebaseDocuments,
      selectedPackage: packageFilter ? serializeSelectedReferencePackage(packageFilter) : undefined,
      retrievalMode,
      requestedRetrievalMode,
      warnings,
      total: filteredBundles.length
    }
  }

  async compareContractLineWithReferencePackage(
    input: BomCompareContractLineWithReferencePackageInput,
    scope: BomDocumentScope,
    runtime: ReferenceSearchRuntime = {}
  ): Promise<BomContractReferenceComparisonResult> {
    const referencePackage = await this.resolvePackage(scope, input)
    const lineNo = input.lineNo == null ? input.product.lineNo : input.lineNo
    const searchResult = await this.searchReferenceRequirements(
      {
        packageId: referencePackage.id,
        query: buildProductSearchQuery(input.product),
        model: input.product.model,
        frameSize: input.product.frameSize,
        powerKw: input.product.capacityKw ?? input.product.power,
        voltage: input.product.voltage,
        explosionProofGrade: input.product.explosionProofGrade,
        retrievalMode: input.retrievalMode,
        knowledgebaseGraphStatuses: input.knowledgebaseGraphStatuses,
        topK: input.topK ?? 50
      },
      scope,
      runtime
    )
    const runId = randomUUID()
    const bundles = await this.loadRequirementBundles(
      scope,
      searchResult.requirements
        .map((item) => normalizeOptionalString(item['id']))
        .filter((id): id is string => Boolean(id))
    )
    const drafts = bundles.map((bundle) =>
      this.comparisonRepository.create({
        ...this.scopeCreate(scope),
        runId,
        packageId: referencePackage.id,
        contractId: normalizeOptionalString(input.contractId),
        contractNo: normalizeOptionalString(input.contractNo),
        lineNo: lineNo == null ? undefined : String(lineNo),
        product: input.product,
        requirementId: bundle.requirement.id,
        requirementKey: bundle.requirement.requirementKey,
        requirementTitle: bundle.requirement.title,
        ...compareProductToRequirement(input.product, bundle),
        requestedRetrievalMode: input.retrievalMode,
        retrievalMode: searchResult.retrievalMode,
        warnings: searchResult.warnings,
        reviewStatus: 'pending'
      })
    )
    const saved = input.persist === false || drafts.length === 0 ? drafts : await this.comparisonRepository.save(drafts)

    return {
      runId,
      packageId: referencePackage.id ?? '',
      packageCode: referencePackage.packageCode,
      contractNo: normalizeOptionalString(input.contractNo),
      lineNo: lineNo == null ? undefined : String(lineNo),
      comparisonCount: saved.length,
      comparisons: saved.map(serializeComparison),
      knowledgebaseDocuments: searchResult.knowledgebaseDocuments,
      warnings: searchResult.warnings
    }
  }

  async getReferenceViewData(
    scope: BomDocumentScope,
    input: {
      viewMode: string
      page?: number
      pageSize?: number
      search?: string
      packageId?: string
      packageCode?: string
    },
    runtime: ReferenceDocumentStatusRuntime = {}
  ) {
    const page = clampInteger(input.page ?? 1, 1, 10000)
    const pageSize = clampInteger(input.pageSize ?? 20, 1, 100)
    const skip = (page - 1) * pageSize
    if (input.viewMode === 'referenceDocuments') {
      const referencePackage = await this.resolveOptionalPackage(scope, input)
      const where = {
        ...this.scopeWhere(scope),
        ...(referencePackage?.id ? { packageId: referencePackage.id } : {})
      } as any
      const [items, total] = await this.sourceDocumentRepository.findAndCount({
        where,
        order: { updatedAt: 'DESC' } as any,
        skip,
        take: pageSize
      })
      const syncedItems = await this.syncReferenceSourceDocumentStatuses(items, runtime)
      return {
        items: syncedItems,
        total,
        summary: { mode: input.viewMode, page, pageSize, package: referencePackage }
      }
    }
    if (input.viewMode === 'referenceRequirements') {
      const referencePackage = await this.resolveOptionalPackage(scope, input)
      const requirements = await this.loadRequirementsForSearch(scope, { query: input.search }, referencePackage?.id)
      const bundles = await this.loadRequirementBundles(
        scope,
        requirements.map((item) => item.id).filter((id): id is string => Boolean(id))
      )
      const filtered = bundles.filter((bundle) => textMatchesQuery(requirementSearchText(bundle), input.search))
      return {
        items: filtered
          .slice(skip, skip + pageSize)
          .map((bundle) => this.serializeRequirementBundle(bundle, referencePackage)),
        total: filtered.length,
        summary: { mode: input.viewMode, page, pageSize, package: referencePackage }
      }
    }
    if (input.viewMode === 'referenceEvidence') {
      const referencePackage = await this.resolveOptionalPackage(scope, input)
      const where = {
        ...this.scopeWhere(scope),
        ...(referencePackage?.id ? { packageId: referencePackage.id } : {})
      } as any
      const [items, total] = await this.evidenceRepository.findAndCount({
        where,
        order: { updatedAt: 'DESC' } as any,
        skip,
        take: pageSize
      })
      return {
        items,
        total,
        summary: { mode: input.viewMode, page, pageSize, package: referencePackage }
      }
    }
    if (input.viewMode === 'referenceComparisons') {
      const referencePackage = await this.resolveOptionalPackage(scope, input)
      const where = {
        ...this.scopeWhere(scope),
        ...(referencePackage?.id ? { packageId: referencePackage.id } : {})
      } as any
      const [items, total] = await this.comparisonRepository.findAndCount({
        where,
        order: { updatedAt: 'DESC' } as any,
        skip,
        take: pageSize
      })
      return {
        items: items.map(serializeComparison),
        total,
        summary: { mode: input.viewMode, page, pageSize, package: referencePackage }
      }
    }
    if (input.viewMode === 'referenceIndex') {
      const referencePackage = await this.resolveOptionalPackage(scope, input)
      const packages = referencePackage
        ? { items: [referencePackage], total: 1 }
        : await this.findPackages(scope, { search: input.search, skip, take: pageSize })
      return {
        items: packages.items.map((item) => ({
          id: item.id,
          packageCode: item.packageCode,
          version: item.version,
          status: item.status,
          active: item.active,
          knowledgebaseId: item.knowledgebaseId,
          indexStatus: item.indexStatus,
          indexedAt: item.indexedAt,
          requirementCount: item.requirementCount,
          confirmedRequirementCount: item.confirmedRequirementCount,
          warnings: item.warnings
        })),
        total: packages.total,
        summary: { mode: input.viewMode, page, pageSize, package: referencePackage }
      }
    }
    const packages = await this.findPackages(scope, { search: input.search, skip, take: pageSize })
    return {
      items: packages.items,
      total: packages.total,
      summary: { mode: 'referencePackages', page, pageSize }
    }
  }

  private async findPackages(scope: BomDocumentScope, input: { search?: string; skip?: number; take?: number }) {
    const [items, total] = await this.packageRepository.findAndCount({
      where: this.scopeWhere(scope) as any,
      order: { updatedAt: 'DESC' } as any,
      skip: input.skip,
      take: input.take
    })
    const filtered = items.filter((item) => textMatchesQuery(packageSearchText(item), input.search))
    return {
      items: filtered,
      total: input.search ? filtered.length : total
    }
  }

  private async loadRequirementsForSearch(
    scope: BomDocumentScope,
    input: Pick<BomSearchReferenceRequirementsInput, 'statuses' | 'categories' | 'query'>,
    packageId?: string
  ) {
    const where = {
      ...this.scopeWhere(scope),
      ...(packageId ? { packageId } : {}),
      status: In(input.statuses?.length ? input.statuses : DEFAULT_REQUIREMENT_STATUSES)
    } as any
    const requirements = await this.requirementRepository.find({
      where,
      order: { updatedAt: 'DESC' } as any,
      take: 500
    })
    const categories = new Set(uniqueTokens(input.categories ?? []).map((item) => item.toLowerCase()))
    return requirements.filter((requirement) => {
      if (categories.size && !categories.has((requirement.category ?? '').toLowerCase())) {
        return false
      }
      return textMatchesQuery(
        [requirement.requirementKey, requirement.title, requirement.category, requirement.content].join('\n'),
        input.query
      )
    })
  }

  private async loadIndexableRequirements(
    scope: BomDocumentScope,
    packageId: string | undefined,
    input: BomReferenceKnowledgebaseIndexInput
  ) {
    const requirementIds = uniqueTokens(input.requirementIds ?? [])
    const limit = input.limit == null ? undefined : clampInteger(input.limit, 1, 1000)
    const requirements = await this.requirementRepository.find({
      where: {
        ...this.scopeWhere(scope),
        packageId,
        status: In(input.statuses?.length ? input.statuses : DEFAULT_REQUIREMENT_STATUSES)
      } as any,
      order: { updatedAt: 'DESC' } as any,
      take: limit
    })
    return requirements.filter((requirement) => !requirementIds.length || requirementIds.includes(requirement.id ?? ''))
  }

  private async loadRequirementBundles(scope: BomDocumentScope, requirementIds: string[]) {
    if (!requirementIds.length) {
      return []
    }
    const requirements = await this.requirementRepository.find({
      where: {
        ...this.scopeWhere(scope),
        id: In(requirementIds)
      } as any
    })
    const evidence = await this.evidenceRepository.find({
      where: {
        ...this.scopeWhere(scope),
        requirementId: In(requirementIds)
      } as any
    })
    const applicability = await this.applicabilityRepository.find({
      where: {
        ...this.scopeWhere(scope),
        requirementId: In(requirementIds)
      } as any
    })
    const sourceIds = uniqueTokens(requirements.map((item) => item.sourceDocumentId).filter(Boolean) as string[])
    const sourceDocuments = sourceIds.length
      ? await this.sourceDocumentRepository.find({
          where: {
            ...this.scopeWhere(scope),
            id: In(sourceIds)
          } as any
        })
      : []
    const sourceById = new Map(sourceDocuments.map((item) => [item.id, item]))
    const evidenceByRequirement = groupBy(evidence, (item) => item.requirementId ?? '')
    const applicabilityByRequirement = groupBy(applicability, (item) => item.requirementId ?? '')
    return requirements.map((requirement) => ({
      requirement,
      sourceDocument: requirement.sourceDocumentId ? sourceById.get(requirement.sourceDocumentId) : undefined,
      evidence: evidenceByRequirement.get(requirement.id ?? '') ?? [],
      applicability: applicabilityByRequirement.get(requirement.id ?? '') ?? []
    }))
  }

  private async loadRequirementBundle(scope: BomDocumentScope, requirementId: string | undefined) {
    const bundles = await this.loadRequirementBundles(scope, requirementId ? [requirementId] : [])
    const bundle = bundles[0]
    if (!bundle) {
      throw new NotFoundException(`Reference requirement '${requirementId}' was not found`)
    }
    return bundle
  }

  private async replaceRequirementEvidence(
    scope: BomDocumentScope,
    packageId: string | undefined,
    requirementId: string | undefined,
    evidenceInput: BomReferenceEvidenceInput[],
    defaultSourceDocument?: BomReferenceSourceDocument
  ) {
    await this.evidenceRepository.delete({
      ...this.scopeWhere(scope),
      requirementId
    } as any)
    const evidence = evidenceInput.map((item) =>
      this.evidenceRepository.create({
        ...this.scopeCreate(scope),
        packageId,
        requirementId,
        sourceDocumentId: normalizeOptionalString(item.sourceDocumentId) ?? defaultSourceDocument?.id,
        sourceDocumentName: normalizeOptionalString(item.sourceDocumentName) ?? defaultSourceDocument?.fileName,
        page: item.page == null ? undefined : String(item.page),
        pageStart: normalizeFiniteInteger(item.pageStart),
        pageEnd: normalizeFiniteInteger(item.pageEnd),
        chunkId: normalizeOptionalString(item.chunkId),
        artifactId: normalizeOptionalString(item.artifactId),
        evidenceText: requireString(item.evidenceText, 'evidence.evidenceText'),
        confidence: normalizeScore(item.confidence),
        locator: item.locator
      })
    )
    if (evidence.length) {
      await this.evidenceRepository.save(evidence)
    }
  }

  private async replaceRequirementApplicability(
    scope: BomDocumentScope,
    packageId: string | undefined,
    requirementId: string | undefined,
    applicabilityInput: BomReferenceApplicabilityInput[]
  ) {
    await this.applicabilityRepository.delete({
      ...this.scopeWhere(scope),
      requirementId
    } as any)
    const applicability = applicabilityInput.map((item) =>
      this.applicabilityRepository.create({
        ...this.scopeCreate(scope),
        packageId,
        requirementId,
        customerId: normalizeOptionalString(item.customerId),
        customerName: normalizeOptionalString(item.customerName),
        projectNo: normalizeOptionalString(item.projectNo),
        productSeries: normalizeOptionalString(item.productSeries),
        model: normalizeOptionalString(item.model),
        frameSize: normalizeOptionalString(item.frameSize),
        powerKwMin: normalizeFiniteNumber(item.powerKwMin),
        powerKwMax: normalizeFiniteNumber(item.powerKwMax),
        voltage: normalizeOptionalString(item.voltage),
        explosionProofGrade: normalizeOptionalString(item.explosionProofGrade),
        drawingNo: normalizeOptionalString(item.drawingNo),
        productLineNo: item.productLineNo == null ? undefined : String(item.productLineNo),
        scopeText: normalizeOptionalString(item.scopeText),
        tags: uniqueTokens(item.tags ?? [])
      })
    )
    if (applicability.length) {
      await this.applicabilityRepository.save(applicability)
    }
  }

  private async syncReferenceSourceDocumentStatuses(
    sourceDocuments: BomReferenceSourceDocument[],
    runtime: ReferenceDocumentStatusRuntime
  ) {
    if (!sourceDocuments.length) {
      return sourceDocuments
    }

    const now = new Date()
    const snapshots = new Map<string, Partial<BomReferenceSourceDocument>>()
    for (const sourceDocument of sourceDocuments) {
      const sourceDocumentId = normalizeOptionalString(sourceDocument.id)
      if (!sourceDocumentId) {
        continue
      }
      if (!normalizeOptionalString(sourceDocument.knowledgeDocumentId)) {
        snapshots.set(sourceDocumentId, {
          parseStatus: 'not_linked',
          kbStatus: 'not_linked',
          kbProgress: undefined,
          kbProcessMsg: undefined,
          kbSyncedAt: now
        })
      }
    }

    if (runtime.knowledgebaseDocuments?.getDocumentStatus) {
      const groups = groupSourceDocumentsByKnowledgebase(sourceDocuments)
      for (const [knowledgebaseId, group] of groups.entries()) {
        const documentIds = uniqueTokens(
          group
            .map((item) => normalizeOptionalString(item.knowledgeDocumentId))
            .filter((id): id is string => Boolean(id))
        )
        if (!documentIds.length) {
          continue
        }
        const result = await runtime.knowledgebaseDocuments.getDocumentStatus({
          ...(knowledgebaseId ? { knowledgebaseId } : {}),
          documentIds
        })
        const statusById = new Map((result.documents ?? []).map((document) => [document.id, document]))
        for (const sourceDocument of group) {
          const sourceDocumentId = normalizeOptionalString(sourceDocument.id)
          const knowledgeDocumentId = normalizeOptionalString(sourceDocument.knowledgeDocumentId)
          if (!sourceDocumentId || !knowledgeDocumentId) {
            continue
          }
          snapshots.set(
            sourceDocumentId,
            buildKnowledgeDocumentStatusSnapshot(statusById.get(knowledgeDocumentId), now)
          )
        }
      }
    }

    const synced = sourceDocuments.map((sourceDocument) => {
      const snapshot = sourceDocument.id ? snapshots.get(sourceDocument.id) : undefined
      return snapshot ? { ...sourceDocument, ...snapshot } : sourceDocument
    })
    const changed = synced.filter((item, index) => hasSourceDocumentStatusChanged(sourceDocuments[index], item))
    if (changed.length) {
      await this.sourceDocumentRepository.save(changed)
    }
    return synced
  }

  private async deleteKnowledgebaseDocumentsForSourceDocuments(
    sourceDocuments: BomReferenceSourceDocument[],
    runtime: ReferenceDeleteRuntime,
    warnings: string[] = []
  ) {
    const documentsByKnowledgebase = new Map<string, string[]>()
    for (const sourceDocument of sourceDocuments) {
      const knowledgeDocumentId = normalizeOptionalString(sourceDocument.knowledgeDocumentId)
      if (!knowledgeDocumentId) {
        continue
      }
      const key = normalizeOptionalString(sourceDocument.knowledgebaseId) ?? ''
      documentsByKnowledgebase.set(key, [...(documentsByKnowledgebase.get(key) ?? []), knowledgeDocumentId])
    }
    if (!documentsByKnowledgebase.size) {
      return 0
    }
    if (!runtime.knowledgebaseDocuments) {
      throw new BadRequestException('knowledgebase document runtime capability is required to delete source documents')
    }
    let deletedCount = 0
    for (const [knowledgebaseId, documentIds] of documentsByKnowledgebase.entries()) {
      const result = await runtime.knowledgebaseDocuments.deleteDocuments({
        ...(knowledgebaseId ? { knowledgebaseId } : {}),
        documentIds: uniqueTokens(documentIds)
      })
      deletedCount += result.deletedDocumentCount ?? 0
      if (result.missingDocumentIds?.length) {
        warnings.push(`Knowledgebase documents were not found during deletion: ${result.missingDocumentIds.join(', ')}`)
      }
    }
    return deletedCount
  }

  private async deleteReferenceRequirementIndexChunks(
    referencePackage: BomReferencePackage,
    requirementIds: string[],
    runtime: ReferenceDeleteRuntime,
    warnings: string[]
  ) {
    const knowledgebaseId = normalizeOptionalString(referencePackage.knowledgebaseId)
    if (!knowledgebaseId) {
      return 0
    }
    if (!runtime.knowledgebase) {
      warnings.push('knowledgebase runtime capability is not available; reference requirement chunks were not cleaned.')
      return 0
    }
    const xpertId = normalizeOptionalString(runtime.xpertId ?? undefined) ?? runtime.xpertId
    const agentKey = normalizeOptionalString(runtime.agentKey ?? undefined)
    if (!xpertId || !agentKey) {
      warnings.push('xpertId and agentKey are required to clean reference requirement chunks.')
      return 0
    }
    const targetKnowledgebaseIds = uniqueTokens([...(runtime.knowledgebaseIds ?? []), knowledgebaseId])
    const deleteInput =
      requirementIds.length > 0
        ? {
            writeKeys: requirementIds.map(
              (id) => `${buildReferenceRequirementWriteKeyPrefix(referencePackage.id)}${id}`
            )
          }
        : {
            writeKeyPrefix: buildReferenceRequirementWriteKeyPrefix(referencePackage.id)
          }
    const result = await runtime.knowledgebase.deleteChunks({
      xpertId,
      agentKey,
      knowledgebaseIds: targetKnowledgebaseIds,
      knowledgebaseId,
      ...deleteInput
    })
    return result.deletedCount ?? 0
  }

  private async deleteReferenceRequirementChildren(scope: BomDocumentScope, requirementIds: string[]) {
    if (!requirementIds.length) {
      return {
        deletedEvidenceCount: 0,
        deletedApplicabilityCount: 0,
        deletedComparisonCount: 0
      }
    }
    const [evidence, applicability, comparisons] = await Promise.all([
      this.evidenceRepository.delete({
        ...this.scopeWhere(scope),
        requirementId: In(requirementIds)
      } as any),
      this.applicabilityRepository.delete({
        ...this.scopeWhere(scope),
        requirementId: In(requirementIds)
      } as any),
      this.comparisonRepository.delete({
        ...this.scopeWhere(scope),
        requirementId: In(requirementIds)
      } as any)
    ])
    return {
      deletedEvidenceCount: affectedCount(evidence),
      deletedApplicabilityCount: affectedCount(applicability),
      deletedComparisonCount: affectedCount(comparisons)
    }
  }

  private async searchKnowledgebase(
    input: BomSearchReferenceRequirementsInput,
    scope: BomDocumentScope,
    runtime: ReferenceSearchRuntime,
    referencePackage: BomReferencePackage | undefined,
    knowledgebaseIds: string[],
    retrievalMode: BomKnowledgebaseRetrievalMode | undefined,
    topK: number,
    warnings: string[]
  ) {
    const query = normalizeOptionalString(input.query)
    if (!query || !runtime.knowledgebase) {
      return []
    }
    try {
      const searchInput: KnowledgebaseSearchInput = {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        knowledgebaseIds: uniqueTokens(knowledgebaseIds),
        query,
        k: topK,
        score: input.scoreThreshold,
        filter: {
          documentType: REFERENCE_DOCUMENT_TYPE,
          ...(referencePackage?.id ? { packageId: referencePackage.id } : {})
        },
        source: `${BOM_DOCUMENT_INTAKE_APP_KEY}:reference-requirement-search`,
        requestId: runtime.requestId ?? bomArtifactSlug(`reference-search:${randomUUID()}`)
      }
      if (retrievalMode) {
        searchInput.retrieval = {
          mode: retrievalMode,
          graphWeight: 0.35
        }
      }
      const requirementDocs = await runtime.knowledgebase.search(searchInput)
      const sourceSearchInput: KnowledgebaseSearchInput = {
        ...searchInput,
        filter: buildReferenceSourceKnowledgebaseFilter(referencePackage),
        source: `${BOM_DOCUMENT_INTAKE_APP_KEY}:reference-source-search`,
        requestId: `${searchInput.requestId}:source`
      }
      const sourceDocs = await runtime.knowledgebase.search(sourceSearchInput)
      return mergeKnowledgebaseDocuments([
        ...(requirementDocs ?? []).map((doc, index) => serializeKnowledgebaseDocument(doc, index, 'requirement')),
        ...(sourceDocs ?? []).map((doc, index) =>
          serializeKnowledgebaseDocument(doc, index + (requirementDocs ?? []).length, 'source')
        )
      ])
    } catch (error) {
      warnings.push(`knowledgebase reference requirement search failed: ${errorMessage(error)}`)
      return []
    }
  }

  private serializeRequirementBundle(bundle: RequirementBundle, referencePackage?: BomReferencePackage) {
    return {
      ...bundle.requirement,
      package: referencePackage
        ? {
            id: referencePackage.id,
            packageCode: referencePackage.packageCode,
            version: referencePackage.version,
            status: referencePackage.status,
            active: referencePackage.active
          }
        : undefined,
      sourceDocument: bundle.sourceDocument,
      evidence: bundle.evidence,
      applicability: bundle.applicability
    }
  }

  private async resolvePackage(
    scope: BomDocumentScope,
    input: { packageId?: string; packageCode?: string; packageVersion?: string; version?: string }
  ) {
    const packageId = normalizeOptionalString(input.packageId)
    if (packageId) {
      return this.findPackageById(scope, packageId)
    }
    const packageCode = normalizeOptionalString(input.packageCode)
    if (!packageCode) {
      throw new BadRequestException('packageId or packageCode is required')
    }
    const version = normalizeOptionalString(input.packageVersion) ?? normalizeOptionalString(input.version)
    const where = {
      ...this.scopeWhere(scope),
      packageCode,
      ...(version ? { version } : {})
    } as any
    const candidates = await this.packageRepository.find({
      where,
      order: { updatedAt: 'DESC' } as any,
      take: 20
    })
    const referencePackage = version
      ? candidates[0]
      : (candidates.find((item) => item.active === true) ?? (candidates.length === 1 ? candidates[0] : undefined))
    if (!referencePackage) {
      if (candidates.length > 1) {
        throw new BadRequestException(
          `Multiple reference packages were found for '${packageCode}'. Pass packageVersion or packageId to select one.`
        )
      }
      throw new NotFoundException(`Reference package '${packageCode}' was not found`)
    }
    return referencePackage
  }

  private async resolveSearchReferencePackage(
    scope: BomDocumentScope,
    input: Pick<
      BomSearchReferenceRequirementsInput,
      'packageId' | 'packageCode' | 'packageVersion' | 'customerId' | 'customerName' | 'projectNo'
    >,
    warnings: string[]
  ) {
    if (normalizeOptionalString(input.packageId) || normalizeOptionalString(input.packageCode)) {
      return this.resolvePackage(scope, input)
    }

    const activePackages = await this.packageRepository.find({
      where: {
        ...this.scopeWhere(scope),
        active: true
      } as any,
      order: { updatedAt: 'DESC' } as any,
      take: 50
    })
    const hasSelectionCriteria = hasReferencePackageSelectionCriteria(input)
    const candidates = hasSelectionCriteria
      ? activePackages.filter((referencePackage) => referencePackageMatchesSelection(referencePackage, input))
      : activePackages

    if (candidates.length === 1) {
      return candidates[0]
    }
    if (candidates.length > 1) {
      warnings.push(
        `Multiple active reference packages matched the search context: ${candidates
          .slice(0, 5)
          .map(formatReferencePackageCandidate)
          .join(', ')}. Pass packageId or packageCode to select one. Knowledgebase fallback was skipped.`
      )
      return undefined
    }
    if (hasSelectionCriteria) {
      warnings.push(
        'No active reference package matched the provided customer/project context. Knowledgebase fallback was skipped.'
      )
    } else {
      warnings.push(
        'No active reference package was selected. Pass packageId/packageCode or customer/project fields so the tool can use the package-bound Knowledgebase.'
      )
    }
    return undefined
  }

  private async resolveOptionalPackage(
    scope: BomDocumentScope,
    input: { packageId?: string; packageCode?: string; packageVersion?: string; version?: string }
  ) {
    if (!normalizeOptionalString(input.packageId) && !normalizeOptionalString(input.packageCode)) {
      return undefined
    }
    return this.resolvePackage(scope, input)
  }

  private async resolveSourceDocument(
    scope: BomDocumentScope,
    packageId: string | undefined,
    input: { sourceDocumentId?: string; sourceDocumentName?: string }
  ) {
    const sourceDocumentId = normalizeOptionalString(input.sourceDocumentId)
    if (sourceDocumentId) {
      return this.findSourceDocumentById(scope, sourceDocumentId)
    }
    const sourceDocumentName = normalizeOptionalString(input.sourceDocumentName)
    if (!sourceDocumentName) {
      return undefined
    }
    return this.sourceDocumentRepository.findOne({
      where: {
        ...this.scopeWhere(scope),
        packageId,
        fileName: sourceDocumentName
      } as any
    })
  }

  private async findPackageById(scope: BomDocumentScope, packageId: string | undefined) {
    const normalizedPackageId = requireString(packageId, 'packageId')
    const referencePackage = await this.packageRepository.findOne({
      where: {
        id: normalizedPackageId,
        ...this.scopeWhere(scope)
      } as any
    })
    if (!referencePackage) {
      throw new NotFoundException(`Reference package '${normalizedPackageId}' was not found`)
    }
    return referencePackage
  }

  private async getPackageWithCounts(scope: BomDocumentScope, packageId: string | undefined) {
    return this.findPackageById(scope, packageId)
  }

  private async findSourceDocumentById(scope: BomDocumentScope, sourceDocumentId: string | undefined) {
    const normalizedSourceDocumentId = requireString(sourceDocumentId, 'sourceDocumentId')
    const sourceDocument = await this.sourceDocumentRepository.findOne({
      where: {
        id: normalizedSourceDocumentId,
        ...this.scopeWhere(scope)
      } as any
    })
    if (!sourceDocument) {
      throw new NotFoundException(`Reference source document '${normalizedSourceDocumentId}' was not found`)
    }
    return sourceDocument
  }

  private async findRequirementById(scope: BomDocumentScope, requirementId: string | undefined) {
    const normalizedRequirementId = requireString(requirementId, 'requirementId')
    const requirement = await this.requirementRepository.findOne({
      where: {
        id: normalizedRequirementId,
        ...this.scopeWhere(scope)
      } as any
    })
    if (!requirement) {
      throw new NotFoundException(`Reference requirement '${normalizedRequirementId}' was not found`)
    }
    return requirement
  }

  private async findExistingSourceDocument(
    scope: BomDocumentScope,
    packageId: string | undefined,
    input: BomReferenceSourceDocumentInput
  ) {
    const knowledgeDocumentId = normalizeOptionalString(input.knowledgeDocumentId)
    if (knowledgeDocumentId) {
      const byKnowledgeDocumentId = await this.sourceDocumentRepository.findOne({
        where: {
          ...this.scopeWhere(scope),
          packageId,
          knowledgeDocumentId
        } as any
      })
      if (byKnowledgeDocumentId) {
        return byKnowledgeDocumentId
      }
    }
    const hash = normalizeOptionalString(input.hash)
    if (hash) {
      const byHash = await this.sourceDocumentRepository.findOne({
        where: {
          ...this.scopeWhere(scope),
          packageId,
          hash
        } as any
      })
      if (byHash) {
        return byHash
      }
    }
    return this.sourceDocumentRepository.findOne({
      where: {
        ...this.scopeWhere(scope),
        packageId,
        fileName: input.fileName,
        relativePath: normalizeOptionalString(input.relativePath)
      } as any
    })
  }

  private async refreshPackageCounts(scope: BomDocumentScope, packageId: string | undefined) {
    if (!packageId) {
      return
    }
    const referencePackage = await this.packageRepository.findOne({
      where: {
        id: packageId,
        ...this.scopeWhere(scope)
      } as any
    })
    if (!referencePackage) {
      return
    }
    const [sourceDocumentCount, requirementCount, confirmedRequirementCount] = await Promise.all([
      this.sourceDocumentRepository.count({
        where: {
          ...this.scopeWhere(scope),
          packageId
        } as any
      }),
      this.requirementRepository.count({
        where: {
          ...this.scopeWhere(scope),
          packageId
        } as any
      }),
      this.requirementRepository.count({
        where: {
          ...this.scopeWhere(scope),
          packageId,
          status: In(DEFAULT_REQUIREMENT_STATUSES)
        } as any
      })
    ])
    await this.packageRepository.save({
      ...referencePackage,
      sourceDocumentCount,
      requirementCount,
      confirmedRequirementCount
    })
  }

  private async deactivateSiblingPackages(scope: BomDocumentScope, activePackage: BomReferencePackage) {
    const siblings = await this.packageRepository.find({
      where: {
        ...this.scopeWhere(scope),
        packageCode: activePackage.packageCode,
        customerId: activePackage.customerId,
        projectNo: activePackage.projectNo,
        active: true
      } as any
    })
    const toDeactivate = siblings.filter((item) => item.id && item.id !== activePackage.id)
    if (toDeactivate.length) {
      await this.packageRepository.save(
        toDeactivate.map((item) => ({
          ...item,
          active: false,
          status: item.status === 'active' ? 'archived' : item.status
        }))
      )
    }
  }

  private scopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined
    }
  }

  private scopeCreate(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      createdById: scope.userId ?? undefined
    }
  }
}

function buildReferenceRequirementWriteKeyPrefix(packageId: string | undefined) {
  return `contract-reference-requirement:v${REFERENCE_INDEX_VERSION}:${packageId}:`
}

function affectedCount(result: { affected?: number | null } | undefined) {
  return typeof result?.affected === 'number' ? result.affected : 0
}

function buildReferenceRequirementChunk(referencePackage: BomReferencePackage, bundle: RequirementBundle) {
  const requirement = bundle.requirement
  const evidence = bundle.evidence.slice(0, 5)
  const applicability = bundle.applicability.slice(0, 5)
  const title = [referencePackage.packageCode, requirement.requirementKey, requirement.title]
    .filter(Boolean)
    .join(' | ')
  const text = [
    `合同资料包: ${referencePackage.packageCode ?? ''}`,
    `版本: ${referencePackage.version ?? ''}`,
    `客户: ${referencePackage.customerName ?? referencePackage.customerId ?? ''}`,
    `项目: ${referencePackage.projectName ?? referencePackage.projectNo ?? ''}`,
    `要求编号: ${requirement.requirementKey ?? ''}`,
    `标题: ${requirement.title ?? ''}`,
    `分类: ${requirement.category ?? ''}${requirement.subcategory ? ` / ${requirement.subcategory}` : ''}`,
    `状态: ${requirement.status ?? ''}`,
    `要求内容: ${requirement.content ?? ''}`,
    requirement.normalizedValue ? `规范化值: ${requirement.normalizedValue}` : undefined,
    applicability.length ? `适用范围: ${applicability.map(formatApplicability).filter(Boolean).join('；')}` : undefined,
    evidence.length ? `证据: ${evidence.map(formatEvidence).filter(Boolean).join('；')}` : undefined
  ]
    .filter(Boolean)
    .join('\n')

  return {
    title,
    text,
    writeKey: `${buildReferenceRequirementWriteKeyPrefix(referencePackage.id)}${requirement.id}`,
    metadata: {
      documentType: REFERENCE_DOCUMENT_TYPE,
      indexVersion: REFERENCE_INDEX_VERSION,
      packageId: referencePackage.id ?? null,
      packageCode: referencePackage.packageCode ?? null,
      customerId: referencePackage.customerId ?? null,
      customerName: referencePackage.customerName ?? null,
      projectNo: referencePackage.projectNo ?? null,
      sourceRole: bundle.sourceDocument?.role ?? null,
      sourceDocumentId: bundle.sourceDocument?.id ?? requirement.sourceDocumentId ?? null,
      sourceDocumentName: bundle.sourceDocument?.fileName ?? null,
      requirementId: requirement.id ?? null,
      requirementKey: requirement.requirementKey ?? null,
      category: requirement.category ?? null,
      status: requirement.status ?? null,
      version: referencePackage.version ?? null,
      page: bundle.evidence[0]?.page ?? null
    }
  }
}

function requirementMatchesSearch(
  bundle: RequirementBundle,
  input: BomSearchReferenceRequirementsInput,
  referencePackage?: BomReferencePackage
) {
  const sourceRoles = new Set(input.sourceRoles ?? [])
  if (sourceRoles.size && (!bundle.sourceDocument?.role || !sourceRoles.has(bundle.sourceDocument.role))) {
    return false
  }
  if (!textMatchesQuery(requirementSearchText(bundle), input.query)) {
    return false
  }
  if (!bundle.applicability.length) {
    return true
  }
  return bundle.applicability.some((item) =>
    applicabilityMatchesCriteria(item, {
      customerId: input.customerId ?? referencePackage?.customerId,
      customerName: input.customerName ?? referencePackage?.customerName,
      projectNo: input.projectNo ?? referencePackage?.projectNo,
      productSeries: input.productSeries,
      model: input.model,
      frameSize: input.frameSize,
      powerKw: input.powerKw,
      voltage: input.voltage,
      explosionProofGrade: input.explosionProofGrade,
      drawingNo: input.drawingNo
    })
  )
}

function compareProductToRequirement(product: BomContractProductLine, bundle: RequirementBundle) {
  const productText = buildProductSearchQuery(product).toLowerCase()
  const requirement = bundle.requirement
  const referenceValue =
    normalizeOptionalString(requirement.normalizedValue) ?? normalizeOptionalString(requirement.content)
  const attribute = findProductAttribute(product, requirement)
  let status: BomContractReferenceComparisonStatus = 'needs_review'
  let contractValue = attribute?.value
  let rationale = 'Requirement needs human review against the contract line.'

  if (attribute && referenceValue) {
    contractValue = attribute.value
    if (normalizedIncludes(attribute.value, referenceValue) || normalizedIncludes(referenceValue, attribute.value)) {
      status = 'satisfied'
      rationale = 'Matching technical attribute value was found on the contract line.'
    } else {
      status = 'conflict'
      rationale = 'A contract technical attribute exists but differs from the reference requirement.'
    }
  } else if (referenceValue && normalizedIncludes(productText, referenceValue)) {
    status = 'satisfied'
    contractValue = referenceValue
    rationale = 'Reference value appears in the contract line text.'
  } else if (
    requirement.priority === 'critical' ||
    /must|required|shall|必须|应当|需|不得|禁止/.test(requirement.content ?? '')
  ) {
    status = 'missing'
    rationale = 'A mandatory-looking reference requirement was not found in the contract line text.'
  }

  return {
    status,
    severity: (status === 'conflict' || status === 'missing' ? 'warning' : 'info') as 'warning' | 'info',
    contractValue,
    referenceValue,
    evidence: bundle.evidence.map((item) => ({
      sourceDocumentId: item.sourceDocumentId,
      sourceDocumentName: item.sourceDocumentName,
      page: item.page,
      chunkId: item.chunkId,
      evidenceText: item.evidenceText,
      confidence: item.confidence
    })),
    rationale
  }
}

function findProductAttribute(product: BomContractProductLine, requirement: BomReferenceRequirement) {
  const key = normalizeOptionalString(requirement.requirementKey)?.toLowerCase()
  const title = normalizeOptionalString(requirement.title)?.toLowerCase()
  return (product.technicalAttributes ?? []).find((attribute) => {
    const attributeKey = attribute.key.toLowerCase()
    const label = normalizeOptionalString(attribute.label)?.toLowerCase()
    return attributeKey === key || attributeKey === title || Boolean(label && (label === key || label === title))
  })
}

function buildProductSearchQuery(product: BomContractProductLine) {
  return [
    product.lineNo == null ? undefined : `行号: ${product.lineNo}`,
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
    product.remark,
    product.technicalAgreement,
    ...(product.protocolFeatures ?? []),
    ...(product.technicalAttributes ?? []).map((item) => `${item.key} ${item.label ?? ''} ${item.value}`)
  ]
    .filter(Boolean)
    .join('\n')
}

function applicabilityMatchesCriteria(
  applicability: BomReferenceApplicability,
  criteria: {
    customerId?: string
    customerName?: string
    projectNo?: string
    productSeries?: string
    model?: string
    frameSize?: string
    powerKw?: string | number
    voltage?: string
    explosionProofGrade?: string
    drawingNo?: string
  }
) {
  if (!matchesOptional(applicability.customerId, criteria.customerId)) return false
  if (!matchesOptional(applicability.customerName, criteria.customerName)) return false
  if (!matchesOptional(applicability.projectNo, criteria.projectNo)) return false
  if (!matchesOptional(applicability.productSeries, criteria.productSeries)) return false
  if (!matchesOptional(applicability.model, criteria.model)) return false
  if (!matchesOptional(applicability.frameSize, criteria.frameSize)) return false
  if (!matchesOptional(applicability.voltage, criteria.voltage)) return false
  if (!matchesOptional(applicability.explosionProofGrade, criteria.explosionProofGrade)) return false
  if (!matchesOptional(applicability.drawingNo, criteria.drawingNo)) return false
  const powerKw = parseNumber(criteria.powerKw)
  if (powerKw != null && applicability.powerKwMin != null && powerKw < applicability.powerKwMin) return false
  if (powerKw != null && applicability.powerKwMax != null && powerKw > applicability.powerKwMax) return false
  return true
}

function resolveReferencePackageKnowledgebaseIds(
  referencePackage: BomReferencePackage | undefined,
  warnings: string[]
) {
  if (!referencePackage) {
    return []
  }
  const knowledgebaseId = normalizeOptionalString(referencePackage.knowledgebaseId)
  if (!knowledgebaseId) {
    warnings.push(
      `Reference package '${referencePackage.packageCode ?? referencePackage.id ?? ''}' is not bound to a Knowledgebase. Knowledgebase fallback was skipped.`
    )
    return []
  }
  return [knowledgebaseId]
}

function buildReferenceSourceKnowledgebaseFilter(referencePackage: BomReferencePackage | undefined) {
  return {
    documentType: 'contract-reference-source',
    ...(referencePackage?.packageCode
      ? { packageCode: referencePackage.packageCode }
      : referencePackage?.id
        ? { packageId: referencePackage.id }
        : {})
  }
}

function serializeSelectedReferencePackage(referencePackage: BomReferencePackage) {
  return {
    id: referencePackage.id,
    packageId: referencePackage.id,
    packageCode: referencePackage.packageCode,
    version: referencePackage.version,
    name: referencePackage.name,
    customerId: referencePackage.customerId,
    customerName: referencePackage.customerName,
    projectNo: referencePackage.projectNo,
    projectName: referencePackage.projectName,
    endCustomer: referencePackage.endCustomer,
    status: referencePackage.status,
    active: referencePackage.active,
    knowledgebaseId: referencePackage.knowledgebaseId,
    boundProductProfileId: referencePackage.boundProductProfileId,
    boundProductProfileKey: referencePackage.boundProductProfileKey,
    boundProductProfileRootId: referencePackage.boundProductProfileRootId
  }
}

function toReferencePackageOption(referencePackage: BomReferencePackage): BomReferencePackageOption {
  return {
    id: referencePackage.id ?? '',
    packageCode: referencePackage.packageCode,
    version: referencePackage.version,
    name: referencePackage.name,
    customerName: referencePackage.customerName,
    projectNo: referencePackage.projectNo,
    projectName: referencePackage.projectName,
    endCustomer: referencePackage.endCustomer,
    status: referencePackage.status,
    active: referencePackage.active,
    knowledgebaseId: referencePackage.knowledgebaseId,
    boundProductProfileId: referencePackage.boundProductProfileId,
    boundProductProfileKey: referencePackage.boundProductProfileKey,
    boundProductProfileRootId: referencePackage.boundProductProfileRootId
  }
}

function hasReferencePackageSelectionCriteria(
  input: Pick<
    BomSearchReferenceRequirementsInput,
    'customerId' | 'customerName' | 'projectNo' | 'packageId' | 'packageCode' | 'packageVersion'
  >
) {
  return Boolean(
    normalizeOptionalString(input.customerId) ||
    normalizeOptionalString(input.customerName) ||
    normalizeOptionalString(input.projectNo)
  )
}

function referencePackageMatchesSelection(
  referencePackage: BomReferencePackage,
  input: Pick<BomSearchReferenceRequirementsInput, 'customerId' | 'customerName' | 'projectNo'>
) {
  if (!matchesOptional(referencePackage.customerId, input.customerId)) return false
  if (!matchesOptional(referencePackage.customerName, input.customerName)) return false
  if (!matchesOptional(referencePackage.projectNo, input.projectNo)) return false
  return true
}

function referencePackageMatchesContract(referencePackage: BomReferencePackage, contract: BomContractInfo) {
  const contractTokens = [contract.contractNo, contract.buyer, contract.projectName, contract.endCustomer]
    .map(normalizeOptionalString)
    .filter(Boolean)
  if (!contractTokens.length) {
    return false
  }
  const packageText = packageSearchText(referencePackage)
  return contractTokens.some((token) => textMatchesQuery(packageText, token))
}

function formatReferencePackageCandidate(referencePackage: BomReferencePackage) {
  return [
    referencePackage.packageCode,
    referencePackage.version,
    referencePackage.customerName,
    referencePackage.projectNo
  ]
    .filter(Boolean)
    .join('/')
}

function resolveEffectiveReferenceRetrievalMode(
  requestedMode: BomKnowledgebaseRetrievalMode | undefined,
  knowledgebaseIds: string[],
  graphStatuses: BomSearchReferenceRequirementsInput['knowledgebaseGraphStatuses'],
  warnings: string[]
) {
  if (!requestedMode || !knowledgebaseIds.length) {
    return undefined
  }
  if (requestedMode === 'vector') {
    return 'vector'
  }
  const selectedStates = knowledgebaseIds.map((id) => graphStatuses?.[id]).filter(Boolean)
  const graphReady =
    selectedStates.length === knowledgebaseIds.length &&
    selectedStates.length > 0 &&
    selectedStates.every((state) => state?.graphRagEnabled === true && state?.graphStatus === 'ready')
  if (graphReady) {
    return requestedMode
  }
  warnings.push(
    `knowledgebase retrieval mode '${requestedMode}' requires GraphRAG to be enabled and ready; vector retrieval was used.`
  )
  return 'vector'
}

function requirementSearchText(bundle: RequirementBundle) {
  return [
    bundle.requirement.requirementKey,
    bundle.requirement.title,
    bundle.requirement.category,
    bundle.requirement.subcategory,
    bundle.requirement.content,
    bundle.requirement.normalizedValue,
    bundle.sourceDocument?.fileName,
    bundle.sourceDocument?.role,
    ...bundle.evidence.map((item) => item.evidenceText),
    ...bundle.applicability.map(formatApplicability)
  ]
    .filter(Boolean)
    .join('\n')
}

function packageSearchText(referencePackage: BomReferencePackage) {
  return [
    referencePackage.packageCode,
    referencePackage.name,
    referencePackage.customerId,
    referencePackage.customerName,
    referencePackage.projectNo,
    referencePackage.projectName,
    referencePackage.endCustomer,
    referencePackage.version,
    referencePackage.description
  ]
    .filter(Boolean)
    .join('\n')
}

function serializeKnowledgebaseDocument(
  doc: KnowledgebaseDocument,
  index: number,
  recallLayer?: string
) {
  return {
    rank: index + 1,
    id: doc.id,
    pageContent: doc.pageContent,
    metadata: {
      ...(doc.metadata ?? {}),
      ...(recallLayer ? { recallLayer } : {})
    }
  }
}

function mergeKnowledgebaseDocuments(documents: Array<Record<string, unknown>>) {
  const seen = new Set<string>()
  const merged: Array<Record<string, unknown>> = []
  for (const document of documents) {
    const metadata = isPlainRecord(document['metadata']) ? document['metadata'] : {}
    const key = [
      normalizeOptionalString(document['id']),
      normalizeOptionalString(metadata['chunkId']),
      normalizeOptionalString(metadata['writeKey']),
      normalizeOptionalString(document['pageContent'])
    ]
      .filter(Boolean)
      .join('|')
    if (key && seen.has(key)) {
      continue
    }
    if (key) {
      seen.add(key)
    }
    merged.push({
      ...document,
      rank: merged.length + 1
    })
  }
  return merged
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function serializeComparison(comparison: BomContractReferenceComparison) {
  return {
    id: comparison.id,
    runId: comparison.runId,
    packageId: comparison.packageId,
    contractId: comparison.contractId,
    contractNo: comparison.contractNo,
    lineNo: comparison.lineNo,
    product: comparison.product,
    requirementId: comparison.requirementId,
    requirementKey: comparison.requirementKey,
    requirementTitle: comparison.requirementTitle,
    status: comparison.status,
    severity: comparison.severity,
    contractValue: comparison.contractValue,
    referenceValue: comparison.referenceValue,
    evidence: comparison.evidence,
    rationale: comparison.rationale,
    reviewStatus: comparison.reviewStatus,
    warnings: comparison.warnings,
    createdAt: comparison.createdAt,
    updatedAt: comparison.updatedAt
  }
}

function formatApplicability(item: BomReferenceApplicability) {
  return [
    item.customerName ?? item.customerId,
    item.projectNo,
    item.productSeries,
    item.model,
    item.frameSize,
    item.powerKwMin != null || item.powerKwMax != null
      ? `${item.powerKwMin ?? ''}-${item.powerKwMax ?? ''}kW`
      : undefined,
    item.voltage,
    item.explosionProofGrade,
    item.drawingNo,
    item.scopeText
  ]
    .filter(Boolean)
    .join(' / ')
}

function formatEvidence(item: BomReferenceEvidence) {
  return [item.sourceDocumentName, item.page ? `p.${item.page}` : undefined, item.evidenceText]
    .filter(Boolean)
    .join(' ')
}

function matchesOptional(referenceValue: string | undefined, targetValue: string | undefined) {
  if (!referenceValue || !targetValue) {
    return true
  }
  return normalizedIncludes(referenceValue, targetValue) || normalizedIncludes(targetValue, referenceValue)
}

function textMatchesQuery(text: string, query: string | undefined) {
  const normalizedQuery = normalizeOptionalString(query)
  if (!normalizedQuery) {
    return true
  }
  return normalizeForCompare(text).includes(normalizeForCompare(normalizedQuery))
}

function normalizedIncludes(text: string | undefined, search: string | undefined) {
  const normalizedText = normalizeForCompare(text)
  const normalizedSearch = normalizeForCompare(search)
  return Boolean(normalizedText && normalizedSearch && normalizedText.includes(normalizedSearch))
}

function normalizeForCompare(value: string | undefined) {
  return (value ?? '').toLowerCase().replace(/\s+/g, '')
}

function groupBy<T>(items: T[], getKey: (item: T) => string) {
  const groups = new Map<string, T[]>()
  items.forEach((item) => {
    const key = getKey(item)
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  })
  return groups
}

function uniqueTokens(values: Array<string | undefined | null>) {
  return Array.from(
    new Set(
      values
        .map((value) => normalizeOptionalString(value ?? undefined))
        .filter((value): value is string => Boolean(value))
    )
  )
}

function requireString(value: string | undefined | null, field: string) {
  const normalized = normalizeOptionalString(value ?? undefined)
  if (!normalized) {
    throw new BadRequestException(`${field} is required`)
  }
  return normalized
}

function inferReferencePackageCode(fileName: string) {
  const baseName = stripReferenceFileExtension(fileName)
  const projectMatch = baseName.match(/\b(?:[A-Z]{0,4}\d{2}[A-Z]\d{3,}|[A-Z]{2,}\d{2}[A-Z]\d{3,})\b/i)
  if (projectMatch?.[0]) {
    return projectMatch[0].toUpperCase()
  }
  const normalized = baseName
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return normalized || undefined
}

function stripReferenceFileExtension(fileName: string) {
  return fileName
    .replace(/\.(tar\.gz|tar\.bz2|tar\.xz)$/i, '')
    .replace(/\.[^.]+$/i, '')
    .trim()
}

function isArchiveFile(fileName: string, mimeType: string | undefined) {
  const lowerName = fileName.toLowerCase()
  const lowerMime = (mimeType ?? '').toLowerCase()
  return (
    /\.(zip|rar|7z|tar|tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz|txz)$/i.test(lowerName) ||
    /zip|rar|7z|x-7z|x-tar|gzip|compressed/.test(lowerMime)
  )
}

function normalizeOptionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function firstMetadataString(items: Array<Record<string, unknown>>, key: string) {
  for (const item of items) {
    const value = metadataString(item, key)
    if (value) {
      return value
    }
  }
  return undefined
}

function metadataString(metadata: Record<string, unknown> | undefined, key: string) {
  const value = metadata?.[key]
  if (typeof value === 'string' && value.trim()) {
    return value.trim()
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return undefined
}

function normalizeFiniteInteger(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined
}

function parseSize(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value)
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function normalizeFiniteNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function groupSourceDocumentsByKnowledgebase(sourceDocuments: BomReferenceSourceDocument[]) {
  const groups = new Map<string, BomReferenceSourceDocument[]>()
  for (const sourceDocument of sourceDocuments) {
    if (!normalizeOptionalString(sourceDocument.knowledgeDocumentId)) {
      continue
    }
    const knowledgebaseId = normalizeOptionalString(sourceDocument.knowledgebaseId) ?? ''
    groups.set(knowledgebaseId, [...(groups.get(knowledgebaseId) ?? []), sourceDocument])
  }
  return groups
}

function buildKnowledgeDocumentStatusSnapshot(
  document: KnowledgebaseDocumentRecord | undefined,
  syncedAt: Date,
  fallbackStatus?: string
): Partial<BomReferenceSourceDocument> {
  const status = normalizeOptionalString(document?.status) ?? normalizeOptionalString(fallbackStatus) ?? 'missing'
  const snapshot: Partial<BomReferenceSourceDocument> = {
    parseStatus: mapKnowledgeDocumentParseStatus(status),
    kbStatus: status,
    kbProgress: normalizeFiniteNumber(document?.progress),
    kbProcessMsg:
      normalizeOptionalString(document?.processMsg) ??
      (status === 'missing' ? 'Knowledgebase document was not found during status sync.' : undefined),
    kbSyncedAt: syncedAt
  }
  const knowledgebaseId = normalizeOptionalString(document?.knowledgebaseId)
  if (knowledgebaseId) {
    snapshot.knowledgebaseId = knowledgebaseId
  }
  return snapshot
}

function hasSourceDocumentStatusChanged(
  before: BomReferenceSourceDocument | undefined,
  after: BomReferenceSourceDocument | undefined
) {
  if (!before || !after) {
    return false
  }
  return (
    before.parseStatus !== after.parseStatus ||
    before.kbStatus !== after.kbStatus ||
    before.kbProgress !== after.kbProgress ||
    before.kbProcessMsg !== after.kbProcessMsg
  )
}

function mapKnowledgeDocumentParseStatus(status: string | undefined): BomReferenceSourceDocumentParseStatus {
  const normalized = normalizeOptionalString(status)?.toLowerCase()
  if (!normalized) {
    return 'pending'
  }
  if (normalized === 'not_linked') {
    return 'not_linked'
  }
  if (normalized === 'finish' || normalized === 'embedded') {
    return 'parsed'
  }
  if (normalized === 'error' || normalized === 'failed') {
    return 'failed'
  }
  if (normalized === 'cancel' || normalized === 'cancelled' || normalized === 'canceled') {
    return 'cancelled'
  }
  if (normalized === 'missing' || normalized === 'not_found' || normalized === 'not-found') {
    return 'missing'
  }
  if (
    normalized === 'running' ||
    normalized === 'transformed' ||
    normalized === 'splitted' ||
    normalized === 'understood' ||
    normalized === 'embedding' ||
    normalized === 'processing'
  ) {
    return 'processing'
  }
  return 'pending'
}

function normalizeScore(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined
}

function clampInteger(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

function parseNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value !== 'string') {
    return undefined
  }
  const match = value.match(/-?\d+(?:\.\d+)?/)
  if (!match) {
    return undefined
  }
  const parsed = Number(match[0])
  return Number.isFinite(parsed) ? parsed : undefined
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
