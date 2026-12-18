import { Injectable } from '@nestjs/common'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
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
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
  bomArtifactName
} from '../../constants'
import { defineAgentTool } from '../../define-agent-tool'
import type { MaterialNormalizedDraft, MaterialScope } from '../contracts'
import { MaterialImportService } from '../ingestion/material-import.service'
import { MaterialMappingService } from '../ingestion/material-mapping.service'
import { MaterialIndexQueueService } from '../indexing/material-index-queue.service'
import { MaterialMatchEngineService } from '../matching/material-match-engine.service'
import { MaterialOntologyProjectionQueueService } from '../projection/material-ontology-projection-queue.service'

const text = z.string().trim().min(1).max(500)
const id = z.string().uuid()
const normalizedValueSchema: z.ZodType<import('../contracts').MaterialNormalizedValue> = z.lazy(() => z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), value: text }).strict(),
  z.object({ kind: z.literal('number'), value: z.number().finite(), unitCode: z.string().trim().min(1).max(32).optional() }).strict(),
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
  z.object({ kind: z.literal('enum'), code: z.string().trim().min(1).max(128) }).strict(),
  z.object({ kind: z.literal('range'), min: z.number().finite().optional(), max: z.number().finite().optional(), unitCode: z.string().trim().min(1).max(32).optional() }).strict(),
  z.object({ kind: z.literal('tolerance'), nominal: z.number().finite(), plus: z.number().nonnegative(), minus: z.number().nonnegative(), unitCode: z.string().trim().min(1).max(32) }).strict(),
  z.object({ kind: z.literal('list'), items: z.array(normalizedValueSchema).max(30) }).strict()
]))

const normalizedDraftSchema: z.ZodType<MaterialNormalizedDraft> = z.object({
  materialKind: z.enum(['finished_good', 'semi_finished', 'raw_material', 'purchased_part', 'packaging', 'consumable', 'tooling', 'spare_part', 'service']).optional(),
  primaryCategoryCode: z.string().trim().min(1).max(160).optional(),
  canonicalName: text,
  aliases: z.array(text).max(30).optional(),
  materialNo: z.string().trim().min(1).max(160).optional(),
  specification: z.string().trim().min(1).max(500).optional(),
  brand: z.string().trim().min(1).max(160).optional(),
  model: z.string().trim().min(1).max(160).optional(),
  manufacturerPartNo: z.string().trim().min(1).max(160).optional(),
  drawingNo: z.string().trim().min(1).max(160).optional(),
  identifiers: z.array(z.object({
    type: z.enum(['material_no', 'manufacturer_part_no', 'drawing_no', 'gtin', 'legacy_no', 'model']),
    value: z.string().trim().min(1).max(160),
    primary: z.boolean().optional()
  }).strict()).max(20).optional(),
  baseUnitCode: z.string().trim().min(1).max(32).optional(),
  functionUseContext: z.string().trim().min(1).max(500).optional(),
  manufacturingProcess: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  attributes: z.array(z.object({
    attributeCode: z.string().trim().min(1).max(128),
    value: normalizedValueSchema,
    displayValue: z.string().trim().max(300).optional(),
    originalValue: z.string().trim().max(300).optional(),
    originalUnit: z.string().trim().max(32).optional(),
    sourceField: z.string().trim().max(160).optional(),
    evidenceIds: z.array(id).max(30).optional()
  }).strict()).max(100).optional()
}).strict()

