import {
  autonomousDrawingMaterialToolSchemas,
  createAutonomousDrawingMaterialAgentTools
} from './autonomous-drawing-material-agent-tools'
import { BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES } from '../constants'

describe('Autonomous Drawing Material Agent tools', () => {
  it('registers only the declared independent tools in stable order', () => {
    const tools = createTools()
    expect(tools.map((tool) => tool.name)).toEqual([...BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES])
    expect(tools.every((tool) => tool.name.startsWith('bom_auto_drawing_material_'))).toBe(true)
  })

  it('keeps every input schema compact and gives evidence observations one bounded named object', () => {
    for (const schema of Object.values(autonomousDrawingMaterialToolSchemas)) {
      expect(Object.keys(schema.shape).length).toBeLessThanOrEqual(6)
    }
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.classify.shape)).toEqual([
      'runId',
      'materialNo',
      'categoryCode',
      'evidenceText',
      'location',
      'confidence'
    ])
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.saveObservation.shape)).toEqual([
      'runId',
      'crop',
      'observation',
      'location'
    ])
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.saveObservation.shape.observation.innerType().shape)).toEqual([
      'attributeCode',
      'rawValue',
      'evidenceText',
      'rawUnit',
      'confidence',
      'componentPath'
    ])
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.profileExcelPreview.shape)).toEqual(['filePath'])
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.profileExcelApply.shape)).toEqual([
      'previewId',
      'changeSummary'
    ])
    expect(Object.keys(autonomousDrawingMaterialToolSchemas.waitRequest.shape)).toEqual([
      'requestId',
      'cursor'
    ])
  })

  it('accepts only a fixed six-number evidence tuple and validates its bounds', () => {
    expect(autonomousDrawingMaterialToolSchemas.classify.safeParse({
      runId: 'run-1',
      materialNo: 'M-001',
      categoryCode: 'lead_wire_assembly',
      evidenceText: 'MATERIAL NO. M-001',
      location: [1, 0.7, 0.8, 0.2, 0.1, 1]
    }).success).toBe(true)
    expect(autonomousDrawingMaterialToolSchemas.classify.safeParse({
      runId: 'run-1',
      materialNo: 'M-001',
      categoryCode: 'lead_wire_assembly',
      evidenceText: 'MATERIAL NO. M-001',
      location: [1, 0.9, 0.8, 0.2, 0.1, 1]
    }).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      runId: 'run-1',
      crop: 'title',
      observation: {
        attributeCode: 'drawing_no',
        rawValue: 'D-001',
        evidenceText: 'Drawing No. D-001',
        rawUnit: null,
        confidence: 0.97,
        componentPath: null
      },
      location: [1, 0.1, 0.1, 0.2, 0.1]
    }).success).toBe(false)
  })

  it('rejects legacy component aliases and missing evidence metadata', () => {
    const input = {
      runId: 'run-1',
      crop: 'geometry' as const,
      observation: {
        attributeCode: 'segment.length',
        rawValue: 'A=100±5',
        evidenceText: 'A=100±5',
        rawUnit: 'mm',
        confidence: 0.92,
        componentPath: 'segment_A'
      },
      location: [1, 0.1, 0.1, 0.2, 0.1, 1]
    }
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse(input).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...input,
      observation: { ...input.observation, componentPath: 'segment[1]' }
    }).success).toBe(true)
    const { evidenceText: _missing, ...withoutEvidence } = input.observation
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...input,
      observation: withoutEvidence
    }).success).toBe(false)
  })

  it('requires segment dimensions to carry the matching printed A-E label', () => {
    const input = {
      runId: 'run-1',
      crop: 'geometry' as const,
      observation: {
        attributeCode: 'segment.length',
        rawValue: '30±2',
        evidenceText: '尺寸 30±2',
        rawUnit: 'mm',
        confidence: 0.95,
        componentPath: 'segment[1]'
      },
      location: [1, 0.1, 0.1, 0.2, 0.1, 1]
    }
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse(input).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...input,
      observation: { ...input.observation, rawValue: 'A=30±2', evidenceText: 'A=30±2' }
    }).success).toBe(true)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...input,
      observation: {
        ...input.observation,
        rawValue: 'A=30±2',
        evidenceText: 'A=30±2',
        componentPath: 'segment[2]'
      }
    }).success).toBe(false)
  })

  it('rejects normalized or inferred values that are absent from printed evidence', () => {
    const input = {
      runId: 'run-1',
      crop: 'requirements' as const,
      observation: {
        attributeCode: 'control_mode',
        rawValue: '有控',
        evidenceText: 'PVC套管需符合UL224标准要求',
        rawUnit: null,
        confidence: 0.95,
        componentPath: null
      },
      location: [1, 0.1, 0.1, 0.2, 0.1, 1]
    }
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse(input).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...input,
      observation: { ...input.observation, evidenceText: '控制方式：有控' }
    }).success).toBe(true)
  })

  it('allows grounded multi-cell wiring sequences but rejects control terms as suppliers', () => {
    const baseInput = {
      runId: 'run-1',
      crop: 'lead_wiring' as const,
      observation: {
        attributeCode: 'wiring_sequence',
        rawValue: '1:红, 3:黑, 4:白, 5:黄, 6:蓝',
        evidenceText: '端子与颜色：1-红, 2-_, 3-黑, 4-白, 5-黄, 6-蓝',
        rawUnit: null,
        confidence: 0.98,
        componentPath: null
      },
      location: [1, 0.1, 0.1, 0.8, 0.2, 1]
    }
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse(baseInput).success).toBe(true)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...baseInput,
      observation: { ...baseInput.observation, rawValue: '1:红, 7:紫' }
    }).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...baseInput,
      crop: 'lead_parts',
      observation: {
        ...baseInput.observation,
        attributeCode: 'wire.supplier',
        rawValue: '有控',
        evidenceText: '引线备注：有控'
      }
    }).success).toBe(false)
    expect(autonomousDrawingMaterialToolSchemas.saveObservation.safeParse({
      ...baseInput,
      crop: 'lead_parts',
      observation: {
        ...baseInput.observation,
        attributeCode: 'wire.supplier',
        rawValue: 'JST',
        evidenceText: '供应商：JST'
      }
    }).success).toBe(true)
  })

  it('returns a compact paged run result without adding entities or history', async () => {
    const getRun = jest.fn(async () => ({
      runId: 'run-1',
      status: 'needs_review',
      section: 'issues',
      page: 1,
      pageSize: 10,
      total: 1,
      items: [{ type: 'missing_required', message: 'Missing required field' }]
    }))
    const tools = createTools({ getRun })
    const tool = tools.find((candidate) => candidate.name.endsWith('_get_run'))!
    const result = JSON.parse(String(await tool.invoke({ runId: 'run-1', section: 'issues', page: 1, pageSize: 10 })))

    expect(getRun).toHaveBeenCalledWith('run-1', 'issues', 1, 10, expect.any(Object))
    expect(result).toEqual(expect.objectContaining({ runId: 'run-1', total: 1 }))
    expect(result).not.toHaveProperty('history')
    expect(result).not.toHaveProperty('document')
  })

  it('queries aggregate progress with requestId and keeps run lookup separate', async () => {
    const getRequest = jest.fn(async () => ({
      requestId: 'request-1',
      status: 'processing',
      progress: '0/1',
      queuedCount: 1,
      processingCount: 0
    }))
    const tools = createTools({ getRequest })
    const tool = tools.find((candidate) => candidate.name.endsWith('_get_request'))!
    const result = JSON.parse(String(await tool.invoke({ requestId: 'request-1', section: 'summary' })))

    expect(getRequest).toHaveBeenCalledWith('request-1', 'summary', 1, 10, expect.any(Object))
    expect(result).toMatchObject({ requestId: 'request-1', progress: '0/1' })
  })

  it('passes the prior cursor and Agent cancellation signal to the bounded wait service', async () => {
    const waitRequest = jest.fn(async () => ({
      code: 'drawing_request_changed',
      requestId: 'request-1',
      cursor: 'cursor-2',
      changed: true,
      terminal: false,
      progress: '0/1',
      nextAction: 'wait_again'
    }))
    const tools = createTools({ waitRequest })
    const tool = tools.find((candidate) => candidate.name.endsWith('_wait_request'))!
    const controller = new AbortController()
    const result = JSON.parse(String(await tool.invoke(
      { requestId: 'request-1', cursor: 'cursor-1' },
      { signal: controller.signal }
    )))

    expect(waitRequest).toHaveBeenCalledWith(
      'request-1',
      'cursor-1',
      expect.any(Object),
      controller.signal
    )
    expect(result).toMatchObject({ cursor: 'cursor-2', nextAction: 'wait_again' })
  })

  it('returns the initial cursor from submit so the Agent can enter the wait loop directly', async () => {
    const submit = jest.fn(async () => ({
      requestId: 'request-1',
      cursor: 'cursor-1',
      status: 'processing',
      totalCount: 1,
      queuedCount: 1,
      processingCount: 0,
      completedCount: 0
    }))
    const tools = createTools({ submit })
    const tool = tools.find((candidate) => candidate.name.endsWith('_submit'))!
    const result = JSON.parse(String(await tool.invoke({ filePaths: ['/workspace/drawing.pdf'] })))

    expect(result).toMatchObject({
      requestId: 'request-1',
      cursor: 'cursor-1',
      nextAction: expect.stringContaining('wait_request')
    })
  })

  it('previews and applies a profile workbook through the dedicated draft-only service', async () => {
    const preview = jest.fn(async () => ({
      code: 'drawing_registry_excel_previewed',
      previewId: 'preview-1',
      canApply: true,
      categoryCount: 1,
      rowCount: 2,
      counts: { attributesAdded: 2 },
      categories: [{ categoryCode: 'motor', changeCount: 2 }],
      blockingIssues: [],
      warnings: [],
      nextAction: 'apply'
    }))
    const apply = jest.fn(async () => ({
      code: 'drawing_registry_excel_draft_applied',
      previewId: 'preview-1',
      status: 'validated',
      categoryCount: 1,
      appliedCount: 2,
      skippedCount: 0,
      categories: [{ categoryCode: 'motor', status: 'validated' }],
      blockingIssues: [],
      nextAction: 'publish manually'
    }))
    const readRuntimeBuffer = jest.fn(async () => ({
      buffer: Buffer.from('xlsx'),
      name: 'profiles.xlsx',
      reference: { originalName: 'profiles.xlsx' }
    }))
    const tools = createTools({}, { preview, apply }, readRuntimeBuffer)

    const previewTool = tools.find((candidate) => candidate.name.endsWith('_profile_excel_preview'))!
    const previewResult = JSON.parse(String(await previewTool.invoke({ filePath: '/workspace/profiles.xlsx' })))
    expect(preview).toHaveBeenCalledWith(
      expect.any(Object),
      { buffer: Buffer.from('xlsx'), originalname: 'profiles.xlsx' },
      'agent'
    )
    expect(previewResult).toMatchObject({ previewId: 'preview-1', canApply: true })

    const applyTool = tools.find((candidate) => candidate.name.endsWith('_profile_excel_apply'))!
    const applyResult = JSON.parse(String(await applyTool.invoke({
      previewId: 'preview-1',
      changeSummary: '批量维护电机画像属性'
    })))
    expect(apply).toHaveBeenCalledWith(expect.any(Object), 'preview-1', '批量维护电机画像属性')
    expect(applyResult).toMatchObject({ status: 'validated' })
  })
})

function createTools(
  overrides: Record<string, jest.Mock> = {},
  importOverrides: Record<string, jest.Mock> = {},
  readRuntimeBuffer = jest.fn()
) {
  const service = {
    submit: jest.fn(),
    waitRequest: jest.fn(),
    getRequest: jest.fn(),
    getRun: jest.fn(),
    preparePage: jest.fn(),
    skip: jest.fn(),
    classify: jest.fn(),
    saveObservation: jest.fn(),
    recordEmptyCrop: jest.fn(),
    finalize: jest.fn(),
    reportFailure: jest.fn(),
    ...overrides
  }
  const context = {
    xpertId: 'xpert-1',
    conversationId: 'conversation-1',
    runtime: { capabilities: { require: jest.fn(() => ({ readRuntimeBuffer })) } }
  }
  const importService = {
    preview: jest.fn(),
    apply: jest.fn(),
    ...importOverrides
  }
  return createAutonomousDrawingMaterialAgentTools(service as never, importService as never, {}, context as never)
}
