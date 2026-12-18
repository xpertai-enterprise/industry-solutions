import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch'
import { Injectable, Optional } from '@nestjs/common'
import { ChatMessageEventTypeEnum, ChatMessageStepCategory, TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  PromiseOrValue,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import { BomMaterialItemService } from './bom-material-item.service'
import { PbomUnderstandingService } from './pbom-understanding.service'
import {
  BOM_ICON,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_TOOL_NAMES,
  bomArtifactName
} from './constants'
import { defineAgentTool } from './define-agent-tool'
import type { BomDocumentScope, BomKnowledgebaseIndexInput } from './types'

const changeSummarySchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .describe('Short user-facing summary of this change. It is shown as the running/success/failure step title.')

const bindImportedBomToSuperBomVersionSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  superBomVersionId: z.string().trim().min(1).describe('Exact id of one published Super BOM version.'),
  allowRebind: z
    .boolean()
    .optional()
    .describe('Set true only after the user explicitly confirms replacing a different existing version binding.'),
  changeSummary: changeSummarySchema
})

const importedBomProfileFieldSchema = z.enum([
  'model',
  'frameSize',
  'powerKw',
  'poles',
  'voltage',
  'frequency',
  'insulationClass',
  'explosionProofGrade',
  'coolingMethod',
  'environment',
  'protectionGrade',
  'mountingMode',
  'rotationDirection',
  'terminalBoxInletMode',
  'terminalBoxPosition'
])

const productProfileBasicAttributeSchema = z.object({
  key: z.string().trim().min(1).max(160).describe('Stable enterprise feature key.'),
  label: z.string().trim().max(200).optional().describe('Human-readable label.'),
  value: z.string().trim().min(1).max(4000).describe('Extracted value.'),
  normalizedValue: z.string().trim().max(4000).optional().describe('Normalized value used for matching.'),
  unit: z.string().trim().max(80).optional().describe('Unit, when applicable.'),
  category: z.string().trim().max(160).optional().describe('Enterprise-defined attribute category.'),
  source: z.string().trim().max(80).optional().describe('Evidence source kind, such as root_name or bom_row.'),
  status: z.enum(['pending', 'confirmed', 'missing', 'derived']).optional().describe('Attribute review status.'),
  description: z.string().trim().max(1000).optional().describe('Short explanation of the attribute.'),
  evidenceText: z.string().trim().max(2000).optional().describe('Evidence snippet from the PBOM.'),
  confidence: z.number().min(0).max(1).optional().describe('Confidence between 0 and 1.')
})

const productProfileComponentRowSchema = z.object({
  sourceItemId: z.string().trim().min(1).describe('Imported PBOM row id. This is the stable row identity.'),
  roleKey: z.string().trim().min(1).max(160).describe('Stable Super BOM/PBOM structure role key.'),
  roleCardinality: z.enum(['single', 'repeatable']).describe('Whether the role maps to one or multiple PBOM rows.'),
  itemNumber: z.string().trim().max(255).optional().describe('Imported PBOM material number.'),
  partDescription: z.string().trim().max(2000).optional().describe('Part or material description.'),
  materialRole: z.string().trim().max(500).optional().describe('Material role in the assembly.'),
  assemblyNode: z.string().trim().max(500).optional().describe('Assembly node name.'),
  parentNode: z.string().trim().max(500).optional().describe('Parent assembly or node name.'),
  levelPath: z.string().trim().max(500).optional().describe('BOM hierarchy path.'),
  quantity: z.string().trim().max(100).optional().describe('Quantity.'),
  unit: z.string().trim().max(80).optional().describe('Unit.'),
  materialFeatures: z.string().trim().max(2000).optional().describe('Compact feature summary for this row.'),
  evidenceText: z.string().trim().max(2000).optional().describe('Evidence snippet from the source row.'),
  confidence: z.number().min(0).max(1).optional().describe('Confidence between 0 and 1.')
})

const productProfileComponentFactSchema = z.object({
  key: z.string().trim().min(1).max(160).describe('Comparable enterprise-defined component fact key.'),
  value: z.string().trim().min(1).max(4000).describe('Comparable component fact value.'),
  normalizedValue: z.string().trim().max(4000).optional().describe('Normalized value used for matching.'),
  sourceItemId: z.string().trim().optional().describe('Imported PBOM row id when available.'),
  itemNumber: z.string().trim().max(255).optional().describe('Imported PBOM material number.'),
  componentSystem: z.string().trim().max(500).optional().describe('Enterprise-defined component system.'),
  assemblyNode: z.string().trim().max(500).optional().describe('Assembly node name.'),
  materialRole: z.string().trim().max(500).optional().describe('Material role.'),
  evidenceText: z.string().trim().max(2000).optional().describe('Evidence snippet from the source row.'),
  confidence: z.number().min(0).max(1).optional().describe('Confidence between 0 and 1.')
})

const updateImportedBomProfileSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  summary: z.string().trim().min(1).max(2000).describe('Short overview of this PBOM product profile.'),
  protocolFeatures: z.array(z.string().trim().min(1).max(500)).max(100).optional(),
  basicProfileText: z.string().trim().max(50_000).optional(),
  relationProfileText: z.string().trim().max(50_000).optional(),
  tableProfileText: z.string().trim().max(100_000).optional(),
  confidence: z.number().min(0).max(1).optional(),
  evidence: z.array(z.string().trim().min(1).max(2000)).max(50).optional(),
  modelName: z.string().trim().max(200).optional(),
  modelRationale: z.string().trim().max(4000).optional(),
  changeSummary: changeSummarySchema
})

const upsertImportedBomProfileFieldSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  field: importedBomProfileFieldSchema.describe('One legacy root-level matching field.'),
  value: z.string().trim().min(1).max(4000).describe('Field value.'),
  changeSummary: changeSummarySchema
})

const upsertImportedBomProfileBasicAttributeSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  attribute: productProfileBasicAttributeSchema.describe('Exactly one basic matching attribute.'),
  changeSummary: changeSummarySchema
})

const upsertImportedBomProfileComponentRowSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  row: productProfileComponentRowSchema.describe('Exactly one PBOM row-to-role mapping.'),
  changeSummary: changeSummarySchema
})

const upsertImportedBomProfileComponentFactSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  fact: productProfileComponentFactSchema.describe('Exactly one comparable component fact.'),
  changeSummary: changeSummarySchema
})

const finalizeImportedBomProfileSchema = z.object({
  rootId: z.string().trim().min(1).describe('Imported Standard PBOM root id.'),
  confidence: z.number().min(0).max(1).optional(),
  evidence: z.array(z.string().trim().min(1).max(2000)).max(50).optional(),
  modelName: z.string().trim().max(200).optional(),
  modelRationale: z.string().trim().max(4000).optional(),
  changeSummary: changeSummarySchema
})

const indexImportedBomsSchema = z.object({
  knowledgebaseId: z.string().trim().optional().describe('Target platform knowledgebase id.'),
  rootIds: z.array(z.string().trim().min(1)).max(500).optional().describe('Optional Standard PBOM root ids to index.'),
  limit: z.number().int().min(1).max(500).optional().describe('Maximum number of Standard PBOM roots to index.'),
  indexVersion: z.literal(2).optional().describe('Index version. Version 2 writes one canonical root chunk per PBOM tree.'),
  chunkMode: z.literal('root').optional().describe('Only root mode is supported.'),
  changeSummary: changeSummarySchema
})

const PBOM_TOOL_NAMES = new Set<string>(BOM_PBOM_LIBRARY_TOOL_NAMES)

/**
 * Owns the governed Standard PBOM library capability as one closed contract:
 * its Workbench view plus staged Agent tools that mutate or index Standard PBOM assets.
 */
