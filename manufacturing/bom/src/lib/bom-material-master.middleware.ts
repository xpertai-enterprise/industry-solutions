import { Injectable } from '@nestjs/common'
import { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddleware,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  KnowledgebaseRuntimeCapability,
  PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { defineAgentTool } from './define-agent-tool'
import {
  BOM_ICON,
  BOM_MATERIAL_MASTER_ADMIN_FEATURE,
  BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
  bomArtifactName
} from './constants'
import { BomTechnicalNoticeService } from './bom-technical-notice.service'
import { readRuntimeContext, scopeFromContext } from './bom-document-intake.middleware'
import type {
  ConfirmBomMaterialMasterMergeInput,
  FindSimilarBomMaterialMastersInput,
  GetBomMaterialMasterMergeGroupInput,
  BomMaterialMasterInput,
  ReindexBomMaterialMastersToKnowledgebaseInput,
  SearchBomMaterialMasterInput,
  SubmitBomMaterialMasterSimilarityRecommendationInput,
  UnmergeBomMaterialMasterInput
} from './types'

const materialMasterStatusSchema = z.enum(['active', 'inactive'])

const materialMasterSchema = z.object({
  materialId: z.string().optional().describe('Existing BomMaterialMaster primary key when updating.'),
  materialNo: z.string().optional().describe('Material number.'),
  materialName: z.string().optional().describe('Material name.'),
  specification: z.string().optional().describe('Specification/model.'),
  category: z.string().optional().describe('Material category.'),
  unit: z.string().optional().describe('Unit.'),
  status: materialMasterStatusSchema.optional().describe('Material status. Defaults to active.'),
  isStandard: z.boolean().optional().describe('Whether this material master is selected as a standard material.'),
  aliases: z.array(z.string()).optional().describe('Known aliases for matching technical notice target materials.'),
  keywords: z.array(z.string()).optional().describe('Matching keywords.'),
  characteristics: z
    .array(
      z.object({
        key: z.string().min(1).describe('Stable characteristic key.'),
        label: z.string().optional().describe('Human-readable characteristic label.'),
        value: z.string().min(1).describe('Characteristic value.'),
        unit: z.string().optional().describe('Characteristic unit.'),
        category: z.string().optional().describe('Characteristic category.'),
        source: z.string().optional().describe('Characteristic maintenance source.')
      })
    )
    .optional()
    .describe('Structured standard-material characteristics.'),
  description: z.string().optional().describe('Description.'),
  sourceNote: z.string().optional().describe('Maintenance source note.')
})

const materialMergeSourceSchema = z.object({
  technicalNoticeLineId: z.string().optional().describe('Technical notice line that triggered this merge.'),
  contractMatchId: z.string().optional().describe('Contract match that triggered this merge.'),
  candidateKey: z.string().optional().describe('Candidate key selected by the steward.'),
  reviewComment: z.string().optional().describe('Human review comment.')
})

const materialProfilePatchSchema = z.object({
  materialName: z.string().optional().describe('Standard material name override.'),
  specification: z.string().optional().describe('Standard material specification override.'),
  category: z.string().optional().describe('Standard material category override.'),
  unit: z.string().optional().describe('Standard material unit override.'),
  aliases: z.array(z.string()).optional().describe('Standard material aliases.'),
  keywords: z.array(z.string()).optional().describe('Standard material keywords.'),
  characteristics: materialMasterSchema.shape.characteristics,
  description: z.string().optional().describe('Standard material description.'),
  sourceNote: z.string().optional().describe('Standard material governance note.')
})

const confirmMaterialMasterMergeSchema = z.object({
  standardMaterialMasterId: z.string().optional().describe('BomMaterialMaster id selected as the standard material.'),
  standardMaterialNo: z.string().optional().describe('BomMaterialMaster materialNo selected as the standard material.'),
  mergeMaterialMasterIds: z.array(z.string()).optional().describe('Other BomMaterialMaster ids to merge into the standard.'),
  mergeMaterialNos: z.array(z.string()).optional().describe('Other material numbers to merge into the standard.'),
  profilePatch: materialProfilePatchSchema.optional().describe('Optional standard material profile fields to update.'),
  source: materialMergeSourceSchema.optional().describe('Human confirmation source context.'),
  reviewComment: z.string().optional().describe('Human review comment.')
})

const unmergeMaterialMasterSchema = z.object({
  mappingId: z.string().optional().describe('Active merge mapping id to remove.'),
  materialMasterId: z.string().optional().describe('Merged BomMaterialMaster id to remove from its standard group.'),
  materialNo: z.string().optional().describe('Merged material number to remove from its standard group.'),
  reviewComment: z.string().optional().describe('Human review comment.')
})

const getMaterialMasterMergeGroupSchema = z.object({
  standardMaterialMasterId: z.string().optional().describe('Standard BomMaterialMaster id.'),
  standardMaterialNo: z.string().optional().describe('Standard material number.'),
  materialMasterId: z.string().optional().describe('Any BomMaterialMaster id in the merge group.'),
  materialNo: z.string().optional().describe('Any material number in the merge group.')
})

const searchStandardMaterialMastersSchema = z.object({
  query: z.string().optional().describe('Search text.'),
  materialNo: z.string().optional().describe('Material number filter.'),
  materialName: z.string().optional().describe('Material name filter.'),
  status: materialMasterStatusSchema.optional().describe('Status filter. Defaults to active.'),
  limit: z.number().int().min(1).max(100).optional().describe('Maximum result count.')
})

const findSimilarMaterialMastersSchema = z.object({
  materialMasterId: z.string().optional().describe('Source BomMaterialMaster id.'),
  materialNo: z.string().optional().describe('Source material number when id is unavailable.'),
  query: z.string().optional().describe('Optional extra search text. Defaults to the source material profile.'),
  topK: z.number().int().min(1).max(50).optional().describe('Maximum similar candidates to return. Defaults to 10.'),
  clientMessageId: z.string().optional().describe('Client message id to echo for UI correlation.')
})

const materialSimilarityRecommendationTypeSchema = z.enum([
  'same_material',
  'possible_same_material',
  'not_same_material',
  'uncertain'
])

const materialSimilarityRecommendationCandidateSchema = z.object({
  materialMasterId: z.string().optional().describe('Candidate BomMaterialMaster id from bom_find_similar_material_masters.'),
  materialNo: z.string().optional().describe('Candidate material number from bom_find_similar_material_masters.'),
  materialName: z.string().optional().describe('Candidate material name snapshot.'),
  confidence: z.number().min(0).max(1).describe('Agent confidence from 0 to 1.'),
  reason: z.string().min(1).describe('Concise reason why this candidate is or is not likely the same material.'),
  recommendationType: materialSimilarityRecommendationTypeSchema.describe('Stable recommendation type.'),
  rank: z.number().int().min(1).optional().describe('Candidate rank after Agent review.'),
  score: z.number().min(0).max(1).optional().describe('Raw retrieval score if available.')
})

const submitMaterialMasterSimilarityRecommendationSchema = z.object({
  clientMessageId: z.string().min(1).describe('Client message id created by prepare_material_master_similarity_ai_chat_message.'),
  sourceMaterialMasterId: z.string().optional().describe('Source BomMaterialMaster id.'),
  sourceMaterialNo: z.string().optional().describe('Source material number when id is unavailable.'),
  recommendedCandidates: z
    .array(materialSimilarityRecommendationCandidateSchema)
    .min(1)
    .describe('Agent-selected candidates likely to be the same material and suitable for human merge confirmation.'),
  rejectedCandidates: z
    .array(materialSimilarityRecommendationCandidateSchema)
    .optional()
    .describe('Candidates reviewed by the Agent but not recommended for merge.'),
  summary: z.string().optional().describe('One concise summary for the recommendation.'),
  openQuestions: z.array(z.string()).optional().describe('Questions that still require human confirmation.')
})

const reindexMaterialMastersToKnowledgebaseSchema = z.object({
  knowledgebaseIds: z.array(z.string()).min(1).describe('Selected knowledgebase ids for full material-master reindex.')
})

@Injectable()
@AgentMiddlewareStrategy(BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME)
export class BomMaterialMasterAdminMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(private readonly technicalNoticeService: BomTechnicalNoticeService) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
    label: {
      en_US: 'BOM Material Master Admin',
      zh_Hans: 'BOM 物料主数据管理'
    },
    description: {
      en_US: 'Adds admin tools for creating and reindexing reusable BOM material master records.',
      zh_Hans: '提供创建、更新和重建 BOM 物料主数据索引的管理工具。'
    },
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    features: [BOM_MATERIAL_MASTER_ADMIN_FEATURE],
    configSchema: {
      type: 'object',
      properties: {},
      required: []
    }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const knowledgebase = context.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)

    const upsertMaterialTool = defineAgentTool(
      async (input: z.infer<typeof materialMasterSchema>) => {
        const material = await this.technicalNoticeService.upsertMaterialMaster(scope, normalizeMaterialMasterInput(input))
        return JSON.stringify({
          message: 'Material master record was saved.',
          materialId: material.id,
          materialNo: material.materialNo,
          materialName: material.materialName,
          status: material.status,
          isStandard: material.isStandard
        })
      },
      {
        name: bomArtifactName('upsert_material_master'),
        description:
          'Create or update one existing system material master record used for matching technical notice target materials.',
        schema: materialMasterSchema,
        verboseParsingErrors: true
      }
    )

    const confirmMergeTool = defineAgentTool(
      async (input: z.infer<typeof confirmMaterialMasterMergeSchema>) => {
        const result = await this.technicalNoticeService.confirmMaterialMasterMerge(
          scope,
          normalizeConfirmMaterialMasterMergeInput(input)
        )
        return JSON.stringify({
          message: 'Material master merge was confirmed.',
          standardMaterialMasterId: result.standardMaterial.id,
          standardMaterialNo: result.standardMaterial.materialNo,
          mappingCount: result.mappings.length,
          mergedMaterialNos: result.mappings.map((item) => item.materialNo).filter(Boolean)
        })
      },
      {
        name: bomArtifactName('confirm_material_master_merge'),
        description:
          'Confirm that selected BomMaterialMaster records are the same business material, choose one BomMaterialMaster as the standard material, update its profile fields, and save merge mappings for future direct recommendation.',
        schema: confirmMaterialMasterMergeSchema,
        verboseParsingErrors: true
      }
    )

    const unmergeTool = defineAgentTool(
      async (input: z.infer<typeof unmergeMaterialMasterSchema>) => {
        const mapping = await this.technicalNoticeService.unmergeMaterialMaster(scope, normalizeUnmergeMaterialMasterInput(input))
        return JSON.stringify({
          message: 'Material master merge mapping was removed.',
          mappingId: mapping.id,
          materialMasterId: mapping.materialMasterId,
          materialNo: mapping.materialNo,
          status: mapping.status
        })
      },
      {
        name: bomArtifactName('unmerge_material_master'),
        description:
          'Remove one active merged material mapping from its standard BomMaterialMaster group. The standard self mapping cannot be removed.',
        schema: unmergeMaterialMasterSchema,
        verboseParsingErrors: true
      }
    )

    const getMergeGroupTool = defineAgentTool(
      async (input: z.infer<typeof getMaterialMasterMergeGroupSchema>) => {
        const result = await this.technicalNoticeService.getMaterialMasterMergeGroup(
          scope,
          normalizeGetMaterialMasterMergeGroupInput(input)
        )
        return JSON.stringify({
          standardMaterial: result.standardMaterial,
          mappings: result.mappings,
          materials: result.materials,
          events: result.events
        })
      },
      {
        name: bomArtifactName('get_material_master_merge_group'),
        description: 'Get the standard BomMaterialMaster, active merge mappings, member materials, and audit events for one material group.',
        schema: getMaterialMasterMergeGroupSchema,
        verboseParsingErrors: true
      }
    )

    const searchStandardTool = defineAgentTool(
      async (input: z.infer<typeof searchStandardMaterialMastersSchema>) => {
        const items = await this.technicalNoticeService.searchStandardMaterialMasters(
          scope,
          normalizeSearchStandardMaterialMastersInput(input)
        )
        return JSON.stringify({
          items,
          total: items.length
        })
      },
      {
        name: bomArtifactName('search_standard_material_masters'),
        description: 'Search BomMaterialMaster records that have been selected as standard materials.',
        schema: searchStandardMaterialMastersSchema,
        verboseParsingErrors: true
      }
    )

    const findSimilarTool = defineAgentTool(
      async (input: z.infer<typeof findSimilarMaterialMastersSchema>) => {
        const result = await this.technicalNoticeService.findSimilarMaterialMasters(
          scope,
          normalizeFindSimilarMaterialMastersInput(input)
        )
        return JSON.stringify({
          message: 'Similar material master candidates were found.',
          ...result
        })
      },
      {
        name: bomArtifactName('find_similar_material_masters'),
        description:
          'Find TopK BomMaterialMaster records that are similar to one source material master. This is read-only and should be followed by human confirmation before any merge.',
        schema: findSimilarMaterialMastersSchema,
        verboseParsingErrors: true
      }
    )

    const submitSimilarityRecommendationTool = defineAgentTool(
      async (input: z.infer<typeof submitMaterialMasterSimilarityRecommendationSchema>) => {
        const result = await this.technicalNoticeService.submitMaterialMasterSimilarityRecommendation(
          scope,
          normalizeSubmitMaterialMasterSimilarityRecommendationInput(input)
        )
        return JSON.stringify({
          message: 'Material similarity recommendation was saved for human confirmation.',
          ...result
        })
      },
      {
        name: bomArtifactName('submit_material_master_similarity_recommendation'),
        description:
          'Save the Agent-reviewed material similarity recommendation list for the Workbench to show in the human merge confirmation dialog. This tool must not perform the merge.',
        schema: submitMaterialMasterSimilarityRecommendationSchema,
        verboseParsingErrors: true
      }
    )

    const reindexMaterialMastersTool = defineAgentTool(
      async (input: z.infer<typeof reindexMaterialMastersToKnowledgebaseSchema>, config: unknown) => {
        const runtimeContext = readRuntimeContext(config)
        const result = await this.technicalNoticeService.reindexMaterialMastersToKnowledgebase(
          scope,
          normalizeReindexMaterialMastersInput(input),
          {
            knowledgebase,
            xpertId: context.xpertId,
            agentKey: context.agentKey,
            knowledgebaseIds: context.knowledgebaseIds ?? [],
            executionId: runtimeContext.executionId,
            threadId: runtimeContext.threadId
          }
        )
        return JSON.stringify({
          message: 'Material master records were reindexed into the selected knowledgebase.',
          results: result
        })
      },
      {
        name: bomArtifactName('reindex_material_masters_to_knowledgebase'),
        description:
          'Rebuild active BomMaterialMaster records into the selected platform knowledgebase for knowledgebase or dual technical-notice target material recall.',
        schema: reindexMaterialMastersToKnowledgebaseSchema,
        verboseParsingErrors: true
      }
    )

    return {
      name: BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
      tools: [
        upsertMaterialTool,
        confirmMergeTool,
        unmergeTool,
        getMergeGroupTool,
        searchStandardTool,
        findSimilarTool,
        submitSimilarityRecommendationTool,
        reindexMaterialMastersTool
      ]
    }
  }
}

