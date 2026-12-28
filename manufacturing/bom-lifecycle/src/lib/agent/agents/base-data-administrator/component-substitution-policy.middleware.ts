import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES
} from '../../../constants'
import { ComponentSubstitutionPolicyService } from '../../../technical-notice/application/component-substitution-policy.service'
import { defineAgentTool } from '../../core/define-agent-tool'
import { changeSummarySchema, confirmedSchema, masterDataToolFields, scopeFromMiddlewareContext, withMasterDataProgress } from '../../core/master-data-middleware.helpers'
import { COMPONENT_SUBSTITUTION_ICON } from '../../core/middleware-icons'

const jsonObjectSchema = z.record(z.string().max(160), z.union([z.string(), z.number(), z.boolean(), z.null()]))
const draftFields = {
  productFamilyKey: z.string().trim().min(1).max(160),
  superBomVersionFrom: z.string().trim().max(80).optional(),
  superBomVersionTo: z.string().trim().max(80).optional(),
  sourceMaterialNo: z.string().trim().max(160).optional(),
  materialClass: z.string().trim().max(160).optional(),
  componentRole: z.string().trim().max(160).optional(),
  nodeType: z.string().trim().max(160).optional(),
  featureConditions: jsonObjectSchema.default({}),
  targetMaterialNo: z.string().trim().min(1).max(160),
  targetMaterialName: z.string().trim().max(300).optional(),
  priority: z.number().int().min(0).max(1_000_000).default(100),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().optional(),
  autoBindAllowed: z.boolean().default(false),
  evidence: z.array(jsonObjectSchema).max(20).default([]),
  changeSummary: changeSummarySchema
}
const listSchema = z.object({ status: z.enum(['draft', 'published', 'retired']).optional(), productFamilyKey: z.string().trim().max(160).optional() }).strict()
const getSchema = z.object({ id: z.string().uuid() }).strict()
const createSchema = z.object(draftFields).strict()
const updateSchema = z.object({ id: z.string().uuid(), expectedRevision: z.number().int().positive(), ...draftFields }).strict()
const preflightSchema = z.object({ id: z.string().uuid() }).strict()
const publishSchema = z.object({ id: z.string().uuid(), expectedRevision: z.number().int().positive(), confirmed: confirmedSchema, changeSummary: changeSummarySchema }).strict()
const retireSchema = z.object({ id: z.string().uuid(), expectedRevision: z.number().int().positive(), reason: z.string().trim().min(3).max(2_000), confirmed: confirmedSchema, changeSummary: changeSummarySchema }).strict()
const deriveSchema = z.object({ id: z.string().uuid(), changeSummary: changeSummarySchema }).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME)
export class ComponentSubstitutionPolicyMiddleware implements IAgentMiddlewareStrategy {
  constructor(private readonly policies: ComponentSubstitutionPolicyService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME,
    label: { en_US: 'Component substitution policies', zh_Hans: '组件替代规则' },
    description: {
      en_US: 'Govern draft, validation, immutable publication and retirement of component substitution policies.',
      zh_Hans: '治理组件替代规则的草稿、预检、不可变发布和停用。'
    },
    icon: COMPONENT_SUBSTITUTION_ICON,
    features: [BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): AgentMiddleware {
    const scope = scopeFromMiddlewareContext(context)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(async (input: z.infer<typeof listSchema>) => JSON.stringify(await this.policies.list({ ...input, scope })), masterDataToolFields('component_substitution_list', 'List current governed component substitution policy revisions.', listSchema)),
      defineAgentTool(async (input: z.infer<typeof getSchema>) => JSON.stringify(await this.policies.get({ ...input, scope })), masterDataToolFields('component_substitution_get', 'Read one substitution policy revision and its audit fields.', getSchema)),
      defineAgentTool(async (input: z.infer<typeof createSchema>) => JSON.stringify(await this.policies.createDraft({ ...input, scope })), masterDataToolFields('component_substitution_create_draft', 'Create a substitution-policy draft. This never publishes the rule.', createSchema)),
      defineAgentTool(async (input: z.infer<typeof updateSchema>) => JSON.stringify(await this.policies.updateDraft({ ...input, scope })), masterDataToolFields('component_substitution_update_draft', 'Update only the current draft revision. Published revisions are immutable.', updateSchema)),
      defineAgentTool(async (input: z.infer<typeof preflightSchema>) => JSON.stringify(await this.policies.preflight({ ...input, scope })), masterDataToolFields('component_substitution_preflight', 'Validate target material activity and overlapping same-priority published rules before publication.', preflightSchema)),
      defineAgentTool(async (input: z.infer<typeof publishSchema>) => JSON.stringify(await this.policies.publish({ ...input, scope })), masterDataToolFields('component_substitution_publish', 'Publish one validated draft after explicit administrator confirmation. Publication is immutable.', publishSchema)),
      defineAgentTool(async (input: z.infer<typeof retireSchema>) => JSON.stringify(await this.policies.retire({ ...input, scope })), masterDataToolFields('component_substitution_retire', 'Retire one published policy after explicit confirmation and a reason.', retireSchema)),
      defineAgentTool(async (input: z.infer<typeof deriveSchema>) => JSON.stringify(await this.policies.deriveDraft({ ...input, scope })), masterDataToolFields('component_substitution_derive_draft', 'Derive a new editable revision from an immutable published or retired policy.', deriveSchema))
    ]
    return withMasterDataProgress(BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME, new Set([
      'component_substitution_create_draft',
      'component_substitution_update_draft',
      'component_substitution_publish',
      'component_substitution_retire',
      'component_substitution_derive_draft'
    ]), tools, context, ['base_data_administrator'])
  }
}
