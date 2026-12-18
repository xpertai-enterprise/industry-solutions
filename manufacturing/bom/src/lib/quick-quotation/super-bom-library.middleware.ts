import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { Injectable } from '@nestjs/common'
import {
  ChatMessageEventTypeEnum,
  ChatMessageStepCategory,
  type TAgentMiddlewareMeta
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_ICON,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_TOOL_NAMES,
  bomArtifactName
} from '../constants'
import { defineAgentTool } from '../define-agent-tool'
import type {
  QuickQuotationFactValue,
  QuickQuotationScope,
  SuperBomRuleCondition
} from './quick-quotation.types'
import {
  SuperBomService,
  type SuperBomVersionModelDto,
  type SuperBomVersionModelInput
} from './super-bom.service'

const changeSummarySchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .describe('Short user-facing summary shown as the running, success, or failure step title.')

const expectedRevisionSchema = z
  .number()
  .int()
  .min(1)
  .optional()
  .describe('Last observed draft revision. Supply it to prevent overwriting a concurrent edit.')

const factValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()).max(100)
])

const matchPolicySchema = z.object({
  mode: z.enum(['exact', 'set_contains', 'numeric_range', 'semantic']).optional(),
  requiredForMatch: z.boolean().optional(),
  weight: z.number().positive().optional(),
  missingPolicy: z.enum(['block', 'warn', 'ignore']).optional()
})

const featureSchema = z.object({
  key: z.string().trim().min(1).max(160).describe('Stable product feature key.'),
  name: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2000).optional(),
  valueType: z.enum(['string', 'number', 'boolean', 'enum', 'multi_enum']),
  required: z.boolean().optional(),
  matchPolicy: matchPolicySchema.optional(),
  position: z.number().int().min(0).optional()
})

const featureOptionSchema = z.object({
  code: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(240),
  value: factValueSchema,
  position: z.number().int().min(0).optional(),
  active: z.boolean().optional()
})

const featureBindingSchema = z.object({
  featureKey: z.string().trim().min(1).max(160),
  sourceKind: z.enum(['drawing_characteristic', 'document_attribute', 'excel_attribute']),
  sourceCategoryCode: z.string().trim().max(160).optional(),
  sourceAttributeCode: z.string().trim().min(1).max(160),
  priority: z.number().int().min(0).optional(),
  confirmationPolicy: z.enum(['manual', 'trusted_source']).optional(),
  active: z.boolean().optional()
})

const metadataValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])

const nodeSchema = z.object({
  nodeKey: z.string().trim().min(1).max(200).describe('Stable structure role key; never use a material number.'),
  parentNodeKey: z.string().trim().max(200).optional(),
  nodeType: z.enum(['assembly', 'material', 'operation']).optional(),
  description: z.string().trim().min(1).max(2000),
  specification: z.string().trim().max(2000).optional(),
  quantity: z.number().positive().optional(),
  unit: z.string().trim().max(80).optional(),
  baseIncluded: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  metadata: z.record(metadataValueSchema).optional()
})

const conditionLeafSchema = z.object({
  factKey: z.string().trim().min(1).max(160),
  operator: z.enum(['eq', 'neq', 'in', 'not_in', 'exists', 'not_exists', 'gte', 'lte', 'contains']),
  value: factValueSchema.optional()
})

const ruleConditionSchema: z.ZodType<SuperBomRuleCondition> = z.lazy(() => z.union([
  conditionLeafSchema,
  z.object({
    all: z.array(ruleConditionSchema).min(1).max(100).optional(),
    any: z.array(ruleConditionSchema).min(1).max(100).optional(),
    not: ruleConditionSchema.optional()
  }).refine((value) => Boolean(value.all?.length || value.any?.length || value.not), {
    message: 'A condition group must define all, any, or not.'
  })
]))

const rulePayloadSchema = z.object({
  replacementNodeKey: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  specification: z.string().trim().max(2000).optional(),
  quantity: z.number().positive().optional(),
  unit: z.string().trim().max(80).optional(),
  derivedFacts: z.array(z.object({
    key: z.string().trim().min(1).max(160),
    value: factValueSchema
  })).max(100).optional()
})

