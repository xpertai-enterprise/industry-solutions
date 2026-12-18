import { Injectable } from '@nestjs/common'
import { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  PromiseOrValue,
  RequestContext
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { defineAgentTool } from './define-agent-tool'
import {
  BOM_ICON,
  BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
  BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_USE_FEATURE,
  BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
  bomArtifactName
} from './constants'
import { BomMaterialItemService } from './bom-material-item.service'
import type {
  BomDocumentScope,
  GetBomProductProfileContextInput,
  UpdateBomProductProfileTextFieldInput,
  UpsertManualBomProductProfileInput
} from './types'

const productProfileTextFieldSchema = z.enum([
  'basicProfileText',
  'relationProfileText',
  'tableProfileText'
])

const productProfileStatusSchema = z.enum(['pending', 'confirmed', 'active', 'archived', 'failed'])

const upsertManualProductProfileSchema = z.object({
  profileId: z.string().optional().describe('Existing BomProductProfile id to update.'),
  profileKey: z
    .string()
    .optional()
    .describe('Stable business key for the manual product profile, such as motor:YBX4-355M2-10:132kW.'),
  title: z.string().optional().describe('Human-readable title for the manual product profile.'),
  rootId: z.string().optional().describe('Optional imported BOM root id when the manual profile is tied to a BOM root.'),
  itemNumber: z.string().optional().describe('Optional finished-product or root material number.'),
  version: z.string().optional().describe('Optional product or profile version.'),
  productCode: z.string().optional().describe('Optional product code used to select the profile later.'),
  basicProfileText: z
    .string()
    .optional()
    .describe('Manual long text for 基本技术属性画像.'),
  relationProfileText: z
    .string()
    .optional()
    .describe('Manual long text for BOM组件层级关系画像.'),
  tableProfileText: z
    .string()
    .optional()
    .describe('Manual long text for BOM组件层级表格画像.'),
  summary: z.string().optional().describe('Optional short summary; when omitted the service derives one.'),
  status: productProfileStatusSchema.optional().describe('Profile status. Defaults to active for manual profiles.'),
  sourceNote: z.string().optional().describe('Optional note describing who maintained the manual profile or where it came from.')
})

const updateProductProfileTextFieldSchema = z.object({
  profileId: z.string().min(1).describe('Existing BomProductProfile primary key id to update.'),
  field: productProfileTextFieldSchema.describe('One split long-text field to update.'),
  value: z.string().describe('New value for this one long-text profile field.'),
  summary: z.string().optional().describe('Optional replacement summary. When omitted, the service derives one.'),
  status: productProfileStatusSchema.optional().describe('Optional replacement profile status.'),
  sourceNote: z.string().optional().describe('Optional audit note for this field update.')
})

const getProductProfileContextSchema = z.object({
  profileId: z.string().optional().describe('Read one specific BomProductProfile by id.'),
  profileKey: z.string().optional().describe('Read profiles with this stable profile key.'),
  productCode: z.string().optional().describe('Filter by product code.'),
  itemNumber: z.string().optional().describe('Filter by finished-product or root material number.'),
  version: z.string().optional().describe('Filter by product/profile version.'),
  query: z
    .string()
    .optional()
    .describe('Optional fuzzy query, such as model, frame size, power, voltage, or other product terms.'),
  statuses: z
    .array(productProfileStatusSchema)
    .optional()
    .describe('Statuses to read. Defaults to active and confirmed unless profileId is supplied.'),
  includeImported: z
    .boolean()
    .optional()
    .describe('When true, include imported_bom profiles as fallback; default reads manual profiles only.'),
  limit: z.number().int().min(1).max(20).optional().describe('Maximum profiles to return. Defaults to 5.')
})

@Injectable()
@AgentMiddlewareStrategy(BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME)
export class BomProductProfileAdminMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly materialItemService: BomMaterialItemService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Product Profile Admin',
      zh_Hans: 'BOM 产品画像管理'
    },
    description: {
      en_US: 'Adds admin tools for creating and updating reusable BOM product profiles.',
      zh_Hans: '提供创建和更新可复用 BOM 产品画像的管理工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_PRODUCT_PROFILE_ADMIN_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)

    const upsertManualProductProfileTool = defineAgentTool(
      async (input: z.infer<typeof upsertManualProductProfileSchema>) => {
        const payload: UpsertManualBomProductProfileInput = {
          profileId: getOptionalString(input.profileId),
          profileKey: getOptionalString(input.profileKey),
          title: getOptionalString(input.title),
          rootId: getOptionalString(input.rootId),
          itemNumber: getOptionalString(input.itemNumber),
          version: getOptionalString(input.version),
          productCode: getOptionalString(input.productCode),
          basicProfileText: getOptionalString(input.basicProfileText),
          relationProfileText: getOptionalString(input.relationProfileText),
          tableProfileText: getOptionalString(input.tableProfileText),
          summary: getOptionalString(input.summary),
          status: input.status,
          sourceNote: getOptionalString(input.sourceNote)
        }
        const profile = await this.materialItemService.upsertManualProductProfile(scope, payload)
        return JSON.stringify({
          message:
            'Manual BOM product profile text was saved as BomProductProfile with profileSource=manual. Use bom_get_product_profile_context to read it before parsing contracts or technical agreements.',
          productProfileId: profile.id,
          profileKey: profile.profileKey,
          title: profile.title,
          profileSource: profile.profileSource,
          status: profile.status,
          productCode: profile.productCode,
          itemNumber: profile.itemNumber,
          version: profile.version,
          profileVersion: profile.profileVersion,
          basicProfileTextLength: profile.basicProfileText?.length ?? 0,
          relationProfileTextLength: profile.relationProfileText?.length ?? 0,
          tableProfileTextLength: profile.tableProfileText?.length ?? 0,
          summary: profile.summary
        })
      },
      {
        name: bomArtifactName('upsert_manual_product_profile'),
        description:
          'Create or update a manual BomProductProfile with split long-text fields. Use this for short enough payloads; for very long values, first create the profile and then update each split field with bom_update_product_profile_text_field.',
        schema: upsertManualProductProfileSchema,
        verboseParsingErrors: true
      }
    )

    const updateProductProfileTextFieldTool = defineAgentTool(
      async (input: z.infer<typeof updateProductProfileTextFieldSchema>) => {
        const payload: UpdateBomProductProfileTextFieldInput = {
          profileId: input.profileId,
          field: input.field,
          value: input.value,
          summary: getOptionalString(input.summary),
          status: input.status,
          sourceNote: getOptionalString(input.sourceNote)
        }
        const profile = await this.materialItemService.updateProductProfileTextField(scope, payload)
        return JSON.stringify({
          message:
            'One BOM product profile text field was updated by primary key. Use this tool repeatedly for the other long profile fields when needed.',
          productProfileId: profile.id,
          field: input.field,
          fieldTextLength: profile[input.field]?.length ?? 0,
          profileKey: profile.profileKey,
          title: profile.title,
          profileSource: profile.profileSource,
          status: profile.status,
          profileVersion: profile.profileVersion,
          summary: profile.summary
        })
      },
      {
        name: bomArtifactName('update_product_profile_text_field'),
        description:
          'Update exactly one long text field on an existing BomProductProfile by primary key. Use this when the three split profile fields are too long to emit in one tool call. Call once per field for basicProfileText, relationProfileText, or tableProfileText.',
        schema: updateProductProfileTextFieldSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
      tools: [upsertManualProductProfileTool, updateProductProfileTextFieldTool]
    }
  }
}

