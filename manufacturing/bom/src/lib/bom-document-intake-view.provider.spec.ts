jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  FileRuntimeCapability: { id: 'platform.file' },
  KnowledgebaseDocumentsRuntimeCapability: { id: 'platform.knowledgebase.documents' },
  KnowledgebaseRuntimeCapability: { id: 'platform.knowledgebase' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' },
  ViewExtensionProvider: () => (target: unknown) => target,
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES',
  renderRemoteReactIframeHtml: jest.fn(
    ({ appScript }) => `<!doctype html><html><body>xpertai.remote_component<script>${appScript}</script></body></html>`
  )
}))

import { BomDocumentIntakeViewProvider } from './bom-document-intake-view.provider'
import type { BomTechnicalNoticeService } from './bom-technical-notice.service'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_CONTRACT_PROCESSING_TOOL_NAMES,
  BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY,
  BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES,
  BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_PBOM_LIBRARY_TOOL_NAMES,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
  BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES,
  BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY,
  BOM_PRODUCT_PROFILE_VIEW_KEY,
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  BOM_REFERENCE_LIBRARY_VIEW_KEY,
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY,
  BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY,
  BOM_TECHNICAL_NOTICE_TOOL_NAMES,
  BOM_TECHNICAL_NOTICE_VIEW_KEY
} from './constants'

