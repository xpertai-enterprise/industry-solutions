import { PBOM_CONFIGURATION_ICON } from '../../../ui/module-icons'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource } from 'typeorm'
import { documentMiddlewarePolicy } from '../../../document-bom/runtime/middleware-policy'
import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { ConfigurationProjectionService } from '../../../application/nodes/configuration-projection/configuration-projection.service'
import { FourLayerKnowledgeService } from '../../../application/capabilities/knowledge/four-layer-knowledge.service'
import { PbomLibraryService } from '../../../application/capabilities/master-data/pbom-library.service'
import { PbomSelectionService } from '../../../application/nodes/pbom-selection/pbom-selection.service'
import {
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_PBOM_CONFIGURATION_TOOL_NAMES,
  lifecycleArtifactName
} from '../../../constants'
import { defineAgentTool, defineContextualCaseAgentTool } from '../../core/define-agent-tool'
import {
  caseIdSchema,
  createLifecycleMiddlewareRuntime,
  jsonObjectSchema,
  lifecycleToolFields,
  listCaseDataSchema,
  mutationShape,
  scopeFromContext,
  uniqueStrings
} from '../../core/lifecycle-middleware.shared'

const pbomLibrarySchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active')
}).strict()
const pbomFacetSchema = z.object({
  caseId: caseIdSchema,
  manualFilters: jsonObjectSchema.optional(),
  developmentOverride: z.boolean().optional()
}).strict()
const runPbomMatchSchema = z.object({
  ...mutationShape,
  manualFilters: jsonObjectSchema.optional()
}).strict()
const selectPbomCandidateSchema = z.object({
  ...mutationShape,
  matchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  justification: z.string().trim().min(3).max(2000),
  reasonCode: z.enum([
    'recommended_correct', 'better_candidate', 'no_eligible_candidate', 'ranking_error',
    'eligibility_rule_error', 'master_data_gap', 'custom_engineering_required',
    'insufficient_evidence', 'other'
  ])
}).strict()
const configurationProjectionSchema = z.object({ caseId: caseIdSchema }).strict()
const reviewConfigurationDifferenceSchema = z.object({
  ...mutationShape,
  projectionId: z.string().uuid(),
  differenceId: z.string().uuid(),
  decision: z.enum(['accepted', 'modified', 'ignored', 'conflict']),
  resolution: jsonObjectSchema.optional(),
  comment: z.string().trim().min(2).max(2000)
}).strict()

const PBOM_CONFIGURATION_PROGRESS_TOOL_NAMES = new Set<string>([
  'run_pbom_match',
  'select_pbom_candidate',
  'review_configuration_difference'
].map(lifecycleArtifactName))

@Injectable()
@AgentMiddlewareStrategy(BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME)
export class PbomConfigurationMiddleware implements IAgentMiddlewareStrategy {
  @InjectDataSource() private readonly policyDataSource!: DataSource
  constructor(
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    private readonly pbomLibrary: PbomLibraryService,
    private readonly pbomSelection: PbomSelectionService,
    private readonly configurationProjection: ConfigurationProjectionService
  ) {}