@Injectable()
@AgentMiddlewareStrategy(BOM_PBOM_LIBRARY_MIDDLEWARE_NAME)
export class BomPbomLibraryMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly materialItemService: BomMaterialItemService,
    private readonly matcherService: BomContractProductMatcherService,
    @Optional()
    private readonly pbomUnderstandingService?: PbomUnderstandingService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
    label: {
      en_US: 'Standard PBOM Library',
      zh_Hans: '标准 PBOM 库'
    },
    description: {
      en_US: 'Adds the Standard PBOM Workbench and staged tools for PBOM product-profile maintenance and knowledgebase indexing.',
      zh_Hans: '提供标准 PBOM 库工作台，以及分阶段产品画像维护和知识库索引工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_PBOM_LIBRARY_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const bindImportedBomToSuperBomVersionTool = defineAgentTool(
      async (input: z.infer<typeof bindImportedBomToSuperBomVersionSchema>) => {
        const { understanding } = await this.materialItemService.bindProfileUnderstandingTarget(scope, {
          rootId: input.rootId,
          superBomVersionId: input.superBomVersionId,
          allowRebind: input.allowRebind
        })
        const validation = understanding.validation
        return JSON.stringify({
          rootId: understanding.profile.rootId,
          productProfileId: understanding.profile.id,
          superBomVersionId: understanding.contract.target.versionId,
          mappingComplete: validation.complete,
          missingFeatureKeys: validation.missingFeatureKeys,
          missingRoleKeys: validation.missingRoleKeys,
          nextAction:
            'Update the profile overview, fill only evidenced missing features and roles, then finalize the profile.'
        })
      },
      {
        name: bomArtifactName('bind_imported_bom_to_super_bom_version'),
        description:
          'Stage 0: bind one imported Standard PBOM root to one exact published Super BOM version before writing contract features, role mappings, or finalizing. Read the published version first. Never write superBomVersion or superBomVersionId as profile attributes. Changing an existing different binding requires explicit user confirmation and allowRebind=true.',
        schema: bindImportedBomToSuperBomVersionSchema,
        verboseParsingErrors: true
      }
    )

    const updateImportedBomProfileTool = defineAgentTool(
      async (input: z.infer<typeof updateImportedBomProfileSchema>) => {
        const root = await this.materialItemService.updateImportedBomProfile(scope, {
          rootId: input.rootId,
          productProfile: {
            summary: input.summary,
            protocolFeatures: input.protocolFeatures,
            basicProfileText: input.basicProfileText,
            relationProfileText: input.relationProfileText,
            tableProfileText: input.tableProfileText,
            confidence: input.confidence,
            evidence: input.evidence,
            modelName: input.modelName,
            modelRationale: input.modelRationale
          },
          writeMode: 'merge',
          finalize: false
        })
        return JSON.stringify(profileMutationResult(root, {
          message: 'Standard PBOM profile overview was saved as a staged update.',
          nextAction: 'Write fields, basic attributes, role mappings, and component facts one item at a time; then finalize the profile.'
        }))
      },
      {
        name: bomArtifactName('update_imported_bom_profile'),
        description:
          'Stage 1: initialize or update only the overview of one imported Standard PBOM product profile. Do not send attribute or component arrays here. Next write one field/attribute/row/fact per tool call, then call bom_finalize_imported_bom_profile.',
        schema: updateImportedBomProfileSchema,
        verboseParsingErrors: true
      }
    )

    const upsertImportedBomProfileFieldTool = defineAgentTool(
      async (input: z.infer<typeof upsertImportedBomProfileFieldSchema>) => {
        const root = await this.materialItemService.upsertImportedBomProfileField(scope, input)
        return JSON.stringify(profileMutationResult(root, {
          message: 'One Standard PBOM root-level matching field was saved.',
          field: input.field,
          value: input.value,
          nextAction: 'Continue with the next field or basic attribute, then finalize the profile.'
        }))
      },
      {
        name: bomArtifactName('upsert_imported_bom_profile_field'),
        description:
          'Stage 2a: save exactly one legacy root-level PBOM matching field. Repeat sequentially only for fields supported by evidence.',
        schema: upsertImportedBomProfileFieldSchema,
        verboseParsingErrors: true
      }
    )

    const upsertImportedBomProfileBasicAttributeTool = defineAgentTool(
      async (input: z.infer<typeof upsertImportedBomProfileBasicAttributeSchema>) => {
        const agentAttribute = {
          ...input.attribute,
          source: 'agent',
          status: 'pending' as const
        }
        const attribute = this.pbomUnderstandingService
          ? await this.pbomUnderstandingService.normalizeAttributeForBoundContract(scope, input.rootId, agentAttribute)
          : agentAttribute
        const root = await this.materialItemService.upsertImportedBomProfileBasicAttribute(scope, {
          ...input,
          attribute
        })
        await this.pbomUnderstandingService?.validateAndPersist(scope, input.rootId)
        return JSON.stringify(profileMutationResult(root, {
          message: 'One Standard PBOM basic matching attribute was saved.',
          attributeKey: input.attribute.key,
          nextAction: 'Continue one attribute per call, then write role mappings and finalize the profile.'
        }))
      },
      {
        name: bomArtifactName('upsert_imported_bom_profile_basic_attribute'),
        description:
          'Stage 2b: save exactly one enterprise-defined PBOM basic attribute with value and evidence. When a value is semantically inferred from an item number, product code, name, description, or multiple BOM rows rather than an explicit key=value annotation, use source=agent, status=pending, calibrated confidence, and exact row/field evidence. The same key updates the existing attribute.',
        schema: upsertImportedBomProfileBasicAttributeSchema,
        verboseParsingErrors: true
      }
    )

    const upsertImportedBomProfileComponentRowTool = defineAgentTool(
      async (input: z.infer<typeof upsertImportedBomProfileComponentRowSchema>) => {
        const row = this.pbomUnderstandingService
          ? await this.pbomUnderstandingService.normalizeRoleForBoundContract(scope, input.rootId, input.row)
          : input.row
        const root = await this.materialItemService.upsertImportedBomProfileComponentRow(scope, {
          ...input,
          row
        })
        await this.pbomUnderstandingService?.validateAndPersist(scope, input.rootId)
        return JSON.stringify(profileMutationResult(root, {
          message: 'One Standard PBOM row-to-role mapping was saved.',
          sourceItemId: input.row.sourceItemId,
          roleKey: input.row.roleKey,
          nextAction: 'Continue one PBOM row per call, then finalize the profile.'
        }))
      },
      {
        name: bomArtifactName('upsert_imported_bom_profile_component_row'),
        description:
          'Stage 3: map exactly one imported PBOM row to one stable Super BOM roleKey. sourceItemId, roleKey, and roleCardinality are required. The same sourceItemId updates the mapping.',
        schema: upsertImportedBomProfileComponentRowSchema,
        verboseParsingErrors: true
      }
    )

    const upsertImportedBomProfileComponentFactTool = defineAgentTool(
      async (input: z.infer<typeof upsertImportedBomProfileComponentFactSchema>) => {
        const root = await this.materialItemService.upsertImportedBomProfileComponentFact(scope, input)
        return JSON.stringify(profileMutationResult(root, {
          message: 'One Standard PBOM component fact was saved.',
          factKey: input.fact.key,
          nextAction: 'Continue one component fact per call, then finalize the profile.'
        }))
      },
      {
        name: bomArtifactName('upsert_imported_bom_profile_component_fact'),
        description:
          'Stage 4: save exactly one comparable, enterprise-defined component fact with evidence. Repeat sequentially, then finalize the profile.',
        schema: upsertImportedBomProfileComponentFactSchema,
        verboseParsingErrors: true
      }
    )

    const finalizeImportedBomProfileTool = defineAgentTool(
      async (input: z.infer<typeof finalizeImportedBomProfileSchema>) => {
        await this.pbomUnderstandingService?.validateAndPersist(scope, input.rootId, true)
        const root = await this.materialItemService.updateImportedBomProfile(scope, {
          rootId: input.rootId,
          productProfile: {
            confidence: input.confidence,
            evidence: input.evidence,
            modelName: input.modelName,
            modelRationale: input.modelRationale
          },
          writeMode: 'merge',
          finalize: true
        })
        return JSON.stringify(profileMutationResult(root, {
          message: 'Standard PBOM product profile was finalized.',
          nextAction: 'Review the Product Profile and Super BOM Relationship tabs before using this PBOM for matching.'
        }))
      },
      {
        name: bomArtifactName('finalize_imported_bom_profile'),
        description:
          'Final stage: mark the staged Standard PBOM profile complete after all evidenced fields, attributes, role mappings, and facts have been written.',
        schema: finalizeImportedBomProfileSchema,
        verboseParsingErrors: true
      }
    )

    const indexImportedBomsTool = defineAgentTool(
      async (input: z.infer<typeof indexImportedBomsSchema>, config: unknown) => {
        const runtimeContext = readRuntimeContext(config)
        const payload: BomKnowledgebaseIndexInput = {
          knowledgebaseId: input.knowledgebaseId,
          rootIds: input.rootIds,
          limit: input.limit,
          indexVersion: input.indexVersion,
          chunkMode: input.chunkMode
        }
        const result = await this.matcherService.indexImportedBomsToKnowledgebase(payload, scope, {
          knowledgebase,
          xpertId: context.xpertId,
          agentKey: context.agentKey,
          knowledgebaseIds: context.knowledgebaseIds ?? [],
          executionId: runtimeContext.executionId,
          threadId: runtimeContext.threadId
        })
        return JSON.stringify({
          message: 'Standard PBOM roots were indexed into the selected knowledgebase.',
          ...result
        })
      },
      {
        name: bomArtifactName('index_imported_boms_to_knowledgebase'),
        description:
          'Materialize Standard PBOM roots into a selected platform knowledgebase for vector, hybrid, or GraphRAG recall.',
        schema: indexImportedBomsSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
      tools: [
        bindImportedBomToSuperBomVersionTool,
        updateImportedBomProfileTool,
        upsertImportedBomProfileFieldTool,
        upsertImportedBomProfileBasicAttributeTool,
        upsertImportedBomProfileComponentRowTool,
        upsertImportedBomProfileComponentFactTool,
        finalizeImportedBomProfileTool,
        indexImportedBomsTool
      ],
      wrapToolCall: async (request, handler) => {
        const changeSummary = readChangeSummary(request.toolCall.args)
        if (!changeSummary || !PBOM_TOOL_NAMES.has(request.toolCall.name)) {
          return handler(request)
        }

        const createdAt = new Date()
        await dispatchPbomToolStepEvent(request, changeSummary, 'running', createdAt)
        try {
          const result = await handler(request)
          await dispatchPbomToolStepEvent(request, changeSummary, 'success', createdAt)
          return result
        } catch (error) {
          await dispatchPbomToolStepEvent(
            request,
            changeSummary,
            'fail',
            createdAt,
            error instanceof Error ? error.message : String(error)
          )
          throw error
        }
      }
    }
  }
}

