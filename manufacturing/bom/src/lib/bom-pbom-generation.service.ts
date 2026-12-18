import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  BomContractDocument,
  BomContractProductAttribute,
  BomContractProductMatch,
  BomContractReferenceComparison,
  BomContractTechnicalDifferenceEntity,
  BomDocumentIntakeConfig,
  BomGeneratedPbom,
  BomMaterialItem,
  BomProductProfile,
  BomReferenceApplicability,
  BomReferenceEvidence,
  BomReferencePackage,
  BomReferenceRequirement,
  BomReferenceSourceDocument
} from './entities'
import type {
  BomContractInfo,
  BomContractProductLine,
  BomDocumentScope,
  BomGeneratedPbomInfo,
  BomGeneratedPbomProductSnapshot,
  BomGeneratedPbomSnapshot,
  BomMatchDifference,
  BomReferenceCandidate,
  GenerateContractPbomInput
} from './types'

type ProcessStageStatus = 'done' | 'active' | 'blocked' | 'pending'
type ProcessTone = 'green' | 'blue' | 'orange' | 'red' | 'gray'
type ProcessStageKey = 'profile' | 'agreement' | 'contract' | 'recall' | 'difference' | 'approval'

type ProcessStage = {
  key: ProcessStageKey
  title: string
  status: ProcessStageStatus
  summary: string
  detail?: string
  count?: number
  warnings?: string[]
}

type ProcessBlocker = {
  stage: ProcessStageKey
  message: string
  lineNo?: string
  entity?: string
  relation?: string
}

type ProcessMetricValue = number | string | undefined

type ProcessMetrics = {
  sourceDocumentCount: number
  productCount: number
  pendingTechnicalDifferenceCount: number
  pendingReferenceComparisonCount: number
  matchCount: number
  acceptedMatchCount: number
  generatedPbomCount: number
  activeProfileCount: number
  referenceRequirementCount: number
  candidateCount: number
  [key: string]: ProcessMetricValue
}

type ProcessEntityCard = {
  id: string
  stage: ProcessStageKey
  entity: string
  title: string
  subtitle?: string
  status?: string
  statusLabel?: string
  tone?: ProcessTone
  count?: number
  lineNo?: string
  selected?: boolean
  fields?: Array<{ label: string; value: string }>
  badges?: string[]
  warnings?: string[]
  contractId?: string
  contractNo?: string
  runId?: string
  matchId?: string
  candidateKey?: string
  candidateRank?: number
  rootId?: string
}

type ProcessEdge = {
  id: string
  from: string
  to: string
  label: string
  tooltip?: string
  tone?: ProcessTone
}

type ProcessReferenceContext = {
  package: BomReferencePackage | null
  sourceDocuments: BomReferenceSourceDocument[]
  requirements: BomReferenceRequirement[]
  evidences: BomReferenceEvidence[]
  applicability: BomReferenceApplicability[]
}

type ProcessContext = ProcessReferenceContext & {
  profiles: BomProductProfile[]
  profileRootIds: string[]
  profileBindingSource: 'reference_package' | 'reference_package_unbound' | 'match_root' | 'scope'
  configs: BomDocumentIntakeConfig[]
  attributes: BomContractProductAttribute[]
  technicalDifferences: BomContractTechnicalDifferenceEntity[]
  referenceComparisons: BomContractReferenceComparison[]
}

type ProductProfileOption = {
  id?: string
  label: string
  title?: string
  profileKey?: string
  rootId?: string
  itemNumber?: string
  version?: string
  productCode?: string
  profileSource?: string
  status?: string
  summary?: string
  basicProfileText?: string
  relationProfileText?: string
  tableProfileText?: string
  modelRationale?: string
  fields?: unknown
  basicAttributes?: unknown[]
  protocolFeatures?: string[]
  componentRows?: unknown[]
  componentFacts?: unknown[]
  componentHierarchy?: unknown
  evidence?: string[]
  confidence?: number
  updatedAt?: Date
  profiledAt?: Date
}

@Injectable()
export class BomPbomGenerationService {
  constructor(
    @InjectRepository(BomContractDocument)
    private readonly contractRepository: Repository<BomContractDocument>,
    @InjectRepository(BomContractProductMatch)
    private readonly matchRepository: Repository<BomContractProductMatch>,
    @InjectRepository(BomMaterialItem)
    private readonly materialRepository: Repository<BomMaterialItem>,
    @InjectRepository(BomGeneratedPbom)
    private readonly generatedPbomRepository: Repository<BomGeneratedPbom>,
    @InjectRepository(BomProductProfile)
    private readonly productProfileRepository: Repository<BomProductProfile>,
    @InjectRepository(BomDocumentIntakeConfig)
    private readonly configRepository: Repository<BomDocumentIntakeConfig>,
    @InjectRepository(BomReferencePackage)
    private readonly referencePackageRepository: Repository<BomReferencePackage>,
    @InjectRepository(BomReferenceSourceDocument)
    private readonly referenceSourceDocumentRepository: Repository<BomReferenceSourceDocument>,
    @InjectRepository(BomReferenceRequirement)
    private readonly referenceRequirementRepository: Repository<BomReferenceRequirement>,
    @InjectRepository(BomReferenceEvidence)
    private readonly referenceEvidenceRepository: Repository<BomReferenceEvidence>,
    @InjectRepository(BomReferenceApplicability)
    private readonly referenceApplicabilityRepository: Repository<BomReferenceApplicability>,
    @InjectRepository(BomContractProductAttribute)
    private readonly contractProductAttributeRepository: Repository<BomContractProductAttribute>,
    @InjectRepository(BomContractTechnicalDifferenceEntity)
    private readonly technicalDifferenceRepository: Repository<BomContractTechnicalDifferenceEntity>,
    @InjectRepository(BomContractReferenceComparison)
    private readonly referenceComparisonRepository: Repository<BomContractReferenceComparison>
  ) {}

  async getProcessViewData(scope: BomDocumentScope, input: GenerateContractPbomInput = {}) {
    const contractOptions = await this.findRecentContractOptions(scope, 50)
    const contract = await this.findOptionalContract(scope, input, contractOptions[0]?.id)
    if (!contract?.id || !contract.contractNo) {
      const context = emptyProcessContext()
      const blockers: ProcessBlocker[] = [
        {
          stage: 'contract',
          message: '暂无已解析合同。'
        }
      ]
      const stages = buildProcessStages(null, [], blockers, undefined, [], context)
      return {
        items: stages,
        stages,
        entityCards: [],
        edges: [],
        blockers,
        metrics: emptyMetrics(),
        generatedPbom: null,
        total: stages.length,
        summary: {
          mode: 'process',
          status: 'empty',
          canGenerate: false,
          blockers,
          metrics: emptyMetrics()
        },
        meta: {
          contractOptions,
          entityCards: [],
          edges: [],
          productProfileOptions: await this.findProductProfileOptions(scope)
        }
      }
    }

    const runId = await this.resolveRunId(scope, contract.contractNo, input.runId)
    const matches = runId ? await this.findRunMatches(scope, contract.contractNo, runId) : []
    const latestGeneratedPbom = await this.findLatestGeneratedPbom(scope, {
      contractId: contract.id,
      contractNo: contract.contractNo,
      runId
    })
    const generatedPboms = await this.findGeneratedPboms(scope, contract.id, contract.contractNo)
    const context = await this.loadProcessContext(scope, contract, matches)
    const productProfileOptions = await this.findProductProfileOptions(scope)
    const blockers = buildGenerationBlockers(contract, matches, runId, context)
    const metrics = buildMetrics(contract, matches, generatedPboms.length, context)
    const stages = buildProcessStages(contract, matches, blockers, latestGeneratedPbom, generatedPboms, context)
    const entityCards = buildProcessEntityCards(contract, matches, runId, latestGeneratedPbom, context, blockers)
    const edges = buildProcessEdges(contract, matches, runId, latestGeneratedPbom, context, entityCards)
    const generatedPbom = latestGeneratedPbom ? serializeGeneratedPbom(latestGeneratedPbom) : null

    return {
      items: stages,
      stages,
      entityCards,
      edges,
      blockers,
      metrics,
      generatedPbom,
      total: stages.length,
      summary: {
        mode: 'process',
        status: latestGeneratedPbom ? 'generated' : blockers.length ? 'blocked' : 'ready',
        contractId: contract.id,
        contractNo: contract.contractNo,
        runId,
        canGenerate: blockers.length === 0,
        blockers,
        metrics
      },
      meta: {
        contractOptions,
        selectedContract: toContractOption(contract),
        matches: matches.map(serializeProcessMatch),
        entityCards,
        edges,
        generatedPbom,
        generatedPboms: generatedPboms.map(serializeGeneratedPbom),
        referencePackage: context.package ? serializeReferencePackage(context.package) : null,
        productProfileOptions,
        productProfileBinding: buildProductProfileBinding(context)
      }
    }
  }