const ruleSchema = z.object({
  code: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(240),
  priority: z.number().int().min(0).optional(),
  targetNodeKey: z.string().trim().min(1).max(200),
  action: z.enum(['include', 'exclude', 'replace', 'derive']),
  condition: ruleConditionSchema,
  payload: rulePayloadSchema.optional(),
  active: z.boolean().optional(),
  explanation: z.string().trim().max(2000).optional()
})

const listFamiliesSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional()
})

const getVersionSchema = z.object({
  versionId: z.string().trim().min(1),
  section: z.enum(['summary', 'features', 'featureBindings', 'nodes', 'rules']).default('summary'),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25)
})

const createFamilySchema = z.object({
  code: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2000).optional(),
  changeSummary: changeSummarySchema
})

const updateFamilySchema = z.object({
  familyId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2000).optional(),
  changeSummary: changeSummarySchema
})

const setFamilyStatusSchema = z.object({
  familyId: z.string().trim().min(1),
  status: z.enum(['active', 'inactive']),
  changeSummary: changeSummarySchema
})

const createDraftSchema = z.object({
  familyId: z.string().trim().min(1),
  version: z.string().trim().min(1).max(120),
  baseVersionId: z.string().trim().min(1).optional(),
  changeSummary: changeSummarySchema
})

const upsertFeatureSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  feature: featureSchema,
  changeSummary: changeSummarySchema
})

const upsertFeatureOptionSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  featureKey: z.string().trim().min(1).max(160),
  option: featureOptionSchema,
  changeSummary: changeSummarySchema
})

const upsertFeatureBindingSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  binding: featureBindingSchema,
  changeSummary: changeSummarySchema
})

const upsertNodeSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  node: nodeSchema,
  changeSummary: changeSummarySchema
})

const upsertRuleSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  rule: ruleSchema,
  changeSummary: changeSummarySchema
})

const versionCommandSchema = z.object({
  versionId: z.string().trim().min(1),
  expectedRevision: expectedRevisionSchema,
  changeSummary: changeSummarySchema
})

const TOOL_NAMES = new Set<string>(BOM_SUPER_BOM_LIBRARY_TOOL_NAMES)
const SUPER_BOM_DEBUG_ENV_KEY = 'XPERT_BOM_SUPER_BOM_DEBUG'

