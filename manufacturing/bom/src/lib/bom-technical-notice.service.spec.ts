import { BomTechnicalNoticeService } from './bom-technical-notice.service'
import { BomMaterialItem, BomMaterialMaster, BomTechnicalNotice, BomTechnicalNoticeChangeLine } from './entities'
import type { BomDocumentScope } from './types'

class MemoryRepository<T extends { id?: string }> {
  public items: T[]
  public manager?: {
    transaction: <R>(callback: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<R>) => Promise<R>
  }
  private sequence = 1

  constructor(
    private readonly prefix: string,
    items: T[] = []
  ) {
    this.items = items
  }

  create(input: Partial<T>) {
    return { ...input } as T
  }

  async save(input: T | T[]) {
    if (Array.isArray(input)) {
      return Promise.all(input.map((item) => this.saveOne(item)))
    }
    return this.saveOne(input)
  }

  async findOne(options: { where?: Partial<T> | Array<Partial<T>>; order?: Partial<T> }) {
    return this.items.find((item) => matchesWhere(item, options.where)) ?? null
  }

  async find(options: { where?: Partial<T> | Array<Partial<T>>; order?: Partial<T>; take?: number } = {}) {
    const items = this.items.filter((item) => matchesWhere(item, options.where))
    return typeof options.take === 'number' ? items.slice(0, options.take) : items
  }

  async delete(where: Partial<T>) {
    const before = this.items.length
    this.items = this.items.filter((item) => !matchesWhere(item, where))
    return { affected: before - this.items.length }
  }

  private async saveOne(input: T) {
    const item = {
      ...input,
      id: input.id ?? `${this.prefix}-${this.sequence++}`
    } as T
    const index = this.items.findIndex((existing) => existing.id === item.id)
    if (index >= 0) {
      this.items[index] = item
    } else {
      this.items.push(item)
    }
    return item
  }
}