  async bindReferencePackageProductProfile(
    scope: BomDocumentScope,
    input: {
      packageId?: string
      productProfileId?: string
      profileKey?: string
      rootId?: string
    }
  ) {
    const packageId = normalizeRequiredString(input.packageId, 'packageId is required')
    const productProfile = await this.findRequiredProductProfile(scope, input)
    const referencePackage = await this.referencePackageRepository.findOne({
      where: {
        ...this.referenceScopeWhere(scope),
        id: packageId
      }
    })
    if (!referencePackage) {
      throw new NotFoundException(`Reference package '${packageId}' was not found`)
    }
    const saved = await this.referencePackageRepository.save({
      ...referencePackage,
      boundProductProfileId: productProfile.id,
      boundProductProfileKey: productProfile.profileKey,
      boundProductProfileRootId: productProfile.rootId
    })
    return {
      referencePackage: serializeReferencePackage(saved),
      productProfile: serializeProductProfileOption(productProfile)
    }
  }

  async generateContractPbom(
    scope: BomDocumentScope,
    input: GenerateContractPbomInput
  ): Promise<BomGeneratedPbomInfo> {
    const contract = await this.findRequiredContract(scope, input)
    if (!contract.id || !contract.contractNo) {
      throw new NotFoundException('Contract was not found')
    }
    if (contract.status !== 'parsed') {
      throw new BadRequestException(`Contract '${contract.contractNo}' is not finalized for PBOM generation`)
    }
    const products = contract.products ?? []
    if (!products.length) {
      throw new BadRequestException(`Contract '${contract.contractNo}' has no product rows`)
    }

    const runId = await this.resolveRunId(scope, contract.contractNo, input.runId)
    if (!runId) {
      throw new BadRequestException(`Contract '${contract.contractNo}' has no PBOM matching run`)
    }

    const existing = input.force
      ? null
      : await this.findLatestGeneratedPbom(scope, {
          contractId: contract.id,
          contractNo: contract.contractNo,
          runId
        })
    if (existing) {
      return serializeGeneratedPbom(existing)
    }

    const matches = await this.findRunMatches(scope, contract.contractNo, runId)
    const context = await this.loadProcessContext(scope, contract)
    const blockers = buildGenerationBlockers(contract, matches, runId, context)
    if (blockers.length) {
      throw new BadRequestException(blockers.map((item) => item.message).join('\n'))
    }

    const productSnapshots = await this.buildProductSnapshots(scope, products, matches)
    const warnings = buildGenerationWarnings(productSnapshots)
    const generatedAt = new Date()
    const snapshot: BomGeneratedPbomSnapshot = {
      schemaVersion: 1,
      generatedAt: generatedAt.toISOString(),
      contract: toContractInfo(contract),
      sourceRunId: runId,
      products: productSnapshots,
      statistics: {
        productCount: productSnapshots.length,
        bomRootCount: new Set(productSnapshots.map((item) => item.selectedRootId)).size,
        sourceMatchCount: matches.length
      },
      warnings
    }
    const entity = this.generatedPbomRepository.create({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      createdById: scope.userId ?? undefined,
      assistantId: scope.assistantId ?? undefined,
      conversationId: scope.conversationId ?? undefined,
      contractId: contract.id,
      contractNo: contract.contractNo,
      sourceRunId: runId,
      pbomNo: buildPbomNo(contract.contractNo, generatedAt),
      status: 'generated',
      snapshot,
      sourceMatchIds: matches.map((item) => item.id).filter((id): id is string => Boolean(id)),
      warnings,
      generatedAt
    })
    const saved = await this.generatedPbomRepository.save(entity)
    return serializeGeneratedPbom(saved)
  }

  private async buildProductSnapshots(
    scope: BomDocumentScope,
    products: BomContractProductLine[],
    matches: BomContractProductMatch[]
  ): Promise<BomGeneratedPbomProductSnapshot[]> {
    const matchesByLine = new Map(matches.map((match) => [normalizeLineNo(match.lineNo), match]))
    const rootIds = uniqueStrings(
      products.map((product) => {
        const match = matchesByLine.get(normalizeLineNo(product.lineNo))
        return resolveSelectedRootId(match)
      })
    )
    const materialItemsByRootId = new Map<string, BomMaterialItem[]>()
    await Promise.all(
      rootIds.map(async (rootId) => {
        const items = await this.materialRepository.find({
          where: {
            ...this.materialScopeWhere(scope),
            rootId
          },
          order: {
            structureLevel: 'ASC',
            sortIndex: 'ASC',
            itemNumber: 'ASC'
          }
        })
        if (!items.length) {
          throw new BadRequestException(`Accepted PBOM root '${rootId}' no longer exists in imported BOM data`)
        }
        materialItemsByRootId.set(rootId, items)
      })
    )

    return products.map((product) => {
      const lineNo = normalizeLineNo(product.lineNo)
      const match = matchesByLine.get(lineNo)
      if (!match?.id) {
        throw new BadRequestException(`Contract line '${lineNo}' has no accepted PBOM match`)
      }
      const selectedRootId = resolveSelectedRootId(match)
      if (!selectedRootId) {
        throw new BadRequestException(`Contract line '${lineNo}' accepted match does not have a local PBOM root`)
      }
      const bomItems = materialItemsByRootId.get(selectedRootId) ?? []
      const selectedCandidate = resolveSelectedCandidate(match)
      const rootItem = bomItems.find((item) => item.id === selectedRootId || item.parentId == null) ?? bomItems[0]
      return {
        lineNo,
        product,
        sourceMatchId: match.id,
        selectedRootId,
        selectedCandidateKey: match.selectedCandidateKey ?? match.recommendedCandidateKey,
        selectedCandidate,
        bomRoot: rootItem ? serializeMaterialItem(rootItem) : undefined,
        bomItems: bomItems.map(serializeMaterialItem),
        differences: match.differences
      }
    })
  }

  private async loadProcessContext(
    scope: BomDocumentScope,
    contract: BomContractDocument,
    matches: BomContractProductMatch[] = []
  ): Promise<ProcessContext> {
    const matchProfileRootIds = collectProfileRootIds(matches)
    const [configs, reference, attributes, technicalDifferences, referenceComparisons] = await Promise.all([
      this.findConfigRows(scope),
      this.findReferenceContext(scope, contract),
      this.findContractProductAttributes(scope, contract),
      this.findTechnicalDifferences(scope, contract),
      this.findReferenceComparisons(scope, contract)
    ])
    const profileContext = await this.findProductProfiles(scope, {
      referencePackage: reference.package,
      matchRootIds: matchProfileRootIds,
      scopedByMatches: matches.length > 0
    })
    return {
      profiles: profileContext.profiles,
      profileRootIds: profileContext.profileRootIds,
      profileBindingSource: profileContext.profileBindingSource,
      configs,
      ...reference,
      attributes,
      technicalDifferences,
      referenceComparisons
    }
  }

  private async findProductProfiles(
    scope: BomDocumentScope,
    input: {
      referencePackage?: BomReferencePackage | null
      matchRootIds?: string[]
      scopedByMatches?: boolean
    } = {}
  ) {
    const referencePackage = input.referencePackage ?? null
    if (hasBoundProductProfile(referencePackage)) {
      const profiles = await this.findReferencePackageBoundProfiles(scope, referencePackage)
      return {
        profiles,
        profileRootIds: uniqueStrings([referencePackage?.boundProductProfileRootId, ...profiles.map((item) => item.rootId)]),
        profileBindingSource: 'reference_package' as const
      }
    }
    if (referencePackage) {
      return {
        profiles: [],
        profileRootIds: [],
        profileBindingSource: 'reference_package_unbound' as const
      }
    }

    const rootIds = input.matchRootIds ?? []
    const scopedByMatches = input.scopedByMatches === true
    if (scopedByMatches && !rootIds.length) {
      return {
        profiles: [],
        profileRootIds: [],
        profileBindingSource: 'match_root' as const
      }
    }
    const profiles = await this.productProfileRepository.find({
      where: {
        ...this.profileScopeWhere(scope),
        ...(rootIds.length ? { rootId: In(rootIds) } : {})
      },
      order: {
        updatedAt: 'DESC'
      },
      take: 50
    })
    return {
      profiles,
      profileRootIds: rootIds.length ? rootIds : uniqueStrings(profiles.map((item) => item.rootId)),
      profileBindingSource: rootIds.length ? ('match_root' as const) : ('scope' as const)
    }
  }

