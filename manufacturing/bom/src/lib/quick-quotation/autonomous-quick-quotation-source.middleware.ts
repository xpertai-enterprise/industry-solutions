import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_ICON,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_TOOL_NAMES,
  bomArtifactName
} from '../constants'
import { defineAutonomousAgentTool as defineAgentTool } from './define-autonomous-agent-tool'
import { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import type { QuickQuotationScope } from './quick-quotation.types'

const normalizedBoxTupleSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().positive().max(1),
  z.number().positive().max(1)
]).superRefine((box, context) => {
  if (box[0] + box[2] > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: [2], message: 'x + width must be <= 1' })
  if (box[1] + box[3] > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: [3], message: 'y + height must be <= 1' })
})

const observationLocationSchema = z.tuple([
  z.number().int().positive(),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().positive().max(1),
  z.number().positive().max(1),
  z.number().int().positive().max(1_000)
]).superRefine((location, context) => {
  if (location[1] + location[3] > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: [3], message: 'x + width must be <= 1' })
  if (location[2] + location[4] > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: [4], message: 'y + height must be <= 1' })
}).describe('[page, x, y, width, height, occurrenceIndex]; coordinates are normalized to 0..1.')

const sourceSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid()
}).strict()
const classificationSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  categoryCode: z.string().trim().min(1).max(160),
  confidence: z.number().min(0).max(1),
  evidenceText: z.string().trim().min(1).max(2_000),
  evidenceBox: normalizedBoxTupleSchema.describe('[x, y, width, height] normalized to 0..1.')
}).strict()
const observationSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  attributeCode: z.string().trim().min(1).max(160),
  rawValue: z.string().trim().min(1).max(4_000).describe('Original visible value including its unit when present.'),
  evidenceText: z.string().trim().min(1).max(2_000),
  location: observationLocationSchema
}).strict()
const failureSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  errorCode: z.string().trim().min(1).max(120),
  errorMessage: z.string().trim().min(1).max(2_000)
}).strict()

const CONTEXT_CATEGORY_LIMIT = 100
const CONTEXT_MAPPING_LIMIT = 200
const TARGET_RESULT_LIMIT = 200
const DIAGNOSTIC_RESULT_LIMIT = 50

@Injectable()
@AgentMiddlewareStrategy(BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME)
export class BomAutonomousQuickQuotationSourceMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly materialBridge: QuickQuotationSourceMaterialBridgeService,
    private readonly intakeService: QuickQuotationSourceIntakeService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
    label: { en_US: 'Quick Quotation Source Extraction', zh_Hans: '快速报价来源抽取' },
    description: {
      en_US: 'Stores complete registry-driven image observations in Drawing Material and projects mapped Quick Quotation candidates.',
      zh_Hans: '将注册表驱动的完整图片观察值保存到图纸物料特性，并投影快速报价候选。'
    },
    icon: { type: 'svg', value: BOM_ICON, color: '#2563eb' },
    features: [BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    return {
      name: BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
      tools: createAutonomousQuickQuotationSourceExtractionTools(this.materialBridge, this.intakeService, scope)
    }
  }
}