describe('BomTechnicalNoticeService', () => {
  const scope: BomDocumentScope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    userId: 'user-1'
  }

  function createService(seed: {
    notices?: BomTechnicalNotice[]
    lines?: BomTechnicalNoticeChangeLine[]
    materials?: BomMaterialMaster[]
    bomRoots?: BomMaterialItem[]
    materialGovernanceService?: unknown
  } = {}) {
    const noticeRepository = new MemoryRepository<BomTechnicalNotice>('notice', seed.notices ?? [])
    const changeLineRepository = new MemoryRepository<BomTechnicalNoticeChangeLine>('line', seed.lines ?? [])
    const materialMasterRepository = new MemoryRepository<BomMaterialMaster>('material', seed.materials ?? [])
    const materialItemRepository = new MemoryRepository<BomMaterialItem>('bom', seed.bomRoots ?? [])
    const materialMatcherService = {
      buildRuntime: jest.fn(async () => ({
        runId: 'run-1',
        scope,
        config: {
          defaultTopK: 5,
          maxTopK: 10,
          defaultRetrievalProvider: 'dual',
          defaultRetrievalMode: 'hybrid',
          recall: {
            expansionMultiplier: 4,
            minCandidates: 12,
            knowledgebaseThresholdPadding: 0.2
          },
          merge: {
            twoProviderBonus: 0.035,
            threeProviderBonus: 0.055
          },
          confidence: {
            autoRecommendThreshold: 0.85,
            reviewThreshold: 0.7
          },
          fieldWeights: {
            materialNo: 0.34,
            materialName: 0.2,
            specification: 0.14,
            aliases: 0.12,
            keywords: 0.08,
            category: 0.05,
            unit: 0.03,
            description: 0.04
          }
        },
        requestedRetrievalProvider: 'dual',
        retrievalProvider: 'dual',
        recallProviders: ['internal'],
        requestedRetrievalMode: 'hybrid',
        retrievalMode: undefined,
        knowledgebaseIds: [],
        topK: 5,
        scoreThreshold: undefined,
        warnings: []
      })),
      matchLine: jest.fn(async (line: BomTechnicalNoticeChangeLine) => {
        if (line.operationType === 'delete') {
          return {
            matchStatus: 'not_required',
            matchedMaterialMasterId: undefined,
            matchScore: undefined,
            matchRationale: 'Delete operation does not require a target material match.',
            matchCandidates: [],
            matchTrace: undefined,
            executedAt: new Date('2026-06-09T00:00:00.000Z')
          }
        }
        return {
          matchStatus: 'matched',
          matchedMaterialMasterId: 'material-1',
          matchScore: 1,
          matchRationale: 'Exact material number match.',
          matchCandidates: [
            {
              rank: 1,
              candidateKey: 'material:material-1',
              provider: 'internal',
              providers: ['internal'],
              materialMasterId: 'material-1',
              materialNo: 'MAT-NEW',
              materialName: '目标物料',
              specification: undefined,
              category: undefined,
              unit: '件',
              confidence: 1,
              score: 1,
              reason: 'Exact material number match.',
              evidence: [],
              retrievalScores: {
                internal: 1
              }
            }
          ],
          matchTrace: {
            runId: 'run-1',
            lineNo: String(line.lineNo ?? ''),
            requestedRetrievalProvider: 'dual',
            retrievalProvider: 'internal',
            recallProviders: ['internal'],
            knowledgebaseIds: [],
            requestedRetrievalMode: 'hybrid',
            retrievalMode: undefined,
            topK: 5,
            scoreThreshold: undefined,
            providers: [],
            merges: [],
            selectedCandidateKey: 'material:material-1',
            recommendedCandidateKey: 'material:material-1',
            finalDecision: 'auto_recommended',
            warnings: []
          },
          executedAt: new Date('2026-06-09T00:00:00.000Z')
        }
      }),
      reindexMaterialMastersToKnowledgebase: jest.fn(async () => [])
    }
    const manager = {
      transaction: async <R>(callback: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<R>) =>
        callback({
          getRepository: (entity: unknown) => {
            if (entity === BomTechnicalNotice) {
              return noticeRepository
            }
            if (entity === BomTechnicalNoticeChangeLine) {
              return changeLineRepository
            }
            if (entity === BomMaterialMaster) {
              return materialMasterRepository
            }
            if (entity === BomMaterialItem) {
              return materialItemRepository
            }
            throw new Error('Unsupported repository entity')
          }
        })
    }
    noticeRepository.manager = manager
    changeLineRepository.manager = manager
    materialMasterRepository.manager = manager
    materialItemRepository.manager = manager

    const service = new BomTechnicalNoticeService(
      noticeRepository as unknown as ConstructorParameters<typeof BomTechnicalNoticeService>[0],
      changeLineRepository as unknown as ConstructorParameters<typeof BomTechnicalNoticeService>[1],
      materialMasterRepository as unknown as ConstructorParameters<typeof BomTechnicalNoticeService>[2],
      materialItemRepository as unknown as ConstructorParameters<typeof BomTechnicalNoticeService>[3],
      materialMatcherService as unknown as ConstructorParameters<typeof BomTechnicalNoticeService>[4],
      seed.materialGovernanceService as ConstructorParameters<typeof BomTechnicalNoticeService>[5]
    )

    return {
      service,
      noticeRepository,
      changeLineRepository,
      materialMasterRepository,
      materialItemRepository
    }
  }

  it('upserts a technical notice and resets existing change lines for repeated parsing', async () => {
    const existingNotice: BomTechnicalNotice = {
      id: 'notice-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      noticeNo: 'TN-001',
      workOrderNo: 'WO-001',
      status: 'parsed'
    }
    const existingLine: BomTechnicalNoticeChangeLine = {
      id: 'line-old',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      noticeId: 'notice-1',
      lineNo: '1',
      operationType: 'replace',
      reviewStatus: 'pending',
      matchStatus: 'unmatched'
    }
    const { service, noticeRepository, changeLineRepository } = createService({
      notices: [existingNotice],
      lines: [existingLine]
    })

    const notice = await service.upsertTechnicalNotice(scope, {
      noticeNo: 'TN-001',
      workOrderNo: 'WO-001',
      productModel: 'YBX4-225S-4THWF2',
      technicalRequirementsText: '检验、工艺、涂覆要求',
      replaceExistingLines: true
    })

    expect(notice.id).toBe('notice-1')
    expect(notice.productModel).toBe('YBX4-225S-4THWF2')
    expect(notice.technicalRequirementsText).toBe('检验、工艺、涂覆要求')
    expect(notice.status).toBe('parsed')
    expect(noticeRepository.items).toHaveLength(1)
    expect(changeLineRepository.items).toHaveLength(0)
  })

  it('saves one change line at a time and finalizes or fails a notice parse', async () => {
    const { service, noticeRepository, changeLineRepository } = createService()

    const notice = await service.upsertTechnicalNotice(scope, {
      noticeNo: 'TN-002',
      workOrderNo: 'WO-002',
      status: 'parsing'
    })
    const line = await service.upsertTechnicalNoticeChangeLine(scope, {
      noticeId: notice.id,
      lineNo: 1,
      operationType: 'replace',
      originalMaterialNo: 'MAT-OLD',
      targetMaterialNo: 'MAT-NEW',
      quantity: '2',
      unit: '件',
      evidenceText: 'MAT-OLD 替换为 MAT-NEW'
    })
    const finalized = await service.finalizeTechnicalNoticeParse(scope, {
      noticeId: notice.id,
      parseConfidence: 0.87,
      modelName: 'qwen'
    })
    const failed = await service.reportTechnicalNoticeFailure(scope, {
      noticeNo: 'TN-FAILED',
      workOrderNo: 'WO-FAILED',
      errorMessage: 'source unreadable'
    })

    expect(line).toEqual(
      expect.objectContaining({
        noticeId: notice.id,
        lineNo: '1',
        operationType: 'replace',
        matchStatus: 'unmatched',
        reviewStatus: 'pending',
        finalTargetMaterialNo: 'MAT-NEW'
      })
    )
    expect(finalized.status).toBe('parsed')
    expect(finalized.parseConfidence).toBe(0.87)
    expect(finalized.finalizedAt).toBeInstanceOf(Date)
    expect(failed.status).toBe('failed')
    expect(failed.errorMessage).toBe('source unreadable')
    expect(noticeRepository.items).toHaveLength(2)
    expect(changeLineRepository.items).toHaveLength(1)
  })

  it('searches imported BOM roots and binds the selected root to a technical notice', async () => {
    const { service } = createService({
      bomRoots: [
        {
          id: 'bom-root-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          rootId: 'bom-root-1',
          structureLevel: 0,
          itemNumber: '88610849-03-01',
          name: '铭牌BOM',
          version: 'A',
          sourceFileName: 'bom.xlsx'
        },
        {
          id: 'bom-child-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          parentId: 'bom-root-1',
          rootId: 'bom-root-1',
          structureLevel: 1,
          itemNumber: 'CHILD-001',
          version: 'A'
        }
      ]
    })

    const roots = await service.searchImportedBomRoots(scope, {
      originalBomCode: '88610849-03-01',
      originalBomVersion: 'A'
    })
    const notice = await service.upsertTechnicalNotice(scope, {
      noticeNo: 'TN-BOM',
      workOrderNo: 'WO-BOM',
      originalBomCode: '88610849-03-01',
      originalBomVersion: 'A',
      originalBomItemId: roots[0].bomItemId
    })

    expect(roots).toEqual([
      expect.objectContaining({
        bomItemId: 'bom-root-1',
        itemNumber: '88610849-03-01',
        version: 'A'
      })
    ])
    expect(notice).toEqual(
      expect.objectContaining({
        originalBomCode: '88610849-03-01',
        originalBomVersion: 'A',
        originalBomItemId: 'bom-root-1'
      })
    )
    const rebound = await service.bindTechnicalNoticeOriginalBom(scope, {
      noticeId: notice.id ?? '',
      originalBomItemId: 'bom-root-1'
    })
    const message = await service.prepareOriginalBomAiBindingChatMessage(scope, {
      noticeId: notice.id
    })

    expect(rebound.originalBomItemId).toBe('bom-root-1')
    expect(message.commandKey).toBe('assistant.chat.send_message')
    expect(message.payload.text).toContain('bom_search_imported_bom_roots')
    expect(message.payload.text).toContain('bom_bind_technical_notice_original_bom')
    expect(message.payload.state.bomDocumentIntake.noticeId).toBe(notice.id)
    const fuzzyRoots = await service.searchImportedBomRoots(scope, {
      productModel: '铭牌',
      query: 'bom xlsx'
    })
    expect(fuzzyRoots[0]).toEqual(
      expect.objectContaining({
        bomItemId: 'bom-root-1',
        matchScore: expect.any(Number)
      })
    )
    await expect(
      service.upsertTechnicalNotice(scope, {
        noticeNo: 'TN-BOM-CHILD',
        workOrderNo: 'WO-BOM-CHILD',
        originalBomItemId: 'bom-child-1'
      })
    ).rejects.toThrow('not a root BOM record')
  })

  it('finds and binds original BOM roots across assistant scope within the same organization', async () => {
    const { service } = createService({
      bomRoots: [
        {
          id: 'bom-root-shared',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-import',
          rootId: 'bom-root-shared',
          structureLevel: 0,
          itemNumber: 'LWE500107572',
          name: 'WE5-315L1-4',
          sourceFileName: '技术通知单-LWE500107572.xlsx'
        }
      ]
    })

    const roots = await service.searchImportedBomRoots(scope, {
      originalBomCode: 'LWE500107572'
    })
    const notice = await service.upsertTechnicalNotice(scope, {
      noticeNo: 'TN-SHARED-BOM',
      workOrderNo: '26E0981AN600',
      originalBomCode: 'LWE500107572'
    })
    const bound = await service.bindTechnicalNoticeOriginalBom(scope, {
      noticeId: notice.id ?? '',
      originalBomItemId: 'bom-root-shared'
    })

    expect(roots).toEqual([
      expect.objectContaining({
        bomItemId: 'bom-root-shared',
        itemNumber: 'LWE500107572'
      })
    ])
    expect(bound.originalBomItemId).toBe('bom-root-shared')
    expect(bound.originalBomCode).toBe('LWE500107572')
  })

  it('orders imported BOM roots by score and recency without assistant-specific preference', async () => {
    const { service } = createService({
      bomRoots: [
        {
          id: 'bom-root-current',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          rootId: 'bom-root-current',
          structureLevel: 0,
          itemNumber: 'LWE500107572',
          name: 'WE5-315L1-4',
          importedAt: new Date('2026-01-01T00:00:00.000Z')
        },
        {
          id: 'bom-root-other',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-import',
          rootId: 'bom-root-other',
          structureLevel: 0,
          itemNumber: 'LWE500107572',
          name: 'WE5-315L1-4',
          importedAt: new Date('2026-06-01T00:00:00.000Z')
        }
      ]
    })

    const roots = await service.searchImportedBomRoots(scope, {
      originalBomCode: 'LWE500107572'
    })

    expect(roots.map((item) => item.bomItemId)).toEqual(['bom-root-other', 'bom-root-current'])
  })

  it('upserts and searches material master records by material number, alias, and name', async () => {
    const { service, materialMasterRepository } = createService()

    await service.upsertMaterialMaster(scope, {
      materialNo: 'MAT-001',
      materialName: '六角螺栓',
      specification: 'M8',
      category: '紧固件',
      unit: '件',
      aliases: ['目标螺栓'],
      keywords: ['螺栓']
    })
    await service.upsertMaterialMaster(scope, {
      materialNo: 'MAT-002',
      materialName: '接线盒',
      status: 'inactive'
    })

    const exact = await service.searchMaterialMaster(scope, { materialNo: 'MAT-001' })
    const alias = await service.searchMaterialMaster(scope, { query: '目标螺栓' })
    const inactive = await service.searchMaterialMaster(scope, { query: '接线盒', status: 'inactive' })

    expect(materialMasterRepository.items).toHaveLength(2)
    expect(exact[0]).toEqual(expect.objectContaining({ materialNo: 'MAT-001', matchScore: 1 }))
    expect(alias[0]).toEqual(expect.objectContaining({ materialNo: 'MAT-001' }))
    expect(inactive[0]).toEqual(expect.objectContaining({ materialNo: 'MAT-002' }))
  })

  it('finds similar material master candidates for AI-assisted merge review', async () => {
    const { service } = createService({
      materials: [
        {
          id: 'material-source',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6YG01-123050X',
          materialName: '注油管',
          specification: 'M10X1',
          category: '润滑配件',
          unit: '个',
          aliases: ['油管'],
          keywords: ['压注油杯'],
          status: 'active'
        },
        {
          id: 'material-similar',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6YB010000001',
          materialName: '直通式压注油杯',
          specification: 'M10X1',
          category: '润滑配件',
          unit: '个',
          aliases: ['注油管'],
          keywords: ['油管'],
          status: 'active'
        },
        {
          id: 'material-noise',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6LS15-101012-60',
          materialName: '排油螺栓',
          category: '紧固件',
          unit: 'PC',
          status: 'active'
        }
      ]
    })

    const result = await service.findSimilarMaterialMasters(scope, {
      materialMasterId: 'material-source',
      topK: 5,
      clientMessageId: 'message-1'
    })

    expect(result.sourceMaterial).toEqual(expect.objectContaining({ materialNo: '6YG01-123050X' }))
    expect(result.candidates.map((item) => item.materialNo)).toContain('6YB010000001')
    expect(result.candidates.map((item) => item.materialNo)).not.toContain('6YG01-123050X')
    expect(result.candidates.map((item) => item.materialNo)).not.toContain('6LS15-101012-60')
    expect(result.clientMessageId).toBe('message-1')
  })

  it('persists AI material similarity review lifecycle on the source material master', async () => {
    const { service, materialMasterRepository } = createService({
      materials: [
        {
          id: 'material-source',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6YG01-123050X',
          materialName: '注油管',
          category: '润滑配件',
          unit: '个',
          status: 'active'
        },
        {
          id: 'material-similar',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6YB010000001',
          materialName: '直通式压注油杯',
          category: '润滑配件',
          unit: '个',
          status: 'active'
        }
      ]
    })

    const prepared = await service.prepareMaterialMasterSimilarityChatMessage(scope, {
      materialMasterId: 'material-source',
      topK: 10
    })
    const clientMessageId = prepared.payload.clientMessageId
    const requestedSource = materialMasterRepository.items.find((item) => item.id === 'material-source')
    expect(prepared.payload.text).toContain('bom_submit_material_master_similarity_recommendation')
    expect(prepared.payload.state.bomDocumentIntake.action).toBe('recommend_similar_material_masters')
    expect(requestedSource?.aiSimilarityReview).toEqual(
      expect.objectContaining({
        status: 'requested',
        clientMessageId,
        sourceMaterialMasterId: 'material-source',
        sourceMaterialNo: '6YG01-123050X'
      })
    )

    const dispatched = await service.markMaterialMasterSimilarityDispatched(scope, {
      materialMasterId: 'material-source',
      clientMessageId,
      threadId: 'thread-1'
    })
    expect(dispatched.review).toEqual(expect.objectContaining({ status: 'dispatched', clientMessageId }))

    const submitted = await service.submitMaterialMasterSimilarityRecommendation(scope, {
      clientMessageId,
      sourceMaterialMasterId: 'material-source',
      recommendedCandidates: [
        {
          materialMasterId: 'material-similar',
          materialNo: '6YB010000001',
          materialName: '直通式压注油杯',
          confidence: 0.86,
          reason: '名称和分类均指向注油润滑配件',
          recommendationType: 'possible_same_material',
          rank: 1,
          score: 0.82
        }
      ],
      rejectedCandidates: [],
      summary: '建议人工确认一个相似物料',
      openQuestions: ['确认规格是否完全一致']
    })

    expect(submitted.review).toEqual(
      expect.objectContaining({
        status: 'completed',
        clientMessageId,
        summary: '建议人工确认一个相似物料'
      })
    )
    expect(submitted.recommendedCandidates[0]).toEqual(
      expect.objectContaining({
        materialNo: '6YB010000001',
        confidence: 0.86,
        reason: '名称和分类均指向注油润滑配件',
        recommendationType: 'possible_same_material'
      })
    )
    const loaded = await service.getMaterialMasterSimilarityReview(scope, {
      materialMasterId: 'material-source',
      clientMessageId
    })
    expect(loaded.review?.status).toBe('completed')
    expect(loaded.recommendedCandidates).toHaveLength(1)
  })

  it('marks AI material similarity review as failed on ChatKit errors', async () => {
    const { service } = createService({
      materials: [
        {
          id: 'material-source',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: '6YG01-123050X',
          materialName: '注油管',
          status: 'active'
        }
      ]
    })

    const prepared = await service.prepareMaterialMasterSimilarityChatMessage(scope, {
      materialMasterId: 'material-source',
      topK: 10
    })
    const failed = await service.markMaterialMasterSimilarityFailed(scope, {
      materialMasterId: 'material-source',
      clientMessageId: prepared.payload.clientMessageId,
      errorMessage: 'ChatKit timeout'
    })

    expect(failed.review).toEqual(
      expect.objectContaining({
        status: 'failed',
        clientMessageId: prepared.payload.clientMessageId,
        errorMessage: 'ChatKit timeout'
      })
    )
  })

  it('loads material master view data with standard ownership fields', async () => {
    const materialGovernanceService = {
      resolveStandardMaterial: jest.fn(async (_scope: BomDocumentScope, input: { materialMasterId?: string }) => {
        if (input.materialMasterId === 'material-2') {
          return {
            material: {
              id: 'material-2',
              materialNo: 'ALT-001'
            },
            standardMaterial: {
              id: 'material-1',
              materialNo: 'STD-001',
              materialName: '标准螺栓'
            },
            mapping: {
              id: 'mapping-1',
              relationType: 'merged'
            },
            resolution: {
              method: 'material_master_merge_mapping',
              materialMasterId: 'material-2',
              materialNo: 'ALT-001',
              standardMaterialMasterId: 'material-1',
              standardMaterialNo: 'STD-001',
              mappingId: 'mapping-1',
              relationType: 'merged'
            }
          }
        }
        return {
          material: {
            id: 'material-1',
            materialNo: 'STD-001'
          },
          standardMaterial: {
            id: 'material-1',
            materialNo: 'STD-001',
            materialName: '标准螺栓'
          },
          resolution: {
            method: 'self_standard',
            materialMasterId: 'material-1',
            materialNo: 'STD-001',
            standardMaterialMasterId: 'material-1',
            standardMaterialNo: 'STD-001'
          }
        }
      })
    }
    const { service } = createService({
      materialGovernanceService,
      materials: [
        {
          id: 'material-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: 'STD-001',
          materialName: '标准螺栓',
          status: 'active',
          isStandard: true
        },
        {
          id: 'material-2',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: 'ALT-001',
          materialName: '历史螺栓',
          status: 'active',
          isStandard: false
        }
      ]
    })

    const result = await service.getMaterialMasterViewData(scope, { page: 1, pageSize: 20 })
    const merged = result.items.find((item) => item.materialNo === 'ALT-001')

    expect(materialGovernanceService.resolveStandardMaterial).toHaveBeenCalledTimes(2)
    expect(merged).toEqual(
      expect.objectContaining({
        standardMaterialMasterId: 'material-1',
        standardMaterialNo: 'STD-001',
        standardMaterialName: '标准螺栓',
        mergeMappingId: 'mapping-1',
        mergeRelationType: 'merged',
        standardResolutionMethod: 'material_master_merge_mapping'
      })
    )
  })

  it('matches technical notice target materials and saves line review decisions', async () => {
    const { service, changeLineRepository, noticeRepository } = createService({
      notices: [
        {
          id: 'notice-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          noticeNo: 'TN-003',
          status: 'parsed'
        }
      ],
      lines: [
        {
          id: 'line-replace',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          noticeId: 'notice-1',
          lineNo: '1',
          operationType: 'replace',
          targetMaterialNo: 'MAT-NEW',
          targetMaterialName: '目标物料',
          reviewStatus: 'pending',
          matchStatus: 'unmatched'
        },
        {
          id: 'line-delete',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          noticeId: 'notice-1',
          lineNo: '2',
          operationType: 'delete',
          originalMaterialNo: 'MAT-OLD',
          reviewStatus: 'pending',
          matchStatus: 'not_required'
        }
      ],
      materials: [
        {
          id: 'material-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          materialNo: 'MAT-NEW',
          materialName: '目标物料',
          unit: '件',
          status: 'active',
          aliases: ['目标物料']
        }
      ]
    })

    const match = await service.matchTechnicalNoticeMaterials(scope, {
      noticeId: 'notice-1'
    })
    const reviewed = await service.saveTechnicalNoticeLineReview(scope, {
      lineId: 'line-replace',
      reviewStatus: 'confirmed',
      reviewComment: '确认替换',
      matchedMaterialMasterId: 'material-1'
    })

    expect(match).toEqual({
      noticeId: 'notice-1',
      lineCount: 2,
      matched: 1,
      ambiguous: 0,
      unmatched: 0,
      notRequired: 1
    })
    expect(changeLineRepository.items.find((line) => line.id === 'line-delete')?.matchStatus).toBe('not_required')
    expect(reviewed).toEqual(
      expect.objectContaining({
        reviewStatus: 'confirmed',
        reviewedById: 'user-1',
        matchedMaterialMasterId: 'material-1',
        finalTargetMaterialNo: 'MAT-NEW',
        finalTargetMaterialName: '目标物料',
        finalUnit: '件'
      })
    )
    expect(noticeRepository.items.find((notice) => notice.id === 'notice-1')?.status).toBe('reviewing')
  })

  it('returns the technical notice list first and loads detail only after a notice is selected', async () => {
    const { service } = createService({
      notices: [
        {
          id: 'notice-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          noticeNo: 'TN-004',
          workOrderNo: 'WO-004',
          status: 'parsed',
          originalBomItemId: 'bom-root-4'
        }
      ],
      lines: [
        {
          id: 'line-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          noticeId: 'notice-1',
          lineNo: '1',
          operationType: 'add',
          targetMaterialNo: 'MAT-ADD',
          reviewStatus: 'pending',
          matchStatus: 'unmatched'
        }
      ],
      bomRoots: [
        {
          id: 'bom-root-4',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          rootId: 'bom-root-4',
          structureLevel: 0,
          sortIndex: 0,
          itemNumber: 'BOM-004',
          name: '原BOM'
        },
        {
          id: 'bom-child-4',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          parentId: 'bom-root-4',
          rootId: 'bom-root-4',
          structureLevel: 1,
          sortIndex: 1,
          itemNumber: 'MAT-004',
          name: '原物料'
        }
      ]
    })

    const listData = await service.getTechnicalNoticeViewData(scope)
    const detailData = await service.getTechnicalNoticeViewData(scope, {
      noticeId: 'notice-1'
    })

    expect(listData.items).toEqual([])
    expect(listData.total).toBe(0)
    expect(listData.meta.selectedNotice).toBeNull()
    expect(listData.meta.notices).toEqual([expect.objectContaining({ id: 'notice-1', noticeNo: 'TN-004' })])
    expect(detailData.items).toEqual([expect.objectContaining({ id: 'line-1', lineNo: '1' })])
    expect(detailData.meta.selectedNotice).toEqual(expect.objectContaining({ id: 'notice-1' }))
    expect(detailData.meta.originalBomTree).toEqual([
      expect.objectContaining({
        id: 'bom-root-4',
        itemNumber: 'BOM-004',
        children: [expect.objectContaining({ id: 'bom-child-4', itemNumber: 'MAT-004' })]
      })
    ])
  })
})

function matchesWhere<T extends { id?: string }>(item: T, where: Partial<T> | Array<Partial<T>> | undefined) {
  if (!where) {
    return true
  }
  if (Array.isArray(where)) {
    return where.some((entry) => matchesWhere(item, entry))
  }
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) {
      return true
    }
    const itemValue = item[key as keyof T]
    if (typeof value === 'object' && value !== null) {
      return itemValue === null || itemValue === undefined
    }
    return itemValue === value
  })
}