function normalizeMaterialMasterInput(input: z.infer<typeof materialMasterSchema>): BomMaterialMasterInput {
  return {
    materialId: getOptionalString(input.materialId),
    materialNo: getOptionalString(input.materialNo),
    materialName: getOptionalString(input.materialName),
    specification: getOptionalString(input.specification),
    category: getOptionalString(input.category),
    unit: getOptionalString(input.unit),
    status: input.status ?? 'active',
    isStandard: input.isStandard,
    aliases: normalizeStringArray(input.aliases),
    keywords: normalizeStringArray(input.keywords),
    characteristics: normalizeCharacteristics(input.characteristics),
    description: getOptionalString(input.description),
    sourceNote: getOptionalString(input.sourceNote)
  }
}

function normalizeConfirmMaterialMasterMergeInput(
  input: z.infer<typeof confirmMaterialMasterMergeSchema>
): ConfirmBomMaterialMasterMergeInput {
  return {
    standardMaterialMasterId: getOptionalString(input.standardMaterialMasterId),
    standardMaterialNo: getOptionalString(input.standardMaterialNo),
    mergeMaterialMasterIds: normalizeStringArray(input.mergeMaterialMasterIds),
    mergeMaterialNos: normalizeStringArray(input.mergeMaterialNos),
    profilePatch: input.profilePatch
      ? {
          materialName: getOptionalString(input.profilePatch.materialName),
          specification: getOptionalString(input.profilePatch.specification),
          category: getOptionalString(input.profilePatch.category),
          unit: getOptionalString(input.profilePatch.unit),
          aliases: normalizeStringArray(input.profilePatch.aliases),
          keywords: normalizeStringArray(input.profilePatch.keywords),
          characteristics: normalizeCharacteristics(input.profilePatch.characteristics),
          description: getOptionalString(input.profilePatch.description),
          sourceNote: getOptionalString(input.profilePatch.sourceNote)
        }
      : undefined,
    source: input.source
      ? {
          technicalNoticeLineId: getOptionalString(input.source.technicalNoticeLineId),
          contractMatchId: getOptionalString(input.source.contractMatchId),
          candidateKey: getOptionalString(input.source.candidateKey),
          reviewComment: getOptionalString(input.source.reviewComment)
        }
      : undefined,
    reviewComment: getOptionalString(input.reviewComment)
  }
}