export function createAutonomousQuickQuotationSourceExtractionTools(
  materialBridge: QuickQuotationSourceMaterialBridgeService,
  intakeService: QuickQuotationSourceIntakeService,
  scope: QuickQuotationScope
): NonNullable<AgentMiddleware['tools']> {
    const getContext = defineAgentTool(
      async (input: z.infer<typeof sourceSchema>) => {
        const context = await materialBridge.getExtractionContext(scope, input.sourceId, input.executionId)
        return JSON.stringify({
          code: 'quick_quotation_source_context_loaded',
          executionId: input.executionId,
          source: {
            id: context.source.id,
            projectId: context.projectId,
            type: context.source.type,
            name: context.source.name,
            status: context.source.status
          },
          drawing: context.drawing,
          materialCategories: context.categories.slice(0, CONTEXT_CATEGORY_LIMIT).map((category) => ({
            code: category.code,
            name: category.name,
            hints: category.classificationHints.slice(0, DIAGNOSTIC_RESULT_LIMIT),
            version: category.activeVersion
          })),
          categoryCount: context.categories.length,
          featureMappings: context.featureMappings.slice(0, CONTEXT_MAPPING_LIMIT).map(featureMappingSummary),
          featureMappingCount: context.featureMappings.length,
          truncated: context.categories.length > CONTEXT_CATEGORY_LIMIT || context.featureMappings.length > CONTEXT_MAPPING_LIMIT,
          nextAction: context.categories.length > CONTEXT_CATEGORY_LIMIT || context.featureMappings.length > CONTEXT_MAPPING_LIMIT
            ? 'Stop and report that the governed extraction context exceeds the safe Agent output limit.'
            : 'Inspect the attachment, then classify it using one listed category code.'
        })
      },
      {
        name: bomArtifactName('auto_quick_quotation_source_context'),
        description: 'Load the image source, active Drawing Material registry categories, current drawing run, and the versioned product-feature projection mappings.',
        schema: sourceSchema,
        verboseParsingErrors: true
      }
    )
    const classify = defineAgentTool(
      async (input: z.infer<typeof classificationSchema>) => {
        const result = await materialBridge.classify(scope, input.sourceId, input.executionId, {
          categoryCode: input.categoryCode,
          confidence: input.confidence,
          evidenceText: input.evidenceText,
          box: normalizedBox(input.evidenceBox)
        })
        return JSON.stringify({
          code: 'quick_quotation_source_classified',
          categoryCode: result.categoryCode,
          targets: result.targets.slice(0, TARGET_RESULT_LIMIT).map(targetSummary),
          targetCount: result.targets.length,
          truncated: result.targets.length > TARGET_RESULT_LIMIT,
          nextAction: result.targets.length > TARGET_RESULT_LIMIT
            ? 'Stop and report that the registry target list exceeds the safe Agent output limit.'
            : 'Inspect every returned target and save each clearly visible observation with one tool call.'
        })
      },
      {
        name: bomArtifactName('auto_quick_quotation_classify_source'),
        description: 'Select one active registry category and load its observation targets. evidenceBox is the flat numeric tuple [x,y,width,height]; no nested object is accepted.',
        schema: classificationSchema,
        verboseParsingErrors: true
      }
    )
    const upsertObservation = defineAgentTool(
      async (input: z.infer<typeof observationSchema>) => {
        const [page, x, y, width, height, occurrenceIndex] = input.location
        const result = await materialBridge.upsertObservations(
          scope,
          input.sourceId,
          input.executionId,
          [{
            rawAttributeName: input.attributeCode,
            attributeCode: input.attributeCode,
            rawValue: input.rawValue,
            evidenceText: input.evidenceText,
            page,
            box: { x, y, width, height },
            region: `page:${page}`,
            method: 'vlm_semantic',
            confidence: 0.8,
            occurrenceIndex,
            polarity: 'positive'
          }]
        )
        return JSON.stringify({
          code: 'quick_quotation_source_observation_saved',
          sourceId: input.sourceId,
          observationCount: result.observationCount,
          unknownAttributeCodes: result.unknownAttributeCodes.slice(0, DIAGNOSTIC_RESULT_LIMIT),
          unknownAttributeCount: result.unknownAttributeCodes.length,
          nextAction: 'Save the next visible target observation, or finalize when inspection is complete.'
        })
      },
      {
        name: bomArtifactName('auto_quick_quotation_save_source_observation'),
        description: 'Save exactly one visible evidence-backed observation per call. location is [page,x,y,width,height,occurrenceIndex]; rawValue includes the visible unit. Repeat calls for all visible targets. No nested observation objects are accepted.',
        schema: observationSchema,
        verboseParsingErrors: true
      }
    )
    const finalize = defineAgentTool(
      async (input: z.infer<typeof sourceSchema>) => {
        const result = await materialBridge.finalize(scope, input.sourceId, input.executionId)
        return JSON.stringify({
          code: 'quick_quotation_source_finalized',
          sourceId: result.source.id,
          status: result.source.status,
          observationCount: result.summary.observationCount,
          characteristicCount: result.summary.characteristicCount,
          issueCount: result.summary.issueCount,
          candidateCount: result.importedFacts.length,
          errorCode: result.source.errorCode,
          nextAction: result.source.status === 'ready'
            ? 'Synchronize project sources and continue the Quick Quotation workflow.'
            : 'Stop and report the source extraction blocker.'
        })
      },
      {
        name: bomArtifactName('auto_quick_quotation_finalize_source'),
        description: 'Finalize registry observations into Drawing Material characteristics, review issues and proposals, then project only validated and version-bound attributes into Quick Quotation candidates.',
        schema: sourceSchema,
        verboseParsingErrors: true
      }
    )
    const reportFailure = defineAgentTool(
      async (input: z.infer<typeof failureSchema>) => {
        const source = await intakeService.reportSourceExtractionFailure(
          scope,
          input.sourceId,
          input.errorCode,
          input.errorMessage,
          input.executionId
        )
        try {
          await materialBridge.reportMaterialFailure(scope, input.sourceId, input.errorCode, input.errorMessage)
        } catch {
          // The Quick Quotation source failure is already durable; a terminal
          // Drawing Material run must not make this reporting tool fail.
        }
        return JSON.stringify({
          code: 'quick_quotation_source_extraction_failed',
          sourceId: source.id,
          status: source.status,
          errorCode: source.errorCode,
          nextAction: 'Stop the quotation and report this failed source; do not continue from incomplete evidence.'
        })
      },
      {
        name: bomArtifactName('auto_quick_quotation_report_source_failure'),
        description: 'Mark an image source failed when the attachment cannot be inspected or the extraction cannot be completed.',
        schema: failureSchema,
        verboseParsingErrors: true
      }
    )

    const tools = [getContext, classify, upsertObservation, finalize, reportFailure]
    assertSourceToolContract(tools)
    return tools
}