@Injectable()
@AgentMiddlewareStrategy(BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME)
export class BomSuperBomLibraryMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly superBomService: SuperBomService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
    label: {
      en_US: 'Super BOM Library',
      zh_Hans: '超级 BOM 库'
    },
    description: {
      en_US: 'Adds staged Agent tools for governed Super BOM family, feature, source-binding, structure-role, rule, validation, and publication maintenance.',
      zh_Hans: '提供超级 BOM 产品族、特征、来源绑定、结构角色、规则、校验与发布的分阶段 Agent 工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#7c3aed'
    },
    features: [BOM_SUPER_BOM_LIBRARY_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)

    const listFamiliesTool = defineAgentTool(
      async (input: z.infer<typeof listFamiliesSchema>) => {
        const search = normalizeSearch(input.search)
        const library = await this.superBomService.listLibrary(scope)
        const filtered = search
          ? library.filter((family) => [family.code, family.name, family.description]
            .some((value) => value?.toLocaleLowerCase().includes(search)))
          : library
        const page = paginate(filtered, input.page, input.pageSize)
        return JSON.stringify({
          message: 'Super BOM families were listed.',
          ...page,
          items: page.items.map((family) => ({
            id: family.id,
            code: family.code,
            name: family.name,
            status: family.status,
            activeVersionId: family.activeVersionId,
            quotationProjectCount: family.quotationProjectCount,
            versions: family.versions.map((version) => ({
              id: version.id,
              version: version.version,
              status: version.status,
              revision: version.revision,
              featureCount: version.featureCount,
              bindingCount: version.bindingCount,
              nodeCount: version.nodeCount,
              ruleCount: version.ruleCount
            }))
          }))
        })
      },
      {
        name: bomArtifactName('list_super_bom_families'),
        description: 'List Super BOM product families and compact version summaries. Use this before selecting a family or draft.',
        schema: listFamiliesSchema,
        verboseParsingErrors: true
      }
    )

    const getVersionTool = defineAgentTool(
      async (input: z.infer<typeof getVersionSchema>) => {
        const model = await this.superBomService.getVersionModel(scope, input.versionId)
        if (input.section === 'summary') {
          return JSON.stringify({
            message: 'Super BOM version summary was loaded.',
            ...versionSummary(model)
          })
        }
        const items = [...model[input.section]]
        const page = paginate(items, input.page, input.pageSize)
        return JSON.stringify({
          message: `Super BOM ${input.section} were loaded.`,
          familyId: model.family.id,
          versionId: model.version.id,
          revision: model.version.revision,
          status: model.version.status,
          section: input.section,
          ...page
        })
      },
      {
        name: bomArtifactName('get_super_bom_version'),
        description: 'Read one explicit, paged section of a Super BOM version. Read the summary first, then inspect features, featureBindings, nodes, or rules as needed.',
        schema: getVersionSchema,
        verboseParsingErrors: true
      }
    )

    const createFamilyTool = defineAgentTool(
      async (input: z.infer<typeof createFamilySchema>) => {
        const family = await this.superBomService.createFamily(scope, input)
        return JSON.stringify({
          message: 'Super BOM family was created.',
          familyId: family.id,
          code: family.code,
          status: family.status,
          nextAction: 'Create a draft version before writing model items.'
        })
      },
      {
        name: bomArtifactName('create_super_bom_family'),
        description: 'Create one Super BOM product family. Next call bom_create_super_bom_draft.',
        schema: createFamilySchema,
        verboseParsingErrors: true
      }
    )

    const updateFamilyTool = defineAgentTool(
      async (input: z.infer<typeof updateFamilySchema>) => {
        const family = await this.superBomService.updateFamily(scope, input.familyId, input)
        return JSON.stringify({
          message: 'Super BOM family metadata was updated.',
          familyId: family.id,
          code: family.code,
          status: family.status
        })
      },
      {
        name: bomArtifactName('update_super_bom_family'),
        description: 'Update the name and description of one existing Super BOM family.',
        schema: updateFamilySchema,
        verboseParsingErrors: true
      }
    )

    const setFamilyStatusTool = defineAgentTool(
      async (input: z.infer<typeof setFamilyStatusSchema>) => {
        const family = await this.superBomService.setFamilyStatus(scope, input.familyId, input.status)
        return JSON.stringify({
          message: `Super BOM family status is now ${family.status}.`,
          familyId: family.id,
          code: family.code,
          status: family.status
        })
      },
      {
        name: bomArtifactName('set_super_bom_family_status'),
        description: 'Activate or archive one Super BOM family without deleting its audit history.',
        schema: setFamilyStatusSchema,
        verboseParsingErrors: true
      }
    )

    const createDraftTool = defineAgentTool(
      async (input: z.infer<typeof createDraftSchema>) => {
        const model = await this.superBomService.createDraftVersion(scope, input)
        return JSON.stringify({
          message: 'Super BOM draft was created.',
          ...versionSummary(model),
          nextAction: 'Write parent nodes first, then features and options, source bindings, child nodes, and rules one item at a time.'
        })
      },
      {
        name: bomArtifactName('create_super_bom_draft'),
        description: 'Create one editable Super BOM draft, optionally cloned from a base version. All subsequent model-item writes must target this draft and run sequentially.',
        schema: createDraftSchema,
        verboseParsingErrors: true
      }
    )

    const upsertFeatureTool = defineAgentTool(
      async (input: z.infer<typeof upsertFeatureSchema>) => {
        const model = await updateDraftModel(
          this.superBomService,
          scope,
          input.versionId,
          input.expectedRevision,
          (draft) => {
            const key = normalizeModelKey(input.feature.key)
            const index = draft.features.findIndex((feature) => normalizeModelKey(feature.key) === key)
            const feature = {
              ...input.feature,
              options: index >= 0 ? draft.features[index].options : []
            }
            if (index >= 0) draft.features[index] = feature
            else draft.features.push(feature)
          }
        )
        return JSON.stringify(modelMutationResult(model, 'Super BOM feature was saved.', {
          featureKey: normalizeModelKey(input.feature.key),
          nextAction: input.feature.valueType === 'enum' || input.feature.valueType === 'multi_enum'
            ? 'Save each option with bom_upsert_super_bom_feature_option.'
            : 'Continue with source bindings, nodes, or rules.'
        }))
      },
      {
        name: bomArtifactName('upsert_super_bom_feature'),
        description: 'Create or update exactly one product Feature in a draft. This preserves existing options. For enum features, save options separately next.',
        schema: upsertFeatureSchema,
        verboseParsingErrors: true
      }
    )

    const upsertFeatureOptionTool = defineAgentTool(
      async (input: z.infer<typeof upsertFeatureOptionSchema>) => {
        const model = await updateDraftModel(
          this.superBomService,
          scope,
          input.versionId,
          input.expectedRevision,
          (draft) => {
            const featureKey = normalizeModelKey(input.featureKey)
            const feature = draft.features.find((item) => normalizeModelKey(item.key) === featureKey)
            if (!feature) throw new Error(`Super BOM feature '${input.featureKey}' was not found`)
            const optionCode = normalizeModelKey(input.option.code)
            const options = feature.options ?? []
            const index = options.findIndex((option) => normalizeModelKey(option.code) === optionCode)
            if (index >= 0) options[index] = input.option
            else options.push(input.option)
            feature.options = options
          }
        )
        return JSON.stringify(modelMutationResult(model, 'Super BOM feature option was saved.', {
          featureKey: normalizeModelKey(input.featureKey),
          optionCode: normalizeModelKey(input.option.code)
        }))
      },
      {
        name: bomArtifactName('upsert_super_bom_feature_option'),
        description: 'Create or update exactly one enum option on an existing Super BOM Feature. Call only after the Feature exists.',
        schema: upsertFeatureOptionSchema,
        verboseParsingErrors: true
      }
    )

    const upsertFeatureBindingTool = defineAgentTool(
      async (input: z.infer<typeof upsertFeatureBindingSchema>) => {
        const model = await updateDraftModel(
          this.superBomService,
          scope,
          input.versionId,
          input.expectedRevision,
          (draft) => {
            const bindings = draft.featureBindings ?? []
            const identity = bindingIdentity(input.binding)
            const index = bindings.findIndex((binding) => bindingIdentity(binding) === identity)
            if (index >= 0) bindings[index] = input.binding
            else bindings.push(input.binding)
            draft.featureBindings = bindings
          }
        )
        return JSON.stringify(modelMutationResult(model, 'Super BOM source binding was saved.', {
          featureKey: normalizeModelKey(input.binding.featureKey),
          sourceAttributeCode: normalizeModelKey(input.binding.sourceAttributeCode)
        }))
      },
      {
        name: bomArtifactName('upsert_super_bom_feature_binding'),
        description: 'Create or update exactly one declared source-to-Feature binding. The target Feature must already exist; keep all product-specific behavior in versioned configuration data.',
        schema: upsertFeatureBindingSchema,
        verboseParsingErrors: true
      }
    )

    const upsertNodeTool = defineAgentTool(
      async (input: z.infer<typeof upsertNodeSchema>) => {
        const model = await updateDraftModel(
          this.superBomService,
          scope,
          input.versionId,
          input.expectedRevision,
          (draft) => {
            const nodeKey = normalizeNodeKey(input.node.nodeKey)
            const index = draft.nodes.findIndex((node) => normalizeNodeKey(node.nodeKey) === nodeKey)
            if (index >= 0) draft.nodes[index] = input.node
            else draft.nodes.push(input.node)
          }
        )
        return JSON.stringify(modelMutationResult(model, 'Super BOM structure role was saved.', {
          nodeKey: normalizeNodeKey(input.node.nodeKey),
          nextAction: 'Continue with child roles or rules. Actual material numbers belong only to Standard PBOM data.'
        }))
      },
      {
        name: bomArtifactName('upsert_super_bom_node'),
        description: 'Create or update exactly one abstract Super BOM structure role. Save parent nodes before children. Never place an actual material number in nodeKey, description metadata, or another field as a PBOM substitute.',
        schema: upsertNodeSchema,
        verboseParsingErrors: true
      }
    )

    const upsertRuleTool = defineAgentTool(
      async (input: z.infer<typeof upsertRuleSchema>) => {
        const model = await updateDraftModel(
          this.superBomService,
          scope,
          input.versionId,
          input.expectedRevision,
          (draft) => {
            const code = normalizeModelKey(input.rule.code)
            const index = draft.rules.findIndex((rule) => normalizeModelKey(rule.code) === code)
            if (index >= 0) draft.rules[index] = input.rule
            else draft.rules.push(input.rule)
          }
        )
        return JSON.stringify(modelMutationResult(model, 'Super BOM configuration rule was saved.', {
          ruleCode: normalizeModelKey(input.rule.code),
          nextAction: 'After all items are present, call bom_validate_super_bom_version.'
        }))
      },
      {
        name: bomArtifactName('upsert_super_bom_rule'),
        description: 'Create or update exactly one configuration rule. Referenced Features, derived facts, target nodes, and replacement nodes must already be valid in the current draft.',
        schema: upsertRuleSchema,
        verboseParsingErrors: true
      }
    )

    const validateVersionTool = defineAgentTool(
      async (input: z.infer<typeof versionCommandSchema>) => {
        const current = await this.superBomService.getVersionModel(scope, input.versionId)
        assertExpectedRevision(current, input.expectedRevision)
        const model = await this.superBomService.validateVersion(scope, input.versionId)
        return JSON.stringify({
          message: 'Super BOM draft is valid and publishable.',
          ...versionSummary(model),
          nextAction: 'Review the Super BOM Library, then call bom_publish_super_bom_version when publication is intended.'
        })
      },
      {
        name: bomArtifactName('validate_super_bom_version'),
        description: 'Validate the complete Super BOM draft without publishing it. Call after all staged writes and before publication.',
        schema: versionCommandSchema,
        verboseParsingErrors: true
      }
    )

    const publishVersionTool = defineAgentTool(
      async (input: z.infer<typeof versionCommandSchema>) => {
        const current = await this.superBomService.getVersionModel(scope, input.versionId)
        assertExpectedRevision(current, input.expectedRevision)
        await this.superBomService.validateVersion(scope, input.versionId)
        const model = await this.superBomService.publishVersion(
          scope,
          input.versionId,
          current.version.revision
        )
        return JSON.stringify({
          message: 'Super BOM version was published and is now immutable for quotation use.',
          ...versionSummary(model)
        })
      },
      {
        name: bomArtifactName('publish_super_bom_version'),
        description: 'Publish one validated Super BOM draft. This retires the prior published family version and makes the new version immutable; use only after explicit user intent.',
        schema: versionCommandSchema,
        verboseParsingErrors: true
      }
    )

    const deleteDraftTool = defineAgentTool(
      async (input: z.infer<typeof versionCommandSchema>) => {
        const current = await this.superBomService.getVersionModel(scope, input.versionId)
        assertExpectedRevision(current, input.expectedRevision)
        const deleted = await this.superBomService.deleteDraftVersion(scope, input.versionId)
        return JSON.stringify({
          message: 'Super BOM draft was deleted.',
          familyId: deleted.familyId,
          versionId: deleted.versionId
        })
      },
      {
        name: bomArtifactName('delete_super_bom_draft'),
        description: 'Delete one unreferenced Super BOM draft. Published, retired, or quotation-referenced versions cannot be deleted; use only after explicit user intent.',
        schema: versionCommandSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
      tools: [
        listFamiliesTool,
        getVersionTool,
        createFamilyTool,
        createDraftTool,
        updateFamilyTool,
        setFamilyStatusTool,
        upsertFeatureTool,
        upsertFeatureOptionTool,
        upsertFeatureBindingTool,
        upsertNodeTool,
        upsertRuleTool,
        validateVersionTool,
        publishVersionTool,
        deleteDraftTool
      ],
      wrapToolCall: async (request, handler) => {
        const changeSummary = readChangeSummary(request.toolCall.args)
        if (!changeSummary || !TOOL_NAMES.has(request.toolCall.name)) return handler(request)
        const createdAt = new Date()
        debugMiddleware('tool_started', {
          tool: request.toolCall.name,
          toolCallId: request.toolCall.id,
          ...summarizeToolInput(request.toolCall.args)
        })
        await dispatchToolStepEvent(request, changeSummary, 'running', createdAt)
        try {
          const result = await handler(request)
          await dispatchToolStepEvent(request, changeSummary, 'success', createdAt)
          debugMiddleware('tool_succeeded', {
            tool: request.toolCall.name,
            toolCallId: request.toolCall.id,
            durationMs: Date.now() - createdAt.getTime()
          })
          return result
        } catch (error) {
          await dispatchToolStepEvent(
            request,
            changeSummary,
            'fail',
            createdAt,
            error instanceof Error ? error.message : String(error)
          )
          debugMiddleware('tool_failed', {
            tool: request.toolCall.name,
            toolCallId: request.toolCall.id,
            durationMs: Date.now() - createdAt.getTime(),
            errorType: error instanceof Error ? error.name : typeof error
          })
          throw error
        }
      }
    }
  }
}