  readonly meta: TAgentMiddlewareMeta = {
    name: BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
    label: { en_US: 'PBOM Configuration', zh_Hans: 'PBOM 匹配与配置' },
    description: {
      en_US: 'Match governed PBOM revisions, review candidates and maintain the Case configuration projection.',
      zh_Hans: '匹配受控 PBOM 版本、复核候选并维护 Case 配置投影。'
    },
    icon: PBOM_CONFIGURATION_ICON,
    features: [BOM_PBOM_CONFIGURATION_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_PBOM_CONFIGURATION_TOOL_NAMES
  }

  async createMiddleware(_options: unknown, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    if (await documentMiddlewarePolicy(this.policyDataSource, context)) return { name: this.meta.name, tools: [] }
    const scope = scopeFromContext(context)
    const tools = [
      defineAgentTool(async (input: z.infer<typeof pbomLibrarySchema>) => JSON.stringify(
        await this.pbomLibrary.list(scope, input)
      ), lifecycleToolFields(
        'list_pbom_library',
        'List immutable Standard PBOM root revisions available for matching. PBOM uploads and external synchronization are governed in the dedicated PBOM Library View.',
        pbomLibrarySchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof listCaseDataSchema> & { caseId: string }) => JSON.stringify({
        pbomMatch: await this.pbomSelection.getCurrent(input.caseId, scope, input.page, input.pageSize) ?? null
      }), lifecycleToolFields(
        'get_pbom_match',
        'Read the latest deterministic PBOM match run, candidate scores, blocking differences and immutable human selection for a Case.',
        listCaseDataSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof pbomFacetSchema> & { caseId: string }) => JSON.stringify({
        pbomFacets: await this.pbomSelection.getFacetState(input.caseId, scope, input.manualFilters, input.developmentOverride) ?? null
      }), lifecycleToolFields(
        'get_pbom_facets',
        'Read progressive Feature filters, remaining PBOM counts and downstream invalidations. Required Features stay baseline-controlled unless an explicitly enabled development-only override is requested.',
        pbomFacetSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof runPbomMatchSchema> & { caseId: string }) => JSON.stringify(
        await this.pbomSelection.runMatch({ ...input, developmentOverride: false, scope }, await this.pbomRecallRuntime(context))
      ), lifecycleToolFields(
        'run_pbom_match',
        'Generate ranked Standard PBOM candidates once from governed Feature, identity and knowledge recall. Call at most once per flow-node execution. Never retry the same failure and never enable developmentOverride autonomously; a failure or zero eligible candidates must be returned as a blocker for human resolution.',
        runPbomMatchSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof selectPbomCandidateSchema> & { caseId: string }) => JSON.stringify(
        await this.pbomSelection.selectCandidate({ ...input, scope })
      ), lifecycleToolFields(
        'select_pbom_candidate',
        'Persist an explicit human-approved selection from the latest PBOM match run. Ineligible candidates with blocking Feature differences cannot be selected.',
        selectPbomCandidateSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof configurationProjectionSchema> & { caseId: string }) => JSON.stringify(
        await this.configurationProjection.getCurrent(scope, input.caseId)
      ), lifecycleToolFields(
        'get_configuration_projection',
        'Read the current immutable-PBOM Configuration Projection, complete PBOM tree, differences, evidence and recorded human/Agent decisions.',
        configurationProjectionSchema
      )),
      defineContextualCaseAgentTool(async (input: z.infer<typeof reviewConfigurationDifferenceSchema> & { caseId: string }) => JSON.stringify(
        await this.configurationProjection.review({ ...input, decisionSource: 'agent', scope })
      ), lifecycleToolFields(
        'review_configuration_difference',
        'Decide one Configuration Difference after reading its evidence, rule, risk and affected PBOM nodes. Never confirm the whole projection or create the Technical BOM.',
        reviewConfigurationDifferenceSchema
      ))
    ]
    return createLifecycleMiddlewareRuntime({
      providerName: BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
      tools,
      progressToolNames: PBOM_CONFIGURATION_PROGRESS_TOOL_NAMES,
      singleAttemptToolNames: new Set([lifecycleArtifactName('run_pbom_match')]),
      allowedRoleKeys: ['bom_engineer']
    }, context)
  }

  private async pbomRecallRuntime(context: IAgentMiddlewareContext) {
    const knowledgebaseIds = uniqueStrings(context.knowledgebaseIds)
    const status = await this.fourLayerKnowledge.getStatus(context.workspaceId, knowledgebaseIds)
    return {
      workspaceId: context.workspaceId,
      xpertId: context.xpertId,
      agentKey: context.agentKey,
      knowledgebaseIds,
      domainKnowledgebaseId: status.layers.find((layer) => layer.key === 'domain' && layer.connected)?.knowledgebaseId,
      requestedRetrievalMode: 'hybrid' as const
    }
  }
}
