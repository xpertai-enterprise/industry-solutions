import type { KnowledgebaseApi } from '@xpert-ai/plugin-sdk'
import { BomReferenceLibraryService } from './bom-reference-library.service'
import {
  BomContractReferenceComparison,
  BomReferenceApplicability,
  BomReferenceEvidence,
  BomReferencePackage,
  BomReferenceRequirement,
  BomReferenceSourceDocument
} from './entities'

class MemoryRepository<T extends { id?: string }> {
  public items: T[]
  private sequence = 1

  constructor(items: T[] = []) {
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

  async findOne(options: { where?: Record<string, unknown>; order?: Record<string, unknown> }) {
    return this.items.find((item) => matchesWhere(item, options.where)) ?? null
  }

  async find(options: { where?: Record<string, unknown>; order?: Record<string, unknown>; take?: number } = {}) {
    const items = this.items.filter((item) => matchesWhere(item, options.where))
    return typeof options.take === 'number' ? items.slice(0, options.take) : items
  }

  async findAndCount(options: { where?: Record<string, unknown>; skip?: number; take?: number } = {}) {
    const items = this.items.filter((item) => matchesWhere(item, options.where))
    const skip = options.skip ?? 0
    const take = options.take ?? items.length
    return [items.slice(skip, skip + take), items.length] as [T[], number]
  }

  async count(options: { where?: Record<string, unknown> } = {}) {
    return this.items.filter((item) => matchesWhere(item, options.where)).length
  }

  async delete(where: Record<string, unknown>) {
    const before = this.items.length
    this.items = this.items.filter((item) => !matchesWhere(item, where))
    return { affected: before - this.items.length }
  }

  private async saveOne(input: T) {
    const item = {
      ...input,
      id: input.id ?? `id-${this.sequence++}`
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

describe('BomReferenceLibraryService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    assistantId: 'assistant-1'
  }

  function createService(
    seed: {
      packages?: BomReferencePackage[]
      documents?: BomReferenceSourceDocument[]
      requirements?: BomReferenceRequirement[]
      evidence?: BomReferenceEvidence[]
      applicability?: BomReferenceApplicability[]
      comparisons?: BomContractReferenceComparison[]
    } = {}
  ) {
    const packageRepository = new MemoryRepository<BomReferencePackage>(seed.packages ?? [])
    const documentRepository = new MemoryRepository<BomReferenceSourceDocument>(seed.documents ?? [])
    const requirementRepository = new MemoryRepository<BomReferenceRequirement>(seed.requirements ?? [])
    const evidenceRepository = new MemoryRepository<BomReferenceEvidence>(seed.evidence ?? [])
    const applicabilityRepository = new MemoryRepository<BomReferenceApplicability>(seed.applicability ?? [])
    const comparisonRepository = new MemoryRepository<BomContractReferenceComparison>(seed.comparisons ?? [])
    const service = new BomReferenceLibraryService(
      packageRepository as any,
      documentRepository as any,
      requirementRepository as any,
      evidenceRepository as any,
      applicabilityRepository as any,
      comparisonRepository as any
    )
    return {
      service,
      packageRepository,
      documentRepository,
      requirementRepository,
      evidenceRepository,
      applicabilityRepository,
      comparisonRepository
    }
  }

  it('classifies source document roles from file names', () => {
    const { service } = createService()

    expect(service.classifySourceDocumentRole('PO 1-20251202183417710.pdf')).toBe('purchase_order')
    expect(service.classifySourceDocumentRole('HT25W617 合同报产单 REV.00-小型.doc')).toBe('production_order')
    expect(service.classifySourceDocumentRole('SLN-2725-0000-65-D-0025_0_Data Sheet for LV motor.pdf')).toBe(
      'datasheet'
    )
    expect(service.classifySourceDocumentRole('WEX3 outline drawing.pdf')).toBe('drawing')
    expect(service.classifySourceDocumentRole('Russian certificate authorization signed.pdf')).toBe('certificate')
    expect(service.classifySourceDocumentRole('NKNH-0000-65S-0006_电机规范.pdf')).toBe('technical_spec')
  })

  it('stores bound product profile fields on a reference package', async () => {
    const { service, packageRepository } = createService()

    const result = await service.createReferencePackage(
      {
        packageCode: '25C13087',
        version: 'v1',
        active: true,
        boundProductProfileId: 'profile-1',
        boundProductProfileKey: 'manual:WEX3',
        boundProductProfileRootId: 'root-1'
      },
      scope
    )

    expect(result).toEqual(
      expect.objectContaining({
        boundProductProfileId: 'profile-1',
        boundProductProfileKey: 'manual:WEX3',
        boundProductProfileRootId: 'root-1'
      })
    )
    expect(packageRepository.items[0]).toEqual(
      expect.objectContaining({
        boundProductProfileId: 'profile-1',
        boundProductProfileKey: 'manual:WEX3',
        boundProductProfileRootId: 'root-1'
      })
    )
  })

  it('creates a draft reference package from an uploaded package file', async () => {
    const { service, packageRepository, documentRepository } = createService()

    const result = await service.createReferencePackageFromUpload(
      {
        buffer: Buffer.from('reference archive'),
        originalname: '25C13087-reference-package.zip',
        mimetype: 'application/zip',
        size: 17
      },
      scope,
      {
        customerName: '示例工业客户A有限公司'
      }
    )

    expect(result.package).toEqual(
      expect.objectContaining({
        packageCode: '25C13087',
        projectNo: '25C13087',
        customerName: '示例工业客户A有限公司',
        status: 'ingesting',
        sourceDocumentCount: 1
      })
    )
    expect(packageRepository.items).toHaveLength(1)
    expect(documentRepository.items).toEqual([
      expect.objectContaining({
        packageId: result.package.id,
        fileName: '25C13087-reference-package.zip',
        relativePath: '25C13087-reference-package.zip',
        mimeType: 'application/zip',
        size: 17,
        parseStatus: 'pending',
        warnings: expect.arrayContaining([expect.stringContaining('Archive upload')])
      })
    ])
    expect(result.warnings[0]).toContain('Archive upload')
  })

  it('creates a reference package from persistent knowledgebase documents', async () => {
    const { service, packageRepository, documentRepository } = createService()

    const result = await service.createReferencePackageFromKnowledgebaseDocuments(
      {
        knowledgebaseId: 'kb-workspace-1',
        archive: {
          name: '25C13087-reference-package.zip',
          filePath: 'files/contract-reference-packages/25C13087/_archives/25C13087-reference-package.zip',
          fileUrl: 'https://files.example/archive.zip',
          mimeType: 'application/zip',
          size: 1024,
          sourceHash: 'hash-archive'
        },
        documents: [
          {
            id: 'kb-doc-1',
            name: 'NKNH-0000-65S-0006_电机规范.pdf',
            filePath: 'files/contract-reference-packages/25C13087/NKNH-0000-65S-0006_电机规范.pdf',
            fileUrl: 'https://files.example/NKNH.pdf',
            mimeType: 'application/pdf',
            size: '2048',
            status: 'waiting',
            knowledgebaseId: 'kb-workspace-1',
            metadata: {
              documentType: 'contract-reference-source',
              packageCode: '25C13087',
              archiveEntryPath: 'NKNH-0000-65S-0006_电机规范.pdf',
              sourceHash: 'hash-source'
            }
          }
        ],
        warnings: ['1 archive entries were skipped during import.'],
        processingStarted: true
      },
      scope
    )

    expect(result.package).toEqual(
      expect.objectContaining({
        packageCode: '25C13087',
        projectNo: '25C13087',
        knowledgebaseId: 'kb-workspace-1',
        status: 'ingesting',
        sourceDocumentCount: 1
      })
    )
    expect(packageRepository.items[0]).toEqual(
      expect.objectContaining({
        sourceRootPath: 'files/contract-reference-packages/25C13087/_archives/25C13087-reference-package.zip',
        sourceHash: 'hash-archive',
        warnings: expect.arrayContaining([
          '1 archive entries were skipped during import.',
          'Knowledgebase document parsing was started asynchronously.'
        ])
      })
    )
    expect(documentRepository.items).toEqual([
      expect.objectContaining({
        packageId: result.package.id,
        knowledgeDocumentId: 'kb-doc-1',
        knowledgebaseId: 'kb-workspace-1',
        role: 'technical_spec',
        relativePath: 'NKNH-0000-65S-0006_电机规范.pdf',
        hash: 'hash-source',
        size: 2048,
        parseStatus: 'pending'
      })
    ])
  })

  it('updates package knowledgebase binding and marks index stale', async () => {
    const { service, packageRepository } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-old',
          indexStatus: 'indexed',
          indexedAt: new Date('2026-06-01T00:00:00.000Z')
        }
      ]
    })

    const result = await service.updateReferencePackageKnowledgebase(
      {
        packageId: 'pkg-1',
        knowledgebaseId: 'kb-new'
      },
      scope
    )

    expect(result.knowledgebaseId).toBe('kb-new')
    expect(result.indexStatus).toBe('pending')
    expect(packageRepository.items[0].indexedAt).toBeNull()
  })

  it('upserts a requirement with anchored evidence and applicability', async () => {
    const { service, evidenceRepository, applicabilityRepository } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'reviewing',
          active: false
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: 'NKNH-0000-65S-0006_电机规范.pdf'
        }
      ]
    })

    const result = await service.upsertReferenceRequirement(
      {
        packageId: 'pkg-1',
        sourceDocumentId: 'doc-1',
        requirementKey: 'motor.protectionGrade',
        category: 'electrical',
        content: 'Motor protection grade shall be IP55.',
        normalizedValue: 'IP55',
        status: 'confirmed',
        evidence: [
          {
            sourceDocumentId: 'doc-1',
            page: 12,
            evidenceText: 'Protection degree: IP55',
            confidence: 0.92
          }
        ],
        applicability: [
          {
            model: 'YBX5',
            frameSize: '315M',
            voltage: '380V'
          }
        ]
      },
      scope
    )

    expect(result.requirementKey).toBe('motor.protectionGrade')
    expect(result.status).toBe('confirmed')
    expect(evidenceRepository.items).toEqual([
      expect.objectContaining({
        requirementId: result.id,
        sourceDocumentId: 'doc-1',
        page: '12',
        evidenceText: 'Protection degree: IP55'
      })
    ])
    expect(applicabilityRepository.items).toEqual([
      expect.objectContaining({
        requirementId: result.id,
        model: 'YBX5',
        frameSize: '315M',
        voltage: '380V'
      })
    ])
  })

  it('materializes confirmed requirements into knowledgebase chunks with stable write keys', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          customerId: 'customer-1',
          projectNo: '25C13087',
          version: 'v1',
          status: 'active',
          active: true
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf'
        }
      ],
      requirements: [
        {
          id: 'req-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          sourceDocumentId: 'doc-1',
          requirementKey: 'motor.protectionGrade',
          title: 'Protection grade',
          category: 'electrical',
          content: 'Motor protection grade shall be IP55.',
          normalizedValue: 'IP55',
          status: 'confirmed'
        }
      ],
      evidence: [
        {
          id: 'ev-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          sourceDocumentId: 'doc-1',
          sourceDocumentName: '电机规范.pdf',
          page: '12',
          evidenceText: 'Protection degree: IP55'
        }
      ]
    })
    const knowledgebase = {
      deleteChunks: jest.fn(async () => ({ deletedCount: 2 })),
      writeChunk: jest.fn(async () => ({ status: 'created', chunkId: 'chunk-1' }))
    }

    const result = await service.reindexReferencePackageToKnowledgebase(
      {
        packageId: 'pkg-1',
        knowledgebaseId: 'kb-1'
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-1']
      }
    )

    expect(knowledgebase.deleteChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        writeKeyPrefix: 'contract-reference-requirement:v1:pkg-1:'
      })
    )
    expect(knowledgebase.writeChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        writeKey: 'contract-reference-requirement:v1:pkg-1:req-1',
        text: expect.stringContaining('要求编号: motor.protectionGrade'),
        metadata: expect.objectContaining({
          documentType: 'contract-reference-requirement',
          packageId: 'pkg-1',
          requirementKey: 'motor.protectionGrade',
          sourceRole: 'technical_spec',
          status: 'confirmed',
          version: 'v1'
        })
      })
    )
    expect(result.indexedRequirementCount).toBe(1)
    expect(result.deletedChunkCount).toBe(2)
  })

  it('reindexes into the package-bound knowledgebase when no override is supplied', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-bound'
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf'
        }
      ],
      requirements: [
        {
          id: 'req-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          sourceDocumentId: 'doc-1',
          requirementKey: 'motor.protectionGrade',
          category: 'electrical',
          content: 'Motor protection grade shall be IP55.',
          normalizedValue: 'IP55',
          status: 'confirmed'
        }
      ],
      evidence: [
        {
          id: 'ev-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          sourceDocumentId: 'doc-1',
          sourceDocumentName: '电机规范.pdf',
          evidenceText: 'Protection degree: IP55'
        }
      ]
    })
    const knowledgebase = {
      deleteChunks: jest.fn(async () => ({ deletedCount: 0 })),
      writeChunk: jest.fn(async () => ({ status: 'created', chunkId: 'chunk-1' }))
    }

    const result = await service.reindexReferencePackageToKnowledgebase(
      {
        packageId: 'pkg-1'
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-bound']
      }
    )

    expect(result.knowledgebaseId).toBe('kb-bound')
    expect(knowledgebase.writeChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: 'kb-bound',
        knowledgebaseIds: ['kb-bound']
      })
    )
  })

  it('deletes a source document with its knowledgebase document and linked requirement data', async () => {
    const {
      service,
      packageRepository,
      documentRepository,
      requirementRepository,
      evidenceRepository,
      applicabilityRepository,
      comparisonRepository
    } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-1'
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf',
          knowledgeDocumentId: 'kb-doc-1',
          knowledgebaseId: 'kb-1'
        }
      ],
      requirements: [
        {
          id: 'req-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          sourceDocumentId: 'doc-1',
          requirementKey: 'motor.protectionGrade',
          content: 'Motor protection grade shall be IP55.',
          status: 'confirmed'
        }
      ],
      evidence: [
        {
          id: 'ev-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          sourceDocumentId: 'doc-1',
          evidenceText: 'Protection degree: IP55'
        },
        {
          id: 'ev-orphan',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-other',
          sourceDocumentId: 'doc-1',
          evidenceText: 'Orphan source evidence'
        }
      ],
      applicability: [
        {
          id: 'app-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          model: 'YBX5'
        }
      ],
      comparisons: [
        {
          id: 'cmp-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          runId: 'run-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          requirementKey: 'motor.protectionGrade',
          status: 'satisfied'
        }
      ]
    })
    const knowledgebaseDocuments = {
      deleteDocuments: jest.fn(async () => ({
        knowledgebaseId: 'kb-1',
        documentIds: ['kb-doc-1'],
        deletedDocumentCount: 1,
        missingDocumentIds: []
      }))
    }
    const knowledgebase = {
      deleteChunks: jest.fn(async () => ({ deletedCount: 1 }))
    }

    const result = await service.deleteReferenceSourceDocument(
      {
        sourceDocumentId: 'doc-1'
      },
      scope,
      {
        knowledgebaseDocuments: knowledgebaseDocuments as any,
        knowledgebase: knowledgebase as any,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-1']
      }
    )

    expect(knowledgebaseDocuments.deleteDocuments).toHaveBeenCalledWith({
      knowledgebaseId: 'kb-1',
      documentIds: ['kb-doc-1']
    })
    expect(knowledgebase.deleteChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        writeKeys: ['contract-reference-requirement:v1:pkg-1:req-1']
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        deletedSourceDocumentCount: 1,
        deletedKnowledgeDocumentCount: 1,
        deletedRequirementCount: 1,
        deletedEvidenceCount: 2,
        deletedApplicabilityCount: 1,
        deletedComparisonCount: 1,
        deletedRequirementIndexChunkCount: 1
      })
    )
    expect(documentRepository.items).toHaveLength(0)
    expect(requirementRepository.items).toHaveLength(0)
    expect(evidenceRepository.items).toHaveLength(0)
    expect(applicabilityRepository.items).toHaveLength(0)
    expect(comparisonRepository.items).toHaveLength(0)
    expect(packageRepository.items[0]).toEqual(
      expect.objectContaining({
        sourceDocumentCount: 0,
        requirementCount: 0,
        confirmedRequirementCount: 0
      })
    )
  })

  it('reprocesses a reference source document through the knowledgebase document runtime', async () => {
    const { service, documentRepository } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-1'
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf',
          knowledgeDocumentId: 'kb-doc-1',
          knowledgebaseId: 'kb-1',
          parseStatus: 'failed'
        }
      ]
    })
    const knowledgebaseDocuments = {
      startProcessing: jest.fn(async () => ({
        documents: [
          {
            id: 'kb-doc-1',
            name: '电机规范.pdf',
            status: 'waiting',
            knowledgebaseId: 'kb-1'
          }
        ]
      }))
    }

    const result = await service.reprocessReferenceSourceDocument(
      {
        sourceDocumentId: 'doc-1'
      },
      scope,
      {
        knowledgebaseDocuments: knowledgebaseDocuments as any
      }
    )

    expect(knowledgebaseDocuments.startProcessing).toHaveBeenCalledWith({
      knowledgebaseId: 'kb-1',
      documentIds: ['kb-doc-1']
    })
    expect(documentRepository.items[0]).toEqual(
      expect.objectContaining({
        id: 'doc-1',
        parseStatus: 'pending'
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        packageId: 'pkg-1',
        sourceDocumentId: 'doc-1',
        knowledgebaseId: 'kb-1',
        knowledgeDocumentId: 'kb-doc-1',
        processingStarted: true
      })
    )
  })

  it('syncs reference source document parse status from the knowledgebase when loading document rows', async () => {
    const { service, documentRepository } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'ingesting',
          active: false,
          knowledgebaseId: 'kb-1'
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf',
          knowledgeDocumentId: 'kb-doc-1',
          knowledgebaseId: 'kb-1',
          parseStatus: 'pending',
          kbStatus: 'waiting'
        },
        {
          id: 'doc-2',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'other',
          fileName: '本地备注.txt',
          parseStatus: 'pending'
        }
      ]
    })
    const knowledgebaseDocuments = {
      getDocumentStatus: jest.fn(async () => ({
        documents: [
          {
            id: 'kb-doc-1',
            name: '电机规范.pdf',
            status: 'embedding',
            progress: 45,
            processMsg: 'Embedding chunks',
            knowledgebaseId: 'kb-1'
          }
        ]
      }))
    }

    const result = await service.getReferenceViewData(
      scope,
      {
        viewMode: 'referenceDocuments',
        packageId: 'pkg-1'
      },
      {
        knowledgebaseDocuments: knowledgebaseDocuments as any
      }
    )

    expect(knowledgebaseDocuments.getDocumentStatus).toHaveBeenCalledWith({
      knowledgebaseId: 'kb-1',
      documentIds: ['kb-doc-1']
    })
    expect(result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'doc-1',
          parseStatus: 'processing',
          kbStatus: 'embedding',
          kbProgress: 45,
          kbProcessMsg: 'Embedding chunks'
        }),
        expect.objectContaining({
          id: 'doc-2',
          parseStatus: 'not_linked',
          kbStatus: 'not_linked'
        })
      ])
    )
    expect(documentRepository.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'doc-1',
          parseStatus: 'processing',
          kbStatus: 'embedding',
          kbProgress: 45,
          kbProcessMsg: 'Embedding chunks'
        }),
        expect.objectContaining({
          id: 'doc-2',
          parseStatus: 'not_linked',
          kbStatus: 'not_linked'
        })
      ])
    )
  })

  it('deletes a reference package with knowledgebase documents and materialized requirement chunks', async () => {
    const {
      service,
      packageRepository,
      documentRepository,
      requirementRepository,
      evidenceRepository,
      applicabilityRepository,
      comparisonRepository
    } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-1'
        }
      ],
      documents: [
        {
          id: 'doc-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'technical_spec',
          fileName: '电机规范.pdf',
          knowledgeDocumentId: 'kb-doc-1',
          knowledgebaseId: 'kb-1'
        },
        {
          id: 'doc-2',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          role: 'drawing',
          fileName: '外形图.pdf',
          knowledgeDocumentId: 'kb-doc-2',
          knowledgebaseId: 'kb-1'
        }
      ],
      requirements: [
        {
          id: 'req-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          sourceDocumentId: 'doc-1',
          requirementKey: 'motor.protectionGrade',
          content: 'Motor protection grade shall be IP55.',
          status: 'confirmed'
        }
      ],
      evidence: [
        {
          id: 'ev-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          sourceDocumentId: 'doc-1',
          evidenceText: 'Protection degree: IP55'
        }
      ],
      applicability: [
        {
          id: 'app-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          model: 'YBX5'
        }
      ],
      comparisons: [
        {
          id: 'cmp-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          runId: 'run-1',
          packageId: 'pkg-1',
          requirementId: 'req-1',
          requirementKey: 'motor.protectionGrade',
          status: 'satisfied'
        }
      ]
    })
    const knowledgebaseDocuments = {
      deleteDocuments: jest.fn(async () => ({
        knowledgebaseId: 'kb-1',
        documentIds: ['kb-doc-1', 'kb-doc-2'],
        deletedDocumentCount: 2,
        missingDocumentIds: []
      }))
    }
    const knowledgebase = {
      deleteChunks: jest.fn(async () => ({ deletedCount: 3 }))
    }

    const result = await service.deleteReferencePackage(
      {
        packageId: 'pkg-1'
      },
      scope,
      {
        knowledgebaseDocuments: knowledgebaseDocuments as any,
        knowledgebase: knowledgebase as any,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-1']
      }
    )

    expect(knowledgebaseDocuments.deleteDocuments).toHaveBeenCalledWith({
      knowledgebaseId: 'kb-1',
      documentIds: ['kb-doc-1', 'kb-doc-2']
    })
    expect(knowledgebase.deleteChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        writeKeyPrefix: 'contract-reference-requirement:v1:pkg-1:'
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        deletedPackageCount: 1,
        deletedSourceDocumentCount: 2,
        deletedKnowledgeDocumentCount: 2,
        deletedRequirementCount: 1,
        deletedEvidenceCount: 1,
        deletedApplicabilityCount: 1,
        deletedComparisonCount: 1,
        deletedRequirementIndexChunkCount: 3
      })
    )
    expect(packageRepository.items).toHaveLength(0)
    expect(documentRepository.items).toHaveLength(0)
    expect(requirementRepository.items).toHaveLength(0)
    expect(evidenceRepository.items).toHaveLength(0)
    expect(applicabilityRepository.items).toHaveLength(0)
    expect(comparisonRepository.items).toHaveLength(0)
  })

  it('falls back to vector search when GraphRAG is requested but not ready', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-1'
        }
      ],
      requirements: [
        {
          id: 'req-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageId: 'pkg-1',
          requirementKey: 'motor.protectionGrade',
          category: 'electrical',
          content: 'Motor protection grade shall be IP55.',
          status: 'confirmed'
        }
      ]
    })
    const knowledgebase = {
      search: jest.fn(async () => [])
    }

    const result = await service.searchReferenceRequirements(
      {
        packageId: 'pkg-1',
        query: 'IP55',
        retrievalMode: 'graph',
        knowledgebaseGraphStatuses: {
          'kb-1': {
            graphRagEnabled: true,
            graphStatus: 'building'
          }
        }
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(result.retrievalMode).toBe('vector')
    expect(result.warnings[0]).toContain('requires GraphRAG to be enabled and ready')
    expect(knowledgebase.search).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseIds: ['kb-1'],
        retrieval: expect.objectContaining({
          mode: 'vector'
        })
      })
    )
  })

  it('selects an active reference package by customer/project and uses its bound knowledgebase', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          customerName: '示例工业客户A有限公司',
          projectNo: '25C13087',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-bound'
        }
      ]
    })
    const knowledgebase = {
      search: jest.fn(async () => [])
    }

    const result = await service.searchReferenceRequirements(
      {
        customerName: '示例工业客户A',
        projectNo: '25C13087',
        query: '防爆电机 轴承',
        topK: 5
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(result.selectedPackage).toEqual(
      expect.objectContaining({
        packageId: 'pkg-1',
        packageCode: '25C13087',
        knowledgebaseId: 'kb-bound'
      })
    )
    expect(knowledgebase.search).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseIds: ['kb-bound'],
        query: '防爆电机 轴承'
      })
    )
  })

  it('resolves a unique inactive package by packageCode for intake-time searches', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'ingesting',
          active: false,
          knowledgebaseId: 'kb-bound'
        }
      ]
    })
    const knowledgebase = {
      search: jest.fn(async () => [])
    }

    const result = await service.searchReferenceRequirements(
      {
        packageCode: '25C13087',
        query: '防爆电机 轴承'
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(result.selectedPackage).toEqual(
      expect.objectContaining({
        packageId: 'pkg-1',
        packageCode: '25C13087',
        status: 'ingesting',
        active: false,
        knowledgebaseId: 'kb-bound'
      })
    )
    expect(knowledgebase.search).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseIds: ['kb-bound'],
        query: '防爆电机 轴承'
      })
    )
  })

  it('searches source document chunks by packageCode before requirements are extracted', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'ingesting',
          active: false,
          knowledgebaseId: 'kb-bound'
        }
      ]
    })
    const knowledgebase = {
      search: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: 'kb-src-1',
            title: 'NKNH technical spec.pdf',
            pageContent: '防爆电机轴承采用FAG，颜色RAL5010，认证EAC。',
            metadata: {
              documentType: 'contract-reference-source',
              packageCode: '25C13087'
            }
          }
        ])
    }

    const result = await service.searchReferenceRequirements(
      {
        packageCode: '25C13087',
        query: '防爆电机 轴承 颜色 防腐 认证'
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(knowledgebase.search).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        knowledgebaseIds: ['kb-bound'],
        filter: expect.objectContaining({
          documentType: 'contract-reference-source',
          packageCode: '25C13087'
        })
      })
    )
    expect(result.requirements).toEqual([])
    expect(result.knowledgebaseDocuments).toEqual([
      expect.objectContaining({
        id: 'kb-src-1',
        pageContent: '防爆电机轴承采用FAG，颜色RAL5010，认证EAC。',
        metadata: expect.objectContaining({
          recallLayer: 'source'
        })
      })
    ])
  })

  it('serializes standard knowledgebase pageContent as returned document pageContent', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-bound'
        }
      ]
    })
    const knowledgebase: KnowledgebaseApi = {
      list: async () => [],
      search: async () => [],
      writeChunk: async () => ({ status: 'created' }),
      deleteChunks: async () => ({ deletedCount: 0, knowledgebaseId: 'kb-bound' })
    }
    jest
      .spyOn(knowledgebase, 'search')
      .mockResolvedValueOnce([
        {
          pageContent: 'Motor protection grade shall be IP55.',
          metadata: {
            chunkId: 'chunk-1',
            documentType: 'contract-reference-requirement',
            packageId: 'pkg-1'
          }
        }
      ])
      .mockResolvedValueOnce([])

    const result = await service.searchReferenceRequirements(
      {
        packageCode: '25C13087',
        query: 'IP55 protection grade'
      },
      scope,
      {
        knowledgebase,
        requestId: 'run-1'
      }
    )

    expect(result.knowledgebaseDocuments).toEqual([
      expect.objectContaining({
        rank: 1,
        pageContent: 'Motor protection grade shall be IP55.',
        metadata: expect.objectContaining({
          chunkId: 'chunk-1',
          recallLayer: 'requirement'
        })
      })
    ])
  })

  it('warns when query is omitted because knowledgebase fallback is not triggered', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'ingesting',
          active: false,
          knowledgebaseId: 'kb-bound'
        }
      ]
    })
    const knowledgebase = {
      search: jest.fn(async () => [])
    }

    const result = await service.searchReferenceRequirements(
      {
        packageCode: '25C13087',
        statuses: ['pending', 'confirmed', 'active'],
        topK: 20,
        retrievalMode: 'vector'
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(knowledgebase.search).not.toHaveBeenCalled()
    expect(result.knowledgebaseDocuments).toEqual([])
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('No query was provided; Knowledgebase fallback')])
    )
  })

  it('returns requirement and source knowledgebase hits for runtime fallback evidence', async () => {
    const { service } = createService({
      packages: [
        {
          id: 'pkg-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          assistantId: 'assistant-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          knowledgebaseId: 'kb-1'
        }
      ]
    })
    const knowledgebase = {
      search: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'kb-req-1',
            title: 'Protection grade',
            pageContent: 'Motor protection grade shall be IP55.',
            metadata: {
              documentType: 'contract-reference-requirement',
              packageId: 'pkg-1'
            }
          }
        ])
        .mockResolvedValueOnce([
          {
            id: 'kb-src-1',
            title: 'NKNH technical spec.pdf',
            pageContent: 'Original technical specification text mentions IP55.',
            metadata: {
              documentType: 'contract-reference-source',
              packageCode: '25C13087'
            }
          }
        ])
    }

    const result = await service.compareContractLineWithReferencePackage(
      {
        packageId: 'pkg-1',
        contractNo: 'HT-1',
        product: {
          lineNo: 1,
          model: 'YBX4',
          protectionGrade: 'IP55',
          technicalAttributes: [],
          technicalDifferences: []
        }
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        requestId: 'run-1'
      }
    )

    expect(knowledgebase.search).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        knowledgebaseIds: ['kb-1'],
        filter: expect.objectContaining({
          documentType: 'contract-reference-requirement',
          packageId: 'pkg-1'
        })
      })
    )
    expect(knowledgebase.search).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        knowledgebaseIds: ['kb-1'],
        filter: expect.objectContaining({
          documentType: 'contract-reference-source',
          packageCode: '25C13087'
        })
      })
    )
    expect(result.knowledgebaseDocuments).toEqual([
      expect.objectContaining({
        id: 'kb-req-1',
        rank: 1,
        metadata: expect.objectContaining({
          recallLayer: 'requirement'
        })
      }),
      expect.objectContaining({
        id: 'kb-src-1',
        rank: 2,
        metadata: expect.objectContaining({
          recallLayer: 'source'
        })
      })
    ])
  })
})

function matchesWhere(item: Record<string, unknown>, where: Record<string, unknown> | undefined) {
  if (!where) {
    return true
  }
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) {
      return true
    }
    const value = item[key]
    if (isInOperator(expected)) {
      return (expected as { _value: unknown[] })._value.includes(value)
    }
    return value === expected
  })
}

function isInOperator(value: unknown) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    ((value as { _type?: string })._type === 'in' || (value as { type?: string }).type === 'in') &&
    Array.isArray((value as { _value?: unknown[] })._value)
  )
}