async function updateDraftModel(
  service: SuperBomService,
  scope: QuickQuotationScope,
  versionId: string,
  expectedRevision: number | undefined,
  update: (draft: SuperBomVersionModelInput) => void
) {
  const current = await service.getVersionModel(scope, versionId)
  assertExpectedRevision(current, expectedRevision)
  const draft = toModelInput(current)
  update(draft)
  draft.expectedRevision = current.version.revision
  return service.replaceVersionModel(scope, versionId, draft)
}

function toModelInput(model: SuperBomVersionModelDto): SuperBomVersionModelInput {
  return {
    features: model.features.map((feature) => ({
      key: feature.key,
      name: feature.name,
      description: feature.description,
      valueType: feature.valueType,
      required: feature.required,
      matchPolicy: { ...feature.matchPolicy },
      position: feature.position,
      options: feature.options.map((option) => ({
        code: option.code,
        label: option.label,
        value: cloneFactValue(option.value),
        position: option.position,
        active: option.active
      }))
    })),
    featureBindings: model.featureBindings.map((binding) => ({
      featureKey: binding.featureKey,
      sourceKind: binding.sourceKind,
      sourceCategoryCode: binding.sourceCategoryCode,
      sourceAttributeCode: binding.sourceAttributeCode,
      priority: binding.priority,
      confirmationPolicy: binding.confirmationPolicy,
      active: binding.active
    })),
    nodes: model.nodes.map((node) => ({
      nodeKey: node.nodeKey,
      parentNodeKey: node.parentNodeKey,
      nodeType: node.nodeType,
      description: node.description,
      specification: node.specification,
      quantity: node.quantity,
      unit: node.unit,
      baseIncluded: node.baseIncluded,
      position: node.position,
      metadata: node.metadata ? { ...node.metadata } : undefined
    })),
    rules: model.rules.map((rule) => ({
      code: rule.code,
      name: rule.name,
      priority: rule.priority,
      targetNodeKey: rule.targetNodeKey,
      action: rule.action,
      condition: cloneCondition(rule.condition),
      payload: rule.payload ? {
        ...rule.payload,
        derivedFacts: rule.payload.derivedFacts?.map((fact) => ({
          key: fact.key,
          value: cloneFactValue(fact.value)
        }))
      } : undefined,
      active: rule.active,
      explanation: rule.explanation
    }))
  }
}