  private async findReferencePackageBoundProfiles(scope: BomDocumentScope, referencePackage: BomReferencePackage | null) {
    if (!referencePackage) {
      return []
    }
    const bindingScope = this.profileBindingScopeWhere(scope)
    if (referencePackage.boundProductProfileId) {
      const profile = await this.productProfileRepository.findOne({
        where: {
          ...bindingScope,
          id: referencePackage.boundProductProfileId
        },
        order: {
          updatedAt: 'DESC'
        }
      })
      if (profile) {
        return [profile]
      }
    }
    const selectors = [
      referencePackage.boundProductProfileKey ? { profileKey: referencePackage.boundProductProfileKey } : null,
      referencePackage.boundProductProfileRootId ? { rootId: referencePackage.boundProductProfileRootId } : null
    ].filter(
      (selector): selector is { profileKey: string } | { rootId: string } => selector !== null
    )
    const profiles = await Promise.all(
      selectors.map((selector) =>
        this.productProfileRepository.findOne({
          where: {
            ...bindingScope,
            ...selector
          },
          order: {
            updatedAt: 'DESC'
          }
        })
      )
    )
    return uniqueProfiles(profiles.filter((item): item is BomProductProfile => Boolean(item)))
  }

  async findProductProfileOptions(scope: BomDocumentScope): Promise<ProductProfileOption[]> {
    const profiles = await this.productProfileRepository.find({
      where: this.profileScopeWhere(scope),
      order: {
        updatedAt: 'DESC'
      },
      take: 100
    })
    return profiles
      .filter((profile) => profile.status !== 'archived')
      .map(serializeProductProfileOption)
  }

  private async findRequiredProductProfile(
    scope: BomDocumentScope,
    input: {
      productProfileId?: string
      profileKey?: string
      rootId?: string
    }
  ) {
    const productProfileId = normalizeOptionalString(input.productProfileId)
    const profileKey = normalizeOptionalString(input.profileKey)
    const rootId = normalizeOptionalString(input.rootId)
    const selector = productProfileId
      ? { id: productProfileId }
      : profileKey
        ? { profileKey }
        : rootId
          ? { rootId }
          : null
    if (!selector) {
      throw new BadRequestException('productProfileId, profileKey or rootId is required')
    }
    const productProfile = await this.productProfileRepository.findOne({
      where: {
        ...this.profileScopeWhere(scope),
        ...selector
      },
      order: {
        updatedAt: 'DESC'
      }
    })
    if (!productProfile) {
      throw new NotFoundException('BOM product profile was not found')
    }
    return productProfile
  }

  private async findConfigRows(scope: BomDocumentScope) {
    return this.configRepository.find({
      where: this.configScopeWhere(scope),
      order: {
        updatedAt: 'DESC'
      },
      take: 10
    })
  }

  private async findReferenceContext(
    scope: BomDocumentScope,
    contract: BomContractDocument
  ): Promise<ProcessReferenceContext> {
    const packageId = contract.referencePackageId
    if (!packageId) {
      return emptyReferenceContext()
    }
    const referenceScope = this.referenceScopeWhere(scope)
    const [referencePackage, sourceDocuments, requirements, evidences, applicability] = await Promise.all([
      this.referencePackageRepository.findOne({
        where: {
          ...referenceScope,
          id: packageId
        }
      }),
      this.referenceSourceDocumentRepository.find({
        where: {
          ...referenceScope,
          packageId
        },
        order: {
          role: 'ASC',
          fileName: 'ASC'
        },
        take: 100
      }),
      this.referenceRequirementRepository.find({
        where: {
          ...referenceScope,
          packageId
        },
        order: {
          requirementKey: 'ASC'
        },
        take: 500
      }),
      this.referenceEvidenceRepository.find({
        where: {
          ...referenceScope,
          packageId
        },
        take: 500
      }),
      this.referenceApplicabilityRepository.find({
        where: {
          ...referenceScope,
          packageId
        },
        take: 500
      })
    ])
    return {
      package: referencePackage,
      sourceDocuments,
      requirements,
      evidences,
      applicability
    }
  }

  private async findContractProductAttributes(scope: BomDocumentScope, contract: BomContractDocument) {
    if (!contract.id) {
      return []
    }
    return this.contractProductAttributeRepository.find({
      where: {
        ...this.contractScopedWhere(scope),
        contractId: contract.id
      },
      order: {
        lineNo: 'ASC',
        attributeKey: 'ASC'
      },
      take: 500
    })
  }

  private async findTechnicalDifferences(scope: BomDocumentScope, contract: BomContractDocument) {
    if (!contract.id) {
      return []
    }
    return this.technicalDifferenceRepository.find({
      where: {
        ...this.contractScopedWhere(scope),
        contractId: contract.id
      },
      order: {
        lineNo: 'ASC',
        attributeKey: 'ASC'
      },
      take: 500
    })
  }

  private async findReferenceComparisons(scope: BomDocumentScope, contract: BomContractDocument) {
    if (!contract.id) {
      return []
    }
    return this.referenceComparisonRepository.find({
      where: {
        ...this.contractScopedWhere(scope),
        contractId: contract.id
      },
      order: {
        lineNo: 'ASC',
        createdAt: 'ASC'
      },
      take: 500
    })
  }

  private async findRecentContractOptions(scope: BomDocumentScope, limit: number) {
    const contracts = await this.contractRepository.find({
      where: {
        ...this.contractScopeWhere(scope),
        status: 'parsed'
      },
      order: {
        updatedAt: 'DESC'
      },
      take: limit
    })
    return contracts.filter((item) => item.id && item.contractNo).map(toContractOption)
  }

  private async findOptionalContract(
    scope: BomDocumentScope,
    input: GenerateContractPbomInput,
    fallbackContractId?: string
  ) {
    if (!input.contractId && !input.contractNo && !fallbackContractId) {
      return null
    }
    return this.findContract(scope, {
      contractId: input.contractId ?? fallbackContractId,
      contractNo: input.contractNo
    })
  }

  private async findRequiredContract(scope: BomDocumentScope, input: GenerateContractPbomInput) {
    const contract = await this.findContract(scope, input)
    if (!contract) {
      throw new NotFoundException('Contract was not found')
    }
    return contract
  }

  private async findContract(scope: BomDocumentScope, input: GenerateContractPbomInput) {
    return input.contractId
      ? this.contractRepository.findOne({
          where: {
            id: input.contractId,
            ...this.contractScopeWhere(scope)
          }
        })
      : input.contractNo
        ? this.contractRepository.findOne({
            where: {
              ...this.contractScopeWhere(scope),
              contractNo: input.contractNo
            },
            order: {
              updatedAt: 'DESC'
            }
          })
        : null
  }

  private async resolveRunId(scope: BomDocumentScope, contractNo: string, requestedRunId?: string) {
    if (requestedRunId?.trim()) {
      return requestedRunId.trim()
    }
    const latestMatch = await this.matchRepository.findOne({
      where: {
        ...this.matchScopeWhere(scope),
        contractNo
      },
      order: {
        createdAt: 'DESC'
      }
    })
    return latestMatch?.runId
  }

  private async findRunMatches(scope: BomDocumentScope, contractNo: string, runId: string) {
    const matches = await this.matchRepository.find({
      where: {
        ...this.matchScopeWhere(scope),
        contractNo,
        runId
      },
      order: {
        lineNo: 'ASC',
        createdAt: 'ASC'
      },
      take: 500
    })
    return matches.sort(compareLineNo)
  }

  private async findGeneratedPboms(scope: BomDocumentScope, contractId: string, contractNo: string) {
    return this.generatedPbomRepository.find({
      where: {
        ...this.generatedScopeWhere(scope),
        contractId,
        contractNo
      },
      order: {
        generatedAt: 'DESC'
      },
      take: 20
    })
  }

  private async findLatestGeneratedPbom(
    scope: BomDocumentScope,
    input: { contractId: string; contractNo: string; runId?: string }
  ) {
    return this.generatedPbomRepository.findOne({
      where: {
        ...this.generatedScopeWhere(scope),
        contractId: input.contractId,
        contractNo: input.contractNo,
        ...(input.runId ? { sourceRunId: input.runId } : {})
      },
      order: {
        generatedAt: 'DESC'
      }
    })
  }

  private contractScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private contractScopedWhere(scope: BomDocumentScope) {
    return this.contractScopeWhere(scope)
  }

  private matchScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private materialScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private generatedScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private profileScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private profileBindingScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private configScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }

  private referenceScopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }
}

