jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import { BomDocumentIntakeMiddleware } from './bom-document-intake.middleware'
import { BOM_DOCUMENT_INTAKE_FEATURE } from './constants'

describe('BomDocumentIntakeMiddleware', () => {
  beforeEach(() => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-1')
  })

  it('exposes the middleware feature', () => {
    const middleware = new BomDocumentIntakeMiddleware({} as any, {} as any, {} as any)

    expect(middleware.meta.features).toContain(BOM_DOCUMENT_INTAKE_FEATURE)
  })

  it('exposes Agent BOM tools', async () => {
    const middleware = new BomDocumentIntakeMiddleware({} as any, {} as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )

    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([
      'bom_upsert_parsed_contract',
      'bom_upsert_contract_product_line',
      'bom_finalize_parsed_contract',
      'bom_match_contract_products',
      'bom_save_contract_match_ai_review',
      'bom_generate_contract_pbom',
      'bom_report_contract_reparse_failure'
    ])
  })

  it('upserts a parsed contract header and returns contract id', async () => {
    const contractDocumentService = {
      upsertParsedContract: jest.fn(async () => ({
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsing',
        products: []
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const upsertTool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_parsed_contract')

    const raw = await upsertTool?.invoke({
      contract: {
        contractNo: 'DEMO-CONTRACT-001',
        buyer: '示例买方',
        sourceDocuments: [
          {
            role: 'contract',
            name: '示例合同DEMO-CONTRACT-001.pdf',
            fileAssetId: 'file-asset-1',
            storageFileId: 'storage-1',
            mimeType: 'application/pdf',
            size: 1024
          }
        ]
      },
      replaceContractId: 'contract-old',
      reparseJobId: 'job-1'
    })
    const result = JSON.parse(String(raw))

    expect(contractDocumentService.upsertParsedContract).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: expect.objectContaining({
          contractNo: 'DEMO-CONTRACT-001',
          sourceDocuments: [
            expect.objectContaining({
              fileAssetId: 'file-asset-1',
              storageFileId: 'storage-1'
            })
          ]
        }),
        replaceContractId: 'contract-old'
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      })
    )
    expect(result.contractId).toBe('contract-1')
    expect(result.status).toBe('parsing')
    expect(result.reparseJobId).toBe('job-1')
    expect(result.message).toContain('product lines were reset')
    expect(result.message).toContain('Do not call bom_upsert_parsed_contract again')
    expect(result._meta).toBeUndefined()
  })

  it('uses the explicit middleware organization scope when invoking tools', async () => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-from-request-context')
    const contractDocumentService = {
      upsertParsedContract: jest.fn(async () => ({
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsing',
        products: []
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-from-middleware-context',
          userId: 'user-1',
          xpertId: 'assistant-1'
        } as any
      )
    )
    const upsertTool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_parsed_contract')

    await upsertTool?.invoke({
      contract: {
        contractNo: 'DEMO-CONTRACT-001'
      }
    })

    expect(contractDocumentService.upsertParsedContract).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        organizationId: 'org-from-middleware-context'
      })
    )
  })

  it('upserts one contract product line with explicit technical array updates', async () => {
    const contractDocumentService = {
      upsertContractProductLine: jest.fn(async () => ({
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsing',
        products: [{ lineNo: 2 }]
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const productTool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_contract_product_line')
    expect(productTool?.description).toContain('wait for each tool result')
    expect(productTool?.description).toContain('do not call this tool concurrently')

    const raw = await productTool?.invoke({
      contractId: 'contract-1',
      product: {
        lineNo: 2,
        model: 'YBX4',
        technicalAttributes: [],
        technicalDifferences: []
      }
    })
    const result = JSON.parse(String(raw))

    expect(contractDocumentService.upsertContractProductLine).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: 'contract-1',
        product: expect.objectContaining({
          lineNo: 2,
          technicalAttributes: [],
          technicalDifferences: []
        })
      }),
      expect.any(Object)
    )
    expect(result.lineNo).toBe('2')
    expect(result.message).toContain('do not run bom_upsert_contract_product_line calls in parallel')
    expect(result._meta).toBeUndefined()
  })

  it('finalizes a parsed contract after product lines are saved', async () => {
    const contractDocumentService = {
      finalizeParsedContract: jest.fn(async () => ({
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'parsed',
        products: [{ lineNo: 1 }, { lineNo: 2 }]
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const finalizeTool = agentMiddleware.tools?.find((item) => item.name === 'bom_finalize_parsed_contract')

    const raw = await finalizeTool?.invoke({
      contractId: 'contract-1',
      reparseJobId: 'job-1',
      parseConfidence: 0.91,
      modelName: 'parser-model'
    })
    const result = JSON.parse(String(raw))

    expect(contractDocumentService.finalizeParsedContract).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: 'contract-1',
        reparseJobId: 'job-1',
        parseConfidence: 0.91,
        modelName: 'parser-model'
      }),
      expect.any(Object)
    )
    expect(result.status).toBe('parsed')
    expect(result.productCount).toBe(2)
    expect(result._meta).toBeUndefined()
  })

  it('persists contract source file references from runtime human input files', async () => {
    const contractDocumentService = {
      upsertParsedContract: jest.fn(async () => ({
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        products: []
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const upsertTool = agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_parsed_contract')

    await upsertTool?.invoke(
      {
        contract: {
          contractNo: 'DEMO-CONTRACT-001',
          buyer: '示例买方',
          sourceDocuments: [
            {
              role: 'contract',
              name: '示例合同DEMO-CONTRACT-001.pdf'
            }
          ]
        }
      },
      {
        configurable: {
          context: {
            humanInput: {
              files: [
                {
                  type: 'file',
                  id: 'file-asset-contract',
                  name: '示例合同DEMO-CONTRACT-001.pdf',
                  mimeType: 'application/pdf',
                  size: 1024
                },
                {
                  type: 'file',
                  id: 'file-asset-agreement',
                  name: '第1至4行技术协议.pdf',
                  mimeType: 'application/pdf',
                  size: 2048
                },
                {
                  type: 'file',
                  id: 'file-asset-drawing',
                  name: '第19行图纸.pdf',
                  mimeType: 'application/pdf',
                  size: 4096
                }
              ]
            }
          }
        }
      } as any
    )

    expect(contractDocumentService.upsertParsedContract).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: expect.objectContaining({
          sourceDocuments: [
            expect.objectContaining({
              role: 'contract',
              name: '示例合同DEMO-CONTRACT-001.pdf',
              fileAssetId: 'file-asset-contract'
            }),
            expect.objectContaining({
              role: 'technical_agreement',
              name: '第1至4行技术协议.pdf',
              fileAssetId: 'file-asset-agreement'
            }),
            expect.objectContaining({
              role: 'drawing',
              name: '第19行图纸.pdf',
              fileAssetId: 'file-asset-drawing'
            })
          ]
        })
      }),
      expect.any(Object)
    )
  })

  it('reports contract reparse failure from the Agent tool', async () => {
    const contractDocumentService = {
      failReparseJob: jest.fn(async () => ({
        id: 'job-1',
        status: 'failed',
        errorMessage: 'OCR failed'
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, {} as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const reportTool = agentMiddleware.tools?.find((item) => item.name === 'bom_report_contract_reparse_failure')

    const raw = await reportTool?.invoke({
      reparseJobId: 'job-1',
      errorMessage: 'OCR failed'
    })
    const result = JSON.parse(String(raw))

    expect(contractDocumentService.failReparseJob).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        reparseJobId: 'job-1',
        contractId: undefined,
        errorMessage: 'OCR failed'
      }
    )
    expect(result.status).toBe('failed')
  })

  it('matches contract products and returns fields for fixed view refresh', async () => {
    const knowledgebase = {
      list: jest.fn(),
      search: jest.fn(),
      deleteChunks: jest.fn(),
      writeChunk: jest.fn()
    }
    const matcherService = {
      matchContractProducts: jest.fn(async () => ({
        runId: 'run-1',
        retrievalProvider: 'dual',
        requestedRetrievalProvider: 'dual',
        recallProviders: ['internal', 'knowledgebase'],
        warnings: [],
        total: 1,
        matches: [
          {
            runId: 'run-1',
            lineNo: '1',
            product: { model: 'YBX4', frameSize: '180M' },
            retrievalProvider: 'dual',
            similarity: 0.91,
            confidence: 0.88,
            decision: 'auto_recommended',
            topCandidates: []
          }
        ]
      }))
    }
    const contractDocumentService = {
      saveParsedContract: jest.fn(async () => ({ id: 'contract-1' }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, contractDocumentService as any, matcherService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1',
        knowledgebaseIds: ['kb-1'],
        runtime: {
          capabilities: {
            get: jest.fn(() => knowledgebase)
          }
        }
      } as any)
    )
    const matchTool = agentMiddleware.tools?.find((item) => item.name === 'bom_match_contract_products')

    const raw = await matchTool?.invoke({
      contract: {
        contractNo: 'DEMO-CONTRACT-001'
      },
      products: [
        {
          lineNo: 1,
          model: 'YBX4',
          frameSize: '180M',
          capacityKw: '22',
          poles: '2'
        }
      ]
    })
    const result = JSON.parse(String(raw))

    expect(matcherService.matchContractProducts).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: expect.objectContaining({ contractNo: 'DEMO-CONTRACT-001' }),
        products: [expect.objectContaining({ model: 'YBX4' })],
        knowledgebaseIds: ['kb-1']
      }),
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        knowledgebase: expect.objectContaining({
          search: expect.any(Function),
          writeChunk: expect.any(Function)
        })
      })
    )
    expect(contractDocumentService.saveParsedContract).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: expect.objectContaining({ contractNo: 'DEMO-CONTRACT-001' }),
        products: [expect.objectContaining({ model: 'YBX4' })]
      }),
      expect.any(Object)
    )
    expect(result.runId).toBe('run-1')
    expect(result.matchCount).toBe(1)
    expect(result.recallProviders).toEqual(['internal', 'knowledgebase'])
    expect(result._meta).toBeUndefined()
  })

  it('saves contract match AI review from the Agent tool without accepting the match', async () => {
    const matcherService = {
      saveMatchAgentReview: jest.fn(async () => ({
        id: 'match-1',
        reviewStatus: 'pending',
        selectedCandidateKey: 'local:root-1',
        agentReview: {
          status: 'completed',
          recommendedCandidateKey: 'local:root-1',
          decision: 'agree_with_algorithm'
        }
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware({} as any, {} as any, matcherService as any)
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const reviewTool = agentMiddleware.tools?.find((item) => item.name === 'bom_save_contract_match_ai_review')

    const raw = await reviewTool?.invoke({
      matchId: 'match-1',
      recommendedCandidateKey: 'local:root-1',
      decision: 'agree_with_algorithm',
      confidence: 0.88,
      summary: '同意算法推荐。',
      candidateAssessments: [{ candidateKey: 'local:root-1', summary: '规格最接近。' }],
      differenceReasons: [{ reason: '组件差异可接受。' }],
      openQuestions: ['确认轴承品牌']
    })
    const result = JSON.parse(String(raw))

    expect(matcherService.saveMatchAgentReview).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      'match-1',
      expect.objectContaining({
        recommendedCandidateKey: 'local:root-1',
        decision: 'agree_with_algorithm',
        summary: '同意算法推荐。'
      })
    )
    expect(result).toEqual(
      expect.objectContaining({
        matchId: 'match-1',
        recommendedCandidateKey: 'local:root-1',
        decision: 'agree_with_algorithm',
        status: 'completed'
      })
    )
  })

  it('generates a PBOM snapshot from accepted contract matches', async () => {
    const pbomGenerationService = {
      generateContractPbom: jest.fn(async () => ({
        id: 'generated-pbom-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        sourceRunId: 'run-1',
        pbomNo: 'PBOM-DEMO-CONTRACT-001-20260608090000',
        status: 'generated',
        snapshot: {
          statistics: {
            productCount: 1
          }
        },
        warnings: []
      }))
    }
    const middleware = new BomDocumentIntakeMiddleware(
      {} as any,
      {} as any,
      {} as any,
      pbomGenerationService as any
    )
    const agentMiddleware = await Promise.resolve(
      middleware.createMiddleware({}, {
        tenantId: 'tenant-1',
        userId: 'user-1',
        xpertId: 'assistant-1'
      } as any)
    )
    const generateTool = agentMiddleware.tools?.find((item) => item.name === 'bom_generate_contract_pbom')

    const raw = await generateTool?.invoke({
      contractId: 'contract-1',
      runId: 'run-1'
    })
    const result = JSON.parse(String(raw))

    expect(pbomGenerationService.generateContractPbom).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        runId: 'run-1',
        force: undefined
      }
    )
    expect(result.generatedPbomId).toBe('generated-pbom-1')
    expect(result.pbomNo).toContain('PBOM-DEMO-CONTRACT-001')
    expect(result.productCount).toBe(1)
  })

})