const getMappingContextSchema = z.object({ sourceRecordId: id }).strict()
const submitMappingSchema = z.object({
  sourceRecordId: id,
  baseRevision: z.number().int().min(1),
  mappings: z.array(z.object({
    sourceField: z.string().trim().min(1).max(160),
    targetKind: z.enum(['identity', 'category', 'attribute', 'price', 'ignore']),
    targetCode: z.string().trim().min(1).max(160),
    confidence: z.number().min(0).max(1),
    reason: z.string().trim().min(1).max(300)
  }).strict()).min(1).max(100)
}).strict()
const startMatchSchema = z.object({
  purpose: z.enum(['material_resolution', 'technical_substitution']),
  queryMaterialId: id.optional(),
  sourceRecordId: id.optional(),
  normalizedDraft: normalizedDraftSchema.optional(),
  unitCode: z.string().trim().min(1).max(32).optional(),
  topK: z.number().int().min(1).max(5).optional()
}).strict().refine((value) => [value.queryMaterialId, value.sourceRecordId, value.normalizedDraft].filter(Boolean).length === 1, {
  message: 'Exactly one material query is required.'
})
const getImportJobSchema = z.object({ batchId: id }).strict()
const reindexSchema = z.object({ confirm: z.literal(true) }).strict()
const syncOntologyProjectionSchema = z.object({ confirm: z.literal(true) }).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME)
export class MaterialGovernanceMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly mappingService: MaterialMappingService,
    private readonly importService: MaterialImportService,
    private readonly matchEngine: MaterialMatchEngineService,
    private readonly indexQueue: MaterialIndexQueueService,
    private readonly projectionQueue: MaterialOntologyProjectionQueueService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
    label: { en_US: 'Material Ontology Governance', zh_Hans: '物料本体治理' },
    description: {
      en_US: 'Evidence-bounded source mapping, canonical identity resolution and ontology publication tools.',
      zh_Hans: '提供有证据边界的来源映射、标准物料身份解析与本体发布工具。'
    },
    icon: { type: 'svg', value: BOM_ICON, color: '#7c3aed' },
    features: [BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    return {
      name: BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
      tools: [
        defineAgentTool(async (input: z.infer<typeof getMappingContextSchema>) => {
          const result = await this.mappingService.getContext(scope, input.sourceRecordId)
          return JSON.stringify({
            sourceRecordId: result.sourceRecord.id,
            baseRevision: result.sourceRecord.revision,
            sourceObject: result.sourceRecord.sourceObject,
            externalKey: result.sourceRecord.externalKey,
            fields: Object.entries(result.sourceRecord.rawRecord).slice(0, 100).map(([field, value]) => ({
              field,
              sample: safeSample(value),
              proposal: result.proposals.find((item) => item.sourceField === field)
                ? allowMappingProposal(result.proposals.find((item) => item.sourceField === field)!)
                : undefined
            })),
            ontologyVersion: result.ontologyVersion,
            allowedTargets: result.allowedTargets
          })
        }, {
          name: bomArtifactName('get_material_mapping_context'),
          description: 'Read one source-record mapping context with bounded samples and only published ontology targets.',
          schema: getMappingContextSchema,
          verboseParsingErrors: true
        }),
        defineAgentTool(async (input: z.infer<typeof submitMappingSchema>) => {
          const result = await this.mappingService.submitJudgement(scope, input.sourceRecordId, input.baseRevision, input.mappings)
          return JSON.stringify({
            sourceRecordId: result.sourceRecord.id,
            revision: result.sourceRecord.revision,
            status: result.sourceRecord.mappingStatus,
            proposals: result.proposals.map(allowMappingProposal)
          })
        }, {
          name: bomArtifactName('submit_material_mapping_judgement'),
          description: 'Submit bounded mapping proposals. This never publishes ontology changes or approves a source-to-canonical identity mapping.',
          schema: submitMappingSchema,
          verboseParsingErrors: true
        }),
        defineAgentTool(async (input: z.infer<typeof startMatchSchema>) => JSON.stringify(
          await this.matchEngine.match(scope, input)
        ), {
          name: bomArtifactName('start_material_match'),
          description: 'Start a persisted canonical material match run after ontology normalization. Similar results always require review.',
          schema: startMatchSchema,
          verboseParsingErrors: true
        }),
        defineAgentTool(async (input: z.infer<typeof getImportJobSchema>) => {
          const result = await this.importService.getBatch(scope, input.batchId)
          return JSON.stringify({
            batch: {
              id: result.batch.id,
              status: result.batch.status,
              sourceKind: result.batch.sourceKind,
              counts: result.batch.counts,
              warnings: result.batch.warnings,
              errorMessage: result.batch.errorMessage,
              completedAt: result.batch.completedAt?.toISOString()
            },
            records: result.records.map((item) => ({
              id: item.id,
              externalKey: item.externalKey,
              sourceObject: item.sourceObject,
              mappingStatus: item.mappingStatus,
              mappingConfidence: item.mappingConfidence,
              revision: item.revision
            }))
          })
        }, {
          name: bomArtifactName('get_material_import_job'),
          description: 'Read one material import batch and allowlisted record status fields. Raw records and file paths are excluded.',
          schema: getImportJobSchema,
          verboseParsingErrors: true
        }),
        defineAgentTool(async (_input: z.infer<typeof reindexSchema>) => {
          const xpertId = context.xpertId?.trim()
          if (!xpertId) throw new Error('Current Agent xpertId is required for canonical material reindex')
          return JSON.stringify(await this.indexQueue.enqueueAll(scope, xpertId))
        }, {
          name: bomArtifactName('reindex_canonical_materials'),
          description: 'Queue a full canonical-material rebuild using the administrator-configured knowledgebase and embedding profile.',
          schema: reindexSchema,
          verboseParsingErrors: true
        }),
        defineAgentTool(async (_input: z.infer<typeof syncOntologyProjectionSchema>) => {
          return JSON.stringify(await this.projectionQueue.publishInteractive(scope, {
            confirmDefinitionOverwrite: true
          }))
        }, {
          name: bomArtifactName('sync_material_ontology_to_uose'),
          description: 'Publish the versioned material ontology definition and rebuildable organization-scoped Canonical Material read model to UOSE in the current approved OIDC request.',
          schema: syncOntologyProjectionSchema,
          verboseParsingErrors: true
        })
      ]
    }
  }
}

function scopeFromContext(context: IAgentMiddlewareContext): MaterialScope {
  return {
    tenantId: context.tenantId ?? RequestContext.currentTenantId() ?? undefined,
    organizationId: context.organizationId ?? RequestContext.getOrganizationId() ?? undefined,
    userId: context.userId ?? RequestContext.currentUserId() ?? undefined
  }
}

function safeSample(value: unknown): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return value.slice(0, 200)
  if (Array.isArray(value)) return value.slice(0, 10).map(safeSample)
  return '[object]'
}

function allowMappingProposal(item: {
  sourceField: string
  targetKind: string
  targetCode: string
  confidence: number
  alternativeConfidence?: number
  evidence: string[]
  status: string
  revision: number
}) {
  return {
    sourceField: item.sourceField,
    targetKind: item.targetKind,
    targetCode: item.targetCode,
    confidence: item.confidence,
    alternativeConfidence: item.alternativeConfidence,
    evidence: item.evidence.slice(0, 10),
    status: item.status,
    revision: item.revision
  }
}