function buildGenerationBlockers(
  contract: BomContractDocument,
  matches: BomContractProductMatch[],
  runId: string | undefined,
  context: ProcessContext
): ProcessBlocker[] {
  const blockers: ProcessBlocker[] = []
  if (!contract.referencePackageId) {
    blockers.push({
      stage: 'agreement',
      entity: 'BomContractDocument',
      relation: 'BomContractDocument.referencePackageId -> BomReferencePackage.id',
      message: '合同未绑定资料库技术协议包，无法完成审批创建。'
    })
  } else if (!context.package) {
    blockers.push({
      stage: 'agreement',
      entity: 'BomReferencePackage',
      relation: `packageId=${contract.referencePackageId}`,
      message: `合同绑定的技术协议包 ${contract.referencePackageId} 不存在或不在当前范围内。`
    })
  } else if (!isReferencePackageActive(context.package)) {
    blockers.push({
      stage: 'agreement',
      entity: 'BomReferencePackage',
      relation: `packageId=${context.package.id ?? contract.referencePackageId}`,
      message: `技术协议包 ${context.package.packageCode ?? context.package.id ?? ''} 尚未 active。`
    })
  }

  if (contract.status !== 'parsed') {
    blockers.push({
      stage: 'contract',
      entity: 'BomContractDocument',
      relation: `contractId=${contract.id ?? '-'}`,
      message: `合同 ${contract.contractNo ?? ''} 尚未完成解析。`
    })
  }
  const products = contract.products ?? []
  if (!products.length) {
    blockers.push({
      stage: 'contract',
      entity: 'BomContractDocument.products',
      relation: `contractId=${contract.id ?? '-'}`,
      message: '合同没有成品行，无法生成 PBOM。'
    })
  }

  const unresolvedDifferences = collectUnresolvedTechnicalDifferences(contract, context)
  unresolvedDifferences.slice(0, 20).forEach((item) => {
    blockers.push({
      stage: 'difference',
      entity: item.entity,
      lineNo: item.lineNo,
      relation: item.relation,
      message: item.message
    })
  })
  const unresolvedComparisons = context.referenceComparisons.filter((item) =>
    isUnresolvedReviewStatus(item.reviewStatus)
  )
  unresolvedComparisons.slice(0, 20).forEach((item) => {
    const lineNo = normalizeLineNo(item.lineNo)
    blockers.push({
      stage: 'difference',
      entity: 'BomContractReferenceComparison',
      lineNo,
      relation: `requirementId=${item.requirementId ?? '-'} -> BomReferenceRequirement.id`,
      message: `第 ${lineNo || '-'} 行协议对比 ${item.requirementKey ?? item.requirementTitle ?? item.id ?? ''} 尚未处理。`
    })
  })

  if (!runId) {
    blockers.push({
      stage: 'recall',
      entity: 'BomContractProductMatch',
      relation: `contractNo=${contract.contractNo ?? '-'}`,
      message: '合同还没有 PBOM 匹配运行结果。'
    })
    return blockers
  }

  const matchesByLine = new Map(matches.map((match) => [normalizeLineNo(match.lineNo), match]))
  products.forEach((product, index) => {
    const lineNo = normalizeLineNo(product.lineNo) || String(index + 1)
    const match = matchesByLine.get(lineNo)
    if (!match) {
      blockers.push({
        stage: 'recall',
        entity: 'BomContractProductMatch',
        lineNo,
        relation: `contractId=${contract.id ?? '-'} + lineNo=${lineNo}`,
        message: `第 ${lineNo} 行没有 PBOM 匹配结果。`
      })
      return
    }
    if (!(match.candidates ?? []).length) {
      blockers.push({
        stage: 'recall',
        entity: 'BomContractProductMatch.candidates',
        lineNo,
        relation: `runId=${runId} + lineNo=${lineNo}`,
        message: `第 ${lineNo} 行没有候选 PBOM。`
      })
      return
    }
    if (match.reviewStatus !== 'accepted') {
      blockers.push({
        stage: 'difference',
        entity: 'BomContractProductMatch',
        lineNo,
        relation: `runId=${runId} + lineNo=${lineNo}`,
        message: `第 ${lineNo} 行候选 PBOM 尚未人工采纳。`
      })
      return
    }
    const selectedCandidate = resolveSelectedCandidate(match)
    const selectedRootId = resolveSelectedRootId(match)
    if (!selectedRootId && selectedCandidate?.externalRootId) {
      blockers.push({
        stage: 'approval',
        entity: 'BomContractProductMatch.candidates',
        lineNo,
        relation: `candidateKey=${selectedCandidate.candidateKey}`,
        message: `第 ${lineNo} 行采纳的是外部候选，暂不能生成插件内 PBOM 快照。`
      })
      return
    }
    if (!selectedRootId) {
      blockers.push({
        stage: 'approval',
        entity: 'BomContractProductMatch',
        lineNo,
        relation: `sourceMatchId=${match.id ?? '-'}`,
        message: `第 ${lineNo} 行采纳结果缺少本地 PBOM rootId。`
      })
    }
  })
  return blockers
}

function buildGenerationWarnings(productSnapshots: BomGeneratedPbomProductSnapshot[]) {
  const warnings: string[] = []
  productSnapshots.forEach((item) => {
    const missingCount =
      (item.differences?.protocolFeatures?.missing?.length ?? 0) +
      (item.differences?.bomComponents?.missing?.length ?? 0)
    const conflictCount =
      (item.differences?.protocolFeatures?.conflicts?.length ?? 0) +
      (item.differences?.bomComponents?.conflicts?.length ?? 0)
    if (missingCount || conflictCount) {
      warnings.push(`第 ${item.lineNo} 行仍有 ${missingCount} 个缺失项、${conflictCount} 个冲突项。`)
    }
  })
  return warnings
}

function buildProcessStages(
  contract: BomContractDocument | null,
  matches: BomContractProductMatch[],
  blockers: ProcessBlocker[],
  latestGeneratedPbom: BomGeneratedPbom | null | undefined,
  generatedPboms: BomGeneratedPbom[],
  context: ProcessContext
): ProcessStage[] {
  const products = contract?.products ?? []
  const activeProfileCount = activeProfiles(context.profiles).length
  const profileCount = context.profiles.length
  const configReady = context.configs.length > 0
  const hasPackageProfileBinding = context.profileBindingSource === 'reference_package'
  const packageNeedsProfileBinding = context.profileBindingSource === 'reference_package_unbound'
  const acceptedCount = matches.filter((item) => item.reviewStatus === 'accepted').length
  const candidateCount = matches.reduce((count, item) => count + (item.candidates?.length ?? 0), 0)
  const unresolvedCount = collectUnresolvedTechnicalDifferences(contract, context).length
  const unresolvedComparisonCount = context.referenceComparisons.filter((item) =>
    isUnresolvedReviewStatus(item.reviewStatus)
  ).length
  const hasBlocker = (stage: ProcessStageKey) => blockers.some((item) => item.stage === stage)
  return [
    {
      key: 'profile',
      title: '属性定义',
      status:
        activeProfileCount || configReady
          ? 'done'
          : profileCount || hasPackageProfileBinding || packageNeedsProfileBinding || context.profileRootIds.length
            ? 'active'
            : 'pending',
      summary:
        activeProfileCount || configReady
          ? `${activeProfileCount} 个可用画像，${context.configs.length} 条配置`
          : profileCount
            ? `${profileCount} 个画像待确认，关联 ${context.profileRootIds.length} 个 rootId`
            : hasPackageProfileBinding
              ? '协议包已绑定画像，但当前范围未命中画像记录'
            : packageNeedsProfileBinding
              ? '协议包已绑定合同，但未指定 BOM 画像'
            : context.profileRootIds.length
              ? `已关联 ${context.profileRootIds.length} 个候选 rootId，等待画像生成/确认`
              : '等待产品画像或匹配配置',
      count: activeProfileCount || profileCount || context.configs.length
    },
    {
      key: 'agreement',
      title: '协议提取',
      status: !contract ? 'pending' : hasBlocker('agreement') ? 'blocked' : context.package ? 'done' : 'active',
      summary: context.package
        ? `${context.package.packageCode ?? context.package.name ?? '技术协议包'} / ${context.requirements.length} 条要求`
        : '等待绑定资料库技术协议包',
      count: context.requirements.length,
      warnings: blockers.filter((item) => item.stage === 'agreement').map((item) => item.message)
    },
    {
      key: 'contract',
      title: '合同提取',
      status:
        !contract ? 'pending' : hasBlocker('contract') ? 'blocked' : contract.status === 'parsed' && products.length ? 'done' : 'active',
      summary: contract?.status === 'parsed' ? `已提取 ${products.length} 条成品行` : '等待合同解析完成',
      count: products.length,
      warnings: blockers.filter((item) => item.stage === 'contract').map((item) => item.message)
    },
    {
      key: 'recall',
      title: '检索相近',
      status: !contract ? 'pending' : hasBlocker('recall') ? 'blocked' : matches.length ? 'done' : 'active',
      summary: matches.length ? `run ${matches[0]?.runId ?? ''} / ${candidateCount} 个候选` : '等待执行 PBOM 检索',
      count: candidateCount,
      warnings: blockers.filter((item) => item.stage === 'recall').map((item) => item.message)
    },
    {
      key: 'difference',
      title: '差异处理',
      status:
        !matches.length && !unresolvedCount && !unresolvedComparisonCount
          ? 'pending'
          : hasBlocker('difference')
            ? 'blocked'
            : acceptedCount >= products.length
              ? 'done'
              : 'active',
      summary:
        unresolvedCount || unresolvedComparisonCount
          ? `${unresolvedCount + unresolvedComparisonCount} 条差异待处理`
          : `${acceptedCount}/${products.length} 行候选已采纳`,
      count: unresolvedCount + unresolvedComparisonCount,
      warnings: blockers.filter((item) => item.stage === 'difference').map((item) => item.message)
    },
    {
      key: 'approval',
      title: '审批创建',
      status: latestGeneratedPbom ? 'done' : blockers.length ? 'blocked' : 'active',
      summary: latestGeneratedPbom?.pbomNo || (blockers.length ? '审批门槛未满足' : '可创建最终 PBOM 快照'),
      count: generatedPboms.length,
      warnings: blockers.filter((item) => item.stage === 'approval').map((item) => item.message)
    }
  ]
}

