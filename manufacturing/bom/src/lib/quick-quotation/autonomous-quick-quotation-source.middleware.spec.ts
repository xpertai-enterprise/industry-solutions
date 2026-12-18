jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1')
  }
}))

import type { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import type { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import { z } from 'zod/v3'
import { BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE } from '../constants'
import {
  BomAutonomousQuickQuotationSourceMiddleware,
  createAutonomousQuickQuotationSourceExtractionTools
} from './autonomous-quick-quotation-source.middleware'

describe('quick quotation source extraction middleware', () => {
  const sourceId = '4bc05b94-fc67-487c-bac8-e169892198fe'
  const executionId = '26b244fc-9b02-49eb-a4c7-7c98ce9c595e'
  const observation = {
    attributeCode: 'external.attribute',
    rawValue: '3',
    evidenceText: 'Terminals 1, 3 and 5 contain visible lead wires.',
    location: [1, 0.1, 0.2, 0.5, 0.5, 1]
  }

  function createTool() {
    const intakeService = {} as unknown as QuickQuotationSourceIntakeService
    const materialBridge = {
      getExtractionContext: jest.fn(async () => ({
        source: {
          id: sourceId,
          projectId: 'project-1',
          extractionExecutionId: executionId,
          type: 'image',
          name: 'customer-part.png',
          status: 'processing'
        },
        projectId: 'project-1',
        drawing: { documentId: 'drawing-1', runId: 'run-1', status: 'queued' },
        categories: [{ code: 'part', name: 'Part', classificationHints: ['visible housing'], activeVersion: '1.0.0' }],
        featureMappings: [{
          featureKey: 'model', featureName: 'Model', valueType: 'string', required: true,
          sourceKind: 'document_attribute', sourceAttributeCode: 'external.attribute', options: []
        }]
      })),
      classify: jest.fn(async () => ({
        categoryCode: 'part',
        targets: [{
          code: 'external.attribute', label: 'External attribute', valueType: 'string',
          cardinality: 'single', allowedUnits: [], required: true, aliases: ['legacy name']
        }]
      })),
      upsertObservations: jest.fn(async () => ({
        observationCount: 1,
        unknownAttributeCodes: []
      }))
    } as unknown as QuickQuotationSourceMaterialBridgeService
    const tools = createAutonomousQuickQuotationSourceExtractionTools(materialBridge, intakeService, {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1'
    })
    const upsertTool = tools.find((tool) => tool.name === 'bom_auto_quick_quotation_save_source_observation')
    if (!upsertTool) throw new Error('Quick quotation observation tool was not registered')
    return { materialBridge, tools, upsertTool }
  }

  it('uses the source-extraction feature without activating the Quick Quotation Workbench', () => {
    const middleware = new BomAutonomousQuickQuotationSourceMiddleware(
      {} as QuickQuotationSourceMaterialBridgeService,
      {} as QuickQuotationSourceIntakeService
    )

    expect(middleware.meta.features).toEqual([BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE])
  })

  it('keeps every source extraction input flat and bounded to at most six fields', () => {
    const { tools } = createTool()

    for (const tool of tools) {
      const shape = objectShape(tool.schema as z.ZodTypeAny)
      expect(Object.keys(shape).length).toBeLessThanOrEqual(6)
      for (const field of Object.values(shape)) {
        expect(containsObjectSchema(field)).toBe(false)
      }
    }
  })

  it('rejects the legacy nested observation-array payload', async () => {
    const { materialBridge, upsertTool } = createTool()

    await expect(upsertTool.invoke({
      sourceId,
      executionId,
      observations: [observation]
    })).rejects.toThrow(/observations|unrecognized/i)
    expect(materialBridge.upsertObservations).not.toHaveBeenCalled()
  })

  it('returns bounded source context and compact classification targets', async () => {
    const { materialBridge, tools } = createTool()
    const byName = new Map(tools.map((tool) => [tool.name, tool]))

    const context = JSON.parse(String(await byName.get('bom_auto_quick_quotation_source_context')?.invoke({
      sourceId,
      executionId
    })))
    const classified = JSON.parse(String(await byName.get('bom_auto_quick_quotation_classify_source')?.invoke({
      sourceId,
      executionId,
      categoryCode: 'part',
      confidence: 0.95,
      evidenceText: 'Visible part housing.',
      evidenceBox: [0.1, 0.2, 0.5, 0.5]
    })))

    expect(context).toEqual(expect.objectContaining({
      categoryCount: 1,
      featureMappingCount: 1,
      source: expect.objectContaining({ id: sourceId, projectId: 'project-1' })
    }))
    expect(context).not.toHaveProperty('message')
    expect(materialBridge.classify).toHaveBeenCalledWith(
      expect.any(Object),
      sourceId,
      executionId,
      expect.objectContaining({ box: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 } })
    )
    expect(classified).toEqual(expect.objectContaining({
      categoryCode: 'part',
      targetCount: 1,
      targets: [expect.objectContaining({ code: 'external.attribute', required: true })]
    }))
    expect(classified.targets[0]).not.toHaveProperty('aliases')
    expect(classified).not.toHaveProperty('message')
  })

  it('accepts one compact observation and supplies governed extraction defaults', async () => {
    const { materialBridge, upsertTool } = createTool()

    const response = await upsertTool.invoke({ sourceId, executionId, ...observation })

    expect(materialBridge.upsertObservations).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      sourceId,
      executionId,
      [expect.objectContaining({
        attributeCode: 'external.attribute',
        rawAttributeName: 'external.attribute',
        rawValue: '3',
        page: 1,
        box: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
        method: 'vlm_semantic',
        confidence: 0.8,
        occurrenceIndex: 1,
        polarity: 'positive'
      })]
    )
    expect(JSON.parse(String(response))).toEqual(expect.objectContaining({
      observationCount: 1,
      unknownAttributeCodes: []
    }))
  })
})

function objectShape(schema: z.ZodTypeAny): z.ZodRawShape {
  const unwrapped = unwrapSchema(schema)
  if (!(unwrapped instanceof z.ZodObject)) throw new Error('Expected a top-level Zod object schema')
  return unwrapped.shape
}

function containsObjectSchema(schema: z.ZodTypeAny): boolean {
  const unwrapped = unwrapSchema(schema)
  if (unwrapped instanceof z.ZodObject) return true
  if (unwrapped instanceof z.ZodUnion) {
    return unwrapped._def.options.some((option: z.ZodTypeAny) => containsObjectSchema(option))
  }
  if (unwrapped instanceof z.ZodArray) return containsObjectSchema(unwrapped.element)
  if (unwrapped instanceof z.ZodTuple) {
    return unwrapped.items.some((item: z.ZodTypeAny) => containsObjectSchema(item))
  }
  return false
}

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodEffects) return unwrapSchema(schema.innerType())
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return unwrapSchema(schema.unwrap())
  if (schema instanceof z.ZodDefault) return unwrapSchema(schema.removeDefault())
  return schema
}