function cloneFactValue(value: QuickQuotationFactValue): QuickQuotationFactValue {
  return Array.isArray(value) ? [...value] : value
}

function cloneCondition(condition: SuperBomRuleCondition): SuperBomRuleCondition {
  if ('factKey' in condition) {
    return {
      ...condition,
      value: condition.value === undefined ? undefined : cloneFactValue(condition.value)
    }
  }
  return {
    all: condition.all?.map(cloneCondition),
    any: condition.any?.map(cloneCondition),
    not: condition.not ? cloneCondition(condition.not) : undefined
  }
}

function assertExpectedRevision(model: SuperBomVersionModelDto, expectedRevision?: number) {
  if (expectedRevision !== undefined && expectedRevision !== model.version.revision) {
    throw new Error(`Super BOM version revision conflict: expected ${expectedRevision}, current ${model.version.revision}`)
  }
}

function versionSummary(model: SuperBomVersionModelDto) {
  return {
    familyId: model.family.id,
    familyCode: model.family.code,
    versionId: model.version.id,
    version: model.version.version,
    revision: model.version.revision,
    status: model.version.status,
    featureCount: model.features.length,
    bindingCount: model.featureBindings.length,
    nodeCount: model.nodes.length,
    ruleCount: model.rules.length
  }
}