function normalizedBox(box: readonly [number, number, number, number]) {
  return { x: box[0], y: box[1], width: box[2], height: box[3] }
}

function featureMappingSummary(mapping: Awaited<ReturnType<QuickQuotationSourceMaterialBridgeService['getExtractionContext']>>['featureMappings'][number]) {
  return {
    featureKey: mapping.featureKey,
    featureName: mapping.featureName,
    valueType: mapping.valueType,
    required: mapping.required,
    sourceCategoryCode: mapping.sourceCategoryCode,
    sourceAttributeCode: mapping.sourceAttributeCode,
    options: mapping.options.slice(0, CONTEXT_CATEGORY_LIMIT).map((option) => ({
      code: option.code,
      label: option.label,
      value: option.value
    })),
    optionCount: mapping.options.length
  }
}

function targetSummary(target: Awaited<ReturnType<QuickQuotationSourceMaterialBridgeService['classify']>>['targets'][number]) {
  return {
    code: target.code,
    label: target.label,
    description: target.description,
    preciseLocation: target.preciseLocation,
    imageLookupMethod: target.imageLookupMethod,
    valueType: target.valueType,
    cardinality: target.cardinality,
    componentType: target.componentType,
    defaultUnit: target.defaultUnit,
    allowedUnits: target.allowedUnits.slice(0, DIAGNOSTIC_RESULT_LIMIT),
    required: target.required,
    enumValues: target.enumValues?.slice(0, CONTEXT_CATEGORY_LIMIT),
    enumValueCount: target.enumValues?.length ?? 0
  }
}

function assertSourceToolContract(tools: NonNullable<AgentMiddleware['tools']>) {
  const names = tools.map((tool) => tool.name)
  const expected = [...BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_TOOL_NAMES]
  if (names.length !== expected.length || expected.some((name, index) => names[index] !== name)) {
    throw new Error('Quick Quotation source extraction tool registration does not match the declared capability contract')
  }
}

function scopeFromContext(context: IAgentMiddlewareContext): QuickQuotationScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    organizationId: context.organizationId ?? RequestContext.getOrganizationId() ?? undefined,
    userId: context.userId ?? undefined
  }
}
