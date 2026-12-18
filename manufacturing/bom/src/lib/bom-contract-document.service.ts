import { createHash } from 'crypto'
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Brackets, In, IsNull, Repository } from 'typeorm'
import type {
  AgentMiddlewareAssistantTaskApi,
  AgentMiddlewareAssistantTaskFile,
  AgentMiddlewareAssistantTaskResult
} from '@xpert-ai/plugin-sdk'
import { BomContractTechnicalAnalysisService } from './bom-contract-technical-analysis.service'
import { BOM_DOCUMENT_INTAKE_APP_KEY, bomArtifactSlug } from './constants'
import { BomReferenceLibraryService } from './bom-reference-library.service'
import { BomContractDocument, BomContractReparseJob, BomReferencePackage } from './entities'
import {
  BomContractInfo,
  BomContractOption,
  BomContractProductLine,
  BomContractReferenceBindingMode,
  BomContractReferenceBindingStatus,
  BomContractReparseChatMessage,
  BomContractReparseJobInfo,
  BomContractReparseJobStatus,
  BomContractSourceDocument,
  BomContractTechnicalDifferenceStatus,
  BomDocumentScope,
  FinalizeParsedBomContractInput,
  SaveParsedBomContractInput,
  UpsertBomContractProductLineInput,
  UpsertParsedBomContractInput
} from './types'

type StartContractReparseOptions = {
  assistantTask?: AgentMiddlewareAssistantTaskApi
  xpertId?: string
  agentKey?: string
  conversationId?: string | null
  projectId?: string | null
}

type ContractReparseTarget = {
  contractId?: string
  contractNo?: string
  reparseJobId?: string
  referencePackageId?: string
  referencePackageCode?: string
  referencePackageVersion?: string
  referenceBindingMode?: BomContractReferenceBindingMode
  forceReferencePackage?: boolean
}

type ContractReparseSyncOptions = {
  assistantTask?: AgentMiddlewareAssistantTaskApi
  xpertId?: string
}

type ReferenceBindingSnapshot = Pick<
  BomContractDocument,
  | 'referencePackageId'
  | 'referencePackageCode'
  | 'referencePackageVersion'
  | 'referencePackageName'
  | 'referenceBindingMode'
  | 'referenceBindingStatus'
  | 'referenceBindingReason'
>

const REPARSE_JOB_STATUS_SYNC_GRACE_MS = 30_000

@Injectable()
export class BomContractDocumentService {
  constructor(
    @InjectRepository(BomContractDocument)
    private readonly contractRepository: Repository<BomContractDocument>,
    @InjectRepository(BomContractReparseJob)
    private readonly reparseJobRepository: Repository<BomContractReparseJob>,
    @Optional()
    private readonly technicalAnalysisService?: BomContractTechnicalAnalysisService,
    @Optional()
    private readonly referenceLibraryService?: BomReferenceLibraryService
  ) {}

  async upsertParsedContract(input: UpsertParsedBomContractInput, scope: BomDocumentScope) {
    const contractNo = input.contract?.contractNo?.trim()
    if (!contractNo) {
      throw new BadRequestException('contract.contractNo is required')
    }
    const replaceContractId = optionalInputString(input.replaceContractId)
    const existing = replaceContractId
      ? await this.contractRepository.findOne({
          where: {
            id: replaceContractId,
            ...this.scopeWhere(scope)
          }
        })
      : await this.contractRepository.findOne({
          where: {
            ...this.scopeWhere(scope),
            contractNo
          },
          order: {
            updatedAt: 'DESC'
          }
        })
    if (replaceContractId && !existing) {
      throw new NotFoundException(`Parsed contract '${replaceContractId}' was not found`)
    }
    const contract = input.contract
    const sourceDocuments = contract.sourceDocuments ?? existing?.sourceDocuments
    const referenceBinding = await this.resolveContractReferenceBinding(
      scope,
      existing,
      {
        ...contract,
        sourceDocuments
      },
      {
        referencePackageId: input.referencePackageId ?? contract.referencePackageId,
        referencePackageCode: input.referencePackageCode ?? contract.referencePackageCode,
        referencePackageVersion: input.referencePackageVersion ?? contract.referencePackageVersion,
        referenceBindingMode: input.referenceBindingMode ?? contract.referenceBindingMode,
        forceReferencePackage: input.forceReferencePackage
      }
    )
    const entity = this.contractRepository.create({
      ...existing,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      createdById: existing?.createdById ?? scope.userId ?? undefined,
      assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
      conversationId: scope.conversationId ?? undefined,
      contractNo,
      seller: optionalInputString(contract.seller),
      buyer: optionalInputString(contract.buyer),
      projectName: optionalInputString(contract.projectName),
      endCustomer: optionalInputString(contract.endCustomer),
      signedLocation: optionalInputString(contract.signedLocation),
      signedDate: optionalInputString(contract.signedDate),
      documentName: optionalInputString(contract.documentName),
      documentHash:
        optionalInputString(contract.documentHash) ??
        (contract.documentText ? hashDocument(contract.documentText) : existing?.documentHash),
      documentText: contract.documentText ?? existing?.documentText,
      sourceDocuments,
      ...referenceBinding,
      products: [],
      parseConfidence: existing?.parseConfidence,
      modelName: existing?.modelName,
      modelRationale: existing?.modelRationale,
      status: 'parsing',
      errorMessage: undefined
    })

    const saved = await this.contractRepository.save(entity)
    let technicalSummary
    if (this.technicalAnalysisService) {
      technicalSummary = await this.technicalAnalysisService.rebuildForContract(scope, saved)
    }
    return technicalSummary ? Object.assign(saved, { technicalSummary }) : saved
  }

  async upsertContractProductLine(input: UpsertBomContractProductLineInput, scope: BomDocumentScope) {
    const lineNo = normalizeProductLineNo(input.product?.lineNo)
    if (!lineNo) {
      throw new BadRequestException('product.lineNo is required')
    }
    const contract = await this.findMutableContract(scope, {
      contractId: input.contractId,
      contractNo: input.contractNo
    })
    const product: BomContractProductLine = {
      ...input.product,
      lineNo
    }
    const products = mergeContractProductsByLineNo(contract.products ?? [], [product])
    const entity = this.contractRepository.create({
      ...contract,
      products,
      status: contract.status === 'failed' ? 'parsing' : contract.status ?? 'parsing',
      errorMessage: contract.status === 'failed' ? undefined : contract.errorMessage
    })
    const saved = await this.contractRepository.save(entity)
    let technicalSummary
    if (this.technicalAnalysisService) {
      technicalSummary = await this.technicalAnalysisService.rebuildForContract(scope, saved, {
        preserveExistingDifferences: true,
        replaceDifferenceLineNos: hasOwn(input.product, 'technicalDifferences') ? [lineNo] : []
      })
    }
    return technicalSummary ? Object.assign(saved, { technicalSummary }) : saved
  }