function normalizeUnmergeMaterialMasterInput(input: z.infer<typeof unmergeMaterialMasterSchema>): UnmergeBomMaterialMasterInput {
  return {
    mappingId: getOptionalString(input.mappingId),
    materialMasterId: getOptionalString(input.materialMasterId),
    materialNo: getOptionalString(input.materialNo),
    reviewComment: getOptionalString(input.reviewComment)
  }
}

function normalizeGetMaterialMasterMergeGroupInput(
  input: z.infer<typeof getMaterialMasterMergeGroupSchema>
): GetBomMaterialMasterMergeGroupInput {
  return {
    standardMaterialMasterId: getOptionalString(input.standardMaterialMasterId),
    standardMaterialNo: getOptionalString(input.standardMaterialNo),
    materialMasterId: getOptionalString(input.materialMasterId),
    materialNo: getOptionalString(input.materialNo)
  }
}

function normalizeSearchStandardMaterialMastersInput(
  input: z.infer<typeof searchStandardMaterialMastersSchema>
): SearchBomMaterialMasterInput {
  return {
    query: getOptionalString(input.query),
    materialNo: getOptionalString(input.materialNo),
    materialName: getOptionalString(input.materialName),
    status: input.status,
    standardOnly: true,
    limit: input.limit
  }
}