type ImportedProfileWriteResult = Awaited<ReturnType<BomMaterialItemService['updateImportedBomProfile']>>
type ProfileMutationDetails = {
  message: string
  nextAction: string
  field?: string
  value?: string
  attributeKey?: string
  sourceItemId?: string
  roleKey?: string
  factKey?: string
}

function profileMutationResult(root: ImportedProfileWriteResult, details: ProfileMutationDetails) {
  const profile = root.productProfile
  return {
    ...details,
    rootId: root.id,
    itemNumber: root.itemNumber,
    understandingStatus: root.aiProfile?.status,
    productProfileId: profile?.id,
    productProfileStatus: profile?.status,
    profileVersion: profile?.profileVersion,
    basicAttributeCount: profile?.basicAttributes?.length ?? 0,
    componentRowCount: profile?.componentRows?.length ?? 0,
    componentFactCount: profile?.componentFacts?.length ?? 0,
    superBomVersionId: profile?.superBomVersionId,
    mappingValidation: profile?.mappingValidation
  }
}

type PbomToolCallRequest = Parameters<NonNullable<AgentMiddleware['wrapToolCall']>>[0]
type PbomToolStepStatus = 'running' | 'success' | 'fail'
type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
type JsonObject = { [key: string]: JsonValue }

function readChangeSummary(args: PbomToolCallRequest['toolCall']['args']) {
  const object = readJsonObject(args)
  const value = object?.['changeSummary']
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

async function dispatchPbomToolStepEvent(
  request: PbomToolCallRequest,
  changeSummary: string,
  status: PbomToolStepStatus,
  createdAt: Date,
  error?: string
) {
  const toolCall = request.toolCall
  const payload = {
    id: typeof toolCall.id === 'string' && toolCall.id.trim() ? toolCall.id.trim() : `${toolCall.name}:${createdAt.getTime()}`,
    tool_call_id: toolCall.id,
    category: 'Tool',
    type: ChatMessageStepCategory.Program,
    toolset: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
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
    // Tool-message publication is observational and must not fail the PBOM mutation.
  }
}

function summarizeToolInput(args: PbomToolCallRequest['toolCall']['args']) {
  const object = readJsonObject(args)
  if (!object) {
    return undefined
  }
  const attribute = readJsonObject(object['attribute'])
  const row = readJsonObject(object['row'])
  const fact = readJsonObject(object['fact'])
  return compactObject({
    rootId: readString(object['rootId']),
    superBomVersionId: readString(object['superBomVersionId']),
    allowRebind: readBoolean(object['allowRebind']),
    knowledgebaseId: readString(object['knowledgebaseId']),
    field: readString(object['field']),
    attributeKey: readString(attribute?.['key']),
    sourceItemId: readString(row?.['sourceItemId']) ?? readString(fact?.['sourceItemId']),
    roleKey: readString(row?.['roleKey']),
    factKey: readString(fact?.['key']),
    changeSummary: readString(object['changeSummary'])
  })
}

function compactObject(object: { [key: string]: string | boolean | undefined }) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== ''))
}

function readJsonObject(value: PbomToolCallRequest['toolCall']['args'] | JsonValue | undefined): JsonObject | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  return value as JsonObject
}

function readString(value: JsonValue | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readBoolean(value: JsonValue | undefined) {
  return typeof value === 'boolean' ? value : undefined
}

function scopeFromContext(context: IAgentMiddlewareContext): BomDocumentScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId(),
    userId: context.userId,
    organizationId: context.organizationId === undefined ? RequestContext.getOrganizationId() : context.organizationId,
    assistantId: context.xpertId,
    conversationId: context.conversationId
  }
}

function readRuntimeContext(config: unknown) {
  if (!config || typeof config !== 'object' || !('configurable' in config)) {
    return {}
  }
  const configurable = (config as { configurable?: { [key: string]: unknown } }).configurable
  if (!configurable) {
    return {}
  }
  return {
    executionId: typeof configurable['executionId'] === 'string' ? configurable['executionId'] : undefined,
    threadId: typeof configurable['thread_id'] === 'string' ? configurable['thread_id'] : undefined
  }
}