  async finalizeParsedContract(input: FinalizeParsedBomContractInput, scope: BomDocumentScope) {
    const contract = await this.findMutableContract(scope, {
      contractId: input.contractId,
      contractNo: input.contractNo
    })
    if (!contract.products?.length) {
      throw new BadRequestException(`Parsed contract '${contract.contractNo}' has no product rows`)
    }
    const entity = this.contractRepository.create({
      ...contract,
      parseConfidence: input.parseConfidence ?? contract.parseConfidence,
      modelName: optionalInputString(input.modelName) ?? contract.modelName,
      modelRationale: input.modelRationale ?? contract.modelRationale,
      status: 'parsed',
      errorMessage: undefined
    })
    const saved = await this.contractRepository.save(entity)
    let technicalSummary
    if (this.technicalAnalysisService) {
      technicalSummary = await this.technicalAnalysisService.rebuildForContract(scope, saved)
    }
    if (input.reparseJobId) {
      await this.completeReparseJob(scope, input.reparseJobId, saved)
    } else {
      await this.completeLatestOpenReparseJob(scope, saved)
    }
    return technicalSummary ? Object.assign(saved, { technicalSummary }) : saved
  }

  async saveParsedContract(input: SaveParsedBomContractInput, scope: BomDocumentScope) {
    const contractNo = input.contract?.contractNo?.trim()
    if (!contractNo) {
      throw new BadRequestException('contract.contractNo is required')
    }
    if (!Array.isArray(input.products) || input.products.length === 0) {
      throw new BadRequestException('products are required')
    }

    const replaceContractId = optionalInputString(input.replaceContractId)
    const existing = replaceContractId
      ? await this.contractRepository.findOne({
          where: {
            id: replaceContractId,
            ...this.scopeWhere(scope)
          }
        })
      : await this.contractRepository.findOne({
          where: {
            ...this.scopeWhere(scope),
            contractNo
          },
          order: {
            updatedAt: 'DESC'
          }
        })
    if (replaceContractId && !existing) {
      throw new NotFoundException(`Parsed contract '${replaceContractId}' was not found`)
    }
    const contract = input.contract
    const sourceDocuments = contract.sourceDocuments ?? existing?.sourceDocuments
    const referenceBinding = await this.resolveContractReferenceBinding(
      scope,
      existing,
      {
        ...contract,
        sourceDocuments
      },
      {
        referencePackageId: contract.referencePackageId,
        referencePackageCode: contract.referencePackageCode,
        referencePackageVersion: contract.referencePackageVersion,
        referenceBindingMode: contract.referenceBindingMode
      }
    )
    const status = input.status ?? 'parsed'
    const entity = this.contractRepository.create({
      ...existing,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      createdById: existing?.createdById ?? scope.userId ?? undefined,
      assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
      conversationId: scope.conversationId ?? undefined,
      contractNo,
      seller: optionalInputString(contract.seller),
      buyer: optionalInputString(contract.buyer),
      projectName: optionalInputString(contract.projectName),
      endCustomer: optionalInputString(contract.endCustomer),
      signedLocation: optionalInputString(contract.signedLocation),
      signedDate: optionalInputString(contract.signedDate),
      documentName: optionalInputString(contract.documentName),
      documentHash:
        optionalInputString(contract.documentHash) ??
        (contract.documentText ? hashDocument(contract.documentText) : existing?.documentHash),
      documentText: contract.documentText ?? existing?.documentText,
      sourceDocuments,
      ...referenceBinding,
      products: input.products,
      parseConfidence: input.parseConfidence ?? existing?.parseConfidence,
      modelName: optionalInputString(input.modelName) ?? existing?.modelName,
      modelRationale: input.modelRationale ?? existing?.modelRationale,
      status,
      errorMessage: input.errorMessage ?? existing?.errorMessage
    })

    const saved = await this.contractRepository.save(entity)
    let technicalSummary
    if (this.technicalAnalysisService && saved.status !== 'failed') {
      technicalSummary = await this.technicalAnalysisService.rebuildForContract(scope, saved, {
        technicalDifferences: input.technicalDifferences
      })
    }
    if (input.reparseJobId) {
      if (saved.status === 'parsed') {
        await this.completeReparseJob(scope, input.reparseJobId, saved)
      } else {
        await this.failReparseJob(scope, {
          reparseJobId: input.reparseJobId,
          contractId: saved.id,
          errorMessage: input.errorMessage ?? 'Contract reparse saved a failed status'
        })
      }
    } else if (saved.status === 'parsed') {
      await this.completeLatestOpenReparseJob(scope, saved)
    }
    return technicalSummary ? Object.assign(saved, { technicalSummary }) : saved
  }

  async deleteContract(scope: BomDocumentScope, input: { contractId?: string; contractNo?: string }) {
    const contract = await this.findMutableContract(scope, input)
    if (!contract.id) {
      throw new NotFoundException('Parsed contract was not found')
    }

    const technicalDelete = this.technicalAnalysisService
      ? await this.technicalAnalysisService.deleteForContract(scope, {
          contractId: contract.id,
          contractNo: contract.contractNo
        })
      : {
          attributeCount: 0,
          differenceCount: 0
        }
    const reparseJobs = await this.reparseJobRepository.delete({
      ...this.scopeWhere(scope),
      contractId: contract.id
    })
    const deleted = await this.contractRepository.delete({
      ...this.scopeWhere(scope),
      id: contract.id
    })

    return {
      contractId: contract.id,
      contractNo: contract.contractNo,
      productCount: contract.products?.length ?? 0,
      deletedCount: deleted.affected ?? 0,
      reparseJobCount: reparseJobs.affected ?? 0,
      technicalAttributeCount: technicalDelete.attributeCount,
      technicalDifferenceCount: technicalDelete.differenceCount
    }
  }

  async deleteContractProductLine(
    scope: BomDocumentScope,
    input: { contractId?: string; contractNo?: string; lineNo?: string | number }
  ) {
    const lineNo = normalizeProductLineNo(input.lineNo)
    if (!lineNo) {
      throw new BadRequestException('lineNo is required')
    }
    const contract = await this.findMutableContract(scope, input)
    const products = contract.products ?? []
    const nextProducts = products.filter((product, index) => {
      const productLineNo = normalizeProductLineNo(product.lineNo) ?? String(index + 1)
      return productLineNo !== lineNo
    })
    if (nextProducts.length === products.length) {
      throw new NotFoundException(`Contract product line '${lineNo}' was not found`)
    }

    const entity = this.contractRepository.create({
      ...contract,
      products: nextProducts
    })
    const saved = await this.contractRepository.save(entity)
    let technicalSummary
    if (this.technicalAnalysisService) {
      technicalSummary = await this.technicalAnalysisService.rebuildForContract(scope, saved)
    }

    return {
      contract: technicalSummary ? Object.assign(saved, { technicalSummary }) : saved,
      contractId: saved.id,
      contractNo: saved.contractNo,
      deletedLineNo: lineNo,
      deletedCount: products.length - nextProducts.length,
      productCount: nextProducts.length
    }
  }

  async findRecentContracts(scope: BomDocumentScope, limit = 50): Promise<BomContractOption[]> {
    const contracts = await this.contractRepository.find({
      where: {
        ...this.scopeWhere(scope),
        status: 'parsed'
      },
      order: {
        updatedAt: 'DESC'
      },
      take: limit
    })

    return contracts.filter((item) => item.id && item.contractNo).map(toContractOption)
  }

