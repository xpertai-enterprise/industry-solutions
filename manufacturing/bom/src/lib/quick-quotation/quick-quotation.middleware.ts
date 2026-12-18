import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_GET_QUICK_QUOTE_PRICE_MATCH_CONTEXT_TOOL,
  BOM_ICON,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_SUBMIT_QUICK_QUOTE_PRICE_JUDGEMENT_TOOL
} from '../constants'
import { OntologyQueryService } from '../ontology-query.service'
import { defineAgentTool } from '../define-agent-tool'
import { createAutonomousQuickQuotationOntologyTools } from './autonomous-quick-quotation-ontology-tools'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { QuickQuotePriceReviewService } from './quick-quote-price-review.service'
import type { QuickQuotationScope } from './quick-quotation.types'

/**
 * Activates the Quick Quotation Workbench for assistants that explicitly attach
 * this middleware. The existing assistant receives scoped ontology query,
 * semantic publication, and quotation-quality tools through the middleware.
 */
@Injectable()
@AgentMiddlewareStrategy(BOM_QUICK_QUOTATION_MIDDLEWARE_NAME)
export class BomQuickQuotationMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly projectService: QuickQuotationProjectService,
    private readonly costingService: QuickQuotationCostingService,
    private readonly ontologyQueryService: OntologyQueryService,
    private readonly ontologyService: QuickQuotationOntologyService,
    private readonly priceReviewService: QuickQuotePriceReviewService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
    label: {
      en_US: 'Quick Quotation Workbench',
      zh_Hans: '快速报价工作台'
    },
    description: {
      en_US: 'Activates the Quick Quotation Workbench for product configuration, Standard PBOM matching and technical BOM review.',
      zh_Hans: '为助手启用产品配置、标准 PBOM 匹配和技术 BOM 复核的快速报价工作台。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_QUICK_QUOTATION_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(
    _options: Record<string, never>,
    context: IAgentMiddlewareContext
  ): AgentMiddleware {
    return {
      name: BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
      tools: [
        ...createAutonomousQuickQuotationOntologyTools(
          {
            projectService: this.projectService,
            costingService: this.costingService,
            ontologyQueryService: this.ontologyQueryService,
            ontologyService: this.ontologyService
          },
          scopeFromContext(context),
          'workbench'
        ),
        ...this.createMaterialPricingTools(scopeFromContext(context))
      ]
    }
  }

  private createMaterialPricingTools(scope: QuickQuotationScope) {
    return [
      defineAgentTool(async (input: z.infer<typeof getPriceMatchContextSchema>) => {
        return JSON.stringify(input.matchRunId
          ? await this.priceReviewService.getAgentContext(scope, input.projectId, input.matchRunId)
          : {
              projectId: input.projectId,
              reviews: await this.priceReviewService.listProjectAgentContexts(scope, input.projectId)
            })
      }, {
        name: BOM_GET_QUICK_QUOTE_PRICE_MATCH_CONTEXT_TOOL,
        description: 'Read the latest pending quick-quotation material match runs and allowlisted canonical candidates for a project, or one run when matchRunId is supplied. Call before submitting price-match judgements. Price amounts are excluded to avoid anchoring the similarity judgement.',
        schema: getPriceMatchContextSchema,
        verboseParsingErrors: true
      }),
      defineAgentTool(async (input: z.infer<typeof submitPriceMatchJudgementSchema>) => {
        const saved = await this.priceReviewService.submitAgentJudgement(
          scope,
          input.projectId,
          input.matchRunId,
          input.baseRevision,
          input.judgement
        )
        return JSON.stringify({
          message: input.changeSummary,
          decisionId: saved.id,
          matchRunId: saved.matchRunId,
          candidateMaterialId: saved.candidateMaterialId,
          relationType: saved.relationType,
          confidence: saved.confidence,
          status: saved.status,
          revision: saved.revision,
          nextAction: 'A quotation user must confirm the price condition and adjustment in the Quick Quotation costing stage.'
        })
      }, {
        name: BOM_SUBMIT_QUICK_QUOTE_PRICE_JUDGEMENT_TOOL,
        description: 'Submit an evidence-bounded similarity judgement for a candidate returned by bom_get_quick_quote_price_match_context. This never selects a price or confirms an analogy.',
        schema: submitPriceMatchJudgementSchema,
        verboseParsingErrors: true
      })
    ]
  }
}

const uuid = z.string().uuid()
const attributeCode = z.string().trim().min(1).max(128)
const getPriceMatchContextSchema = z.object({
  projectId: uuid,
  matchRunId: uuid.optional()
}).strict()
const submitPriceMatchJudgementSchema = z.object({
  projectId: uuid,
  matchRunId: uuid,
  baseRevision: z.number().int().min(1),
  changeSummary: z.string().trim().min(1).max(160),
  judgement: z.object({
    candidateMaterialId: uuid,
    relationType: z.enum(['substitute', 'quote_analog', 'no_match', 'uncertain']),
    confidence: z.number().min(0).max(1),
    matchedAttributeCodes: z.array(attributeCode).max(100),
    conflictingAttributeCodes: z.array(attributeCode).max(100),
    missingCriticalAttributeCodes: z.array(attributeCode).max(100),
    rationale: z.string().trim().min(1).max(1000)
  }).strict()
}).strict()

function scopeFromContext(context: IAgentMiddlewareContext): QuickQuotationScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId:
      context.organizationId ?? RequestContext.getOrganizationId() ?? undefined
  }
}
