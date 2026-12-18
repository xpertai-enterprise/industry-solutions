jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import { RequestContext } from '@xpert-ai/plugin-sdk'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { BomTechnicalNoticeMiddleware } from './bom-technical-notice.middleware'
import type { BomTechnicalNoticeService } from './bom-technical-notice.service'
import {
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_TOOL_NAMES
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

describe('BomTechnicalNoticeMiddleware', () => {
  beforeEach(() => {
    const getOrganizationId = RequestContext.getOrganizationId as jest.Mock
    getOrganizationId.mockReturnValue('org-1')
  })

  it('exposes technical notice middleware metadata and tools', async () => {
    const middleware = new BomTechnicalNoticeMiddleware(serviceDouble({}))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))

    expect(middleware.meta.name).toBe(BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_TECHNICAL_NOTICE_FEATURE])
    expect(agentMiddleware.name).toBe(BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME)
    expect(agentMiddleware.tools?.map((item) => item.name)).toEqual([...BOM_TECHNICAL_NOTICE_TOOL_NAMES])
    expect(
      agentMiddleware.tools?.find((item) => item.name === 'bom_upsert_technical_notice_change_line')?.description
    ).toContain('exactly one material change row')
  })

  it('invokes technical notice parsing, matching, review, and read-only material lookup tools', async () => {
    const technicalNoticeService = {
      upsertTechnicalNotice: jest.fn(async () => ({
        id: 'notice-1',
        noticeNo: 'TN-001',
        workOrderNo: 'WO-001',
        originalBomItemId: 'bom-root-1',
        status: 'parsing'
      })),
      searchImportedBomRoots: jest.fn(async () => [
        {
          bomItemId: 'bom-root-1',
          itemNumber: '88610849-03-01',
          version: 'A',
          sourceFileName: 'bom.xlsx'
        }
      ]),
      bindTechnicalNoticeOriginalBom: jest.fn(async () => ({
        id: 'notice-1',
        originalBomItemId: 'bom-root-1',
        originalBomCode: '88610849-03-01',
        originalBomVersion: 'A',
        status: 'parsing'
      })),
      upsertTechnicalNoticeChangeLine: jest.fn(async () => ({
        id: 'line-1',
        noticeId: 'notice-1',
        lineNo: '1',
        operationType: 'replace',
        reviewStatus: 'pending',
        matchStatus: 'unmatched'
      })),
      finalizeTechnicalNoticeParse: jest.fn(async () => ({
        id: 'notice-1',
        status: 'parsed',
        parseConfidence: 0.91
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
        matchCandidates: []
      })),
      saveTechnicalNoticeLineReview: jest.fn(async () => ({
        id: 'line-1',
        noticeId: 'notice-1',
        reviewStatus: 'confirmed',
        finalTargetMaterialNo: 'MAT-NEW',
        matchedMaterialMasterId: 'material-1'
      })),
      reportTechnicalNoticeFailure: jest.fn(async () => ({
        id: 'notice-failed',
        noticeNo: 'TN-FAILED',
        workOrderNo: 'WO-FAILED',
        status: 'failed',
        errorMessage: 'source unreadable'
      })),
      searchMaterialMaster: jest.fn(async () => [
        {
          id: 'material-1',
          materialNo: 'MAT-NEW',
          materialName: '目标物料',
          status: 'active',
          matchScore: 1
        }
      ])
    }
    const middleware = new BomTechnicalNoticeMiddleware(serviceDouble(technicalNoticeService))
    const agentMiddleware = await Promise.resolve(middleware.createMiddleware({}, middlewareContext))
    const toolByName = (name: string) => agentMiddleware.tools?.find((item) => item.name === name)

    const importedBomRaw = await toolByName('bom_search_imported_bom_roots')?.invoke({
      originalBomCode: '88610849-03-01',
      originalBomVersion: 'A'
    })
    const bindOriginalBomRaw = await toolByName('bom_bind_technical_notice_original_bom')?.invoke({
      noticeId: 'notice-1',
      originalBomItemId: 'bom-root-1',
      originalBomCode: '88610849-03-01',
      originalBomVersion: 'A'
    })
    const noticeRaw = await toolByName('bom_upsert_technical_notice')?.invoke({
      noticeNo: 'TN-001',
      workOrderNo: 'WO-001',
      originalBomItemId: 'bom-root-1',
      sourceFileName: '技术通知单.docx',
      technicalRequirementsText: '检验和随机资料要求',
      replaceExistingLines: true
    })
    const lineRaw = await toolByName('bom_upsert_technical_notice_change_line')?.invoke({
      noticeId: 'notice-1',
      lineNo: 1,
      operationType: 'replace',
      originalMaterialNo: 'MAT-OLD',
      targetMaterialNo: 'MAT-NEW',
      evidenceText: 'MAT-OLD 替换为 MAT-NEW'
    })
    const finalizeRaw = await toolByName('bom_finalize_technical_notice_parse')?.invoke({
      noticeId: 'notice-1',
      parseConfidence: 0.91
    })
    const matchRaw = await toolByName('bom_match_technical_notice_materials')?.invoke({
      noticeId: 'notice-1',
      topK: 5
    })
    const reviewRaw = await toolByName('bom_save_technical_notice_line_review')?.invoke({
      lineId: 'line-1',
      reviewStatus: 'confirmed',
      matchedMaterialMasterId: 'material-1'
    })
    const failureRaw = await toolByName('bom_report_technical_notice_parse_failure')?.invoke({
      noticeNo: 'TN-FAILED',
      workOrderNo: 'WO-FAILED',
      errorMessage: 'source unreadable'
    })
    const searchRaw = await toolByName('bom_search_material_master')?.invoke({
      query: 'MAT-NEW'
    })

    expect(technicalNoticeService.upsertTechnicalNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        assistantId: 'assistant-1'
      }),
      expect.objectContaining({
        noticeNo: 'TN-001',
        originalBomItemId: 'bom-root-1',
        technicalRequirementsText: '检验和随机资料要求',
        replaceExistingLines: true
      })
    )
    expect(technicalNoticeService.searchImportedBomRoots).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        originalBomCode: '88610849-03-01',
        originalBomVersion: 'A'
      })
    )
    expect(technicalNoticeService.bindTechnicalNoticeOriginalBom).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      {
        noticeId: 'notice-1',
        originalBomItemId: 'bom-root-1',
        originalBomCode: '88610849-03-01',
        originalBomVersion: 'A'
      }
    )
    expect(technicalNoticeService.upsertTechnicalNoticeChangeLine).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        noticeId: 'notice-1',
        lineNo: 1,
        operationType: 'replace',
        targetMaterialNo: 'MAT-NEW'
      })
    )
    expect(technicalNoticeService.finalizeTechnicalNoticeParse).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        noticeId: 'notice-1',
        parseConfidence: 0.91
      })
    )
    expect(technicalNoticeService.matchTechnicalNoticeMaterials).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        noticeId: 'notice-1',
        topK: 5
      }),
      expect.objectContaining({
        knowledgebase: undefined
      })
    )
    expect(technicalNoticeService.saveTechnicalNoticeLineReview).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        lineId: 'line-1',
        reviewStatus: 'confirmed',
        matchedMaterialMasterId: 'material-1'
      })
    )
    expect(technicalNoticeService.reportTechnicalNoticeFailure).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        noticeNo: 'TN-FAILED',
        errorMessage: 'source unreadable'
      })
    )
    expect(technicalNoticeService.searchMaterialMaster).toHaveBeenCalledWith(
      expect.objectContaining({ assistantId: 'assistant-1' }),
      expect.objectContaining({
        query: 'MAT-NEW'
      })
    )
    expect(JSON.parse(String(importedBomRaw)).boms[0].bomItemId).toBe('bom-root-1')
    expect(JSON.parse(String(bindOriginalBomRaw)).originalBomItemId).toBe('bom-root-1')
    expect(JSON.parse(String(noticeRaw)).noticeId).toBe('notice-1')
    expect(JSON.parse(String(noticeRaw)).originalBomItemId).toBe('bom-root-1')
    expect(JSON.parse(String(lineRaw)).lineId).toBe('line-1')
    expect(JSON.parse(String(finalizeRaw)).status).toBe('parsed')
    expect(JSON.parse(String(matchRaw)).matched).toBe(1)
    expect(JSON.parse(String(reviewRaw)).reviewStatus).toBe('confirmed')
    expect(JSON.parse(String(failureRaw)).status).toBe('failed')
    expect(JSON.parse(String(searchRaw)).materialCount).toBe(1)
  })
})