  async findParsedContractSourceDocument(
    scope: BomDocumentScope,
    input: {
      contractId?: string
      contractNo?: string
      sourceDocument?: BomContractSourceDocument
    }
  ): Promise<{ contract: BomContractDocument; sourceDocument: BomContractSourceDocument }> {
    const contract = await this.findContract(scope, {
      contractId: input.contractId,
      contractNo: input.contractNo
    })
    const sourceDocument = input.sourceDocument
      ? findMatchingSourceDocument(contract.sourceDocuments ?? [], input.sourceDocument)
      : findDefaultPreviewableSourceDocument(contract)
    if (!sourceDocument) {
      throw new NotFoundException(
        input.sourceDocument
          ? 'Source document was not found for this contract'
          : 'Previewable source document was not found for this contract'
      )
    }
    return { contract, sourceDocument }
  }

  async findContracts(
    scope: BomDocumentScope,
    options: {
      page?: number
      pageSize?: number
      search?: string
      sortBy?: string
      sortDirection?: 'asc' | 'desc'
    } = {},
    syncOptions: ContractReparseSyncOptions = {}
  ): Promise<{
    items: BomContractOption[]
    total: number
    page: number
    pageSize: number
    search?: string
  }> {
    const page = normalizePositiveInteger(options.page, 1)
    const pageSize = Math.min(normalizePositiveInteger(options.pageSize, 20), 100)
    const search = optionalInputString(options.search)
    const sortBy = normalizeContractSortBy(options.sortBy)
    const sortDirection = options.sortDirection === 'asc' ? 'ASC' : 'DESC'
    const query = this.contractRepository
      .createQueryBuilder('contract')
      .where('contract.tenantId = :tenantId', { tenantId: scope.tenantId })
      .andWhere('contract.status IN (:...statuses)', { statuses: ['parsing', 'parsed', 'failed'] })

    if (scope.organizationId) {
      query.andWhere('contract.organizationId = :organizationId', { organizationId: scope.organizationId })
    }
    if (search) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('contract.contractNo ILIKE :search', { search: `%${search}%` })
            .orWhere('contract.seller ILIKE :search', { search: `%${search}%` })
            .orWhere('contract.buyer ILIKE :search', { search: `%${search}%` })
            .orWhere('contract.projectName ILIKE :search', { search: `%${search}%` })
            .orWhere('contract.endCustomer ILIKE :search', { search: `%${search}%` })
            .orWhere('contract.documentName ILIKE :search', { search: `%${search}%` })
        })
      )
    }

    const [contracts, total] = await query
      .orderBy(`contract.${sortBy}`, sortDirection)
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()

    const items = contracts.filter((item) => item.id && item.contractNo).map(toContractOption)
    const decoratedItems = this.technicalAnalysisService
      ? await this.technicalAnalysisService.decorateContractOptions(scope, items)
      : items
    const itemsWithJobs = await this.decorateReparseJobs(scope, decoratedItems, syncOptions)
    return {
      items: itemsWithJobs,
      total,
      page,
      pageSize,
      search
    }
  }

  async startReparseContract(
    scope: BomDocumentScope,
    input: ContractReparseTarget,
    options: StartContractReparseOptions
  ): Promise<BomContractReparseJobInfo> {
    const assistantTask = options.assistantTask
    if (!assistantTask?.startTask) {
      throw new BadRequestException('Assistant task runtime capability is not available')
    }
    const { contract, files, job: initialJob } = await this.createReparseJobContext(scope, input)
    let job = initialJob

    try {
      const task = await assistantTask.startTask({
        xpertId: options.xpertId ?? scope.assistantId ?? '',
        agentKey: options.agentKey,
        conversationId: options.conversationId ?? scope.conversationId,
        projectId: options.projectId,
        taskId: job.id,
        clientMessageId: bomArtifactSlug(`contract-reparse:${job.id}`),
        files,
        prompt: buildContractReparsePrompt(contract, job),
        context: {
          source: BOM_DOCUMENT_INTAKE_APP_KEY,
          action: 'reparse_contract_document',
          contractId: contract.id,
          contractNo: contract.contractNo,
          reparseJobId: job.id,
          referencePackageId: job.referencePackageId,
          referencePackageCode: job.referencePackageCode,
          referencePackageVersion: job.referencePackageVersion,
          referenceBindingMode: job.referenceBindingMode,
          referenceBindingStatus: job.referenceBindingStatus
        }
      })
      job = await this.reparseJobRepository.save({
        ...job,
        status: toStoredReparseJobStatus(task.status, 'running'),
        dispatchMode: 'backend',
        taskId: task.taskId,
        executionId: task.executionId,
        conversationId: task.conversationId ?? job.conversationId,
        clientMessageId: bomArtifactSlug(`contract-reparse:${job.id}`),
        startedAt: new Date()
      })
      return toReparseJobInfo(job)
    } catch (error) {
      const failed = await this.reparseJobRepository.save({
        ...job,
        status: 'failed',
        errorMessage: error instanceof Error ? error.message : String(error),
        finishedAt: new Date()
      })
      return Promise.reject(Object.assign(error instanceof Error ? error : new Error(String(error)), { job: failed }))
    }
  }

  async prepareReparseChatMessage(
    scope: BomDocumentScope,
    input: ContractReparseTarget
  ): Promise<BomContractReparseChatMessage> {
    const { contract, files, job } = await this.createReparseJobContext(scope, input)
    const clientMessageId = bomArtifactSlug(`contract-reparse:${job.id}`)
    const saved = await this.reparseJobRepository.save({
      ...job,
      clientMessageId
    })

    return {
      job: toReparseJobInfo(saved),
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: buildContractReparsePrompt(contract, saved),
        clientMessageId,
        files,
        attachments: files.map(toChatAttachment).filter((item): item is BomContractReparseChatMessage['payload']['attachments'][number] => Boolean(item)),
        references: files.map((file, index) => toChatFileReference(file, index)),
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'reparse_contract_document',
            contractId: contract.id,
            contractNo: contract.contractNo,
            reparseJobId: saved.id,
            referencePackageId: saved.referencePackageId,
            referencePackageCode: saved.referencePackageCode,
            referencePackageVersion: saved.referencePackageVersion,
            referenceBindingMode: saved.referenceBindingMode,
            referenceBindingStatus: saved.referenceBindingStatus
          }
        }
      }
    }
  }

  async markReparseJobDispatched(
    scope: BomDocumentScope,
    input: {
      reparseJobId?: string
      contractId?: string
      conversationId?: string
      threadId?: string
      clientMessageId?: string
    }
  ): Promise<BomContractReparseJobInfo> {
    const job = await this.findReparseJob(scope, input)
    const saved = await this.reparseJobRepository.save({
      ...job,
      status: 'running',
      dispatchMode: 'chatkit',
      conversationId: optionalInputString(input.conversationId) ?? job.conversationId,
      threadId: optionalInputString(input.threadId) ?? job.threadId,
      clientMessageId: optionalInputString(input.clientMessageId) ?? job.clientMessageId,
      startedAt: job.startedAt ?? new Date()
    })

    return toReparseJobInfo(saved)
  }

  async getContractForMatch(
    scope: BomDocumentScope,
    input: { contractId?: string; contractNo?: string }
  ): Promise<{ contract: BomContractInfo; products: BomContractProductLine[] }> {
    const contract = input.contractId
      ? await this.contractRepository.findOne({
          where: {
            id: input.contractId,
            ...this.scopeWhere(scope),
            status: 'parsed'
          }
        })
      : input.contractNo
        ? await this.contractRepository.findOne({
            where: {
              ...this.scopeWhere(scope),
              contractNo: input.contractNo,
              status: 'parsed'
            },
            order: {
              updatedAt: 'DESC'
            }
          })
        : null

    if (!contract) {
      throw new NotFoundException('Parsed contract was not found')
    }
    if (!contract.products?.length) {
      throw new BadRequestException(`Parsed contract '${contract.contractNo}' has no product rows`)
    }

    return {
      contract: toContractInfo(contract, true),
      products: this.technicalAnalysisService
        ? await this.technicalAnalysisService.enrichProductsForMatch(scope, contract)
        : contract.products
    }
  }

  async rebuildTechnicalDifferences(scope: BomDocumentScope, input: { contractId?: string; contractNo?: string }) {
    if (!this.technicalAnalysisService) {
      throw new BadRequestException('Contract technical analysis service is not available')
    }
    const contract = await this.findContract(scope, input)
    return this.technicalAnalysisService.rebuildByContractId(scope, contract)
  }

  async reviewTechnicalDifference(
    scope: BomDocumentScope,
    differenceId: string,
    input: {
      status: BomContractTechnicalDifferenceStatus
      reviewComment?: string
    }
  ) {
    if (!this.technicalAnalysisService) {
      throw new BadRequestException('Contract technical analysis service is not available')
    }
    return this.technicalAnalysisService.reviewDifference(scope, differenceId, input)
  }

  async failReparseJob(
    scope: BomDocumentScope,
    input: { reparseJobId?: string; contractId?: string; errorMessage?: string }
  ): Promise<BomContractReparseJobInfo> {
    const job = await this.findReparseJob(scope, input)
    const saved = await this.reparseJobRepository.save({
      ...job,
      status: 'failed',
      errorMessage: optionalInputString(input.errorMessage) ?? 'Contract reparse failed',
      finishedAt: new Date()
    })
    return toReparseJobInfo(saved)
  }

  private async completeReparseJob(scope: BomDocumentScope, reparseJobId: string, contract: BomContractDocument) {
    const job = await this.findReparseJob(scope, { reparseJobId, contractId: contract.id })
    await this.reparseJobRepository.save({
      ...job,
      contractId: contract.id,
      contractNo: contract.contractNo,
      status: 'succeeded',
      finishedAt: new Date()
    })
  }

  private async completeLatestOpenReparseJob(scope: BomDocumentScope, contract: BomContractDocument) {
    if (!contract.id) {
      return
    }
    const job = await this.findLatestOpenReparseJob(scope, contract.id)
    if (!job) {
      return
    }
    await this.reparseJobRepository.save({
      ...job,
      contractId: contract.id,
      contractNo: contract.contractNo,
      status: 'succeeded',
      errorMessage: undefined,
      finishedAt: new Date()
    })
  }

  private async findLatestOpenReparseJob(scope: BomDocumentScope, contractId: string) {
    const where = {
      ...this.scopeWhere(scope),
      contractId
    }
    return (
      (await this.reparseJobRepository.findOne({
        where: {
          ...where,
          status: 'running'
        },
        order: {
          createdAt: 'DESC'
        }
      })) ??
      (await this.reparseJobRepository.findOne({
        where: {
          ...where,
          status: 'queued'
        },
        order: {
          createdAt: 'DESC'
        }
      }))
    )
  }

  private async findContract(scope: BomDocumentScope, input: { contractId?: string; contractNo?: string }) {
    const contract = input.contractId
      ? await this.contractRepository.findOne({
          where: {
            id: input.contractId,
            ...this.scopeWhere(scope)
          }
        })
      : input.contractNo
        ? await this.contractRepository.findOne({
            where: {
              ...this.scopeWhere(scope),
              contractNo: input.contractNo
            },
            order: {
              updatedAt: 'DESC'
            }
          })
        : null
    if (!contract) {
      throw new NotFoundException('Contract was not found')
    }
    return contract
  }

  private async findMutableContract(scope: BomDocumentScope, input: { contractId?: string; contractNo?: string }) {
    const contract = input.contractId
      ? await this.contractRepository.findOne({
          where: {
            id: input.contractId,
            ...this.scopeWhere(scope)
          }
        })
      : input.contractNo
        ? await this.contractRepository.findOne({
            where: {
              ...this.scopeWhere(scope),
              contractNo: input.contractNo
            },
            order: {
              updatedAt: 'DESC'
            }
          })
        : null
    if (!contract) {
      throw new NotFoundException('Parsed contract was not found. Call bom_upsert_parsed_contract first.')
    }
    return contract
  }

  private async findReparseJob(
    scope: BomDocumentScope,
    input: { reparseJobId?: string; contractId?: string }
  ): Promise<BomContractReparseJob> {
    const reparseJobId = optionalInputString(input.reparseJobId)
    const contractId = optionalInputString(input.contractId)
    const job = reparseJobId
      ? await this.reparseJobRepository.findOne({
          where: {
            id: reparseJobId,
            ...this.scopeWhere(scope)
          }
        })
      : contractId
        ? await this.reparseJobRepository.findOne({
            where: {
              contractId,
              ...this.scopeWhere(scope)
            },
            order: {
              createdAt: 'DESC'
            }
          })
        : null
    if (!job) {
      throw new NotFoundException('Contract reparse job was not found')
    }
    return job
  }

  private async createReparseJobContext(
    scope: BomDocumentScope,
    input: ContractReparseTarget
  ): Promise<{ contract: BomContractDocument; files: AgentMiddlewareAssistantTaskFile[]; job: BomContractReparseJob }> {
    const existingJob = optionalInputString(input.reparseJobId)
      ? await this.findReparseJob(scope, { reparseJobId: input.reparseJobId, contractId: input.contractId })
      : null
    let contract = await this.findContract(scope, {
      contractId: existingJob?.contractId ?? input.contractId,
      contractNo: existingJob?.contractNo ?? input.contractNo
    })
    const sourceDocuments = existingJob?.sourceDocuments?.length
      ? existingJob.sourceDocuments
      : contract.sourceDocuments ?? []
    const files = sourceDocuments
      .map(toAssistantTaskFile)
      .filter((file): file is AgentMiddlewareAssistantTaskFile => Boolean(file))
    if (!files.length) {
      throw new BadRequestException('合同缺少原始文件引用，请重新上传或重新识别后再重新解析')
    }
    const referenceBinding = await this.resolveContractReferenceBinding(scope, contract, contract, {
      referencePackageId: input.referencePackageId ?? existingJob?.referencePackageId,
      referencePackageCode: input.referencePackageCode ?? existingJob?.referencePackageCode,
      referencePackageVersion: input.referencePackageVersion ?? existingJob?.referencePackageVersion,
      referenceBindingMode: input.referenceBindingMode ?? existingJob?.referenceBindingMode,
      forceReferencePackage: input.forceReferencePackage
    })
    const hasSupplementalSources = hasSupplementalContractSourceDocuments(sourceDocuments)
    if (this.referenceLibraryService && !hasSupplementalSources && referenceBinding.referenceBindingStatus !== 'resolved') {
      throw new BadRequestException(
        [
          '当前合同只包含合同文件，请先选择技术协议资料库，或同时上传技术协议、图纸、图片等对比资料后再重新解析。',
          referenceBinding.referenceBindingReason
        ]
          .filter(Boolean)
          .join(' ')
      )
    }
    if (contractReferenceBindingChanged(contract, referenceBinding)) {
      contract = await this.contractRepository.save(
        this.contractRepository.create({
          ...contract,
          ...referenceBinding
        })
      )
    }

    const job =
      existingJob ??
      (await this.reparseJobRepository.save(
        this.reparseJobRepository.create({
          tenantId: scope.tenantId,
          organizationId: scope.organizationId ?? undefined,
          createdById: scope.userId ?? undefined,
          assistantId: scope.assistantId ?? undefined,
          conversationId: scope.conversationId ?? undefined,
          contractId: contract.id,
          contractNo: contract.contractNo,
          status: 'queued',
          sourceDocuments,
          ...referenceBinding
        })
      ))
    const savedJob = contractReferenceBindingChanged(job as BomContractDocument, referenceBinding)
      ? await this.reparseJobRepository.save(
          this.reparseJobRepository.create({
            ...job,
            ...referenceBinding
          })
        )
      : job

    return {
      contract,
      files,
      job: savedJob
    }
  }

  private async decorateReparseJobs(
    scope: BomDocumentScope,
    items: BomContractOption[],
    syncOptions: ContractReparseSyncOptions = {}
  ) {
    const contractIds = items.map((item) => item.id).filter(Boolean)
    if (!contractIds.length) {
      return items
    }
    const jobs = await this.reparseJobRepository.find({
      where: {
        ...this.scopeWhere(scope),
        contractId: In(contractIds)
      },
      order: {
        createdAt: 'DESC'
      }
    })
    const syncedJobs = await Promise.all(jobs.map((job) => this.syncReparseJobStatus(scope, job, syncOptions)))
    const latestByContractId = new Map<string, BomContractReparseJob>()
    syncedJobs.forEach((job) => {
      if (job.contractId && !latestByContractId.has(job.contractId)) {
        latestByContractId.set(job.contractId, job)
      }
    })
    return items.map((item) => ({
      ...item,
      reparseJob: latestByContractId.has(item.id) ? toReparseJobInfo(latestByContractId.get(item.id)!) : item.reparseJob
    }))
  }

  private async syncReparseJobStatus(
    scope: BomDocumentScope,
    job: BomContractReparseJob,
    options: ContractReparseSyncOptions
  ): Promise<BomContractReparseJob> {
    if (job.status !== 'running' && job.status !== 'queued') {
      return job
    }
    const reconciledJob = await this.reconcileParsedContractReparseJob(scope, job)
    if (reconciledJob.status !== job.status) {
      return reconciledJob
    }
    if (!options.assistantTask?.getTaskStatus) {
      return reconciledJob
    }
    if (
      !reconciledJob.conversationId &&
      !reconciledJob.threadId &&
      !reconciledJob.taskId &&
      !reconciledJob.executionId &&
      !reconciledJob.clientMessageId
    ) {
      return reconciledJob
    }

    const startedAt = reconciledJob.startedAt ?? reconciledJob.updatedAt ?? reconciledJob.createdAt
    if (isWithinGracePeriod(startedAt, REPARSE_JOB_STATUS_SYNC_GRACE_MS)) {
      return reconciledJob
    }

    let status: AgentMiddlewareAssistantTaskResult | null = null
    try {
      status = await options.assistantTask.getTaskStatus({
        taskId: reconciledJob.taskId,
        executionId: reconciledJob.executionId,
        conversationId: reconciledJob.conversationId,
        threadId: reconciledJob.threadId,
        clientMessageId: reconciledJob.clientMessageId,
        xpertId: options.xpertId ?? scope.assistantId ?? undefined
      })
    } catch {
      return reconciledJob
    }
    if (!status) {
      return reconciledJob
    }
    if (status.status === 'running' || status.status === 'queued' || status.status === 'unknown') {
      return this.reparseJobRepository.save({
        ...reconciledJob,
        taskId: optionalInputString(status.taskId) ?? reconciledJob.taskId,
        executionId: optionalInputString(status.executionId) ?? reconciledJob.executionId,
        conversationId: optionalInputString(status.conversationId) ?? reconciledJob.conversationId,
        threadId: optionalInputString(status.threadId) ?? reconciledJob.threadId
      })
    }

    const errorMessage =
      status.status === 'failed'
        ? optionalInputString(status.errorMessage) ?? 'Assistant reparse conversation failed before saving parsed contract data'
        : status.status === 'interrupted'
          ? 'Assistant reparse conversation was interrupted before saving parsed contract data'
          : 'Assistant reparse conversation ended without calling bom_finalize_parsed_contract'

    return this.reparseJobRepository.save({
      ...reconciledJob,
      status: 'failed',
      taskId: optionalInputString(status.taskId) ?? reconciledJob.taskId,
      executionId: optionalInputString(status.executionId) ?? reconciledJob.executionId,
      conversationId: optionalInputString(status.conversationId) ?? reconciledJob.conversationId,
      threadId: optionalInputString(status.threadId) ?? reconciledJob.threadId,
      errorMessage,
      finishedAt: new Date()
    })
  }

  private async reconcileParsedContractReparseJob(
    scope: BomDocumentScope,
    job: BomContractReparseJob
  ): Promise<BomContractReparseJob> {
    if (!job.contractId || (job.status !== 'running' && job.status !== 'queued')) {
      return job
    }
    const contract = await this.contractRepository.findOne({
      where: {
        ...this.scopeWhere(scope),
        id: job.contractId,
        status: 'parsed'
      }
    })
    if (!contract?.products?.length || !isContractUpdatedAfterJob(contract, job)) {
      return job
    }
    return this.reparseJobRepository.save({
      ...job,
      contractNo: contract.contractNo ?? job.contractNo,
      status: 'succeeded',
      errorMessage: undefined,
      finishedAt: new Date()
    })
  }

  private async resolveContractReferenceBinding(
    scope: BomDocumentScope,
    existing: BomContractDocument | null | undefined,
    contract: BomContractInfo,
    input: {
      referencePackageId?: string
      referencePackageCode?: string
      referencePackageVersion?: string
      referenceBindingMode?: BomContractReferenceBindingMode
      forceReferencePackage?: boolean
    } = {}
  ): Promise<ReferenceBindingSnapshot> {
    const requestedPackageId = optionalInputString(input.referencePackageId)
    const requestedPackageCode = optionalInputString(input.referencePackageCode)
    const requestedPackageVersion = optionalInputString(input.referencePackageVersion)
    const requestedBindingMode = normalizeReferenceBindingMode(input.referenceBindingMode)
    const hasExplicitSelection = Boolean(requestedPackageId || requestedPackageCode)
    const sourceDocuments = contract.sourceDocuments ?? existing?.sourceDocuments ?? []
    const hasSupplementalSources = hasSupplementalContractSourceDocuments(sourceDocuments)

    if (hasExplicitSelection) {
      if (!this.referenceLibraryService) {
        return {
          referencePackageId: requestedPackageId ?? existing?.referencePackageId,
          referencePackageCode: requestedPackageCode ?? existing?.referencePackageCode,
          referencePackageVersion: requestedPackageVersion ?? existing?.referencePackageVersion,
          referenceBindingMode: requestedBindingMode ?? 'reference_package',
          referenceBindingStatus: 'resolved',
          referenceBindingReason: 'Reference package was selected but package metadata could not be resolved in this runtime.'
        }
      }
      const referencePackage = await this.referenceLibraryService.resolveReferencePackageSelection(scope, {
        packageId: requestedPackageId,
        packageCode: requestedPackageCode,
        packageVersion: requestedPackageVersion
      })
      return referencePackageBindingFromPackage(
        referencePackage,
        requestedBindingMode ?? 'reference_package',
        'Reference package was selected for contract technical comparison.'
      )
    }

    if (!input.forceReferencePackage && hasResolvedReferenceBinding(existing)) {
      return copyReferenceBinding(existing)
    }

    if (!input.forceReferencePackage && hasSupplementalSources) {
      return {
        referencePackageId: undefined,
        referencePackageCode: undefined,
        referencePackageVersion: undefined,
        referencePackageName: undefined,
        referenceBindingMode: requestedBindingMode ?? 'uploaded_sources',
        referenceBindingStatus: 'resolved',
        referenceBindingReason:
          'The uploaded contract package includes technical agreement, drawing, image, or other supplemental source documents.'
      }
    }

    if (this.referenceLibraryService) {
      const candidates = await this.referenceLibraryService.findActiveReferencePackagesForContract(scope, contract)
      if (candidates.length === 1) {
        return referencePackageBindingFromPackage(
          candidates[0],
          requestedBindingMode ?? 'auto_matched',
          'Reference package was automatically matched from contract number, customer, project, or end-customer fields.'
        )
      }
      if (candidates.length > 1) {
        return {
          referencePackageId: undefined,
          referencePackageCode: undefined,
          referencePackageVersion: undefined,
          referencePackageName: undefined,
          referenceBindingMode: 'none',
          referenceBindingStatus: 'ambiguous',
          referenceBindingReason: `Multiple active reference packages matched this contract: ${candidates
            .slice(0, 5)
            .map((item) => [item.packageCode, item.version, item.customerName, item.projectNo].filter(Boolean).join('/'))
            .join(', ')}. Please select one before technical comparison.`
        }
      }
    }

    return {
      referencePackageId: undefined,
      referencePackageCode: undefined,
      referencePackageVersion: undefined,
      referencePackageName: undefined,
      referenceBindingMode: 'none',
      referenceBindingStatus: 'missing',
      referenceBindingReason:
        'No technical agreement/drawing/image sources were uploaded with this contract and no active reference package was selected or uniquely matched.'
    }
  }

  private scopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? IsNull()
    }
  }
}