@Injectable()
@AgentMiddlewareStrategy(BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME)
export class BomProductProfileUseMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly materialItemService: BomMaterialItemService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Product Profile Use',
      zh_Hans: 'BOM 产品画像使用'
    },
    description: {
      en_US: 'Adds read tools for loading reusable BOM product profiles as Assistant context.',
      zh_Hans: '提供读取可复用 BOM 产品画像作为 Assistant 上下文的工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_PRODUCT_PROFILE_USE_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)

    const getProductProfileContextTool = defineAgentTool(
      async (input: z.infer<typeof getProductProfileContextSchema>) => {
        const payload: GetBomProductProfileContextInput = {
          profileId: getOptionalString(input.profileId),
          profileKey: getOptionalString(input.profileKey),
          productCode: getOptionalString(input.productCode),
          itemNumber: getOptionalString(input.itemNumber),
          version: getOptionalString(input.version),
          query: getOptionalString(input.query),
          statuses: input.statuses,
          includeImported: input.includeImported,
          limit: input.limit
        }
        const result = await this.materialItemService.getProductProfileContext(scope, payload)
        return JSON.stringify({
          message: result.profiles.length
            ? 'BOM product profile context was loaded. Use contextText as guidance when extracting contract product information and technical differences, while still citing source document evidence.'
            : 'No matching active/confirmed BOM product profile context was found.',
          profileCount: result.profiles.length,
          profiles: result.profiles,
          contextText: result.contextText
        })
      },
      {
        name: bomArtifactName('get_product_profile_context'),
        description:
          'Read active/confirmed manual BomProductProfile text for Assistant context. Call this before extracting contract product rows, comparing technical agreement differences, or extracting reusable reference requirements when a product profile may guide field recognition. Treat it as context, not source-document evidence.',
        schema: getProductProfileContextSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
      tools: [getProductProfileContextTool]
    }
  }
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

function getOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