describe('BomDocumentIntakeViewProvider', () => {
  const service = {
    getViewData: jest.fn(async () => ({
      items: [],
      total: 0,
      summary: { mode: 'empty' }
    })),
    approveChange: jest.fn(),
    editChange: jest.fn(),
    rejectChange: jest.fn(),
    submitReview: jest.fn(),
    commitApprovedChanges: jest.fn(async () => ({ bomId: 'placeholder-bom-work-order-1', status: 'created' }))
  }
  const excelImportService = {
    createTemplate: jest.fn(() => ({
      buffer: Buffer.from('pbom-template'),
      fileName: '标准PBOM导入模板.xlsx'
    })),
    preview: jest.fn(async () => ({ canCommit: true, rowCount: 1 })),
    commit: jest.fn(async () => ({ rootId: 'root-1', importBatchId: 'batch-1', insertedCount: 1, replacedCount: 0 }))
  }
  const matcherService = {
    getMatchViewData: jest.fn(async () => ({
      items: [{ id: 'match-1', lineNo: '1', confidence: 0.88 }],
      total: 1,
      summary: { mode: 'matches' }
    })),
    getCandidateBomDetail: jest.fn(async () => ({
      candidate: { rank: 1, candidateKey: 'local:root-1', rootId: 'root-1', itemNumber: 'ROOT' },
      tree: [{ id: 'root-1', itemNumber: 'ROOT', children: [] }],
      profile: { rootId: 'root-1', componentFacts: [] },
      differences: { componentDifferences: [] },
      evidence: []
    })),
    reviewMatch: jest.fn(),
    prepareMatchAiReviewChatMessage: jest.fn(async () => ({
      matchId: 'match-1',
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: 'AI复核匹配',
        clientMessageId: 'bom-match-ai-review:match-1:message-1',
        files: [],
        attachments: [],
        references: [{ type: 'quote', label: '合同目标画像', source: 'match:match-1:contract', text: '{}' }],
        followUpMode: 'queue',
        state: {}
      }
    })),
    markMatchAiReviewDispatched: jest.fn(async () => ({
      id: 'match-1',
      agentReview: {
        status: 'dispatched',
        clientMessageId: 'bom-match-ai-review:match-1:message-1',
        threadId: 'thread-1'
      }
    })),
    markMatchAiReviewFailed: jest.fn(async () => ({
      id: 'match-1',
      agentReview: {
        status: 'failed',
        errorMessage: 'Assistant unavailable'
      }
    })),
    matchContractProducts: jest.fn(async () => ({
      runId: 'run-1',
      retrievalProvider: 'dual',
      recallProviders: ['internal'],
      warnings: [],
      total: 1
    })),
    indexImportedBomsToKnowledgebase: jest.fn(async () => ({
      knowledgebaseId: 'kb-workspace-1',
      indexedRootCount: 1,
      chunkCount: 1,
      createdCount: 1,
      skippedCount: 0,
      warnings: []
    })),
    deleteMatchesForContract: jest.fn(async () => 2),
    deleteMatchesForContractLine: jest.fn(async () => 1)
  }
  const materialItemService = {
    findRecentImportRoots: jest.fn(async () => [
      {
        id: 'root-1',
        itemNumber: 'ROOT',
        version: 'A',
        importedAt: new Date('2026-01-01T00:00:00.000Z'),
        sourceFileName: Buffer.from('标准PBOM导入-S51内机.xlsx', 'utf8').toString('latin1'),
        productProfile: {
          id: 'profile-1',
          rootId: 'root-1',
          status: 'active',
          basicAttributes: [{ key: 'platform', label: '平台', value: 'S51', normalizedValue: 'S51' }],
          componentRows: [{ roleKey: 'bearing', itemNumber: 'BEARING-1', roleCardinality: 'single' }]
        }
      }
    ]),
    getProductProfileContext: jest.fn(async () => ({
      profiles: [
        {
          profileId: 'manual-profile-1',
          profileKey: 'manual:YBX4',
          profileSource: 'manual',
          status: 'active',
          basicProfileText: '型号 YBX4。',
          contextText: '# BomProductProfile 1\n型号 YBX4。'
        }
      ],
      contextText: '# BomProductProfile 1\n型号 YBX4。'
    })),
    findTree: jest.fn(async () => [{ id: 'root-1', itemNumber: 'ROOT', children: [] }]),
    delete: jest.fn(async () => ({ affected: 3 })),
    prepareProfileUnderstandingChatMessage: jest.fn(async () => ({
      rootId: 'root-1',
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: '请理解导入PBOM并调用 bom_update_imported_bom_profile rootId: root-1',
        clientMessageId: 'bom-material-profile-understanding:root-1:message-1',
        files: [],
        attachments: [],
        references: [
          {
            type: 'quote',
            label: '导入PBOM根节点及关键子件',
            source: 'bom-material-root:root-1',
            text: '{"root":{"id":"root-1","name":"YBX5-315M-8"}}'
          }
        ],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'understand_imported_bom_profile',
            rootId: 'root-1',
            clientMessageId: 'bom-material-profile-understanding:root-1:message-1'
          }
        }
      }
    })),
    markAiProfileUnderstandingDispatched: jest.fn(async () => ({
      id: 'root-1',
      itemNumber: 'ROOT',
      aiProfile: {
        status: 'dispatched',
        clientMessageId: 'bom-material-profile-understanding:root-1:message-1',
        threadId: 'thread-1'
      }
    })),
    markAiProfileUnderstandingFailed: jest.fn(async () => ({
      id: 'root-1',
      itemNumber: 'ROOT',
      aiProfile: {
        status: 'failed',
        errorMessage: 'Assistant unavailable'
      }
    })),
    deleteManualProductProfile: jest.fn(async () => ({ affected: 1 })),
    upsertManualProductProfile: jest.fn(async () => ({
      id: 'manual-profile-2',
      profileKey: 'manual:YBX4-355',
      title: 'YBX4 355 成品画像',
      profileSource: 'manual',
      status: 'active',
      itemNumber: 'YBX4-355',
      productCode: 'YBX4',
      version: 'A',
      summary: 'YBX4 355 基础画像'
    }))
  }
  const pbomGenerationService = {
    findProductProfileOptions: jest.fn(async () => [
      {
        id: 'profile-1',
        label: 'WEX3 / root-1 / active',
        rootId: 'root-1',
        status: 'active'
      }
    ]),
    getProcessViewData: jest.fn(async () => ({
      items: [
        {
          key: 'profile',
          title: '属性定义',
          status: 'done',
          summary: '1 个可用画像'
        },
        {
          key: 'approval',
          title: '审批创建',
          status: 'active',
          summary: '可生成插件内 PBOM 快照'
        }
      ],
      stages: [
        {
          key: 'profile',
          title: '属性定义',
          status: 'done',
          summary: '1 个可用画像'
        },
        {
          key: 'agreement',
          title: '协议提取',
          status: 'done',
          summary: '1 条要求'
        },
        {
          key: 'contract',
          title: '合同提取',
          status: 'done',
          summary: '已提取 1 条成品行'
        },
        {
          key: 'recall',
          title: '检索相近',
          status: 'done',
          summary: 'run run-1 / 2 个候选'
        },
        {
          key: 'difference',
          title: '差异处理',
          status: 'done',
          summary: '1/1 行候选已采纳'
        },
        {
          key: 'approval',
          title: '审批创建',
          status: 'active',
          summary: '可创建最终 PBOM 快照'
        }
      ],
      entityCards: [
        {
          id: 'profile:summary',
          stage: 'profile',
          entity: 'BomProductProfile + BomDocumentIntakeConfig',
          title: 'BOM 属性画像',
          status: 'ready'
        },
        {
          id: 'contract:document',
          stage: 'contract',
          entity: 'BomContractDocument',
          title: 'DEMO-CONTRACT-001',
          status: 'parsed'
        }
      ],
      edges: [
        {
          id: 'profile:contract',
          from: 'profile:summary',
          to: 'contract:document',
          label: 'contractId=contract-1'
        }
      ],
      total: 6,
      summary: {
        mode: 'process',
        status: 'ready',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        runId: 'run-1',
        canGenerate: true,
        blockers: [],
        metrics: {
          productCount: 1,
          acceptedMatchCount: 1,
          generatedPbomCount: 0
        }
      },
      meta: {
        contractOptions: [
          {
            id: 'contract-1',
            contractNo: 'DEMO-CONTRACT-001',
            label: 'DEMO-CONTRACT-001 / 示例买方'
          }
        ],
        generatedPbom: null,
        productProfileOptions: [
          {
            id: 'profile-1',
            label: 'WEX3 / root-1 / active',
            rootId: 'root-1',
            status: 'active'
          }
        ],
        productProfileBinding: {
          source: 'reference_package_unbound',
          referencePackage: { id: 'package-1', packageCode: 'REF-001', version: 'v1' },
          productProfile: null
        },
        entityCards: [
          {
            id: 'profile:summary',
            stage: 'profile',
            entity: 'BomProductProfile + BomDocumentIntakeConfig',
            title: 'BOM 属性画像',
            status: 'ready'
          }
        ],
        edges: [
          {
            id: 'profile:contract',
            from: 'profile:summary',
            to: 'contract:document',
            label: 'contractId=contract-1'
          }
        ]
      }
    })),
    bindReferencePackageProductProfile: jest.fn(async () => ({
      referencePackage: {
        id: 'package-1',
        packageCode: 'REF-001',
        version: 'v1',
        boundProductProfileId: 'profile-1',
        boundProductProfileRootId: 'root-1'
      },
      productProfile: {
        id: 'profile-1',
        label: 'WEX3 / root-1 / active',
        rootId: 'root-1',
        status: 'active'
      }
    })),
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
  const technicalNoticeService = {
    getTechnicalNoticeViewData: jest.fn(async () => ({
      items: [
        {
          id: 'line-1',
          noticeId: 'notice-1',
          lineNo: '1',
          operationType: 'replace',
          originalMaterialNo: 'old-1',
          targetMaterialNo: 'new-1',
          reviewStatus: 'pending',
          matchStatus: 'matched'
        }
      ],
      total: 1,
      summary: {
        mode: 'technicalNotices',
        noticesTotal: 1,
        stats: {
          total: 1,
          pending: 1,
          matched: 1
        }
      },
      meta: {
        notices: [
          {
            id: 'notice-1',
            noticeNo: 'TN-001',
            workOrderNo: 'WO-001',
            status: 'parsed'
          }
        ],
        selectedNoticeId: 'notice-1'
      }
    })),
    getMaterialMasterViewData: jest.fn(async () => ({
      items: [
        {
          id: 'material-1',
          materialNo: 'new-1',
          materialName: '目标物料',
          status: 'active'
        }
      ],
      total: 1,
      summary: {
        mode: 'materialMaster',
        page: 1,
        pageSize: 20
      },
      meta: {
        viewMode: 'materialMaster'
      }
    })),
    matchTechnicalNoticeMaterials: jest.fn(async () => ({
      noticeId: 'notice-1',
      lineCount: 1,
      matched: 1,
      ambiguous: 0,
      unmatched: 0,
      notRequired: 0
    })),
    getTechnicalNoticeMaterialMatchDetail: jest.fn(async () => ({
      lineId: 'line-1',
      noticeId: 'notice-1',
      matchStatus: 'matched',
      matchCandidates: [],
      matchTrace: undefined
    })),
    reindexMaterialMastersToKnowledgebase: jest.fn(async () => [
      {
        knowledgebaseId: 'kb-workspace-1',
        indexedMaterialCount: 1,
        chunkCount: 1,
        createdCount: 1,
        skippedCount: 0,
        warnings: []
      }
    ]),
    saveTechnicalNoticeLineReview: jest.fn(async () => ({
      id: 'line-1',
      noticeId: 'notice-1',
      reviewStatus: 'confirmed',
      finalTargetMaterialNo: 'new-1'
    })),
    upsertMaterialMaster: jest.fn(async () => ({
      id: 'material-1',
      materialNo: 'new-1',
      materialName: '目标物料',
      status: 'active'
    })),
    confirmMaterialMasterMerge: jest.fn(async () => ({
      standardMaterial: {
        id: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料'
      },
      mappings: [
        {
          id: 'mapping-1',
          materialMasterId: 'material-2',
          materialNo: 'old-1',
          relationType: 'merged',
          status: 'active'
        }
      ],
      materials: [],
      events: []
    })),
    searchStandardMaterialMasters: jest.fn(async () => [
      {
        id: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料',
        isStandard: true
      }
    ]),
    prepareMaterialMasterSimilarityChatMessage: jest.fn(async () => ({
      materialMasterId: 'material-1',
      materialNo: 'new-1',
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: 'find similar materials',
        clientMessageId: 'material-similar-message-1',
        files: [],
        attachments: [],
        references: [],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'recommend_similar_material_masters',
            materialMasterId: 'material-1',
            materialNo: 'new-1',
            topK: 10,
            clientMessageId: 'material-similar-message-1'
          }
        }
      }
    })),
    markMaterialMasterSimilarityDispatched: jest.fn(async () => ({
      sourceMaterial: {
        id: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料'
      },
      review: {
        status: 'dispatched',
        clientMessageId: 'material-similar-message-1',
        sourceMaterialMasterId: 'material-1',
        sourceMaterialNo: 'new-1'
      },
      recommendedCandidates: [],
      rejectedCandidates: []
    })),
    markMaterialMasterSimilarityFailed: jest.fn(async () => ({
      sourceMaterial: {
        id: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料'
      },
      review: {
        status: 'failed',
        clientMessageId: 'material-similar-message-1',
        sourceMaterialMasterId: 'material-1',
        sourceMaterialNo: 'new-1',
        errorMessage: 'ChatKit timeout'
      },
      recommendedCandidates: [],
      rejectedCandidates: []
    })),
    getMaterialMasterSimilarityReview: jest.fn(async () => ({
      sourceMaterial: {
        id: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料'
      },
      review: {
        status: 'completed',
        clientMessageId: 'material-similar-message-1',
        sourceMaterialMasterId: 'material-1',
        sourceMaterialNo: 'new-1',
        summary: '建议归并相似物料'
      },
      recommendedCandidates: [
        {
          id: 'material-2',
          materialNo: 'new-2',
          materialName: '相似物料',
          matchScore: 0.82,
          confidence: 0.82,
          reason: '名称和分类接近',
          recommendationType: 'possible_same_material'
        }
      ],
      rejectedCandidates: []
    })),
    prepareOriginalBomAiBindingChatMessage: jest.fn(async () => ({
      noticeId: 'notice-1',
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: 'find original bom',
        clientMessageId: 'client-message-1',
        files: [],
        attachments: [],
        references: [],
        followUpMode: 'queue',
        state: {
          bomDocumentIntake: {
            action: 'bind_technical_notice_original_bom',
            noticeId: 'notice-1',
            clientMessageId: 'client-message-1'
          }
        }
      }
    }))
  }
  const contractDocumentService = {
    findContracts: jest.fn(async () => ({
      items: [
        {
          id: 'contract-1',
          contractNo: 'DEMO-CONTRACT-001',
          label: 'DEMO-CONTRACT-001 / 示例买方',
          productCount: 1,
          buyer: '示例买方',
          updatedAt: new Date('2026-05-18T00:00:00.000Z'),
          contract: { contractNo: 'DEMO-CONTRACT-001' },
          products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }],
          technicalSummary: { attributeCount: 2, differenceCount: 1, pendingDifferenceCount: 1 }
        }
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      search: 'DEMO'
    })),
    findRecentContracts: jest.fn(async () => [
      {
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        label: 'DEMO-CONTRACT-001 / 示例买方',
        productCount: 1,
        contract: { contractNo: 'DEMO-CONTRACT-001' },
        products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }]
      }
    ]),
    getContractForMatch: jest.fn(async () => ({
      contract: { contractNo: 'DEMO-CONTRACT-001' },
      products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }]
    })),
    rebuildTechnicalDifferences: jest.fn(async () => ({
      attributeCount: 2,
      differenceCount: 1,
      pendingDifferenceCount: 1
    })),
    findParsedContractSourceDocument: jest.fn(async () => ({
      contract: {
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001'
      },
      sourceDocument: {
        role: 'contract',
        name: '示例合同DEMO-CONTRACT-001.pdf',
        fileAssetId: 'file-asset-1'
      }
    })),
    startReparseContract: jest.fn(async () => ({
      id: 'job-1',
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-001',
      status: 'running',
      taskId: 'task-1'
    })),
    prepareReparseChatMessage: jest.fn(async () => ({
      job: {
        id: 'job-1',
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        status: 'queued'
      },
      commandKey: 'assistant.chat.send_message',
      payload: {
        text: '重新解析',
        clientMessageId: 'bom-contract-reparse:job-1',
        files: [],
        attachments: [],
        references: [],
        followUpMode: 'queue',
        state: {}
      }
    })),
    markReparseJobDispatched: jest.fn(async () => ({
      id: 'job-1',
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-001',
      status: 'running',
      dispatchMode: 'chatkit'
    })),
    deleteContract: jest.fn(async () => ({
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-001',
      deletedCount: 1
    })),
    deleteContractProductLine: jest.fn(async () => ({
      contractId: 'contract-1',
      contractNo: 'DEMO-CONTRACT-001',
      deletedLineNo: '1',
      deletedCount: 1,
      productCount: 0
    })),
    reviewTechnicalDifference: jest.fn(async () => ({
      id: 'difference-1',
      status: 'confirmed'
    }))
  }
  const knowledgebaseApi = {
    list: jest.fn(async () => [
      {
        id: 'kb-workspace-1',
        name: 'Workspace BOM Knowledgebase',
        type: 'Standard',
        status: 'ready',
        permission: 'Private',
        workspaceId: 'workspace-1',
        graphRag: { enabled: true },
        graphStatus: 'ready'
      }
    ]),
    search: jest.fn(),
    writeChunk: jest.fn(),
    deleteChunks: jest.fn(async () => ({ deletedCount: 2 }))
  }
  const assistantTaskApi = {
    startTask: jest.fn(),
    getTaskStatus: jest.fn()
  }
  const fileApi = {
    resolveFile: jest.fn(async (input: any) => {
      if (input.fileAssetId === 'file-asset-1') {
        return {
          id: 'file-asset-1',
          fileId: 'file-asset-1',
          fileAssetId: 'file-asset-1',
          storageFileId: 'storage-1',
          name: '示例合同DEMO-CONTRACT-001.pdf',
          mimeType: 'application/pdf',
          size: 1024,
          url: 'https://files.example/contract.pdf',
          previewUrl: 'https://files.example/contract.pdf'
        }
      }
      return null
    })
  }
  const referenceLibraryService = {
    getReferenceViewData: jest.fn(async () => ({
      items: [
        {
          id: 'pkg-1',
          packageCode: '25C13087',
          version: 'v1',
          status: 'active',
          active: true,
          requirementCount: 3,
          confirmedRequirementCount: 2
        }
      ],
      total: 1,
      summary: {
        mode: 'referencePackages',
        page: 1,
        pageSize: 50
      }
    })),
    reviewRequirement: jest.fn(async () => ({
      id: 'req-1',
      requirementKey: 'motor.protectionGrade',
      status: 'confirmed'
    })),
    finalizeReferencePackage: jest.fn(async () => ({
      id: 'pkg-1',
      packageCode: '25C13087',
      status: 'active',
      active: true
    })),
    reindexReferencePackageToKnowledgebase: jest.fn(async () => ({
      knowledgebaseId: 'kb-workspace-1',
      packageId: 'pkg-1',
      packageCode: '25C13087',
      indexedRequirementCount: 2,
      chunkCount: 2,
      createdCount: 2,
      skippedCount: 0,
      deletedChunkCount: 1,
      warnings: []
    })),
    reprocessReferenceSourceDocument: jest.fn(async () => ({
      packageId: 'pkg-1',
      sourceDocumentId: 'doc-1',
      knowledgebaseId: 'kb-workspace-1',
      knowledgeDocumentId: 'kb-doc-1',
      processingStarted: true,
      documents: [],
      warnings: []
    })),
    deleteReferencePackage: jest.fn(async () => ({
      packageId: 'pkg-1',
      deletedPackageCount: 1,
      deletedKnowledgeDocumentCount: 1,
      warnings: []
    })),
    deleteReferenceSourceDocument: jest.fn(async () => ({
      packageId: 'pkg-1',
      sourceDocumentId: 'doc-1',
      deletedSourceDocumentCount: 1,
      deletedKnowledgeDocumentCount: 1,
      warnings: []
    })),
    deleteReferenceRequirement: jest.fn(async () => ({
      packageId: 'pkg-1',
      requirementId: 'req-1',
      deletedRequirementCount: 1,
      deletedRequirementIndexChunkCount: 1,
      warnings: []
    })),
    createReferencePackageFromKnowledgebaseDocuments: jest.fn(async () => ({
      package: {
        id: 'pkg-upload',
        packageCode: '25C13087',
        version: 'v1',
        status: 'ingesting',
        active: false,
        sourceDocumentCount: 1
      },
      sourceDocument: {
        id: 'doc-upload',
        packageId: 'pkg-upload',
        fileName: '25C13087-reference.zip',
        parseStatus: 'pending'
      },
      sourceDocumentCount: 1,
      warningCount: 1,
      warnings: ['Archive upload was registered as a reference package source.']
    }))
  }
  const knowledgebaseDocumentsApi = {
    uploadFile: jest.fn(async () => ({
      name: '25C13087-reference.pdf',
      filePath: 'files/contract-reference-packages/25C13087/25C13087-reference.pdf',
      fileUrl: 'https://files.example/25C13087-reference.pdf',
      mimeType: 'application/pdf',
      size: 7,
      sourceHash: 'hash-single'
    })),
    importArchive: jest.fn(async () => ({
      archive: {
        name: '25C13087-reference.zip',
        filePath: 'files/contract-reference-packages/25C13087/_archives/25C13087-reference.zip',
        fileUrl: 'https://files.example/25C13087-reference.zip',
        mimeType: 'application/zip',
        size: 7,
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
      skipped: [],
      warnings: [],
      processingStarted: true
    })),
    createDocuments: jest.fn(async () => ({
      documents: [
        {
          id: 'kb-doc-single',
          name: '25C13087-reference.pdf',
          filePath: 'files/contract-reference-packages/25C13087/25C13087-reference.pdf',
          fileUrl: 'https://files.example/25C13087-reference.pdf',
          mimeType: 'application/pdf',
          size: 7,
          status: 'waiting',
          knowledgebaseId: 'kb-workspace-1',
          metadata: {
            documentType: 'contract-reference-source',
            packageCode: '25C13087',
            sourceHash: 'hash-single'
          }
        }
      ],
      processingStarted: true
    })),
    startProcessing: jest.fn(),
    getDocumentStatus: jest.fn(),
    deleteDocuments: jest.fn(async () => ({
      knowledgebaseId: 'kb-workspace-1',
      documentIds: ['kb-doc-1'],
      deletedDocumentCount: 1,
      missingDocumentIds: []
    }))
  }
  const workspaceFilesApi = {
    uploadBuffer: jest.fn(async (input: { originalName: string; size: number }) => ({
      name: input.originalName,
      filePath: `exports/pbom-library/templates/${input.originalName}`,
      workspacePath: `/workspace/exports/pbom-library/templates/${input.originalName}`,
      url: `https://files.example/${encodeURIComponent(input.originalName)}`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: input.size,
      catalog: 'xperts'
    })),
    resolveFile: jest.fn(async (reference: { filePath: string }) => ({
      ...reference,
      name: reference.filePath.slice(reference.filePath.lastIndexOf('/') + 1),
      size: 4096
    }))
  }
  const runtimeCapabilities = {
    get: jest.fn((key: any) => {
      if (key?.id === 'platform.assistant_task') {
        return assistantTaskApi
      }
      if (key?.id === 'platform.file') {
        return fileApi
      }
      if (key?.id === 'platform.knowledgebase.documents') {
        return knowledgebaseDocumentsApi
      }
      if (key?.id === 'platform.workspace.files') {
        return workspaceFilesApi
      }
      return knowledgebaseApi
    })
  }
  const pbomProfileReviewService = {
    reviewAttributes: jest.fn(async () => ({
      rootId: 'root-1',
      productProfileId: 'profile-1',
      status: 'pending',
      profileVersion: 4,
      reviewedKeys: ['rated_power'],
      pendingRequiredKeys: []
    })),
    activateProfile: jest.fn(async () => ({
      rootId: 'root-1',
      productProfileId: 'profile-1',
      status: 'active',
      profileVersion: 5,
      reviewedKeys: [],
      pendingRequiredKeys: []
    }))
  }
  const createProvider = () =>
    new BomDocumentIntakeViewProvider(
      service as any,
      contractDocumentService as any,
      matcherService as any,
      excelImportService as any,
      materialItemService as any,
      pbomGenerationService as any,
      technicalNoticeService as unknown as BomTechnicalNoticeService,
      runtimeCapabilities as any,
      undefined,
      referenceLibraryService as any,
      undefined,
      pbomProfileReviewService as any
    )

  const context = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    workspaceId: 'workspace-1',
    userId: 'user-1',
    hostType: 'agent',
    hostId: 'assistant-1',
    slots: [],
    capabilities: {
      features: [
        BOM_DOCUMENT_INTAKE_FEATURE,
        BOM_REVIEW_WORKBENCH_CAPABILITY,
        BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
        BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
        BOM_PBOM_LIBRARY_FEATURE,
        BOM_TECHNICAL_NOTICE_FEATURE,
        BOM_ALGORITHM_CONFIG_ADMIN_FEATURE
      ]
    },
    hostState: {
      agent: {
        key: 'agent-main',
        connections: [
          {
            type: 'knowledgebase',
            id: 'kb-1'
          }
        ]
      }
    }
  } as any

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('returns tool and fixed workbench manifests', () => {
    const provider = createProvider()
    const mainManifests = provider.getViewManifests(context, AGENT_WORKBENCH_MAIN_SLOT)
    const fixedManifests = provider.getViewManifests(context, AGENT_WORKBENCH_FIXED_SLOT)
    const main = mainManifests.find((item) => item.key === 'review')!
    const profile = mainManifests.find((item) => item.key === BOM_PRODUCT_PROFILE_VIEW_KEY)!
    const pbomLibrary = mainManifests.find((item) => item.key === BOM_PBOM_LIBRARY_VIEW_KEY)!
    const technicalNotice = mainManifests.find((item) => item.key === BOM_TECHNICAL_NOTICE_VIEW_KEY)!
    const reference = mainManifests.find((item) => item.key === BOM_REFERENCE_LIBRARY_VIEW_KEY)!
    const config = mainManifests.find((item) => item.key === BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY)!
    const fixed = fixedManifests.find((item) => item.key === 'review')!
    const fixedProfile = fixedManifests.find((item) => item.key === BOM_PRODUCT_PROFILE_VIEW_KEY)!
    const fixedTechnicalNotice = fixedManifests.find((item) => item.key === BOM_TECHNICAL_NOTICE_VIEW_KEY)!

    expect(main.view.type).toBe('remote_component')
    expect(main.activation?.requiredFeatures).toEqual([BOM_REVIEW_WORKBENCH_CAPABILITY])
    expect(main.dataSource.querySchema?.supportsSort).toBe(true)
    expect(main.clientCommands?.some((command) => command.key === 'workbench.file.open')).toBe(true)
    expect(main.actions?.some((action) => action.key === 'resolve_source_document_file')).toBe(true)
    expect(main.actions?.some((action) => action.key === 'prepare_match_ai_review_chat_message')).toBe(true)
    expect(main.actions?.some((action) => action.key === 'generate_contract_pbom')).toBe(true)
    expect(main.actions?.some((action) => action.key === 'bind_reference_package_profile')).toBe(false)
    expect(main.actions?.some((action) => action.key === 'preview_material_excel')).toBe(false)
    expect(
      main.actions?.some((action) => action.key === 'prepare_imported_bom_profile_ai_understanding_chat_message')
    ).toBe(false)
    expect(main.actions?.some((action) => action.key === 'review_reference_requirement')).toBe(false)
    expect(main.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual([
      ...BOM_CONTRACT_PROCESSING_TOOL_NAMES,
      ...BOM_PBOM_LIBRARY_TOOL_NAMES
    ])
    expect(profile.view.type).toBe('remote_component')
    expect(profile.title).toEqual({ en_US: 'Data Maintenance', zh_Hans: '数据维护' })
    expect(profile.workbench?.menu?.label).toBeUndefined()
    expect(profile.activation?.requiredFeatures).toEqual([BOM_PRODUCT_PROFILE_ADMIN_FEATURE])
    expect(profile.actions?.some((action) => action.key === 'upsert_manual_product_profile')).toBe(true)
    expect(profile.actions?.some((action) => action.key === 'upsert_material_master')).toBe(true)
    expect(profile.actions?.some((action) => action.key === 'preview_material_excel')).toBe(false)
    expect(profile.actions?.some((action) => action.key === 'commit_material_excel')).toBe(false)
    expect(
      profile.actions?.some((action) => action.key === 'prepare_imported_bom_profile_ai_understanding_chat_message')
    ).toBe(false)
    expect(profile.actions?.some((action) => action.key === 'delete_material_tree')).toBe(false)
    expect(profile.actions?.some((action) => action.key === 'index_imported_boms_to_knowledgebase')).toBe(false)
    expect(profile.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual([
      ...BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES,
      ...BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES
    ])
    expect(pbomLibrary.title).toEqual({ en_US: 'Standard PBOM Library', zh_Hans: '标准 PBOM 库' })
    expect(pbomLibrary.view.type).toBe('remote_component')
    expect(pbomLibrary.view.component.entry).toBe(BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY)
    expect(pbomLibrary.activation?.requiredFeatures).toEqual([BOM_PBOM_LIBRARY_FEATURE])
    expect(pbomLibrary.actions?.find((action) => action.key === 'preview_material_excel')?.transport).toBe('file')
    expect(pbomLibrary.actions?.find((action) => action.key === 'commit_material_excel')?.transport).toBe('file')
    expect(pbomLibrary.actions?.some((action) => action.key === 'download_material_excel_template')).toBe(true)
    expect(pbomLibrary.fileAccess?.purposes).toEqual(['download'])
    expect(pbomLibrary.actions?.some((action) => action.key === 'delete_material_tree')).toBe(true)
    expect(pbomLibrary.actions?.some((action) => action.key === 'upsert_manual_product_profile')).toBe(true)
    expect(
      pbomLibrary.actions?.some((action) => action.key === 'prepare_imported_bom_profile_ai_understanding_chat_message')
    ).toBe(true)
    expect(pbomLibrary.actions?.some((action) => action.key === 'review_imported_bom_profile_attributes')).toBe(true)
    expect(pbomLibrary.actions?.some((action) => action.key === 'activate_imported_bom_profile')).toBe(true)
    expect(pbomLibrary.actions?.some((action) => action.key === 'index_imported_boms_to_knowledgebase')).toBe(true)
    expect(pbomLibrary.clientCommands?.some((command) => command.key === 'assistant.chat.send_message')).toBe(true)
    expect(pbomLibrary.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual([
      ...BOM_PBOM_LIBRARY_TOOL_NAMES
    ])
    expect(technicalNotice.view.type).toBe('remote_component')
    expect(technicalNotice.title).toEqual({ en_US: 'Technical Notice', zh_Hans: '技术通知单' })
    expect(technicalNotice.activation?.requiredFeatures).toEqual([BOM_TECHNICAL_NOTICE_FEATURE])
    expect(technicalNotice.clientCommands?.some((command) => command.key === 'assistant.chat.send_message')).toBe(true)
    expect(
      technicalNotice.actions?.some((action) => action.key === 'prepare_technical_notice_original_bom_ai_chat_message')
    ).toBe(true)
    expect(technicalNotice.actions?.some((action) => action.key === 'match_technical_notice_materials')).toBe(true)
    expect(technicalNotice.actions?.some((action) => action.key === 'review_technical_notice_line')).toBe(true)
    expect(technicalNotice.hostEvents?.subscriptions?.[0]?.filter?.toolNames).toEqual([
      ...BOM_TECHNICAL_NOTICE_TOOL_NAMES
    ])
    expect(reference.activation?.requiredFeatures).toEqual([BOM_REFERENCE_LIBRARY_ADMIN_FEATURE])
    expect(reference.view.type).toBe('remote_component')
    expect(reference.title).toEqual({ en_US: 'Technical Agreement Library', zh_Hans: '技术协议资料库' })
    expect(reference.clientCommands?.some((command) => command.key === 'workbench.file.open')).toBe(true)
    expect(reference.actions?.find((action) => action.key === 'upload_reference_package')?.transport).toBe('file')
    expect(reference.actions?.some((action) => action.key === 'resolve_source_document_file')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'review_reference_requirement')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'delete_reference_package')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'delete_reference_source_document')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'reprocess_reference_source_document')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'delete_reference_requirement')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'reindex_reference_package_to_knowledgebase')).toBe(true)
    expect(reference.actions?.some((action) => action.key === 'bind_reference_package_profile')).toBe(true)
    expect(config.activation?.requiredFeatures).toEqual([BOM_ALGORITHM_CONFIG_ADMIN_FEATURE])
    expect(fixed.workbench?.fixed).toBe(true)
    expect(fixed.workbench?.menu?.enabled).toBe(true)
    expect(fixed.icon?.type).toBe('svg')
    expect(fixed.workbench?.menu?.icon?.type).toBe('svg')
    expect(fixedProfile.workbench?.fixed).toBe(true)
    expect(fixedProfile.workbench?.menu?.enabled).toBe(true)
    expect(fixedProfile.workbench?.menu?.label).toEqual({ en_US: 'Data Maintenance', zh_Hans: '数据维护' })
    expect(fixedTechnicalNotice.workbench?.fixed).toBe(true)
    expect(fixedTechnicalNotice.workbench?.menu?.enabled).toBe(true)
  })

  it('loads data for a scoped assistant host', async () => {
    const provider = createProvider()

    await provider.getViewData(context, 'review', {
      parameters: {
        workOrderId: 'work-order-1'
      }
    })

    expect(service.getViewData).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      {
        workOrderId: 'work-order-1',
        workOrderNo: undefined
      }
    )
  })

  it('loads process flow data and generates contract PBOM snapshots', async () => {
    const provider = createProvider()

    const data = await provider.getViewData(context, 'review', {
      parameters: {
        viewMode: 'process',
        contractId: 'contract-1',
        runId: 'run-1'
      }
    })
    const result = await provider.executeViewAction(context, 'review', 'generate_contract_pbom', {
      input: {
        contractId: 'contract-1',
        runId: 'run-1'
      }
    })

    expect(pbomGenerationService.getProcessViewData).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        runId: 'run-1'
      }
    )
    expect(pbomGenerationService.generateContractPbom).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        runId: 'run-1',
        force: undefined
      }
    )
    expect(data.summary).toEqual(expect.objectContaining({ mode: 'process', canGenerate: true }))
    expect((data as any).stages.map((stage: any) => stage.title)).toContain('审批创建')
    expect((data as any).entityCards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entity: 'BomProductProfile + BomDocumentIntakeConfig'
        })
      ])
    )
    expect((data as any).edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'contractId=contract-1'
        })
      ])
    )
    expect(result.success).toBe(true)
    expect(result.data).toEqual(
      expect.objectContaining({
        generatedPbomId: 'generated-pbom-1',
        pbomNo: 'PBOM-DEMO-CONTRACT-001-20260608090000',
        productCount: 1
      })
    )
  })

  it('loads reference library data from the dedicated admin view', async () => {
    const provider = createProvider()

    const result = await provider.getViewData(context, BOM_REFERENCE_LIBRARY_VIEW_KEY, {
      parameters: {
        viewMode: 'referenceRequirements',
        packageId: 'pkg-1'
      },
      page: 1,
      pageSize: 50,
      search: 'IP55'
    })

    expect(referenceLibraryService.getReferenceViewData).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        viewMode: 'referenceRequirements',
        packageId: 'pkg-1',
        search: 'IP55'
      }),
      expect.objectContaining({
        knowledgebaseDocuments: knowledgebaseDocumentsApi
      })
    )
    expect((result.meta as any).knowledgebaseOptions[0].id).toBe('kb-workspace-1')
    expect((result.meta as any).productProfileOptions[0].id).toBe('profile-1')
  })

  it('loads technical notice data from the dedicated view', async () => {
    const provider = createProvider()

    const result = await provider.getViewData(context, BOM_TECHNICAL_NOTICE_VIEW_KEY, {
      parameters: {
        noticeId: 'notice-1'
      },
      page: 1,
      pageSize: 20,
      search: 'TN-001'
    })

    expect(technicalNoticeService.getTechnicalNoticeViewData).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        noticeId: 'notice-1',
        search: 'TN-001',
        page: 1,
        pageSize: 20
      })
    )
    expect(result.summary).toEqual(expect.objectContaining({ mode: 'technicalNotices' }))
    expect(result.items?.[0]).toEqual(expect.objectContaining({ operationType: 'replace' }))
  })

  it('loads material master data from the data maintenance tab', async () => {
    const provider = createProvider()

    const result = await provider.getViewData(context, BOM_PRODUCT_PROFILE_VIEW_KEY, {
      parameters: {
        viewMode: 'materialMaster',
        status: 'active'
      },
      page: 1,
      pageSize: 20,
      search: '目标物料'
    })

    expect(technicalNoticeService.getMaterialMasterViewData).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      {
        search: '目标物料',
        status: 'active',
        page: 1,
        pageSize: 20
      }
    )
    expect(result.summary).toEqual(expect.objectContaining({ mode: 'materialMaster' }))
    expect(result.items?.[0]).toEqual(expect.objectContaining({ materialNo: 'new-1' }))
  })

  it('executes reference library admin actions only on the dedicated view', async () => {
    const provider = createProvider()

    const unsupported = await provider.executeViewAction(context, 'review', 'review_reference_requirement', {
      targetId: 'req-1',
      input: {
        status: 'confirmed'
      }
    })
    const review = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'review_reference_requirement',
      {
        targetId: 'req-1',
        input: {
          status: 'confirmed',
          reviewComment: '确认'
        }
      }
    )
    const finalize = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'finalize_reference_package',
      {
        targetId: 'pkg-1',
        input: {
          status: 'active',
          active: true
        }
      }
    )
    const reindex = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'reindex_reference_package_to_knowledgebase',
      {
        targetId: 'pkg-1',
        input: {
          knowledgebaseId: 'kb-workspace-1'
        }
      }
    )
    const reprocessSourceDocument = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'reprocess_reference_source_document',
      {
        targetId: 'doc-1',
        input: {}
      }
    )
    const deletePackage = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'delete_reference_package',
      {
        targetId: 'pkg-1',
        input: {}
      }
    )
    const deleteSourceDocument = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'delete_reference_source_document',
      {
        targetId: 'doc-1',
        input: {}
      }
    )
    const deleteRequirement = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'delete_reference_requirement',
      {
        targetId: 'req-1',
        input: {}
      }
    )
    const bindProductProfile = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'bind_reference_package_profile',
      {
        targetId: 'pkg-1',
        input: {
          productProfileId: 'profile-1'
        }
      }
    )

    expect(unsupported.success).toBe(false)
    expect(referenceLibraryService.reviewRequirement).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        requirementId: 'req-1',
        status: 'confirmed',
        reviewComment: '确认'
      }
    )
    expect(referenceLibraryService.finalizeReferencePackage).toHaveBeenCalledWith(
      expect.objectContaining({
        packageId: 'pkg-1',
        status: 'active',
        active: true
      }),
      expect.objectContaining({ assistantId: 'assistant-1' })
    )
    expect(referenceLibraryService.reindexReferencePackageToKnowledgebase).toHaveBeenCalledWith(
      expect.objectContaining({
        packageId: 'pkg-1',
        knowledgebaseId: 'kb-workspace-1'
      }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebase: knowledgebaseApi,
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1']
      })
    )
    expect(referenceLibraryService.reprocessReferenceSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({ sourceDocumentId: 'doc-1' }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebaseDocuments: knowledgebaseDocumentsApi
      })
    )
    expect(referenceLibraryService.deleteReferencePackage).toHaveBeenCalledWith(
      expect.objectContaining({ packageId: 'pkg-1' }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebase: knowledgebaseApi,
        knowledgebaseDocuments: knowledgebaseDocumentsApi,
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1']
      })
    )
    expect(referenceLibraryService.deleteReferenceSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({ sourceDocumentId: 'doc-1' }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebase: knowledgebaseApi,
        knowledgebaseDocuments: knowledgebaseDocumentsApi,
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1']
      })
    )
    expect(referenceLibraryService.deleteReferenceRequirement).toHaveBeenCalledWith(
      expect.objectContaining({ requirementId: 'req-1' }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebase: knowledgebaseApi,
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1']
      })
    )
    expect(pbomGenerationService.bindReferencePackageProductProfile).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        packageId: 'pkg-1',
        productProfileId: 'profile-1',
        profileKey: undefined,
        rootId: undefined
      }
    )
    expect(review.success).toBe(true)
    expect(finalize.success).toBe(true)
    expect(reindex.success).toBe(true)
    expect(deletePackage.success).toBe(true)
    expect(deleteSourceDocument.success).toBe(true)
    expect(reprocessSourceDocument.success).toBe(true)
    expect(deleteRequirement.success).toBe(true)
    expect(bindProductProfile.success).toBe(true)
  })

  it('executes technical notice actions only on the dedicated view', async () => {
    const provider = createProvider()

    const unsupported = await provider.executeViewAction(context, 'review', 'review_technical_notice_line', {
      targetId: 'line-1',
      input: {
        reviewStatus: 'confirmed'
      }
    })
    const match = await provider.executeViewAction(
      context,
      BOM_TECHNICAL_NOTICE_VIEW_KEY,
      'match_technical_notice_materials',
      {
        targetId: 'notice-1',
        input: {
          topK: 5
        }
      }
    )
    const prepareOriginalBom = await provider.executeViewAction(
      context,
      BOM_TECHNICAL_NOTICE_VIEW_KEY,
      'prepare_technical_notice_original_bom_ai_chat_message',
      {
        targetId: 'notice-1'
      }
    )
    const review = await provider.executeViewAction(
      context,
      BOM_TECHNICAL_NOTICE_VIEW_KEY,
      'review_technical_notice_line',
      {
        targetId: 'line-1',
        input: {
          reviewStatus: 'confirmed',
          reviewComment: '确认目标物料',
          finalTargetMaterialNo: 'new-1',
          matchedMaterialMasterId: 'material-1'
        }
      }
    )
    const materialMerge = await provider.executeViewAction(
      context,
      BOM_TECHNICAL_NOTICE_VIEW_KEY,
      'confirm_material_master_merge',
      {
        targetId: 'material-1',
        input: {
          standardMaterialMasterId: 'material-1',
          mergeMaterialMasterIds: ['material-2'],
          reviewComment: '技术通知单候选确认'
        }
      }
    )
    const standardSearch = await provider.executeViewAction(
      context,
      BOM_TECHNICAL_NOTICE_VIEW_KEY,
      'search_standard_material_masters',
      {
        input: {
          query: 'new',
          limit: 10
        }
      }
    )

    expect(unsupported.success).toBe(false)
    expect(technicalNoticeService.matchTechnicalNoticeMaterials).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        noticeId: 'notice-1',
        noticeNo: undefined,
        workOrderNo: undefined,
        lineIds: undefined,
        topK: 5,
        retrievalProvider: undefined,
        knowledgebaseIds: undefined,
        retrievalMode: undefined,
        scoreThreshold: undefined
      },
      expect.objectContaining({
        knowledgebase: expect.any(Object)
      })
    )
    expect(technicalNoticeService.prepareOriginalBomAiBindingChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        noticeId: 'notice-1'
      }
    )
    expect(technicalNoticeService.saveTechnicalNoticeLineReview).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        lineId: 'line-1',
        reviewStatus: 'confirmed',
        reviewComment: '确认目标物料',
        finalOriginalMaterialNo: undefined,
        finalOriginalMaterialName: undefined,
        finalTargetMaterialNo: 'new-1',
        finalTargetMaterialName: undefined,
        finalQuantity: undefined,
        finalUnit: undefined,
        matchedMaterialMasterId: 'material-1'
      }
    )
    expect(technicalNoticeService.confirmMaterialMasterMerge).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        standardMaterialMasterId: 'material-1',
        mergeMaterialMasterIds: ['material-2'],
        reviewComment: '技术通知单候选确认'
      })
    )
    expect(technicalNoticeService.searchStandardMaterialMasters).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        query: 'new',
        standardOnly: true,
        limit: 10
      })
    )
    expect(match.success).toBe(true)
    expect(prepareOriginalBom.success).toBe(true)
    expect(prepareOriginalBom.refresh).toBe(false)
    expect(prepareOriginalBom.data).toEqual(expect.objectContaining({ commandKey: 'assistant.chat.send_message' }))
    expect(review.success).toBe(true)
    expect(materialMerge.success).toBe(true)
    expect(standardSearch.success).toBe(true)
    expect(standardSearch.refresh).toBe(false)
  })

  it('executes material master merge actions from the main review view', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(context, 'review', 'confirm_material_master_merge', {
      targetId: 'material-1',
      input: {
        standardMaterialMasterId: 'material-1',
        mergeMaterialNos: ['old-1']
      }
    })

    expect(technicalNoticeService.confirmMaterialMasterMerge).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        standardMaterialMasterId: 'material-1',
        mergeMaterialNos: ['old-1']
      })
    )
    expect(result.success).toBe(true)
  })

  it('executes review actions and refreshes the view', async () => {
    const provider = createProvider()
    const result = await provider.executeViewAction(context, 'review', 'approve_change', {
      targetId: 'change-1',
      parameters: {
        workOrderId: 'work-order-1'
      }
    })

    expect(service.approveChange).toHaveBeenCalledWith(expect.any(Object), 'change-1')
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(true)
  })

  it('executes work-order scoped submit and commit actions', async () => {
    const provider = createProvider()

    await provider.executeViewAction(context, 'review', 'submit_review', {
      input: {
        workOrderId: 'work-order-1'
      }
    })
    const commitResult = await provider.executeViewAction(context, 'review', 'commit_bom', {
      parameters: {
        workOrderId: 'work-order-1'
      }
    })

    expect(service.submitReview).toHaveBeenCalledWith(expect.any(Object), 'work-order-1')
    expect(service.commitApprovedChanges).toHaveBeenCalledWith(expect.any(Object), 'work-order-1')
    expect(commitResult.success).toBe(true)
  })

  it('returns a safe remote component entry', async () => {
    const provider = createProvider()
    const entry = await provider.getRemoteComponentEntry(context, 'review', {
      isolation: 'iframe',
      entry: 'bom-review'
    })

    expect(entry.contentType).toBe('text/html; charset=utf-8')
    expect(entry.html).toContain('xpertai.remote_component')
    expect(entry.html).not.toContain('Authorization')
    expect(entry.html).not.toContain('assistant-1')
    expect(BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY).toBe('bom_document_intake__review')

    const profileEntry = await provider.getRemoteComponentEntry(context, BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY, {
      isolation: 'iframe',
      entry: 'bom-review'
    })
    expect(profileEntry.contentType).toBe('text/html; charset=utf-8')
    expect(profileEntry.html).toContain('xpertai.remote_component')
    expect(BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY).toBe('bom_document_intake__technical-notice')

    const technicalNoticeEntry = await provider.getRemoteComponentEntry(context, BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY, {
      isolation: 'iframe',
      entry: BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY
    })
    expect(technicalNoticeEntry.contentType).toBe('text/html; charset=utf-8')
    expect(technicalNoticeEntry.html).toContain('xpertai.remote_component')

    const referenceEntry = await provider.getRemoteComponentEntry(context, BOM_REFERENCE_LIBRARY_VIEW_KEY, {
      isolation: 'iframe',
      entry: 'bom-reference-library'
    })
    expect(referenceEntry.contentType).toBe('text/html; charset=utf-8')
    expect(referenceEntry.html).toContain('ReferenceLibraryApp')
  })

  it('loads product profiles without exposing Standard PBOM tree data', async () => {
    const provider = createProvider()

    const result = await provider.getViewData(context, BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY, {
      parameters: {}
    })

    expect(materialItemService.findRecentImportRoots).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      50
    )
    expect(materialItemService.getProductProfileContext).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({ limit: 20 })
    )
    expect(materialItemService.findTree).not.toHaveBeenCalled()
    expect(result.items).toEqual([])
    expect((result.meta as any).viewMode).toBe('productProfiles')
    expect((result.meta as any).recentImports[0].itemNumber).toBe('ROOT')
    expect((result.meta as any).manualProductProfiles[0].profileKey).toBe('manual:YBX4')
  })

  it('loads the independent Standard PBOM library from the shared PBOM services', async () => {
    const provider = createProvider()
    const result = await provider.getViewData(context, BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY, {
      parameters: { rootId: 'root-1' }
    })

    expect(materialItemService.findTree).toHaveBeenCalledWith(expect.any(Object), { rootId: 'root-1' })
    expect(result.items).toEqual([{ id: 'root-1', itemNumber: 'ROOT', children: [] }])
    expect((result.meta as any).viewMode).toBe('pbomLibrary')
    expect((result.meta as any).recentImports[0].sourceFileName).toBe('标准PBOM导入-S51内机.xlsx')
    expect((result.meta as any).recentImports[0].productProfile).toEqual(expect.objectContaining({
      rootId: 'root-1',
      basicAttributes: [expect.objectContaining({ key: 'platform', normalizedValue: 'S51' })],
      componentRows: [expect.objectContaining({ roleKey: 'bearing', itemNumber: 'BEARING-1' })]
    }))
  })

  it('maintains structured basic attributes for the selected Standard PBOM root', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'upsert_manual_product_profile',
      {
        targetId: 'root-1',
        input: {
          rootId: 'root-1',
          profileKey: 'pbom-root:root-1',
          title: 'ROOT 产品画像',
          itemNumber: 'ROOT',
          version: 'A',
          status: 'active',
          summary: '根节点基础属性',
          sourceNote: '在标准 PBOM 库中人工维护',
          basicAttributes: [
            {
              key: 'platform',
              label: '平台',
              value: 'S51',
              normalizedValue: 'S51',
              source: 'manual',
              status: 'confirmed'
            }
          ]
        }
      }
    )

    expect(materialItemService.upsertManualProductProfile).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        rootId: 'root-1',
        profileKey: 'pbom-root:root-1',
        itemNumber: 'ROOT',
        basicAttributes: [expect.objectContaining({
          key: 'platform',
          value: 'S51',
          status: 'confirmed'
        })]
      })
    )
    expect(result.success).toBe(true)
  })

  it('generates the Standard PBOM import template in Workspace Files', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'download_material_excel_template',
      {}
    )

    expect(excelImportService.createTemplate).toHaveBeenCalledWith(context.locale)
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(expect.objectContaining({
      file: expect.objectContaining({
        name: '标准PBOM导入模板.xlsx',
        fileKey: 'exports/pbom-library/templates/标准PBOM导入模板.xlsx'
      })
    }))
    expect((result.data as { file: Record<string, unknown> }).file).not.toHaveProperty('url')
  })

  it('resolves the Standard PBOM template through the current tenant', async () => {
    const provider = createProvider()

    const result = await provider.resolveViewFile(context, BOM_PBOM_LIBRARY_VIEW_KEY, {
      fileKey: 'exports/pbom-library/templates/标准PBOM导入模板.xlsx',
      purpose: 'download'
    })

    expect(workspaceFilesApi.resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      source: 'platform.workspace.files',
      tenantId: 'tenant-1',
      userId: 'user-1',
      catalog: 'xperts',
      xpertId: 'assistant-1',
      filePath: 'exports/pbom-library/templates/标准PBOM导入模板.xlsx'
    }))
    expect(result).toMatchObject({
      fileName: '标准PBOM导入模板.xlsx',
      size: 4096,
      reference: { tenantId: 'tenant-1', xpertId: 'assistant-1' }
    })
  })

  it('deletes an imported BOM material tree', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(context, BOM_PBOM_LIBRARY_VIEW_KEY, 'delete_material_tree', {
      targetId: 'root-1'
    })

    expect(knowledgebaseApi.deleteChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1'],
        knowledgebaseId: 'kb-workspace-1',
        writeKeyPrefix: 'bom-product-profile:v2:root-1:'
      })
    )
    expect(materialItemService.delete).toHaveBeenCalledWith(
      'root-1',
      expect.objectContaining({ assistantId: 'assistant-1' })
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(true)
    expect(result.data).toEqual({
      rootId: 'root-1',
      deletedCount: 3,
      deletedKnowledgebaseChunkCount: 2,
      knowledgebaseCleanupWarnings: []
    })
  })

  it('isolates Standard PBOM maintenance actions from data maintenance and review views', async () => {
    const provider = createProvider()
    const file = { buffer: Buffer.from('excel'), originalname: 'bom.xlsx' }

    const profileDelete = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'delete_material_tree',
      { targetId: 'root-1' }
    )
    const reviewIndex = await provider.executeViewAction(
      context,
      'review',
      'index_imported_boms_to_knowledgebase',
      { input: { knowledgebaseId: 'kb-workspace-1' } }
    )
    const profilePreview = await provider.executeViewFileAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'preview_material_excel',
      {},
      file
    )

    expect(profileDelete.success).toBe(false)
    expect(reviewIndex.success).toBe(false)
    expect(profilePreview.success).toBe(false)
    expect(materialItemService.delete).not.toHaveBeenCalled()
    expect(matcherService.indexImportedBomsToKnowledgebase).not.toHaveBeenCalled()
    expect(excelImportService.preview).not.toHaveBeenCalled()
  })

  it('creates a manual product profile from the product profile view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'upsert_manual_product_profile',
      {
        input: {
          title: 'YBX4 355 成品画像',
          profileKey: 'manual:YBX4-355',
          itemNumber: 'YBX4-355',
          productCode: 'YBX4',
          version: 'A',
          status: 'active',
          summary: 'YBX4 355 基础画像',
          sourceNote: '人工维护',
          basicProfileText: '型号 YBX4，机座 355，基础配置按项目画像。',
          relationProfileText: '根节点包含定转子、轴承、接线盒等组件。',
          tableProfileText: '层级 | 组件 | 特征'
        }
      }
    )

    expect(materialItemService.upsertManualProductProfile).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        title: 'YBX4 355 成品画像',
        profileKey: 'manual:YBX4-355',
        itemNumber: 'YBX4-355',
        productCode: 'YBX4',
        version: 'A',
        status: 'active',
        summary: 'YBX4 355 基础画像',
        sourceNote: '人工维护',
        basicProfileText: '型号 YBX4，机座 355，基础配置按项目画像。',
        relationProfileText: '根节点包含定转子、轴承、接线盒等组件。',
        tableProfileText: '层级 | 组件 | 特征'
      }
    )
    expect(result.success).toBe(true)
    expect(result.data).toEqual(
      expect.objectContaining({
        productProfileId: 'manual-profile-2',
        profileKey: 'manual:YBX4-355',
        title: 'YBX4 355 成品画像'
      })
    )
  })

  it('updates a manual product profile from the product profile view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'upsert_manual_product_profile',
      {
        input: {
          profileId: 'manual-profile-1',
          title: 'YBX4 355 成品画像 v2',
          profileKey: 'manual:YBX4-355',
          itemNumber: 'YBX4-355',
          productCode: 'YBX4',
          version: 'B',
          status: 'confirmed',
          summary: '更新后的画像',
          basicProfileText: '更新后的基本技术属性画像。',
          relationProfileText: '更新后的BOM组件层级关系画像。',
          tableProfileText: '更新后的BOM组件层级表格画像。'
        }
      }
    )

    expect(materialItemService.upsertManualProductProfile).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        profileId: 'manual-profile-1',
        title: 'YBX4 355 成品画像 v2',
        status: 'confirmed',
        basicProfileText: '更新后的基本技术属性画像。',
        relationProfileText: '更新后的BOM组件层级关系画像。',
        tableProfileText: '更新后的BOM组件层级表格画像。'
      })
    )
    expect(result.success).toBe(true)
  })

  it('saves material master rows from the data maintenance view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'upsert_material_master',
      {
        targetId: 'material-1',
        input: {
          materialNo: 'new-1',
          materialName: '目标物料',
          specification: 'M8',
          category: '紧固件',
          unit: '件',
          status: 'active',
          aliases: ['目标别名'],
          keywords: ['通知单'],
          description: '用于技术通知单匹配'
        }
      }
    )

    expect(technicalNoticeService.upsertMaterialMaster).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        materialId: 'material-1',
        materialNo: 'new-1',
        materialName: '目标物料',
        specification: 'M8',
        category: '紧固件',
        unit: '件',
        status: 'active',
        aliases: ['目标别名'],
        keywords: ['通知单'],
        description: '用于技术通知单匹配',
        sourceNote: undefined
      }
    )
    expect(result.success).toBe(true)
    expect(result.data).toEqual(expect.objectContaining({ materialNo: 'new-1' }))
  })

  it('prepares material master similarity ChatKit messages from the data maintenance view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'prepare_material_master_similarity_ai_chat_message',
      {
        targetId: 'material-1',
        input: {
          materialNo: 'new-1',
          topK: 10
        }
      }
    )

    expect(technicalNoticeService.prepareMaterialMasterSimilarityChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        materialMasterId: 'material-1',
        materialNo: 'new-1',
        topK: 10
      }
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(expect.objectContaining({ commandKey: 'assistant.chat.send_message' }))
  })

  it('marks material master similarity ChatKit messages as dispatched from the data maintenance view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'mark_material_master_similarity_dispatched',
      {
        targetId: 'material-1',
        input: {
          materialNo: 'new-1',
          clientMessageId: 'material-similar-message-1',
          threadId: 'thread-1'
        }
      }
    )

    expect(technicalNoticeService.markMaterialMasterSimilarityDispatched).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        materialMasterId: 'material-1',
        materialNo: 'new-1',
        clientMessageId: 'material-similar-message-1',
        conversationId: undefined,
        threadId: 'thread-1'
      }
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(
      expect.objectContaining({
        sourceMaterial: expect.objectContaining({ materialNo: 'new-1' }),
        review: expect.objectContaining({ status: 'dispatched' })
      })
    )
  })

  it('marks material master similarity ChatKit messages as failed from the data maintenance view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'mark_material_master_similarity_failed',
      {
        targetId: 'material-1',
        input: {
          materialNo: 'new-1',
          clientMessageId: 'material-similar-message-1',
          errorMessage: 'ChatKit timeout'
        }
      }
    )

    expect(technicalNoticeService.markMaterialMasterSimilarityFailed).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        materialMasterId: 'material-1',
        materialNo: 'new-1',
        clientMessageId: 'material-similar-message-1',
        errorMessage: 'ChatKit timeout'
      }
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(
      expect.objectContaining({
        sourceMaterial: expect.objectContaining({ materialNo: 'new-1' }),
        review: expect.objectContaining({ status: 'failed' })
      })
    )
  })

  it('gets material master similarity AI recommendations from the data maintenance view action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PRODUCT_PROFILE_VIEW_KEY,
      'get_material_master_similarity_review',
      {
        targetId: 'material-1',
        input: {
          materialNo: 'new-1',
          clientMessageId: 'material-similar-message-1'
        }
      }
    )

    expect(technicalNoticeService.getMaterialMasterSimilarityReview).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        materialMasterId: 'material-1',
        materialNo: 'new-1',
        clientMessageId: 'material-similar-message-1'
      }
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(
      expect.objectContaining({
        sourceMaterial: expect.objectContaining({ materialNo: 'new-1' }),
        recommendedCandidates: [expect.objectContaining({ materialNo: 'new-2' })]
      })
    )
  })

  it('prepares and marks imported BOM AI understanding ChatKit messages from view actions', async () => {
    const provider = createProvider()

    const prepared = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'prepare_imported_bom_profile_ai_understanding_chat_message',
      {
        targetId: 'root-1',
        input: {
          superBomVersionId: 'super-version-1',
          limit: 80
        }
      }
    )
    const dispatched = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'mark_imported_bom_profile_understanding_dispatched',
      {
        targetId: 'root-1',
        input: {
          clientMessageId: 'bom-material-profile-understanding:root-1:message-1',
          threadId: 'thread-1'
        }
      }
    )
    const failed = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'mark_imported_bom_profile_understanding_failed',
      {
        targetId: 'root-1',
        input: {
          errorMessage: 'Assistant unavailable'
        }
      }
    )

    expect(materialItemService.prepareProfileUnderstandingChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        rootId: 'root-1',
        superBomVersionId: 'super-version-1',
        limit: 80
      }
    )
    expect(materialItemService.markAiProfileUnderstandingDispatched).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        rootId: 'root-1',
        conversationId: undefined,
        threadId: 'thread-1',
        clientMessageId: 'bom-material-profile-understanding:root-1:message-1'
      }
    )
    expect(materialItemService.markAiProfileUnderstandingFailed).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        rootId: 'root-1',
        clientMessageId: undefined,
        errorMessage: 'Assistant unavailable'
      }
    )
    expect(prepared.success).toBe(true)
    expect(prepared.data).toEqual(
      expect.objectContaining({
        commandKey: 'assistant.chat.send_message',
        payload: expect.objectContaining({
          text: expect.stringContaining('bom_update_imported_bom_profile')
        })
      })
    )
    expect(prepared.data).toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({
          text: expect.stringContaining('root-1')
        })
      })
    )
    expect(dispatched.success).toBe(true)
    expect(dispatched.data).toEqual(
      expect.objectContaining({
        aiProfile: expect.objectContaining({
          status: 'dispatched'
        })
      })
    )
    expect(failed.success).toBe(true)
  })

  it('reviews attributes and activates an imported PBOM profile through dedicated view actions', async () => {
    const provider = createProvider()

    const reviewed = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'review_imported_bom_profile_attributes',
      { targetId: 'root-1', input: { attributeKeys: ['rated_power'], decision: 'confirmed' } }
    )
    const activated = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'activate_imported_bom_profile',
      { targetId: 'root-1', input: {} }
    )

    expect(pbomProfileReviewService.reviewAttributes).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      { rootId: 'root-1', attributeKeys: ['rated_power'], decision: 'confirmed' }
    )
    expect(pbomProfileReviewService.activateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'root-1'
    )
    expect(reviewed.data).toEqual(expect.objectContaining({ reviewedKeys: ['rated_power'] }))
    expect(activated.data).toEqual(expect.objectContaining({ status: 'active' }))
  })

  it('loads and reviews BOM contract product matches', async () => {
    const provider = createProvider()

    const data = await provider.getViewData(context, 'review', {
      parameters: {
        viewMode: 'matches',
        runId: 'run-1'
      }
    })
    const result = await provider.executeViewAction(context, 'review', 'accept_match', {
      targetId: 'match-1'
    })

    expect(matcherService.getMatchViewData).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        runId: 'run-1',
        contractNo: undefined
      }
    )
    expect(matcherService.reviewMatch).toHaveBeenCalledWith(expect.any(Object), 'match-1', {
      reviewStatus: 'accepted',
      selectedCandidateKey: undefined
    })
    expect(data.total).toBe(1)
    expect((data.meta as any).contractOptions[0].contractNo).toBe('DEMO-CONTRACT-001')
    expect(knowledgebaseApi.list).toHaveBeenCalledWith({
      workspaceId: 'workspace-1',
      limit: 100
    })
    expect((data.meta as any).knowledgebaseOptions[0].id).toBe('kb-workspace-1')
    expect((data.meta as any).knowledgebaseOptions[0].graphStatus).toBe('ready')
    expect(result.success).toBe(true)
  })

  it('loads candidate BOM detail for the match drawer and accepts selected candidates', async () => {
    const provider = createProvider()

    const data = await provider.getViewData(context, 'review', {
      parameters: {
        viewMode: 'candidateBomDetail',
        matchId: 'match-1',
        candidateRank: '1',
        candidateKey: 'local:root-1'
      }
    })
    const result = await provider.executeViewAction(context, 'review', 'accept_match', {
      targetId: 'match-1',
      input: {
        selectedCandidateKey: 'local:root-1'
      }
    })

    expect(matcherService.getCandidateBomDetail).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        matchId: 'match-1',
        candidateRank: 1,
        candidateKey: 'local:root-1'
      }
    )
    expect(matcherService.reviewMatch).toHaveBeenCalledWith(expect.any(Object), 'match-1', {
      reviewStatus: 'accepted',
      selectedCandidateKey: 'local:root-1'
    })
    expect((data.meta as any).candidate.itemNumber).toBe('ROOT')
    expect(result.success).toBe(true)
  })

  it('prepares and marks match AI review ChatKit messages from view actions', async () => {
    const provider = createProvider()

    const prepared = await provider.executeViewAction(context, 'review', 'prepare_match_ai_review_chat_message', {
      targetId: 'match-1',
      input: {
        limit: 5
      }
    })
    const dispatched = await provider.executeViewAction(context, 'review', 'mark_match_ai_review_dispatched', {
      targetId: 'match-1',
      input: {
        clientMessageId: 'bom-match-ai-review:match-1:message-1',
        threadId: 'thread-1'
      }
    })
    const failed = await provider.executeViewAction(context, 'review', 'mark_match_ai_review_failed', {
      targetId: 'match-1',
      input: {
        errorMessage: 'Assistant unavailable'
      }
    })

    expect(matcherService.prepareMatchAiReviewChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        matchId: 'match-1',
        limit: 5
      }
    )
    expect(matcherService.markMatchAiReviewDispatched).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        matchId: 'match-1',
        conversationId: undefined,
        threadId: 'thread-1',
        clientMessageId: 'bom-match-ai-review:match-1:message-1'
      }
    )
    expect(matcherService.markMatchAiReviewFailed).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        matchId: 'match-1',
        clientMessageId: undefined,
        errorMessage: 'Assistant unavailable'
      }
    )
    expect(prepared.success).toBe(true)
    expect((prepared.data as any).commandKey).toBe('assistant.chat.send_message')
    expect(dispatched.success).toBe(true)
    expect(failed.success).toBe(true)
  })

  it('loads parsed contract data for the contracts tab', async () => {
    const provider = createProvider()

    const data = await provider.getViewData(context, 'review', {
      page: 1,
      pageSize: 20,
      search: 'DEMO',
      sortBy: 'updatedAt',
      sortDirection: 'desc',
      parameters: {
        viewMode: 'contracts'
      }
    })

    expect(contractDocumentService.findContracts).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        page: 1,
        pageSize: 20,
        search: 'DEMO',
        sortBy: 'updatedAt',
        sortDirection: 'desc'
      },
      {
        assistantTask: assistantTaskApi,
        xpertId: 'assistant-1'
      }
    )
    expect(data.total).toBe(1)
    expect(data.summary).toEqual(
      expect.objectContaining({
        mode: 'contracts',
        page: 1,
        pageSize: 20,
        search: 'DEMO'
      })
    )
    expect(data.items?.[0]).toEqual(expect.objectContaining({ contractNo: 'DEMO-CONTRACT-001' }))
  })

  it('deletes parsed contracts and contract product lines from view actions', async () => {
    const provider = createProvider()

    const contractDelete = await provider.executeViewAction(context, 'review', 'delete_contract_document', {
      targetId: 'contract-1',
      input: {
        contractNo: 'DEMO-CONTRACT-001'
      }
    })
    const lineDelete = await provider.executeViewAction(context, 'review', 'delete_contract_product_line', {
      input: {
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1'
      }
    })

    expect(contractDocumentService.deleteContract).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001'
      }
    )
    expect(matcherService.deleteMatchesForContract).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractNo: 'DEMO-CONTRACT-001'
      }
    )
    expect(contractDocumentService.deleteContractProductLine).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1'
      }
    )
    expect(matcherService.deleteMatchesForContractLine).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractNo: 'DEMO-CONTRACT-001',
        lineNo: '1'
      }
    )
    expect(contractDelete.success).toBe(true)
    expect(contractDelete.data).toEqual(expect.objectContaining({ matchDeletedCount: 2 }))
    expect(lineDelete.success).toBe(true)
    expect(lineDelete.data).toEqual(expect.objectContaining({ matchDeletedCount: 1 }))
  })

  it('runs contract matching from a view button action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(context, 'review', 'match_contract_products', {
      input: {
        contractId: 'contract-1',
        knowledgebaseId: 'kb-workspace-1',
        retrievalProvider: 'dual'
      }
    })

    expect(contractDocumentService.getContractForMatch).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined
      }
    )
    expect(matcherService.matchContractProducts).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: 'contract-1',
        contract: expect.objectContaining({ contractNo: 'DEMO-CONTRACT-001' }),
        products: [expect.objectContaining({ model: 'YBX4' })],
        knowledgebaseIds: ['kb-workspace-1']
      }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebase: expect.objectContaining({
          search: expect.any(Function),
          writeChunk: expect.any(Function)
        })
      })
    )
    expect(result.success).toBe(true)
    expect((result.data as any).runId).toBe('run-1')
  })

  it('starts contract reparse and reviews contract technical differences from view actions', async () => {
    const provider = createProvider()

    const reparse = await provider.executeViewAction(context, 'review', 'reparse_contract_document', {
      input: {
        contractId: 'contract-1'
      }
    })
    const review = await provider.executeViewAction(context, 'review', 'review_contract_technical_difference', {
      targetId: 'difference-1',
      input: {
        status: 'confirmed',
        reviewComment: '确认以技术协议为准'
      }
    })

    expect(contractDocumentService.startReparseContract).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        reparseJobId: undefined
      },
      expect.objectContaining({
        assistantTask: assistantTaskApi,
        xpertId: 'assistant-1',
        agentKey: 'agent-main'
      })
    )
    expect(contractDocumentService.reviewTechnicalDifference).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      'difference-1',
      {
        status: 'confirmed',
        reviewComment: '确认以技术协议为准'
      }
    )
    expect(reparse.success).toBe(true)
    expect((reparse.data as any).status).toBe('running')
    expect(review.success).toBe(true)
  })

  it('resolves source document file references for preview', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(context, 'review', 'resolve_source_document_file', {
      targetId: 'contract-1',
      input: {
        contractId: 'contract-1',
        sourceDocument: {
          role: 'contract',
          name: '示例合同DEMO-CONTRACT-001.pdf',
          fileAssetId: 'file-asset-1'
        }
      }
    })

    expect(contractDocumentService.findParsedContractSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        sourceDocument: expect.objectContaining({
          fileAssetId: 'file-asset-1',
          name: '示例合同DEMO-CONTRACT-001.pdf'
        })
      }
    )
    expect(fileApi.resolveFile).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'file-asset-1',
        fileAssetId: 'file-asset-1',
        name: '示例合同DEMO-CONTRACT-001.pdf'
      })
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        storageFileId: 'storage-1',
        name: '示例合同DEMO-CONTRACT-001.pdf',
        mimeType: 'application/pdf',
        url: 'https://files.example/contract.pdf'
      })
    )
  })

  it('resolves source document previews when legacy callers omit the nested sourceDocument payload', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(context, 'review', 'resolve_source_document_file', {
      targetId: 'contract-1',
      input: {
        contractId: 'contract-1'
      }
    })

    expect(contractDocumentService.findParsedContractSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        sourceDocument: undefined
      }
    )
    expect(result.success).toBe(true)
    expect(result.data).toEqual(
      expect.objectContaining({
        fileAssetId: 'file-asset-1',
        url: 'https://files.example/contract.pdf'
      })
    )
  })

  it('resolves reference library source document previews from knowledgebase document status', async () => {
    knowledgebaseDocumentsApi.getDocumentStatus.mockResolvedValueOnce({
      documents: [
        {
          id: 'kb-doc-1',
          name: 'NKNH-0000-65S-0006_电机规范.pdf',
          fileUrl: 'https://files.example/NKNH-0000-65S-0006.pdf',
          mimeType: 'application/pdf',
          size: '2048',
          knowledgebaseId: 'kb-workspace-1'
        }
      ]
    })
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'resolve_source_document_file',
      {
        targetId: 'doc-1',
        input: {
          sourceDocument: {
            fileName: 'NKNH-0000-65S-0006_电机规范.pdf',
            knowledgeDocumentId: 'kb-doc-1',
            knowledgebaseId: 'kb-workspace-1',
            mimeType: 'application/pdf'
          }
        }
      }
    )

    expect(knowledgebaseDocumentsApi.getDocumentStatus).toHaveBeenCalledWith({
      knowledgebaseId: 'kb-workspace-1',
      documentIds: ['kb-doc-1']
    })
    expect(contractDocumentService.findParsedContractSourceDocument).not.toHaveBeenCalled()
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(false)
    expect(result.data).toEqual(
      expect.objectContaining({
        id: 'https://files.example/NKNH-0000-65S-0006.pdf',
        name: 'NKNH-0000-65S-0006_电机规范.pdf',
        mimeType: 'application/pdf',
        size: 2048,
        url: 'https://files.example/NKNH-0000-65S-0006.pdf',
        previewUrl: 'https://files.example/NKNH-0000-65S-0006.pdf'
      })
    )
  })

  it('fails source document resolution when no preview URL is available', async () => {
    contractDocumentService.findParsedContractSourceDocument.mockResolvedValueOnce({
      contract: {
        id: 'contract-1',
        contractNo: 'DEMO-CONTRACT-001'
      },
      sourceDocument: {
        role: 'contract',
        name: 'missing.pdf',
        fileAssetId: 'missing-file-asset'
      }
    })
    const provider = createProvider()

    const result = await provider.executeViewAction(context, 'review', 'resolve_source_document_file', {
      targetId: 'contract-1',
      input: {
        contractId: 'contract-1',
        sourceDocument: {
          role: 'contract',
          name: 'missing.pdf',
          fileAssetId: 'missing-file-asset'
        }
      }
    })

    expect(fileApi.resolveFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileAssetId: 'missing-file-asset',
        name: 'missing.pdf'
      })
    )
    expect(result.success).toBe(false)
    expect(result.message?.zh_Hans).toBe('Source document file URL is unavailable')
  })

  it('prepares and marks ChatKit reparse messages from view actions', async () => {
    const provider = createProvider()

    const prepared = await provider.executeViewAction(context, 'review', 'prepare_contract_reparse_chat_message', {
      input: {
        contractId: 'contract-1'
      }
    })
    const dispatched = await provider.executeViewAction(context, 'review', 'mark_contract_reparse_dispatched', {
      input: {
        contractId: 'contract-1',
        reparseJobId: 'job-1',
        clientMessageId: 'bom-contract-reparse:job-1',
        threadId: 'thread-1'
      }
    })

    expect(contractDocumentService.prepareReparseChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        contractNo: undefined,
        reparseJobId: undefined
      }
    )
    expect(contractDocumentService.markReparseJobDispatched).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        contractId: 'contract-1',
        reparseJobId: 'job-1',
        conversationId: undefined,
        threadId: 'thread-1',
        clientMessageId: 'bom-contract-reparse:job-1'
      }
    )
    expect(prepared.success).toBe(true)
    expect((prepared.data as any).commandKey).toBe('assistant.chat.send_message')
    expect(dispatched.success).toBe(true)
  })

  it('indexes imported BOM roots from a view button action', async () => {
    const provider = createProvider()

    const result = await provider.executeViewAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'index_imported_boms_to_knowledgebase',
      {
      input: {
        knowledgebaseId: 'kb-workspace-1',
        limit: 20,
        chunkMode: 'root'
      }
      }
    )

    expect(matcherService.indexImportedBomsToKnowledgebase).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: 'kb-workspace-1',
        limit: 20,
        chunkMode: 'root'
      }),
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        xpertId: 'assistant-1',
        agentKey: 'agent-main',
        knowledgebaseIds: ['kb-workspace-1'],
        knowledgebase: expect.objectContaining({
          search: expect.any(Function),
          deleteChunks: expect.any(Function),
          writeChunk: expect.any(Function)
        })
      })
    )
    expect(result.success).toBe(true)
    expect((result.data as any).chunkCount).toBe(1)
  })

  it('routes BOM Excel file actions', async () => {
    const provider = createProvider()
    const file = { buffer: Buffer.from('excel'), originalname: 'bom.xlsx' }

    const preview = await provider.executeViewFileAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'preview_material_excel',
      {},
      file
    )
    const commit = await provider.executeViewFileAction(
      context,
      BOM_PBOM_LIBRARY_VIEW_KEY,
      'commit_material_excel',
      {},
      file
    )

    expect(excelImportService.preview).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ assistantId: 'assistant-1' })
    )
    expect(excelImportService.commit).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ assistantId: 'assistant-1' })
    )
    expect(preview.refresh).toBe(false)
    expect(commit.refresh).toBe(true)
  })

  it('routes reference package upload file actions through the dedicated admin view', async () => {
    const provider = createProvider()
    const file = {
      buffer: Buffer.from('archive'),
      originalname: '25C13087-reference.zip',
      mimetype: 'application/zip',
      size: 7
    }

    const result = await provider.executeViewFileAction(
      context,
      BOM_REFERENCE_LIBRARY_VIEW_KEY,
      'upload_reference_package',
      {
        input: {
          knowledgebaseId: 'kb-workspace-1',
          packageCode: '25C13087',
          customerName: '示例工业客户A有限公司'
        }
      },
      file
    )

    expect(knowledgebaseDocumentsApi.importArchive).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: 'kb-workspace-1',
        file: expect.objectContaining({
          buffer: file.buffer,
          originalname: '25C13087-reference.zip',
          mimetype: 'application/zip'
        }),
        packageCode: '25C13087',
        metadata: expect.objectContaining({
          documentType: 'contract-reference-source',
          packageCode: '25C13087',
          customerName: '示例工业客户A有限公司'
        }),
        process: true
      })
    )
    expect(referenceLibraryService.createReferencePackageFromKnowledgebaseDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: 'kb-workspace-1',
        packageCode: '25C13087',
        customerName: '示例工业客户A有限公司',
        archive: expect.objectContaining({ sourceHash: 'hash-archive' }),
        documents: expect.arrayContaining([expect.objectContaining({ id: 'kb-doc-1' })]),
        processingStarted: true
      }),
      expect.objectContaining({
        assistantId: 'assistant-1'
      })
    )
    expect(result.success).toBe(true)
    expect(result.refresh).toBe(true)
    expect((result.data as any).package.packageCode).toBe('25C13087')
  })
})