function mergeContractProductsByLineNo(
  existingProducts: BomContractProductLine[],
  incomingProducts: BomContractProductLine[]
): BomContractProductLine[] {
  const byLineNo = new Map<string, BomContractProductLine>()
  existingProducts.forEach((product, index) => {
    const lineNo = normalizeProductLineNo(product.lineNo) ?? String(index + 1)
    byLineNo.set(lineNo, {
      ...product,
      lineNo: product.lineNo ?? lineNo
    })
  })

  incomingProducts.forEach((product) => {
    const lineNo = normalizeProductLineNo(product.lineNo)
    if (!lineNo) {
      return
    }
    const existing = byLineNo.get(lineNo)
    byLineNo.set(lineNo, existing ? mergeContractProductLine(existing, product) : { ...product, lineNo })
  })

  return [...byLineNo.values()].sort(compareProductLineNo)
}

function mergeContractProductLine(
  existing: BomContractProductLine,
  incoming: BomContractProductLine
): BomContractProductLine {
  const merged: BomContractProductLine = { ...existing }
  const target = merged as Record<string, unknown>
  Object.entries(incoming).forEach(([key, value]) => {
    if (value !== undefined) {
      target[key] = value
    }
  })
  return merged
}

function compareProductLineNo(left: BomContractProductLine, right: BomContractProductLine) {
  const leftKey = normalizeProductLineNo(left.lineNo) ?? ''
  const rightKey = normalizeProductLineNo(right.lineNo) ?? ''
  const leftNumber = Number(leftKey)
  const rightNumber = Number(rightKey)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }
  return leftKey.localeCompare(rightKey, undefined, { numeric: true, sensitivity: 'base' })
}