function buildMetrics(
  contract: BomContractDocument,
  matches: BomContractProductMatch[],
  generatedPbomCount: number,
  context: ProcessContext
): ProcessMetrics {
  const unresolvedTechnicalCount = collectUnresolvedTechnicalDifferences(contract, context).length
  const pendingReferenceComparisonCount = context.referenceComparisons.filter((item) =>
    isUnresolvedReviewStatus(item.reviewStatus)
  ).length
  return {
    sourceDocumentCount: contract.sourceDocuments?.length ?? 0,
    productCount: contract.products?.length ?? 0,
    pendingTechnicalDifferenceCount: unresolvedTechnicalCount + pendingReferenceComparisonCount,
    pendingReferenceComparisonCount,
    matchCount: matches.length,
    acceptedMatchCount: matches.filter((item) => item.reviewStatus === 'accepted').length,
    generatedPbomCount,
    activeProfileCount: activeProfiles(context.profiles).length,
    referenceRequirementCount: context.requirements.length,
    candidateCount: matches.reduce((count, item) => count + (item.candidates?.length ?? 0), 0)
  }
}

function emptyMetrics(): ProcessMetrics {
  return {
    sourceDocumentCount: 0,
    productCount: 0,
    pendingTechnicalDifferenceCount: 0,
    pendingReferenceComparisonCount: 0,
    matchCount: 0,
    acceptedMatchCount: 0,
    generatedPbomCount: 0,
    activeProfileCount: 0,
    referenceRequirementCount: 0,
    candidateCount: 0
  }
}

