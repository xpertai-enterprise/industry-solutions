jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' }
}))

import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_DRAWING_MATERIAL_TOOL_NAMES
} from '../constants'
import type { DrawingExtractionService } from './drawing-extraction.service'
import { BomDrawingMaterialMiddleware } from './drawing-material.middleware'

function extractionServiceDouble(value: object): DrawingExtractionService {
  return value as DrawingExtractionService
}

describe('BomDrawingMaterialMiddleware', () => {
  it('registers the ordered and restartable extraction tools', async () => {
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({}))
    const context: IAgentMiddlewareContext = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      xpertId: 'assistant-1'
    }
    const result = await Promise.resolve(middleware.createMiddleware({}, context))
    expect(middleware.meta.name).toBe(BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toEqual([BOM_DRAWING_MATERIAL_FEATURE])
    expect(result.tools?.map((item) => item.name)).toEqual([...BOM_DRAWING_MATERIAL_TOOL_NAMES])
    expect(
      result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observation')?.description
    ).toContain('Never label VLM output as OCR')
    expect(
      result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observation')?.description
    ).toContain('y + height <= 1')
    expect(result.tools?.find((item) => item.name === 'bom_set_drawing_page_orientation')?.description).toContain(
      'outside the managed extraction path'
    )
    expect(
      result.tools?.find((item) => item.name === 'bom_prepare_drawing_orientation_candidates')?.description
    ).toContain('Deterministically register')
  })

  it('adds quick quotation image-source tools to existing drawing assistants after a plugin refresh', async () => {
    const sourceIntake = {
      getSourceExtractionContext: jest.fn(),
      upsertSourceObservations: jest.fn(),
      finalizeSourceExtraction: jest.fn(),
      reportSourceExtractionFailure: jest.fn()
    }
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({}),
      { get: jest.fn(() => sourceIntake) } as never
    )
    const result = await Promise.resolve(middleware.createMiddleware({}, {
      tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1'
    }))

    expect(result.tools?.map((tool) => tool.name)).toEqual(expect.arrayContaining([
      'bom_get_quick_quotation_source_extraction_context',
      'bom_upsert_quick_quotation_source_observations',
      'bom_finalize_quick_quotation_source_extraction',
      'bom_report_quick_quotation_source_extraction_failure'
    ]))
  })

  it('copies an Agent input file to a unique durable Workspace path before creating the drawing', async () => {
    const beginExtraction = jest.fn(async () => ({
      document: { id: 'document-1', materialNo: 'M-1' },
      run: { id: 'run-1', status: 'queued' }
    }))
    const listClassificationTargets = jest.fn(async () => [])
    const readRuntimeBuffer = jest.fn(async () => ({
      name: 'drawing.pdf',
      filePath: 'uploads/drawing.pdf',
      workspacePath: '/workspace/uploads/drawing.pdf',
      size: 7,
      mimeType: 'application/pdf',
      buffer: Buffer.from('drawing'),
      catalog: 'xperts',
      reference: {
        source: 'platform.workspace.files',
        filePath: 'uploads/drawing.pdf',
        workspacePath: '/workspace/uploads/drawing.pdf',
        catalog: 'xperts'
      }
    }))
    const writeRuntimeBuffer = jest.fn(async (input) => ({
      name: 'drawing.pdf',
      filePath: `${input.folder}/drawing.pdf`,
      workspacePath: `/workspace/${input.folder}/drawing.pdf`,
      catalog: 'xperts',
      reference: {
        source: 'platform.workspace.files',
        filePath: `${input.folder}/drawing.pdf`,
        workspacePath: `/workspace/${input.folder}/drawing.pdf`,
        catalog: 'xperts'
      }
    }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ beginExtraction, listClassificationTargets })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1',
          runtime: {
            capabilities: {
              require: jest.fn(() => ({ readRuntimeBuffer, writeRuntimeBuffer }))
            }
          }
        } as IAgentMiddlewareContext
      )
    )

    await result.tools?.find((item) => item.name === 'bom_begin_drawing_extraction')?.invoke({
      path: '/workspace/uploads/drawing.pdf'
    })

    expect(writeRuntimeBuffer).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: expect.stringMatching(/^files\/drawing-material\/[0-9a-f-]{36}$/),
        fileName: 'drawing.pdf'
      })
    )
    expect(beginExtraction).toHaveBeenCalledWith(
      expect.objectContaining({
        fileRef: expect.objectContaining({ filePath: expect.stringContaining('files/drawing-material/') })
      }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
  })

  it('persists the clockwise recognition rotation before classification', async () => {
    const savePageOrientation = jest.fn(async () => ({ status: 'classifying' }))
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ savePageOrientation }))
    const context: IAgentMiddlewareContext = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      xpertId: 'assistant-1'
    }
    const result = await Promise.resolve(middleware.createMiddleware({}, context))
    const orientationTool = result.tools?.find((item) => item.name === 'bom_set_drawing_page_orientation')

    await orientationTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      page: 1,
      recognitionRotation: 90,
      confidence: 0.99,
      evidence: 'Title block text is sideways counter-clockwise.'
    })

    expect(savePageOrientation).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, recognitionRotation: 90, confidence: 0.99 }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
  })

  it('ends a run without classification when the title has no material number', async () => {
    const skipWithoutMaterialNumber = jest.fn(async () => ({ status: 'skipped' }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ skipWithoutMaterialNumber })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )

    const response = await result.tools
      ?.find((item) => item.name === 'bom_skip_drawing_without_material_number')
      ?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        page: 1,
        evidence: 'The inspected title block contains no MATERIAL NO., PART CODE, 部品代码, 物料号 or 料号 field.'
      })

    expect(skipWithoutMaterialNumber).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      expect.objectContaining({ tenantId: 'tenant-1' }),
      expect.stringContaining('contains no MATERIAL NO.')
    )
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({ status: 'skipped', reason: 'material_number_missing', characteristicCount: 0 })
    )
  })

  it('rejects observations without the mandatory evidence locator', async () => {
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({}))
    const context: IAgentMiddlewareContext = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      xpertId: 'assistant-1'
    }
    const result = await Promise.resolve(middleware.createMiddleware({}, context))
    const observationTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observation')
    await expect(
      observationTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        rawAttributeName: '内径',
        rawValue: '22',
        page: 1,
        region: 'dimension',
        method: 'vlm_transcription',
        confidence: 0.95,
        occurrenceIndex: 1
      })
    ).rejects.toThrow()
  })

  it('auto-fits a minor observation overflow and reports the saved box to the agent', async () => {
    const upsertObservation = jest.fn(async () => ({
      id: 'observation-1',
      attributeCode: 'inner_diameter',
      mappingStatus: 'exact'
    }))
    const getDocument = jest.fn(async () => ({ materialNo: '6HR0170200104A' }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, getDocument })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const response = await result.tools
      ?.find((item) => item.name === 'bom_upsert_drawing_attribute_observation')
      ?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        page: 1,
        rawAttributeName: '内径',
        rawValue: '20±0.3',
        rawUnit: 'mm',
        evidenceText: '内径: 20±0.3 mm',
        box: { x: 0.35, y: 0.99, width: 0.2, height: 0.03 },
        region: 'requirements',
        method: 'vlm_transcription',
        confidence: 0.91,
        componentPath: 'root',
        occurrenceIndex: 1,
        polarity: 'positive'
      })

    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({ box: { x: 0.35, y: 0.97, width: 0.2, height: 0.03 } }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        boxAdjustment: expect.objectContaining({
          adjusted: { x: 0.35, y: 0.97, width: 0.2, height: 0.03 },
          shiftedEdges: ['bottom']
        })
      })
    )
  })

  it('rejects JSON-string batch observations and points the model to native arrays', async () => {
    const recordCropInspection = jest.fn()
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation: jest.fn(), recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')

    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'geometry_section',
        observations: '[]'
      })
    ).rejects.toThrow(/Expected array|native JSON array|array/i)
    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'geometry_section',
        observations: []
      })
    ).rejects.toThrow(/at least 1|too_small|Array/i)
    expect(recordCropInspection).not.toHaveBeenCalled()
  })

  it('persists and acknowledges an inspected crop with no clear observations through the dedicated tool', async () => {
    const upsertObservation = jest.fn()
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => ({
      ...input,
      inspectedAt: '2026-07-14T08:00:00.000Z'
    }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const noObservationsTool = result.tools?.find((item) => item.name === 'bom_record_drawing_crop_no_observations')
    const response = await noObservationsTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'geometry_section',
      reason: 'target_not_present'
    })

    expect(upsertObservation).not.toHaveBeenCalled()
    expect(recordCropInspection).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      {
        crop: 'geometry_section',
        outcome: 'no_clear_observations',
        observationCount: 0,
        noObservationReason: 'target_not_present'
      }
    )
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        crop: 'geometry_section',
        outcome: 'no_clear_observations',
        count: 0,
        noObservationReason: 'target_not_present',
        nextAction: 'inspect_next_crop'
      })
    )
  })

  it('accepts null rawUnit values inside native batch observations', async () => {
    const upsertObservation = jest.fn(async (input: { rawUnit?: string }) => ({
      id: 'observation-rohs',
      attributeCode: 'rohs_compliant',
      mappingStatus: 'exact',
      rawUnit: input.rawUnit
    }))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => ({
      ...input,
      inspectedAt: '2026-07-14T08:00:00.000Z'
    }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')

    const response = await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'requirements',
      observations: [
        {
          rawAttributeName: 'RoHS',
          rawValue: true,
          rawUnit: null,
          evidenceText: '7、零部件材料符合ROHS标准。',
          page: 1,
          box: { x: 0.05, y: 0.75, width: 0.15, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.98,
          polarity: 'positive'
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({
        rawAttributeName: 'RoHS',
        rawValue: 'true',
        rawUnit: undefined
      }),
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    )
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        crop: 'requirements',
        outcome: 'observations_saved',
        count: 1
      })
    )
  })

  it('accepts Qwen-style native-array observations with nullable units and code-like raw names', async () => {
    const upsertObservation = jest.fn(async (input: { attributeCode?: string; rawUnit?: string }) => ({
      id: `observation-${input.attributeCode ?? 'raw'}`,
      attributeCode: input.attributeCode,
      mappingStatus: 'exact',
      rawUnit: input.rawUnit
    }))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => ({
      ...input,
      inspectedAt: '2026-07-15T08:00:00.000Z'
    }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')

    const response = await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'requirements',
      observations: [
        {
          rawAttributeName: 'RoHS',
          rawValue: true,
          evidenceText: '7、零部件材料符合ROHS标准。',
          box: { x: 0.05, y: 0.75, width: 0.15, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.98,
          rawUnit: null,
          page: 1,
          occurrenceIndex: 1,
          polarity: 'positive'
        },
        {
          rawAttributeName: 'general_tolerance',
          rawValue: '+/-0.5mm',
          evidenceText: '每批加工应取n=5的实测数据',
          box: { x: 0.05, y: 0.85, width: 0.25, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.95,
          rawUnit: 'mm',
          page: 1,
          occurrenceIndex: 1,
          polarity: 'positive'
        },
        {
          rawAttributeName: 'material_description',
          rawValue: '引出线组件',
          evidenceText: '引出线组件 ZWC088D18',
          box: { x: 0.7, y: 0.65, width: 0.25, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.97,
          rawUnit: null,
          page: 1,
          occurrenceIndex: 1,
          polarity: 'positive'
        },
        {
          rawAttributeName: 'wire.supplier',
          rawValue: '示例电子客户H有限公司（优先使用）、乐星电缆（无锡）示例电子客户I有限公司、示例制造客户D有限公司、住友电工（苏州）示例电子客户I有限公司',
          evidenceText:
            '1、引线使用材料供应商：示例电子客户H有限公司（优先使用）、乐星电缆（无锡）示例电子客户I有限公司、示例制造客户D有限公司、住友电工（苏州）示例电子客户I有限公司',
          box: { x: 0.05, y: 0.15, width: 0.45, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.96,
          rawUnit: null,
          page: 1,
          occurrenceIndex: 1,
          polarity: 'positive'
        },
        {
          rawAttributeName: 'wire.specification',
          rawValue: 'SVH-21T-P1.1',
          evidenceText: '端子 NO SVH-21T-P1.1',
          box: { x: 0.05, y: 0.55, width: 0.25, height: 0.05 },
          method: 'vlm_transcription',
          confidence: 0.97,
          rawUnit: null,
          page: 1,
          occurrenceIndex: 1,
          polarity: 'positive'
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledTimes(5)
    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({ rawAttributeName: 'RoHS', rawValue: 'true', rawUnit: undefined }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({ rawAttributeName: 'material_description', attributeCode: 'material_description' }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({ rawAttributeName: 'wire.supplier', attributeCode: 'wire.supplier' }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
    expect(JSON.parse(String(response))).toEqual(expect.objectContaining({ outcome: 'observations_saved', count: 5 }))
  })

  it('defaults optional batch observation method, confidence and occurrence index', async () => {
    const upsertObservation = jest.fn(async () => ({ id: 'observation-1', mappingStatus: 'exact' }))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')

    await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'requirements',
      observations: [
        {
          rawAttributeName: 'wire.supplier',
          rawValue: '示例电子客户H有限公司',
          rawUnit: null,
          evidenceText: '引线使用材料供应商：示例电子客户H有限公司',
          page: 1,
          box: { x: 0.05, y: 0.15, width: 0.45, height: 0.05 }
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledWith(
      expect.objectContaining({
        attributeCode: 'wire.supplier',
        method: 'vlm_transcription',
        confidence: 0.8,
        occurrenceIndex: 1,
        rawUnit: undefined
      }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
  })

  it('accepts dynamically registered category codes and delegates active validation to the registry service', async () => {
    const saveClassification = jest.fn(async () => ({
      run: {
        id: '00000000-0000-4000-8000-000000000002',
        documentId: '00000000-0000-4000-8000-000000000001',
        categoryCode: 'motor_accessory',
        registryVersion: '0.1.0',
        status: 'extracting'
      },
      targets: []
    }))
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ saveClassification }))
    const context: IAgentMiddlewareContext = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      xpertId: 'assistant-1'
    }
    const result = await Promise.resolve(middleware.createMiddleware({}, context))
    const classifyTool = result.tools?.find((item) => item.name === 'bom_classify_drawing_material')
    await classifyTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      materialNo: 'MOTOR-001',
      categoryCode: 'motor_accessory',
      confidence: 0.98,
      evidenceText: '电机附件',
      page: 1,
      box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }
    })
    expect(saveClassification).toHaveBeenCalledWith(
      expect.objectContaining({ categoryCode: 'motor_accessory' }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
  })

  it('returns the lead-wire-specific crop plan after classification', async () => {
    const targets = [
      {
        code: 'wire.total_length',
        label: '引线总长',
        preciseLocation: 'geometry 裁剪中的总长尺寸线',
        imageLookupMethod: '沿尺寸界线确认引线总长的起止端。'
      }
    ]
    const saveClassification = jest.fn(async () => ({
      run: {
        id: '00000000-0000-4000-8000-000000000002',
        documentId: '00000000-0000-4000-8000-000000000001',
        categoryCode: 'lead_wire_assembly',
        registryVersion: '1.0.0',
        status: 'extracting'
      },
      targets
    }))
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ saveClassification }))
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )

    const response = await result.tools?.find((item) => item.name === 'bom_classify_drawing_material')?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      materialNo: '551060048100',
      categoryCode: 'lead_wire_assembly',
      confidence: 0.98,
      evidenceText: '引出线组件',
      page: 1,
      box: { x: 0.4, y: 0.75, width: 0.2, height: 0.08 }
    })
    const payload = JSON.parse(String(response))

    expect(payload.message).toContain('title, lead_parts_rows_1_3, lead_parts_rows_4_6, lead_wiring, requirements, geometry')
    expect(payload.message).toContain('evidence-safe targets returned by classification')
    expect(payload.message).toContain('structured table/OCR verifier')
    expect(payload.message).toContain('record that crop as empty')
    expect(payload.message).toContain('preciseLocation and imageLookupMethod')
    expect(payload.targets).toEqual(targets)
    expect(payload.message).not.toContain('geometry_section, geometry_height')
  })

  it('returns only the selected motor assembly table layout after classification', async () => {
    const saveClassification = jest.fn(async () => ({
      run: {
        id: '00000000-0000-4000-8000-000000000002',
        documentId: '00000000-0000-4000-8000-000000000001',
        categoryCode: 'motor_assembly_bom',
        registryVersion: '1.0.0',
        status: 'extracting'
      },
      targets: []
    }))
    const getRun = jest.fn(async () => ({
      pageOrientations: { '1': { assemblyPartsLayout: 'single_right' } }
    }))
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ saveClassification, getRun }))
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )

    const response = await result.tools?.find((item) => item.name === 'bom_classify_drawing_material')?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      materialNo: '3DICNT81',
      categoryCode: 'motor_assembly_bom',
      confidence: 0.99,
      evidenceText: 'CAD/BOM quotation drawing',
      assemblyPartsLayout: 'stacked_left',
      page: 1,
      box: { x: 0.05, y: 0.02, width: 0.2, height: 0.1 }
    })
    const payload = JSON.parse(String(response))

    expect(payload.message).toContain('title, assembly_parts_right')
    expect(payload.message).toContain('Do not inspect or save the stacked-left crops')
    expect(payload.message).not.toContain('Process exactly this layout-specific crop plan: title, assembly_parts_top')
  })

  it('prefers an exact evidence hint match over candidate order and model confidence', async () => {
    const saveClassification = jest.fn(async (input: { categoryCode: string }) => ({
      run: {
        id: '00000000-0000-4000-8000-000000000002',
        documentId: '00000000-0000-4000-8000-000000000001',
        categoryCode: input.categoryCode,
        registryVersion: '1.0.0',
        status: 'extracting'
      },
      targets: []
    }))
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ saveClassification }))
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )

    await result.tools?.find((item) => item.name === 'bom_classify_drawing_material')?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      materialNo: '6HR0170200104A',
      confidence: 0.92,
      evidenceText: '后减震圈\n氯丁橡胶或相当',
      page: 1,
      box: { x: 0.35, y: 0.72, width: 0.65, height: 0.28 },
      candidates: [
        {
          categoryCode: 'lead_wire_assembly',
          name: '引出线组件',
          confidence: 0.65,
          classificationHints: ['引出线', '线束', '线序']
        },
        {
          categoryCode: 'shock_absorbing_ring',
          name: '减震圈',
          confidence: 0.35,
          classificationHints: ['减震圈', '橡胶圈', '橡胶件']
        }
      ]
    })

    expect(saveClassification).toHaveBeenCalledWith(
      expect.objectContaining({ categoryCode: 'shock_absorbing_ring' }),
      expect.objectContaining({ tenantId: 'tenant-1' })
    )
  })

  it('accepts a shared title evidence box for different fields and returns one non-blocking warning', async () => {
    const upsertObservation = jest.fn(async () => ({}))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const sharedBox = { x: 0.6, y: 0.2, width: 0.25, height: 0.08 }

    const response = await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'title',
      observations: [
        {
          rawAttributeName: '图号',
          rawValue: '6HR0170200104A',
          evidenceText: '6HR0170200104A',
          page: 1,
          box: sharedBox,
          method: 'vlm_transcription',
          confidence: 0.99
        },
        {
          rawAttributeName: '名称',
          rawValue: '后减震圈',
          evidenceText: '后减震圈',
          page: 1,
          box: sharedBox,
          method: 'vlm_transcription',
          confidence: 0.99
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        validation: {
          errors: [],
          warnings: [
            expect.objectContaining({
              code: 'shared_evidence_box',
              severity: 'warning',
              observationIndexes: [0, 1],
              fields: ['图号', '名称']
            })
          ]
        }
      })
    )
  })

  it('allows drawing and material number aliases to share one tight title box when the printed value is identical', async () => {
    const upsertObservation = jest.fn(async () => ({}))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const sharedBox = { x: 0.6, y: 0.2, width: 0.25, height: 0.08 }

    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'title',
        observations: [
          {
            rawAttributeName: '图号',
            attributeCode: 'drawing_no',
            rawValue: '6HR0170200104A',
            evidenceText: '6HR0170200104A',
            page: 1,
            box: sharedBox,
            method: 'vlm_transcription',
            confidence: 0.99
          },
          {
            rawAttributeName: '物料号',
            attributeCode: 'material_no',
            rawValue: '6HR0170200104A',
            evidenceText: '6HR0170200104A',
            page: 1,
            box: sharedBox,
            method: 'vlm_transcription',
            confidence: 0.99
          }
        ]
      })
    ).resolves.toBeDefined()
    expect(upsertObservation).toHaveBeenCalledTimes(2)
  })

  it('allows material name and description aliases to share one tight title box when the printed value is identical', async () => {
    const upsertObservation = jest.fn(async () => ({}))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const sharedBox = { x: 0.35, y: 0.3, width: 0.4, height: 0.15 }

    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'title',
        observations: [
          {
            rawAttributeName: '物料描述',
            rawValue: '引出线组件',
            evidenceText: '引出线组件',
            page: 1,
            box: sharedBox,
            method: 'vlm_transcription',
            confidence: 0.98,
            attributeCode: 'material_description'
          },
          {
            rawAttributeName: '物料名称',
            rawValue: '引出线组件',
            evidenceText: '物料名称：引出线组件',
            page: 1,
            box: sharedBox,
            method: 'vlm_transcription',
            confidence: 0.98,
            attributeCode: 'material_name'
          }
        ]
      })
    ).resolves.toBeDefined()
    expect(upsertObservation).toHaveBeenCalledTimes(2)
  })

  it('accepts controlled title aliases with different values and reports the mismatch for human review', async () => {
    const upsertObservation = jest.fn(async () => ({}))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const sharedBox = { x: 0.35, y: 0.3, width: 0.4, height: 0.15 }

    const response = await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'title',
      observations: [
        {
          rawAttributeName: '物料描述',
          rawValue: '引出线组件 ZWC088D18',
          evidenceText: '引出线组件 ZWC088D18',
          page: 1,
          box: sharedBox,
          method: 'vlm_transcription',
          confidence: 0.98,
          attributeCode: 'material_description'
        },
        {
          rawAttributeName: '物料名称',
          rawValue: '引出线组件',
          evidenceText: '物料名称：引出线组件',
          page: 1,
          box: sharedBox,
          method: 'vlm_transcription',
          confidence: 0.98,
          attributeCode: 'material_name'
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        validation: expect.objectContaining({
          errors: [],
          warnings: [expect.objectContaining({ code: 'shared_evidence_value_mismatch' })]
        })
      })
    )
  })

  it('rejects full-page crop bounds copied into a crop-local evidence box', async () => {
    const upsertObservation = jest.fn()
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ upsertObservation }))
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')

    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'requirements',
        observations: [
          {
            rawAttributeName: '表面要求',
            rawValue: '表面光洁',
            evidenceText: '成形后表面光洁',
            page: 1,
            box: { x: 0, y: 0.48, width: 0.72, height: 1 },
            method: 'vlm_transcription',
            confidence: 0.97,
            attributeCode: 'surface_requirement'
          }
        ]
      })
    ).rejects.toThrow("copied the requirements crop window's full-page bounds")
    expect(upsertObservation).not.toHaveBeenCalled()
  })

  it('returns every copied crop-window box issue in one validation result', async () => {
    const upsertObservation = jest.fn()
    const middleware = new BomDrawingMaterialMiddleware(extractionServiceDouble({ upsertObservation }))
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const copiedCropWindow = { x: 0, y: 0.48, width: 0.72, height: 1 }

    let error: unknown
    try {
      await batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'requirements',
        observations: [
          {
            rawAttributeName: '连接器厂家',
            attributeCode: 'connector.manufacturer',
            rawValue: 'JST',
            evidenceText: 'JST',
            box: copiedCropWindow
          },
          {
            rawAttributeName: '锁板厂家',
            attributeCode: 'lock_plate.manufacturer',
            rawValue: 'JST',
            evidenceText: 'JST',
            box: copiedCropWindow
          }
        ]
      })
    } catch (caught) {
      error = caught
    }

    expect(String(error)).toContain('Observation 0')
    expect(String(error)).toContain('Observation 1')
    expect(String(error).match(/copied the requirements crop window/g)).toHaveLength(2)
    expect(upsertObservation).not.toHaveBeenCalled()
  })

  it('accepts unrelated requirements attributes sharing one printed evidence region', async () => {
    const upsertObservation = jest.fn(async () => ({}))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => input)
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const response = await batchTool?.invoke({
      documentId: '00000000-0000-4000-8000-000000000001',
      runId: '00000000-0000-4000-8000-000000000002',
      crop: 'requirements',
      observations: [
        {
          rawAttributeName: 'connector.manufacturer',
          rawValue: 'JST',
          evidenceText: '厂家 JST',
          box: { x: 0.2, y: 0.2, width: 0.15, height: 0.04 }
        },
        {
          rawAttributeName: 'lock_plate.manufacturer',
          rawValue: 'JST',
          evidenceText: '厂家 JST',
          box: { x: 0.2, y: 0.2, width: 0.15, height: 0.04 }
        }
      ]
    })

    expect(upsertObservation).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(response))).toEqual(
      expect.objectContaining({
        validation: expect.objectContaining({
          errors: [],
          warnings: [expect.objectContaining({ code: 'shared_evidence_box' })]
        })
      })
    )
  })

  it('allows one printed hardness value to support hardness and its scale', async () => {
    const upsertObservation = jest.fn(async (input: { attributeCode?: string }) => ({
      id: `observation-${input.attributeCode}`,
      attributeCode: input.attributeCode,
      mappingStatus: 'exact'
    }))
    const recordCropInspection = jest.fn(async (_documentId, _runId, _scope, input) => ({
      ...input,
      inspectedAt: '2026-07-14T08:00:00.000Z'
    }))
    const middleware = new BomDrawingMaterialMiddleware(
      extractionServiceDouble({ upsertObservation, recordCropInspection })
    )
    const result = await Promise.resolve(
      middleware.createMiddleware(
        {},
        {
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          userId: 'user-1',
          xpertId: 'assistant-1'
        }
      )
    )
    const batchTool = result.tools?.find((item) => item.name === 'bom_upsert_drawing_attribute_observations')
    const sharedBox = { x: 0.2, y: 0.25, width: 0.25, height: 0.08 }

    await expect(
      batchTool?.invoke({
        documentId: '00000000-0000-4000-8000-000000000001',
        runId: '00000000-0000-4000-8000-000000000002',
        crop: 'requirements',
        observations: [
          {
            rawAttributeName: '硬度',
            rawValue: '邵尔A 40±3',
            evidenceText: '硬度（邵尔A）40±3',
            page: 1,
            box: sharedBox,
            method: 'vlm_transcription',
            confidence: 0.96,
            attributeCode: 'hardness'
          },
          {
            rawAttributeName: '硬度标尺',
            rawValue: 'shore_a',
            evidenceText: '硬度（邵尔A）40±3',
            page: 1,
            box: sharedBox,
            method: 'vlm_semantic',
            confidence: 0.94,
            attributeCode: 'hardness_scale'
          }
        ]
      })
    ).resolves.toBeDefined()
    expect(upsertObservation).toHaveBeenCalledTimes(2)
    expect(recordCropInspection).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      expect.objectContaining({ tenantId: 'tenant-1' }),
      expect.objectContaining({
        crop: 'requirements',
        outcome: 'observations_saved',
        observationCount: 2,
        noObservationReason: undefined
      })
    )
  })
})