function normalizeProductLineNo(value: string | number | undefined) {
  return value == null ? undefined : String(value).trim() || undefined
}

function hasOwn(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function hasSupplementalContractSourceDocuments(sourceDocuments: BomContractSourceDocument[]) {
  return sourceDocuments.some((document) => {
    if (document.role && document.role !== 'contract') {
      return true
    }
    const text = [document.name, document.mimeType, document.textDigest].filter(Boolean).join(' ').toLowerCase()
    return /technical|agreement|drawing|image|diagram|datasheet|spec|协议|技术|图纸|图片|图像|数据表|规范|要求/.test(text)
  })
}

function hasResolvedReferenceBinding(
  contract: BomContractDocument | null | undefined
): contract is BomContractDocument {
  return Boolean(
    contract &&
      contract.referenceBindingStatus === 'resolved' &&
      (optionalInputString(contract.referencePackageId) ||
        optionalInputString(contract.referencePackageCode) ||
        contract.referenceBindingMode === 'uploaded_sources')
  )
}

function copyReferenceBinding(source: BomContractDocument | BomContractReparseJob): ReferenceBindingSnapshot {
  return {
    referencePackageId: source.referencePackageId,
    referencePackageCode: source.referencePackageCode,
    referencePackageVersion: source.referencePackageVersion,
    referencePackageName: source.referencePackageName,
    referenceBindingMode: source.referenceBindingMode,
    referenceBindingStatus: source.referenceBindingStatus,
    referenceBindingReason: source.referenceBindingReason
  }
}

function referencePackageBindingFromPackage(
  referencePackage: BomReferencePackage,
  mode: BomContractReferenceBindingMode,
  reason: string
): ReferenceBindingSnapshot {
  return {
    referencePackageId: referencePackage.id,
    referencePackageCode: referencePackage.packageCode,
    referencePackageVersion: referencePackage.version,
    referencePackageName: referencePackage.name,
    referenceBindingMode: mode,
    referenceBindingStatus: 'resolved',
    referenceBindingReason: reason
  }
}

function contractReferenceBindingChanged(
  source: Pick<
    BomContractDocument,
    | 'referencePackageId'
    | 'referencePackageCode'
    | 'referencePackageVersion'
    | 'referencePackageName'
    | 'referenceBindingMode'
    | 'referenceBindingStatus'
    | 'referenceBindingReason'
  >,
  next: ReferenceBindingSnapshot
) {
  return (
    source.referencePackageId !== next.referencePackageId ||
    source.referencePackageCode !== next.referencePackageCode ||
    source.referencePackageVersion !== next.referencePackageVersion ||
    source.referencePackageName !== next.referencePackageName ||
    source.referenceBindingMode !== next.referenceBindingMode ||
    source.referenceBindingStatus !== next.referenceBindingStatus ||
    source.referenceBindingReason !== next.referenceBindingReason
  )
}

function normalizeReferenceBindingMode(value: BomContractReferenceBindingMode | string | undefined) {
  return value === 'uploaded_sources' || value === 'reference_package' || value === 'auto_matched' || value === 'none'
    ? value
    : undefined
}

function toAssistantTaskFile(document: BomContractSourceDocument): AgentMiddlewareAssistantTaskFile | null {
  const fileAssetId = optionalInputString(document.fileAssetId) ?? optionalInputString(document.fileId)
  const storageFileId = optionalInputString(document.storageFileId)
  if (!fileAssetId && !storageFileId) {
    return null
  }
  return {
    role: document.role,
    name: document.name,
    originalName: document.name,
    fileId: fileAssetId,
    fileAssetId,
    storageFileId,
    mimeType: document.mimeType,
    size: document.size
  }
}

function toChatAttachment(file: AgentMiddlewareAssistantTaskFile): BomContractReparseChatMessage['payload']['attachments'][number] | null {
  const id = optionalInputString(file.fileAssetId) ?? optionalInputString(file.fileId) ?? optionalInputString(file.id) ?? optionalInputString(file.storageFileId)
  if (!id) {
    return null
  }
  return {
    type: 'file',
    id,
    name: optionalInputString(file.name) ?? optionalInputString(file.originalName) ?? 'source-document',
    mime_type: optionalInputString(file.mimeType) ?? optionalInputString(file.mimetype) ?? 'application/octet-stream'
  }
}

function toChatFileReference(
  file: AgentMiddlewareAssistantTaskFile,
  index: number
): BomContractReparseChatMessage['payload']['references'][number] {
  const fileId = optionalInputString(file.fileAssetId) ?? optionalInputString(file.fileId) ?? optionalInputString(file.storageFileId) ?? '-'
  const name = optionalInputString(file.name) ?? optionalInputString(file.originalName) ?? `source-document-${index + 1}`
  const role = optionalInputString(file.role) ?? 'other'
  return {
    type: 'quote',
    label: name,
    source: 'BOM contract source document',
    text: [
      `Source document ${index + 1}`,
      `role=${role}`,
      `name=${name}`,
      `fileId=${fileId}`,
      `mimeType=${optionalInputString(file.mimeType) ?? optionalInputString(file.mimetype) ?? '-'}`,
      `size=${file.size ?? '-'}`
    ].join('\n')
  }
}

function buildContractReparsePrompt(contract: BomContractDocument, job: BomContractReparseJob) {
  const sourceSummary = ((job.sourceDocuments?.length ? job.sourceDocuments : contract.sourceDocuments) ?? [])
    .map((document, index) => {
      const fileId = document.fileAssetId ?? document.fileId ?? document.storageFileId ?? '-'
      return `${index + 1}. role=${document.role}; name=${document.name ?? '-'}; fileId=${fileId}; pages=${document.pages ?? '-'}`
    })
    .join('\n')
  const referenceBinding = {
    referencePackageId: job.referencePackageId ?? contract.referencePackageId,
    referencePackageCode: job.referencePackageCode ?? contract.referencePackageCode,
    referencePackageVersion: job.referencePackageVersion ?? contract.referencePackageVersion,
    referencePackageName: job.referencePackageName ?? contract.referencePackageName,
    referenceBindingMode: job.referenceBindingMode ?? contract.referenceBindingMode,
    referenceBindingStatus: job.referenceBindingStatus ?? contract.referenceBindingStatus,
    referenceBindingReason: job.referenceBindingReason ?? contract.referenceBindingReason
  }
  const referenceSummary = [
    `packageId=${referenceBinding.referencePackageId ?? '-'}`,
    `packageCode=${referenceBinding.referencePackageCode ?? '-'}`,
    `packageVersion=${referenceBinding.referencePackageVersion ?? '-'}`,
    `packageName=${referenceBinding.referencePackageName ?? '-'}`,
    'knowledgebaseId=由资料包绑定，不由用户提供',
    `bindingMode=${referenceBinding.referenceBindingMode ?? '-'}`,
    `bindingStatus=${referenceBinding.referenceBindingStatus ?? '-'}`,
    `bindingReason=${referenceBinding.referenceBindingReason ?? '-'}`
  ].join('\n')

  return [
    '请重新解析这份 BOM 合同包，并直接覆盖插件中已保存的结构化合同数据。',
    '',
    `合同ID：${contract.id}`,
    `重新解析任务ID：${job.id}`,
    `当前合同编号：${contract.contractNo}`,
    '',
    '你必须读取本消息附带的合同正文、技术协议、图纸等文件，重新抽取完整合同成品行；不要只输出差异。',
    '你必须把合同备注中的技术要求、技术协议、图纸、本次上传图片或绑定技术协议资料库中的适用条款抽取为 technicalAttributes，并比较生成 technicalDifferences。',
    '如果来源文件中包含技术协议、图纸、图片或数据表，优先使用这些本次上传资料做对比；如果同时绑定了合同资料包，则资料包只作为补充和一致性校验。',
    '如果本次来源文件只有合同文件，必须使用下面绑定的 reference package 检索技术要求，不能因为未上传独立技术协议/图纸就结束技术差异分析。',
    '调用 bom_search_reference_requirements 或 bom_compare_contract_line_with_reference_package 时必须提供 packageId 或 packageCode，并且在需要知识库兜底、原文证据、图表/图片/页面细节时必须提供具体 query；不要只传 packageCode 而省略 query。',
    '普通合同处理默认只把 confirmed/active 资料库要求当作正式规则；pending 只可作为待复核线索，不可直接当作已确认结论。',
    '每个 technicalAttribute 必须尽量带 sourceRole、sourceDocumentName、page、sourceLocation 和 evidenceText；sourceLocation 用于保存条款号、表格行、段落、图纸区域或 sheet/cell 范围。',
    '每个 technicalDifference 的 agreementValue 若来自技术协议或图纸，必须尽量在 agreementAttributes 中保存对应的结构化来源属性；remarkValue 若来自合同备注，尽量在 remarkAttribute 中保存来源属性。',
    '比较时要理解适用范围，例如“第一至四项技术协议”只适用于第1到第4行，“第19项图纸”只适用于第19行。',
    '必须且只能在本次重解析开始时调用一次 bom_upsert_parsed_contract 保存合同头，并传入 replaceContractId。',
    '注意：bom_upsert_parsed_contract 会重置该合同已保存的 product lines；一旦开始调用 bom_upsert_contract_product_line 保存行，严禁再次调用 bom_upsert_parsed_contract，否则会清空阶段性成品行成果。',
    '然后按 lineNo 顺序逐行串行调用 bom_upsert_contract_product_line；每次只保存一个 product line，必须等待上一次工具返回后再调用下一行，严禁并发/批量并行调用；product 内必须显式包含 technicalAttributes 和 technicalDifferences；没有技术属性或差异时也要传空数组。',
    '全部成品行保存完成后，最后调用 bom_finalize_parsed_contract，并传入 contractId 和 reparseJobId。',
    '如果无法完成解析，必须调用 bom_report_contract_reparse_failure，并说明失败原因。',
    '',
    '调用 bom_upsert_parsed_contract 时请使用：',
    `replaceContractId=${contract.id}`,
    '',
    '调用 bom_finalize_parsed_contract 时请使用：',
    `reparseJobId=${job.id}`,
    '',
    '绑定合同资料包：',
    referenceSummary,
    '',
    '来源文件：',
    sourceSummary || '-'
  ].join('\n')
}

function toReparseJobInfo(job: BomContractReparseJob): BomContractReparseJobInfo {
  return {
    id: job.id,
    contractId: job.contractId,
    contractNo: job.contractNo,
    status: job.status ?? 'queued',
    dispatchMode: job.dispatchMode,
    taskId: job.taskId,
    executionId: job.executionId,
    conversationId: job.conversationId,
    threadId: job.threadId,
    clientMessageId: job.clientMessageId,
    errorMessage: job.errorMessage,
    referencePackageId: job.referencePackageId,
    referencePackageCode: job.referencePackageCode,
    referencePackageVersion: job.referencePackageVersion,
    referencePackageName: job.referencePackageName,
    referenceBindingMode: job.referenceBindingMode,
    referenceBindingStatus: job.referenceBindingStatus,
    referenceBindingReason: job.referenceBindingReason,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  }
}

function findMatchingSourceDocument(
  sourceDocuments: BomContractSourceDocument[],
  requested?: BomContractSourceDocument
): BomContractSourceDocument | null {
  if (!requested || !sourceDocuments.length) {
    return null
  }

  return sourceDocuments.find((document) => sourceDocumentMatches(document, requested)) ?? null
}

function findDefaultPreviewableSourceDocument(contract: BomContractDocument): BomContractSourceDocument | null {
  const previewableDocuments = (contract.sourceDocuments ?? []).filter(hasPreviewableSourceDocumentReference)
  const contractDocumentName = normalizeDocumentName(contract.documentName)
  if (contractDocumentName) {
    const exactContractDocuments = previewableDocuments.filter(
      (document) => document.role === 'contract' && normalizeDocumentName(document.name) === contractDocumentName
    )
    if (exactContractDocuments.length === 1) {
      return exactContractDocuments[0]
    }
  }
  const contractDocuments = previewableDocuments.filter((document) => document.role === 'contract')
  if (contractDocuments.length === 1) {
    return contractDocuments[0]
  }
  if (previewableDocuments.length > 1) {
    throw new BadRequestException('sourceDocument is required when multiple previewable source documents exist')
  }
  return previewableDocuments[0] ?? null
}

function hasPreviewableSourceDocumentReference(document: BomContractSourceDocument) {
  return Boolean(
    optionalInputString(document.fileAssetId) ||
      optionalInputString(document.fileId) ||
      optionalInputString(document.storageFileId) ||
      optionalInputString(document.url) ||
      optionalInputString(document.fileUrl) ||
      optionalInputString(document.previewUrl)
  )
}

function sourceDocumentMatches(document: BomContractSourceDocument, requested: BomContractSourceDocument) {
  const requestedIds = [
    requested.fileAssetId,
    requested.fileId,
    requested.storageFileId,
    requested.hash,
    requested.url,
    requested.fileUrl,
    requested.previewUrl
  ]
    .map(optionalInputString)
    .filter(Boolean)
  const documentIds = new Set(
    [
      document.fileAssetId,
      document.fileId,
      document.storageFileId,
      document.hash,
      document.url,
      document.fileUrl,
      document.previewUrl
    ]
      .map(optionalInputString)
      .filter(Boolean)
  )

  if (requestedIds.some((id) => documentIds.has(id))) {
    return true
  }

  const requestedName = normalizeDocumentName(requested.name)
  const documentName = normalizeDocumentName(document.name)
  return Boolean(
    requestedName &&
      documentName &&
      requestedName === documentName &&
      (!requested.role || requested.role === document.role)
  )
}

function toContractOption(entity: BomContractDocument): BomContractOption {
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
    contract: toContractInfo(entity, false),
    products: entity.products ?? [],
    referencePackageId: entity.referencePackageId,
    referencePackageCode: entity.referencePackageCode,
    referencePackageVersion: entity.referencePackageVersion,
    referencePackageName: entity.referencePackageName,
    referenceBindingMode: entity.referenceBindingMode,
    referenceBindingStatus: entity.referenceBindingStatus,
    referenceBindingReason: entity.referenceBindingReason,
    technicalSummary: (entity as BomContractDocument & { technicalSummary?: BomContractOption['technicalSummary'] }).technicalSummary
  }
}