function buildProcessEntityCards(
  contract: BomContractDocument,
  matches: BomContractProductMatch[],
  runId: string | undefined,
  latestGeneratedPbom: BomGeneratedPbom | null | undefined,
  context: ProcessContext,
  blockers: ProcessBlocker[]
): ProcessEntityCard[] {
  const cards: ProcessEntityCard[] = []
  const activeProfileCount = activeProfiles(context.profiles).length
  const failedProfileCount = context.profiles.filter((item) => item.status === 'failed').length
  const pendingProfileCount = context.profiles.filter((item) => item.status === 'pending').length
  const hasProfileRecords = context.profiles.length > 0
  const hasReadyProfileContext = activeProfileCount > 0 || context.configs.length > 0
  const missingBoundProfile = context.profileBindingSource === 'reference_package' && !hasProfileRecords
  const unboundPackageProfile = context.profileBindingSource === 'reference_package_unbound'
  cards.push({
    id: profileCardId(),
    stage: 'profile',
    entity: 'BomProductProfile + BomDocumentIntakeConfig',
    title: 'BOM 属性画像',
    subtitle: '复用画像配置定义可识别属性',
    status: hasReadyProfileContext
      ? 'ready'
      : hasProfileRecords
        ? 'reviewing'
        : missingBoundProfile
          ? 'missing'
          : unboundPackageProfile
            ? 'unbound'
            : 'pending',
    statusLabel: hasReadyProfileContext
      ? '可用'
      : hasProfileRecords
        ? '待确认'
        : missingBoundProfile
          ? '绑定缺失'
          : unboundPackageProfile
            ? '待绑定'
            : '待准备',
    tone: hasReadyProfileContext ? 'green' : missingBoundProfile ? 'red' : 'orange',
    count: activeProfileCount || context.profiles.length || context.configs.length,
    fields: [
      { label: 'active/confirmed', value: String(activeProfileCount) },
      { label: 'pending/failed', value: `${pendingProfileCount}/${failedProfileCount}` },
      { label: 'config', value: String(context.configs.length) },
      { label: '绑定来源', value: profileBindingSourceLabel(context.profileBindingSource) },
      { label: '协议包画像状态', value: referencePackageProfileBindingStatus(context) },
      { label: '协议包绑定画像', value: formatBoundProductProfile(context.package) },
      { label: '合同候选 rootId', value: String(context.profileRootIds.length) },
      { label: '关系链', value: 'BomContractDocument.referencePackageId -> BomReferencePackage.boundProductProfile* -> BomProductProfile' }
    ],
    badges: ['BomProductProfile', 'BomDocumentIntakeConfig']
  })

  const packageCardId = agreementPackageCardId()
  cards.push({
    id: packageCardId,
    stage: 'agreement',
    entity: 'BomReferencePackage',
    title: context.package?.name || context.package?.packageCode || '技术协议包',
    subtitle: context.package
      ? [context.package.packageCode, context.package.version].filter(Boolean).join(' / ')
      : '合同未绑定资料库协议包',
    status: context.package?.status || 'missing',
    statusLabel: context.package ? referencePackageStatusLabel(context.package) : '缺失',
    tone: context.package && isReferencePackageActive(context.package) ? 'green' : 'red',
    count: context.requirements.length,
    fields: [
      { label: 'packageId', value: context.package?.id ?? contract.referencePackageId ?? '-' },
      { label: 'status', value: context.package?.status ?? '-' },
      { label: 'active', value: String(context.package?.active ?? false) },
      { label: 'boundProductProfile', value: formatBoundProductProfile(context.package) }
    ],
    badges: ['BomReferencePackage'],
    warnings: blockers.filter((item) => item.stage === 'agreement').map((item) => item.message)
  })
  cards.push({
    id: 'agreement:requirements',
    stage: 'agreement',
    entity: 'BomReferenceRequirement + BomReferenceEvidence + BomReferenceApplicability',
    title: '协议要求与证据',
    subtitle: `${context.sourceDocuments.length} 个文档，${context.requirements.length} 条要求`,
    status: context.requirements.length ? 'extracted' : 'empty',
    statusLabel: context.requirements.length ? '已提取' : '无要求',
    tone: context.requirements.length ? 'blue' : 'gray',
    count: context.requirements.length,
    fields: [
      { label: 'SourceDocument', value: String(context.sourceDocuments.length) },
      { label: 'Requirement', value: String(context.requirements.length) },
      { label: 'Evidence', value: String(context.evidences.length) },
      { label: 'Applicability', value: String(context.applicability.length) }
    ],
    badges: ['BomReferenceRequirement']
  })

  cards.push({
    id: contractCardId(),
    stage: 'contract',
    entity: 'BomContractDocument',
    title: contract.contractNo ?? '合同',
    subtitle: contract.documentName || contract.buyer || '合同提取结果',
    status: contract.status,
    statusLabel: contract.status === 'parsed' ? '已解析' : contract.status || '未知',
    tone: contract.status === 'parsed' ? 'green' : 'orange',
    count: contract.products?.length ?? 0,
    fields: [
      { label: 'contractId', value: contract.id ?? '-' },
      { label: 'contractNo', value: contract.contractNo ?? '-' },
      { label: 'referencePackageId', value: contract.referencePackageId ?? '-' },
      { label: '属性实例', value: String(context.attributes.length) }
    ],
    badges: ['BomContractDocument', 'BomContractProductAttribute'],
    contractId: contract.id,
    contractNo: contract.contractNo
  })

  const matchesByLine = new Map(matches.map((match) => [normalizeLineNo(match.lineNo), match]))
  ;(contract.products ?? []).forEach((product, index) => {
    const lineNo = normalizeLineNo(product.lineNo) || String(index + 1)
    const match = matchesByLine.get(lineNo)
    cards.push({
      id: recallCardId(lineNo),
      stage: 'recall',
      entity: 'BomContractProductMatch',
      title: `产品 Line ${lineNo}`,
      subtitle: product.model || product.productName || product.frameSize || '合同成品行',
      status: match?.decision || 'missing',
      statusLabel: match ? match.reviewStatus || match.decision || '已检索' : '未检索',
      tone: !match ? 'red' : match.reviewStatus === 'accepted' ? 'green' : 'blue',
      count: match?.candidates?.length ?? 0,
      lineNo,
      fields: [
        { label: 'contractId + lineNo', value: `${contract.id ?? '-'} + ${lineNo}` },
        { label: 'runId', value: match?.runId ?? runId ?? '-' },
        { label: 'candidateCount', value: String(match?.candidates?.length ?? 0) },
        { label: 'confidence', value: formatPercent(match?.confidence) }
      ],
      badges: ['BomContractProductMatch'],
      warnings: blockers.filter((item) => item.stage === 'recall' && item.lineNo === lineNo).map((item) => item.message),
      contractId: contract.id,
      contractNo: contract.contractNo,
      runId: match?.runId ?? runId,
      matchId: match?.id
    })

    if (!match || !(match.candidates ?? []).length) {
      cards.push({
        id: differenceMissingCardId(lineNo),
        stage: 'difference',
        entity: 'BomContractProductMatch.candidates',
        title: `候选BOM ${lineNo}`,
        subtitle: '暂无候选',
        status: 'missing',
        statusLabel: '待检索',
        tone: 'red',
        lineNo,
        fields: [
          { label: 'lineNo', value: lineNo },
          { label: 'runId', value: runId ?? '-' }
        ],
        contractId: contract.id,
        contractNo: contract.contractNo,
        runId
      })
      return
    }

    selectDisplayCandidates(match).forEach((candidate, candidateIndex) => {
      const selected = isCandidateSelected(match, candidate)
      const differenceSummary = summarizeDifferences(candidate.differences || match.differences)
      cards.push({
        id: candidateCardId(lineNo, candidate),
        stage: 'difference',
        entity: 'BomContractProductMatch.candidates',
        title: selected ? `候选BOM ${lineNo}A` : `候选BOM ${lineNo}${String.fromCharCode(65 + candidateIndex)}`,
        subtitle: [candidate.itemNumber || candidate.rootId, candidate.name || candidate.chineseDescription, candidate.version]
          .filter(Boolean)
          .join(' / '),
        status: selected && match.reviewStatus === 'accepted' ? 'accepted' : match.reviewStatus || candidate.decision,
        statusLabel: selected && match.reviewStatus === 'accepted' ? '已采纳' : match.reviewStatus || candidate.decision,
        tone: selected && match.reviewStatus === 'accepted' ? 'green' : 'blue',
        count: candidate.rank,
        lineNo,
        selected,
        fields: [
          { label: 'candidateKey', value: candidate.candidateKey },
          { label: 'rootId', value: candidate.localRootId || candidate.rootId || candidate.externalRootId || '-' },
          { label: 'score/confidence', value: `${formatPercent(candidate.score)} / ${formatPercent(candidate.confidence)}` },
          { label: '差异', value: differenceSummary }
        ],
        badges: selected ? ['accepted', 'BomReferenceCandidate'] : ['candidate'],
        warnings: blockers.filter((item) => item.stage === 'difference' && item.lineNo === lineNo).map((item) => item.message),
        contractId: contract.id,
        contractNo: contract.contractNo,
        runId: match.runId,
        matchId: match.id,
        candidateKey: candidate.candidateKey,
        candidateRank: candidate.rank,
        rootId: candidate.localRootId || candidate.rootId || candidate.externalRootId
      })
    })

    const selectedRootId = resolveSelectedRootId(match)
    const selectedCandidate = resolveSelectedCandidate(match)
    cards.push({
      id: approvalLineCardId(lineNo),
      stage: 'approval',
      entity: 'BomGeneratedPbom.snapshot.products[]',
      title: `实际PBOM ${lineNo}`,
      subtitle: latestGeneratedPbom?.pbomNo || selectedCandidate?.itemNumber || selectedRootId || '待创建',
      status: latestGeneratedPbom ? 'generated' : selectedRootId && match.reviewStatus === 'accepted' ? 'ready' : 'blocked',
      statusLabel: latestGeneratedPbom ? '已生成' : selectedRootId && match.reviewStatus === 'accepted' ? '待创建' : '阻塞',
      tone: latestGeneratedPbom ? 'green' : selectedRootId && match.reviewStatus === 'accepted' ? 'blue' : 'red',
      lineNo,
      fields: [
        { label: 'sourceMatchId', value: match.id ?? '-' },
        { label: 'selectedRootId', value: selectedRootId ?? '-' },
        { label: 'pbomNo', value: latestGeneratedPbom?.pbomNo ?? '-' },
        { label: 'status', value: latestGeneratedPbom?.status ?? 'derived' }
      ],
      badges: ['BomGeneratedPbom'],
      warnings: blockers.filter((item) => item.stage === 'approval' && item.lineNo === lineNo).map((item) => item.message),
      contractId: contract.id,
      contractNo: contract.contractNo,
      runId: match.runId,
      matchId: match.id,
      candidateKey: selectedCandidate?.candidateKey,
      rootId: selectedRootId
    })
  })

  if (!(contract.products ?? []).length) {
    cards.push({
      id: approvalLineCardId('0'),
      stage: 'approval',
      entity: 'BomGeneratedPbom',
      title: '最终 PBOM',
      subtitle: latestGeneratedPbom?.pbomNo || '等待合同产品行',
      status: latestGeneratedPbom ? 'generated' : 'blocked',
      statusLabel: latestGeneratedPbom ? '已生成' : '阻塞',
      tone: latestGeneratedPbom ? 'green' : 'red',
      fields: [
        { label: 'contractId', value: contract.id ?? '-' },
        { label: 'sourceRunId', value: runId ?? '-' }
      ],
      contractId: contract.id,
      contractNo: contract.contractNo,
      runId
    })
  }

  return cards
}

function buildProcessEdges(
  contract: BomContractDocument,
  matches: BomContractProductMatch[],
  runId: string | undefined,
  latestGeneratedPbom: BomGeneratedPbom | null | undefined,
  context: ProcessContext,
  cards: ProcessEntityCard[]
): ProcessEdge[] {
  const cardIds = new Set(cards.map((item) => item.id))
  const edges: ProcessEdge[] = []
  const addEdge = (edge: ProcessEdge) => {
    if (cardIds.has(edge.from) && cardIds.has(edge.to)) {
      edges.push(edge)
    }
  }

  addEdge({
    id: 'profile:agreement',
    from: profileCardId(),
    to: agreementPackageCardId(),
    label: '画像/配置 -> 协议抽取',
    tooltip:
      'BomContractDocument.referencePackageId -> BomReferencePackage.boundProductProfileId/profileKey/rootId -> BomProductProfile'
  })
  addEdge({
    id: 'agreement:requirements',
    from: agreementPackageCardId(),
    to: 'agreement:requirements',
    label: `packageId=${shortId(context.package?.id ?? contract.referencePackageId)}`,
    tooltip: 'Requirement.packageId/sourceDocumentId; Evidence.requirementId/sourceDocumentId'
  })
  addEdge({
    id: 'agreement:contract',
    from: agreementPackageCardId(),
    to: contractCardId(),
    label: `referencePackageId=${shortId(contract.referencePackageId)}`,
    tooltip: `BomContractDocument.referencePackageId -> BomReferencePackage.id (${contract.referencePackageId ?? '-'})`
  })

  const matchesByLine = new Map(matches.map((match) => [normalizeLineNo(match.lineNo), match]))
  ;(contract.products ?? []).forEach((product, index) => {
    const lineNo = normalizeLineNo(product.lineNo) || String(index + 1)
    const match = matchesByLine.get(lineNo)
    addEdge({
      id: `contract:recall:${lineNo}`,
      from: contractCardId(),
      to: recallCardId(lineNo),
      label: `contractId=${shortId(contract.id)} + lineNo=${lineNo}`,
      tooltip: `BomContractProductMatch.contractNo/runId/lineNo -> 合同产品行；contractId=${contract.id ?? '-'}`
    })
    if (!match || !(match.candidates ?? []).length) {
      addEdge({
        id: `recall:difference:${lineNo}:missing`,
        from: recallCardId(lineNo),
        to: differenceMissingCardId(lineNo),
        label: `runId=${shortId(runId)} + lineNo=${lineNo}`,
        tooltip: 'BomContractProductMatch.candidates 为空'
      })
      return
    }
    selectDisplayCandidates(match).forEach((candidate) => {
      addEdge({
        id: `recall:difference:${lineNo}:${candidate.candidateKey}`,
        from: recallCardId(lineNo),
        to: candidateCardId(lineNo, candidate),
        label: `runId=${shortId(match.runId)} + lineNo=${lineNo}`,
        tooltip: `BomContractProductMatch.candidates[].candidateKey=${candidate.candidateKey}`
      })
    })
    const selectedCandidate = resolveSelectedCandidate(match)
    if (selectedCandidate) {
      addEdge({
        id: `difference:approval:${lineNo}`,
        from: candidateCardId(lineNo, selectedCandidate),
        to: approvalLineCardId(lineNo),
        label: `rootId=${shortId(resolveSelectedRootId(match))} + sourceMatchId=${shortId(match.id)}`,
        tooltip: `selectedRootId=${resolveSelectedRootId(match) ?? '-'}; sourceMatchId=${match.id ?? '-'}; pbomNo=${latestGeneratedPbom?.pbomNo ?? 'pending'}`
      })
    }
  })
  return edges
}