function modelMutationResult(
  model: SuperBomVersionModelDto,
  message: string,
  detail: { [key: string]: string | undefined }
) {
  return {
    message,
    ...versionSummary(model),
    ...Object.fromEntries(Object.entries(detail).filter((entry): entry is [string, string] => Boolean(entry[1])))
  }
}

function paginate<T>(items: T[], page: number, pageSize: number) {
  const start = (page - 1) * pageSize
  return {
    items: items.slice(start, start + pageSize),
    total: items.length,
    page,
    pageSize
  }
}

function normalizeSearch(value?: string) {
  const normalized = value?.trim().toLocaleLowerCase()
  return normalized || undefined
}

function normalizeModelKey(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
}

function normalizeNodeKey(value: string) {
  return value.trim().replace(/\s+/g, '_')
}

function bindingIdentity(binding: {
  sourceKind: string
  sourceCategoryCode?: string
  sourceAttributeCode: string
}) {
  return [
    binding.sourceKind,
    normalizeModelKey(binding.sourceCategoryCode ?? ''),
    normalizeModelKey(binding.sourceAttributeCode)
  ].join(':')
}

type ToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type ToolStepStatus = 'running' | 'success' | 'fail'
type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
type JsonObject = { [key: string]: JsonValue }

function readChangeSummary(args: ToolCallRequest['toolCall']['args']) {
  const object = readJsonObject(args)
  const value = object?.['changeSummary']
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

async function dispatchToolStepEvent(
  request: ToolCallRequest,
  changeSummary: string,
  status: ToolStepStatus,
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  const payload = {
    id: typeof toolCall.id === 'string' && toolCall.id.trim() ? toolCall.id.trim() : `${toolCall.name}:${createdAt.getTime()}`,
    tool_call_id: toolCall.id,
    category: 'Tool',
    type: ChatMessageStepCategory.Program,
    toolset: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
    tool: toolCall.name,
    title: changeSummary,
    message: changeSummary,
    status,
    created_date: createdAt,
    input: summarizeToolInput(toolCall.args),
    ...(status === 'running' ? { end_date: null } : { end_date: new Date() }),
    ...(error ? { error } : {})
  }
  try {
    await dispatchCustomEvent(ChatMessageEventTypeEnum.ON_TOOL_MESSAGE, payload)
  } catch {
    // Tool-message publication is observational and must not fail the Super BOM mutation.
  }
}

function summarizeToolInput(args: ToolCallRequest['toolCall']['args']) {
  const object = readJsonObject(args)
  if (!object) return undefined
  const feature = readJsonObject(object['feature'])
  const option = readJsonObject(object['option'])
  const binding = readJsonObject(object['binding'])
  const node = readJsonObject(object['node'])
  const rule = readJsonObject(object['rule'])
  return compactObject({
    familyId: readString(object['familyId']),
    versionId: readString(object['versionId']),
    featureKey: readString(feature?.['key']) ?? readString(object['featureKey']),
    optionCode: readString(option?.['code']),
    sourceAttributeCode: readString(binding?.['sourceAttributeCode']),
    nodeKey: readString(node?.['nodeKey']),
    ruleCode: readString(rule?.['code']),
    changeSummary: readString(object['changeSummary'])
  })
}

function compactObject(object: { [key: string]: string | undefined }) {
  return Object.fromEntries(Object.entries(object).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

function debugMiddleware(
  event: string,
  data: { [key: string]: string | number | boolean | undefined }
) {
  if (process.env[SUPER_BOM_DEBUG_ENV_KEY] !== '1') return
  const summary = Object.fromEntries(
    Object.entries(data).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
  )
  console.debug(`[bom-super-bom-library] ${event}`, summary)
}

function readJsonObject(value: ToolCallRequest['toolCall']['args'] | JsonValue | undefined): JsonObject | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as JsonObject
}

function readString(value: JsonValue | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function scopeFromContext(context: IAgentMiddlewareContext): QuickQuotationScope {
  const organizationId = context.organizationId === undefined
    ? RequestContext.getOrganizationId()
    : context.organizationId
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId: organizationId ?? undefined
  }
}