function toContractInfo(entity: BomContractDocument, includeDocumentText: boolean): BomContractInfo {
  return {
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
    ...(includeDocumentText ? { documentText: entity.documentText } : {})
  }
}

function optionalInputString(value: string | null | undefined) {
  return value?.trim() || undefined
}

function normalizeDocumentName(value: string | null | undefined) {
  return value?.trim().toLocaleLowerCase() || ''
}

function hashDocument(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

function normalizePositiveInteger(value: unknown, fallback: number) {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function isWithinGracePeriod(value: unknown, graceMs: number) {
  if (!value) {
    return false
  }
  const timestamp = value instanceof Date ? value.getTime() : new Date(String(value)).getTime()
  return Number.isFinite(timestamp) && Date.now() - timestamp < graceMs
}

function isContractUpdatedAfterJob(contract: BomContractDocument, job: BomContractReparseJob) {
  const contractUpdatedAt = toTimestamp(contract.updatedAt)
  const jobStartedAt = toTimestamp(job.startedAt ?? job.createdAt ?? job.updatedAt)
  return contractUpdatedAt != null && jobStartedAt != null && contractUpdatedAt > jobStartedAt
}

function toTimestamp(value: unknown) {
  if (!value) {
    return undefined
  }
  const timestamp = value instanceof Date ? value.getTime() : new Date(String(value)).getTime()
  return Number.isFinite(timestamp) ? timestamp : undefined
}

function normalizeContractSortBy(value: unknown) {
  return ['updatedAt', 'createdAt', 'contractNo', 'signedDate'].includes(String(value)) ? String(value) : 'updatedAt'
}

function toStoredReparseJobStatus(
  status: AgentMiddlewareAssistantTaskResult['status'] | undefined,
  fallback: BomContractReparseJobStatus
): BomContractReparseJobStatus {
  if (status === 'queued' || status === 'running' || status === 'succeeded' || status === 'failed') {
    return status
  }
  return fallback
}