function emptyProcessContext(): ProcessContext {
  return {
    profiles: [],
    profileRootIds: [],
    profileBindingSource: 'scope',
    configs: [],
    ...emptyReferenceContext(),
    attributes: [],
    technicalDifferences: [],
    referenceComparisons: []
  }
}

function emptyReferenceContext(): ProcessReferenceContext {
  return {
    package: null,
    sourceDocuments: [],
    requirements: [],
    evidences: [],
    applicability: []
  }
}

function isReferencePackageActive(pkg: BomReferencePackage) {
  return pkg.status === 'active' && pkg.active !== false
}

function activeProfiles(profiles: BomProductProfile[]) {
  return profiles.filter((item) => item.status === 'active' || item.status === 'confirmed')
}

function normalizeOptionalString(value: unknown) {
  const text = String(value ?? '').trim()
  return text || undefined
}

function normalizeRequiredString(value: unknown, message: string) {
  const text = normalizeOptionalString(value)
  if (!text) {
    throw new BadRequestException(message)
  }
  return text
}

function uniqueProfiles(profiles: BomProductProfile[]) {
  const seen = new Set<string>()
  const result: BomProductProfile[] = []
  profiles.forEach((profile) => {
    const key = profile.id ?? profile.rootId ?? profile.profileKey
    if (!key || seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(profile)
  })
  return result
}

function serializeProductProfileOption(profile: BomProductProfile): ProductProfileOption {
  const title =
    normalizeOptionalString(profile.title) ??
    normalizeOptionalString(profile.profileKey) ??
    normalizeOptionalString(profile.itemNumber) ??
    normalizeOptionalString(profile.productCode) ??
    normalizeOptionalString(profile.rootId) ??
    profile.id
  const details = [
    profile.itemNumber || profile.rootId || profile.productCode,
    profile.version,
    profile.profileSource,
    profile.status
  ].filter(Boolean)
  return {
    id: profile.id,
    label: details.length ? `${title} / ${details.join(' / ')}` : title ?? profile.id ?? '-',
    title,
    profileKey: profile.profileKey,
    rootId: profile.rootId,
    itemNumber: profile.itemNumber,
    version: profile.version,
    productCode: profile.productCode,
    profileSource: profile.profileSource,
    status: profile.status,
    summary: profile.summary,
    basicProfileText: profile.basicProfileText,
    relationProfileText: profile.relationProfileText,
    tableProfileText: profile.tableProfileText,
    modelRationale: profile.modelRationale,
    fields: profile.fields,
    basicAttributes: profile.basicAttributes,
    protocolFeatures: profile.protocolFeatures,
    componentRows: profile.componentRows,
    componentFacts: profile.componentFacts,
    componentHierarchy: profile.componentHierarchy,
    evidence: profile.evidence,
    confidence: profile.confidence,
    updatedAt: profile.updatedAt,
    profiledAt: profile.profiledAt
  }
}

function buildProductProfileBinding(context: ProcessContext) {
  const profile = context.profiles[0]
  return {
    source: context.profileBindingSource,
    referencePackage: context.package ? serializeReferencePackage(context.package) : null,
    productProfile: profile ? serializeProductProfileOption(profile) : null,
    boundProductProfileId: context.package?.boundProductProfileId,
    boundProductProfileKey: context.package?.boundProductProfileKey,
    boundProductProfileRootId: context.package?.boundProductProfileRootId
  }
}

function hasBoundProductProfile(referencePackage: BomReferencePackage | null | undefined) {
  return Boolean(
    referencePackage?.boundProductProfileId ||
      referencePackage?.boundProductProfileKey ||
      referencePackage?.boundProductProfileRootId
  )
}

function formatBoundProductProfile(referencePackage: BomReferencePackage | null | undefined) {
  const parts = [
    referencePackage?.boundProductProfileId ? `profileId=${referencePackage.boundProductProfileId}` : '',
    referencePackage?.boundProductProfileKey ? `profileKey=${referencePackage.boundProductProfileKey}` : '',
    referencePackage?.boundProductProfileRootId ? `rootId=${referencePackage.boundProductProfileRootId}` : ''
  ].filter(Boolean)
  return parts.length ? parts.join(' / ') : '-'
}

function profileBindingSourceLabel(source: ProcessContext['profileBindingSource']) {
  if (source === 'reference_package' || source === 'reference_package_unbound') {
    return 'BomReferencePackage'
  }
  if (source === 'match_root') {
    return 'BomContractProductMatch'
  }
  return 'scope'
}

function referencePackageProfileBindingStatus(context: ProcessContext) {
  if (!context.package) {
    return '未绑定协议包'
  }
  if (context.profileBindingSource === 'reference_package_unbound') {
    return '协议包未绑定 BOM 画像'
  }
  if (context.profileBindingSource === 'reference_package' && !context.profiles.length) {
    return '协议包绑定画像未命中'
  }
  if (context.profileBindingSource === 'reference_package') {
    return '协议包已绑定 BOM 画像'
  }
  return '未使用协议包画像绑定'
}

function collectProfileRootIds(matches: BomContractProductMatch[]) {
  return uniqueStrings(
    matches.flatMap((match) => [
      resolveSelectedRootId(match),
      match.selectedRootId,
      match.recommendedRootId,
      ...(match.candidates ?? []).map((candidate) => candidate.localRootId)
    ])
  )
}

function collectUnresolvedTechnicalDifferences(
  contract: BomContractDocument | null | undefined,
  context: ProcessContext
) {
  const items: Array<{
    entity: string
    lineNo?: string
    relation: string
    message: string
  }> = []
  context.technicalDifferences
    .filter((item) => isUnresolvedReviewStatus(item.status))
    .forEach((item) => {
      const lineNo = normalizeLineNo(item.lineNo)
      items.push({
        entity: 'BomContractTechnicalDifferenceEntity',
        lineNo,
        relation: `contractId=${item.contractId ?? contract?.id ?? '-'} + lineNo=${lineNo || '-'} + attributeKey=${item.attributeKey ?? '-'}`,
        message: `第 ${lineNo || '-'} 行技术差异 ${item.label ?? item.attributeKey ?? item.id ?? ''} 尚未处理。`
      })
    })

  ;(contract?.products ?? []).forEach((product) => {
    const lineNo = normalizeLineNo(product.lineNo)
    ;(product.technicalDifferences ?? [])
      .filter((item) => isUnresolvedReviewStatus(item.status))
      .forEach((item) => {
        const key = `${lineNo}:${item.attributeKey}`
        const alreadyPersisted = context.technicalDifferences.some(
          (difference) => `${normalizeLineNo(difference.lineNo)}:${difference.attributeKey}` === key
        )
        if (alreadyPersisted) {
          return
        }
        items.push({
          entity: 'BomContractProductLine.technicalDifferences[]',
          lineNo,
          relation: `contractId=${contract?.id ?? '-'} + lineNo=${lineNo || '-'} + attributeKey=${item.attributeKey ?? '-'}`,
          message: `第 ${lineNo || '-'} 行技术差异 ${item.label ?? item.attributeKey ?? ''} 尚未处理。`
        })
      })
  })
  return items
}

function isUnresolvedReviewStatus(status: string | undefined | null) {
  return !status || status === 'pending' || status === 'needs_correction'
}

function selectDisplayCandidates(match: BomContractProductMatch) {
  const candidates = match.candidates ?? []
  const selected = resolveSelectedCandidate(match)
  const result: BomReferenceCandidate[] = []
  if (selected) {
    result.push(selected)
  }
  candidates
    .filter((candidate) => !selected || candidate.candidateKey !== selected.candidateKey)
    .sort((left, right) => (right.score ?? 0) - (left.score ?? 0))
    .slice(0, Math.max(0, 2 - result.length))
    .forEach((candidate) => result.push(candidate))
  return result.slice(0, 2)
}

function isCandidateSelected(match: BomContractProductMatch, candidate: BomReferenceCandidate) {
  const selectedCandidate = resolveSelectedCandidate(match)
  return Boolean(selectedCandidate && selectedCandidate.candidateKey === candidate.candidateKey)
}

function summarizeDifferences(differences: BomMatchDifference | undefined) {
  if (!differences) {
    return 'missing 0 / conflict 0'
  }
  const missing =
    (differences.protocolFeatures?.missing?.length ?? 0) +
    (differences.bomComponents?.missing?.length ?? 0) +
    (differences.missingInformation?.length ?? 0)
  const conflicts =
    (differences.protocolFeatures?.conflicts?.length ?? 0) +
    (differences.bomComponents?.conflicts?.length ?? 0) +
    (differences.conflicts?.length ?? 0)
  return `missing ${missing} / conflict ${conflicts}`
}

function resolveSelectedCandidate(match: BomContractProductMatch | undefined): BomReferenceCandidate | undefined {
  if (!match) {
    return undefined
  }
  const selectedCandidateKey = match.selectedCandidateKey ?? match.recommendedCandidateKey
  const candidates = match.candidates ?? []
  return (
    (selectedCandidateKey ? candidates.find((item) => item.candidateKey === selectedCandidateKey) : undefined) ??
    (match.selectedRootId ? candidates.find((item) => item.localRootId === match.selectedRootId) : undefined) ??
    (match.recommendedCandidateKey
      ? candidates.find((item) => item.candidateKey === match.recommendedCandidateKey)
      : undefined)
  )
}

function resolveSelectedRootId(match: BomContractProductMatch | undefined) {
  if (!match) {
    return undefined
  }
  const selectedCandidate = resolveSelectedCandidate(match)
  if (selectedCandidate?.localRootId) {
    return selectedCandidate.localRootId
  }
  if (selectedCandidate?.externalRootId) {
    return undefined
  }
  return match.selectedRootId ?? match.recommendedRootId
}

function serializeGeneratedPbom(entity: BomGeneratedPbom): BomGeneratedPbomInfo {
  return {
    id: entity.id,
    contractId: entity.contractId,
    contractNo: entity.contractNo,
    sourceRunId: entity.sourceRunId,
    pbomNo: entity.pbomNo,
    status: entity.status,
    snapshot: entity.snapshot,
    sourceMatchIds: entity.sourceMatchIds,
    warnings: entity.warnings,
    generatedAt: entity.generatedAt,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt
  }
}

function serializeReferencePackage(entity: BomReferencePackage) {
  return {
    id: entity.id,
    packageCode: entity.packageCode,
    name: entity.name,
    version: entity.version,
    status: entity.status,
    active: entity.active,
    requirementCount: entity.requirementCount,
    sourceDocumentCount: entity.sourceDocumentCount,
    boundProductProfileId: entity.boundProductProfileId,
    boundProductProfileKey: entity.boundProductProfileKey,
    boundProductProfileRootId: entity.boundProductProfileRootId
  }
}

function serializeProcessMatch(match: BomContractProductMatch) {
  return {
    id: match.id,
    runId: match.runId,
    lineNo: match.lineNo,
    contractNo: match.contractNo,
    reviewStatus: match.reviewStatus,
    decision: match.decision,
    selectedRootId: resolveSelectedRootId(match),
    selectedCandidateKey: match.selectedCandidateKey ?? match.recommendedCandidateKey,
    recommendedItemNumber: match.recommendedItemNumber,
    recommendedName: match.recommendedName,
    confidence: match.confidence,
    similarity: match.similarity,
    candidateCount: match.candidates?.length ?? 0
  }
}

function toContractOption(entity: BomContractDocument) {
  const contractNo = entity.contractNo ?? ''
  return {
    id: entity.id ?? '',
    contractNo,
    label: [contractNo, entity.buyer, entity.documentName].filter(Boolean).join(' / '),
    status: entity.status,
    documentName: entity.documentName,
    signedDate: entity.signedDate,
    buyer: entity.buyer,
    productCount: entity.products?.length ?? 0,
    updatedAt: entity.updatedAt,
    sourceDocuments: entity.sourceDocuments,
    contract: toContractInfo(entity),
    products: entity.products ?? []
  }
}

function toContractInfo(entity: BomContractDocument): BomContractInfo & {
  id?: string
  status?: BomContractDocument['status']
  productCount?: number
} {
  return {
    id: entity.id,
    contractNo: entity.contractNo,
    seller: entity.seller,
    buyer: entity.buyer,
    projectName: entity.projectName,
    endCustomer: entity.endCustomer,
    signedLocation: entity.signedLocation,
    signedDate: entity.signedDate,
    documentName: entity.documentName,
    documentHash: entity.documentHash,
    sourceDocuments: entity.sourceDocuments,
    referencePackageId: entity.referencePackageId,
    referencePackageCode: entity.referencePackageCode,
    referencePackageVersion: entity.referencePackageVersion,
    referencePackageName: entity.referencePackageName,
    referenceBindingMode: entity.referenceBindingMode,
    referenceBindingStatus: entity.referenceBindingStatus,
    referenceBindingReason: entity.referenceBindingReason,
    status: entity.status,
    productCount: entity.products?.length ?? 0
  }
}

function serializeMaterialItem(item: BomMaterialItem): Record<string, unknown> {
  return {
    id: item.id,
    rootId: item.rootId,
    parentId: item.parentId,
    structureLevel: item.structureLevel,
    sortIndex: item.sortIndex,
    itemNumber: item.itemNumber,
    name: item.name,
    chineseDescription: item.chineseDescription,
    quantity: item.quantity,
    unit: item.unit,
    version: item.version,
    productCode: item.productCode,
    material: item.material,
    drawingNo: item.drawingNo,
    remark: item.remark,
    bomDescription: item.bomDescription,
    bomRemark: item.bomRemark
  }
}

function profileCardId() {
  return 'profile:summary'
}

function agreementPackageCardId() {
  return 'agreement:package'
}

function contractCardId() {
  return 'contract:document'
}

function recallCardId(lineNo: string) {
  return `recall:line:${safeCardKey(lineNo)}`
}

function candidateCardId(lineNo: string, candidate: BomReferenceCandidate) {
  return `difference:candidate:${safeCardKey(lineNo)}:${safeCardKey(candidate.candidateKey)}`
}

function differenceMissingCardId(lineNo: string) {
  return `difference:missing:${safeCardKey(lineNo)}`
}

function approvalLineCardId(lineNo: string) {
  return `approval:line:${safeCardKey(lineNo)}`
}

function safeCardKey(value: string | undefined) {
  return String(value ?? '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'unknown'
}

function referencePackageStatusLabel(pkg: BomReferencePackage) {
  return isReferencePackageActive(pkg) ? 'active' : pkg.status || 'inactive'
}

function formatPercent(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value * 100)}%` : '-'
}

function shortId(value: string | undefined) {
  if (!value) {
    return '-'
  }
  return value.length > 12 ? `${value.slice(0, 6)}...${value.slice(-4)}` : value
}

function buildPbomNo(contractNo: string, generatedAt: Date) {
  const normalizedContractNo = contractNo.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'contract'
  const timestamp = generatedAt.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  return `PBOM-${normalizedContractNo}-${timestamp}`
}

function normalizeLineNo(value: unknown) {
  return String(value ?? '').trim()
}

function uniqueStrings(values: Array<string | undefined>) {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))))
}

function compareLineNo(left: BomContractProductMatch, right: BomContractProductMatch) {
  const leftNumber = Number(left.lineNo)
  const rightNumber = Number(right.lineNo)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }
  return normalizeLineNo(left.lineNo).localeCompare(normalizeLineNo(right.lineNo))
}
