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
  BOM_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  bomArtifactName
} from '../constants'
import { defineAgentTool } from '../define-agent-tool'
import { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import { QuickQuotationSourceMaterialBridgeService } from './quick-quotation-source-material-bridge.service'
import type { QuickQuotationScope } from './quick-quotation.types'

const normalizedBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1)
}).strict().superRefine((box, context) => {
  if (box.x + box.width > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: ['width'], message: 'x + width must be <= 1' })
  if (box.y + box.height > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: ['height'], message: 'y + height must be <= 1' })
})

const sourceSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid()
}).strict()
const classificationSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  categoryCode: z.string().trim().min(1).max(160),
  materialNo: z.string().trim().max(160).optional(),
  confidence: z.number().min(0).max(1),
  secondCandidateConfidence: z.number().min(0).max(1).optional(),
  evidenceText: z.string().trim().min(1).max(2_000),
  box: normalizedBoxSchema,
  candidates: z.array(z.object({
    categoryCode: z.string().trim().min(1).max(160),
    confidence: z.number().min(0).max(1)
  }).strict()).max(20).optional()
}).strict()
const observationsSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  observations: z.array(z.object({
    rawAttributeName: z.string().trim().min(1).max(240),
    attributeCode: z.string().trim().min(1).max(160).optional(),
    rawValue: z.string().trim().min(1).max(4_000),
    rawUnit: z.string().trim().max(80).optional(),
    evidenceText: z.string().trim().min(1).max(2_000),
    confidence: z.number().min(0).max(1).default(0.8),
    page: z.number().int().positive().default(1),
    box: normalizedBoxSchema,
    region: z.string().trim().min(1).max(160),
    method: z.enum(['vlm_transcription', 'vlm_semantic']),
    componentPath: z.string().trim().max(160).optional(),
    occurrenceIndex: z.number().int().positive().max(1_000),
    polarity: z.enum(['positive', 'negative', 'uncertain']).default('positive')
  }).strict()).min(1).max(200).describe(
    'Native non-empty JSON array of observation objects. Never pass a JSON-encoded string and never JSON.stringify this field.'
  )
}).strict()
const failureSchema = z.object({
  sourceId: z.string().uuid(),
  executionId: z.string().uuid(),
  errorCode: z.string().trim().min(1).max(120),
  errorMessage: z.string().trim().min(1).max(2_000)
}).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME)
export class BomQuickQuotationSourceMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly materialBridge: QuickQuotationSourceMaterialBridgeService,
    private readonly intakeService: QuickQuotationSourceIntakeService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
    label: { en_US: 'Quick Quotation Source Extraction', zh_Hans: '快速报价来源抽取' },
    description: {
      en_US: 'Stores complete registry-driven image observations in Drawing Material and projects mapped Quick Quotation candidates.',
      zh_Hans: '将注册表驱动的完整图片观察值保存到图纸物料特性，并投影快速报价候选。'
    },
    icon: { type: 'svg', value: BOM_ICON, color: '#2563eb' },
    features: [BOM_QUICK_QUOTATION_SOURCE_FEATURE],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    return {
      name: BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
      tools: createQuickQuotationSourceExtractionTools(this.materialBridge, this.intakeService, scope)
    }
  }
}

export function createQuickQuotationSourceExtractionTools(
  materialBridge: QuickQuotationSourceMaterialBridgeService,
  intakeService: QuickQuotationSourceIntakeService,
  scope: QuickQuotationScope
): NonNullable<AgentMiddleware['tools']> {
    const getContext = defineAgentTool(
      async (input: z.infer<typeof sourceSchema>) => {
        const context = await materialBridge.getExtractionContext(scope, input.sourceId, input.executionId)
        return JSON.stringify({
          message: 'Quick quotation source extraction context was loaded.',
          sourceId: context.source.id,
          executionId: context.source.extractionExecutionId,
          projectId: context.projectId,
          sourceType: context.source.type,
          sourceName: context.source.name,
          sourceStatus: context.source.status,
          drawing: context.drawing,
          materialCategories: context.categories,
          featureMappings: context.featureMappings
        })
      },
      {
        name: bomArtifactName('get_quick_quotation_source_extraction_context'),
        description: 'Load the image source, active Drawing Material registry categories, current drawing run, and the versioned product-feature projection mappings.',
        schema: sourceSchema,
        verboseParsingErrors: true
      }
    )
    const classify = defineAgentTool(
      async (input: z.infer<typeof classificationSchema>) => {
        const result = await materialBridge.classify(scope, input.sourceId, input.executionId, input)
        return JSON.stringify({
          message: 'The image was classified against the Drawing Material registry.',
          categoryCode: result.categoryCode,
          targets: result.targets
        })
      },
      {
        name: bomArtifactName('classify_quick_quotation_source_material'),
        description: 'Select one active registry category for the image and load every registered observation target. materialNo is optional for raster evidence.',
        schema: classificationSchema,
        verboseParsingErrors: true
      }
    )
    const upsertObservations = defineAgentTool(
      async (input: z.infer<typeof observationsSchema>) => {
        const result = await materialBridge.upsertObservations(
          scope,
          input.sourceId,
          input.executionId,
          input.observations
        )
        return JSON.stringify({
          message: 'Evidence-backed material observations were stored in Drawing Material.',
          observationCount: result.observationCount,
          unknownAttributeCodes: result.unknownAttributeCodes
        })
      },
      {
        name: bomArtifactName('upsert_quick_quotation_source_observations'),
        description: 'Save one native JSON array of evidence-backed observations against the selected registry category. Submit every visible registered material attribute, not only product-feature mappings. Unknown visible attributes may be submitted with a proposed attributeCode and are retained as registry proposals.',
        schema: observationsSchema,
        verboseParsingErrors: true
      }
    )
    const finalize = defineAgentTool(
      async (input: z.infer<typeof sourceSchema>) => {
        const result = await materialBridge.finalize(scope, input.sourceId, input.executionId)
        return JSON.stringify({
          message: 'Quick quotation source extraction was finalized.',
          sourceId: result.source.id,
          status: result.source.status,
          observationCount: result.summary.observationCount,
          characteristicCount: result.summary.characteristicCount,
          issueCount: result.summary.issueCount,
          candidateCount: result.importedFacts.length,
          errorCode: result.source.errorCode
        })
      },
      {
        name: bomArtifactName('finalize_quick_quotation_source_extraction'),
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
          message: 'Quick quotation source extraction failure was recorded.',
          sourceId: source.id,
          status: source.status,
          errorCode: source.errorCode
        })
      },
      {
        name: bomArtifactName('report_quick_quotation_source_extraction_failure'),
        description: 'Mark an image source failed when the attachment cannot be inspected or the extraction cannot be completed.',
        schema: failureSchema,
        verboseParsingErrors: true
      }
    )

    return [getContext, classify, upsertObservations, finalize, reportFailure]
}

function scopeFromContext(context: IAgentMiddlewareContext): QuickQuotationScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    organizationId: context.organizationId ?? RequestContext.getOrganizationId() ?? undefined,
    userId: context.userId ?? undefined
  }
}
