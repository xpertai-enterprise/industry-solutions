jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { BomMaterialMasterAdminMiddleware } from './bom-material-master.middleware'
import type { BomTechnicalNoticeService } from './bom-technical-notice.service'
import {
  BOM_MATERIAL_MASTER_ADMIN_FEATURE,
  BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
  BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES
} from './constants'

const middlewareContext: IAgentMiddlewareContext = {
  tenantId: 'tenant-1',
  organizationId: 'org-1',
  userId: 'user-1',
  xpertId: 'assistant-1'
}

function serviceDouble(service: unknown): BomTechnicalNoticeService {
  return service as BomTechnicalNoticeService
}

describe('BomMaterialMasterAdminMiddleware', () => {
  it('exposes material master admin middleware metadata and tools', async () => {
    const middleware = new BomMaterialMasterAdminMiddleware(serviceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta.name).toBe(BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_MATERIAL_MASTER_ADMIN_FEATURE])
    expect(agentMiddleware.name).toBe(BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([...BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES])
  })

  it('invokes material master admin tools', async () => {
    const technicalNoticeService = {
      upsertMaterialMaster: jest.fn(async () => ({
        id: 'material-1',
        materialNo: 'MAT-NEW',
        materialName: '目标物料',
        status: 'active'
      })),
      reindexMaterialMastersToKnowledgebase: jest.fn(async () => [
        {
          knowledgebaseId: 'kb-1',
          indexedMaterialCount: 1,
          chunkCount: 1,
          createdCount: 1,
          skippedCount: 0,
          warnings: []
        }
      ]),
      findSimilarMaterialMasters: jest.fn(async () => ({
        sourceMaterial: {
          id: 'material-1',
          materialNo: 'MAT-NEW',
          materialName: '目标物料'
        },
        candidates: [
          {
            id: 'material-2',
            materialNo: 'MAT-ALT',
            materialName: '历史物料',
            matchScore: 0.82
          }
        ],
        total: 1,
        query: '目标物料',
        topK: 5,
        clientMessageId: 'message-1'
      })),
      submitMaterialMasterSimilarityRecommendation: jest.fn(async () => ({
        sourceMaterial: {
          id: 'material-1',
          materialNo: 'MAT-NEW',
          materialName: '目标物料'
        },
        review: {
          status: 'completed',
          clientMessageId: 'message-1',
          sourceMaterialMasterId: 'material-1',
          sourceMaterialNo: 'MAT-NEW'
        },
        recommendedCandidates: [
          {
            id: 'material-2',
            materialNo: 'MAT-ALT',
            confidence: 0.86,
            reason: '名称和规格接近',
            recommendationType: 'possible_same_material'
          }
        ],
        rejectedCandidates: []
      }))
    }
    const middleware = new BomMaterialMasterAdminMiddleware(serviceDouble(technicalNoticeService))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const toolByName = (name: string) => agentMiddleware.tools?.find((item) => item.name === name)

    const materialRaw = await toolByName('bom_upsert_material_master')?.invoke({
      materialNo: 'MAT-NEW',
      materialName: '目标物料',
      aliases: ['目标别名']
    })
    const reindexRaw = await toolByName('bom_reindex_material_masters_to_knowledgebase')?.invoke({
      knowledgebaseIds: ['kb-1']
    })
    const similarRaw = await toolByName('bom_find_similar_material_masters')?.invoke({
      materialMasterId: 'material-1',
      topK: 5,
      clientMessageId: 'message-1'
    })
    const submittedRaw = await toolByName('bom_submit_material_master_similarity_recommendation')?.invoke({
      clientMessageId: 'message-1',
      sourceMaterialMasterId: 'material-1',
      sourceMaterialNo: 'MAT-NEW',
      recommendedCandidates: [
        {
          materialMasterId: 'material-2',
          materialNo: 'MAT-ALT',
          materialName: '历史物料',
          confidence: 0.86,
          reason: '名称和规格接近',
          recommendationType: 'possible_same_material',
          rank: 1,
          score: 0.82
        }
      ],
      rejectedCandidates: [],
      summary: '建议人工确认归并'
    })

    expect(technicalNoticeService.upsertMaterialMaster).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        materialNo: 'MAT-NEW',
        aliases: ['目标别名']
      })
    )
    expect(technicalNoticeService.reindexMaterialMastersToKnowledgebase).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        knowledgebaseIds: ['kb-1']
      }),
      expect.objectContaining({
        knowledgebase: undefined,
        xpertId: 'assistant-1'
      })
    )
    expect(technicalNoticeService.findSimilarMaterialMasters).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        materialMasterId: 'material-1',
        topK: 5,
        clientMessageId: 'message-1'
      })
    )
    expect(technicalNoticeService.submitMaterialMasterSimilarityRecommendation).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        clientMessageId: 'message-1',
        sourceMaterialMasterId: 'material-1',
        recommendedCandidates: [
          expect.objectContaining({
            materialMasterId: 'material-2',
            materialNo: 'MAT-ALT',
            confidence: 0.86,
            reason: '名称和规格接近',
            recommendationType: 'possible_same_material'
          })
        ]
      })
    )
    expect(JSON.parse(String(materialRaw)).materialId).toBe('material-1')
    expect(JSON.parse(String(reindexRaw)).results[0].knowledgebaseId).toBe('kb-1')
    expect(JSON.parse(String(similarRaw)).candidates[0].materialNo).toBe('MAT-ALT')
    expect(JSON.parse(String(submittedRaw)).review.status).toBe('completed')
  })
})
