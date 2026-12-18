import { IsNull } from 'typeorm'
import { BomContractDocumentService } from './bom-contract-document.service'

describe('BomContractDocumentService', () => {
  type ContractRepository = ConstructorParameters<typeof BomContractDocumentService>[0]
  type ReparseJobRepository = ConstructorParameters<typeof BomContractDocumentService>[1]
  type TechnicalAnalysisService = ConstructorParameters<typeof BomContractDocumentService>[2]

  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    assistantId: 'assistant-1',
    conversationId: 'conversation-1'
  }

  function createRepository<T extends Record<string, unknown>>(initial: T[] = []) {
    const rows = [...initial]
    return {
      findOne: jest.fn(async ({ where, order }: any) => {
        const matched = rows.filter((row) =>
          Object.entries(where ?? {}).every(([key, value]) => value === undefined || row[key] === value)
        )
        return order?.createdAt === 'DESC' || order?.updatedAt === 'DESC'
          ? matched[matched.length - 1] ?? null
          : matched[0] ?? null
      }),
      find: jest.fn(async () => rows),
      create: jest.fn((input: T) => ({ ...input })),
      save: jest.fn(async (input: T) => {
        const saved = {
          ...input,
          id: input.id ?? `saved-${rows.length + 1}`,
          createdAt: input.createdAt ?? new Date('2026-05-29T00:00:00.000Z'),
          updatedAt: new Date('2026-05-29T00:00:00.000Z')
        }
        const index = rows.findIndex((row) => row.id === saved.id)
        if (index >= 0) {
          rows[index] = saved
        } else {
          rows.push(saved)
        }
        return saved
      }),
      delete: jest.fn(async (where: Partial<T>) => {
        const before = rows.length
        for (let index = rows.length - 1; index >= 0; index -= 1) {
          const row = rows[index]
          const matched = Object.entries(where ?? {}).every(([key, value]) => value === undefined || row[key] === value)
          if (matched) {
            rows.splice(index, 1)
          }
        }
        return { affected: before - rows.length }
      }),
      createQueryBuilder: jest.fn()
    }
  }

  it('starts an async Agent reparse task when source documents have file references', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'YBX4' }],
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1',
            mimeType: 'application/pdf'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const assistantTask = {
      startTask: jest.fn(async () => ({
        status: 'running',
        taskId: 'task-1',
        conversationId: 'conversation-1'
      }))
    }
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const job = await service.startReparseContract(
      scope,
      { contractId: 'contract-1' },
      {
        assistantTask,
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        conversationId: 'conversation-1'
      }
    )

    expect(job.status).toBe('running')
    expect(assistantTask.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        files: [
          expect.objectContaining({
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1'
          })
        ],
        prompt: expect.stringContaining('bom_finalize_parsed_contract')
      })
    )
  })

  it('starts reparse for a failed parsed-contract record when source documents remain available', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'failed',
        errorMessage: 'Previous parsing failed',
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1',
            mimeType: 'application/pdf'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const assistantTask = {
      startTask: jest.fn(async () => ({
        status: 'running',
        taskId: 'task-1'
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      reparseJobRepository as unknown as ReparseJobRepository,
      undefined
    )

    const job = await service.startReparseContract(
      scope,
      { contractId: 'contract-1' },
      {
        assistantTask,
        xpertId: 'assistant-1'
      }
    )

    expect(job.status).toBe('running')
    expect(assistantTask.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [
          expect.objectContaining({
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1'
          })
        ]
      })
    )
  })

  it('finds a parsed contract source document only within the scoped contract', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const resolved = await service.findParsedContractSourceDocument(scope, {
      contractId: 'contract-1',
      sourceDocument: {
        role: 'contract',
        name: '示例合同DEMO-CONTRACT-001.pdf',
        fileAssetId: 'file-asset-1'
      }
    })

    await expect(
      service.findParsedContractSourceDocument(scope, {
        contractId: 'contract-1',
        sourceDocument: {
          role: 'contract',
          name: '其他合同.pdf',
          fileAssetId: 'file-asset-outside'
        }
      })
    ).rejects.toThrow('Source document was not found')

    expect(resolved.sourceDocument).toEqual(
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        storageFileId: 'storage-1'
      })
    )
  })

  it('resolves source documents for parsing contracts before finalization', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsing',
        sourceDocuments: [
          {
            role: 'contract',
            name: '转换中的合同.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1'
          }
        ]
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      createRepository([]) as unknown as ReparseJobRepository,
      undefined
    )

    const resolved = await service.findParsedContractSourceDocument(scope, {
      contractId: 'contract-1'
    })

    expect(resolved.contract.status).toBe('parsing')
    expect(resolved.sourceDocument).toEqual(
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        storageFileId: 'storage-1'
      })
    )
  })

  it('falls back to the only previewable source document for legacy callers', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const resolved = await service.findParsedContractSourceDocument(scope, {
      contractId: 'contract-1'
    })

    expect(resolved.sourceDocument).toEqual(
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        storageFileId: 'storage-1'
      })
    )
  })

  it('falls back to the primary contract source document when multiple previewable documents exist', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-002',
        documentName: '合同包.xlsx',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'drawing',
            name: '第19行图纸.pdf',
            fileAssetId: 'drawing-file-asset',
            storageFileId: 'drawing-storage'
          },
          {
            role: 'contract',
            name: '合同包.xlsx',
            fileAssetId: 'contract-file-asset',
            storageFileId: 'contract-storage'
          },
          {
            role: 'technical_agreement',
            name: '第1至4行技术协议.pdf',
            fileAssetId: 'agreement-file-asset',
            storageFileId: 'agreement-storage'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const resolved = await service.findParsedContractSourceDocument(scope, {
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-002'
    })

    expect(resolved.sourceDocument).toEqual(
      expect.objectContaining({
        role: 'contract',
        name: '合同包.xlsx',
        fileAssetId: 'contract-file-asset'
      })
    )
  })

  it('falls back to the only contract source document when the contract document name is absent', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-002',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'drawing',
            name: '第19行图纸.pdf',
            fileAssetId: 'drawing-file-asset',
            storageFileId: 'drawing-storage'
          },
          {
            role: 'contract',
            name: '合同包.xlsx',
            fileAssetId: 'contract-file-asset',
            storageFileId: 'contract-storage'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const resolved = await service.findParsedContractSourceDocument(scope, {
      contractId: 'contract-1'
    })

    expect(resolved.sourceDocument).toEqual(
      expect.objectContaining({
        role: 'contract',
        fileAssetId: 'contract-file-asset'
      })
    )
  })

  it('still requires a source document when multiple previewable documents have no primary contract document', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-002',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'drawing',
            name: '第19行图纸.pdf',
            fileAssetId: 'drawing-file-asset',
            storageFileId: 'drawing-storage'
          },
          {
            role: 'technical_agreement',
            name: '第1至4行技术协议.pdf',
            fileAssetId: 'agreement-file-asset',
            storageFileId: 'agreement-storage'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    await expect(
      service.findParsedContractSourceDocument(scope, {
        contractId: 'contract-1'
      })
    ).rejects.toThrow('sourceDocument is required when multiple previewable source documents exist')
  })

  it('does not guess a source document when legacy data has no previewable file reference', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    await expect(
      service.findParsedContractSourceDocument(scope, {
        contractId: 'contract-1'
      })
    ).rejects.toThrow('Previewable source document was not found')
  })

  it('prepares a ChatKit reparse message and marks it dispatched', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'YBX4' }],
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1',
            mimeType: 'application/pdf'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)

    const prepared = await service.prepareReparseChatMessage(scope, { contractId: 'contract-1' })

    expect(prepared.commandKey).toBe('assistant.chat.send_message')
    expect(prepared.job.status).toBe('queued')
    expect(prepared.payload.text).toContain('replaceContractId=contract-1')
    expect(prepared.payload.text).toContain('只能在本次重解析开始时调用一次 bom_upsert_parsed_contract')
    expect(prepared.payload.text).toContain('严禁再次调用 bom_upsert_parsed_contract')
    expect(prepared.payload.text).toContain('必须等待上一次工具返回后再调用下一行')
    expect(prepared.payload.text).toContain('严禁并发/批量并行调用')
    expect(prepared.payload.files).toEqual([
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        storageFileId: 'storage-1'
      })
    ])
    expect(prepared.payload.attachments).toEqual([
      expect.objectContaining({
        id: 'file-asset-1',
        mime_type: 'application/pdf'
      })
    ])

    const dispatched = await service.markReparseJobDispatched(scope, {
      reparseJobId: prepared.job.id,
      clientMessageId: prepared.payload.clientMessageId,
      threadId: 'thread-1'
    })

    expect(dispatched.status).toBe('running')
    expect(dispatched.dispatchMode).toBe('chatkit')
    expect(dispatched.threadId).toBe('thread-1')
  })

  it('prepares a reparse message with a selected reference package binding', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: '25C13087',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'WEX3' }],
        sourceDocuments: [
          {
            role: 'contract',
            name: '25C13087华升合同.xlsx',
            fileAssetId: 'file-asset-1',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const referenceLibraryService = {
      resolveReferencePackageSelection: jest.fn(async () => ({
        id: 'package-1',
        packageCode: '25C13087',
        version: 'v1',
        name: '25C13087合同资料包',
        knowledgebaseId: 'kb-1'
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as any,
      reparseJobRepository as any,
      {} as any,
      referenceLibraryService as any
    )

    const prepared = await service.prepareReparseChatMessage(scope, {
      contractId: 'contract-1',
      referencePackageCode: '25C13087'
    })

    expect(referenceLibraryService.resolveReferencePackageSelection).toHaveBeenCalledWith(
      scope,
      expect.objectContaining({ packageCode: '25C13087' })
    )
    expect(prepared.job.referencePackageId).toBe('package-1')
    expect(prepared.job.referencePackageCode).toBe('25C13087')
    expect(prepared.payload.state.bomDocumentIntake).toEqual(
      expect.objectContaining({
        referencePackageId: 'package-1',
        referencePackageCode: '25C13087',
        referenceBindingStatus: 'resolved'
      })
    )
    expect(prepared.payload.text).toContain('packageCode=25C13087')
    expect(prepared.payload.text).toContain('必须使用下面绑定的 reference package')
    expect(prepared.payload.text).toContain('bom_search_reference_requirements')
  })

  it('rejects contract-only reparse when no reference package is selected or matched', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: '25C13087',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'WEX3' }],
        sourceDocuments: [
          {
            role: 'contract',
            name: '25C13087华升合同.xlsx',
            fileAssetId: 'file-asset-1'
          }
        ]
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as any,
      createRepository([]) as any,
      {} as any,
      {
        findActiveReferencePackagesForContract: jest.fn(async () => [])
      } as any
    )

    await expect(service.prepareReparseChatMessage(scope, { contractId: 'contract-1' })).rejects.toThrow(
      '当前合同只包含合同文件'
    )
  })

  it('syncs a finished ChatKit conversation to failed when no parsed contract was saved', async () => {
    const contract = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      status: 'parsed',
      products: [{ lineNo: 1, model: 'YBX4' }]
    }
    const contractRepository = createRepository([contract])
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn(async () => [[contract], 1])
    }
    contractRepository.createQueryBuilder.mockReturnValue(queryBuilder)
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'running',
        dispatchMode: 'chatkit',
        threadId: 'thread-1',
        clientMessageId: 'bom-contract-reparse:job-1',
        startedAt: new Date(Date.now() - 60_000)
      }
    ])
    const assistantTask = {
      getTaskStatus: jest.fn(async () => ({
        status: 'succeeded',
        conversationId: 'conversation-2',
        threadId: 'thread-1'
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      reparseJobRepository as unknown as ReparseJobRepository,
      undefined
    )

    const result = await service.findContracts(
      scope,
      {},
      {
        assistantTask,
        xpertId: 'assistant-1'
      }
    )

    expect(queryBuilder.andWhere).toHaveBeenCalledWith('contract.status IN (:...statuses)', {
      statuses: ['parsing', 'parsed', 'failed']
    })
    expect(assistantTask.getTaskStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: 'thread-1',
        clientMessageId: 'bom-contract-reparse:job-1',
        xpertId: 'assistant-1'
      })
    )
    expect(result.items[0].reparseJob).toEqual(
      expect.objectContaining({
        id: 'job-1',
        status: 'failed',
        conversationId: 'conversation-2',
        errorMessage: expect.stringContaining('bom_finalize_parsed_contract')
      })
    )
  })

  it('reuses a prepared reparse job when falling back to the backend task', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'YBX4' }],
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1',
            mimeType: 'application/pdf'
          }
        ]
      }
    ])
    const reparseJobRepository = createRepository([])
    const assistantTask = {
      startTask: jest.fn(async () => ({
        status: 'running',
        taskId: 'task-1'
      }))
    }
    const service = new BomContractDocumentService(contractRepository as any, reparseJobRepository as any, {} as any)
    const prepared = await service.prepareReparseChatMessage(scope, { contractId: 'contract-1' })

    const job = await service.startReparseContract(
      scope,
      { contractId: 'contract-1', reparseJobId: prepared.job.id },
      {
        assistantTask,
        xpertId: 'assistant-1'
      }
    )

    expect(job.id).toBe(prepared.job.id)
    expect(job.dispatchMode).toBe('backend')
    expect(assistantTask.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: prepared.job.id
      })
    )
  })

  it('overwrites the existing contract and marks the reparse job succeeded when Agent saves parsed products', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'OLD' }]
      }
    ])
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'running'
      }
    ])
    const technicalAnalysisService = {
      rebuildForContract: jest.fn(async () => ({
        attributeCount: 1,
        differenceCount: 0,
        pendingDifferenceCount: 0
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as any,
      reparseJobRepository as any,
      technicalAnalysisService as any
    )

    const saved = await service.saveParsedContract(
      {
        replaceContractId: 'contract-1',
        reparseJobId: 'job-1',
        contract: {
          contractNo: 'DEMO-CONTRACT-001',
          buyer: '示例买方'
        },
        products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }]
      },
      scope
    )

    expect(saved.id).toBe('contract-1')
    expect(saved.products).toEqual([expect.objectContaining({ model: 'YBX4' })])
    expect(technicalAnalysisService.rebuildForContract).toHaveBeenCalled()
    expect(reparseJobRepository.save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'job-1',
        status: 'succeeded',
        contractId: 'contract-1'
      })
    )
  })

  it('creates a parsing contract, upserts product lines, then finalizes it', async () => {
    const contractRepository = createRepository([])
    const reparseJobRepository = createRepository([])
    const technicalAnalysisService = {
      rebuildForContract: jest.fn(async () => ({
        attributeCount: 0,
        differenceCount: 0,
        pendingDifferenceCount: 0
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as any,
      reparseJobRepository as any,
      technicalAnalysisService as any
    )

    const header = await service.upsertParsedContract(
      {
        contract: {
          contractNo: 'DEMO-CONTRACT-001'
        }
      },
      scope
    )
    const firstLine = await service.upsertContractProductLine(
      {
        contractId: header.id,
        product: { lineNo: 2, model: 'YBX4', frameSize: '180M', technicalAttributes: [], technicalDifferences: [] }
      },
      scope
    )
    await service.upsertContractProductLine(
      {
        contractId: header.id,
        product: { lineNo: 1, model: 'YBX4', frameSize: '160M', technicalAttributes: [], technicalDifferences: [] }
      },
      scope
    )
    const finalized = await service.finalizeParsedContract(
      {
        contractId: header.id
      },
      scope
    )

    expect(header.status).toBe('parsing')
    expect(firstLine.status).toBe('parsing')
    expect(finalized.status).toBe('parsed')
    expect(finalized.products).toEqual([
      expect.objectContaining({ lineNo: '1', frameSize: '160M' }),
      expect.objectContaining({ lineNo: '2', frameSize: '180M' })
    ])
    expect(technicalAnalysisService.rebuildForContract).toHaveBeenCalledTimes(4)
  })

  it('keeps an empty organization scope explicit when upserting a contract', async () => {
    const contractRepository = createRepository([])
    const service = new BomContractDocumentService(contractRepository as any, createRepository([]) as any, undefined)

    await service.upsertParsedContract(
      {
        contract: {
          contractNo: 'DEMO-CONTRACT-001'
        }
      },
      {
        ...scope,
        organizationId: null
      }
    )

    expect(contractRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          organizationId: IsNull(),
          contractNo: 'DEMO-CONTRACT-001'
        })
      })
    )
  })

  it('marks the latest open reparse job succeeded when finalizing without a job id', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsing',
        products: [{ lineNo: 1, model: 'YBX4' }]
      }
    ])
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'running',
        createdAt: new Date('2026-05-30T06:00:00.000Z')
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      reparseJobRepository as unknown as ReparseJobRepository,
      undefined
    )

    await service.finalizeParsedContract({ contractId: 'contract-1' }, scope)

    expect(reparseJobRepository.save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'job-1',
        status: 'succeeded',
        contractId: 'contract-1'
      })
    )
  })

  it('syncs a stale running reparse job to succeeded when the contract was parsed after the job started', async () => {
    const contract = {
      id: 'contract-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      contractNo: 'DEMO-CONTRACT-001',
      status: 'parsed',
      products: [{ lineNo: 1, model: 'YBX4' }],
      updatedAt: new Date('2026-05-30T07:03:01.000Z')
    }
    const contractRepository = createRepository([contract])
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn(async () => [[contract], 1])
    }
    contractRepository.createQueryBuilder.mockReturnValue(queryBuilder)
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'running',
        dispatchMode: 'chatkit',
        threadId: 'thread-1',
        clientMessageId: 'bom-contract-reparse:job-1',
        startedAt: new Date('2026-05-30T07:00:00.000Z')
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      reparseJobRepository as unknown as ReparseJobRepository,
      undefined
    )

    const result = await service.findContracts(scope)

    expect(result.items[0].reparseJob).toEqual(
      expect.objectContaining({
        id: 'job-1',
        status: 'succeeded'
      })
    )
    expect(reparseJobRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'job-1',
        status: 'succeeded'
      })
    )
  })

  it('deletes a parsed contract with reparse and technical analysis records', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'YBX4' }]
      }
    ])
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'succeeded'
      }
    ])
    const technicalAnalysisService = {
      deleteForContract: jest.fn(async () => ({
        attributeCount: 2,
        differenceCount: 1
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      reparseJobRepository as unknown as ReparseJobRepository,
      technicalAnalysisService as unknown as TechnicalAnalysisService
    )

    const result = await service.deleteContract(scope, { contractId: 'contract-1' })

    expect(result).toEqual(
      expect.objectContaining({
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        deletedCount: 1,
        reparseJobCount: 1,
        technicalAttributeCount: 2,
        technicalDifferenceCount: 1
      })
    )
    expect(technicalAnalysisService.deleteForContract).toHaveBeenCalledWith(
      expect.any(Object),
      {
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001'
      }
    )
  })

  it('deletes a contract product row and rebuilds technical analysis', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [
          { lineNo: 1, model: 'YBX4-160M' },
          { lineNo: 2, model: 'YBX4-180M' }
        ]
      }
    ])
    const technicalAnalysisService = {
      rebuildForContract: jest.fn(async () => ({
        attributeCount: 0,
        differenceCount: 0,
        pendingDifferenceCount: 0
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as unknown as ContractRepository,
      createRepository([]) as unknown as ReparseJobRepository,
      technicalAnalysisService as unknown as TechnicalAnalysisService
    )

    const result = await service.deleteContractProductLine(scope, {
      contractId: 'contract-1',
      lineNo: '1'
    })

    expect(result.deletedLineNo).toBe('1')
    expect(result.productCount).toBe(1)
    expect(result.contract.products).toEqual([expect.objectContaining({ lineNo: 2, model: 'YBX4-180M' })])
    expect(technicalAnalysisService.rebuildForContract).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        products: [expect.objectContaining({ lineNo: 2 })]
      })
    )
  })

  it('preserves omitted product fields while allowing explicit technical arrays to clear a line', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [
          {
            lineNo: 1,
            model: 'OLD',
            frameSize: '180M',
            technicalAttributes: [
              {
                key: 'bearingBrand',
                value: 'SKF'
              }
            ],
            technicalDifferences: [
              {
                attributeKey: 'bearingBrand',
                differenceType: 'value_conflict',
                severity: 'error',
                status: 'pending',
                remarkValue: 'SKF',
                agreementValue: 'NSK'
              }
            ]
          }
        ]
      }
    ])
    const technicalAnalysisService = {
      rebuildForContract: jest.fn(async () => ({
        attributeCount: 0,
        differenceCount: 0,
        pendingDifferenceCount: 0
      }))
    }
    const service = new BomContractDocumentService(
      contractRepository as any,
      createRepository([]) as any,
      technicalAnalysisService as any
    )

    const saved = await service.upsertContractProductLine(
      {
        contractId: 'contract-1',
        product: {
          lineNo: 1,
          model: 'NEW',
          technicalAttributes: [],
          technicalDifferences: []
        }
      },
      scope
    )

    expect(saved.products).toEqual([
      expect.objectContaining({
        lineNo: '1',
        model: 'NEW',
        frameSize: '180M',
        technicalAttributes: [],
        technicalDifferences: []
      })
    ])
    expect(technicalAnalysisService.rebuildForContract).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        products: [
          expect.objectContaining({
            technicalAttributes: [],
            technicalDifferences: []
          })
        ]
      }),
      expect.objectContaining({
        preserveExistingDifferences: true,
        replaceDifferenceLineNos: ['1']
      })
    )
  })

  it('preserves existing technical arrays when an incremental product omits them', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [
          {
            lineNo: 1,
            model: 'OLD',
            technicalAttributes: [
              {
                key: 'bearingBrand',
                value: 'SKF'
              }
            ],
            technicalDifferences: [
              {
                attributeKey: 'bearingBrand',
                differenceType: 'value_conflict',
                severity: 'error',
                status: 'pending',
                remarkValue: 'SKF',
                agreementValue: 'NSK'
              }
            ]
          }
        ]
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as any,
      createRepository([]) as any,
      {
        rebuildForContract: jest.fn(async () => ({
          attributeCount: 1,
          differenceCount: 1,
          pendingDifferenceCount: 1
        }))
      } as any
    )

    const saved = await service.upsertContractProductLine(
      {
        contractId: 'contract-1',
        product: {
          lineNo: 1,
          model: 'NEW'
        }
      },
      scope
    )

    expect(saved.products).toEqual([
      expect.objectContaining({
        model: 'NEW',
        technicalAttributes: [expect.objectContaining({ key: 'bearingBrand', value: 'SKF' })],
        technicalDifferences: [expect.objectContaining({ attributeKey: 'bearingBrand' })]
      })
    ])
  })

  it('rejects a product line upsert without lineNo', async () => {
    const service = new BomContractDocumentService(createRepository([]) as any, createRepository([]) as any, undefined)

    await expect(
      service.upsertContractProductLine(
        {
          contractId: 'contract-1',
          product: { model: 'YBX4' }
        },
        scope
      )
    ).rejects.toThrow('product.lineNo is required')
  })

  it('does not complete a reparse job until the parsed contract is finalized', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'OLD' }]
      }
    ])
    const reparseJobRepository = createRepository([
      {
        id: 'job-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'running'
      }
    ])
    const service = new BomContractDocumentService(
      contractRepository as any,
      reparseJobRepository as any,
      {
        rebuildForContract: jest.fn(async () => ({
          attributeCount: 0,
          differenceCount: 0,
          pendingDifferenceCount: 0
        }))
      } as any
    )

    await service.upsertParsedContract(
      {
        replaceContractId: 'contract-1',
        contract: {
          contractNo: 'DEMO-CONTRACT-001'
        }
      },
      scope
    )
    expect(reparseJobRepository.save).not.toHaveBeenCalled()

    await service.upsertContractProductLine(
      {
        contractId: 'contract-1',
        product: { lineNo: 2, model: 'YBX4', technicalAttributes: [], technicalDifferences: [] }
      },
      scope
    )
    expect(reparseJobRepository.save).not.toHaveBeenCalled()

    await service.finalizeParsedContract(
      {
        contractId: 'contract-1',
        reparseJobId: 'job-1'
      },
      scope
    )

    expect(reparseJobRepository.save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'job-1',
        status: 'succeeded',
        contractId: 'contract-1'
      })
    )
  })

  it('rejects reparse when the contract has no original file references', async () => {
    const contractRepository = createRepository([
      {
        id: 'contract-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1, model: 'YBX4' }],
        sourceDocuments: [{ role: 'contract', name: '合同.pdf' }]
      }
    ])
    const service = new BomContractDocumentService(contractRepository as any, createRepository([]) as any, {} as any)

    await expect(
      service.startReparseContract(scope, { contractId: 'contract-1' }, { assistantTask: { startTask: jest.fn() } })
    ).rejects.toThrow('缺少原始文件引用')
  })
})