function normalizeFindSimilarMaterialMastersInput(
  input: z.infer<typeof findSimilarMaterialMastersSchema>
): FindSimilarBomMaterialMastersInput {
  return {
    materialMasterId: getOptionalString(input.materialMasterId),
    materialNo: getOptionalString(input.materialNo),
    query: getOptionalString(input.query),
    topK: getOptionalNumber(input.topK),
    clientMessageId: getOptionalString(input.clientMessageId)
  }
}

function normalizeSubmitMaterialMasterSimilarityRecommendationInput(
  input: z.infer<typeof submitMaterialMasterSimilarityRecommendationSchema>
): SubmitBomMaterialMasterSimilarityRecommendationInput {
  return {
    clientMessageId: input.clientMessageId,
    sourceMaterialMasterId: getOptionalString(input.sourceMaterialMasterId),
    sourceMaterialNo: getOptionalString(input.sourceMaterialNo),
    recommendedCandidates: normalizeSimilarityRecommendationCandidates(input.recommendedCandidates),
    rejectedCandidates: normalizeSimilarityRecommendationCandidates(input.rejectedCandidates),
    summary: getOptionalString(input.summary),
    openQuestions: normalizeStringArray(input.openQuestions)
  }
}

function normalizeSimilarityRecommendationCandidates(
  value: z.infer<typeof materialSimilarityRecommendationCandidateSchema>[] | undefined
): SubmitBomMaterialMasterSimilarityRecommendationInput['recommendedCandidates'] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((candidate) => ({
    materialMasterId: getOptionalString(candidate.materialMasterId),
    materialNo: getOptionalString(candidate.materialNo),
    materialName: getOptionalString(candidate.materialName),
    confidence: candidate.confidence,
    reason: candidate.reason,
    recommendationType: candidate.recommendationType,
    rank: getOptionalNumber(candidate.rank),
    score: getOptionalNumber(candidate.score)
  }))
}

function normalizeReindexMaterialMastersInput(
  input: z.infer<typeof reindexMaterialMastersToKnowledgebaseSchema>
): ReindexBomMaterialMastersToKnowledgebaseInput {
  return {
    knowledgebaseIds: normalizeStringArray(input.knowledgebaseIds)
  }
}

function normalizeStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const next = value
    .map((item) => getOptionalString(item))
    .filter((item): item is string => Boolean(item))
  return next.length ? next : undefined
}

function normalizeCharacteristics(
  value: z.infer<typeof materialMasterSchema>['characteristics']
): BomMaterialMasterInput['characteristics'] {
  if (!Array.isArray(value)) {
    return undefined
  }
  const next = value
    .map((item) => ({
      key: getOptionalString(item.key) ?? '',
      label: getOptionalString(item.label),
      value: getOptionalString(item.value) ?? '',
      unit: getOptionalString(item.unit),
      category: getOptionalString(item.category),
      source: getOptionalString(item.source)
    }))
    .filter((item) => item.key && item.value)
  return next.length ? next : undefined
}

function getOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function getOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
